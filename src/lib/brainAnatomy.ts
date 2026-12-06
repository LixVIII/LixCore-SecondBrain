import { clamp01, gauss, hilbert, inBall, lerp3, noise3, norm, onSphere, type Rng, type Vec3 } from "./brainMath";

/**
 * Anatomie de la forme « Brain » : un vrai cerveau, centré sur l'origine.
 * Repère : avant = +Z, haut = +Y, hémisphère droit = +X.
 *
 * Chaque hémisphère est l'union de 4 lobes (frontal, pariétal, occipital, temporal) :
 * leurs plis d'union dessinent naturellement la scissure centrale et la scissure de
 * Sylvius. La surface est plissée en circonvolutions (bruit « en crêtes »), avec
 * cervelet strié de lamelles, tronc cérébral et faisceaux de substance blanche.
 */

/**
 * Orientation d'affichage : le cerveau est tourné de 3/4 (avant vers la gauche de l'écran)
 * pour qu'on voie d'emblée son profil — lobes, scissure de Sylvius, cervelet, tronc.
 * Toute l'anatomie est construite dans le repère « brut » puis orientée à la sortie.
 */
const YAW = (-65 * Math.PI) / 180;
const CY = Math.cos(YAW);
const SY = Math.sin(YAW);
const orient = (p: Vec3): Vec3 => [p[0] * CY + p[2] * SY, p[1], -p[0] * SY + p[2] * CY];
const unorient = (p: Vec3): Vec3 => [p[0] * CY - p[2] * SY, p[1], p[0] * SY + p[2] * CY];

/** Thalamus : le cœur du cerveau, là où se trouve MAIN. */
export const BRAIN_ROOT: Vec3 = orient([0, 0.2, -0.25]);
/** Haut du tronc cérébral (point de convergence des fibres de projection). */
const STEM_TOP: Vec3 = [0, -0.45, -0.55];

interface Lobe {
  /** Centre pour l'hémisphère droit (x miroir pour le gauche). */
  c: Vec3;
  r: Vec3;
  /** Poids de tirage (≈ aire de la surface). */
  w: number;
}

const lobe = (c: Vec3, r: Vec3): Lobe => ({ c, r, w: r[0] * r[1] + r[1] * r[2] + r[0] * r[2] });

const LOBES: Lobe[] = [
  lobe([1.05, 0.45, 1.35], [1.2, 1.3, 1.6]), // frontal
  lobe([1.12, 0.85, -0.45], [1.25, 1.25, 1.5]), // pariétal
  lobe([0.92, 0.3, -2.05], [0.98, 1.0, 1.0]), // occipital
  lobe([1.42, -0.7, 0.45], [0.75, 0.72, 1.55]), // temporal
];
const LOBE_W = LOBES.reduce((s, l) => s + l.w, 0);

const CEREBELLUM_C: Vec3 = [0, -1.15, -2.0];
const CEREBELLUM_R: Vec3 = [1.38, 0.72, 0.95];

const lobeCenter = (l: Lobe, s: number): Vec3 => [s * l.c[0], l.c[1], l.c[2]];

/** Valeur de l'ellipsoïde d'un lobe en p (< 1 : à l'intérieur). */
function inside(p: Vec3, l: Lobe, s: number) {
  const c = lobeCenter(l, s);
  return ((p[0] - c[0]) / l.r[0]) ** 2 + ((p[1] - c[1]) / l.r[1]) ** 2 + ((p[2] - c[2]) / l.r[2]) ** 2;
}

function insideCortex(p: Vec3, k = 1) {
  const s = p[0] >= 0 ? 1 : -1;
  return LOBES.some((l) => inside(p, l, s) < k);
}

function pickLobe(rng: Rng): Lobe {
  let x = rng() * LOBE_W;
  for (const l of LOBES) {
    x -= l.w;
    if (x <= 0) return l;
  }
  return LOBES[LOBES.length - 1];
}

export interface CortexPoint {
  p: Vec3;
  /** Normale sortante (approchée). */
  n: Vec3;
  /** +1 hémisphère droit, -1 gauche. */
  hemi: number;
}

/**
 * Point du cortex : surface de l'union des lobes, plissée en circonvolutions.
 * Les crêtes (gyrus) sont plus denses que les sillons, qui sont aussi creusés.
 */
function cortexRaw(rng: Rng): CortexPoint {
  for (;;) {
    const s = rng() < 0.5 ? 1 : -1;
    const L = pickLobe(rng);
    const d = onSphere(rng);
    const c = lobeCenter(L, s);
    const p: Vec3 = [c[0] + d[0] * L.r[0], c[1] + d[1] * L.r[1], c[2] + d[2] * L.r[2]];
    if (s * p[0] < 0.08) continue; // scissure inter-hémisphérique
    if (p[1] < -1.4) continue; // base
    if (LOBES.some((o) => o !== L && inside(p, o, s) < 0.985)) continue; // caché dans un autre lobe
    const n = norm([(p[0] - c[0]) / L.r[0] ** 2, (p[1] - c[1]) / L.r[1] ** 2, (p[2] - c[2]) / L.r[2] ** 2]);
    // Circonvolutions : bruit en crêtes, deux octaves
    const f1 = noise3(p[0] * 1.7, p[1] * 1.7, p[2] * 1.7);
    const f2 = noise3(p[0] * 3.6 + 7, p[1] * 3.6, p[2] * 3.6 - 3);
    const ridge = clamp01(1 - Math.abs(f1 * 2 - 1) * 0.75 - Math.abs(f2 * 2 - 1) * 0.35);
    if (rng() > 0.22 + 0.78 * ridge * ridge) continue;
    const depth = (1 - ridge) * 0.17 + Math.abs(gauss(rng)) * 0.015;
    return { p: [p[0] - n[0] * depth, p[1] - n[1] * depth, p[2] - n[2] * depth], n, hemi: s };
  }
}

