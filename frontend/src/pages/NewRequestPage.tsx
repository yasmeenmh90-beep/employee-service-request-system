import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, PRIORITIES, type Department, type Priority, type ServiceRequestDetail, type SlaPolicy } from "../api/types";
import Icon from "../components/Icon";
import { Alert, DEPT_ICON, Field } from "../components/ui";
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
      <div>
        <h1>New service request</h1>
        <p className="muted">Tell us what you need. It goes straight to the right team's queue.</p>
      </div>
      <form className="card form form-lg" onSubmit={submit} noValidate>
        {formError && <Alert>{formError}</Alert>}
        <fieldset className="choice-group">
          <legend className="field-label">Which team can help?</legend>
          <div className="choice-grid">
            {DEPARTMENTS.map((d) => (
              <label key={d} className={`choice ${category === d ? "selected" : ""}`}>
                <input type="radio" name="category" value={d} checked={category === d} onChange={() => setCategory(d)} className="sr-only" />
                <span className="choice-icon"><Icon name={DEPT_ICON[d]} size={20} /></span>
                <span className="choice-title">{titleCase(d)}</span>
                <span className="choice-sub">{CATEGORY_HINT[d]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Title" error={errors.title} hint={`${title.trim().length}/150`}>
          <input value={title} maxLength={150} onChange={(e) => { setTitle(e.target.value); if (errors.title) setErrors({ ...errors, title: "" }); }} placeholder="Short summary, e.g. VPN disconnects every 10 minutes" />
        </Field>
        <Field label="Description" error={errors.description}>
          <textarea rows={6} value={description} maxLength={5000} onChange={(e) => { setDescription(e.target.value); if (errors.description) setErrors({ ...errors, description: "" }); }} placeholder="What happened, since when, what you already tried, location/asset tag…" />
        </Field>
        <fieldset className="choice-group">
          <legend className="field-label">Priority</legend>
          <div className="segmented" role="radiogroup" aria-label="Priority">
            {PRIORITIES.map((p) => (
              <label key={p} data-priority={p} className={priority === p ? "selected" : ""}>
                <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} className="sr-only" />
                {titleCase(p)}
              </label>
            ))}
          </div>
        </fieldset>
        {policy && (
          <div className="sla-callout">
            <Icon name="timer" size={18} />
            <div>
              <strong>Service target for {titleCase(category)} · {titleCase(priority)}</strong>
              <span className="muted small">First response within {policy.response_hours} h · resolution within {policy.resolution_hours} h</span>
            </div>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={() => nav(-1)}>Cancel</button>
          <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? "Submitting…" : "Submit request"}</button>
        </div>
      </form>
    </div>
  );
}
