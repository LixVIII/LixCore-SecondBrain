import { useMemo } from "react";
import type { BrainData } from "../../lib/brainGraph";

interface RootMapProps {
  data: BrainData;
  x: number;
  y: number;
  color: string;
  /** Modifications détectées en direct depuis l'ouverture, par zone. */
  live: Map<number, number>;
}

const WEEK = 7 * 24 * 3600 * 1000;

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d < 31 ? `il y a ${d} j` : new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/** Mini-carte affichée au survol de MAIN : zones, nombre de fiches, activité récente. */
export function RootMap({ data, x, y, color, live }: RootMapProps) {
  const stats = useMemo(() => {
    const now = Date.now();
    const zones = data.areas.map((a, i) => ({
      i,
      name: a.name,
      icon: a.icon,
      color: a.color,
      count: a.count,
      week: 0,
      last: null as { name: string; time: number } | null,
    }));
    for (const n of data.notes) {
      const z = zones[n.area];
      if (now - n.time < WEEK) z.week++;
      if (!z.last || n.time > z.last.time) z.last = { name: n.name, time: n.time };
    }
    const latest = [...data.notes].sort((a, b) => b.time - a.time).slice(0, 3);
    const max = Math.max(1, ...zones.map((z) => z.count));
    const weekTotal = zones.reduce((s, z) => s + z.week, 0);
    return { zones: zones.sort((a, b) => b.count - a.count), latest, max, weekTotal };
  }, [data]);

  // Reste dans l'écran : à droite de MAIN, ou à gauche s'il n'y a pas la place
  const left = x + 300 > window.innerWidth - 300 ? x - 316 : x + 24;
  const top = Math.max(12, Math.min(y - 40, window.innerHeight - 420));

  return (
    <div
      className="anim-pop-soft pointer-events-none absolute z-20 w-[19rem] rounded-xl border border-white/10 bg-zinc-950/92 p-3.5 text-xs shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-md"
      style={{ left, top, boxShadow: `0 0 30px -6px ${color}55, 0 24px 60px -12px rgba(0,0,0,0.85)` }}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <span className="brain-root-dot" style={{ ["--root" as string]: color }} />
        <span className="text-sm font-semibold tracking-wide text-zinc-50">{data.root.name}</span>
        <span className="ml-auto text-[11px] text-zinc-400">
          {data.notes.length} fiches · {data.areas.length} zones
        </span>
      </div>

      <ul className="space-y-1.5">
        {stats.zones.map((z) => {
          const liveCount = live.get(z.i) ?? 0;
          return (
            <li key={z.name}>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: z.color, boxShadow: `0 0 6px ${z.color}` }} />
                <span className="min-w-0 flex-1 truncate text-zinc-200">
                  {z.icon ? `${z.icon} ` : ""}
                  {z.name}
                </span>
                {liveCount > 0 && (
                  <span className="rounded-full bg-cyan-500/15 px-1.5 text-[10px] text-cyan-200" title="Modifiées depuis l'ouverture">
                    ⚡{liveCount}
                  </span>
                )}
                {z.week > 0 && (
                  <span className="text-[10px] text-emerald-300/90" title="Modifiées ces 7 derniers jours">
                    +{z.week}
                  </span>
                )}
                <span className="w-7 text-right text-zinc-400 tabular-nums">{z.count}</span>
              </div>
              <div className="mt-0.5 ml-4 h-1 overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(z.count / stats.max) * 100}%`, background: z.color, opacity: 0.75 }}
                />
              </div>
              {z.last && (
                <p className="mt-0.5 ml-4 truncate text-[10px] text-zinc-500">
                  {z.last.name} · {ago(z.last.time)}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-3 border-t border-white/5 pt-2">
        <p className="mb-1 text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">
          Activité récente · {stats.weekTotal} cette semaine
        </p>
        {stats.latest.map((n) => (
          <p key={n.path} className="flex justify-between gap-2 text-[11px]">
            <span className="truncate text-zinc-300">{n.name}</span>
            <span className="shrink-0 text-zinc-500">{ago(n.time)}</span>
          </p>
        ))}
        <p className="mt-2 text-[10px] text-zinc-600">Clic sur {data.root.name} : tout afficher</p>
      </div>
    </div>
  );
}
