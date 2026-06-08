"""
analytics_routes.py - Aggregated battery statistics for the Analytics page.

Endpoints:
  GET /api/analytics/stats          -> per-battery fault counts, latest readings, summaries
  POST /api/analytics/ai-report     -> AI-generated report for a specific battery
"""

from datetime import datetime, timedelta

from flask import jsonify, request
from sqlalchemy import func

from extensions import db
from models import BattFaultLog, MqttData


def register_analytics_routes(app):

    # ── Per-battery statistics ────────────────────────────────────────────
    @app.route("/api/analytics/stats", methods=["GET"])
    def analytics_stats():
        """
        Returns aggregated stats for each battery:
          - total faults, faults by type, faults by severity
          - latest reading snapshot (voltage, current, temp, soc, resistance)
          - averages over the requested period
          - first and last reading timestamps
        Query params:
          days  - lookback window in days (default 30)
        """
        days = int(request.args.get("days", 30))
        cutoff = datetime.utcnow() - timedelta(days=days)

        batteries = {}

        for batt_id in range(1, 5):
            # ── Fault aggregation ────────────────────────────────────────
            fault_query = (
                db.session.query(BattFaultLog)
                .filter(
                    BattFaultLog.batt_uid == batt_id,
                    BattFaultLog.detected_at >= cutoff,
                )
            )

            total_faults = fault_query.count()

            # By type
            fault_by_type = {}
            type_rows = (
                db.session.query(
                    BattFaultLog.fault_type,
                    func.count(BattFaultLog.fault_id),
                )
                .filter(
                    BattFaultLog.batt_uid == batt_id,
                    BattFaultLog.detected_at >= cutoff,
                )
                .group_by(BattFaultLog.fault_type)
                .all()
            )
            for ft, cnt in type_rows:
                fault_by_type[ft] = cnt

            # By severity
            fault_by_severity = {}
            sev_rows = (
                db.session.query(
                    BattFaultLog.severity,
                    func.count(BattFaultLog.fault_id),
                )
                .filter(
                    BattFaultLog.batt_uid == batt_id,
                    BattFaultLog.detected_at >= cutoff,
                )
                .group_by(BattFaultLog.severity)
                .all()
            )
            for sv, cnt in sev_rows:
                fault_by_severity[sv] = cnt

            # Recent faults (last 5)
            recent_faults = (
                db.session.query(BattFaultLog)
                .filter(
                    BattFaultLog.batt_uid == batt_id,
                    BattFaultLog.detected_at >= cutoff,
                )
                .order_by(BattFaultLog.detected_at.desc())
                .limit(5)
                .all()
            )
            recent_fault_list = [
                {
                    "fault_type": f.fault_type,
                    "severity": f.severity,
                    "confidence_pct": float(f.confidence_pct) if f.confidence_pct else 0,
                    "detected_at": f.detected_at.isoformat(sep=" ", timespec="seconds"),
                }
                for f in recent_faults
            ]

            # ── Reading aggregation ──────────────────────────────────────
            agg = (
                db.session.query(
                    func.avg(MqttData.voltage).label("avg_voltage"),
                    func.avg(MqttData.current).label("avg_current"),
                    func.avg(MqttData.temperature).label("avg_temperature"),
                    func.avg(MqttData.soc).label("avg_soc"),
                    func.avg(MqttData.resistance).label("avg_resistance"),
                    func.min(MqttData.voltage).label("min_voltage"),
                    func.max(MqttData.voltage).label("max_voltage"),
                    func.min(MqttData.temperature).label("min_temperature"),
                    func.max(MqttData.temperature).label("max_temperature"),
                    func.min(MqttData.current).label("min_current"),
                    func.max(MqttData.current).label("max_current"),
                    func.count(MqttData.id).label("total_readings"),
                )
                .filter(
                    MqttData.battery_id == batt_id,
                    MqttData.ts >= cutoff,
                )
                .first()
            )

            # Latest reading
            latest = (
                db.session.query(MqttData)
                .filter(MqttData.battery_id == batt_id)
                .order_by(MqttData.ts.desc())
                .first()
            )

            # Fault timeline (daily counts for chart)
            daily_faults = []
            daily_rows = (
                db.session.query(
                    func.date(BattFaultLog.detected_at).label("day"),
                    func.count(BattFaultLog.fault_id).label("cnt"),
                )
                .filter(
                    BattFaultLog.batt_uid == batt_id,
                    BattFaultLog.detected_at >= cutoff,
                )
                .group_by(func.date(BattFaultLog.detected_at))
                .order_by(func.date(BattFaultLog.detected_at))
                .all()
            )
            for day, cnt in daily_rows:
                daily_faults.append({"date": str(day), "count": cnt})

            def safe_float(val):
                return round(float(val), 3) if val is not None else None

            batteries[str(batt_id)] = {
                "battery_id": batt_id,
                "total_faults": total_faults,
                "fault_by_type": fault_by_type,
                "fault_by_severity": fault_by_severity,
                "recent_faults": recent_fault_list,
                "daily_faults": daily_faults,
                "total_readings": agg.total_readings if agg else 0,
                "averages": {
                    "voltage": safe_float(agg.avg_voltage) if agg else None,
                    "current": safe_float(agg.avg_current) if agg else None,
                    "temperature": safe_float(agg.avg_temperature) if agg else None,
                    "soc": safe_float(agg.avg_soc) if agg else None,
                    "resistance": safe_float(agg.avg_resistance) if agg else None,
                },
                "ranges": {
                    "voltage": [safe_float(agg.min_voltage), safe_float(agg.max_voltage)] if agg else None,
                    "current": [safe_float(agg.min_current), safe_float(agg.max_current)] if agg else None,
                    "temperature": [safe_float(agg.min_temperature), safe_float(agg.max_temperature)] if agg else None,
                },
                "latest": {
                    "voltage": safe_float(latest.voltage) if latest else None,
                    "current": safe_float(latest.current) if latest else None,
                    "temperature": safe_float(latest.temperature) if latest else None,
                    "soc": safe_float(latest.soc) if latest else None,
                    "resistance": safe_float(latest.resistance) if latest else None,
                    "ml_label": latest.ml_label if latest else None,
                    "confidence_pct": safe_float(latest.confidence_pct) if latest else None,
                    "timestamp": latest.ts.isoformat() if latest else None,
                } if latest else None,
            }

        return jsonify({
            "days": days,
            "generated_at": datetime.utcnow().isoformat(),
            "batteries": batteries,
        }), 200

    # ── AI-generated report ───────────────────────────────────────────────
    @app.route("/api/analytics/ai-report", methods=["POST"])
    def analytics_ai_report():
        """
        Generate an AI-written analysis report for a battery.
        Body: { "battery_id": 1, "days": 30 }
        Returns: { "report": "..." }
        """
        body = request.get_json(silent=True) or {}
        batt_id = int(body.get("battery_id", 1))
        days = int(body.get("days", 30))
        cutoff = datetime.utcnow() - timedelta(days=days)

        # Build context for AI
        agg = (
            db.session.query(
                func.avg(MqttData.voltage).label("avg_v"),
                func.avg(MqttData.current).label("avg_i"),
                func.avg(MqttData.temperature).label("avg_t"),
                func.avg(MqttData.soc).label("avg_soc"),
                func.count(MqttData.id).label("count"),
                func.min(MqttData.voltage).label("min_v"),
                func.max(MqttData.voltage).label("max_v"),
                func.min(MqttData.temperature).label("min_t"),
                func.max(MqttData.temperature).label("max_t"),
            )
            .filter(MqttData.battery_id == batt_id, MqttData.ts >= cutoff)
            .first()
        )

        faults = (
            db.session.query(BattFaultLog)
            .filter(BattFaultLog.batt_uid == batt_id, BattFaultLog.detected_at >= cutoff)
            .order_by(BattFaultLog.detected_at.desc())
            .all()
        )

        fault_summary = {}
        for f in faults:
            fault_summary[f.fault_type] = fault_summary.get(f.fault_type, 0) + 1

        def sf(v):
            return round(float(v), 3) if v is not None else "N/A"

        context = (
            f"=== Battery {batt_id} Report Data (Last {days} days) ===\n"
            f"Total readings: {agg.count if agg else 0}\n"
            f"Avg Voltage: {sf(agg.avg_v)}V | Range: {sf(agg.min_v)}-{sf(agg.max_v)}V\n"
            f"Avg Current: {sf(agg.avg_i)}A\n"
            f"Avg Temperature: {sf(agg.avg_t)}C | Range: {sf(agg.min_t)}-{sf(agg.max_t)}C\n"
            f"Avg SOC: {sf(agg.avg_soc)}%\n"
            f"Total faults: {len(faults)}\n"
            f"Fault breakdown: {fault_summary}\n"
        )

        if faults:
            context += "\nRecent faults:\n"
            for f in faults[:10]:
                conf = float(f.confidence_pct) if f.confidence_pct else 0
                context += (
                    f"  - {f.fault_type} | severity={f.severity} | "
                    f"confidence={conf:.1f}% | at={f.detected_at}\n"
                )

        prompt = (
            f"Write a professional battery health analysis report for Battery {batt_id} "
            f"covering the last {days} days. Include sections: Executive Summary, "
            f"Performance Metrics, Fault Analysis, Risk Assessment, and Recommendations. "
            f"Be specific with numbers from the data. Keep it concise but thorough.\n\n"
            f"{context}"
        )

        # Use the existing Ollama chat service
        try:
            from chatbot.chat_service import generate_llm_response
            report = generate_llm_response(user_message=prompt, context="")
        except Exception as exc:
            report = (
                f"Battery {batt_id} - Automated Report (Last {days} days)\n\n"
                f"Total readings collected: {agg.count if agg else 0}\n"
                f"Total faults detected: {len(faults)}\n\n"
                f"Average Voltage: {sf(agg.avg_v)}V\n"
                f"Average Current: {sf(agg.avg_i)}A\n"
                f"Average Temperature: {sf(agg.avg_t)}C\n"
                f"Average SOC: {sf(agg.avg_soc)}%\n\n"
                f"Fault breakdown: {fault_summary}\n\n"
                f"Note: AI report generation unavailable ({exc}). "
                f"Showing raw statistics instead."
            )

        return jsonify({"report": report, "battery_id": batt_id, "days": days}), 200
