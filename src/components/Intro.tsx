import { useCallback, useEffect, useRef, useState } from "react";

/** Durée totale de l'écran d'accueil (ms), fondu de sortie compris. */
const DURATION = 2300;
const FADE = 520;

/** Anneaux du disque d'accrétion : demi-grand axe, épaisseur, opacité, durée d'un tour du motif (s). */
const RINGS: [number, number, number, number][] = [
  [50, 3.2, 1, 2.2],
  [55, 2.2, 0.95, 2.8],
  [60, 2.8, 0.9, 2.5],
  [66, 1.8, 0.8, 3.3],
  [72, 2.2, 0.7, 3],
  [79, 1.5, 0.58, 3.8],
  [87, 1.3, 0.45, 4.4],
  [96, 1, 0.32, 5],
];
/** Brins de l'anneau lentillé autour de l'ombre. */
const LENS: [number, number, number][] = [
  [35, 1.6, 2.2],
  [39, 2.4, 2.9],
  [43, 1.3, 3.4],
  [47, 0.9, 4.1],
];
const TILT = -13;
const FLAT = 0.22;
/** Étoiles autour (x, y, rayon, délai). */
const STARS: [number, number, number, number][] = [
  [-78, -60, 1.3, 0.2], [70, -72, 1, 0.9], [86, 40, 1.4, 0.5], [-64, 74, 1, 1.2], [30, 86, 1.2, 0.7], [-92, 18, 0.9, 1.5],
];

/** Demi-ellipse du disque (haut = derrière l'ombre, bas = devant). */
const half = (rx: number, front: boolean) => `M ${-rx} 0 A ${rx} ${rx * FLAT} 0 0 ${front ? 0 : 1} ${rx} 0`;

/** Logo animé : un trou noir façon Gargantua (ombre, anneau de photons, disque qui tourbillonne). */
function BlackHoleLogo() {
  const disk = (front: boolean) => [
    // lueur floue du disque, sous les traînées
    <path key="glow" d={half(74, front)} className="bh-disk-glow" filter="url(#bh-soft)" />,
    ...RINGS.map(([rx, w, o, s], i) => (
      <path
        key={i}
        d={half(rx, front)}
        className={`bh-swirl ${front ? "is-front" : ""}`}
        strokeWidth={w}
        style={{ opacity: o, animationDuration: `${s}s`, animationDelay: `${-i * 0.37}s` }}
      />
    )),
  ];
  return (
    <svg viewBox="-100 -100 200 200" className="intro-logo intro-bh" aria-hidden>
      <defs>
        <linearGradient id="bh-disk" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="22%" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="50%" stopColor="#fff" />
          <stop offset="78%" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bh-lens" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" />
          <stop offset="55%" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0.85" />
        </linearGradient>
        <filter id="bh-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>
      {STARS.map(([x, y, r, d], i) => (
        <circle key={i} cx={x} cy={y} r={r} className="bh-star" style={{ animationDelay: `${d}s` }} />
      ))}
      {/* disque : moitié arrière */}
      <g transform={`rotate(${TILT})`} className="bh-disk">{disk(false)}</g>
      {/* anneau lentillé : l'arrière du disque courbé par la gravité, au-dessus et en dessous de l'ombre */}
      <circle r="41" className="bh-halo" filter="url(#bh-soft)" />
      <g className="bh-lens-ring">
        {LENS.map(([r, w, s], i) => (
          <circle key={i} r={r} className="bh-swirl bh-lens" strokeWidth={w} style={{ animationDuration: `${s}s` }} />
        ))}
      </g>
      {/* ombre de l'horizon + anneau de photons */}
      <circle r="31" fill="#000" />
      <circle r="31.6" className="bh-photon" />
      {/* disque : moitié avant, qui passe devant l'ombre */}
      <g transform={`rotate(${TILT})`} className="bh-disk">{disk(true)}</g>
    </svg>
  );
}

/**
 * Écran d'accueil animé (≈ 2 s) posé PAR-DESSUS l'application : le vault se charge
 * pendant ce temps. Un clic, Échap ou n'importe quelle touche le passe.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(false);
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setLeaving(true);
    window.setTimeout(onDone, reduced ? 60 : FADE);
  }, [onDone, reduced]);

  useEffect(() => {
    const t = window.setTimeout(finish, reduced ? 700 : DURATION - FADE);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [finish, reduced]);

  return (
    <div
      className={`intro ${leaving ? "is-leaving" : ""}`}
      onMouseDown={finish}
      role="presentation"
      aria-label="Second Brain"
    >
      <div className="intro-glow" />
      <div className="intro-center">
        <BlackHoleLogo />
        <h1 className="intro-title">
          {"Second Brain".split("").map((c, i) => (
            <span key={i} style={{ animationDelay: `${520 + i * 32}ms` }}>
              {c === " " ? " " : c}
            </span>
          ))}
        </h1>
        <p className="intro-sub">tes idées, reliées</p>
      </div>
      <p className="intro-skip">Clic ou Échap pour passer</p>
    </div>
  );
}
