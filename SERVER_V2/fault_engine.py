from datetime import datetime, timedelta
from decimal import Decimal

from extensions import db, socketio
from models import BattDescription, BattFaultLog, MqttData

VOLTAGE_MAX = Decimal("4.25")
VOLTAGE_MIN = Decimal("3.20")
TEMP_MAX = Decimal("55")
CURRENT_MAX = Decimal("8.0")

FAULT_COOLDOWN_MINUTES = 5


def detect_rule_fault(data: MqttData):
    faults = []

    if data.voltage is None:
        return faults

    voltage = Decimal(str(data.voltage))
    current = Decimal(str(data.current))
    temperature = Decimal(str(data.temperature))

    if voltage > VOLTAGE_MAX:
        faults.append(("over_voltage", "Critical", 100.0))
    elif voltage < VOLTAGE_MIN:
        faults.append(("under_voltage", "High", 100.0))

    if temperature > TEMP_MAX:
        faults.append(("over_temperature", "Critical", 100.0))

    if current > CURRENT_MAX:
        faults.append(("over_current", "High", 100.0))

    return faults


def recent_fault_exists(batt_uid, fault_type):
    window_start = datetime.utcnow() - timedelta(minutes=FAULT_COOLDOWN_MINUTES)

    return db.session.query(BattFaultLog).filter(
        BattFaultLog.batt_uid == batt_uid,
        BattFaultLog.fault_type == fault_type,
        BattFaultLog.detected_at >= window_start,
    ).first() is not None


def _severity_for(confidence_pct):
    """Determine severity from confidence percentage (0–100)."""
    if confidence_pct >= 90.0:
        return "Critical"
    if confidence_pct >= 75.0:
        return "High"
    return "Medium"


def log_fault_from_prediction(
    data: MqttData,
    label: str,
    confidence: float,
    anomaly_score: float,
    predicted_by: str = "Hybrid AI",
):
    battery = db.session.get(BattDescription, data.battery_id)
    if not battery:
        return False

    # Convert to percentage (0–100) for storage and severity check
    conf_pct = round(float(confidence) * 100, 2)

    detected_faults = detect_rule_fault(data)

    ignored_labels = ["normal", "collecting", "uncertain_anomaly", "ml_unavailable"]
    if not detected_faults and label not in ignored_labels:
        detected_faults.append((label, _severity_for(conf_pct), conf_pct))

    inserted = False

    for fault_type, severity, fault_conf_pct in detected_faults:
        if recent_fault_exists(data.battery_id, fault_type):
            continue

        fault_entry = BattFaultLog(
            batt_uid=data.battery_id,
            fault_type=fault_type,
            severity=severity,
            predicted_by=predicted_by,
            confidence_pct=round(float(fault_conf_pct), 2),
            anomaly_score=round(float(anomaly_score or 0.0), 4),
            detected_at=datetime.utcnow(),
        )

        db.session.add(fault_entry)
        inserted = True

        socketio.emit("fault_alert", {
            "battery_id": data.battery_id,
            "fault_type": fault_type,
            "severity": severity,
            "confidence_pct": round(float(fault_conf_pct), 2),
            "anomaly_score": round(float(anomaly_score or 0.0), 4),
            "detected_at": fault_entry.detected_at.isoformat(),
            "voltage": float(data.voltage) if data.voltage is not None else None,
            "current": float(data.current) if data.current is not None else None,
            "temperature": float(data.temperature) if data.temperature is not None else None,
            "soc": float(data.soc) if data.soc is not None else None,
            "resistance": float(data.resistance) if data.resistance is not None else None,
        })

    if inserted:
        db.session.commit()

    return inserted
