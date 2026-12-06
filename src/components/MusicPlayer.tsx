import { useEffect, useRef, useState, type CSSProperties } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { appLabel, livePosition, mediaControl, mediaSeek, MUSIC_SERVICES, useAppVolume, useNowPlaying, type NowPlaying } from "../lib/nowPlaying";

/** Icônes de lecture (traits fins, comme le reste de l'app). */
function Ico({ d, fill }: { d: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const PLAY = "M8 5.5v13l10-6.5z";
const PAUSE = "M8 5v14M16 5v14";
const NEXT = "M6 5.5v13l9-6.5zM18 5.5v13";
const PREV = "M18 5.5v13l-9-6.5zM6 5.5v13";

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Barre de progression qui avance en continu entre deux mesures. */
function useTick(active: boolean) {
  const [, setT] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setT((t) => t + 1), 500);
    return () => window.clearInterval(id);
  }, [active]);
}

/** Bloc « Musique » du dashboard. */
export function MusicCard() {
  const np = useNowPlaying();
  useTick(!!np?.playing);

  if (!np) {
    return (
      <div className="mu-empty">
        <p className="dz-empty">Rien ne joue. Lance ta musique où tu veux : elle s'affichera ici, avec les commandes.</p>
        <div className="mu-services">
          {MUSIC_SERVICES.map((s) => (
            <button key={s.name} className="mu-service" onClick={() => void openUrl(s.url).catch(() => undefined)}>
              {s.name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const pos = livePosition(np);
  const pct = np.duration_ms > 0 ? Math.min(100, (pos / np.duration_ms) * 100) : 0;
  return (
    <div className={`mu ${np.playing ? "is-playing" : ""}`}>
      <div className="mu-top">
        <div className="mu-cover">{np.thumb ? <img src={np.thumb} alt="" /> : <span>♪</span>}</div>
        <div className="mu-meta">
          <span className="mu-title" title={np.title}>
            {np.title}
          </span>
          <span className="mu-artist" title={np.artist}>
            {np.artist || np.album || "—"}
          </span>
          <span className="mu-app">
            {np.playing && (
              <span className="mu-eq" aria-hidden>
                <i />
                <i />
                <i />
              </span>
            )}
            {appLabel(np.app)}
          </span>
        </div>
      </div>
      {np.duration_ms > 0 && (
        <div className="mu-time">
          <span>{fmt(pos)}</span>
          <span className="mu-bar">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span>{fmt(np.duration_ms)}</span>
        </div>
      )}
      <div className="mu-ctrl">
        <button onClick={() => void mediaControl("prev")} title="Précédent">
          <Ico d={PREV} />
        </button>
        <button className="mu-main" onClick={() => void mediaControl("toggle")} title={np.playing ? "Pause" : "Lecture"}>
          <Ico d={np.playing ? PAUSE : PLAY} fill={!np.playing} />
        </button>
        <button onClick={() => void mediaControl("next")} title="Suivant">
          <Ico d={NEXT} />
        </button>
      </div>
      <VolumeBar app={np.app} />
    </div>
  );
}

/** Volume de l'app qui joue (pas celui du PC) : sourdine + curseur. */
function VolumeBar({ app }: { app: string }) {
  const { vol, setLevel, toggleMute } = useAppVolume(app);
  if (!vol) return null;
  const pct = Math.round((vol.muted ? 0 : vol.level) * 100);
  const icon = vol.muted || pct === 0 ? "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6" : pct < 50 ? "M11 5 6 9H3v6h3l5 4zM15.5 9.5a3.5 3.5 0 0 1 0 5" : "M11 5 6 9H3v6h3l5 4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 6.5a7.5 7.5 0 0 1 0 11";
  return (
    <div className="mu-vol">
      <button onClick={toggleMute} title={vol.muted ? "Remettre le son" : "Couper le son"}>
        <Ico d={icon} />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={pct}
        onChange={(e) => setLevel(Number(e.target.value) / 100)}
        style={{ "--v": `${pct}%` } as CSSProperties}
        aria-label="Volume"
        title={`Volume : ${pct} %`}
      />
      <span>{pct}</span>
    </div>
  );
}

type FloatMode = "disc" | "compact" | "full";
const MODE_KEY = "secondBrain.musicMode";
const readMode = (): FloatMode => {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === "disc" || m === "compact" || m === "full") return m;
    return localStorage.getItem("secondBrain.musicMini") === "1" ? "disc" : "compact";
  } catch {
    return "compact";
  }
};

const SHUFFLE = "M16 4h4v4 M4 20 20 4 M20 16v4h-4 M15 15l5 5 M4 4l5 5";
const REPEAT = "M17 2l4 4-4 4 M3 11V9a3 3 0 0 1 3-3h15 M7 22l-4-4 4-4 M21 13v2a3 3 0 0 1-3 3H3";
const EXPAND = "M15 3h6v6 M9 21H3v-6 M21 3l-7 7 M3 21l7-7";
const SHRINK = "M4 14h6v6 M20 10h-6V4 M14 10l7-7 M3 21l7-7";
const MINUS = "M6 12h12";

/** Barre de progression ; cliquable / glissable quand l'app permet d'avancer dans le morceau. */
function Progress({ np, pos, big }: { np: NowPlaying; pos: number; big?: boolean }) {
  const bar = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const pct = np.duration_ms > 0 ? Math.min(100, ((drag ?? pos) / np.duration_ms) * 100) : 0;
  const at = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - r.left) / r.width)) * np.duration_ms;
  };
  const seekable = np.can_seek && np.duration_ms > 0;
  return (
    <div className={`mu-prog ${big ? "is-big" : ""} ${seekable ? "is-seek" : ""}`}>
      {big && <span className="mu-prog-t">{fmt(drag ?? pos)}</span>}
      <span
        ref={bar}
        className="mu-prog-bar"
        title={seekable ? "Cliquer ou glisser pour avancer dans le morceau" : undefined}
        onPointerDown={(e) => {
          if (!seekable) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          setDrag(at(e.clientX));
        }}
        onPointerMove={(e) => drag !== null && setDrag(at(e.clientX))}
        onPointerUp={(e) => {
          if (drag === null) return;
          void mediaSeek(at(e.clientX));
          setDrag(null);
        }}
      >
        <span className="mu-prog-fill" style={{ width: `${pct}%` }} />
        {seekable && <span className="mu-prog-knob" style={{ left: `${pct}%` }} />}
      </span>
      {big && <span className="mu-prog-t">{fmt(np.duration_ms)}</span>}
    </div>
  );
}

