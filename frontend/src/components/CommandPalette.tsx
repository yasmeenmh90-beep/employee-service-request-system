import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { Page, ServiceRequest } from "../api/types";
import { useAuth } from "../auth";
import { useFocusTrap } from "../lib/hooks";
import { currentTheme, setTheme } from "../lib/theme";
import Icon, { type IconName } from "./Icon";
import { StatusBadge } from "./ui";

interface Entry {
  id: string;
  group: "Requests" | "Go to" | "Actions";
  label: string;
  sub?: string;
  icon: IconName;
  keywords?: string;
  trailing?: ReactNode;
  run: () => void;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const SHORTCUT_LABEL = isMac ? "⌘K" : "Ctrl K";

/** Opens on ⌘K / Ctrl+K (or "/" outside a text field): jump to a page, run an action or find a request. */
export default function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<ServiceRequest[]>([]);
  const [searching, setSearching] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  // Global shortcuts.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, select") || e.target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "/" && !typing && !open) {
        e.preventDefault();
        onOpenChange(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
      setActive(0);
    }
  }, [open]);

  // Request search, debounced; stale responses are ignored.
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const t = window.setTimeout(() => {
      api<Page<ServiceRequest>>("/requests", { query: { q, page_size: 6, sort: "-updated_at" } })
        .then((p) => !cancelled && setResults(p.items))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setSearching(false));
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, open]);

  const close = () => onOpenChange(false);
  const go = (to: string) => () => {
    close();
    navigate(to);
  };

  const entries = useMemo<Entry[]>(() => {
    if (!user) return [];
    const staff = user.role !== "employee";
    const pages: Entry[] = [
      { id: "p-dash", group: "Go to", label: "Dashboard", icon: "dashboard", keywords: "home overview kpi", run: go("/") },
      { id: "p-req", group: "Go to", label: "All requests", icon: "inbox", keywords: "list table queue", run: go("/requests") },
      { id: "p-board", group: "Go to", label: "Request board", sub: "Kanban view", icon: "dashboard", keywords: "kanban columns drag", run: go("/requests?view=board") },
      { id: "p-new", group: "Go to", label: "New request", sub: "Raise a ticket", icon: "plus", keywords: "create raise ticket", run: go("/requests/new") },
      { id: "p-breached", group: "Go to", label: "Breached requests", sub: "Past their SLA", icon: "alert", keywords: "overdue sla late", run: go("/requests?breached=true") },
      ...(staff ? [{ id: "p-unassigned", group: "Go to" as const, label: "Unassigned requests", icon: "users" as IconName, keywords: "queue triage", run: go("/requests?unassigned=true") }] : []),
      { id: "p-sla", group: "Go to", label: "SLA policies", icon: "timer", keywords: "targets hours", run: go("/sla") },
      ...(hasRole("admin")
        ? [
            { id: "p-users", group: "Go to" as const, label: "Users", icon: "users" as IconName, keywords: "admin accounts people", run: go("/admin/users") },
            { id: "p-audit", group: "Go to" as const, label: "Audit log", icon: "shield" as IconName, keywords: "admin activity history", run: go("/admin/audit") },
          ]
        : []),
      {
        id: "a-theme",
        group: "Actions",
        label: `Switch to ${currentTheme() === "dark" ? "light" : "dark"} mode`,
        icon: currentTheme() === "dark" ? "sun" : "moon",
        keywords: "theme appearance dark light",
        run: () => {
          setTheme(currentTheme() === "dark" ? "light" : "dark");
          close();
        },
      },
      { id: "a-out", group: "Actions", label: "Sign out", icon: "logout", keywords: "logout exit", run: () => { close(); logout(); } },
    ];
    const q = query.trim().toLowerCase();
    const matched = q ? pages.filter((p) => `${p.label} ${p.sub ?? ""} ${p.keywords ?? ""}`.toLowerCase().includes(q)) : pages;
    const found: Entry[] = results.map((r) => ({
      id: `r-${r.id}`,
      group: "Requests",
      label: r.title,
      sub: `${r.reference} · ${r.requester.full_name}`,
      icon: "message",
      trailing: <StatusBadge status={r.status} />,
      run: go(`/requests/${r.id}`),
    }));
    return [...found, ...matched];
  }, [user, query, results, open]);

  useEffect(() => setActive(0), [query, results]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (entries.length ? (a + 1) % entries.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (entries.length ? (a - 1 + entries.length) % entries.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      entries[active]?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  let lastGroup = "";
  return (
    <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialogRef} className="palette glass" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={entries[active] ? `pal-${entries[active].id}` : undefined}
            placeholder="Search requests, pages and actions…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {searching ? <span className="palette-spin" aria-label="Searching" /> : <kbd>esc</kbd>}
        </div>
        <ul className="palette-list" id="palette-list" role="listbox" ref={listRef}>
          {entries.length === 0 && <li className="palette-empty">{searching ? "Searching…" : `No results for “${query}”`}</li>}
          {entries.map((en, i) => {
            const head = en.group !== lastGroup ? en.group : null;
            lastGroup = en.group;
            return (
              <li key={en.id} role="presentation">
                {head && <div className="palette-group" role="presentation">{head}</div>}
                <div
                  id={`pal-${en.id}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className={`palette-item ${i === active ? "active" : ""}`}
                  onMouseMove={() => setActive(i)}
                  onClick={() => en.run()}
                >
                  <span className="palette-icon"><Icon name={en.icon} size={16} /></span>
                  <span className="palette-text">
                    <strong>{en.label}</strong>
                    {en.sub && <span>{en.sub}</span>}
                  </span>
                  {en.trailing}
                  {i === active && <Icon name="chevron" size={15} className="palette-enter" />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>{SHORTCUT_LABEL}</kbd> toggle</span>
        </div>
      </div>
    </div>
  );
}
