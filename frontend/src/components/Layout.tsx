import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { titleCase } from "../lib/format";
import CommandPalette, { SHORTCUT_LABEL } from "./CommandPalette";
import Icon from "./Icon";
import Shortcuts from "./Shortcuts";
import { Avatar, ThemeToggle } from "./ui";

/** Decorative animated background shared by the app shell and the sign-in page. */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <span className="blob blob-1" />
      <span className="blob blob-2" />
      <span className="blob blob-3" />
      <span className="aurora-grid" />
    </div>
  );
}

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  const { pathname } = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  if (!user) return null;
  // Request detail pages belong to "Requests"; the create form has its own entry.
  const onRequests = pathname.startsWith("/requests") && pathname !== "/requests/new";
  return (
    <div className="shell">
      <Aurora />
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="Service Desk home">
            <span className="logo" aria-hidden="true"><Icon name="logo" size={18} /></span>
            <span className="brand-name">Service Desk</span>
          </Link>

          <nav className="nav" aria-label="Main">
            <NavLink to="/" end><Icon name="dashboard" size={16} /><span>Dashboard</span></NavLink>
            <NavLink to="/requests" className={() => (onRequests ? "active" : "")}><Icon name="inbox" size={16} /><span>Requests</span></NavLink>
            <NavLink to="/requests/new"><Icon name="plus" size={16} /><span>New request</span></NavLink>
            <NavLink to="/sla"><Icon name="timer" size={16} /><span>SLA</span></NavLink>
            {hasRole("admin") && (
              <>
                <span className="nav-divider" aria-hidden="true" />
                <NavLink to="/admin/users"><Icon name="users" size={16} /><span>Users</span></NavLink>
                <NavLink to="/admin/audit"><Icon name="shield" size={16} /><span>Audit</span></NavLink>
              </>
            )}
          </nav>

          <div className="top-actions">
            <button type="button" className="search-trigger" onClick={() => setPaletteOpen(true)} aria-label="Search and commands" aria-keyshortcuts="Meta+K Control+K">
              <Icon name="search" size={15} />
              <span className="search-label">Search</span>
              <kbd>{SHORTCUT_LABEL}</kbd>
            </button>
            <ThemeToggle />
            <div className="me">
              <Avatar user={user} size="sm" />
              <div className="me-text">
                <strong>{user.full_name}</strong>
                <span>
                  {titleCase(user.role)}
                  {user.department ? ` · ${user.department}` : ""}
                </span>
              </div>
            </div>
            <button className="btn btn-ghost btn-sm signout" onClick={logout} title="Sign out">
              <Icon name="logout" size={16} />
              <span className="signout-label">Sign out</span>
            </button>
          </div>
        </div>
      </header>
      <main className="content" key={pathname}>
        <Outlet />
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Shortcuts helpOpen={helpOpen} onHelpChange={setHelpOpen} />
      <footer className="app-foot">
        <span>Service Desk · Employee Service Request System</span>
        <button type="button" className="foot-shortcuts" onClick={() => setHelpOpen(true)} aria-keyshortcuts="Shift+Slash">
          <Icon name="keyboard" size={14} /> Shortcuts <kbd>?</kbd>
        </button>
      </footer>
    </div>
  );
}
