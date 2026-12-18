import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { titleCase } from "../lib/format";
import Icon from "./Icon";
import { Avatar, ThemeToggle } from "./ui";

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  const { pathname } = useLocation();
  if (!user) return null;
  // Request detail pages belong to "Requests"; the create form has its own entry.
  const onRequests = pathname.startsWith("/requests") && pathname !== "/requests/new";
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo" aria-hidden="true"><Icon name="logo" size={20} /></span>
          <div>
            <div className="brand-name">Service Desk</div>
            <div className="brand-sub">IT · HR · Facilities</div>
          </div>
        </div>

        <nav className="nav" aria-label="Main">
          <div className="nav-section">Workspace</div>
          <NavLink to="/" end><Icon name="dashboard" />Dashboard</NavLink>
          <NavLink to="/requests" className={() => (onRequests ? "active" : "")}><Icon name="inbox" />Requests</NavLink>
          <NavLink to="/requests/new"><Icon name="plus" />New request</NavLink>
          <NavLink to="/sla"><Icon name="timer" />SLA policies</NavLink>
          {hasRole("admin") && (
            <>
              <div className="nav-section">Administration</div>
              <NavLink to="/admin/users"><Icon name="users" />Users</NavLink>
              <NavLink to="/admin/audit"><Icon name="shield" />Audit log</NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-foot">
          <div className="me">
            <Avatar user={user} />
            <div className="me-text">
              <strong>{user.full_name}</strong>
              <span className="muted small">
                {titleCase(user.role)}
                {user.department ? ` · ${user.department}` : ""}
              </span>
            </div>
          </div>
          <div className="foot-actions">
            <ThemeToggle />
            <button className="btn btn-ghost btn-sm signout" onClick={logout}>
              <Icon name="logout" size={16} /> Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
