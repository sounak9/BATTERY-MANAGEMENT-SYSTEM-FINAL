from datetime import datetime, timedelta

from models import MqttData, BattFaultLog
from extensions import db


def build_battery_context(user):
    """
    Build structured DB-backed context for LLM.
    Includes latest readings per battery + recent faults.
    """

    # Latest reading per battery (not 10 random rows)
    latest_per_battery = []
    for batt_id in range(1, 5):
        row = (
            db.session.query(MqttData)
            .filter(MqttData.battery_id == batt_id)
            .order_by(MqttData.ts.desc())
            .first()
        )
        if row:
            latest_per_battery.append(row)

    # Recent faults in last 30 minutes
    fault_window = datetime.utcnow() - timedelta(minutes=30)
    recent_faults = (
        db.session.query(BattFaultLog)
        .filter(BattFaultLog.detected_at >= fault_window)
        .order_by(BattFaultLog.detected_at.desc())
        .limit(10)
        .all()
    )

    context = "=== CURRENT BATTERY READINGS ===\n"

    for d in latest_per_battery:
        status = d.ml_label or "unknown"
        conf = float(d.confidence_pct) if d.confidence_pct else 0.0
        context += (
            f"\nBattery {d.battery_id}:\n"
            f"- Voltage     : {d.voltage} V\n"
            f"- Current     : {d.current} A\n"
            f"- Temperature : {d.temperature} C\n"
            f"- SOC         : {d.soc}%\n"
            f"- Resistance  : {d.resistance} Ohm\n"
            f"- ML Status   : {status}\n"
            f"- Confidence  : {conf:.1f}%\n"
        )

    context += "\n=== RECENT FAULTS (LAST 30 MINUTES) ===\n"

    if recent_faults:
        for f in recent_faults:
            conf = float(f.confidence_pct) if f.confidence_pct else 0.0
            anomaly = float(f.anomaly_score) if f.anomaly_score else 0.0
            context += (
                f"\nBattery {f.batt_uid}:\n"
                f"- Fault Type   : {f.fault_type}\n"
                f"- Severity     : {f.severity}\n"
                f"- Confidence   : {conf:.1f}%\n"
                f"- Anomaly Score: {anomaly:.4f}\n"
                f"- Predicted By : {f.predicted_by}\n"
                f"- Detected At  : {f.detected_at}\n"
            )
    else:
        context += "No recent faults detected.\n"

    return context
