import React, { useState, useEffect } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { getApiUrl } from "../../lib/backend";
import bmsBg from "../../assets/bms-login-bg.svg";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const err = params.get("error");
    if (err === "oauth_state_mismatch") {
      const emailParam = params.get("email");
      const name = params.get("name");
      const qs = new URLSearchParams();
      if (emailParam) qs.set("email", emailParam);
      if (name) qs.set("name", name);
      qs.set("error", "oauth_state_mismatch");
      navigate(`/register?${qs.toString()}`, { replace: true });
    }
  }, [location.search, navigate]);

  const handleGoogleLogin = () => {
    window.location.href = `${getApiUrl()}/auth/google`;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    try {
      const res = await fetch(`${getApiUrl()}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });

      const data = await res.json();
      if (res.ok) {
        localStorage.setItem("token", data.token);
        localStorage.setItem("isAuthenticated", "true");
        localStorage.setItem("role", role);
        // REPLACE with:
        navigate(role === "admin" ? "/admin" : "/dashboard");
      } else {
        setError(data.error || "Login failed");
      }
    } catch {
      setError("Server error. Please try again.");
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-10 overflow-hidden">
      {/* ── Full-screen background image ── */}
      <div
        className="absolute inset-0 z-0"
        style={{
          backgroundImage: `url(${bmsBg})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
        }}
      />
      {/* Dark overlay for contrast */}
      <div className="absolute inset-0 z-0 bg-slate-950/40" />

      <section className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-2xl border border-white/10 bg-slate-950/60 shadow-2xl shadow-cyan-500/5 backdrop-blur-xl lg:grid-cols-[1.1fr_0.9fr]">
        {/* ── Left panel: illustration + text ── */}
        <div className="relative hidden overflow-hidden border-r border-white/10 lg:block">
          {/* Background illustration in left panel */}
          <div
            className="absolute inset-0 opacity-30"
            style={{
              backgroundImage: `url(${bmsBg})`,
              backgroundSize: "cover",
              backgroundPosition: "center top",
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950/80 via-slate-950/60 to-cyan-950/40" />

          <div className="relative z-10 flex h-full flex-col justify-between p-10">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/30">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 text-cyan-400" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="6" y="4" width="12" height="18" rx="2" />
                    <rect x="9" y="1" width="6" height="3" rx="1" />
                    <rect x="9" y="10" width="6" height="8" rx="1" fill="currentColor" opacity="0.3" />
                  </svg>
                </div>
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">
                  BMS
                </p>
              </div>
              <h1 className="mt-6 text-4xl font-semibold leading-tight text-white">
                Intelligent Battery Monitoring & Fault Detection.
              </h1>
              <p className="mt-4 text-sm leading-6 text-slate-400">
                Real-time sensor data, ML-powered anomaly detection, and
                predictive fault intelligence — all from one secure dashboard.
              </p>
            </div>

            {/* Feature highlights */}
            <div className="mt-8 space-y-3">
              {[
                { icon: "M13 10V3L4 14h7v7l9-11h-7z", label: "Live voltage, current & temperature streaming" },
                { icon: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z", label: "Isolation Forest + XGBoost fault detection" },
                { icon: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z", label: "Automated fault alerts with confidence scoring" },
              ].map(({ icon, label }) => (
                <div key={label} className="flex items-start gap-3">
                  <svg className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
                  </svg>
                  <span className="text-xs leading-5 text-slate-400/80">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Right panel: login form ── */}
        <div className="p-6 sm:p-8">
          <h2 className="text-2xl font-semibold text-white">Sign in</h2>
          <p className="mt-2 text-sm text-slate-400">
            Use your registered account to continue.
          </p>

          {error && (
            <p className="mt-4 rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <input
              type="email"
              placeholder="Email"
              className="field w-full"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password"
              className="field w-full"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <select
              className="field w-full"
              value={role}
              onChange={(event) => setRole(event.target.value)}
              required
            >
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>

            <div className="flex justify-end">
              <Link
                to="/forgot-password"
                className="text-sm font-medium text-cyan-300 hover:text-cyan-200"
              >
                Forgot password?
              </Link>
            </div>

            <button type="submit" className="button-primary w-full">
              Login
            </button>
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="button-secondary w-full"
            >
              Continue with Google
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-400">
            Do not have an account?{" "}
            <Link to="/register" className="font-medium text-cyan-300">
              Register
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
