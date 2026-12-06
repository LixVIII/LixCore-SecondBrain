import { useCallback, useRef, useState } from "react";

export type ToastKind = "success" | "info" | "error";

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  /** Bouton d'action (ex. « Annuler »). */
  action?: { label: string; run: () => void };
  duration: number;
}

export interface ToastInput {
  kind?: ToastKind;
  action?: Toast["action"];
  duration?: number;
}

/** Pile de toasts (en bas à droite). Un message identique remplace le précédent. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, opts: ToastInput = {}) => {
      const id = ++seq.current;
      const kind = opts.kind ?? (/impossible|erreur/i.test(message) ? "error" : message.includes("✓") ? "success" : "info");
      const duration = opts.duration ?? (opts.action ? 7000 : 2600);
      setToasts((list) => [...list.filter((t) => t.message !== message), { id, message, kind, action: opts.action, duration }].slice(-4));
      window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  return { toasts, push, dismiss };
}

const ICON: Record<ToastKind, string> = { success: "✓", info: "i", error: "!" };

export function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} style={{ ["--toast-ms" as string]: `${t.duration}ms` }}>
          <span className="toast-icon">{ICON[t.kind]}</span>
          <span className="min-w-0 flex-1">{t.message.replace(/\s*✓$/, "")}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                onDismiss(t.id);
              }}
              className="toast-action"
            >
              {t.action.label}
            </button>
          )}
          <button onClick={() => onDismiss(t.id)} className="toast-close" title="Fermer">
            ✕
          </button>
          <span className="toast-timer" />
        </div>
      ))}
    </div>
  );
}
