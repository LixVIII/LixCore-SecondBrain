import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LogoBlackHole } from "./LogoBlackHole";
import { apply, axisAngle, mul, orbitSize, orthonormalize, resolveOverlaps, type Box, type Mat3 } from "../lib/orbitLayout";

/**
 * Accueil « Orbite 3D » : les apps tournent sur un anneau autour d'un trou noir (dans le plan de
 * son disque). La vue se tourne LIBREMENT à la souris, comme un objet 3D (glisser dans n'importe
 * quelle direction, avec élan). Les apps ne se chevauchent jamais : quand la vue les ferait se
 * superposer (anneau vu de profil), elles s'écartent doucement à l'écran (`resolveOverlaps`),
 * puis reprennent leur place sur l'anneau. Au survol : rotation arrêtée, logo de l'app au centre.
 */
export interface OrbitApp {
  id: string;
  name: string;
  /** Ligne d'info affichée au centre au survol. */
  sub: string;
  icon: (px: number) => ReactNode;
  /** Couleur choisie pour la case (CSS) ; absente = transparente. */
  color?: string;
  badge?: string;
  /** App principale (un peu plus grande). */
  main?: boolean;
  open: () => void;
}

/** Boîte d'une app (icône + nom) à l'échelle 1. */
const BOX = 92;
/** Vue de départ : disque du trou noir vu de biais, comme sur le logo. */
const START: Mat3 = axisAngle(1, 0, 0, (18 * Math.PI) / 180);
/** Anneau des apps un peu plus incliné que le disque : vu de profil, les apps restent lisibles. */
const APPS_TILT: Mat3 = axisAngle(1, 0, 0, (16 * Math.PI) / 180);

