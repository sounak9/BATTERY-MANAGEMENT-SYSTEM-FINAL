import React, { useCallback, useEffect, useState } from "react";
import { getFaultLogs, getFaultLogsCSV } from "../api/faultlogs";
import { useTheme } from "../context/ThemeContext";

export default function FaultLogs() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [logs, setLogs] = useState([]);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [batteryId, setBatteryId] = useState("all");
  const [faultType, setFaultType] = useState("all");

  const fetchLogs = useCallback(async () => {
    try {
      const data = await getFaultLogs({
        start,
        end,
        battery_id: batteryId,
        fault_type: faultType,
      });
      setLogs(data);
    } catch (err) {
      console.error(err);
      setLogs([]);
    }
  }, [batteryId, end, faultType, start]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="space-y-6">
      <section className="dashboard-surface rounded-lg p-5 md:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h1 className="section-title">Fault Logs</h1>
            <p className="section-subtitle">
              Track detected battery faults, severity, and recommended resolution.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:flex">
            <input
              type="date"
              className="field"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              aria-label="Start date"
            />
            <input
              type="date"
              className="field"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              aria-label="End date"
            />
            <select
              className="field"
              value={batteryId}
              onChange={(event) => setBatteryId(event.target.value)}
              aria-label="Battery"
            >
              <option value="all">All Batteries</option>
              <option value="1">Battery 1</option>
              <option value="2">Battery 2</option>
              <option value="3">Battery 3</option>
              <option value="4">Battery 4</option>
            </select>
            <select
              className="field"
              value={faultType}
              onChange={(event) => setFaultType(event.target.value)}
              aria-label="Fault type"
            >
              <option value="all">All Fault Types</option>
              <option value="over_temperature">Over Temperature</option>
              <option value="over_voltage">Over Voltage</option>
              <option value="under_voltage">Under Voltage</option>
              <option value="over_current">Over Current</option>
            </select>
            <button onClick={fetchLogs} className="button-primary">
              Filter
            </button>
            <a href={getFaultLogsCSV()} className="button-secondary">
              Download CSV
            </a>
          </div>
        </div>
      </section>

      <section className="table-shell">
        <div className="overflow-auto">
          <table className={`min-w-full divide-y text-left ${isDark ? "divide-white/10" : "divide-gray-200"}`}>
            <thead className={isDark ? "bg-slate-800/60" : "bg-gray-50"}>
              <tr>
                <th className="table-head-cell">Detected At</th>
                <th className="table-head-cell">Battery ID</th>
                <th className="table-head-cell">Fault Type</th>
                <th className="table-head-cell">Severity</th>
                <th className="table-head-cell">Confidence (%)</th>
                <th className="table-head-cell">Anomaly Score</th>
                <th className="table-head-cell">Predicted By</th>
              </tr>
            </thead>

            <tbody className={`divide-y ${isDark ? "divide-white/10" : "divide-gray-100"}`}>
              {logs.map((log) => (
                <tr key={log.fault_id} className={`transition ${isDark ? "hover:bg-white/5" : "hover:bg-gray-50"}`}>
                  <td className="table-cell">{log.detected_at}</td>
                  <td className="table-cell">{log.battery_id}</td>
                  <td className="table-cell">{log.fault_type}</td>
                  <td className="table-cell">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        log.severity === "Critical"
                          ? "bg-red-500/15 text-red-300"
                          : log.severity === "High"
                            ? "bg-orange-500/15 text-orange-300"
                            : "bg-yellow-500/15 text-yellow-300"
                      }`}
                    >
                      {log.severity}
                    </span>
                  </td>
                  <td className="table-cell">
                    {log.confidence_pct != null
                      ? `${Number(log.confidence_pct).toFixed(1)}%`
                      : "—"}
                  </td>
                  <td className="table-cell">
                    {log.anomaly_score != null
                      ? Number(log.anomaly_score).toFixed(4)
                      : "—"}
                  </td>
                  <td className="table-cell">{log.predicted_by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
