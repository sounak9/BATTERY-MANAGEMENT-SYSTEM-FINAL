import React, { useMemo, useRef, useEffect } from "react";
import Chart from "chart.js/auto";
import zoomPlugin from "chartjs-plugin-zoom";
import {
  DEFAULT_THRESHOLDS,
  RISK_COLORS,
  getMetricKey,
  getRiskLevel,
  getWorstRisk,
} from "../lib/risk";
import { useTheme } from "../context/ThemeContext";

Chart.register(zoomPlugin);

const playAlarm = () => {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;

  const audioContext = new AudioContext();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
  gain.gain.setValueAtTime(0.001, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.18, audioContext.currentTime + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.45);

  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start();
  oscillator.stop(audioContext.currentTime + 0.45);
};

export default function Graph({ id, type, data, options, title }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const lastAlarmValueRef = useRef(null);
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const metricKey = useMemo(() => getMetricKey(title, data), [title, data]);
  const riskThresholdOptions = options?.plugins?.riskThresholds;
  const thresholds = useMemo(
    () => ({
      ...(DEFAULT_THRESHOLDS[metricKey] || {}),
      ...(riskThresholdOptions || {}),
    }),
    [metricKey, riskThresholdOptions],
  );

  const datasetValues = data?.datasets?.[0]?.data || [];
  const currentValue = datasetValues[datasetValues.length - 1];
  const currentRisk = getRiskLevel(currentValue, thresholds);
  const worstRisk = getWorstRisk(datasetValues, thresholds);
  const alarmEnabled = options?.plugins?.alarm?.enabled !== false;

  // Build risk-aware chart data
  const chartData = useMemo(() => {
    const datasets =
      data?.datasets?.map((dataset) => ({
        ...dataset,
        borderColor: RISK_COLORS.normal,
        backgroundColor: "rgba(34, 197, 94, 0.12)",
        pointBackgroundColor: dataset.data?.map(
          (value) => RISK_COLORS[getRiskLevel(value, thresholds)],
        ),
        pointBorderColor: dataset.data?.map(
          (value) => RISK_COLORS[getRiskLevel(value, thresholds)],
        ),
        segment: {
          borderColor: (ctx) =>
            RISK_COLORS[getRiskLevel(ctx.p1.parsed.y, thresholds)],
          backgroundColor: (ctx) =>
            `${RISK_COLORS[getRiskLevel(ctx.p1.parsed.y, thresholds)]}26`,
        },
      })) || [];

    return {
      ...data,
      datasets,
    };
  }, [data, thresholds]);

  // Alarm effect
  useEffect(() => {
    if (!alarmEnabled || currentRisk !== "high") return;
    if (lastAlarmValueRef.current === currentValue) return;

    lastAlarmValueRef.current = currentValue;
    try {
      playAlarm();
    } catch {
      // Browsers can block audio until the user has interacted with the page.
    }
  }, [alarmEnabled, currentRisk, currentValue]);

  // Theme-derived colors
  const gridColor = isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(0, 0, 0, 0.08)";
  const tickColor = isDark ? "#94a3b8" : "#64748b";
  const tooltipBg = isDark ? "#020617" : "#ffffff";
  const tooltipTitle = isDark ? "#ffffff" : "#0f172a";
  const tooltipBody = isDark ? "#cbd5e1" : "#475569";
  const tooltipBorder = isDark ? "rgba(148, 163, 184, 0.35)" : "rgba(0, 0, 0, 0.1)";
  const legendColor = isDark ? "#e5ecff" : "#1e293b";

  // ── Create chart ONCE, then update data in-place ─────────────────────
  const prevTypeRef = useRef(null);
  const prevIsDarkRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const prevLabelsEmpty =
      chartRef.current && chartRef.current.data.labels.length === 0;
    const needsRecreate =
      !chartRef.current ||
      prevTypeRef.current !== type ||
      prevIsDarkRef.current !== isDark ||
      (prevLabelsEmpty && chartData.labels.length > 0);

    if (needsRecreate) {
      // Destroy old chart if it exists
      if (chartRef.current) chartRef.current.destroy();

      const ctx = canvas.getContext("2d");
      const { plugins: optionPlugins, ...rootOptions } = options || {};
      const { riskThresholds: _rt, alarm: _al, ...pluginOptions } = optionPlugins || {};

      chartRef.current = new Chart(ctx, {
        type,
        data: chartData,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: {
            duration: 350,
            easing: "linear",
          },
          interaction: {
            mode: "index",
            intersect: false,
          },
          elements: {
            point: {
              radius: 2,
              hoverRadius: 5,
            },
            line: {
              borderWidth: 2.5,
            },
          },
          ...rootOptions,
          plugins: {
            legend: {
              align: "center",
              labels: {
                color: legendColor,
                boxWidth: 34,
                boxHeight: 10,
                usePointStyle: false,
                font: {
                  size: 11,
                  weight: "700",
                },
              },
            },
            tooltip: {
              backgroundColor: tooltipBg,
              titleColor: tooltipTitle,
              bodyColor: tooltipBody,
              borderColor: tooltipBorder,
              borderWidth: 1,
              padding: 12,
              displayColors: false,
              callbacks: {
                afterBody: (items) => {
                  const value = items?.[0]?.parsed?.y;
                  const risk = getRiskLevel(value, thresholds);
                  return `Risk: ${risk.toUpperCase()}`;
                },
              },
            },
            zoom: {
              zoom: {
                wheel: { enabled: true },
                pinch: { enabled: true },
                mode: "x",
              },
              pan: {
                enabled: true,
                mode: "x",
              },
            },
            ...pluginOptions,
          },
          scales: {
            x: {
              ticks: {
                color: tickColor,
                maxRotation: 50,
                minRotation: 50,
                autoSkipPadding: 16,
              },
              grid: { color: gridColor },
              border: { color: gridColor },
            },
            y: {
              ticks: { color: tickColor },
              grid: { color: gridColor },
              border: { color: gridColor },
            },
          },
        },
      });

      prevTypeRef.current = type;
      prevIsDarkRef.current = isDark;
    } else {
      // ── LIVE UPDATE: mutate data in-place, call update() ──
      const chart = chartRef.current;
      chart.data.labels = chartData.labels;
      chartData.datasets.forEach((ds, i) => {
        if (chart.data.datasets[i]) {
          chart.data.datasets[i].data = ds.data;
          chart.data.datasets[i].pointBackgroundColor = ds.pointBackgroundColor;
          chart.data.datasets[i].pointBorderColor = ds.pointBorderColor;
          chart.data.datasets[i].segment = ds.segment;
          chart.data.datasets[i].label = ds.label;
        } else {
          chart.data.datasets[i] = ds;
        }
      });
      chart.update("none"); // "none" = no animation for smooth streaming
    }

    return () => {
      // Only destroy on unmount — NOT on re-render
    };
  }, [type, chartData, options, thresholds, isDark]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, []);

  const riskLabel = currentRisk === "high" ? "High risk" : currentRisk === "medium" ? "Medium risk" : "Normal";

  const badgeClass = isDark
    ? currentRisk === "high"
      ? "border-red-300/30 bg-red-500/15 text-red-200"
      : currentRisk === "medium"
        ? "border-yellow-300/30 bg-yellow-400/15 text-yellow-100"
        : "border-green-300/30 bg-green-500/15 text-green-200"
    : currentRisk === "high"
      ? "border-red-400 bg-red-50 text-red-700"
      : currentRisk === "medium"
        ? "border-yellow-400 bg-yellow-50 text-yellow-700"
        : "border-green-400 bg-green-50 text-green-700";

  const sectionBg = isDark
    ? "bg-slate-800/80 hover:bg-slate-700/80"
    : "bg-white hover:bg-gray-50";
  const sectionBorder = isDark ? "border border-white/5" : "border border-gray-200";
  const ringClass =
    worstRisk === "high"
      ? isDark ? "ring-1 ring-red-400/40" : "ring-1 ring-red-400/50"
      : worstRisk === "medium"
        ? isDark ? "ring-1 ring-yellow-300/30" : "ring-1 ring-yellow-400/40"
        : "";

  return (
    <section
      className={`rounded-xl px-4 pb-4 pt-3 shadow-lg transition-colors duration-300 ${sectionBg} ${sectionBorder} ${ringClass}`}
    >
      {(currentRisk === "high" || currentRisk === "medium") && (
        <div className="mb-2 flex justify-end">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${badgeClass}`}>
            {riskLabel}
          </span>
        </div>
      )}
      <div className="h-[300px] md:h-[360px] xl:h-[390px]">
        <canvas ref={canvasRef} id={id} className="block h-full w-full" />
      </div>
    </section>
  );
}
