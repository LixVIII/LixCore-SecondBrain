import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type MenuItem =
  | {
      label: string;
      icon?: ReactNode;
      onClick: () => void;
      danger?: boolean;
      disabled?: boolean;
      /** Raison affichée quand l'action est désactivée. */
      hint?: string;
    }
  | "separator"
  /** Rangée de pastilles (couleur du dossier) ; null = aucune couleur. */
  | { kind: "colors"; label: string; colors: string[]; value: string | null; onPick: (c: string | null) => void }
  /** Rangée d'icônes (emoji) ; null = aucune icône. */
  | { kind: "icons"; label: string; icons: string[]; value: string | null; onPick: (i: string | null) => void };

export interface MenuState {
  x: number;
  y: number;
  title?: string;
  items: MenuItem[];
}

/** Menu contextuel (clic droit) : se ferme au clic extérieur, à Échap, au défilement. */
export function ContextMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  // Reste dans la fenêtre
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.min(menu.x, window.innerWidth - r.width - 8),
      y: Math.min(menu.y, window.innerHeight - r.height - 8),
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("wheel", close, true);
    // Pas de fermeture sur « blur » : la pipette de couleur native ouvre une fenêtre système
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      className="anim-menu fixed z-[100] min-w-52 overflow-hidden rounded-xl border border-white/10 bg-zinc-900/95 p-1 text-[13px] shadow-[0_18px_50px_-10px_rgba(0,0,0,0.8)] backdrop-blur-xl"
      style={{ left: pos.x, top: pos.y }}
    >
      {menu.title && (
        <p className="truncate px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">
          {menu.title}
        </p>
      )}
      {menu.items.map((item, i) =>
        item === "separator" ? (
          <div key={i} className="my-1 h-px bg-white/5" />
        ) : "kind" in item ? (
          <div key={i} className="px-2.5 py-1.5">
            <p className="mb-1.5 text-[11px] text-zinc-500">{item.label}</p>
            <div className="flex max-w-56 flex-wrap gap-1">
              <button
                title="Aucune"
                onClick={() => {
                  onClose();
                  if (item.kind === "colors") item.onPick(null);
                  else item.onPick(null);
                }}
                className={`flex h-6 w-6 items-center justify-center rounded-md border text-[11px] text-zinc-500 transition hover:text-zinc-200 ${
                  item.value === null ? "border-white/60" : "border-white/10"
                }`}
              >
                ∅
              </button>
              {item.kind === "colors"
                ? item.colors.map((c) => (
                    <button
                      key={c}
                      title={c}
                      onClick={() => {
                        onClose();
                        item.onPick(c);
                      }}
                      className={`h-6 w-6 rounded-md transition hover:scale-110 ${
                        item.value === c ? "ring-2 ring-white ring-offset-1 ring-offset-zinc-900" : ""
                      }`}
                      style={{ background: c, boxShadow: `0 0 8px ${c}70` }}
                    />
                  ))
                : item.icons.map((ic) => (
                    <button
                      key={ic}
                      onClick={() => {
                        onClose();
                        item.onPick(ic);
                      }}
                      className={`flex h-6 w-6 items-center justify-center rounded-md text-sm transition hover:scale-110 hover:bg-white/10 ${
                        item.value === ic ? "bg-white/15 ring-1 ring-white/60" : ""
                      }`}
                    >
                      {ic}
                    </button>
                  ))}
              {item.kind === "colors" && (
                <label
                  title="Couleur personnalisée"
                  className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-white/30 text-[11px] text-zinc-400 hover:text-white"
                >
                  +
                  <input
                    type="color"
                    value={item.value ?? "#818cf8"}
                    onChange={(e) => item.onPick(e.target.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              )}
            </div>
          </div>
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            title={item.disabled ? item.hint : undefined}
            onClick={() => {
              onClose();
              item.onClick();
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
              item.danger
                ? "text-red-300 enabled:hover:bg-red-500/15 enabled:hover:text-red-200"
                : "text-zinc-200 enabled:hover:bg-white/10"
            }`}
          >
            <span className="flex w-4 justify-center text-zinc-400">{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            {item.disabled && item.hint && <span className="text-[10px] text-zinc-500">🔒</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
