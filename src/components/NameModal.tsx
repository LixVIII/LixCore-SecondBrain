import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

interface NameModalProps {
  title: string;
  label: string;
  initialValue?: string;
  suffix?: string;
  confirmLabel: string;
  extra?: ReactNode;
  /** Retourne un message d'erreur à afficher, ou null si tout s'est bien passé. */
  onSubmit: (value: string) => Promise<string | null>;
  onClose: () => void;
}

export function NameModal({
  title,
  label,
  initialValue = "",
  suffix,
  confirmLabel,
  extra,
  onSubmit,
  onClose,
}: NameModalProps) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const err = await onSubmit(value);
    if (err) {
      setError(err);
      setBusy(false);
    } else {
      onClose();
    }
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => void submit(e)}
        className="anim-fade-up w-96 rounded-xl border border-white/10 bg-zinc-900/95 p-5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.8)]"
      >
        <h2 className="mb-4 text-base font-semibold text-zinc-100">{title}</h2>

        <label className="mb-1 block text-xs text-zinc-400">{label}</label>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 outline-none transition focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_20%,transparent)]"
          />
          {suffix && <span className="text-sm text-zinc-500">{suffix}</span>}
        </div>

        {extra && <div className="mt-4">{extra}</div>}

        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={busy}
            className="ui-accent-btn rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}