export function AppsOrbit({ apps, onMenu }: { apps: OrbitApp[]; onMenu: (id: string, x: number, y: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<OrbitApp | null>(null);
  const hoverRef = useRef(false);
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  /** Rotation de la vue (monde → vue), partagée avec le trou noir. */
  const view = useRef<Mat3>(START);
  /** Élan après un glisser : axe (vue) et vitesse angulaire. */
  const spinVel = useRef({ ax: 0, ay: 0, w: 0 });
  /** Position des apps sur l'anneau (elles orbitent doucement). */
  const orbit = useRef(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const n = apps.length;
  const lay = useMemo(() => (size.w > 0 ? orbitSize(n, size.w, size.h, BOX) : null), [n, size.w, size.h]);
  /** Taille du trou noir dessiné, et zone qui lui est réservée (les apps n'y entrent jamais). */
  // trou noir au centre, discret (le disque reste à l'intérieur de l'anneau des apps) ;
  // les apps n'entrent jamais dans le cœur (ombre + anneau de photons + arches)
  const logo = lay ? Math.round(Math.min(lay.R * 1.15, Math.min(size.w, size.h) * 0.6)) : 0;
  const core = logo * 0.22;

  useEffect(() => {
    if (!lay) return;
    let raf = 0;
    let last = performance.now();
    const root = document.documentElement;
    const place = () => {
      const m = view.current;
      const boxes: (Box & { z: number })[] = [];
      for (let i = 0; i < n; i++) {
        const th = orbit.current + (i * Math.PI * 2) / n;
        const [x, y, z] = apply(m, apply(APPS_TILT, [Math.cos(th) * lay.R, 0, Math.sin(th) * lay.R]));
        const persp = 1 / (1 - z / (lay.R * 4)); // légère perspective
        const sc = lay.s * persp * (0.8 + 0.2 * ((z / lay.R + 1) / 2));
        boxes.push({ x: x * persp, y: -y * persp, w: BOX * sc, h: BOX * sc, z });
      }
      resolveOverlaps(boxes, core, size.w, size.h);
      for (let i = 0; i < n; i++) {
        const el = items.current[i];
        if (!el) continue;
        const b = boxes[i];
        const d = b.z / lay.R; // -1 derrière … 1 devant
        el.style.transform = `translate(${(size.w / 2 + b.x).toFixed(1)}px, ${(size.h / 2 + b.y).toFixed(1)}px) translate(-50%, -50%) scale(${(b.w / BOX).toFixed(3)})`;
        el.style.opacity = (0.5 + 0.5 * ((d + 1) / 2)).toFixed(2);
        el.style.zIndex = String(d > 0 ? 20 + Math.round(d * 10) : 5);
        el.style.filter = d < -0.45 ? `blur(${((-d - 0.45) * 1.6).toFixed(2)}px)` : "";
      }
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(50, t - last);
      last = t;
      const still = root.classList.contains("is-idle") || root.hasAttribute("data-eco") || document.hidden;
      if (!hoverRef.current && !drag.current && !still) orbit.current += dt * 0.00011;
      // élan de la rotation de la vue
      const v = spinVel.current;
      if (!drag.current && Math.abs(v.w) > 0.00005) {
        view.current = orthonormalize(mul(axisAngle(v.ax, v.ay, 0, v.w), view.current));
        v.w *= 0.93;
      }
      place();
    };
    place();
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [lay, n, size.w, size.h, core]);

  return (
    <div
      ref={box}
      className="ao"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
        spinVel.current.w = 0;
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        d.x = e.clientX;
        d.y = e.clientY;
        d.moved += Math.abs(dx) + Math.abs(dy);
        if (d.moved <= 4 || (!dx && !dy)) return;
        // on « attrape » la vue : glisser à droite tourne vers la droite, vers le bas bascule vers le bas
        const a = Math.hypot(dx, dy) * 0.0065;
        view.current = orthonormalize(mul(axisAngle(dy, dx, 0, a), view.current));
        spinVel.current = { ax: dy, ay: dx, w: a * 0.8 };
      }}
      onPointerUp={() => {
        // laissé un instant pour que le clic sache s'il s'agissait d'un glisser
        window.setTimeout(() => (drag.current = null), 0);
      }}
      onPointerLeave={() => (drag.current = null)}
      onDoubleClick={(e) => {
        // double-clic dans le vide : revenir à la vue de départ
        if ((e.target as Element).closest(".ao-app")) return;
        view.current = START;
        spinVel.current.w = 0;
      }}
      title="Glisse pour tourner la vue dans tous les sens · double-clic : vue de départ"
    >
      {lay && (
        <>
          <div className={`ao-core ${hover ? "is-app" : ""}`} style={{ width: logo, height: logo }}>
            <div className="ao-logo">
              <LogoBlackHole size={logo} view={view} />
            </div>
            {hover && (
              <div key={hover.id} className="ao-focus" style={hover.color ? ({ "--tile": hover.color } as CSSProperties) : undefined}>
                <span className={`ao-focus-icon ${hover.color ? "has-color" : ""}`}>{hover.icon(Math.round(lay.P * 0.62))}</span>
                <b>{hover.name}</b>
                <span>{hover.sub}</span>
              </div>
            )}
          </div>
          {apps.map((a, i) => (
            <button
              key={a.id}
              ref={(el) => {
                items.current[i] = el;
              }}
              className={`ao-app ${a.main ? "is-main" : ""} ${a.color ? "has-color" : ""}`}
              // invisible jusqu'au premier placement (sinon empilées un instant en haut à gauche)
              style={{ opacity: 0, ...(a.color ? { "--tile": a.color } : {}) } as CSSProperties}
              onClick={() => {
                if (drag.current && drag.current.moved > 4) return;
                a.open();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                onMenu(a.id, e.clientX, e.clientY);
              }}
              onMouseEnter={() => {
                hoverRef.current = true;
                setHover(a);
              }}
              onMouseLeave={() => {
                hoverRef.current = false;
                setHover((h) => (h?.id === a.id ? null : h));
              }}
              onFocus={() => {
                hoverRef.current = true;
                setHover(a);
              }}
              onBlur={() => {
                hoverRef.current = false;
                setHover(null);
              }}
              title={`${a.name}\nClic droit : épingler, couleur…`}
            >
              <span className="ao-icon">
                {a.icon(a.main ? 30 : 26)}
                {a.badge && <span className="ao-badge">{a.badge}</span>}
              </span>
              <span className="ao-name">{a.name}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
