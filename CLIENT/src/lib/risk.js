export const RISK_COLORS = {
  normal: "#22c55e",
  medium: "#facc15",
  high: "#ef4444",
};

export const DEFAULT_THRESHOLDS = {
  current: {
    warningLow: 0.5,       // suspiciously low
    criticalLow: 0.2,      // sensor dead
    warningHigh: 3.0,      // elevated — yellow early in ramp
    criticalHigh: 5.5,     // red mid-ramp, well before fault at 8A
  },
  temperature: {
    warningLow: 22,        // cold — possible sensor issue
    criticalLow: 18,       // too cold
    warningHigh: 38,       // warm — yellow early in ramp
    criticalHigh: 48,      // red mid-ramp, well before fault at 55°C
  },
  voltage: {
    warningLow: 3.5,
    criticalLow: 3.2,
    warningHigh: 4.1,
    criticalHigh: 4.25,
  },
  soc: {
    warningLow: 30,
    criticalLow: 20,
  },
};

export const getMetricKey = (title, data) => {
  const text = `${title || ""} ${data?.datasets?.[0]?.label || ""}`.toLowerCase();
  if (text.includes("temperature")) return "temperature";
  if (text.includes("voltage")) return "voltage";
  if (text.includes("current")) return "current";
  if (text.includes("soc") || text.includes("state of charge")) return "soc";
  return "default";
};

export const getRiskLevel = (value, thresholds = {}) => {
  const reading = Number(value);
  if (!Number.isFinite(reading)) return "normal";

  const { warningLow, criticalLow, warningHigh, criticalHigh } = thresholds;

  if (
    (Number.isFinite(criticalHigh) && reading >= criticalHigh) ||
    (Number.isFinite(criticalLow) && reading <= criticalLow)
  ) {
    return "high";
  }

  if (
    (Number.isFinite(warningHigh) && reading >= warningHigh) ||
    (Number.isFinite(warningLow) && reading <= warningLow)
  ) {
    return "medium";
  }

  return "normal";
};

export const getWorstRisk = (values, thresholds) => {
  if (values.some((value) => getRiskLevel(value, thresholds) === "high")) {
    return "high";
  }
  if (values.some((value) => getRiskLevel(value, thresholds) === "medium")) {
    return "medium";
  }
  return "normal";
};
