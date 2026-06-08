import React from "react";
import { MdBolt, MdThermostat, MdBatteryChargingFull } from "react-icons/md";
import { useTheme } from "../context/ThemeContext";

const sensorList = [
  {
    name: "Voltage Sensor",
    status: "Active",
    icon: <MdBolt size={28} />,
    value: "12.4V",
    toneDark: "text-emerald-200 bg-emerald-400/10 ring-emerald-300/20",
    toneLight: "text-emerald-600 bg-emerald-50 ring-emerald-200",
  },
  {
    name: "Temperature Sensor",
    status: "Active",
    icon: <MdThermostat size={28} />,
    value: "36.2 deg C",
    toneDark: "text-rose-200 bg-rose-400/10 ring-rose-300/20",
    toneLight: "text-rose-600 bg-rose-50 ring-rose-200",
  },
  {
    name: "Current Sensor",
    status: "Active",
    icon: <MdBatteryChargingFull size={28} />,
    value: "1.1A",
    toneDark: "text-cyan-200 bg-cyan-400/10 ring-cyan-300/20",
    toneLight: "text-cyan-600 bg-cyan-50 ring-cyan-200",
  },
];

const Sensors = () => {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <div className="space-y-6">
      <section className="dashboard-surface rounded-lg p-5 md:p-6">
        <h2 className="section-title">Sensors</h2>
        <p className="section-subtitle">
          Current sensor availability and latest reported values.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sensorList.map((sensor) => (
          <article key={sensor.name} className="panel p-5">
            <div className="flex items-start justify-between gap-4">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-lg ring-1 ${isDark ? sensor.toneDark : sensor.toneLight}`}
              >
                {sensor.icon}
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                isDark ? "bg-emerald-400/10 text-emerald-200" : "bg-emerald-50 text-emerald-700"
              }`}>
                {sensor.status}
              </span>
            </div>
            <p className={`mt-5 text-sm font-medium ${isDark ? "text-slate-400" : "text-gray-500"}`}>
              {sensor.name}
            </p>
            <p className={`mt-2 text-3xl font-semibold ${isDark ? "text-white" : "text-gray-900"}`}>
              {sensor.value}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
};

export default Sensors;
