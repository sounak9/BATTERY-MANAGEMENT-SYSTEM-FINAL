import React from "react";
import { NavLink } from "react-router-dom";
import {
  MdDashboard,
  MdList,
  MdSensors,
  MdLogout,
  MdErrorOutline,
  MdSettings,
  MdInsights,
} from "react-icons/md";
import { useTheme } from "../context/ThemeContext";

const sidebarItems = [
  { to: "/dashboard", icon: <MdDashboard size={21} />, label: "Dashboard" },
  { to: "/analytics", icon: <MdInsights size={21} />, label: "Analytics" },
  { to: "/data-logs", icon: <MdList size={21} />, label: "Data Logs" },
  { to: "/fault-logs", icon: <MdErrorOutline size={21} />, label: "Fault Logs" },
  { to: "/sensors", icon: <MdSensors size={21} />, label: "Sensors" },
  { to: "/profile", icon: <MdSettings size={21} />, label: "Settings" },
];

const Sidebar = () => {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const logout = () => {
    localStorage.removeItem("isAuthenticated");
    localStorage.removeItem("token");
    window.location.href = "/login";
  };

  const sidebarBg = isDark ? "bg-[#0f172a] border-white/5" : "bg-white border-gray-200";
  const activeClass = isDark
    ? "bg-white/10 text-white shadow-lg shadow-blue-950/20"
    : "bg-blue-50 text-blue-700 shadow-sm";
  const inactiveClass = isDark
    ? "text-slate-400 hover:bg-white/5 hover:text-white"
    : "text-gray-500 hover:bg-gray-100 hover:text-gray-900";

  return (
    <>
      {/* Desktop sidebar */}
      <aside className={`sticky top-[57px] hidden h-[calc(100vh-57px)] w-[72px] shrink-0 border-r px-2 py-5 shadow-lg lg:block transition-colors duration-300 ${sidebarBg}`}>
        <nav className="flex h-full flex-col items-center">
          <div className="flex w-full flex-col items-center gap-3">
            {sidebarItems.map((item) => (
              <NavLink
                key={item.label}
                to={item.to}
                end={item.to === "/dashboard"}
                title={item.label}
                className={({ isActive }) =>
                  `group flex min-h-[48px] w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-bold transition duration-200 ${
                    isActive ? activeClass : `${inactiveClass} hover:-translate-y-0.5`
                  }`
                }
              >
                <span className="transition duration-200 group-hover:scale-110">
                  {item.icon}
                </span>
                <span className="leading-none">{item.label}</span>
              </NavLink>
            ))}
          </div>

          <button
            type="button"
            onClick={logout}
            className={`mt-auto flex min-h-[48px] w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-bold transition duration-200 hover:-translate-y-0.5 ${
              isDark
                ? "text-slate-400 hover:bg-red-500/10 hover:text-red-200"
                : "text-gray-500 hover:bg-red-50 hover:text-red-600"
            }`}
          >
            <MdLogout size={21} />
            <span>Logout</span>
          </button>
        </nav>
      </aside>

      {/* Mobile bottom nav */}
      <nav className={`fixed bottom-0 left-0 right-0 z-40 grid grid-cols-6 border-t px-2 py-2 backdrop-blur lg:hidden transition-colors duration-300 ${
        isDark ? "border-white/5 bg-[#0f172a]/95" : "border-gray-200 bg-white/95"
      }`}>
        {sidebarItems.map((item) => (
          <NavLink
            key={item.label}
            to={item.to}
            end={item.to === "/dashboard"}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[9px] font-bold transition ${
                isActive ? activeClass : inactiveClass
              }`
            }
          >
            {item.icon}
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
};

export default Sidebar;
