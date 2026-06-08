"""
generate_dataset.py — Synthetic battery time-series dataset generator.

Improvements over v1:
  • soc and resistance now included in output (used by training)
  • Prefault phase labelled separately so training can distinguish it
  • Fault amplitudes tuned so signals clearly cross rule thresholds
  • Inter-event timing is per-battery to avoid synchronized faults
  • Sensor noise added at emit() as in v1, but with per-feature σ
  • SEED fixed for full reproducibility
"""

import random
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from ml_models.config import (
    DATASET_PATH,
    NORMAL_LABEL,
    VOLTAGE_RANGE,
    CURRENT_RANGE,
    TEMPERATURE_RANGE,
    SOC_RANGE,
    RESISTANCE_RANGE,
)

# ─── Global config ─────────────────────────────────────────────────────────────

SEED           = 42
NUM_BATTERIES  = 4
TOTAL_SECONDS  = 300_000     # ~3.5 days per battery
STEP_SECONDS   = 1

MIN_PREFLT     = 15
MAX_PREFLT     = 45
MIN_FAULT      = 16
MAX_FAULT      = 36
MIN_COOLDOWN   = 90
MAX_COOLDOWN   = 280
EVENT_INTERVAL_MEAN = 190    # mean seconds between fault events (exponential)

random.seed(SEED)
np.random.seed(SEED)


def clamp(value, low, high):
    return max(low, min(high, value))


