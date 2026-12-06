import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { LineIcon } from "./LineIcons";

/**
 * Surface libre du dashboard, comme des fenêtres : en mode « Personnaliser », chaque bloc se
 * déplace (barre du haut) et se redimensionne (bords et coins) où l'on veut. Le bloc saisi suit
 * la souris au pixel près ; un fantôme montre la case où il se posera (grille fine de
 * 24 colonnes × rangées de 10 px). Un bloc ne recouvre jamais un autre : les blocs touchés sont
 * poussés vers le bas. Sur un écran étroit, les blocs s'empilent sur une colonne.
 *
 * Fluidité : positions en transform (carte graphique, pas de recalcul de la page), un seul
 * calcul par image, contenu des blocs jamais re-rendu pendant un déplacement.
 */
export const COLS = 24;
export const ROW = 10;
const GAP = 14;
const MIN_W = 4;
const MIN_H = 7;
const NARROW = 700;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Layout = Record<string, Box>;

export const TINTS = [
  { id: "", label: "Couleur du thème" },
  { id: "#a78bfa", label: "Violet" },
  { id: "#60a5fa", label: "Bleu" },
  { id: "#22d3ee", label: "Cyan" },
  { id: "#4ade80", label: "Vert" },
  { id: "#facc15", label: "Jaune" },
  { id: "#fb923c", label: "Orange" },
  { id: "#f87171", label: "Rouge" },
  { id: "#f472b6", label: "Rose" },
  { id: "#e4e4e7", label: "Blanc" },
];

