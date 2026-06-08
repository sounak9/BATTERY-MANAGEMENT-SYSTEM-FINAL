import React, { useEffect, useState } from "react";
import { fetchDatalogs } from "../api/datalogs.js";
import { useTheme } from "../context/ThemeContext";

export default function DataLogs() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [batteryId, setBatteryId] = useState("All");
  const [batteryIds, setBatteryIds] = useState([]);

  const loadLogs = async (filters = {}) => {
    setLoading(true);
    try {
      const data = await fetchDatalogs(filters);
      setLogs(data);
      setBatteryIds([
        ...new Set(data.map((log) => log.batteryId).filter(Boolean)),
      ]);
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleFilter = () => {
    loadLogs({ start: startDate, end: endDate, batteryId });
  };

  const handleDownloadCSV = () => {
    const csvData = [
      [
        "Timestamp",
        "Current (A)",
        "Temperature (deg C)",
        "Voltage (V)",
        "SOC (%)",
        "Battery ID",
        "ML Label",
        "Confidence (%)",
      ],
      ...logs.map((log) => [
        log.timestamp,
        log.current,
        log.temperature,
        log.voltage,
        log.soc ?? "",
        log.batteryId,
        log.ml_label ?? "",
        log.confidence_pct != null
          ? `${Number(log.confidence_pct).toFixed(1)}%`
          : "",
      ]),
    ]
      .map((row) => row.join(","))
      .join("\n");

    const blob = new Blob([csvData], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute("download", "datalogs.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      <section className="dashboard-surface rounded-lg p-5 md:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="section-title">Data Logs</h2>
            <p className="section-subtitle">
              Review historical sensor readings and export filtered records.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex">
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="field"
              aria-label="Start date"
            />
            <input
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="field"
              aria-label="End date"
            />
            <select
              value={batteryId}
              onChange={(event) => setBatteryId(event.target.value)}
              className="field"
              aria-label="Battery"
            >
              <option value="All">All Batteries</option>
              {batteryIds.map((id) => (
                <option key={id} value={id}>{`Battery ${id}`}</option>
              ))}
            </select>
            <button onClick={handleFilter} className="button-primary">
              Filter
            </button>
            <button onClick={handleDownloadCSV} className="button-secondary">
              Download CSV
            </button>
          </div>
        </div>
      </section>

      <section className="table-shell">
        <div className="max-h-[calc(100vh-280px)] overflow-auto">
          {loading ? (
            <div className="flex h-32 items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/20 border-t-cyan-300" />
            </div>
          ) : logs.length === 0 ? (
            <div className="flex h-32 items-center justify-center text-slate-400 text-sm">
              No logs found.
            </div>
          ) : (
            <table className={`min-w-full divide-y ${isDark ? "divide-white/10" : "divide-gray-200"}`}>
              <thead className={`sticky top-0 backdrop-blur-sm ${isDark ? "bg-slate-800/50" : "bg-gray-50/90"}`}>
                <tr>
                  <th className="table-head-cell">Timestamp</th>
                  <th className="table-head-cell">Current (A)</th>
                  <th className="table-head-cell">Temperature (°C)</th>
                  <th className="table-head-cell">Voltage (V)</th>
                  <th className="table-head-cell">SOC (%)</th>
                  <th className="table-head-cell">Battery ID</th>
                  <th className="table-head-cell">ML Label</th>
                  <th className="table-head-cell">Confidence (%)</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? "divide-white/10" : "divide-gray-100"}`}>
                {logs.map((log, idx) => (
                  <tr key={idx} className={`transition ${isDark ? "hover:bg-white/5" : "hover:bg-gray-50"}`}>
                    <td className="table-cell">{log.timestamp}</td>
                    <td className="table-cell">{log.current}</td>
                    <td className="table-cell">{log.temperature}</td>
                    <td className="table-cell">{log.voltage}</td>
                    <td className="table-cell">{log.soc ?? "—"}</td>
                    <td className="table-cell">{log.batteryId}</td>
                    <td className="table-cell">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                          !log.ml_label || log.ml_label === "normal"
                            ? "bg-green-500/15 text-green-300"
                            : log.ml_label === "collecting"
                              ? "bg-slate-500/20 text-slate-300"
                              : "bg-red-500/15 text-red-300"
                        }`}
                      >
                        {log.ml_label ?? "—"}
                      </span>
                    </td>
                    <td className="table-cell">
                      {log.confidence_pct != null
                        ? `${Number(log.confidence_pct).toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
