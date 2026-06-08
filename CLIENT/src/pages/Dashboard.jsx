import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { io } from "socket.io-client";
import Card from "../components/Card";
import Graph from "../components/Graph";
import { useTheme } from "../context/ThemeContext";
import { getBackendOrigin } from "../lib/backend";
import { fetchDatalogs } from "../api/datalogs";

const API_BASE = getBackendOrigin();

const MAX_LIVE_POINTS = 3600;
const MAX_CHART_POINTS = 500;
const RENDER_INTERVAL_MS = 500;
const NUM_BATTERIES = 4;

const FAULT_METRIC_MAP = {
  over_current: "current",
  over_temperature: "temperature",
  over_voltage: "voltage",
  under_voltage: "voltage",
};

const CHART_DEFS = {
  current: { label: "Current (A)", color: "#22d3ee", key: "current" },
  temperature: { label: "Temperature (deg C)", color: "#fb7185", key: "temperature" },
  voltage: { label: "Voltage (V)", color: "#34d399", key: "voltage" },
};

const DEFAULT_ORDER = ["current", "temperature", "voltage"];

const TIME_RANGES = [
  { label: "1m", seconds: 60, source: "live" },
  { label: "5m", seconds: 300, source: "live" },
  { label: "15m", seconds: 900, source: "live" },
  { label: "30m", seconds: 1800, source: "live" },
  { label: "1h", seconds: 3600, source: "live" },
  { label: "6h", seconds: 21600, source: "api" },
  { label: "12h", seconds: 43200, source: "api" },
  { label: "1D", seconds: 86400, source: "api" },
  { label: "1W", seconds: 604800, source: "api" },
  { label: "1M", seconds: 2592000, source: "api" },
];

const FAULT_LABELS = {
  over_voltage: "Over Voltage",
  under_voltage: "Under Voltage",
  over_temperature: "Over Temperature",
  over_current: "Over Current",
};

// ── Helpers ────────────────────────────────────────────────────────────
function downsample(points) {
  if (points.length <= MAX_CHART_POINTS) return points;
  const stride = Math.ceil(points.length / MAX_CHART_POINTS);
  const sampled = [];
  for (let i = 0; i < points.length; i += stride) sampled.push(points[i]);
  if (sampled[sampled.length - 1] !== points[points.length - 1]) {
    sampled.push(points[points.length - 1]);
  }
  return sampled;
}

function buildPackBuffer(liveBuffers, cutoffMs) {
  const allBuffers = [];
  for (let bid = 1; bid <= NUM_BATTERIES; bid++) {
    const buf = liveBuffers[String(bid)];
    if (buf && buf.length > 0) allBuffers.push(buf);
  }
  if (allBuffers.length === 0) return [];

  const count = allBuffers.length;
  const minLen = Math.min(...allBuffers.map((b) => b.length));
  const result = [];

  for (let i = minLen - 1; i >= 0; i--) {
    const ref = allBuffers[0][allBuffers[0].length - minLen + i];
    if (cutoffMs && ref.dateMs < cutoffMs) break;

    let vS = 0, iS = 0, tS = 0, sS = 0;
    for (let b = 0; b < count; b++) {
      const p = allBuffers[b][allBuffers[b].length - minLen + i];
      vS += p.voltage;
      iS += p.current;
      tS += p.temperature;
      sS += p.soc;
    }
    result.push({
      dateMs: ref.dateMs,
      ts: ref.ts,
      voltage: Math.round(vS * 1000) / 1000,
      current: Math.round((iS / count) * 1000) / 1000,
      temperature: Math.round((tS / count) * 1000) / 1000,
      soc: Math.round((sS / count) * 1000) / 1000,
    });
  }
  result.reverse();
  return result;
}

