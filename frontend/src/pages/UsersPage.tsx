import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api/client";
import { DEPARTMENTS, ROLES, type Department, type Page, type Role, type User } from "../api/types";
import { useAuth } from "../auth";
import { useToast } from "../components/toast";
import Icon from "../components/Icon";
import { Alert, Avatar, Field, Pagination, Spinner } from "../components/ui";
import { titleCase } from "../lib/format";

const EMPTY = { email: "", full_name: "", password: "", role: "employee" as Role, department: "" as Department | "" };

export default function UsersPage() {
  const { user: me } = useAuth();
  const [data, setData] = useState<Page<User> | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const toast = useToast();

  const load = () => api<Page<User>>("/users", { query: { page, page_size: 20, q } }).then(setData).catch(() => setData(null));
  useEffect(() => { load(); }, [page]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    try {
      const u = await api<User>("/users", { method: "POST", body: { ...form, department: form.department || null } });
      setMsg(null);
      toast(`Created ${u.email}`);
      setForm(EMPTY);
      load();
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = err.fieldErrors();
        setErrors(fe);
        setMsg({ kind: "error", text: Object.keys(fe).length ? "Please fix the highlighted fields" : err.message });
      }
    }
  }

  async function update(u: User, body: Partial<Pick<User, "role" | "department" | "is_active">>) {
    try {
      await api(`/users/${u.id}`, { method: "PATCH", body });
      setMsg(null);
      toast(`Updated ${u.email}`);
      load();
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? err.message : "Update failed" });
    }
  }

  const needsDept = form.role === "agent" || form.role === "manager";

  return (
    <div className="stack">
      <div>
        <h1>Users</h1>
        <p className="muted">Manage accounts, roles and departments. Users are deactivated, never deleted, so the audit trail stays intact.</p>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="detail-grid">
        <div className="card table-card">
          <form className="filter-search pad" onSubmit={(e) => { e.preventDefault(); setPage(1); load(); }}>
            <span className="input-icon">
              <Icon name="search" size={16} />
              <input placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
            </span>
            <button className="btn">Search</button>
          </form>
          {!data ? <Spinner /> : (
            <>
              <table className="table">
                <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Active</th></tr></thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id} className={u.is_active ? "" : "inactive"}>
                      <td>
                        <span className="person">
                          <Avatar user={u} />
                          <span className="person-text"><span>{u.full_name}</span><span className="muted small">{u.email}</span></span>
                        </span>
                      </td>
                      <td>
                        <select aria-label={`Role for ${u.email}`} value={u.role} disabled={u.id === me?.id} onChange={(e) => update(u, { role: e.target.value as Role })}>
                          {ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}
                        </select>
                      </td>
                      <td>
                        <select aria-label={`Department for ${u.email}`} value={u.department ?? ""} onChange={(e) => update(u, { department: (e.target.value || null) as Department | null })}>
                          <option value="">—</option>
                          {DEPARTMENTS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}
                        </select>
                      </td>
                      <td>
                        <label className="small">
                          <input type="checkbox" checked={u.is_active} disabled={u.id === me?.id} onChange={(e) => update(u, { is_active: e.target.checked })} /> {u.is_active ? "Active" : "Disabled"}
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={page} pageSize={20} total={data.total} onPage={setPage} />
            </>
          )}
        </div>
        <form className="card form" onSubmit={create} noValidate>
          <div className="card-head"><h3>Add user</h3><Icon name="users" size={18} /></div>
          <Field label="Full name" error={errors.full_name}><input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
          <Field label="Email" error={errors.email}><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Initial password" error={errors.password} hint="≥ 8 characters, letters and digits">
            <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field label="Role">
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => <option key={r} value={r}>{titleCase(r)}</option>)}
            </select>
          </Field>
          <Field label={needsDept ? "Department (required)" : "Department"} error={errors[""] ?? errors.department}>
            <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value as Department | "" })}>
              <option value="">—</option>
              {DEPARTMENTS.map((d) => <option key={d} value={d}>{titleCase(d)}</option>)}
            </select>
          </Field>
          <button className="btn btn-primary">Create user</button>
        </form>
      </div>
    </div>
  );
}
