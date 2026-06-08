"""
realtime_socket.py - Synthetic battery data + fault simulation.

Fault lifecycle (visible on graphs):
  1. PREFAULT RAMP  (20 steps @ 1s) — gradual rise through normal -> medium -> high -> critical
  2. FAULT PEAK     (5 steps  @ 0.7s) — values clearly beyond critical thresholds
  3. COOLDOWN       (15 steps @ 1s) — gradual return to normal
  4. WAIT           (20 min) — gap before the NEXT battery faults

Round-robin: Battery 1 → 2 → 3 → 4 → 1 …  (one fault per 20 minutes).
Only ONE battery is ever in a fault sequence at a time.
"""

import random
import time
from datetime import datetime
from threading import Lock, RLock, Thread

from flask import request

from extensions import db, socketio
from fault_engine import log_fault_from_prediction
from ml_models.config import (
    CURRENT_RANGE,
    RESISTANCE_RANGE,
    SOC_RANGE,
    TEMPERATURE_RANGE,
    VOLTAGE_RANGE,
)
from ml_models.core.ml_predictor import buffer_fill_ratio, predict_fault, reset_buffer
from models import MqttData

NUM_BATTERIES = 4
NORMAL_INTERVAL = 1.0
FAULT_STEP_INTERVAL = 0.7
COOLDOWN_INTERVAL = 1.0

PREFAULT_STEPS = 20      # gradual ramp from normal -> critical
FAULT_STEPS = 5           # peak / actual fault
COOLDOWN_STEPS = 15       # return to normal

FAULT_GAP = 20 * 60       # exactly 20 minutes between each fault

# Global fault lock — prevents ANY battery from faulting during a sequence
_global_fault_active = False
_global_fault_lock = Lock()

_state_lock = RLock()  # RLock: same thread can acquire multiple times (avoids deadlock)
_normal_state = {}


# ── Fault ramp profiles ──────────────────────────────────────────────────
# Frontend risk.js thresholds (must stay aligned):
#   current:     warningHigh=3.0, criticalHigh=5.5   (fault_engine rule: >8.0)
#   temperature: warningHigh=38,  criticalHigh=48    (fault_engine rule: >55)
#   voltage:     warningHigh=4.1, criticalHigh=4.25  (fault_engine rule: >4.25 / <3.20)
#
# Ramp targets sit just past criticalHigh so graph goes green→yellow→red over 20 steps.
# Peak pushes beyond into fault_engine rule territory to trigger the actual fault_alert.

FAULT_PROFILES = {
    "over_voltage": {
        # Normal 3.90V → warn@4.10 → crit@4.25 → rule@4.25 → peak 4.35+
        "ramp_target":  {"voltage": 4.26, "temperature": 33.0, "current": 1.8, "resistance": 0.055},
        "peak_delta":   {"voltage": 0.025, "temperature": 0.3, "current": 0.05, "resistance": 0.001},
    },
    "under_voltage": {
        # Normal 3.90V → warn@3.50 → crit@3.20 → rule@3.20 → peak 3.10
        "ramp_target":  {"voltage": 3.19, "current": 1.6, "soc": 72.0, "resistance": 0.065},
        "peak_delta":   {"voltage": -0.025, "current": 0.02, "soc": -0.5, "resistance": 0.002},
    },
    "over_temperature": {
        # Normal 30°C → warn@38 → crit@48 → ramp to 56 → rule@55 fires during ramp
        # Secondary: current also ramps 1.5→3.8 (crosses warn@3.0, crit@5.5)
        "ramp_target":  {"temperature": 56.0, "current": 3.8, "resistance": 0.058, "voltage": 3.85},
        "peak_delta":   {"temperature": 0.8, "current": 0.15, "resistance": 0.001, "voltage": -0.005},
    },
    "over_current": {
        # Normal 1.5A → warn@3.0 → crit@5.5 → ramp to 8.2 → rule@8.0 fires during ramp
        # Secondary: temperature also ramps 30→42 (crosses warn@38, crit@48)
        "ramp_target":  {"current": 8.2, "temperature": 42.0, "voltage": 3.82, "resistance": 0.055},
        "peak_delta":   {"current": 0.30, "temperature": 0.4, "voltage": -0.008, "resistance": 0.001},
    },
}


def _clamp(value, low, high):
    return max(low, min(high, value))


