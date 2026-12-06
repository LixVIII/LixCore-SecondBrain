import { useEffect, useRef, type MutableRefObject } from "react";
import type { Mat3 } from "../lib/orbitLayout";

/**
 * Trou noir de l'accueil, dessiné dans le style du LOGO de l'app (pas un rendu réaliste) :
 * une boule noire cerclée d'un anneau de lumière blanc, et un large disque fait de fins anneaux
 * argentés, incliné, qui passe derrière puis devant la boule ; des particules tournent sur les
 * anneaux, quelques étoiles scintillent, un halo doux prend la couleur du thème.
 * Le disque suit la rotation de la vue de l'orbite (`view`) : inclinaison, rotation, dessus / dessous.
 * Canvas 2D, ~30 i/s, figé quand l'app n'est pas au premier plan ou en mode économie.
 */
export function LogoBlackHole({ size, view }: { size: number; view: MutableRefObject<Mat3> }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = size * dpr;
    cv.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const C = size / 2;
    const R = size * 0.15; // la boule noire
    const RX = size * 0.46; // le disque d'anneaux (demi-grand axe)
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const parts = Array.from({ length: 150 }, () => ({ a: rnd() * Math.PI * 2, k: 0.5 + rnd() * 0.5, s: 0.35 + rnd() * 0.85, v: 0.6 + rnd() * 0.8 }));
    const stars = Array.from({ length: 34 }, () => ({ x: rnd() * size, y: rnd() * size, r: 0.35 + rnd() * 0.9, p: rnd() * 6, f: 0.5 + rnd() }));
    // anneaux du disque : rayons relatifs (0..1 de RX), luminosités, avec des espaces comme sur le logo
    const rings = Array.from({ length: 16 }, (_, i) => {
      const k = 0.42 + (i / 15) * 0.58;
      return { k, a: 0.25 + 0.75 * Math.pow(1 - i / 16, 1.3) * (0.6 + 0.4 * rnd()), w: i % 4 === 0 ? 1.6 : 0.9 };
    });

    let accent: number[] = [167, 139, 250];
    let lastRead = -1e9;
    const readColors = (t: number) => {
      if (t - lastRead < 600) return;
      lastRead = t;
      const m = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().match(/^#([0-9a-f]{6})$/i);
      if (m) accent = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    };
    const tint = (a: number) => `rgba(${accent[0]},${accent[1]},${accent[2]},${a.toFixed(3)})`;

    const draw = (t: number) => {
      readColors(t);
      ctx.clearRect(0, 0, size, size);

      /* Orientation du disque d'après la vue : normale du plan des anneaux, vue depuis la caméra */
      const m = view.current;
      const nx = m[1];
      const ny = m[4];
      const nz = m[7];
      const flat = Math.max(0.07, Math.abs(nz)); // 1 = vu de face, ~0 = de profil
      const roll = Math.atan2(-nx, ny); // inclinaison de l'ellipse à l'écran (grand axe ⟂ normale)
      const below = nz < 0; // vu par en dessous : la moitié « devant » est en haut
      const RY = RX * flat;
      const pt = (a: number, k: number) => {
        const x = Math.cos(a) * RX * k;
        const y = Math.sin(a) * RY * k;
        return { x: C + x * Math.cos(roll) + y * Math.sin(roll), y: C - x * Math.sin(roll) + y * Math.cos(roll) };
      };
      const isFront = (a: number) => (Math.sin(a) > 0) !== below;

      // étoiles
      for (const s of stars) {
        ctx.globalAlpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.0018 * s.f + s.p));
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // halo doux, couleur du thème
      const pulse = 0.85 + 0.15 * Math.sin(t * 0.0011);
      const halo = ctx.createRadialGradient(C, C, R * 0.8, C, C, size * 0.5);
      halo.addColorStop(0, tint(0.32 * pulse));
      halo.addColorStop(0.5, tint(0.08 * pulse));
      halo.addColorStop(1, tint(0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      const disk = (front: boolean) => {
        ctx.globalCompositeOperation = "lighter";
        for (const ring of rings) {
          ctx.beginPath();
          let started = false;
          for (let i = 0; i <= 180; i++) {
            const a = (i / 180) * Math.PI * 2;
            if (isFront(a) !== front) {
              started = false;
              continue;
            }
            const p = pt(a, ring.k);
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else ctx.lineTo(p.x, p.y);
          }
          ctx.strokeStyle = `rgba(255,255,255,${(ring.a * (front ? 0.85 : 0.45)).toFixed(3)})`;
          ctx.lineWidth = ring.w * (size / 300);
          ctx.stroke();
        }
        // particules qui tournent sur les anneaux (plus vite à l'intérieur)
        for (const q of parts) {
          const a = q.a + (t * 0.00035 * q.v) / q.k;
          if (isFront(a) !== front) continue;
          const p = pt(a, q.k);
          ctx.globalAlpha = (front ? 0.95 : 0.45) * (0.35 + 0.65 * q.s);
          ctx.fillStyle = q.s > 1.05 ? tint(1) : "#fff";
          ctx.beginPath();
          ctx.arc(p.x, p.y, q.s * (size / 300), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      };

      disk(false);

      // anneau de lumière autour de la boule (comme sur le logo), plus brillant en haut
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(C, C, R * 0.95, C, C, R * 1.55);
      glow.addColorStop(0, "rgba(255,255,255,0.55)");
      glow.addColorStop(0.25, tint(0.25));
      glow.addColorStop(1, tint(0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(C, C, R * 1.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      const edge = ctx.createLinearGradient(C, C - R, C, C + R);
      edge.addColorStop(0, "rgba(255,255,255,1)");
      edge.addColorStop(0.55, "rgba(255,255,255,0.55)");
      edge.addColorStop(1, "rgba(255,255,255,0.85)");
      ctx.strokeStyle = edge;
      ctx.lineWidth = Math.max(1.2, size / 160);
      ctx.beginPath();
      ctx.arc(C, C, R * 1.04, 0, Math.PI * 2);
      ctx.stroke();

      // la boule noire
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(C, C, R, 0, Math.PI * 2);
      ctx.fill();

      disk(true);
    };

    let raf = 0;
    let lastDraw = 0;
    const root = document.documentElement;
    const still = () => root.classList.contains("is-idle") || root.hasAttribute("data-eco") || document.hidden;
    let lastM = "";
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const mKey = view.current.map((x) => x.toFixed(3)).join();
      if (still() && lastDraw && mKey === lastM) return; // figé, sauf si la vue bouge
      if (t - lastDraw < 33) return;
      lastDraw = t;
      lastM = mKey;
      draw(t);
    };
    draw(0);
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [size, view]);

  return <canvas ref={ref} className="al-logo3d" style={{ width: size, height: size }} aria-hidden />;
}