// ─────────────────────────────────────────────────────────────────────────
const Dashboard = () => {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [batteryId, setBatteryId] = useState("1");
  const batteryIdRef = useRef("1");

  const liveBuffers = useRef({});
  const hasNewData = useRef(false);
  const [bufferVersion, setBufferVersion] = useState(0);

  const [chartOrder, setChartOrder] = useState(DEFAULT_ORDER);
  const userManualSelect = useRef(false);
  const [faultBanner, setFaultBanner] = useState(null);

  const [timeRange, setTimeRange] = useState("5m");
  const activeRange = TIME_RANGES.find((r) => r.label === timeRange) || TIME_RANGES[1];

  const [histData, setHistData] = useState(null);
  const [histLoading, setHistLoading] = useState(false);

  useEffect(() => { batteryIdRef.current = batteryId; }, [batteryId]);

  // ── Socket.IO ──────────────────────────────────────────────────────
  useEffect(() => {
    const socket = io(API_BASE, {
      transports: ["polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });

    socket.on("battery_data", (payload) => {
      const bid = String(payload.battery_id);
      const nowMs = Date.now();
      const point = {
        dateMs: nowMs,
        ts: new Date(nowMs).toLocaleTimeString([], {
          hour: "2-digit", minute: "2-digit", second: "2-digit",
        }),
        voltage: payload.voltage ?? 0,
        current: payload.current ?? 0,
        temperature: payload.temperature ?? 0,
        soc: payload.soc ?? 0,
        status: payload.status,
        phase: payload.phase || null,
        fault_type: payload.fault_type || null,
      };

      const buf = liveBuffers.current[bid] || [];
      buf.push(point);
      if (buf.length > MAX_LIVE_POINTS) buf.shift();
      liveBuffers.current[bid] = buf;
      hasNewData.current = true;
    });

    socket.on("connect", () => {
      console.log("[BMS] Socket connected — transport:", socket.io.engine.transport.name);
    });

    socket.on("fault_alert", (payload) => {
      const faultBid = String(payload.battery_id);
      const faultType = payload.fault_type;
      setBatteryId(faultBid);
      userManualSelect.current = false;
      setChartOrder([
        FAULT_METRIC_MAP[faultType] || "current",
        ...DEFAULT_ORDER.filter((m) => m !== (FAULT_METRIC_MAP[faultType] || "current")),
      ]);
      setFaultBanner({
        battery_id: faultBid,
        fault_type: faultType,
        severity: payload.severity,
        timestamp: new Date().toLocaleTimeString(),
      });
      setTimeout(() => setFaultBanner(null), 30000);
    });

    // Render tick: only bump version when new data arrived (1×/sec max)
    const tick = setInterval(() => {
      if (hasNewData.current) {
        hasNewData.current = false;
        setBufferVersion((v) => v + 1);
      }
    }, RENDER_INTERVAL_MS);

    return () => {
      clearInterval(tick);
      socket.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sensor (derived, not state) ────────────────────────────────────
  const isPackView = batteryId === "all";

  const sensor = useMemo(() => {
    if (isPackView) {
      const entries = [];
      for (let bid = 1; bid <= NUM_BATTERIES; bid++) {
        const buf = liveBuffers.current[String(bid)];
        if (buf && buf.length > 0) entries.push(buf[buf.length - 1]);
      }
      if (entries.length === 0)
        return { voltage: 0, current: 0, temperature: 0, soc: 0, timestamp: "" };
      const n = entries.length;
      return {
        voltage: Math.round(entries.reduce((s, p) => s + p.voltage, 0) * 1000) / 1000,
        current: Math.round((entries.reduce((s, p) => s + p.current, 0) / n) * 1000) / 1000,
        temperature: Math.round((entries.reduce((s, p) => s + p.temperature, 0) / n) * 1000) / 1000,
        soc: Math.round((entries.reduce((s, p) => s + p.soc, 0) / n) * 1000) / 1000,
        timestamp: entries[n - 1].ts,
      };
    }
    const buf = liveBuffers.current[batteryId];
    if (buf && buf.length > 0) {
      const last = buf[buf.length - 1];
      return {
        voltage: last.voltage, current: last.current,
        temperature: last.temperature, soc: last.soc,
        timestamp: last.ts,
      };
    }
    return { voltage: 0, current: 0, temperature: 0, soc: 0, timestamp: "" };
  }, [batteryId, isPackView, bufferVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Historical fetch ───────────────────────────────────────────────
  useEffect(() => {
    if (activeRange.source !== "api") { setHistData(null); return; }
    let cancelled = false;
    (async () => {
      setHistLoading(true);
      try {
        const start = new Date(Date.now() - activeRange.seconds * 1000).toISOString();
        const rows = await fetchDatalogs({
          start,
          batteryId: isPackView ? undefined : batteryId,
        });
        if (!cancelled) setHistData((rows || []).slice().reverse());
      } catch (err) {
        console.error("Historical fetch error:", err);
        if (!cancelled) setHistData([]);
      } finally {
        if (!cancelled) setHistLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [activeRange, batteryId, isPackView]);

  // ── Chart data ─────────────────────────────────────────────────────
  const chartDatasets = useMemo(() => {
    let points;

    if (activeRange.source === "live") {
      const cutoffMs = Date.now() - activeRange.seconds * 1000;
      if (isPackView) {
        points = buildPackBuffer(liveBuffers.current, cutoffMs);
      } else {
        const buf = liveBuffers.current[batteryId] || [];
        points = buf.filter((p) => p.dateMs >= cutoffMs);
      }
      points = downsample(points);
    } else {
      if (!histData || histData.length === 0) return emptyDatasets();

      if (isPackView) {
        const grouped = {};
        histData.forEach((r) => {
          if (!grouped[r.timestamp]) grouped[r.timestamp] = [];
          grouped[r.timestamp].push(r);
        });
        points = Object.entries(grouped).map(([ts, rows]) => {
          const d = new Date(ts);
          const n = rows.length;
          return {
            ts: activeRange.seconds >= 86400
              ? d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " +
                d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            voltage: Math.round(rows.reduce((s, r) => s + (r.voltage ?? 0), 0) * 1000) / 1000,
            current: Math.round((rows.reduce((s, r) => s + (r.current ?? 0), 0) / n) * 1000) / 1000,
            temperature: Math.round((rows.reduce((s, r) => s + (r.temperature ?? 0), 0) / n) * 1000) / 1000,
            soc: Math.round((rows.reduce((s, r) => s + (r.soc ?? 0), 0) / n) * 1000) / 1000,
          };
        });
      } else {
        points = histData.map((r) => {
          const d = new Date(r.timestamp);
          return {
            ts: activeRange.seconds >= 86400
              ? d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " +
                d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
              : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
            voltage: r.voltage ?? 0,
            current: r.current ?? 0,
            temperature: r.temperature ?? 0,
            soc: r.soc ?? 0,
          };
        });
      }
      points = downsample(points);
    }

    const labels = points.map((p) => p.ts);
    const out = {};
    Object.entries(CHART_DEFS).forEach(([metric, def]) => {
      out[metric] = {
        labels,
        datasets: [{
          label: isPackView
            ? (metric === "voltage" ? `Pack ${def.label}` : `Avg ${def.label}`)
            : def.label,
          data: points.map((p) => p[def.key]),
          borderColor: def.color,
          backgroundColor: `${def.color}26`,
          tension: 0.35,
          fill: true,
        }],
      };
    });
    return out;
  }, [batteryId, isPackView, bufferVersion, activeRange, histData]); // eslint-disable-line react-hooks/exhaustive-deps

  function emptyDatasets() {
    const out = {};
    Object.entries(CHART_DEFS).forEach(([metric, def]) => {
      out[metric] = {
        labels: [],
        datasets: [{ label: def.label, data: [], borderColor: def.color,
          backgroundColor: `${def.color}26`, tension: 0.35, fill: true }],
      };
    });
    return out;
  }

  // ── Pack voltage thresholds (×4 cells) ─────────────────────────────
  const packVoltageOptions = useMemo(() => ({
    plugins: {
      riskThresholds: {
        warningLow: 3.5 * NUM_BATTERIES,
        criticalLow: 3.2 * NUM_BATTERIES,
        warningHigh: 4.1 * NUM_BATTERIES,
        criticalHigh: 4.25 * NUM_BATTERIES,
      },
    },
  }), []);

  const handleBatteryChange = useCallback((e) => {
    userManualSelect.current = true;
    setBatteryId(e.target.value);
    setChartOrder(DEFAULT_ORDER);
  }, []);

  const displayedCount = chartDatasets?.[DEFAULT_ORDER[0]]?.datasets?.[0]?.data?.length || 0;

  return (
    <div className="space-y-5">
      {/* Fault banner */}
      {faultBanner && (
        <div className={`flex items-center justify-between rounded-xl px-5 py-3 shadow-lg animate-pulse ${
          isDark ? "bg-red-500/20 border border-red-400/30" : "bg-red-50 border border-red-200"
        }`}>
          <div className="flex items-center gap-3">
            <span className="text-2xl">&#9888;</span>
            <div>
              <p className={`text-sm font-bold ${isDark ? "text-red-200" : "text-red-800"}`}>
                Fault Detected — Battery {faultBanner.battery_id}
              </p>
              <p className={`text-xs ${isDark ? "text-red-300/70" : "text-red-600"}`}>
                {FAULT_LABELS[faultBanner.fault_type] || faultBanner.fault_type} | {faultBanner.severity} | {faultBanner.timestamp}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-bold px-3 py-1 rounded-full ${
              isDark ? "bg-red-500/30 text-red-200" : "bg-red-100 text-red-700"
            }`}>Auto-switched to Battery {faultBanner.battery_id}</span>
            <button onClick={() => setFaultBanner(null)}
              className={`text-lg leading-none px-2 ${isDark ? "text-red-300 hover:text-white" : "text-red-400 hover:text-red-700"}`}>&times;</button>
          </div>
        </div>
      )}

      {/* Sensor cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-6">
        <Card title="Current" value={sensor.current} unit="A"
          description={isPackView ? "Pack Average Current" : "Real-time Current"}
          metric="current" showRisk={!isPackView} />
        <Card title="Temperature" value={sensor.temperature} unit="deg C"
          description={isPackView ? "Pack Average Temperature" : "Real-time Temperature"}
          metric="temperature" showRisk={!isPackView} />
        <Card title="Voltage" value={sensor.voltage} unit="V"
          description={isPackView ? "Total Pack Voltage" : "Real-time Voltage"}
          metric={isPackView ? undefined : "voltage"} showRisk={!isPackView} />
        <Card title="SOC" value={sensor.soc} unit="%"
          description={isPackView ? "Pack Average SOC" : "State of Charge"}
          metric="soc" showRisk={!isPackView} />
      </div>

      {/* Filters */}
      <section className="dashboard-surface rounded-xl px-4 py-5 md:px-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <select value={batteryId} onChange={handleBatteryChange}
              className={`field w-full md:w-52 ${isDark ? "bg-slate-700/60" : "bg-gray-100"}`}>
              <option value="all">All Batteries (Pack)</option>
              {[1, 2, 3, 4].map((id) => (
                <option key={id} value={String(id)}>Battery {id}</option>
              ))}
            </select>

            {activeRange.source === "live" && (
              <div className="flex items-center gap-2">
                <span className="relative flex h-3 w-3">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                  <span className="relative inline-flex h-3 w-3 rounded-full bg-green-500" />
                </span>
                <span className={`text-xs font-semibold ${isDark ? "text-green-300" : "text-green-700"}`}>LIVE</span>
              </div>
            )}
            {activeRange.source === "api" && (
              <div className="flex items-center gap-2">
                <span className={`inline-flex h-3 w-3 rounded-full ${isDark ? "bg-blue-400" : "bg-blue-500"}`} />
                <span className={`text-xs font-semibold ${isDark ? "text-blue-300" : "text-blue-700"}`}>HISTORICAL</span>
              </div>
            )}

            {!isPackView && faultBanner && (
              <button onClick={() => { setBatteryId("all"); setChartOrder(DEFAULT_ORDER); }}
                className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition-all ${
                  isDark ? "border-slate-600 text-slate-300 hover:bg-slate-700"
                    : "border-gray-300 text-gray-600 hover:bg-gray-100"}`}>
                Back to Pack View
              </button>
            )}
          </div>

          <div className={`flex items-center gap-2 text-xs ${isDark ? "text-slate-400" : "text-gray-500"}`}>
            {histLoading ? <span>Loading data...</span> : (
              <>
                <span>{displayedCount} data points</span>
                <span>|</span>
                <span>{activeRange.label} window</span>
                {isPackView && <span>| Pack ({NUM_BATTERIES} cells)</span>}
              </>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {TIME_RANGES.map((range) => {
            const isActive = timeRange === range.label;
            const isLive = range.source === "live";
            let cls;
            if (isActive) {
              cls = isDark
                ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/40 shadow-sm shadow-cyan-500/10"
                : "bg-cyan-50 text-cyan-700 border-cyan-400 shadow-sm";
            } else {
              cls = isDark
                ? "bg-slate-800/60 text-slate-400 border-slate-600/40 hover:bg-slate-700/60 hover:text-slate-200"
                : "bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100 hover:text-gray-800";
            }
            return (
              <button key={range.label} onClick={() => setTimeRange(range.label)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-all duration-150 ${cls}`}>
                {range.label}
                {isLive && isActive && (
                  <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Charts */}
      <div className="space-y-5">
        {chartOrder.map((metric) => {
          const def = CHART_DEFS[metric];
          const data = chartDatasets[metric];
          if (!data) return null;
          const isPrimary = chartOrder[0] === metric && chartOrder[0] !== DEFAULT_ORDER[0];
          return (
            <div key={metric} className="relative">
              {isPrimary && (
                <div className={`absolute -top-2 left-4 z-10 rounded-full px-3 py-1 text-[10px] font-bold shadow ${
                  isDark ? "bg-red-500/90 text-white" : "bg-red-500 text-white"}`}>
                  Fault detected — monitoring {def.label}
                </div>
              )}
              <Graph
                id={`${metric}Graph`}
                type="line"
                data={data}
                options={isPackView && metric === "voltage" ? packVoltageOptions : undefined}
                title={def.label.split(" (")[0]}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Dashboard;
