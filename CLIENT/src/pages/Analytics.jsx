import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { io } from "socket.io-client";
import Chart from "chart.js/auto";
import { getBackendOrigin } from "../lib/backend";
import { fetchAnalyticsStats, fetchAiReport } from "../api/analytics";
import { useTheme } from "../context/ThemeContext";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const API_BASE = getBackendOrigin();

const FAULT_COLORS = {
  over_voltage: "#f97316",
  under_voltage: "#8b5cf6",
  over_temperature: "#ef4444",
  over_current: "#eab308",
};
const FAULT_LABELS = {
  over_voltage: "Over Voltage",
  under_voltage: "Under Voltage",
  over_temperature: "Over Temperature",
  over_current: "Over Current",
};
const SEVERITY_COLORS = { Critical: "#ef4444", High: "#f97316", Medium: "#eab308" };
const BATTERY_COLORS = ["#22d3ee", "#34d399", "#f97316", "#a78bfa"];

const periodOptions = [
  { label: "7 Days", value: 7 },
  { label: "30 Days", value: 30 },
  { label: "90 Days", value: 90 },
  { label: "All Time", value: 365 },
];

/* ─────────────────────────────────────────────────────────────────────── */
/*  Chart wrapper – creates/destroys a Chart.js instance                 */
/* ─────────────────────────────────────────────────────────────────────── */
function ChartCanvas({ id, config, height = "280px" }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current || !config) return;
    if (chartRef.current) chartRef.current.destroy();
    chartRef.current = new Chart(canvasRef.current.getContext("2d"), config);
    return () => { if (chartRef.current) chartRef.current.destroy(); };
  }, [config]);

  return (
    <div style={{ height }} className="w-full">
      <canvas ref={canvasRef} id={id} className="block h-full w-full" />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────── */
/*  Main Analytics page                                                   */
/* ─────────────────────────────────────────────────────────────────────── */
export default function Analytics() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [stats, setStats] = useState(null);
  const [days, setDays] = useState(30);
  const [selectedBattery, setSelectedBattery] = useState("all");
  const [aiReport, setAiReport] = useState("");
  const [aiReportBatteryId, setAiReportBatteryId] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [liveData, setLiveData] = useState({});
  const liveBufferRef = useRef({});

  // ── Chart.js global defaults based on theme ──────────────────────────
  const gridColor = isDark ? "rgba(148,163,184,0.12)" : "rgba(0,0,0,0.08)";
  const tickColor = isDark ? "#94a3b8" : "#64748b";
  const legendColor = isDark ? "#e2e8f0" : "#1e293b";

  // ── Fetch stats ──────────────────────────────────────────────────────
  const loadStats = useCallback(async () => {
    try {
      const data = await fetchAnalyticsStats(days);
      setStats(data);
    } catch (e) {
      console.error("Stats load error:", e);
    }
  }, [days]);

  useEffect(() => { loadStats(); }, [loadStats]);

  // ── Live socket for real-time sparklines ─────────────────────────────
  useEffect(() => {
    const socket = io(API_BASE, {
      transports: ["polling", "websocket"],
      reconnectionAttempts: 5,
    });
    socket.on("battery_data", (p) => {
      const bid = String(p.battery_id);
      const buf = liveBufferRef.current[bid] || [];
      buf.push({
        ts: new Date(p.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        voltage: p.voltage,
        current: p.current,
        temperature: p.temperature,
        soc: p.soc,
      });
      if (buf.length > 60) buf.shift();
      liveBufferRef.current[bid] = buf;
      setLiveData({ ...liveBufferRef.current });
    });
    return () => socket.disconnect();
  }, []);

  // ── AI report ────────────────────────────────────────────────────────
  const generateReport = async (battId) => {
    setReportLoading(true);
    setAiReport("");
    setAiReportBatteryId(battId);
    try {
      const data = await fetchAiReport(battId, days);
      setAiReport(data.report);
    } catch (e) {
      setAiReport("Failed to generate report. Make sure Ollama is running.");
    } finally {
      setReportLoading(false);
    }
  };

  // ── Helper: capture a chart canvas as a data-URL image ────────────
  const captureChart = (canvasId) => {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;
    return canvas.toDataURL("image/png", 1.0);
  };

  // ── PDF download ─────────────────────────────────────────────────────
  const downloadPDF = (battId) => {
    if (!stats) return;
    const b = stats.batteries[String(battId)];
    if (!b) return;

    const doc = new jsPDF();
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const now = new Date().toLocaleString();
    let cursor = 22; // vertical position tracker

    const addFooters = () => {
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150);
        doc.text(
          `Battery Management System - Confidential | Page ${i}/${pageCount}`,
          14,
          ph - 10,
        );
      }
    };

    const ensureSpace = (needed) => {
      if (cursor + needed > ph - 20) {
        doc.addPage();
        cursor = 20;
      }
    };

    // ── Page 1: Title + tables ──────────────────────────────────────
    doc.setFontSize(22);
    doc.setTextColor(15, 23, 42);
    doc.text(`Battery ${battId} - Health Report`, 14, cursor);
    cursor += 10;

    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Generated: ${now}  |  Period: Last ${days} days`, 14, cursor);
    cursor += 5;
    doc.setDrawColor(200);
    doc.line(14, cursor, pw - 14, cursor);
    cursor += 10;

    // Latest snapshot
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Current Status", 14, cursor);
    cursor += 2;

    autoTable(doc, {
      startY: cursor,
      head: [["Voltage (V)", "Current (A)", "Temp (C)", "SOC (%)", "Resistance", "ML Status", "Confidence"]],
      body: [[
        b.latest?.voltage ?? "N/A",
        b.latest?.current ?? "N/A",
        b.latest?.temperature ?? "N/A",
        b.latest?.soc ?? "N/A",
        b.latest?.resistance ?? "N/A",
        b.latest?.ml_label ?? "N/A",
        b.latest?.confidence_pct != null ? `${b.latest.confidence_pct}%` : "N/A",
      ]],
      theme: "grid",
      headStyles: { fillColor: [16, 185, 129], fontSize: 8 },
      bodyStyles: { fontSize: 9 },
      margin: { left: 14, right: 14 },
    });
    cursor = (doc.lastAutoTable?.finalY ?? cursor + 20) + 10;

    // Performance averages
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Performance Summary", 14, cursor);
    cursor += 2;

    autoTable(doc, {
      startY: cursor,
      head: [["Metric", "Average", "Min", "Max"]],
      body: [
        ["Voltage (V)", b.averages?.voltage ?? "N/A", b.ranges?.voltage?.[0] ?? "N/A", b.ranges?.voltage?.[1] ?? "N/A"],
        ["Current (A)", b.averages?.current ?? "N/A", b.ranges?.current?.[0] ?? "N/A", b.ranges?.current?.[1] ?? "N/A"],
        ["Temperature (C)", b.averages?.temperature ?? "N/A", b.ranges?.temperature?.[0] ?? "N/A", b.ranges?.temperature?.[1] ?? "N/A"],
        ["SOC (%)", b.averages?.soc ?? "N/A", "-", "-"],
      ],
      theme: "striped",
      headStyles: { fillColor: [14, 165, 233], fontSize: 8 },
      bodyStyles: { fontSize: 9 },
      margin: { left: 14, right: 14 },
    });
    cursor = (doc.lastAutoTable?.finalY ?? cursor + 30) + 10;

    // Fault summary
    ensureSpace(50);
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text("Fault Summary", 14, cursor);
    cursor += 2;

    const faultRows = Object.entries(b.fault_by_type || {}).map(([t, c]) => [
      FAULT_LABELS[t] || t, c,
    ]);
    if (faultRows.length === 0) faultRows.push(["No faults recorded", "-"]);

    autoTable(doc, {
      startY: cursor,
      head: [["Fault Type", "Count"]],
      body: faultRows,
      theme: "striped",
      headStyles: { fillColor: [239, 68, 68], fontSize: 8 },
      bodyStyles: { fontSize: 9 },
      margin: { left: 14, right: 14 },
    });
    cursor = (doc.lastAutoTable?.finalY ?? cursor + 25) + 10;

    // Severity breakdown
    const sevRows = Object.entries(b.fault_by_severity || {}).map(([s, c]) => [s, c]);
    if (sevRows.length > 0) {
      ensureSpace(40);
      doc.setFontSize(12);
      doc.setTextColor(15, 23, 42);
      doc.text("Severity Breakdown", 14, cursor);
      cursor += 2;

      autoTable(doc, {
        startY: cursor,
        head: [["Severity", "Count"]],
        body: sevRows,
        theme: "striped",
        headStyles: { fillColor: [249, 115, 22], fontSize: 8 },
        bodyStyles: { fontSize: 9 },
        margin: { left: 14, right: 14 },
      });
      cursor = (doc.lastAutoTable?.finalY ?? cursor + 25) + 10;
    }

    // Recent faults
    if (b.recent_faults && b.recent_faults.length > 0) {
      ensureSpace(50);
      doc.setFontSize(12);
      doc.setTextColor(15, 23, 42);
      doc.text("Recent Faults", 14, cursor);
      cursor += 2;

      autoTable(doc, {
        startY: cursor,
        head: [["Fault Type", "Severity", "Confidence", "Detected At"]],
        body: b.recent_faults.map((f) => [
          FAULT_LABELS[f.fault_type] || f.fault_type,
          f.severity,
          `${f.confidence_pct.toFixed(1)}%`,
          f.detected_at,
        ]),
        theme: "striped",
        headStyles: { fillColor: [139, 92, 246], fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        margin: { left: 14, right: 14 },
      });
      cursor = (doc.lastAutoTable?.finalY ?? cursor + 30) + 10;
    }

    // ── Page 2+: Charts ─────────────────────────────────────────────
    // Capture any visible charts for this battery
    const chartImages = [];

    // Live sparklines for this battery
    const voltChart = captureChart(`live-v-${battId}`);
    if (voltChart) chartImages.push({ title: "Live Voltage Trend", img: voltChart });

    const tempChart = captureChart(`live-t-${battId}`);
    if (tempChart) chartImages.push({ title: "Live Temperature Trend", img: tempChart });

    // Global charts (fault distribution, severity, daily trend)
    const doughnut = captureChart("faultDoughnut");
    if (doughnut) chartImages.push({ title: "Fault Type Distribution", img: doughnut });

    const sevBar = captureChart("severityBar");
    if (sevBar) chartImages.push({ title: "Severity Breakdown Chart", img: sevBar });

    const trend = captureChart("dailyTrend");
    if (trend) chartImages.push({ title: "Daily Fault Trend", img: trend });

    const compare = captureChart("battCompare");
    if (compare) chartImages.push({ title: "Battery Comparison", img: compare });

    if (chartImages.length > 0) {
      doc.addPage();
      cursor = 20;
      doc.setFontSize(16);
      doc.setTextColor(15, 23, 42);
      doc.text(`Battery ${battId} - Charts`, 14, cursor);
      cursor += 10;

      const chartW = pw - 28;
      const chartH = 70;

      chartImages.forEach((chart) => {
        ensureSpace(chartH + 18);
        doc.setFontSize(10);
        doc.setTextColor(60);
        doc.text(chart.title, 14, cursor);
        cursor += 4;
        try {
          doc.addImage(chart.img, "PNG", 14, cursor, chartW, chartH);
        } catch (e) {
          doc.setFontSize(8);
          doc.text("(chart capture unavailable)", 14, cursor + 10);
        }
        cursor += chartH + 10;
      });
    }

    // ── AI Report page ──────────────────────────────────────────────
    if (aiReport && aiReportBatteryId === battId) {
      doc.addPage();
      cursor = 20;
      doc.setFontSize(16);
      doc.setTextColor(15, 23, 42);
      doc.text(`Battery ${battId} - AI Analysis`, 14, cursor);
      cursor += 8;
      doc.setFontSize(9);
      doc.setTextColor(60);
      const lines = doc.splitTextToSize(aiReport, pw - 28);
      // Handle multi-page AI text
      lines.forEach((line) => {
        if (cursor > ph - 20) {
          doc.addPage();
          cursor = 20;
        }
        doc.text(line, 14, cursor);
        cursor += 4.5;
      });
    }

    addFooters();
    doc.save(`Battery_${battId}_Report_${days}d.pdf`);
  };

  // ── Chart configs ────────────────────────────────────────────────────
  const makeScales = () => ({
    x: { ticks: { color: tickColor, maxRotation: 45 }, grid: { color: gridColor } },
    y: { ticks: { color: tickColor }, grid: { color: gridColor } },
  });

  // Fault distribution doughnut
  const faultDoughnutConfig = useMemo(() => {
    if (!stats) return null;
    const bIds = selectedBattery === "all" ? ["1", "2", "3", "4"] : [selectedBattery];
    const totals = {};
    bIds.forEach((bid) => {
      const b = stats.batteries[bid];
      if (!b) return;
      Object.entries(b.fault_by_type || {}).forEach(([t, c]) => {
        totals[t] = (totals[t] || 0) + c;
      });
    });
    const types = Object.keys(totals);
    if (types.length === 0) return null;
    return {
      type: "doughnut",
      data: {
        labels: types.map((t) => FAULT_LABELS[t] || t),
        datasets: [{
          data: types.map((t) => totals[t]),
          backgroundColor: types.map((t) => FAULT_COLORS[t] || "#6b7280"),
          borderWidth: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { color: legendColor, padding: 16 } },
        },
      },
    };
  }, [stats, selectedBattery, legendColor]);

  // Severity bar chart
  const severityBarConfig = useMemo(() => {
    if (!stats) return null;
    const bIds = selectedBattery === "all" ? ["1", "2", "3", "4"] : [selectedBattery];
    const sevs = {};
    bIds.forEach((bid) => {
      const b = stats.batteries[bid];
      if (!b) return;
      Object.entries(b.fault_by_severity || {}).forEach(([s, c]) => {
        sevs[s] = (sevs[s] || 0) + c;
      });
    });
    const labels = Object.keys(sevs);
    if (labels.length === 0) return null;
    return {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "Faults",
          data: labels.map((s) => sevs[s]),
          backgroundColor: labels.map((s) => SEVERITY_COLORS[s] || "#6b7280"),
          borderRadius: 6,
          maxBarThickness: 48,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: makeScales(),
      },
    };
  }, [stats, selectedBattery, gridColor, tickColor]);

  // Daily fault trend (line)
  const dailyTrendConfig = useMemo(() => {
    if (!stats) return null;
    const bIds = selectedBattery === "all" ? ["1", "2", "3", "4"] : [selectedBattery];
    const dateMap = {};
    bIds.forEach((bid) => {
      const b = stats.batteries[bid];
      if (!b) return;
      (b.daily_faults || []).forEach((d) => {
        dateMap[d.date] = (dateMap[d.date] || 0) + d.count;
      });
    });
    const sorted = Object.entries(dateMap).sort(([a], [b]) => a.localeCompare(b));
    if (sorted.length === 0) return null;
    return {
      type: "line",
      data: {
        labels: sorted.map(([d]) => d),
        datasets: [{
          label: "Faults / Day",
          data: sorted.map(([, c]) => c),
          borderColor: "#ef4444",
          backgroundColor: "rgba(239,68,68,0.12)",
          tension: 0.35,
          fill: true,
          pointRadius: 3,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: legendColor } } },
        scales: makeScales(),
      },
    };
  }, [stats, selectedBattery, gridColor, tickColor, legendColor]);

  // Per-battery comparison bar
  const batteryCompareConfig = useMemo(() => {
    if (!stats) return null;
    const ids = ["1", "2", "3", "4"];
    return {
      type: "bar",
      data: {
        labels: ids.map((i) => `Battery ${i}`),
        datasets: [{
          label: "Total Faults",
          data: ids.map((i) => stats.batteries[i]?.total_faults || 0),
          backgroundColor: BATTERY_COLORS,
          borderRadius: 6,
          maxBarThickness: 56,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: makeScales(),
      },
    };
  }, [stats, gridColor, tickColor]);

  // Live sparkline configs per battery
  const liveChartConfigs = useMemo(() => {
    const configs = {};
    Object.entries(liveData).forEach(([bid, buf]) => {
      if (!buf || buf.length < 2) return;
      const labels = buf.map((p) => p.ts);
      configs[bid] = {
        voltage: {
          type: "line",
          data: {
            labels,
            datasets: [{
              label: "Voltage",
              data: buf.map((p) => p.voltage),
              borderColor: "#34d399",
              borderWidth: 2,
              pointRadius: 0,
              tension: 0.3,
              fill: false,
            }],
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { display: false },
              y: { ticks: { color: tickColor, font: { size: 9 } }, grid: { color: gridColor } },
            },
            animation: { duration: 200 },
          },
        },
        temperature: {
          type: "line",
          data: {
            labels,
            datasets: [{
              label: "Temperature",
              data: buf.map((p) => p.temperature),
              borderColor: "#fb7185",
              borderWidth: 2,
              pointRadius: 0,
              tension: 0.3,
              fill: false,
            }],
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { display: false },
              y: { ticks: { color: tickColor, font: { size: 9 } }, grid: { color: gridColor } },
            },
            animation: { duration: 200 },
          },
        },
      };
    });
    return configs;
  }, [liveData, gridColor, tickColor]);

  if (!stats) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-cyan-400 border-t-transparent" />
      </div>
    );
  }

  const battIds = selectedBattery === "all" ? ["1", "2", "3", "4"] : [selectedBattery];
  const totalFaults = battIds.reduce((s, id) => s + (stats.batteries[id]?.total_faults || 0), 0);
  const totalReadings = battIds.reduce((s, id) => s + (stats.batteries[id]?.total_readings || 0), 0);

  /* ── Card style helper ─────────────────────────────────────────────── */
  const card = `rounded-xl p-5 shadow-lg transition-colors duration-300 ${
    isDark
      ? "bg-slate-800/80 border border-white/5"
      : "bg-white border border-gray-200"
  }`;
  const cardTitle = `text-sm font-semibold mb-3 ${isDark ? "text-slate-300" : "text-gray-600"}`;
  const statBig = `text-3xl font-extrabold ${isDark ? "text-white" : "text-gray-900"}`;
  const statSub = `text-xs mt-1 ${isDark ? "text-slate-400" : "text-gray-500"}`;
  const selectClass = `field ${isDark ? "bg-slate-700/60 text-white" : "bg-gray-100 text-gray-900"}`;

  return (
    <div className="space-y-6">
      {/* ── Page header + filters ─────────────────────────────────────── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className={`text-xs font-bold uppercase tracking-[0.2em] ${isDark ? "text-cyan-300" : "text-cyan-700"}`}>
            Analytics
          </p>
          <h2 className={`text-2xl font-bold ${isDark ? "text-white" : "text-gray-900"}`}>
            Battery Performance & Reports
          </h2>
          <p className={statSub}>
            {totalReadings.toLocaleString()} readings | {totalFaults} faults in last {days} days
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <select
            value={selectedBattery}
            onChange={(e) => setSelectedBattery(e.target.value)}
            className={selectClass}
          >
            <option value="all">All Batteries</option>
            {[1, 2, 3, 4].map((id) => (
              <option key={id} value={String(id)}>Battery {id}</option>
            ))}
          </select>

          <div className="flex gap-1.5">
            {periodOptions.map((p) => (
              <button
                key={p.value}
                onClick={() => setDays(p.value)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  days === p.value
                    ? "bg-cyan-500 text-white shadow-lg"
                    : isDark
                      ? "bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
                      : "bg-gray-200 text-gray-700 hover:bg-gray-300"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Stat cards row ────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className={card}>
          <p className={cardTitle}>Total Faults</p>
          <p className={statBig}>{totalFaults}</p>
          <p className={statSub}>Last {days} days</p>
        </div>
        <div className={card}>
          <p className={cardTitle}>Total Readings</p>
          <p className={statBig}>{totalReadings.toLocaleString()}</p>
          <p className={statSub}>Data points collected</p>
        </div>
        <div className={card}>
          <p className={cardTitle}>Batteries Active</p>
          <p className={statBig}>
            {Object.values(stats.batteries).filter((b) => b.latest).length}
          </p>
          <p className={statSub}>Reporting data</p>
        </div>
        <div className={card}>
          <p className={cardTitle}>Avg Confidence</p>
          <p className={statBig}>
            {(() => {
              const vals = Object.values(stats.batteries)
                .map((b) => b.latest?.confidence_pct)
                .filter(Boolean);
              return vals.length
                ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) + "%"
                : "N/A";
            })()}
          </p>
          <p className={statSub}>ML model confidence</p>
        </div>
      </div>

      {/* ── Charts grid ───────────────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Fault Distribution Doughnut */}
        <div className={card}>
          <p className={cardTitle}>Fault Type Distribution</p>
          {faultDoughnutConfig ? (
            <ChartCanvas id="faultDoughnut" config={faultDoughnutConfig} height="260px" />
          ) : (
            <p className={`text-center py-12 ${isDark ? "text-slate-500" : "text-gray-400"}`}>No faults in period</p>
          )}
        </div>

        {/* Severity Breakdown Bar */}
        <div className={card}>
          <p className={cardTitle}>Severity Breakdown</p>
          {severityBarConfig ? (
            <ChartCanvas id="severityBar" config={severityBarConfig} height="260px" />
          ) : (
            <p className={`text-center py-12 ${isDark ? "text-slate-500" : "text-gray-400"}`}>No faults in period</p>
          )}
        </div>

        {/* Daily Fault Trend */}
        <div className={card}>
          <p className={cardTitle}>Daily Fault Trend</p>
          {dailyTrendConfig ? (
            <ChartCanvas id="dailyTrend" config={dailyTrendConfig} height="260px" />
          ) : (
            <p className={`text-center py-12 ${isDark ? "text-slate-500" : "text-gray-400"}`}>No daily data</p>
          )}
        </div>

        {/* Battery Comparison */}
        <div className={card}>
          <p className={cardTitle}>Battery Fault Comparison</p>
          {batteryCompareConfig ? (
            <ChartCanvas id="battCompare" config={batteryCompareConfig} height="260px" />
          ) : (
            <p className={`text-center py-12 ${isDark ? "text-slate-500" : "text-gray-400"}`}>No data</p>
          )}
        </div>
      </div>

      {/* ── Live sparklines per battery ────────────────────────────────── */}
      <div>
        <p className={`text-lg font-bold mb-4 ${isDark ? "text-white" : "text-gray-900"}`}>
          Live Battery Monitoring
        </p>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((bid) => {
            const cfgs = liveChartConfigs[String(bid)];
            const bstat = stats.batteries[String(bid)];
            return (
              <div key={bid} className={card}>
                <div className="flex items-center justify-between mb-3">
                  <span className={`text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>
                    Battery {bid}
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    bstat?.latest?.ml_label === "normal"
                      ? "bg-green-500/20 text-green-300"
                      : bstat?.latest?.ml_label === "collecting"
                        ? "bg-blue-500/20 text-blue-300"
                        : "bg-red-500/20 text-red-300"
                  }`}>
                    {bstat?.latest?.ml_label || "offline"}
                  </span>
                </div>
                {cfgs ? (
                  <div className="space-y-2">
                    <div>
                      <p className={`text-[10px] font-semibold mb-1 ${isDark ? "text-green-300" : "text-green-700"}`}>Voltage</p>
                      <ChartCanvas id={`live-v-${bid}`} config={cfgs.voltage} height="80px" />
                    </div>
                    <div>
                      <p className={`text-[10px] font-semibold mb-1 ${isDark ? "text-rose-300" : "text-rose-700"}`}>Temperature</p>
                      <ChartCanvas id={`live-t-${bid}`} config={cfgs.temperature} height="80px" />
                    </div>
                  </div>
                ) : (
                  <p className={`text-xs text-center py-8 ${isDark ? "text-slate-500" : "text-gray-400"}`}>
                    Waiting for live data...
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Per-battery stats table ────────────────────────────────────── */}
      <div className={card}>
        <p className={cardTitle}>Battery Details</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={isDark ? "border-b border-white/10" : "border-b border-gray-200"}>
                {["Battery", "Status", "Voltage", "Current", "Temp", "SOC", "Faults", "Actions"].map((h) => (
                  <th key={h} className={`px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-gray-500"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4].map((bid) => {
                const b = stats.batteries[String(bid)];
                if (!b) return null;
                return (
                  <tr key={bid} className={isDark ? "border-b border-white/5 hover:bg-white/5" : "border-b border-gray-100 hover:bg-gray-50"}>
                    <td className={`px-4 py-3 font-bold ${isDark ? "text-white" : "text-gray-900"}`}>Battery {bid}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-1 rounded-full font-bold ${
                        b.latest?.ml_label === "normal"
                          ? "bg-green-500/20 text-green-400"
                          : "bg-yellow-500/20 text-yellow-400"
                      }`}>
                        {b.latest?.ml_label || "N/A"}
                      </span>
                    </td>
                    <td className={`px-4 py-3 ${isDark ? "text-slate-300" : "text-gray-700"}`}>{b.latest?.voltage ?? "N/A"} V</td>
                    <td className={`px-4 py-3 ${isDark ? "text-slate-300" : "text-gray-700"}`}>{b.latest?.current ?? "N/A"} A</td>
                    <td className={`px-4 py-3 ${isDark ? "text-slate-300" : "text-gray-700"}`}>{b.latest?.temperature ?? "N/A"} C</td>
                    <td className={`px-4 py-3 ${isDark ? "text-slate-300" : "text-gray-700"}`}>{b.latest?.soc ?? "N/A"}%</td>
                    <td className="px-4 py-3">
                      <span className={`font-bold ${b.total_faults > 0 ? "text-red-400" : isDark ? "text-green-400" : "text-green-600"}`}>
                        {b.total_faults}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button
                          onClick={() => generateReport(bid)}
                          className="rounded-lg bg-cyan-500/20 px-3 py-1.5 text-xs font-bold text-cyan-300 hover:bg-cyan-500/30 transition"
                        >
                          AI Report
                        </button>
                        <button
                          onClick={() => downloadPDF(bid)}
                          className="rounded-lg bg-blue-500/20 px-3 py-1.5 text-xs font-bold text-blue-300 hover:bg-blue-500/30 transition"
                        >
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── AI Report section ─────────────────────────────────────────── */}
      <div className={card}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className={`text-lg font-bold ${isDark ? "text-white" : "text-gray-900"}`}>
              AI Analysis Report {aiReportBatteryId ? `- Battery ${aiReportBatteryId}` : ""}
            </p>
            <p className={statSub}>Generated by BMS AI Assistant (Ollama)</p>
          </div>
          {!reportLoading && aiReport && (
            <button
              onClick={() => downloadPDF(aiReportBatteryId || (selectedBattery === "all" ? 1 : parseInt(selectedBattery)))}
              className="button-primary text-xs gap-2 flex items-center"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Download PDF
            </button>
          )}
        </div>

        {reportLoading ? (
          <div className="flex items-center gap-3 py-12 justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
            <span className={isDark ? "text-slate-400" : "text-gray-500"}>AI is analyzing battery data...</span>
          </div>
        ) : aiReport ? (
          <div className={`rounded-lg p-5 text-sm leading-relaxed whitespace-pre-wrap ${
            isDark ? "bg-slate-900/60 text-slate-200" : "bg-gray-50 text-gray-700"
          }`}>
            {aiReport}
          </div>
        ) : (
          <div className={`text-center py-12 ${isDark ? "text-slate-500" : "text-gray-400"}`}>
            <p>Select a battery from the table above and click "AI Report" to generate an analysis.</p>
          </div>
        )}
      </div>
    </div>
  );
}
