import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, type SlaPolicy } from "../api/types";
import { useAuth } from "../auth";
import { Alert, CategoryBadge, PriorityBadge, Spinner } from "../components/ui";
import { titleCase } from "../lib/format";

function Row({ p, editable, onSaved }: { p: SlaPolicy; editable: boolean; onSaved: (msg: string) => void }) {
  const [resp, setResp] = useState(p.response_hours);
  const [res, setRes] = useState(p.resolution_hours);
  const [err, setErr] = useState<string | null>(null);
  const dirty = resp !== p.response_hours || res !== p.resolution_hours;

  async function save() {
    setErr(null);
    try {
      await api(`/sla-policies/${p.id}`, { method: "PUT", body: { response_hours: resp, resolution_hours: res } });
      onSaved(`${titleCase(p.category)} / ${p.priority} updated`);
    } catch (e) {
      setErr(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Save failed");
    }
  }

  return (
    <tr>
      <td><CategoryBadge category={p.category} /></td>
      <td><PriorityBadge priority={p.priority} /></td>
      <td className="num">{editable ? <input className="num-input" type="number" min={1} value={resp} onChange={(e) => setResp(Number(e.target.value))} aria-label="Response hours" /> : `${p.response_hours} h`}</td>
      <td className="num">{editable ? <input className="num-input" type="number" min={1} value={res} onChange={(e) => setRes(Number(e.target.value))} aria-label="Resolution hours" /> : `${p.resolution_hours} h`}</td>
      {editable && (
        <td>
          <button className="btn btn-sm" disabled={!dirty} onClick={save}>Save</button>
          {err && <div className="field-error small">{err}</div>}
        </td>
      )}
    </tr>
  );
}

export default function SlaPage() {
  const { hasRole } = useAuth();
  const [policies, setPolicies] = useState<SlaPolicy[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editable = hasRole("admin");

  const load = () => api<SlaPolicy[]>("/sla-policies").then(setPolicies).catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load"));
  useEffect(() => { load(); }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!policies) return <Spinner />;
  const order = (p: SlaPolicy) => DEPARTMENTS.indexOf(p.category) * 10 + (3 - PRIORITIES.indexOf(p.priority));

  return (
    <div className="stack narrow-wide">
      <div>
        <h1>SLA policies</h1>
        <p className="muted">
        Targets in wall-clock hours from when a request is raised. Changes apply to new or re-prioritised requests; existing due dates are kept.
        </p>
      </div>
      {msg && <Alert kind="success">{msg}</Alert>}
      <div className="card table-card">
        <table className="table">
          <thead>
            <tr><th>Category</th><th>Priority</th><th className="num">First response</th><th className="num">Resolution</th>{editable && <th />}</tr>
          </thead>
          <tbody>
            {[...policies].sort((a, b) => order(a) - order(b)).map((p) => (
              <Row key={`${p.id}-${p.response_hours}-${p.resolution_hours}`} p={p} editable={editable} onSaved={(m) => { setMsg(m); load(); }} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
