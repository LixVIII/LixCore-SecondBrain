import { useEffect, useMemo, useState } from "react";
import type { BrainData } from "../../lib/brainGraph";
import { PauseIcon, PlayIcon } from "../icons";

const STEP_MS = 5000;
const TICK_MS = 80;

interface GuidedTourProps {
  data: BrainData;
  /** Met un dossier en avant (null = vue d'ensemble de MAIN). */
  onStep: (folder: string | null) => void;
  /** Fin ou arrêt de la visite : tout réafficher. */
  onEnd: () => void;
  /** Change quand l'utilisateur reprend la main (clic, Échap...) : la visite s'arrête. */
  interrupt: number;
  disabled?: boolean;
}

/** Visite guidée : la caméra passe de dossier en dossier, avec son nom et son contenu. */
export function GuidedTour({ data, onStep, onEnd, interrupt, disabled }: GuidedTourProps) {
  // MAIN, puis chaque zone suivie de ses sous-dossiers (2 niveaux), dans l'ordre de l'arbre
  const steps = useMemo(() => {
    const out: (number | null)[] = [null];
    const visit = (fi: number) => {
      const f = data.folders[fi];
      if (f.total === 0 || f.depth > 2) return;
      out.push(fi);
      for (const c of f.children) visit(c);
    };
    data.folders.filter((f) => f.parent === -1).forEach((f) => visit(f.index));
    return out;
  }, [data]);

  const [index, setIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const stop = () => {
    setIndex(null);
    setPaused(false);
    onEnd();
  };

  // L'utilisateur reprend la main : on s'arrête sans rien toucher
  useEffect(() => {
    setIndex(null);
    setPaused(false);
  }, [interrupt]);

  // Étape courante → caméra
  useEffect(() => {
    if (index === null) return;
    const fi = steps[index];
    onStep(fi === null ? null : data.folders[fi]?.path ?? null);
    setElapsed(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Minuterie (mise en pause possible)
  useEffect(() => {
    if (index === null || paused) return;
    const timer = window.setInterval(() => setElapsed((e) => e + TICK_MS), TICK_MS);
    return () => window.clearInterval(timer);
  }, [index, paused]);

  useEffect(() => {
    if (index === null || elapsed < STEP_MS) return;
    if (index + 1 < steps.length) setIndex(index + 1);
    else stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed]);

  if (index === null) {
    return (
      <button
        disabled={disabled || steps.length < 2}
        onClick={() => setIndex(0)}
        className="brain-panel anim-fade-up pointer-events-auto absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full! px-4 py-2 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-40"
        title="La caméra survole chaque dossier l'un après l'autre"
      >
        <span aria-hidden>🧭</span> Visite guidée
      </button>
    );
  }

  const fi = steps[index];
  const f = fi === null ? null : data.folders[fi];
  const area = f ? data.areas[f.area] : null;
  const color = f ? f.color ?? area?.color ?? "#ffffff" : "var(--root, #fff1c9)";
  const name = f ? f.name : data.root.name;
  const icon = f ? f.icon ?? (f.depth === 1 ? "🗂" : "📁") : "◉";
  const total = f ? f.total : data.notes.length;
  const subs = f ? f.children.length : data.folders.filter((x) => x.parent === -1).length;
  const btn = "flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white";

  return (
    <div
      key="tour"
      className="brain-panel anim-fade-up pointer-events-auto absolute top-4 left-1/2 w-[min(420px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden px-4 pt-3 pb-2.5"
    >
      <div className="flex items-center gap-3">
        <span
          className="h-3 w-3 shrink-0 rounded-full"
          style={{ background: color, boxShadow: `0 0 10px ${color}` }}
        />
        <div key={index} className="anim-pop-soft min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-zinc-100">
            {icon} {name}
          </p>
          <p className="truncate text-[11px] text-zinc-500">
            {total} fiche{total > 1 ? "s" : ""}
            {subs > 0 && ` · ${subs} ${f ? "sous-dossier" : "zone"}${subs > 1 ? "s" : ""}`}
            {f && f.depth > 1 && ` · ${f.path.split("/").slice(-f.depth, -1).join(" › ")}`}
          </p>
        </div>
        <span className="text-[11px] tabular-nums text-zinc-500">
          {index + 1}/{steps.length}
        </span>
        <div className="flex items-center">
          <button className={btn} title="Précédent" disabled={index === 0} onClick={() => setIndex(Math.max(0, index - 1))}>
            ‹
          </button>
          <button className={btn} title={paused ? "Reprendre" : "Pause"} onClick={() => setPaused(!paused)}>
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
          <button
            className={btn}
            title="Suivant"
            onClick={() => (index + 1 < steps.length ? setIndex(index + 1) : stop())}
          >
            ›
          </button>
          <button className={btn} title="Arrêter la visite" onClick={stop}>
            ✕
          </button>
        </div>
      </div>
      <div className="mt-2.5 h-0.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.min(100, (elapsed / STEP_MS) * 100)}%`,
            background: "linear-gradient(90deg, var(--accent), var(--accent2))",
            transition: `width ${TICK_MS}ms linear`,
          }}
        />
      </div>
    </div>
  );
}