def _init_normal_state(battery_id):
    with _state_lock:
        if battery_id not in _normal_state:
            _normal_state[battery_id] = {
                "voltage": 3.90 + random.uniform(-0.04, 0.04),
                "current": 1.50 + random.uniform(-0.15, 0.15),
                "temperature": 30.0 + random.uniform(-1.2, 1.2),
                "soc": 88.0 + random.uniform(-6.0, 4.0),
                "resistance": 0.045 + random.uniform(-0.004, 0.004),
            }


def _emit_reading(data, label, confidence, anomaly_score, prob_dict, extra=None):
    """Emit socket event immediately (no DB work here)."""
    conf_pct = round(float(confidence) * 100, 2)
    # Append "Z" so JS treats the timestamp as UTC, not local time.
    # datetime.utcnow().isoformat() omits timezone info — JS would
    # parse it as local time, causing a timezone offset on the client.
    ts_str = data.ts.isoformat()
    if not ts_str.endswith("Z") and "+" not in ts_str:
        ts_str += "Z"
    payload = {
        "timestamp": ts_str,
        "battery_id": data.battery_id,
        "voltage": float(data.voltage),
        "current": float(data.current),
        "temperature": float(data.temperature),
        "soc": float(data.soc),
        "resistance": float(data.resistance),
        "status": label,
        "confidence_pct": conf_pct,
        "anomaly_score": round(float(anomaly_score), 4),
        "probabilities": prob_dict,
        "buffer_fill": round(buffer_fill_ratio(data.battery_id), 2),
    }
    if extra:
        payload.update(extra)

    socketio.emit("battery_data", payload)


def _predict_emit_and_collect(
    battery_id, voltage, current, temperature, soc, resistance,
    source, extra_payload=None,
):
    """Run ML, emit to client immediately, return (data_obj, fault_info) for batch DB save."""
    label, confidence, anomaly_score, prob_dict, classes = predict_fault(
        battery_id, voltage, current, temperature, soc, resistance,
    )

    data = MqttData(
        ts=datetime.utcnow(),
        device_id="SIMULATOR_01",
        battery_id=battery_id,
        voltage=voltage,
        current=current,
        temperature=temperature,
        soc=soc,
        resistance=resistance,
        ml_label=label,
        confidence_pct=round(float(confidence) * 100, 2),
        anomaly_score=round(float(anomaly_score), 4),
        payload_json={
            "source": source,
            **(extra_payload or {}),
        },
    )

    # Emit to frontend immediately — don't wait for DB
    _emit_reading(data, label, confidence, anomaly_score, prob_dict,
                  extra=extra_payload)

    return data, label, confidence, anomaly_score, prob_dict


def _batch_save(pending, check_faults=False):
    """Save all pending readings + optional fault checks in ONE commit.

    Parameters
    ----------
    pending : list of (MqttData, label, confidence, anomaly_score)
    check_faults : bool
        Only run fault detection / emit fault_alert when True.
        The normal generator passes False so that only the fault
        simulation thread can trigger fault alerts — this prevents
        ML false-positives on healthy batteries from firing alerts.
    """
    if not pending:
        return
    try:
        for data, label, confidence, anomaly_score in pending:
            db.session.add(data)

        # Single commit for all readings
        db.session.commit()

        # Fault checks after commit (data has IDs now)
        if check_faults:
            for data, label, confidence, anomaly_score in pending:
                log_fault_from_prediction(
                    data=data,
                    label=label,
                    confidence=confidence,
                    anomaly_score=anomaly_score,
                )
    except Exception as exc:
        print(f"[batch_save] error: {exc}")
        db.session.rollback()


