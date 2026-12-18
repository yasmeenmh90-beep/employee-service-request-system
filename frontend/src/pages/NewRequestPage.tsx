import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, type Department, type Priority, type ServiceRequestDetail, type SlaPolicy } from "../api/types";
import { Alert, Field } from "../components/ui";
import { titleCase } from "../lib/format";

const CATEGORY_HINT: Record<Department, string> = {
  IT: "Hardware, software, access, network, accounts",
  HR: "Payroll, leave, letters, personal details, policy questions",
  FACILITIES: "Building, furniture, access cards, repairs, cleaning",
};

/** Client-side checks mirror the API rules so users get instant feedback; the API remains the authority. */
function validate(title: string, description: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (title.trim().length < 5) e.title = "Title must be at least 5 characters";
  if (title.trim().length > 150) e.title = "Title must be at most 150 characters";
  if (description.trim().length < 10) e.description = "Please describe the issue in at least 10 characters";
  if (description.trim().length > 5000) e.description = "Description must be at most 5000 characters";
  return e;
}

export default function NewRequestPage() {
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<Department>("IT");
  const [priority, setPriority] = useState<Priority>("medium");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [policies, setPolicies] = useState<SlaPolicy[]>([]);

  useEffect(() => {
    api<SlaPolicy[]>("/sla-policies").then(setPolicies).catch(() => setPolicies([]));
  }, []);
  const policy = policies.find((p) => p.category === category && p.priority === priority);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validate(title, description);
    setErrors(v);
    setFormError(null);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const created = await api<ServiceRequestDetail>("/requests", { method: "POST", body: { title, description, category, priority } });
      nav(`/requests/${created.id}`, { state: { flash: `${created.reference} created` } });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setFormError(err.message);
      } else setFormError("Could not create the request");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack narrow">
      <h1>New service request</h1>
      <form className="card form" onSubmit={submit} noValidate>
        {formError && <Alert>{formError}</Alert>}
        <Field label="Category" hint={CATEGORY_HINT[category]}>
          <select value={category} onChange={(e) => setCategory(e.target.value as Department)}>
            {DEPARTMENTS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}
          </select>
        </Field>
        <Field label="Title" error={errors.title} hint={`${title.trim().length}/150`}>
          <input value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary, e.g. VPN disconnects every 10 minutes" />
        </Field>
        <Field label="Description" error={errors.description}>
          <textarea rows={6} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} placeholder="What happened, since when, what you already tried, location/asset tag…" />
        </Field>
        <Field label="Priority" hint={policy ? `Target: first response within ${policy.response_hours}h, resolution within ${policy.resolution_hours}h` : undefined}>
          <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}
          </select>
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={() => nav(-1)}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Submitting…" : "Submit request"}</button>
        </div>
      </form>
    </div>
  );
}
