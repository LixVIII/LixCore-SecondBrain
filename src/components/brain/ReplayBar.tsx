import { useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon } from "../icons";

interface ReplayBarProps {
  /** null = replay inactif (tout est affiché). */
  value: number | null;
  timeMin: number;
  timeMax: number;
  onChange: (v: number | null) => void;
  disabled?: boolean;
}

const REPLAY_SECONDS = 14;

const dateLabel = (ms: number) =>
  new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/** Frise du temps : rejoue la construction du vault, fiche après fiche. */
export function ReplayBar({ value, timeMin, timeMax, onChange, disabled }: ReplayBarProps) {
  const [playing, setPlaying] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const next = Math.min(1, (valueRef.current ?? 0) + dt / REPLAY_SECONDS);
      onChange(next);
      if (next >= 1) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, onChange]);

  if (value === null) {
    return (
      <button
        disabled={disabled}
        onClick={() => {
          onChange(0);
          setPlaying(true);
        }}
        className="brain-panel anim-fade-up pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full! px-4 py-2 text-xs text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-40"
        title="Rejouer la construction du vault dans le temps"
      >
        <PlayIcon /> Replay du temps
      </button>
    );
  }

  const current = timeMin + (timeMax - timeMin) * value;
  return (
    <div className="brain-panel anim-fade-up pointer-events-auto absolute bottom-4 left-1/2 flex w-[min(560px,calc(100%-2rem))] -translate-x-1/2 items-center gap-3 rounded-full! px-4 py-2 text-xs">
      <button
        onClick={() => {
          if (!playing && value >= 1) onChange(0);
          setPlaying((p) => !p);
        }}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-zinc-100 transition hover:bg-white/20"
        title={playing ? "Pause" : "Lecture"}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={value}
        onChange={(e) => {
          setPlaying(false);
          onChange(Number(e.target.value));
        }}
        className="brain-range min-w-0 flex-1"
        style={{ ["--fill" as string]: `${value * 100}%` }}
      />
      <span className="w-24 shrink-0 text-right text-zinc-300 tabular-nums">{dateLabel(current)}</span>
      <button
        onClick={() => {
          setPlaying(false);
          onChange(null);
        }}
        className="shrink-0 text-zinc-500 transition hover:text-zinc-200"
        title="Quitter le replay"
      >
        ✕
      </button>
    </div>
  );
}
