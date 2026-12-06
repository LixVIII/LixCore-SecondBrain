/**
 * Géométrie de l'orbite 3D de l'accueil : rotation libre (comme un objet 3D qu'on tourne à la
 * souris) et placement des apps à l'écran SANS chevauchement.
 *
 * Vu de profil, un anneau devient presque une ligne : les apps s'y superposeraient forcément.
 * `resolveOverlaps` les écarte alors doucement à l'écran (et hors du trou noir), puis elles
 * reprennent leur vraie place sur l'anneau dès que la vue le permet.
 */

/** Matrice 3×3 (lignes) : rotation de la vue. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mul(a: Mat3, b: Mat3): Mat3 {
  const r = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

/** Rotation d'angle `a` autour de l'axe (x, y, z) (normalisé ici). */
export function axisAngle(x: number, y: number, z: number, a: number): Mat3 {
  const l = Math.hypot(x, y, z) || 1;
  x /= l;
  y /= l;
  z /= l;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

export const apply = (m: Mat3, v: [number, number, number]): [number, number, number] => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/** Évite la dérive numérique après beaucoup de petites rotations (Gram-Schmidt). */
export function orthonormalize(m: Mat3): Mat3 {
  let a: [number, number, number] = [m[0], m[3], m[6]];
  let b: [number, number, number] = [m[1], m[4], m[7]];
  const n = (v: [number, number, number]) => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l] as [number, number, number];
  };
  a = n(a);
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  b = n([b[0] - d * a[0], b[1] - d * a[1], b[2] - d * a[2]]);
  const c: [number, number, number] = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Écarte les boîtes qui se chevauchent (et celles qui touchent le disque central de rayon `core`),
 * en les gardant dans la zone W × H centrée sur 0. Modifie `boxes` en place. Renvoie le nombre de
 * chevauchements restants (0 attendu).
 */
export function resolveOverlaps(boxes: Box[], core: number, W: number, H: number, gap = 10, maxIter = 240): number {
  const clamp = (b: Box) => {
    b.x = Math.max(-W / 2 + b.w / 2, Math.min(W / 2 - b.w / 2, b.x));
    b.y = Math.max(-H / 2 + b.h / 2, Math.min(H / 2 - b.h / 2, b.y));
  };
  const count = () => {
    let c = 0;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      if (hitsCore(a, core + gap)) c++;
      for (let j = i + 1; j < boxes.length; j++) if (overlap(a, boxes[j], gap) > 0) c++;
    }
    return c;
  };
  for (let it = 0; it < maxIter; it++) {
    let moved = false;
    // D'abord on écarte « en étoile » (selon la droite entre les centres), ce qui répartit les apps
    // dans tout l'espace ; ensuite seulement axe par axe, pour finir proprement.
    const radial = it < maxIter * 0.6;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      // hors du trou noir : poussée vers l'extérieur
      if (hitsCore(a, core + gap)) {
        let l = Math.hypot(a.x, a.y);
        if (l < 0.001) {
          a.y = 0.01 * (i % 2 ? 1 : -1);
          l = 0.01;
        }
        const need = core + gap + Math.max(a.w, a.h) / 2 - l;
        a.x += (a.x / l) * Math.max(1, need * 0.5);
        a.y += (a.y / l) * Math.max(1, need * 0.5);
        moved = true;
      }
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        const ox = (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x);
        const oy = (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (radial) {
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let l = Math.hypot(dx, dy);
          if (l < 0.001) {
            dx = 0;
            dy = i < j ? -1 : 1;
            l = 1;
          }
          const push = Math.min(ox, oy) / 2 + 0.5;
          a.x += (dx / l) * push;
          a.y += (dy / l) * push;
          b.x -= (dx / l) * push;
          b.y -= (dy / l) * push;
        } else if (ox < oy) {
          const s2 = (a.x <= b.x ? -1 : 1) * (ox / 2 + 0.5);
          a.x += s2;
          b.x -= s2;
        } else {
          const s2 = (a.y <= b.y ? -1 : 1) * (oy / 2 + 0.5);
          a.y += s2;
          b.y -= s2;
        }
      }
    }
    for (const b of boxes) clamp(b);
    if (!moved) break;
  }
  return count();
}

/** La boîte touche-t-elle le disque de rayon r centré en 0 ? */
export function hitsCore(b: Box, r: number) {
  const cx = Math.max(Math.abs(b.x) - b.w / 2, 0);
  const cy = Math.max(Math.abs(b.y) - b.h / 2, 0);
  return Math.hypot(cx, cy) < r;
}

/** Aire de recouvrement (0 si les boîtes sont séparées d'au moins `gap`). */
export function overlap(a: Box, b: Box, gap = 0) {
  const ox = (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x);
  const oy = (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/**
 * Taille de l'anneau et des icônes pour W × H : anneau aussi grand que possible (vu de face il doit
 * tenir), icônes réduites si beaucoup d'apps, logo central proportionné.
 */
export function orbitSize(n: number, W: number, H: number, box = 92) {
  // P = rayon du logo dessiné ; la zone interdite aux apps (`core`) est l'ombre du trou noir et un peu autour
  const P = Math.max(44, Math.min(100, Math.min(W, H) * 0.14));
  const core = P * 0.62;
  let s = 1;
  for (; s > 0.5; s -= 0.05) {
    const b = box * s;
    const R = Math.min(W, H) / 2 - b / 2 - 16;
    // de face : les apps voisines ne se touchent pas, et l'anneau passe hors du logo
    if (2 * R * Math.sin(Math.PI / Math.max(2, n)) >= b + 14 && R - b / 2 > core + 12) break;
  }
  const b = box * s;
  return { R: Math.max(core + b, Math.min(W, H) / 2 - b / 2 - 16), s, P, core };
}
