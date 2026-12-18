import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth";
import { Alert, Field } from "../components/ui";

// Matches backend/app/seed.py — fictional demo accounts only.
const DEMO = [
  ["employee@example.com", "Employee"],
  ["it.agent@example.com", "IT agent"],
  ["it.manager@example.com", "IT manager"],
  ["admin@example.com", "Admin"],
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
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit} noValidate>
        <h1>
          <span className="brand-mark" aria-hidden="true">◆</span> Service Desk
        </h1>
        <p className="muted">Raise and track IT, HR and Facilities requests.</p>
        {error && <Alert>{error}</Alert>}
        <Field label="Work email">
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <button className="btn btn-primary btn-block" disabled={busy || !email || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div className="demo">
          <div className="muted small">Demo accounts (password <code>Password123</code>):</div>
          <div className="demo-buttons">
            {DEMO.map(([e, label]) => (
              <button type="button" key={e} className="btn btn-ghost btn-sm" onClick={() => { setEmail(e); setPassword("Password123"); }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </form>
    </div>
  );
}
