import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Icon from "./Icon";

export type ToastKind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

const ToastContext = createContext<(text: string, kind?: ToastKind) => void>(() => {});

/** Show a short, self-dismissing notification: `toast("Saved")` or `toast("Failed", "error")`. */
export const useToast = () => useContext(ToastContext);

const DURATION_MS = 4500;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);

  const push = useCallback((text: string, kind: ToastKind = "success") => {
    setToasts((all) => {
      // The same message twice in a row (e.g. a double-mounted effect) shows once.
      if (all.some((t) => t.text === text && t.kind === kind)) return all;
      return [...all.slice(-3), { id: nextId.current++, kind, text }];
    });
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDone={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const [paused, setPaused] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => done.current(), DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [paused]);
  const icon = toast.kind === "success" ? "check" : toast.kind === "error" ? "alert" : "activity";
  return (
    <div className={`toast toast-${toast.kind}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <span className="toast-icon"><Icon name={icon} size={16} /></span>
      <span className="toast-text">{toast.text}</span>
      <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={onDone}>
        <Icon name="x" size={14} />
      </button>
      {!paused && <span className="toast-progress" style={{ animationDuration: `${DURATION_MS}ms` }} />}
    </div>
  );
}
