import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { getApiUrl } from "../../lib/backend";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [securityQn, setSecurityQn] = useState("");
  const [answer, setAnswer] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState(1);
  const [message, setMessage] = useState("");
  const navigate = useNavigate();

  const handleEmailSubmit = async (event) => {
    event.preventDefault();
    setMessage("");

    const res = await fetch(`${getApiUrl()}/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();

    if (res.ok) {
      setSecurityQn(data.security_qn);
      setStep(2);
    } else {
      setMessage(data.error);
    }
  };

  const handleResetSubmit = async (event) => {
    event.preventDefault();
    setMessage("");

    const res = await fetch(`${getApiUrl()}/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        security_ans: answer,
        new_password: newPassword,
      }),
    });
    const data = await res.json();

    if (res.ok) {
      setMessage("Password reset successful. Redirecting to login...");
      setTimeout(() => navigate("/login"), 2000);
    } else {
      setMessage(data.error);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <section className="w-full max-w-md rounded-lg border border-white/10 bg-slate-950/70 p-6 shadow-2xl shadow-slate-950/40 backdrop-blur sm:p-8">
        <h2 className="text-2xl font-semibold text-white">Reset password</h2>
        <p className="mt-2 text-sm text-slate-400">
          Verify your security answer before creating a new password.
        </p>

        {step === 1 && (
          <form onSubmit={handleEmailSubmit} className="mt-6 space-y-4">
            <input
              type="email"
              placeholder="Enter your email"
              className="field w-full"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <button type="submit" className="button-primary w-full">
              Next
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleResetSubmit} className="mt-6 space-y-4">
            <p className="rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-slate-300">
              Security Question: {securityQn}
            </p>
            <input
              type="text"
              placeholder="Your Answer"
              className="field w-full"
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              required
            />
            <input
              type="password"
              placeholder="New Password"
              className="field w-full"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
            <button type="submit" className="button-primary w-full">
              Reset Password
            </button>
          </form>
        )}

        {message && (
          <p className="mt-4 rounded-lg border border-cyan-400/20 bg-cyan-500/10 px-3 py-2 text-center text-sm text-cyan-100">
            {message}
          </p>
        )}

        <p className="mt-5 text-center text-sm text-slate-400">
          <Link to="/login" className="font-medium text-cyan-300">
            Back to login
          </Link>
        </p>
      </section>
    </main>
  );
}