class BatteryState:
    """
    Full electrochemical state machine for one battery cell.

    Phases:
        normal   → healthy operation with random-walk drift
        prefault → pre-fault ramp (labelled Normal — early warning)
        fault    → active fault (labelled with fault type)
        cooldown → recovery (labelled Normal)
    """

    def __init__(self, battery_id: int, start_time: datetime):
        self.battery_id = battery_id
        self.timestamp  = start_time

        # Initial state — slight per-battery variation
        rng = np.random.default_rng(SEED + battery_id)
        self.voltage     = 3.90 + rng.uniform(-0.05, 0.05)
        self.current     = 1.50 + rng.uniform(-0.20, 0.20)
        self.temperature = 30.0 + rng.uniform(-1.5,  1.5)
        self.soc         = 88.0 + rng.uniform(-8.0,  6.0)
        self.resistance  = 0.045 + rng.uniform(-0.005, 0.005)

        # Phase bookkeeping
        self.phase               = "normal"
        self.current_fault       = NORMAL_LABEL
        self.target_fault        = NORMAL_LABEL
        self.prefault_steps_left = 0
        self.fault_steps_left    = 0
        self.cooldown            = random.randint(40, 130)

        # Staggered start so batteries don't fault at the same time
        self.next_event_countdown = max(
            60 + battery_id * 40,
            int(np.random.exponential(EVENT_INTERVAL_MEAN))
        )

        # Rotating fault cycle — each battery cycles through all 4 faults
        self.fault_cycle = ["Overheating", "Overvoltage", "Undervoltage", "Overcurrent"]
        random.shuffle(self.fault_cycle)
        self.fault_index = 0

    # ── Normal-phase evolution ────────────────────────────────────────────────

    def step_normal(self):
        """Small random-walk drift — realistic healthy operation."""
        self.voltage     += random.gauss(0, 0.008)
        self.current     += random.gauss(0, 0.04)
        self.temperature += random.gauss(0, 0.08)
        self.soc         += np.random.normal(-0.002, 0.002)
        self.resistance  += np.random.normal(0.0,    0.00008)

    def maybe_start_event(self):
        """Decide whether to begin a new fault event."""
        if self.phase != "normal":
            return
        if self.cooldown > 0:
            self.cooldown -= 1
            return
        self.next_event_countdown -= 1
        if self.next_event_countdown > 0:
            return

        # Begin prefault
        self.phase        = "prefault"
        self.target_fault = self.fault_cycle[self.fault_index % len(self.fault_cycle)]
        self.fault_index += 1
        self.prefault_steps_left = random.randint(MIN_PREFLT, MAX_PREFLT)
        self.fault_steps_left    = random.randint(MIN_FAULT, MAX_FAULT)
        self.next_event_countdown = max(
            60, int(np.random.exponential(EVENT_INTERVAL_MEAN))
        )

    # ── Prefault-phase evolution ──────────────────────────────────────────────

    def apply_prefault(self):
        """
        Gradual ramp toward fault territory.
        Signals cross rule thresholds *during fault*, not prefault.
        Labelled Normal — represents early-warning window.
        """
        t = self.target_fault
        if t == "Overheating":
            self.temperature += np.random.normal(0.20, 0.03)
            self.current     += np.random.normal(0.025, 0.01)
            self.resistance  += np.random.normal(0.0003, 0.0001)
            self.voltage     += np.random.normal(-0.003, 0.001)

        elif t == "Overvoltage":
            self.voltage     += np.random.normal(0.012, 0.002)
            self.temperature += np.random.normal(0.04, 0.02)
            self.resistance  += np.random.normal(0.0002, 0.0001)

        elif t == "Undervoltage":
            self.voltage     += np.random.normal(-0.014, 0.002)
            self.current     += np.random.normal(0.015, 0.01)
            self.soc         += np.random.normal(-0.04, 0.01)
            self.resistance  += np.random.normal(0.0004, 0.0001)

        elif t == "Overcurrent":
            self.current     += np.random.normal(0.18, 0.035)
            self.temperature += np.random.normal(0.08, 0.02)
            self.voltage     += np.random.normal(-0.005, 0.001)

        self.prefault_steps_left -= 1
        self.current_fault = NORMAL_LABEL          # still labelled Normal
        if self.prefault_steps_left <= 0:
            self.phase = "fault"

    # ── Fault-phase evolution ─────────────────────────────────────────────────

    def apply_fault(self):
        """
        Active fault — signals exceed rule thresholds clearly.
        Resistance rises in all fault types (physical degradation).
        """
        t = self.target_fault
        if t == "Overheating":
            self.temperature += np.random.normal(0.65, 0.09)
            self.current     += np.random.normal(0.06, 0.02)
            self.resistance  += np.random.normal(0.0012, 0.0002)
            self.voltage     += np.random.normal(-0.005, 0.001)

        elif t == "Overvoltage":
            self.voltage     += np.random.normal(0.030, 0.004)
            self.temperature += np.random.normal(0.09, 0.03)
            self.resistance  += np.random.normal(0.0008, 0.0001)
            self.soc         += np.random.normal(0.03, 0.01)

        elif t == "Undervoltage":
            self.voltage     += np.random.normal(-0.035, 0.005)
            self.current     += np.random.normal(0.02, 0.02)
            self.temperature += np.random.normal(0.03, 0.02)
            self.soc         += np.random.normal(-0.06, 0.01)
            self.resistance  += np.random.normal(0.0015, 0.0002)

        elif t == "Overcurrent":
            self.current     += np.random.normal(0.45, 0.06)
            self.temperature += np.random.normal(0.18, 0.03)
            self.voltage     += np.random.normal(-0.007, 0.002)
            self.resistance  += np.random.normal(0.0010, 0.0002)

        self.fault_steps_left -= 1
        self.current_fault     = self.target_fault

        if self.fault_steps_left <= 0:
            self.phase         = "normal"
            self.current_fault = NORMAL_LABEL
            self.target_fault  = NORMAL_LABEL
            self.cooldown      = random.randint(MIN_COOLDOWN, MAX_COOLDOWN)

    # ── Emit row ──────────────────────────────────────────────────────────────

    def emit(self) -> dict:
        """Clamp all signals, add sensor noise, advance timestamp."""
        self.voltage     = clamp(self.voltage,     *VOLTAGE_RANGE)
        self.current     = clamp(self.current,     *CURRENT_RANGE)
        self.temperature = clamp(self.temperature, *TEMPERATURE_RANGE)
        self.soc         = clamp(self.soc,         *SOC_RANGE)
        self.resistance  = clamp(self.resistance,  *RESISTANCE_RANGE)
        self.timestamp  += timedelta(seconds=STEP_SECONDS)

        # Sensor noise — added at measurement, not in state
        return {
            "timestamp":   self.timestamp.isoformat(sep=" "),
            "battery_id":  self.battery_id,
            "voltage":     round(self.voltage     + np.random.normal(0, 0.003),  4),
            "current":     round(self.current     + np.random.normal(0, 0.012),  4),
            "temperature": round(self.temperature + np.random.normal(0, 0.035),  4),
            "soc":         round(self.soc         + np.random.normal(0, 0.012),  4),
            "resistance":  round(self.resistance  + np.random.normal(0, 0.0001), 6),
            "fault":       self.current_fault,
        }


# ─── Main ──────────────────────────────────────────────────────────────────────

def main():
    start_time = datetime(2025, 1, 1, 0, 0, 0)
    batteries  = [BatteryState(i + 1, start_time) for i in range(NUM_BATTERIES)]
    rows       = []

    for step in range(TOTAL_SECONDS):
        for battery in batteries:
            if battery.phase == "normal":
                battery.step_normal()
                battery.maybe_start_event()
            elif battery.phase == "prefault":
                battery.apply_prefault()
            else:
                battery.apply_fault()
            rows.append(battery.emit())

        if step % 50_000 == 0:
            print(f"  Step {step:,} / {TOTAL_SECONDS:,}")

    df = pd.DataFrame(rows)
    df.to_csv(DATASET_PATH, index=False)

    total   = len(df)
    n_fault = (df["fault"] != NORMAL_LABEL).sum()
    print(f"\nSaved  → {DATASET_PATH}")
    print(f"Shape  → {df.shape}")
    print(f"Fault  → {n_fault:,} / {total:,}  ({n_fault/total:.2%})")
    print(f"\nFault counts:\n{df['fault'].value_counts()}")


if __name__ == "__main__":
    main()