# ── Normal data generator ────────────────────────────────────────────────
def generate_normal_data(app):
    print("[NormalGen] Thread starting...", flush=True)
    try:
        for battery_id in range(1, NUM_BATTERIES + 1):
            _init_normal_state(battery_id)
        print("[NormalGen] State initialised for all batteries", flush=True)
    except Exception as exc:
        print(f"[NormalGen] FATAL during init: {exc}", flush=True)
        import traceback; traceback.print_exc()
        return

    _tick_count = 0
    with app.app_context():
        print("[NormalGen] App context entered, starting main loop", flush=True)
        while True:
            try:
                pending = []  # collect for batch commit

                for battery_id in range(1, NUM_BATTERIES + 1):
                    # Skip this battery if it's in a fault sequence
                    with _global_fault_lock:
                        if _global_fault_active:
                            if getattr(generate_normal_data, "_fault_battery", None) == battery_id:
                                continue

                    with _state_lock:
                        state = _normal_state[battery_id]
                        state["voltage"] += random.gauss(0, 0.008)
                        state["current"] += random.gauss(0, 0.040)
                        state["temperature"] += random.gauss(0, 0.080)
                        state["soc"] += random.gauss(-0.002, 0.002)
                        state["resistance"] += random.gauss(0.0, 0.00008)

                        voltage = _clamp(state["voltage"], *VOLTAGE_RANGE)
                        current = _clamp(state["current"], *CURRENT_RANGE)
                        temperature = _clamp(state["temperature"], *TEMPERATURE_RANGE)
                        soc = _clamp(state["soc"], *SOC_RANGE)
                        resistance = _clamp(state["resistance"], *RESISTANCE_RANGE)

                        state.update({
                            "voltage": voltage,
                            "current": current,
                            "temperature": temperature,
                            "soc": soc,
                            "resistance": resistance,
                        })

                    data, label, confidence, anomaly_score, _prob = _predict_emit_and_collect(
                        battery_id=battery_id,
                        voltage=round(voltage, 3),
                        current=round(current, 3),
                        temperature=round(temperature, 3),
                        soc=round(soc, 3),
                        resistance=round(resistance, 6),
                        source="normal_generator",
                    )
                    pending.append((data, label, confidence, anomaly_score))

                # ── ONE batch commit for all 4 batteries ──
                # check_faults=False: normal readings never emit fault_alert.
                # Only the fault simulation thread triggers alerts.
                _batch_save(pending, check_faults=False)

                _tick_count += 1
                if _tick_count % 10 == 1:
                    print(f"[NormalGen] tick {_tick_count}: emitted {len(pending)} batteries", flush=True)

                time.sleep(NORMAL_INTERVAL)

            except Exception as exc:
                print(f"[NormalGen] error: {exc}", flush=True)
                import traceback; traceback.print_exc()
                db.session.rollback()
                db.session.remove()
                time.sleep(2)


