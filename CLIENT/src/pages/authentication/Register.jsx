import React, { useState, useEffect } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { getApiUrl } from "../../lib/backend";

export default function Register() {
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    company_id: "",
    ph_no: "",
    security_qn: "",
    security_ans: "",
    role: "user",
  });
  const location = useLocation();
  const [fromOAuth, setFromOAuth] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const handleChange = (event) => {
    setForm({
      ...form,
      [event.target.name]: event.target.value,
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    try {
      const res = await fetch(`${getApiUrl()}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const data = await res.json();
      if (res.ok) {
        localStorage.setItem("token", data.token);
        localStorage.setItem("isAuthenticated", "true");
        localStorage.setItem("user", JSON.stringify(data));
        navigate("/");
      } else {
        setError(data.error || "Registration failed");
      }
    } catch {
      setError("Server error. Please try again.");
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const email = params.get("email");
    const name = params.get("name");
    const err = params.get("error");

    if (email || name) {
      const cleanEmail =
        email && email !== "null" && email !== "undefined" ? email : undefined;
      const cleanName =
        name && name !== "null" && name !== "undefined" ? name : undefined;

      setForm((current) => ({
        ...current,
        email: cleanEmail || current.email,
        username: cleanName || current.username,
      }));
      setFromOAuth(Boolean(cleanEmail || cleanName));
    }

    if (err === "oauth_state_mismatch") {
      setFromOAuth(false);
      setError(
        "We could not complete Google sign-in. You can retry or register manually.",
      );
    }
  }, [location.search]);

  const retryGoogle = () => {
    window.location.href = `${getApiUrl()}/auth/google`;
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <section className="w-full max-w-xl rounded-lg border border-white/10 bg-slate-950/70 p-6 shadow-2xl shadow-slate-950/40 backdrop-blur sm:p-8">
        <h2 className="text-2xl font-semibold text-white">Create account</h2>
        <p className="mt-2 text-sm text-slate-400">
          Register your profile to access the monitoring dashboard.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-500/10 p-3 text-sm text-amber-100">
            <p>{error}</p>
            {!fromOAuth && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={retryGoogle} className="button-secondary">
                  Retry Google Sign-in
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fromOAuth && (
            <div className="sm:col-span-2 rounded-lg border border-cyan-400/20 bg-cyan-500/10 p-3 text-sm text-cyan-100">
              We found a Google account for <strong>{form.email}</strong>.
              Complete registration to continue.
            </div>
          )}

          <input
            type="text"
            name="username"
            placeholder="Username"
            value={form.username}
            onChange={handleChange}
            className="field"
            required
          />
          <input
            type="email"
            name="email"
            placeholder="Email"
            value={form.email}
            onChange={handleChange}
            className="field"
            required
            readOnly={fromOAuth}
          />
          <input
            type="password"
            name="password"
            placeholder="Password"
            value={form.password}
            onChange={handleChange}
            autoFocus={fromOAuth}
            className="field"
            required
          />
          <input
            type="text"
            name="company_id"
            placeholder="Company ID"
            value={form.company_id}
            onChange={handleChange}
            className="field"
          />
          <input
            type="text"
            name="ph_no"
            placeholder="Phone Number"
            value={form.ph_no}
            onChange={handleChange}
            className="field"
          />
          <select
            name="role"
            value={form.role}
            onChange={handleChange}
            className="field"
          >
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          <select
            name="security_qn"
            value={form.security_qn}
            onChange={handleChange}
            className="field sm:col-span-2"
            required
          >
            <option value="">Select Security Question</option>
            <option value="pet_name">What was the name of your first pet?</option>
            <option value="first_school">
              What was the name of your first school?
            </option>
            <option value="birth_city">In what city were you born?</option>
            <option value="childhood_nickname">
              What was your childhood nickname?
            </option>
            <option value="favorite_teacher">
              What is the name of your favorite teacher?
            </option>
          </select>
          <input
            type="text"
            name="security_ans"
            placeholder="Your Answer"
            value={form.security_ans}
            onChange={handleChange}
            className="field sm:col-span-2"
            required
          />
          <button type="submit" className="button-primary sm:col-span-2">
            Register
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-400">
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-cyan-300">
            Login
          </Link>
        </p>
      </section>
    </main>
  );
}
