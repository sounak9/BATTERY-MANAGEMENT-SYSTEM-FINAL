import React, { useMemo } from "react";
import { DEFAULT_THRESHOLDS, getRiskLevel } from "../lib/risk";
import { useTheme } from "../context/ThemeContext";

const riskStylesDark = {
  normal: {
    accent: "from-emerald-300/50 via-emerald-300/20 to-transparent",
    text: "text-emerald-200",
    badge: "bg-emerald-400/15 text-emerald-100",
    ring: "hover:ring-emerald-300/25",
    label: "Normal",
  },
  medium: {
    accent: "from-yellow-300/60 via-yellow-300/25 to-transparent",
    text: "text-yellow-100",
    badge: "bg-yellow-400/20 text-yellow-50",
    ring: "ring-1 ring-yellow-300/20 hover:ring-yellow-300/35",
    label: "Medium risk",
  },
  high: {
    accent: "from-red-300/70 via-red-400/25 to-transparent",
    text: "text-red-100",
    badge: "bg-red-400/20 text-red-50",
    ring: "ring-1 ring-red-300/25 hover:ring-red-300/45",
    label: "High risk",
  },
};

const riskStylesLight = {
  normal: {
    accent: "from-emerald-400/40 via-emerald-400/15 to-transparent",
    text: "text-emerald-600",
    badge: "bg-emerald-100 text-emerald-700",
    ring: "hover:ring-emerald-300/40",
    label: "Normal",
  },
  medium: {
    accent: "from-yellow-400/50 via-yellow-400/15 to-transparent",
    text: "text-yellow-600",
    badge: "bg-yellow-100 text-yellow-700",
    ring: "ring-1 ring-yellow-300/30 hover:ring-yellow-300/50",
    label: "Medium risk",
  },
  high: {
    accent: "from-red-400/60 via-red-400/20 to-transparent",
    text: "text-red-600",
    badge: "bg-red-100 text-red-700",
    ring: "ring-1 ring-red-300/40 hover:ring-red-300/60",
    label: "High risk",
  },
};

const Card = ({
  title,
  value,
  unit,
  description,
  metric,
  thresholds,
  showRisk = false,
}) => {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const riskStyles = isDark ? riskStylesDark : riskStylesLight;

  const activeThresholds = useMemo(
    () => ({
      ...(DEFAULT_THRESHOLDS[metric] || {}),
      ...(thresholds || {}),
    }),
    [metric, thresholds],
  );
  const risk = showRisk ? getRiskLevel(value, activeThresholds) : "normal";
  const selectedStyle = riskStyles[risk];

  const bg = isDark
    ? "bg-slate-800/80 hover:bg-slate-700/80"
    : "bg-white hover:bg-gray-50";
  const shadow = isDark
    ? "shadow-xl shadow-blue-950/25 hover:shadow-2xl hover:shadow-blue-950/45"
    : "shadow-md shadow-gray-200/50 hover:shadow-lg hover:shadow-gray-300/50";
  const border = isDark ? "border border-white/5" : "border border-gray-200";

  return (
    <article
      className={`group relative min-h-[138px] overflow-hidden rounded-xl px-7 py-5 text-center transition-all duration-300 ease-out hover:-translate-y-2 hover:scale-[1.015] ${bg} ${shadow} ${border} ${selectedStyle.ring}`}
    >
      <div
        className={`pointer-events-none absolute inset-x-5 top-4 h-1 rounded-full bg-gradient-to-r opacity-60 transition duration-300 group-hover:opacity-100 ${selectedStyle.accent}`}
      />
      <div className="pointer-events-none absolute -left-20 top-0 h-full w-16 rotate-12 bg-white/10 opacity-0 blur-sm transition duration-700 group-hover:left-[120%] group-hover:opacity-100" />

      <div className="relative mt-2 flex items-center justify-center gap-2">
        <p className={`text-xs font-medium ${isDark ? "text-slate-400" : "text-gray-500"}`}>{title}</p>
        {showRisk && risk !== "normal" && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${selectedStyle.badge}`}
          >
            {selectedStyle.label}
          </span>
        )}
      </div>

      <div className="relative mt-3 flex items-baseline justify-center gap-1">
        <span className={`text-4xl font-extrabold tracking-normal transition duration-300 group-hover:scale-105 md:text-5xl ${isDark ? "text-white" : "text-gray-900"}`}>
          {value}
        </span>
        <span className={`text-xl font-extrabold ${selectedStyle.text}`}>
          {unit}
        </span>
      </div>

      <p className={`relative mt-2 text-xs font-medium ${isDark ? "text-slate-400" : "text-gray-500"}`}>
        {description}
      </p>

      {showRisk && risk === "high" && (
        <div className={`absolute inset-0 rounded-xl border opacity-60 ${isDark ? "border-red-300/30" : "border-red-400/50"}`} />
      )}
    </article>
  );
};

export default Card;