export interface GridItem {
  id: string;
  title: string;
  tint: string;
  node: ReactNode;
  /** Taille minimum (colonnes, rangées) : le contenu reste lisible. */
  minW?: number;
  minH?: number;
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Pousse vers le bas tout ce qui chevauche le bloc actif (puis en cascade). */
export function resolve(layout: Layout, active: string): Layout {
  const out: Layout = { [active]: layout[active] };
  const placed: Box[] = [layout[active]];
  const rest = Object.keys(layout)
    .filter((k) => k !== active)
    .sort((a, b) => layout[a].y - layout[b].y || layout[a].x - layout[b].x);
  for (const k of rest) {
    const b = { ...layout[k] };
    for (let guard = 0; guard < 200; guard++) {
      const hit = placed.find((p) => overlap(p, b));
      if (!hit) break;
      b.y = hit.y + hit.h;
    }
    out[k] = b;
    placed.push(b);
  }
  return out;
}

type Mode = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const HANDLES: Mode[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/** Contenu d'un bloc : mémorisé, il n'est pas recalculé pendant qu'on déplace les blocs. */
const Body = memo(function Body({ node }: { node: ReactNode }) {
  return <div className="dz-free-body">{node}</div>;
});

interface Props {
  items: GridItem[];
  layout: Layout;
  editing: boolean;
  onLayout: (l: Layout) => void;
  onTint: (id: string, tint: string) => void;
  onHide: (id: string) => void;
}

export function WidgetGrid({ items, layout, editing, onLayout, onTint, onHide }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [live, setLive] = useState<Layout | null>(null);
  const [ghost, setGhost] = useState<{ id: string; left: number; top: number; width: number; height: number } | null>(null);
  const [palette, setPalette] = useState<string | null>(null);
  const drag = useRef<{ id: string; mode: Mode; x: number; y: number; start: Layout } | null>(null);
  const liveRef = useRef<Layout | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef(0);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // Le ResizeObserver ne se déclenche déjà qu'une fois par image
    // Mise à jour à l'image suivante : évite la boucle « ResizeObserver loop » (la mise en page
    // déclenchée par la nouvelle largeur ne relance pas l'observateur dans la même image)
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setWidth(el.clientWidth));
    });
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const minKey = items.map((i) => `${i.id}:${i.minW ?? 0}:${i.minH ?? 0}`).join();
  const minOf = useMemo(() => {
    const m = new Map(items.map((i) => [i.id, { w: Math.min(COLS, Math.max(MIN_W, i.minW ?? 0)), h: Math.max(MIN_H, i.minH ?? 0) }]));
    return (id: string) => m.get(id) ?? { w: MIN_W, h: MIN_H };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minKey]);

  // Disposition enregistrée, ramenée aux tailles minimum (un bloc trop petit est agrandi)
  const base = useMemo(() => {
    let out = layout;
    for (const id of Object.keys(layout)) {
      const b = out[id];
      const m = minOf(id);
      if (b.w < m.w || b.h < m.h || b.x + b.w > COLS) {
        const w = Math.min(COLS, Math.max(b.w, m.w));
        out = resolve({ ...out, [id]: { ...b, w, h: Math.max(b.h, m.h), x: Math.max(0, Math.min(b.x, COLS - w)) } }, id);
      }
    }
    return out;
  }, [layout, minOf]);

  const L = live ?? base;
  const colW = width / COLS;
  const narrow = width > 0 && width < NARROW;

  const begin = (e: RPointerEvent, id: string, mode: Mode) => {
    if (!editing || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id, mode, x: e.clientX, y: e.clientY, start: base };
    pointer.current = { x: e.clientX, y: e.clientY };
    const s = base[id];
    setGhost({ id, left: s.x * colW, top: s.y * ROW, width: s.w * colW, height: s.h * ROW });
    setPalette(null);
  };

  /** Un seul calcul par image, quelle que soit la vitesse de la souris. */
  const step = () => {
    frame.current = 0;
    const d = drag.current;
    const p = pointer.current;
    if (!d || !p) return;
    const pxX = p.x - d.x;
    const pxY = p.y - d.y;
    const dx = Math.round(pxX / colW);
    const dy = Math.round(pxY / ROW);
    const s = d.start[d.id];
    const m = minOf(d.id);
    const b = { ...s };
    const g = { left: s.x * colW, top: s.y * ROW, width: s.w * colW, height: s.h * ROW };
    if (d.mode === "move") {
      b.x = Math.min(COLS - s.w, Math.max(0, s.x + dx));
      b.y = Math.max(0, s.y + dy);
      g.left = Math.min((COLS - s.w) * colW, Math.max(0, g.left + pxX));
      g.top = Math.max(0, g.top + pxY);
    } else {
      if (d.mode.includes("e")) {
        b.w = Math.min(COLS - s.x, Math.max(m.w, s.w + dx));
        g.width = Math.min((COLS - s.x) * colW, Math.max(m.w * colW, g.width + pxX));
      }
      if (d.mode.includes("s")) {
        b.h = Math.max(m.h, s.h + dy);
        g.height = Math.max(m.h * ROW, g.height + pxY);
      }
      if (d.mode.includes("w")) {
        const x = Math.min(s.x + s.w - m.w, Math.max(0, s.x + dx));
        b.w = s.w + (s.x - x);
        b.x = x;
        const left = Math.min((s.x + s.w - m.w) * colW, Math.max(0, g.left + pxX));
        g.width += g.left - left;
        g.left = left;
      }
      if (d.mode.includes("n")) {
        const y = Math.min(s.y + s.h - m.h, Math.max(0, s.y + dy));
        b.h = s.h + (s.y - y);
        b.y = y;
        const top = Math.min((s.y + s.h - m.h) * ROW, Math.max(0, g.top + pxY));
        g.height += g.top - top;
        g.top = top;
      }
    }
    setGhost({ id: d.id, ...g });
    // La disposition (et la poussée des autres blocs) ne change que si la case visée change
    const prev = liveRef.current?.[d.id];
    if (!prev || prev.x !== b.x || prev.y !== b.y || prev.w !== b.w || prev.h !== b.h) {
      const next = resolve({ ...d.start, [d.id]: b }, d.id);
      liveRef.current = next;
      setLive(next);
    }
  };
  const moveTo = (e: RPointerEvent) => {
    if (!drag.current) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    if (!frame.current) frame.current = requestAnimationFrame(step);
  };
  const end = () => {
    if (!drag.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    drag.current = null;
    if (liveRef.current) onLayout(liveRef.current);
    liveRef.current = null;
    setLive(null);
    setGhost(null);
  };

  // Écran étroit : une colonne, dans l'ordre de la disposition (haut → bas, gauche → droite).
  // Même conteneur dans les deux cas : sa largeur reste mesurée quand on repasse en grand.
  const sorted = narrow ? [...items].sort((a, b) => (L[a.id]?.y ?? 0) - (L[b.id]?.y ?? 0) || (L[a.id]?.x ?? 0) - (L[b.id]?.x ?? 0)) : [];
  const bottom = Math.max(0, ...items.map((it) => (L[it.id] ? L[it.id].y + L[it.id].h : 0)));
  const height = (bottom + (editing ? 30 : 0)) * ROW;
  const target = ghost ? L[ghost.id] : null;

  return (
    <div
      ref={root}
      className={`dz-free ${narrow ? "is-narrow" : editing ? "is-editing" : ""} ${ghost ? "is-dragging" : ""}`}
      style={(narrow ? {} : { height, "--col": `${colW}px`, "--row": `${ROW}px` }) as CSSProperties}
      onPointerMove={moveTo}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {narrow &&
        sorted.map((it) => (
          <div key={it.id} className={`dz-cell ${it.tint ? "has-tint" : ""}`} style={(it.tint ? { "--tint": it.tint } : {}) as CSSProperties}>
            <Body node={it.node} />
          </div>
        ))}
      {target && (
        <div
          className="dz-free-ghost"
          style={{ transform: `translate3d(${target.x * colW}px, ${target.y * ROW}px, 0)`, width: target.w * colW, height: target.h * ROW, padding: GAP / 2 }}
        >
          <span />
        </div>
      )}
      {width > 0 &&
        !narrow &&
        items.map((it) => {
          const b = L[it.id];
          if (!b) return null;
          const held = ghost?.id === it.id ? ghost : null;
          // transform (et non left / top) : déplacé par la carte graphique, sans recalcul de la page
          const style = {
            transform: `translate3d(${held ? held.left : b.x * colW}px, ${held ? held.top : b.y * ROW}px, 0)`,
            width: held ? held.width : b.w * colW,
            height: held ? held.height : b.h * ROW,
            ...(it.tint ? { "--tint": it.tint } : {}),
          } as CSSProperties;
          return (
            <div key={it.id} className={`dz-cell dz-free-cell ${it.tint ? "has-tint" : ""} ${held ? "is-active" : ""}`} style={style} data-id={it.id}>
              <div className="dz-free-inner" style={{ inset: GAP / 2 }}>
                {editing && (
                  <div className="dz-cell-bar" onPointerDown={(e) => begin(e, it.id, "move")} title="Glisser pour déplacer">
                    <span className="dz-cell-grip">⠿</span>
                    <span className="dz-cell-name">{it.title}</span>
                    <span className="dz-cell-dims">
                      {b.w}×{b.h}
                    </span>
                    <span className="dz-cell-color" onPointerDown={(e) => e.stopPropagation()}>
                      <button className="dz-cell-swatch" title="Couleur" style={{ background: it.tint || "var(--accent)" }} onClick={() => setPalette((p) => (p === it.id ? null : it.id))} />
                      {palette === it.id && (
                        <span className="dz-cell-palette" onMouseLeave={() => setPalette(null)}>
                          {TINTS.map((t) => (
                            <button
                              key={t.id || "theme"}
                              title={t.label}
                              className={`${t.id === it.tint ? "is-on" : ""} ${t.id ? "" : "is-theme"}`}
                              style={{ background: t.id || "var(--accent)" }}
                              onClick={() => {
                                onTint(it.id, t.id);
                                setPalette(null);
                              }}
                            />
                          ))}
                        </span>
                      )}
                    </span>
                    <button className="dz-cell-hide" title="Masquer ce bloc" onPointerDown={(e) => e.stopPropagation()} onClick={() => onHide(it.id)}>
                      <LineIcon name="eyeOff" size={14} />
                    </button>
                  </div>
                )}
                <Body node={it.node} />
                {editing && HANDLES.map((h) => <span key={h} className={`dz-rz dz-rz-${h}`} onPointerDown={(e) => begin(e, it.id, h)} />)}
              </div>
            </div>
          );
        })}
    </div>
  );
}
