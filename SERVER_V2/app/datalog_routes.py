from datetime import datetime
from flask import jsonify, request
from sqlalchemy import select, desc
from extensions import db
from models import MqttData

MAX_ROWS = 10000  # safety cap — enough for long time ranges (~3h at 1pt/sec)


def register_datalog_routes(app):
    @app.route("/api/datalogs", methods=["GET"])
    def get_datalogs():
        start_date  = request.args.get("start")
        end_date    = request.args.get("end")
        battery_id  = request.args.get("battery_id")

        try:
            stmt = select(MqttData)

            if start_date:
                try:
                    stmt = stmt.where(MqttData.ts >= datetime.fromisoformat(start_date))
                except ValueError:
                    return jsonify({"error": "Invalid start date format. Use ISO 8601."}), 400

            if end_date:
                try:
                    stmt = stmt.where(MqttData.ts <= datetime.fromisoformat(end_date))
                except ValueError:
                    return jsonify({"error": "Invalid end date format. Use ISO 8601."}), 400

            if battery_id and battery_id.lower() != "all":
                try:
                    stmt = stmt.where(MqttData.battery_id == int(battery_id))
                except ValueError:
                    return jsonify({"error": "battery_id must be an integer."}), 400

            stmt = stmt.order_by(desc(MqttData.ts)).limit(MAX_ROWS)

            logs = db.session.execute(stmt).scalars().all()

            data = [
                {
                    "timestamp":     log.ts.isoformat(sep=" ", timespec="seconds"),
                    "current":       float(log.current)     if log.current     is not None else None,
                    "temperature":   float(log.temperature) if log.temperature is not None else None,
                    "voltage":       float(log.voltage)     if log.voltage     is not None else None,
                    "soc":           float(log.soc)         if log.soc         is not None else None,
                    "resistance":    float(log.resistance)  if log.resistance  is not None else None,
                    "ml_label":      log.ml_label,
                    "confidence_pct": float(log.confidence_pct) if log.confidence_pct is not None else None,
                    "anomaly_score": float(log.anomaly_score)  if log.anomaly_score  is not None else None,
                    "batteryId":     str(log.battery_id),
                }
                for log in logs
            ]

            return jsonify(data), 200

        except Exception as exc:
            db.session.rollback()
            print(f"[datalog_routes] ERROR: {exc}")
            return jsonify({"error": "Failed to fetch datalogs. Database may be unavailable."}), 500