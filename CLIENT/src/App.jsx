import React, { useState, useEffect } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  Outlet,
} from "react-router-dom";
import { io } from "socket.io-client";

import { ThemeProvider } from "./context/ThemeContext";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import Chatbot from "./components/Chatbot";
import FaultAlertPopup from "./components/FaultAlertPopup";

import Dashboard from "./pages/Dashboard";
import DataLogs from "./pages/DataLogs";
import Sensors from "./pages/Sensors";
import Login from "./pages/authentication/Login";
import Register from "./pages/authentication/Register";
import Profile from "./components/UserProfile";
import ForgotPassword from "./pages/authentication/ForgotPassword";
import AuthCallback from "./pages/authentication/AuthCallback";
import QAuth from "./pages/authentication/QAuth";
import FaultLogs from "./pages/FaultLogs";
import Analytics from "./pages/Analytics";

// Socket.IO connects to the server origin (no /api path)
const API_BASE = (process.env.REACT_APP_API_URL || "http://localhost:8000").replace(/\/api$/, "");

// ── Auth guard ────────────────────────────────────────────────────────────────
function RequireAuth() {
  const location = useLocation();
  const isAuthenticated = localStorage.getItem("isAuthenticated") === "true";

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  return <Outlet />;
}

// ── Main layout ───────────────────────────────────────────────────────────────
function MainLayout() {
  const [faultAlert, setFaultAlert] = useState(null);
  const [chatbotFault, setChatbotFault] = useState(null);

  useEffect(() => {
    const socket = io(API_BASE, {
      transports: ["polling", "websocket"],
      reconnectionAttempts: 5,
    });

    socket.on("connect", () => {
      console.log("[Socket.IO] connected:", socket.id);
    });

    socket.on("fault_alert", (payload) => {
      console.log("[fault_alert received]", payload);
      setFaultAlert(payload);
    });

    socket.on("connect_error", (err) => {
      console.warn("[Socket.IO] connection error:", err.message);
    });

    return () => socket.disconnect();
  }, []);

  function handleAskChatbot(fault) {
    setChatbotFault({ ...fault, _ts: Date.now() });
  }

  function handleFaultHandled() {
    setChatbotFault(null);
  }

  return (
    <div className="app-shell">
      <Header />

      <div className="flex min-h-[calc(100vh-56px)]">
        <Sidebar />
        <main className="flex-1 overflow-x-hidden p-4 pb-24 md:p-6 md:pb-24 lg:px-9 lg:py-7">
          <div className="mx-auto w-full max-w-[1800px]">
            <Outlet />
          </div>
        </main>
      </div>

      <FaultAlertPopup
        fault={faultAlert}
        onDismiss={() => setFaultAlert(null)}
        onAskChatbot={handleAskChatbot}
      />

      <Chatbot
        faultContext={chatbotFault}
        onFaultHandled={handleFaultHandled}
      />
    </div>
  );
}

// ── Root app ──────────────────────────────────────────────────────────────────
export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          {/* Public — login is the landing page */}
          <Route path="/login" element={<Login />} />
          <Route path="/qauth" element={<QAuth />} />
          <Route path="/oauth-callback" element={<AuthCallback />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />

          {/* Root -> login */}
          <Route path="/" element={<Navigate to="/login" replace />} />

          {/* Protected */}
          <Route element={<RequireAuth />}>
            <Route element={<MainLayout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/data-logs" element={<DataLogs />} />
              <Route path="/sensors" element={<Sensors />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/fault-logs" element={<FaultLogs />} />
              <Route path="/analytics" element={<Analytics />} />
            </Route>
          </Route>

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}