# ── Fault sequence generator ─────────────────────────────────────────────
def generate_fault_data(app):
    print("[FaultGen] Thread starting...", flush=True)
    global _global_fault_active
    _first_fault = True          # first fault comes quickly for visibility

    # Round-robin: cycle through batteries 1 → 2 → 3 → 4 → 1 …
    _next_battery_idx = 0        # index into [1,2,3,4]
    _battery_order = list(range(1, NUM_BATTERIES + 1))
    random.shuffle(_battery_order)  # randomise initial order

    with app.app_context():
        while True:
            try:
                # ── First fault in 60-180s, then fixed 20 min gap ──
                if _first_fault:
                    sleep_time = random.randint(60, 180)
                    _first_fault = False
                else:
                    sleep_time = FAULT_GAP
                print(f"[Fault] Next fault in {sleep_time}s ({sleep_time // 60}m {sleep_time % 60}s)")
                time.sleep(sleep_time)

                # Round-robin battery pick
                battery_id = _battery_order[_next_battery_idx]
                _next_battery_idx = (_next_battery_idx + 1) % NUM_BATTERIES

                fault_type = random.choice([
                    "over_voltage",
                    "under_voltage",
                    "over_temperature",
                    "over_current",
                ])

                profile = FAULT_PROFILES[fault_type]
                ramp_target = profile["ramp_target"]
                peak_delta = profile["peak_delta"]

                # Lock globally — no other battery can fault
                with _global_fault_lock:
                    _global_fault_active = True
                    generate_normal_data._fault_battery = battery_id

                print(f"[Fault] === STARTING {fault_type} on Battery {battery_id} ===")

                # Snapshot current normal state as starting point
                with _state_lock:
                    _init_normal_state(battery_id)
                    start_state = dict(_normal_state[battery_id])

                # ── Phase 1: PREFAULT RAMP (20 steps) ────────────────
                print(f"[Fault] Phase 1: Prefault ramp ({PREFAULT_STEPS} steps)")
                for step in range(1, PREFAULT_STEPS + 1):
                    t = step / PREFAULT_STEPS  # 0.05 -> 1.0
                    noise = random.gauss(0, 0.003)

                    voltage = start_state["voltage"] + t * (ramp_target.get("voltage", start_state["voltage"]) - start_state["voltage"]) + noise
                    current = start_state["current"] + t * (ramp_target.get("current", start_state["current"]) - start_state["current"]) + random.gauss(0, 0.02)
                    temperature = start_state["temperature"] + t * (ramp_target.get("temperature", start_state["temperature"]) - start_state["temperature"]) + random.gauss(0, 0.05)
                    soc = start_state["soc"] + t * (ramp_target.get("soc", start_state["soc"]) - start_state["soc"])
                    resistance = start_state["resistance"] + t * (ramp_target.get("resistance", start_state["resistance"]) - start_state["resistance"])

                    voltage = _clamp(voltage, *VOLTAGE_RANGE)
                    current = _clamp(current, *CURRENT_RANGE)
                    temperature = _clamp(temperature, *TEMPERATURE_RANGE)
                    soc = _clamp(soc, *SOC_RANGE)
                    resistance = _clamp(resistance, *RESISTANCE_RANGE)

                    extra = {"fault_type": fault_type, "phase": "prefault", "step": step}

                    data, label, confidence, anomaly_score, _prob = _predict_emit_and_collect(
                        battery_id=battery_id,
                        voltage=round(voltage, 3),
                        current=round(current, 3),
                        temperature=round(temperature, 3),
                        soc=round(soc, 3),
                        resistance=round(resistance, 6),
                        source="prefault_ramp",
                        extra_payload=extra,
                    )
                    _batch_save([(data, label, confidence, anomaly_score)], check_faults=True)

                    if step % 5 == 0:
                        print(f"[Fault]   Ramp step {step}/{PREFAULT_STEPS} | V={voltage:.3f} I={current:.3f} T={temperature:.1f}")

                    time.sleep(NORMAL_INTERVAL)

                # ── Phase 2: FAULT PEAK (5 steps) ────────────────────
                print(f"[Fault] Phase 2: Fault peak ({FAULT_STEPS} steps)")
                peak_v = voltage
                peak_i = current
                peak_t = temperature
                peak_soc = soc
                peak_r = resistance

                for step in range(1, FAULT_STEPS + 1):
                    peak_v += peak_delta.get("voltage", 0) + random.gauss(0, 0.002)
                    peak_i += peak_delta.get("current", 0) + random.gauss(0, 0.01)
                    peak_t += peak_delta.get("temperature", 0) + random.gauss(0, 0.03)
                    peak_soc += peak_delta.get("soc", 0)
                    peak_r += peak_delta.get("resistance", 0)

                    peak_v = _clamp(peak_v, *VOLTAGE_RANGE)
                    peak_i = _clamp(peak_i, *CURRENT_RANGE)
                    peak_t = _clamp(peak_t, *TEMPERATURE_RANGE)
                    peak_soc = _clamp(peak_soc, *SOC_RANGE)
                    peak_r = _clamp(peak_r, *RESISTANCE_RANGE)

                    extra = {"fault_type": fault_type, "phase": "fault", "step": step}

                    data, label, confidence, anomaly_score, _prob = _predict_emit_and_collect(
                        battery_id=battery_id,
                        voltage=round(peak_v, 3),
                        current=round(peak_i, 3),
                        temperature=round(peak_t, 3),
                        soc=round(peak_soc, 3),
                        resistance=round(peak_r, 6),
                        source="fault_peak",
                        extra_payload=extra,
                    )
                    _batch_save([(data, label, confidence, anomaly_score)], check_faults=True)

                    print(f"[Fault]   PEAK step {step}/{FAULT_STEPS} | V={peak_v:.3f} I={peak_i:.3f} T={peak_t:.1f} | label={label}")
                    time.sleep(FAULT_STEP_INTERVAL)

                # ── Phase 3: COOLDOWN (15 steps) ─────────────────────
                print(f"[Fault] Phase 3: Cooldown ({COOLDOWN_STEPS} steps)")
                cool_start_v, cool_start_i, cool_start_t = peak_v, peak_i, peak_t
                cool_start_soc, cool_start_r = peak_soc, peak_r

                # Target: return to normal values
                normal_v = 3.90 + random.uniform(-0.03, 0.03)
                normal_i = 1.50 + random.uniform(-0.10, 0.10)
                normal_t = 30.0 + random.uniform(-1.0, 1.0)
                normal_soc = start_state["soc"]
                normal_r = 0.045 + random.uniform(-0.003, 0.003)

                for step in range(1, COOLDOWN_STEPS + 1):
                    t = step / COOLDOWN_STEPS

                    voltage = cool_start_v + t * (normal_v - cool_start_v) + random.gauss(0, 0.004)
                    current = cool_start_i + t * (normal_i - cool_start_i) + random.gauss(0, 0.02)
                    temperature = cool_start_t + t * (normal_t - cool_start_t) + random.gauss(0, 0.06)
                    soc = cool_start_soc + t * (normal_soc - cool_start_soc)
                    resistance = cool_start_r + t * (normal_r - cool_start_r)

                    voltage = _clamp(voltage, *VOLTAGE_RANGE)
                    current = _clamp(current, *CURRENT_RANGE)
                    temperature = _clamp(temperature, *TEMPERATURE_RANGE)
                    soc = _clamp(soc, *SOC_RANGE)
                    resistance = _clamp(resistance, *RESISTANCE_RANGE)

                    extra = {"fault_type": fault_type, "phase": "cooldown", "step": step}

                    data, label, confidence, anomaly_score, _prob = _predict_emit_and_collect(
                        battery_id=battery_id,
                        voltage=round(voltage, 3),
                        current=round(current, 3),
                        temperature=round(temperature, 3),
                        soc=round(soc, 3),
                        resistance=round(resistance, 6),
                        source="fault_cooldown",
                        extra_payload=extra,
                    )
                    # check_faults=False during cooldown — the fault was already
                    # detected at peak.  Transitioning values confuse the ML
                    # and produce false-positive alerts if we leave this True.
                    _batch_save([(data, label, confidence, anomaly_score)], check_faults=False)
                    time.sleep(COOLDOWN_INTERVAL)

                # Update normal state to the recovered values
                with _state_lock:
                    _normal_state[battery_id] = {
                        "voltage": normal_v,
                        "current": normal_i,
                        "temperature": normal_t,
                        "soc": normal_soc,
                        "resistance": normal_r,
                    }

                # Release global lock
                with _global_fault_lock:
                    _global_fault_active = False
                    generate_normal_data._fault_battery = None

                next_bid = _battery_order[_next_battery_idx]
                print(f"[Fault] === COMPLETE {fault_type} on Battery {battery_id} === (next up: Battery {next_bid} in 20 min)")

            except Exception as exc:
                print(f"Fault generator error: {exc}")
                db.session.rollback()
                db.session.remove()
                # Always release lock on error
                with _global_fault_lock:
                    _global_fault_active = False
                    generate_normal_data._fault_battery = None
                time.sleep(5)


