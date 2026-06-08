import React, { useState } from "react";
import { FaUserCircle } from "react-icons/fa";
import { MdBatteryChargingFull } from "react-icons/md";
import Profile from "./UserProfile";
import { useTheme } from "../context/ThemeContext";

const Header = () => {
  const [showProfile, setShowProfile] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b px-4 py-2 shadow-lg md:px-6 transition-colors duration-300 ${
          isDark
            ? "border-white/5 bg-[#111827]"
            : "border-gray-200 bg-white shadow-gray-200/40"
        }`}
      >
        <div className="mx-auto flex h-10 max-w-[1800px] items-center justify-between gap-4">
          {/* Logo */}
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${
                isDark
                  ? "bg-blue-400/15 text-cyan-200 ring-cyan-200/25"
                  : "bg-blue-50 text-blue-600 ring-blue-200"
              }`}
            >
              <MdBatteryChargingFull size={22} />
            </div>
            <div className="min-w-0">
              <p
                className={`text-[11px] font-bold uppercase tracking-[0.24em] ${
                  isDark ? "text-cyan-200" : "text-blue-600"
                }`}
              >
                Industrial BMS
              </p>
              <h1
                className={`truncate text-base font-bold md:text-xl ${
                  isDark ? "text-white" : "text-gray-900"
                }`}
              >
                Battery Monitoring Dashboard
              </h1>
            </div>
          </div>

          {/* Right side controls */}
          <div className="flex items-center gap-2">
            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className={`relative flex h-9 w-16 items-center rounded-full p-1 transition-colors duration-300 ${
                isDark ? "bg-slate-700" : "bg-gray-200"
              }`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full shadow-md transition-all duration-300 ${
                  isDark
                    ? "translate-x-0 bg-slate-900 text-yellow-300"
                    : "translate-x-7 bg-white text-gray-700"
                }`}
              >
                {isDark ? (
                  /* Moon icon */
                  <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                  </svg>
                ) : (
                  /* Sun icon */
                  <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                    <path
                      fillRule="evenodd"
                      d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </span>
            </button>

            {/* Profile button */}
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              aria-label="Open user profile"
              className={`rounded-full p-1 transition duration-200 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-cyan-300 ${
                isDark
                  ? "text-slate-200 hover:bg-white/10 hover:text-white"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              <FaUserCircle size={34} />
            </button>
          </div>
        </div>
      </header>

      <Profile open={showProfile} onClose={() => setShowProfile(false)} />
    </>
  );
};

export default Header;
