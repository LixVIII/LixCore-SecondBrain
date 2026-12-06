import { useMemo, useState } from "react";
import type { BrainData } from "../lib/brainGraph";
import { normalize } from "../lib/vault";

interface LinksPanelProps {
  data: BrainData;
  path: string;
  onOpen: (path: string) => void;
  /** Intégré dans le panneau latéral de l'éditeur (sans bordure ni largeur propre). */
  embedded?: boolean;
}

const W = 260;
const H = 210;
const CX = W / 2;
const CY = H / 2;

/** Liens entrants / sortants + mini-graphe local (voisins à 1 et 2 liens). */
export function LinksPanel({ data, path, onOpen, embedded }: LinksPanelProps) {
  const [hover, setHover] = useState<number | null>(null);

  const index = useMemo(() => {
    const key = normalize(path).toLowerCase();
    return data.notes.find((n) => normalize(n.path).toLowerCase() === key)?.index ?? null;
  }, [data, path]);

  const graph = useMemo(() => {
    if (index === null) return null;
    const hop1 = data.neighbors[index].slice(0, 14);
    const hop1Set = new Set([index, ...hop1]);
    const hop2: number[] = [];
    for (const j of hop1) {
      for (const k of data.neighbors[j]) {
        if (!hop1Set.has(k) && !hop2.includes(k) && hop2.length < 22) hop2.push(k);
      }
    }
    const pos = new Map<number, { x: number; y: number; ring: number }>();
    pos.set(index, { x: CX, y: CY, ring: 0 });
    hop1.forEach((j, i) => {
      const a = (i / Math.max(1, hop1.length)) * Math.PI * 2 - Math.PI / 2;
      pos.set(j, { x: CX + Math.cos(a) * 58, y: CY + Math.sin(a) * 58, ring: 1 });
    });
    hop2.forEach((k, i) => {
      const a = (i / Math.max(1, hop2.length)) * Math.PI * 2 - Math.PI / 2 + 0.2;
      pos.set(k, { x: CX + Math.cos(a) * 92, y: CY + Math.sin(a) * 88, ring: 2 });
    });
    const edges: [number, number][] = [];
    for (const [a] of pos) {
      for (const b of data.neighbors[a]) if (a < b && pos.has(b)) edges.push([a, b]);
    }
    return { pos, edges };
  }, [data, index]);

  if (index === null) {
    return (
      <aside className={embedded ? "p-4 text-xs text-zinc-500" : "w-72 shrink-0 border-l border-zinc-800 p-4 text-xs text-zinc-500"}>
        Fiche pas encore indexée…
      </aside>
    );
  }

  const incoming = data.inLinks[index];
  const outgoing = data.outLinks[index];
  const colorOf = (i: number) => data.areas[data.notes[i].area]?.color ?? "#a1a1aa";

  const item = (i: number) => {
    const n = data.notes[i];
    return (
      <li key={n.path}>
        <button
          onClick={() => onOpen(n.path)}
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover(null)}
          className="group flex w-full items-center gap-2 rounded-md px-2 py-1 text-left transition hover:bg-white/5"
          title={n.relPath}
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colorOf(i) }} />
          <span className="min-w-0 flex-1 truncate text-zinc-300 group-hover:text-white">{n.name}</span>
        </button>
      </li>
    );
  };

  return (
    <aside
      className={
        embedded
          ? "flex min-h-0 flex-1 flex-col overflow-y-auto text-xs"
          : "anim-panel-right flex w-72 shrink-0 flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-950/60 text-xs"
      }
    >
      <div className="px-4 pt-4">
        <p className="text-[10px] font-semibold tracking-[0.18em] text-zinc-500 uppercase">Voisinage</p>
      </div>

      {graph && (
        <svg width={W} height={H} className="mx-auto mt-1 shrink-0" role="img" aria-label="Mini-graphe des liens">
          <defs>
            <radialGradient id="mg-glow">
              <stop offset="0%" stopColor="#818cf8" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={CX} cy={CY} r={40} fill="url(#mg-glow)" />
          {graph.edges.map(([a, b]) => {
            const pa = graph.pos.get(a)!;
            const pb = graph.pos.get(b)!;
            const lit = hover === a || hover === b || a === index || b === index;
            return (
              <line
                key={`${a}-${b}`}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={lit ? "#a5b4fc" : "#3f3f46"}
                strokeOpacity={lit ? 0.7 : 0.5}
                strokeWidth={lit ? 1.2 : 0.8}
                className="transition-all duration-200"
              />
            );
          })}
          {[...graph.pos.entries()].map(([i, p]) => {
            const n = data.notes[i];
            const r = p.ring === 0 ? 7 : p.ring === 1 ? 4.5 : 3;
            return (
              <g
                key={n.path}
                className="cursor-pointer"
                onClick={() => i !== index && onOpen(n.path)}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{n.relPath}</title>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={hover === i ? r + 2 : r}
                  fill={colorOf(i)}
                  fillOpacity={p.ring === 2 ? 0.55 : 1}
                  style={{ filter: `drop-shadow(0 0 ${p.ring === 0 ? 6 : 3}px ${colorOf(i)})` }}
                  className="transition-all duration-200"
                />
                {(p.ring === 0 || hover === i) && (
                  <text
                    x={p.x}
                    y={p.y - r - 5}
                    textAnchor="middle"
                    className="pointer-events-none fill-zinc-200 text-[10px]"
                  >
                    {n.name.length > 26 ? n.name.slice(0, 25) + "…" : n.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      <div className="space-y-4 px-2 pb-4">
        <section>
          <p className="px-2 pb-1 text-[10px] font-semibold tracking-[0.18em] text-zinc-500 uppercase">
            Liens entrants · {incoming.length}
          </p>
          {incoming.length === 0 ? (
            <p className="px-2 text-zinc-600">Aucune fiche ne pointe ici.</p>
          ) : (
            <ul>{incoming.map(item)}</ul>
          )}
        </section>
        <section>
          <p className="px-2 pb-1 text-[10px] font-semibold tracking-[0.18em] text-zinc-500 uppercase">
            Liens sortants · {outgoing.length}
          </p>
          {outgoing.length === 0 ? (
            <p className="px-2 text-zinc-600">Pas encore de [[lien]] dans cette fiche.</p>
          ) : (
            <ul>{outgoing.map(item)}</ul>
          )}
        </section>
      </div>
    </aside>
  );
}