/** Pastille de l'app qui joue (couleur de la marque si connue, sinon l'accent du thème). */
const APP_COLORS: Record<string, string> = {
  "YouTube Music": "#ff0033",
  YouTube: "#ff0033",
  Spotify: "#1ed760",
  Deezer: "#a238ff",
  SoundCloud: "#ff5500",
  "Apple Music": "#fa2d48",
  Tidal: "#111111",
  "Amazon Music": "#25d1da",
};
function AppDot({ label, big }: { label: string; big?: boolean }) {
  return (
    <span className={`mu-dot ${big ? "is-big" : ""}`} style={{ background: APP_COLORS[label] ?? "var(--accent)" }} aria-hidden>
      <svg viewBox="0 0 24 24" fill="#fff">
        <path d="M9 7.5v9l7.5-4.5z" />
      </svg>
    </span>
  );
}

/**
 * Grande barre de volume de l'app qui joue (mélangeur de Windows, pas le volume du PC) :
 * glisser, molette ou flèches pour régler ; clic sur le libellé pour couper.
 */
function BigVolume({ app, label }: { app: string; label: string }) {
  const { vol, missing, setLevel, toggleMute } = useAppVolume(app);
  if (!vol)
    return (
      <div className="mu-bigvol is-off" title="Windows ne connaît pas encore le son de cette app : relance la lecture.">
        <span className="mu-bigvol-label">{missing ? `Volume de ${label} indisponible` : "Volume…"}</span>
      </div>
    );
  const pct = Math.round((vol.muted ? 0 : vol.level) * 100);
  const icon = vol.muted || pct === 0 ? "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6" : pct < 50 ? "M11 5 6 9H3v6h3l5 4zM15.5 9.5a3.5 3.5 0 0 1 0 5" : "M11 5 6 9H3v6h3l5 4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 6.5a7.5 7.5 0 0 1 0 11";
  return (
    <>
      <button className="mu-sq" onClick={toggleMute} title={vol.muted ? "Remettre le son" : "Couper le son"}>
        <Ico d={icon} />
      </button>
      {/* Curseur : un vrai <input range> invisible couvre la barre → on attrape et on glisse, sans double clic */}
      <div className="mu-bigvol" title={`Volume de ${label} — le volume du PC ne change pas`}>
        <span className="mu-bigvol-fill" style={{ width: `${pct}%` }} />
        <span className="mu-bigvol-label">{vol.muted ? "Son coupé" : label}</span>
        <span className="mu-bigvol-pct">{pct} %</span>
        <span className="mu-bigvol-knob" style={{ left: `${pct}%` }} />
        <input
          className="mu-bigvol-range"
          type="range"
          min={0}
          max={100}
          step={1}
          value={pct}
          onChange={(e) => setLevel(Number(e.target.value) / 100)}
          onWheel={(e) => setLevel(Math.max(0, Math.min(1, vol.level + (e.deltaY < 0 ? 0.05 : -0.05))))}
          aria-label={`Volume de ${label}`}
        />
      </div>
    </>
  );
}

/**
 * Lecteur flottant en bas à droite, 3 modes (retenus) :
 * - disque : la pochette qui tourne ;
 * - compact : pochette, titre, commandes ;
 * - agrandi : grande pochette, progression cliquable, volume, aléatoire, répétition.
 */
