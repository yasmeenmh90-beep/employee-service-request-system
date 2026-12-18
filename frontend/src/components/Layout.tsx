import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth";
import { titleCase } from "../lib/format";

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  if (!user) return null;
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">◆</span> Service Desk
        </div>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/requests">Requests</NavLink>
          <NavLink to="/requests/new">New request</NavLink>
          <NavLink to="/sla">SLA policies</NavLink>
          {hasRole("admin") && <NavLink to="/admin/users">Users</NavLink>}
          {hasRole("admin") && <NavLink to="/admin/audit">Audit log</NavLink>}
        </nav>
        <div className="whoami">
          <div>
            <strong>{user.full_name}</strong>
            <div className="muted small">
              {titleCase(user.role)}
              {user.department ? ` · ${user.department}` : ""}
            </div>
          </div>
          <button className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
