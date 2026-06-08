import React from "react";

const FAULT_META = {
  over_voltage: {
    color: "text-yellow-400",
    bg: "bg-yellow-400/10 border-yellow-400/30",
    icon: "⚡",
    label: "Over Voltage",
  },
  under_voltage: {
    color: "text-red-400",
    bg: "bg-red-400/10 border-red-400/30",
    icon: "🔋",
    label: "Under Voltage",
  },
  over_temperature: {
    color: "text-orange-400",
    bg: "bg-orange-400/10 border-orange-400/30",
    icon: "🌡️",
    label: "Over Temperature",
  },
  over_current: {
    color: "text-pink-400",
    bg: "bg-pink-400/10 border-pink-400/30",
    icon: "⚠️",
    label: "Over Current",
  },
};

export default function FaultAlertPopup({ fault, onDismiss, onAskChatbot }) {
  if (!fault) return null;

  const meta = FAULT_META[fault.fault_type] || {
    color: "text-cyan-400",
    bg: "bg-cyan-400/10 border-cyan-400/30",
    icon: "⚠️",
    label: fault.fault_type,
  };

  return (
    /* Backdrop */
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div
        className={`relative w-full max-w-md rounded-2xl border p-6 shadow-2xl ${meta.bg} bg-slate-900`}
      >
        {/* Close button */}
        <button
          onClick={onDismiss}
          className="absolute right-4 top-4 text-slate-400 hover:text-white transition"
          aria-label="Dismiss"
        >
          ✕
        </button>

        {/* Icon + title */}
        <div className="flex items-center gap-3 mb-4">
          <span className="text-3xl">{meta.icon}</span>
          <div>
            <p className="text-xs uppercase tracking-widest text-slate-400 mb-0.5">
              Fault Detected
            </p>
            <h2 className={`text-xl font-semibold ${meta.color}`}>
              {meta.label}
            </h2>
          </div>
        </div>

        {/* Details grid */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm mb-5">
          <Detail label="Battery" value={`Battery ${fault.battery_id}`} />
          <Detail
            label="Confidence"
            value={`${Number(fault.confidence_pct).toFixed(1)}%`}
          />
          <Detail label="Voltage" value={`${fault.voltage} V`} />
          <Detail label="Current" value={`${fault.current} A`} />
          <Detail label="Temperature" value={`${fault.temperature} °C`} />
          <Detail label="SOC" value={`${fault.soc}%`} />
          <Detail label="Resistance" value={`${fault.resistance} Ω`} />
          <Detail label="Anomaly" value={fault.anomaly_score} />
        </div>

        {/* CTA buttons */}
        <div className="flex gap-3">
          <button
            onClick={() => {
              onAskChatbot(fault);
              onDismiss();
            }}
            className="flex-1 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-white font-semibold py-2.5 transition"
          >
            Ask Chatbot
          </button>
          <button
            onClick={onDismiss}
            className="flex-1 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold py-2.5 transition"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }) {
  return (
    <div>
      <span className="text-slate-400">{label}: </span>
      <span className="text-white font-medium">{value}</span>
    </div>
  );
}