export function MusicFloat() {
  const np = useNowPlaying();
  const [mode, setModeState] = useState<FloatMode>(readMode);
  useTick(!!np?.playing && mode !== "disc");
  if (!np) return null;

  const setMode = (m: FloatMode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* rien */
    }
  };
  const cover = np.thumb ? <img src={np.thumb} alt="" draggable={false} /> : <span>♪</span>;
  const pos = livePosition(np);
  const tip = `${np.title}${np.artist ? ` — ${np.artist}` : ""} · ${appLabel(np.app)}`;

  if (mode === "disc") {
    return (
      <button className={`mu-float-disc ${np.playing ? "is-playing" : ""}`} onClick={() => setMode("compact")} title={tip}>
        {cover}
      </button>
    );
  }

  const playBtn = (
    <button className="mu-main" onClick={() => void mediaControl("toggle")} title={np.playing ? "Pause" : "Lecture"}>
      <Ico d={np.playing ? PAUSE : PLAY} fill={!np.playing} />
    </button>
  );

  if (mode === "full") {
    const repeatTitle = np.repeat === "track" ? "Répéter le morceau" : np.repeat === "list" ? "Répéter la playlist" : "Pas de répétition";
    const label = appLabel(np.app);
    return (
      <div className={`mu-full ${np.playing ? "is-playing" : ""}`}>
        {np.thumb && <img className="mu-float-bg" src={np.thumb} alt="" aria-hidden draggable={false} />}
        <div className="mu-full-cover">{cover}</div>
        <div className="mu-full-main">
          <div className="mu-full-top">
            <span className="mu-chip">
              <AppDot label={label} />
              {label}
            </span>
          </div>
          <b className="mu-full-title" title={np.title}>
            {np.title}
          </b>
          <span className="mu-full-sub" title={`${np.artist}${np.album ? ` · ${np.album}` : ""}`}>
            {np.artist || "—"}
            {np.album && ` · ${np.album}`}
          </span>
          {np.duration_ms > 0 && <Progress np={np} pos={pos} big />}
          <div className="mu-full-ctrl">
            <button
              className={`mu-mode ${np.shuffle ? "is-on" : ""}`}
              onClick={() => void mediaControl("shuffle")}
              disabled={!np.can_shuffle}
              title={np.can_shuffle ? (np.shuffle ? "Aléatoire activé" : "Lecture aléatoire") : `${label} ne permet pas de régler l'aléatoire depuis Windows`}
            >
              <Ico d={SHUFFLE} />
            </button>
            <button onClick={() => void mediaControl("prev")} title="Précédent">
              <Ico d={PREV} fill />
            </button>
            {playBtn}
            <button onClick={() => void mediaControl("next")} title="Suivant">
              <Ico d={NEXT} fill />
            </button>
            <button
              className={`mu-mode ${np.repeat && np.repeat !== "none" ? "is-on" : ""}`}
              onClick={() => void mediaControl("repeat")}
              disabled={!np.can_repeat}
              title={np.can_repeat ? `${repeatTitle} (clic : changer)` : `${label} ne permet pas de régler la répétition depuis Windows`}
            >
              <Ico d={REPEAT} />
              {np.repeat === "track" && <i className="mu-one">1</i>}
            </button>
          </div>
          <div className="mu-full-bottom">
            <span className="mu-sq is-app" title={label}>
              <AppDot label={label} big />
            </span>
            <BigVolume app={np.app} label={label} />
            <button className="mu-sq" onClick={() => setMode("compact")} title="Lecteur compact">
              <Ico d={SHRINK} />
            </button>
            <button className="mu-sq" onClick={() => setMode("disc")} title="Réduire en disque">
              <Ico d={MINUS} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`mu-float ${np.playing ? "is-playing" : ""}`}>
      {np.thumb && <img className="mu-float-bg" src={np.thumb} alt="" aria-hidden draggable={false} />}
      <button className="mu-float-cover" onClick={() => setMode("full")} title="Agrandir le lecteur">
        {cover}
      </button>
      <div className="mu-float-meta">
        <span className="mu-float-title" title={np.title}>
          {np.title}
        </span>
        <span className="mu-float-sub" title={np.artist}>
          {np.playing && (
            <span className="mu-eq" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          )}
          <span className="mu-float-artist">{np.artist || np.album || appLabel(np.app)}</span>
        </span>
      </div>
      <div className="mu-float-ctrl">
        <button onClick={() => void mediaControl("prev")} title="Précédent">
          <Ico d={PREV} />
        </button>
        {playBtn}
        <button onClick={() => void mediaControl("next")} title="Suivant">
          <Ico d={NEXT} />
        </button>
      </div>
      <span className="mu-float-tools">
        <button onClick={() => setMode("full")} title="Agrandir (volume, aléatoire, répétition)">
          <Ico d={EXPAND} />
        </button>
        <button onClick={() => setMode("disc")} title="Réduire en disque">
          <Ico d={MINUS} />
        </button>
      </span>
      {np.duration_ms > 0 && <Progress np={np} pos={pos} />}
    </div>
  );
}