export function sampleCortex(rng: Rng): CortexPoint {
  const c = cortexRaw(rng);
  return { p: orient(c.p), n: orient(c.n), hemi: c.hemi };
}

/** Cervelet : lamelles (folia) horizontales serrées, sillon médian (vermis), logé sous les lobes occipitaux. */
export function sampleCerebellum(rng: Rng): Vec3 {
  return orient(cerebellumRaw(rng));
}

function cerebellumRaw(rng: Rng): Vec3 {
  for (;;) {
    const d = onSphere(rng);
    const p: Vec3 = [
      CEREBELLUM_C[0] + d[0] * CEREBELLUM_R[0],
      CEREBELLUM_C[1] + d[1] * CEREBELLUM_R[1],
      CEREBELLUM_C[2] + d[2] * CEREBELLUM_R[2],
    ];
    if (Math.abs(p[0]) < 0.06) continue;
    if (insideCortex(p, 1.02)) continue;
    const folia = Math.sin((p[1] + d[2] * 0.3) * 27);
    if (folia < -0.25) continue;
    const k = folia < 0.35 ? 0.05 : 0;
    return [p[0] - d[0] * k, p[1] - d[1] * k, p[2] - d[2] * k];
  }
}

/** Tronc cérébral (mésencéphale, pont, bulbe) puis moelle épinière qui s'efface vers le bas. */
export function sampleBrainstem(rng: Rng): Vec3 {
  const t = Math.pow(rng(), 0.85);
  const pons = Math.exp(-(((t - 0.25) / 0.1) ** 2));
  const y = STEM_TOP[1] - t * 2.9;
  const z = STEM_TOP[2] - t * 0.7 + 0.12 * pons;
  const r = (0.34 - t * 0.17 + 0.13 * pons) * (rng() < 0.8 ? 0.93 + rng() * 0.07 : Math.sqrt(rng()));
  const a = rng() * Math.PI * 2;
  return orient([r * Math.cos(a), y, z + r * 0.85 * Math.sin(a)]);
}

/** Substance blanche : brume clairsemée dans le volume des hémisphères. */
export function sampleWhiteMatter(rng: Rng): Vec3 {
  for (;;) {
    const s = rng() < 0.5 ? 1 : -1;
    const L = pickLobe(rng);
    const [x, y, z] = inBall(rng);
    const c = lobeCenter(L, s);
    const p: Vec3 = [c[0] + x * L.r[0] * 0.82, c[1] + y * L.r[1] * 0.82, c[2] + z * L.r[2] * 0.82];
    if (s * p[0] < 0.12 || p[1] < -1.3) continue;
    return orient(p);
  }
}

/** Aura : fine lueur juste au-dessus du cortex. */
export function sampleAura(rng: Rng): Vec3 {
  const { p, n } = cortexRaw(rng);
  const h = 0.05 + Math.abs(gauss(rng)) * 0.11;
  return orient([p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h]);
}

/**
 * Faisceau de substance blanche (courbe de Bézier A → B, contrôle C) :
 * fibres calleuses (d'un hémisphère à l'autre en passant par le corps calleux),
 * fibres d'association (dans un même hémisphère) et fibres de projection
 * (du cortex vers le tronc cérébral : couronne rayonnante).
 */
export function sampleFiber(rng: Rng): [Vec3, Vec3, Vec3] {
  const [a, c, b] = fiberRaw(rng);
  return [orient(a), orient(c), orient(b)];
}

function fiberRaw(rng: Rng): [Vec3, Vec3, Vec3] {
  const a = cortexRaw(rng);
  const kind = rng();
  if (kind < 0.36) {
    const b: Vec3 = [-a.p[0] + gauss(rng) * 0.15, a.p[1] + gauss(rng) * 0.2, a.p[2] + gauss(rng) * 0.25];
    const c: Vec3 = [0, 0.75 + Math.max(0, a.p[1]) * 0.25, a.p[2] * 0.55];
    return [a.p, c, b];
  }
  if (kind < 0.72) {
    for (let tries = 0; tries < 12; tries++) {
      const b = cortexRaw(rng);
      const dd = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]);
      if (b.hemi !== a.hemi || dd < 1 || dd > 3.4) continue;
      const mid = lerp3(a.p, b.p, 0.5);
      return [a.p, lerp3(mid, [a.hemi * 0.95, 0.3, 0], 0.45), b.p];
    }
  }
  const b: Vec3 = [STEM_TOP[0] + gauss(rng) * 0.08, STEM_TOP[1] + gauss(rng) * 0.08, STEM_TOP[2] + gauss(rng) * 0.08];
  return [a.p, [a.hemi * 0.55, 0.1, (a.p[2] + b[2]) * 0.35], b];
}


/**
 * Ordre « atlas » d'un point du cortex : courbe de Hilbert sur la vue latérale
 * (avant-arrière × bas-haut), hémisphère par hémisphère. Découper cet ordre en tranches
 * donne à chaque groupe de fiches une région compacte du cortex, comme une aire cérébrale.
 */
export function atlasKey(q: Vec3): number {
  const p = unorient(q);
  const G = 64;
  const gx = Math.min(G - 1, Math.floor(clamp01((p[2] + 3.1) / 6.2) * G));
  const gy = Math.min(G - 1, Math.floor(clamp01((p[1] + 1.5) / 3.7) * G));
  return (p[0] >= 0 ? G * G : 0) + hilbert(G, gx, gy);
}

/** Paramètre 0..1 de bas en haut (moelle → sommet du cortex). */
export const brainHeight = (y: number) => clamp01((y + 3.4) / 5.6);
