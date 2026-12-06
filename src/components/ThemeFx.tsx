import { memo, useEffect, useMemo, useState, type CSSProperties } from "react";
import { getCustomTheme, useUiTheme } from "../lib/uiTheme";
import { customMediaUrl } from "../lib/customBg";
import { AuroraGL } from "./AuroraGL";

/**
 * Décors animés des thèmes Deep Space, Obsidian Glass et Monochrome OLED (fond damas).
 * Tout est généré une seule fois (positions pseudo-aléatoires mais fixes), puis animé
 * uniquement en CSS (opacity / transform). Chaque couche n'est visible qu'avec son thème ;
 * tout s'arrête quand l'app est en arrière-plan (html.is-idle) ou en mode économie.
 */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Champ d'étoiles en une seule ombre portée multiple (un seul élément pour des centaines d'étoiles). */
function starField(seed: number, count: number, size: number, colors: string[]) {
  const r = rng(seed);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const c = colors[Math.floor(r() * colors.length)];
    out.push(`${(r() * 100).toFixed(2)}vw ${(r() * 100).toFixed(2)}vh 0 ${(size * (0.5 + r())).toFixed(2)}px ${c}`);
  }
  return out.join(",");
}

/** Lignes ondulées et repliées façon acier damas (motif fixe, généré une fois). */
function damascusPaths(): string[] {
  const r = rng(77);
  const W = 1600;
  const H = 1000;
  const lines = 70;
  const p1 = r() * 6;
  const p2 = r() * 6;
  const out: string[] = [];
  for (let i = 0; i < lines; i++) {
    const base = (i / lines) * (H + 300) - 150;
    let d = "";
    for (let x = -20; x <= W + 20; x += 16) {
      const y =
        base +
        70 * Math.sin(x * 0.0042 + i * 0.11 + p1) +
        38 * Math.sin(x * 0.011 - i * 0.23 + p2) +
        22 * Math.sin(x * 0.023 + Math.sin(i * 0.4) * 2) +
        14 * Math.sin((x + i * 9) * 0.04);
      d += `${x === -20 ? "M" : "L"}${x},${y.toFixed(1)}`;
    }
    out.push(d);
  }
  return out;
}

const SPACE_COLORS = ["#ffffff", "#dbeafe", "#bfdbfe", "#c7d2fe", "#e0e7ff"];

