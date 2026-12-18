import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth";
import Icon from "../components/Icon";
import { Alert, Avatar, Field, ThemeToggle } from "../components/ui";

// Matches backend/app/seed.py — fictional demo accounts only.
const DEMO = [
  { id: 8, email: "employee@example.com", name: "Sam Employee", role: "Employee" },
  { id: 3, email: "it.agent@example.com", name: "Riley IT-Agent", role: "IT agent" },
  { id: 2, email: "it.manager@example.com", name: "Morgan IT-Manager", role: "IT manager" },
  { id: 1, email: "admin@example.com", name: "Avery Admin", role: "Admin" },
] as const;

const FEATURES = [
  { icon: "inbox", title: "One front door", text: "Raise IT, HR and Facilities requests in one place." },
  { icon: "timer", title: "SLA-tracked", text: "Every request has an owner and a deadline." },
  { icon: "shield", title: "Fully audited", text: "An append-only record of every action." },
] as const;

export default function LoginPage() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      nav("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-hero" aria-hidden="true">
        <div className="brand brand-hero">
          <span className="logo"><Icon name="logo" size={22} /></span>
          <div className="brand-name">Service Desk</div>
        </div>
        <div className="hero-copy">
          <h2>Every request, owned and on time.</h2>
          <p>The internal portal for raising, routing and tracking employee service requests.</p>
          <ul className="hero-features">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <span className="hero-icon"><Icon name={f.icon} size={18} /></span>
                <div>
                  <strong>{f.title}</strong>
                  <span>{f.text}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="hero-foot">Arrowstack Full Stack Internship · Project 2</div>
      </section>

      <section className="login-panel">
        <div className="login-top"><ThemeToggle /></div>
        <form className="login-form" onSubmit={submit} noValidate>
          <div>
            <h1>Welcome back</h1>
            <p className="muted">Sign in with your work account to continue.</p>
          </div>
          {error && <Alert>{error}</Alert>}
          <Field label="Work email">
            <input type="email" autoComplete="username" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy || !email || !password}>
            {busy ? "Signing in…" : "Sign in"}
          </button>

          <div className="demo">
            <div className="demo-head">
              <span>Demo accounts</span>
              <span className="muted small">password <code>Password123</code></span>
            </div>
            <div className="demo-grid">
              {DEMO.map((d) => (
                <button
                  type="button"
                  key={d.email}
                  className={`demo-card ${email === d.email ? "selected" : ""}`}
                  onClick={() => {
                    setEmail(d.email);
                    setPassword("Password123");
                  }}
                >
                  <Avatar user={{ id: d.id, full_name: d.name }} size="sm" />
                  <span>{d.role}</span>
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