# ── Socket.IO handlers ──────────────────────────────────────────────────
@socketio.on("connect")
def handle_connect():
    print(f"Client connected: {request.sid}")
    socketio.emit("status", {"message": "Connected to BMS Server"})


@socketio.on("disconnect")
def handle_disconnect():
    print(f"Client disconnected: {request.sid}")


@socketio.on("reset_buffer")
def handle_reset_buffer(data):
    battery_id = int(data.get("battery_id", 0))
    if 1 <= battery_id <= NUM_BATTERIES:
        reset_buffer(battery_id)
        socketio.emit("status", {"message": f"Buffer reset for Battery {battery_id}"})


def _prewarm_ml_predictor():
    """Force ML models to load now (synchronously) so the first sim tick is fast."""
    print("[start_realtime] Pre-warming ML predictor...", flush=True)
    try:
        # Dummy reading triggers lazy model loading
        predict_fault(1, 3.9, 1.5, 30.0, 80.0, 0.045)
        print("[start_realtime] ML predictor warm.", flush=True)
    except Exception as exc:
        print(f"[start_realtime] WARN ML pre-warm failed: {exc}", flush=True)
        import traceback; traceback.print_exc()


def start_realtime(app):
    print("[start_realtime] Starting real-time subsystem...", flush=True)

    # Pre-warm BEFORE spawning sim threads so first emit isn't delayed by model load
    with app.app_context():
        _prewarm_ml_predictor()

    # Use socketio.start_background_task — the correct pattern for Flask-SocketIO.
    # Raw Thread() can drop emits in some async_mode configurations.
    socketio.start_background_task(generate_normal_data, app)
    socketio.start_background_task(generate_fault_data, app)
    print("[start_realtime] Background simulation tasks scheduled.", flush=True)
