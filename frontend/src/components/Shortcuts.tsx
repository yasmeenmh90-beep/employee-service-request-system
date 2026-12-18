import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { useFocusTrap } from "../lib/hooks";
import { SHORTCUT_LABEL } from "./CommandPalette";
import Icon from "./Icon";

interface Jump {
  key: string;
  to: string;
  label: string;
  admin?: boolean;
}

const JUMPS: Jump[] = [
  { key: "d", to: "/", label: "Dashboard" },
  { key: "r", to: "/requests", label: "All requests" },
  { key: "b", to: "/requests?view=board", label: "Request board" },
  { key: "s", to: "/sla", label: "SLA policies" },
  { key: "u", to: "/admin/users", label: "Users", admin: true },
  { key: "a", to: "/admin/audit", label: "Audit log", admin: true },
];

/** How long after "g" the second key still counts. */
const CHORD_MS = 1200;

function typingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (!!target.closest("input, textarea, select") || target.isContentEditable);
}

/**
 * Single-key shortcuts for the whole app: "?" help, "n" new request and
 * "g" followed by a letter to jump to a page. They stay quiet while the user
 * types, holds a modifier, or has a dialog open.
 */
export default function Shortcuts({ helpOpen, onHelpChange }: { helpOpen: boolean; onHelpChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const [chord, setChord] = useState(false);
  const jumps = JUMPS.filter((j) => !j.admin || hasRole("admin"));

  useEffect(() => {
    if (!chord) return;
    const id = window.setTimeout(() => setChord(false), CHORD_MS);
    return () => window.clearTimeout(id);
  }, [chord]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      if (helpOpen || document.querySelector('[aria-modal="true"]')) return;
      const key = e.key.toLowerCase();
      if (chord) {
        setChord(false);
        const jump = jumps.find((j) => j.key === key);
        if (jump) {
          e.preventDefault();
          navigate(jump.to);
        }
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        onHelpChange(true);
      } else if (key === "n" && !e.shiftKey) {
        e.preventDefault();
        navigate("/requests/new");
      } else if (key === "g" && !e.shiftKey) {
        e.preventDefault();
        setChord(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chord, helpOpen, jumps, navigate, onHelpChange]);

  return (
    <>
      {chord && (
        <div className="chord-hint" role="status">
          <kbd>G</kbd> then {jumps.map((j) => <span key={j.key}><kbd>{j.key.toUpperCase()}</kbd> {j.label}</span>)}
        </div>
      )}
      {helpOpen && <ShortcutHelp jumps={jumps} onClose={() => onHelpChange(false)} />}
    </>
  );
}

function ShortcutHelp({ jumps, onClose }: { jumps: Jump[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows: [string[], string][] = [
    [[SHORTCUT_LABEL], "Search and commands"],
    [["/"], "Search and commands"],
    [["N"], "New request"],
    ...jumps.map((j): [string[], string] => [["G", j.key.toUpperCase()], j.label]),
    [["?"], "Show this help"],
    [["Esc"], "Close a dialog or preview"],
  ];

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="dialog glass shortcut-help" role="dialog" aria-modal="true" aria-labelledby="shortcut-title">
        <div className="dialog-head">
          <h2 id="shortcut-title"><Icon name="keyboard" size={18} /> Keyboard shortcuts</h2>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Close shortcuts" onClick={onClose}>
            <Icon name="x" size={17} />
          </button>
        </div>
        <dl className="shortcut-list">
          {rows.map(([keys, label]) => (
            <div key={keys.join("+") + label}>
              <dt>{keys.map((k, i) => <span key={k}>{i > 0 && <span className="muted small"> then </span>}<kbd>{k}</kbd></span>)}</dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
        <p className="muted small">Single-key shortcuts are ignored while you type in a field.</p>
      </div>
    </div>
  );
}