export const ThemeFx = memo(function ThemeFx() {
  const space = useMemo(() => {
    const r = rng(11);
    return {
      far: starField(1, 220, 0.35, SPACE_COLORS),
      mid: starField(2, 90, 0.7, SPACE_COLORS),
      twinkle: [3, 4, 5, 6, 7].map((s) => starField(s, 14, 1.2, ["#ffffff", "#bfdbfe", "#a5b4fc"])),
      // Étoiles filantes : départs variés, cadences décalées → une toutes les 2 à 4 s environ
      shoots: Array.from({ length: 6 }, (_, i) => ({
        top: `${(r() * 45).toFixed(1)}%`,
        left: `${(35 + r() * 65).toFixed(1)}%`,
        dur: `${(7 + r() * 6).toFixed(1)}s`,
        delay: `${(i * 2.3 + r() * 1.5).toFixed(1)}s`,
        len: `${Math.round(110 + r() * 120)}px`,
        angle: `${Math.round(20 + r() * 18)}deg`,
      })),
    };
  }, []);

  const bokeh = useMemo(() => {
    const r = rng(23);
    return Array.from({ length: 14 }, () => ({
      left: `${(r() * 100).toFixed(1)}%`,
      size: `${Math.round(40 + r() * 140)}px`,
      dur: `${(18 + r() * 22).toFixed(1)}s`,
      delay: `${(-r() * 40).toFixed(1)}s`,
      drift: `${Math.round(-60 + r() * 120)}px`,
      hue: r() > 0.5 ? "167 139 250" : "129 140 248",
    }));
  }, []);

  const damascus = useMemo(damascusPaths, []);
  const nightSky = useMemo(() => starField(9, 120, 0.4, ["#ffffff", "#e0f2fe", "#ede9fe"]), []);
  const rays = useMemo(() => {
    const r = rng(31);
    return Array.from({ length: 6 }, () => ({ left: `${(r() * 90).toFixed(1)}%`, width: `${Math.round(60 + r() * 140)}px`, dur: `${(9 + r() * 8).toFixed(1)}s`, delay: `${(-r() * 12).toFixed(1)}s` }));
  }, []);
  const bubbles = useMemo(() => {
    const r = rng(47);
    return Array.from({ length: 18 }, () => ({
      left: `${(r() * 100).toFixed(1)}%`,
      size: `${Math.round(4 + r() * 12)}px`,
      dur: `${(10 + r() * 14).toFixed(1)}s`,
      delay: `${(-r() * 24).toFixed(1)}s`,
      drift: `${Math.round(-40 + r() * 80)}px`,
    }));
  }, []);
  const rain = useMemo(() => {
    const r = rng(53);
    return Array.from({ length: 60 }, () => ({
      left: `${(r() * 100).toFixed(2)}%`,
      len: `${Math.round(40 + r() * 70)}px`,
      dur: `${(0.7 + r() * 0.6).toFixed(2)}s`,
      delay: `${(-r() * 2).toFixed(2)}s`,
      op: (0.15 + r() * 0.35).toFixed(2),
    }));
  }, []);
  const steel = (cls: string) => (
    <svg className={cls} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {damascus.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );

  return (
    <>
      {/* Deep Space */}
      <div className="tfx tfx-space">
        <span className="tfx-stars is-far" style={{ boxShadow: space.far }} />
        <span className="tfx-stars is-mid" style={{ boxShadow: space.mid }} />
        {space.twinkle.map((sh, i) => (
          <span key={i} className="tfx-stars is-twinkle" style={{ boxShadow: sh, animationDelay: `${-i * 1.1}s`, animationDuration: `${2.6 + i * 0.7}s` }} />
        ))}
        {space.shoots.map((s, i) => (
          <span
            key={i}
            className="tfx-shoot"
            style={{ top: s.top, left: s.left, "--len": s.len, "--ang": s.angle, animationDuration: s.dur, animationDelay: s.delay } as CSSProperties}
          />
        ))}
      </div>

      {/* Obsidian Glass */}
      <div className="tfx tfx-obs">
        {bokeh.map((b, i) => (
          <span
            key={i}
            className="tfx-bokeh"
            style={{ left: b.left, width: b.size, height: b.size, animationDuration: b.dur, animationDelay: b.delay, "--drift": b.drift, "--c": b.hue } as CSSProperties}
          />
        ))}
        <span className="tfx-obs-ring" />
      </div>

      {/* Aurore boréale : rendu WebGL, monté seulement quand le thème (ou l'effet perso) l'utilise */}
      <AuroraLayer />

      {/* Synthwave : soleil rayé, grille néon qui défile vers l'horizon */}
      <div className="tfx tfx-synth">
        <span className="tfx-stars is-far" style={{ boxShadow: nightSky }} />
        <span className="tfx-sun" />
        <span className="tfx-horizon" />
        <div className="tfx-floor">
          <span className="tfx-grid" />
        </div>
      </div>

      {/* Abysses : rayons de lumière, reflets mouvants, bulles */}
      <div className="tfx tfx-ocean">
        <span className="tfx-caustic is-a" />
        <span className="tfx-caustic is-b" />
        {rays.map((r, i) => (
          <span key={i} className="tfx-ray" style={{ left: r.left, width: r.width, animationDuration: r.dur, animationDelay: r.delay } as CSSProperties} />
        ))}
        {bubbles.map((b, i) => (
          <span key={i} className="tfx-bubble" style={{ left: b.left, width: b.size, height: b.size, animationDuration: b.dur, animationDelay: b.delay, "--drift": b.drift } as CSSProperties} />
        ))}
      </div>

      {/* Pluie (effet du thème personnalisé) */}
      <div className="tfx tfx-rain">
        {rain.map((d, i) => (
          <span key={i} className="tfx-drop" style={{ left: d.left, height: d.len, animationDuration: d.dur, animationDelay: d.delay, opacity: d.op } as CSSProperties} />
        ))}
      </div>

      {/* Thème personnalisé : image / GIF / vidéo de fond */}
      <CustomBackdrop />

      {/* Monochrome OLED : acier damas */}
      <div className="tfx tfx-oled">
        {steel("tfx-steel")}
        {steel("tfx-steel is-shine")}
      </div>
    </>
  );
});

/** Fond du thème personnalisé : lu depuis le dossier de l'app, affiché sous un voile réglable. */
function CustomBackdrop() {
  const theme = useUiTheme();
  const media = theme.id === "custom" ? getCustomTheme().media : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!media) {
      setUrl(null);
      return;
    }
    void customMediaUrl(media.file).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [media?.file]);
  if (!media || !url) return null;
  return (
    <div className="tfx-custom">
      {media.kind === "video" ? <video src={url} autoPlay loop muted playsInline /> : <img src={url} alt="" draggable={false} />}
      <span className="tfx-custom-dim" />
    </div>
  );
}

/** Aurore WebGL : ne tourne que si le thème Aurore (ou l'effet « Aurore » du thème perso) est actif. */
function AuroraLayer() {
  const theme = useUiTheme();
  const style = theme.style;
  const customAurora = theme.id === "custom" && getCustomTheme().fx === "aurora";
  if (style !== "aurora" && !customAurora) return null;
  return (
    <div className="tfx tfx-aurora" style={{ display: "block" }}>
      <AuroraGL bare={customAurora} />
    </div>
  );
}
