import type { BrainData } from "./brainGraph";
import {
  atlasKey,
  BRAIN_ROOT,
  brainHeight,
  sampleAura,
  sampleBrainstem,
  sampleCerebellum,
  sampleCortex,
  sampleFiber,
  sampleWhiteMatter,
} from "./brainAnatomy";
import {
  add,
  bezier,
  cross,
  dist3,
  gauss,
  hashString,
  inBall,
  mean,
  mulberry32,
  norm,
  shuffle,
  smoothstep,
  type Rng,
  type Vec3,
} from "./brainMath";
import { EXTRA_ROOTS, extraShapeAxis, placeExtraDecor, placeExtraNotesAndMatter } from "./brainShapesExtra";

/**
 * Formes du Brain View. Chaque point (fiche ou particule de décor) a une position
 * par forme + une ancre par forme (centre utilisé par « Spread »). Le moteur 3D
 * passe d'une forme à l'autre en interpolant ces positions. Tout est déterministe.
 */

export const SHAPES = [
  "brain",
  "clusters",
  "blackhole",
  "galaxy",
  "dna",
  "sphere",
  "tree",
  "solar",
  "tesseract",
  "orbital",
  "vortex",
  "torus",
] as const;
export type ShapeId = (typeof SHAPES)[number];

export type { Vec3 } from "./brainMath";
export type ShapeArrays = Record<ShapeId, Float32Array>;

export interface LayerVisibility {
  notes: number;
  brain: number;
  spine: number;
  body: number;
  nerves: number;
  links: number;
  horizon: number;
  /** Points des dossiers */
  folders: number;
  /** Liens de l'arborescence (MAIN → dossiers → fiches) */
  hierarchy: number;
}

export interface ShapeSpec {
  label: string;
  /** Vitesse de rotation propre de la forme (rad/s). */
  spin: number;
  /** 1 = rotation képlérienne (plus rapide près du centre), 0 = rotation rigide. */
  kepler: number;
  /** Inclinaison autour de l'axe X (rad). */
  tilt: number;
  vis: LayerVisibility;
  /** Balancement lent sur l'axe X (rad) : rotation sur plusieurs axes. */
  wobble?: number;
}

export const SHAPE_SPECS: Record<ShapeId, ShapeSpec> = {
  brain: {
    label: "Brain",
    spin: 0,
    kepler: 0,
    tilt: 0,
    vis: { notes: 1, brain: 1.15, spine: 1, body: 0.55, nerves: 1, links: 0.6, horizon: 0, folders: 0.8, hierarchy: 0.3 },
  },
  clusters: {
    label: "Clusters",
    spin: 0,
    kepler: 0,
    tilt: 0,
    vis: { notes: 1, brain: 2.4, spine: 0, body: 0, nerves: 0, links: 0.4, horizon: 0, folders: 1, hierarchy: 0.8 },
  },
  blackhole: {
    label: "Black Hole",
    spin: 1.2,
    kepler: 1,
    tilt: 0.14, // presque de profil : les arches de lentille sont bien visibles
    vis: { notes: 1, brain: 2.8, spine: 1.5, body: 0.5, nerves: 0, links: 0.3, horizon: 1, folders: 0.8, hierarchy: 0.35 },
  },
  galaxy: {
    label: "Galaxy",
    spin: 0.08,
    kepler: 0,
    tilt: 1.0,
    vis: { notes: 1, brain: 2.6, spine: 1.6, body: 0.7, nerves: 0, links: 0.12, horizon: 0, folders: 1, hierarchy: 0.15 },
  },
  dna: {
    label: "DNA",
    spin: 0.3,
    kepler: 0,
    tilt: 0,
    vis: { notes: 1, brain: 1.5, spine: 1.7, body: 0.45, nerves: 0, links: 0.25, horizon: 0, folders: 0.8, hierarchy: 0.35 },
  },
  sphere: {
    label: "Constellation",
    spin: 0.05,
    kepler: 0,
    tilt: 0.25,
    vis: { notes: 1, brain: 0.9, spine: 0.7, body: 0.9, nerves: 3.2, links: 0.3, horizon: 0, folders: 1, hierarchy: 0.15 },
  },
  tree: {
    label: "Arbre",
    spin: 0.06,
    kepler: 0,
    tilt: 0,
    vis: { notes: 1, brain: 1.3, spine: 1.3, body: 0.45, nerves: 0, links: 0.1, horizon: 0, folders: 1, hierarchy: 0.7 },
  },
  solar: {
    label: "Système solaire",
    spin: 0.1,
    kepler: 0,
    tilt: 0.45,
    vis: { notes: 1, brain: 2.6, spine: 1.7, body: 0.6, nerves: 0, links: 0.08, horizon: 0, folders: 1.2, hierarchy: 0.2 },
  },
  tesseract: {
    label: "Tesseract",
    spin: 0.22,
    kepler: 0,
    tilt: 0.42,
    wobble: 0.35,
    vis: { notes: 1, brain: 1.6, spine: 1.5, body: 0.45, nerves: 0, links: 0.12, horizon: 0, folders: 1.1, hierarchy: 0.25 },
  },
  orbital: {
    label: "Orbitales",
    spin: 0.32,
    kepler: 0,
    tilt: 0.3,
    wobble: 0.25,
    vis: { notes: 1, brain: 1.7, spine: 1.6, body: 0.5, nerves: 0, links: 0.12, horizon: 0, folders: 1.1, hierarchy: 0.2 },
  },
  vortex: {
    label: "Vortex",
    spin: 0.9,
    kepler: 1,
    tilt: 0,
    vis: { notes: 1, brain: 1.5, spine: 1.4, body: 0.55, nerves: 0, links: 0.1, horizon: 0, folders: 1, hierarchy: 0.25 },
  },
  torus: {
    label: "Tore",
    spin: 0.45,
    kepler: 0,
    tilt: 0.5,
    wobble: 0.15,
    vis: { notes: 1, brain: 1.3, spine: 1.6, body: 0.5, nerves: 2.2, links: 0.12, horizon: 0, folders: 1, hierarchy: 0.2 },
  },
};

/* ---------- options propres à chaque forme ---------- */

export interface ShapeOptions {
  /** Taille de la forme (multiplicateur). */
  scale: number;
  /** Vitesse de rotation propre (rad/s). */
  spin: number;
  /** Inclinaison (degrés). */
  tilt: number;
  /** Intensité de la matière (cerveau, disque, bras, brins...). */
  dust: number;
  /** Intensité de l'élément signature (colonne, jets, bulbe, barreaux, ciel...). */
  accent: number;
  /** Paramètre de structure : nombre de bras (galaxie) ou de tours (ADN). */
  detail: number;
}

export interface ShapeOptionUi {
  dust: string;
  accent: string | null;
  detail: { label: string; min: number; max: number; step: number; unit: string } | null;
  /** Couche pilotée par « accent ». */
  accentLayer: "spine" | "body";
}

export const SHAPE_OPTION_UI: Record<ShapeId, ShapeOptionUi> = {
  brain: { dust: "Cortex (matière grise)", accent: "Cervelet & tronc cérébral", detail: null, accentLayer: "spine" },
  clusters: { dust: "Halo des amas", accent: null, detail: null, accentLayer: "spine" },
  blackhole: { dust: "Disque d'accrétion & arches", accent: "Anneau de photons", detail: null, accentLayer: "spine" },
  galaxy: {
    dust: "Poussière des bras",
    accent: "Bulbe central",
    detail: { label: "Bras spiraux", min: 2, max: 6, step: 1, unit: "" },
    accentLayer: "spine",
  },
  dna: {
    dust: "Brins",
    accent: "Barreaux",
    detail: { label: "Tours d'hélice", min: 1, max: 6, step: 0.5, unit: "" },
    accentLayer: "spine",
  },
  sphere: { dust: "Nébuleuses & quadrillage", accent: "Ciel étoilé", detail: null, accentLayer: "body" },
  tree: {
    dust: "Feuillage",
    accent: "Tronc & racines",
    detail: { label: "Ouverture des branches", min: 20, max: 75, step: 1, unit: "°" },
    accentLayer: "spine",
  },
  solar: {
    dust: "Orbites",
    accent: "Couronne du soleil",
    detail: { label: "Espacement des orbites", min: 0.6, max: 1.8, step: 0.05, unit: "×" },
    accentLayer: "spine",
  },
  tesseract: { dust: "Arêtes & faces", accent: "Diagonales & noyau", detail: null, accentLayer: "spine" },
  orbital: { dust: "Anneaux orbitaux", accent: "Étoile centrale", detail: null, accentLayer: "spine" },
  vortex: { dust: "Parois & courants", accent: "Colonne & débris", detail: null, accentLayer: "spine" },
  torus: { dust: "Surface & lignes de champ", accent: "Anneau de plasma", detail: null, accentLayer: "spine" },
};

const RAD = 180 / Math.PI;

export const DEFAULT_SHAPE_OPTIONS: Record<ShapeId, ShapeOptions> = Object.fromEntries(
  SHAPES.map((s) => [
    s,
    {
      scale: 1,
      spin: SHAPE_SPECS[s].spin,
      tilt: Math.round(SHAPE_SPECS[s].tilt * RAD),
      dust: 1,
      accent: 1,
      detail: { galaxy: 4, dna: 3, tree: 42, solar: 1 }[s as string] ?? 0,
    },
  ]),
) as Record<ShapeId, ShapeOptions>;

/** Options qui changent la géométrie elle-même (recalcul du layout). */
export interface LayoutOptions {
  arms: number;
  turns: number;
  /** Arbre : ouverture des branches (degrés). */
  branch?: number;
  /** Système solaire : espacement des orbites. */
  orbit?: number;
}

/**
 * Où se trouve le nœud racine (MAIN), le point d'origine du vault, dans chaque forme :
 * au centre du cerveau, au milieu de l'anneau, au cœur du trou noir (quasar),
 * au noyau de la galaxie, au sommet de l'hélice, au centre de la constellation.
 */
export const ROOT_SPECS: Record<ShapeId, { pos: Vec3; halo: number }> = {
  brain: { pos: BRAIN_ROOT, halo: 1.2 }, // le thalamus, au cœur du cerveau
  clusters: { pos: [0, 0, 0], halo: 1.6 },
  blackhole: { pos: [0, 0, 0], halo: 0.55 }, // petit cœur : l'ombre noire doit rester visible
  galaxy: { pos: [0, 0, 0], halo: 2 },
  dna: { pos: [0, 5.6, 0], halo: 1.4 },
  sphere: { pos: [0, 0, 0], halo: 1.7 },
  tree: { pos: [0, -5.2, 0], halo: 1.6 }, // la souche : tout part de là
  solar: { pos: [0, 0, 0], halo: 1.7 }, // le soleil
  tesseract: { pos: EXTRA_ROOTS.tesseract, halo: 1.4 }, // au cœur du petit cube
  orbital: { pos: EXTRA_ROOTS.orbital, halo: 1.6 }, // l'étoile centrale
  vortex: { pos: EXTRA_ROOTS.vortex, halo: 1.4 }, // la pointe de l'entonnoir
  torus: { pos: EXTRA_ROOTS.torus, halo: 1.5 }, // au centre de l'anneau
};

const TREE_BASE: Vec3 = [0, -5.2, 0];
const TREE_TOP: Vec3 = [0, -2.3, 0];

export interface PointSet {
  count: number;
  pos: ShapeArrays;
  anc: ShapeArrays;
  /** Zone (index dans data.areas) ou -1. */
  area: Int16Array;
  /** Note associée (échos de la colonne) ou -1. */
  note: Int32Array;
  /** Paramètre 0..1 pour la couleur « Time » (hauteur ou date). */
  u: Float32Array;
  /** Aléa 0..1 stable par point. */
  rand: Float32Array;
  /** Taille relative du point. */
  size: Float32Array;
  /** Moment d'apparition 0..1 pour le « replay du temps ». */
  birth: Float32Array;
  /**
   * 1 = point « lentille » du trou noir (arches, anneau de photons) : dans la forme
   * Black Hole, il est tourné face à la caméra au lieu de tourner avec le disque.
   */
  lens: Float32Array;
}

export interface LineSet {
  /** Nombre de sommets (2 par segment). */
  count: number;
  pos: ShapeArrays;
  u: Float32Array;
}

export interface BrainLayout {
  notes: PointSet;
  brain: PointSet;
  spine: PointSet;
  body: PointSet;
  nerves: LineSet;
  /** Position des étiquettes de zone, par forme. */
  labels: ShapeArrays;
  /** Point de chaque zone, par forme (racines de MAIN). */
  centers: ShapeArrays;
  /** Points des dossiers (un par dossier, même ordre que data.folders). */
  folders: PointSet;
  /** Position du nœud racine MAIN dans chaque forme (échelle comprise). */
  root: Record<ShapeId, Vec3>;
  /** Échelle globale appliquée selon le nombre de fiches (1 = petit vault). */
  scale: number;
}

/** Taille globale des formes selon le nombre de fiches : les gros vaults prennent plus de place. */
export function vaultScale(noteCount: number): number {
  return Math.max(1, Math.min(2.4, Math.cbrt(noteCount / 350)));
}

/** Points de décor : matière (cortex, disque, bras...), signature (cervelet, anneau...), décor lointain. */
const BRAIN_DECOR = 7000;
const SPINE_DECOR = 1600;
const BODY_DECOR = 3200;
/** Faisceaux de la couche « nerfs » : courbes × segments par courbe. */
const NERVE_CURVES = 300;
const NERVE_SEG = 8;
const ORIGIN: Vec3 = [0, 0, 0];

/* ---------- transformation propre à une forme (miroir du shader) ---------- */

/** Paramètres de transformation d'une forme (côté shader : vec4). */
export interface ShapeXform {
  /** Angle de rotation accumulé (rad, avant facteur képlérien). */
  phase: number;
  kepler: number;
  /** Inclinaison (rad). */
  tilt: number;
  scale: number;
}

export const IDENTITY_XFORM: ShapeXform = { phase: 0, kepler: 0, tilt: 0, scale: 1 };

/**
 * Applique échelle + rotation propre + inclinaison, comme le vertex shader.
 * La rotation est une phase accumulée : changer la vitesse ne fait pas sauter la forme.
 */
export function shapeTransform(
  x: number,
  y: number,
  z: number,
  xf: ShapeXform,
  out: Vec3,
  /** Point « lentille » : tourné face à la caméra (azimut camAz) au lieu de suivre la rotation. */
  lens = 0,
  camAz = 0,
): Vec3 {
  x *= xf.scale;
  y *= xf.scale;
  z *= xf.scale;
  const r = Math.hypot(x, z) / xf.scale;
  const kep = 1.4 / Math.pow(Math.max(r, 0.4), 1.5);
  const edge = smoothstep(0.25, 0.6, r + (1 - xf.kepler));
  const spinA = xf.phase * (1 + (kep - 1) * xf.kepler) * edge;
  const a = spinA + (-camAz - spinA) * lens;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const rx = c * x - s * z;
  const rz = s * x + c * z;
  const ct = Math.cos(xf.tilt);
  const st = Math.sin(xf.tilt);
  out[0] = rx;
  out[1] = y * ct - rz * st;
  out[2] = y * st + rz * ct;
  return out;
}

/** Plan de la « Voie lactée » des ciels étoilés (incliné, pour ne pas suivre le plan des formes). */
const SKY_BAND_NORMAL: Vec3 = norm([0.35, 1, -0.5]);

/**
 * Étoile d'un ciel lointain (coquille de rayon base..base+span) : 45 % dans une bande
 * façon Voie lactée, le reste réparti sur toute la sphère.
 */
function skyPoint(rng: Rng, base: number, span: number): Vec3 {
  const [x, y, z] = inBall(rng);
  let d = norm([x || 1e-3, y, z]);
  if (rng() < 0.45) {
    const n = SKY_BAND_NORMAL;
    const k = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    const lat = gauss(rng) * 0.09;
    d = norm([d[0] - n[0] * (k - lat), d[1] - n[1] * (k - lat), d[2] - n[2] * (k - lat)]);
  }
  const r = base + rng() * span;
  return [d[0] * r, d[1] * r, d[2] * r];
}

/** Amas globulaires du halo de la galaxie (positions fixes). */
const GLOBULARS: Vec3[] = (() => {
  const r = mulberry32(0x910b);
  return Array.from({ length: 14 }, () => {
    const [x, y, z] = inBall(r);
    const d = norm([x || 1e-3, y, z]);
    const rad = 2.6 + r() * 4.6;
    return [d[0] * rad, d[1] * rad * 0.7, d[2] * rad] as Vec3;
  });
})();

/** Jets de la couronne solaire (directions fixes). */
const SUN_RAYS: Vec3[] = (() => {
  const r = mulberry32(0x5a7);
  return Array.from({ length: 18 }, () => {
    const [x, y, z] = inBall(r);
    return norm([x || 1e-3, y * 0.6, z]); // plutôt vers l'équateur
  });
})();

/** Protubérances solaires : deux pieds voisins à la surface + hauteur de l'arche. */
const SUN_LOOPS: { a: Vec3; b: Vec3; h: number }[] = (() => {
  const r = mulberry32(0x10095);
  return Array.from({ length: 9 }, () => {
    const [x, y, z] = inBall(r);
    const a = norm([x || 1e-3, y * 0.7, z]);
    const b = norm([a[0] + (r() - 0.5) * 0.7, a[1] + (r() - 0.5) * 0.5, a[2] + (r() - 0.5) * 0.7]);
    return { a, b, h: 0.25 + r() * 0.35 };
  });
})();

/* ---------- utilitaires ---------- */

const shapeArrays = (n: number): ShapeArrays =>
  Object.fromEntries(SHAPES.map((s) => [s, new Float32Array(n * 3)])) as ShapeArrays;

function makeSet(count: number): PointSet {
  return {
    count,
    pos: shapeArrays(count),
    anc: shapeArrays(count),
    area: new Int16Array(count).fill(-1),
    note: new Int32Array(count).fill(-1),
    u: new Float32Array(count),
    rand: new Float32Array(count),
    size: new Float32Array(count).fill(1),
    birth: new Float32Array(count),
    lens: new Float32Array(count),
  };
}

function put(arr: Float32Array, i: number, v: Vec3) {
  arr[i * 3] = v[0];
  arr[i * 3 + 1] = v[1];
  arr[i * 3 + 2] = v[2];
}

function get(arr: Float32Array, i: number): Vec3 {
  return [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
}

interface Cluster {
  area: number;
  sub: string | null;
  center: Vec3;
  radius: number;
  count: number;
}

/* ---------- calcul principal ---------- */

export function computeBrainLayout(
  data: BrainData,
  opts: LayoutOptions = { arms: 4, turns: 3 },
): BrainLayout {
  const rng = mulberry32(0x5eb7a1);
  const { notes, areas } = data;
  const N = notes.length;
  const areaCount = areas.length;

  /* ----- groupes (zone + sous-dossier) ----- */
  const clusterKey = (area: number, sub: string | null) => `${area}|${sub ?? ""}`;
  const clusterIndex = new Map<string, number>();
  const clusters: Cluster[] = [];
  areas.forEach((_, ai) => {
    const subCounts = new Map<string | null, number>();
    for (const n of notes) if (n.area === ai) subCounts.set(n.sub, (subCounts.get(n.sub) ?? 0) + 1);
    const ordered = [...subCounts.entries()].sort((x, y) =>
      x[0] === null ? -1 : y[0] === null ? 1 : x[0].localeCompare(y[0], "fr"),
    );
    for (const [sub, count] of ordered) {
      clusterIndex.set(clusterKey(ai, sub), clusters.length);
      clusters.push({ area: ai, sub, center: [0, 0, 0], radius: 0.22 + 0.075 * Math.sqrt(count), count });
    }
  });
  const clusterOf = (i: number) => clusterIndex.get(clusterKey(notes[i].area, notes[i].sub))!;
  const clustersOfArea: number[][] = areas.map(() => []);
  clusters.forEach((c, i) => clustersOfArea[c.area].push(i));

  // Anneau des clusters
  const weights = clusters.map((c) => c.radius * 2 + 0.25);
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  const ringRadius = Math.max(3.2, (totalWeight / (2 * Math.PI)) * 1.1);
  let acc = 0;
  clusters.forEach((c, i) => {
    const angle = Math.PI / 2 - ((acc + weights[i] / 2) / totalWeight) * Math.PI * 2;
    acc += weights[i];
    c.center = [ringRadius * Math.cos(angle), ringRadius * Math.sin(angle), (rng() - 0.5) * 0.9];
  });
  if (clusters.length === 1) clusters[0].center = [0, 0, 0];

  const pickClusterOfArea = (ai: number, r: Rng) => {
    const ids = clustersOfArea[ai];
    const total = ids.reduce((s, ci) => s + clusters[ci].count, 0) || 1;
    let pick = r() * total;
    for (const ci of ids) {
      pick -= clusters[ci].count;
      if (pick <= 0) return ci;
    }
    return ids[ids.length - 1];
  };

  /**
   * Matière d'un amas : cœur de nébuleuse dense (profil gaussien), anneau fin incliné
   * propre à chaque amas, et filaments qui le relient à l'amas voisin sur l'anneau
   * (toile cosmique).
   */
  const clusterNormals: Vec3[] = clusters.map((_, ci) => {
    const h = mulberry32(0xc105 + ci * 977);
    return norm([h() - 0.5, 1.2 + h(), h() - 0.5]);
  });
  const clusterDecor = (ci: number, r: Rng): Vec3 => {
    const c = clusters[ci];
    const pick = r();
    if (pick < 0.66 || clusters.length < 2) {
      const s = c.radius * 0.62;
      return [c.center[0] + gauss(r) * s, c.center[1] + gauss(r) * s, c.center[2] + gauss(r) * s];
    }
    if (pick < 0.84) {
      const nrm = clusterNormals[ci];
      const ref: Vec3 = Math.abs(nrm[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm(cross(nrm, ref));
      const v = cross(nrm, u);
      const a = r() * Math.PI * 2;
      const rad = c.radius * (1.55 + gauss(r) * 0.05);
      return [
        c.center[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * rad + nrm[0] * gauss(r) * 0.02,
        c.center[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * rad + nrm[1] * gauss(r) * 0.02,
        c.center[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * rad + nrm[2] * gauss(r) * 0.02,
      ];
    }
    const next = clusters[(ci + 1) % clusters.length];
    const t = r();
    const bow = Math.sin(t * Math.PI) * 0.35; // filament légèrement bombé vers l'extérieur
    const mid: Vec3 = [
      c.center[0] + (next.center[0] - c.center[0]) * t,
      c.center[1] + (next.center[1] - c.center[1]) * t,
      c.center[2] + (next.center[2] - c.center[2]) * t,
    ];
    const out = norm([mid[0], mid[1], 0]);
    const w = 0.06 + 0.05 * Math.sin(t * Math.PI);
    return [mid[0] + out[0] * bow + gauss(r) * w, mid[1] + out[1] * bow + gauss(r) * w, mid[2] + gauss(r) * w];
  };

  const noteRng = notes.map((n) => mulberry32(hashString(n.path)));
  const noteSet = makeSet(N);
  notes.forEach((n, i) => {
    noteSet.area[i] = n.area;
    noteSet.note[i] = i;
    noteSet.u[i] = n.t;
    noteSet.birth[i] = n.t;
    noteSet.rand[i] = noteRng[i]();
    noteSet.size[i] = 1.5 + Math.min(2, Math.log2(1 + n.degree) * 0.45);
  });

  /* ----- poids des zones (disque du trou noir) et fiches par zone ----- */
  const extra = Math.max(1, N * 0.03);
  const areaWeights = areas.map((a) => a.count + extra);
  const sumAreaWeights = areaWeights.reduce((s, w) => s + w, 0) || 1;
  const notesByArea: number[][] = areas.map(() => []);
  for (const n of notes) notesByArea[n.area].push(n.index);

  /* =========================================================
   * GROUPES EFFECTIFS (Galaxie, Arbre, Système solaire)
   * Beaucoup de vaults ont un dossier « enveloppe » qui contient
   * presque tout (ex. MAIN/Vault/Vault/...). On part des zones et on
   * éclate le plus gros groupe en ses sous-dossiers (+ ses fiches
   * directes) tant qu'il pèse trop lourd : on retrouve la vraie
   * structure du vault, quelle que soit sa profondeur.
   * ========================================================= */
  const folders = data.folders;
  const tops = folders.filter((f) => f.parent === -1);
  interface Group {
    folder: number;
    /** true = seulement les fiches posées directement dans le dossier (il a été éclaté). */
    own: boolean;
    area: number;
    count: number;
  }
  const groups: Group[] = [];
  /** Dossiers « enveloppes » éclatés : ils restent au cœur de la forme. */
  const splitFolders = new Set<number>();
  {
    const TARGET_GROUPS = 7;
    const MAX_GROUPS = 14;
    /** Au-delà, un groupe est toujours éclaté (dossier enveloppe), même s'il y a déjà beaucoup de groupes. */
    const HARD_MAX_GROUPS = 40;
    const list: Group[] = tops.map((f) => ({ folder: f.index, own: false, area: f.area, count: f.total }));
    for (let guard = 0; guard < 400; guard++) {
      const live = list.filter((g) => g.count > 0);
      let big: Group | null = null;
      for (const g of live) if (!g.own && folders[g.folder].children.length && (!big || g.count > big.count)) big = g;
      if (!big) break;
      if (live.length >= TARGET_GROUPS && big.count <= 0.4 * Math.max(1, N)) break;
      const f = folders[big.folder];
      const giant = big.count > 0.4 * Math.max(1, N);
      const next = live.length - 1 + f.children.length + (f.notes.length ? 1 : 0);
      if (next > (giant ? HARD_MAX_GROUPS : MAX_GROUPS) && live.length >= 3) break;
      splitFolders.add(big.folder);
      const repl: Group[] = f.children.map((c) => ({ folder: c, own: false, area: folders[c].area, count: folders[c].total }));
      if (f.notes.length) repl.push({ folder: big.folder, own: true, area: f.area, count: f.notes.length });
      list.splice(list.indexOf(big), 1, ...repl);
    }
    groups.push(...list.filter((g) => g.count > 0));
  }
  /** Groupe de chaque fiche (-1 : fiche posée dans MAIN). */
  const groupOfNote = new Int32Array(N).fill(-1);
  {
    const subOf = new Map<number, number>();
    const ownOf = new Map<number, number>();
    groups.forEach((g, gi) => (g.own ? ownOf : subOf).set(g.folder, gi));
    notes.forEach((n, i) => {
      if (n.folder < 0) return;
      const own = ownOf.get(n.folder);
      if (own !== undefined) {
        groupOfNote[i] = own;
        return;
      }
      for (let f = n.folder; f >= 0; f = folders[f].parent) {
        const g = subOf.get(f);
        if (g !== undefined) {
          groupOfNote[i] = g;
          return;
        }
      }
    });
  }
  /** Groupes de chaque zone (la matière de décor est rattachée à une zone). */
  const groupsOfArea: number[][] = areas.map(() => []);
  groups.forEach((g, gi) => {
    if (g.area >= 0 && g.area < areaCount) groupsOfArea[g.area].push(gi);
  });
  const pickGroupOfArea = (ai: number, r: Rng): number => {
    const ids = ai >= 0 ? (groupsOfArea[ai] ?? []) : [];
    if (!ids.length) return -1;
    const total = ids.reduce((s, gi) => s + groups[gi].count, 0);
    let x = r() * total;
    for (const gi of ids) {
      x -= groups[gi].count;
      if (x <= 0) return gi;
    }
    return ids[ids.length - 1];
  };
  /** Fiches de chaque groupe, classées par chemin (sous-dossiers côte à côte) puis par date. */
  const notesOfGroup: number[][] = groups.map(() => []);
  notes.forEach((_, i) => {
    if (groupOfNote[i] >= 0) notesOfGroup[groupOfNote[i]].push(i);
  });
  for (const ids of notesOfGroup) {
    ids.sort((a, b) => notes[a].relPath.localeCompare(notes[b].relPath, "fr") || notes[a].time - notes[b].time || a - b);
  }
  /**
   * Ancre « adoucie » : dans ces formes, l'Écartement (Spread) agrandit la structure
   * sans la dissoudre (moitié de l'effet habituel).
   */
  const softAnchor = (p: Vec3, a: Vec3, k = 0.5): Vec3 => [p[0] + (a[0] - p[0]) * k, p[1] + (a[1] - p[1]) * k, p[2] + (a[2] - p[2]) * k];

  /**
   * Régions de fiches communes aux formes « atlas » (Brain, Constellation) :
   * un groupe effectif chacune, + les fiches posées directement dans MAIN.
   */
  const regions: { ids: number[]; area: number }[] = groups.map((g, gi) => ({ ids: notesOfGroup[gi], area: g.area }));
  {
    const rootIds = notes.filter((n) => groupOfNote[n.index] < 0).map((n) => n.index);
    if (rootIds.length) regions.push({ ids: rootIds, area: notes[rootIds[0]].area });
  }
  const regionsOfArea: number[][] = areas.map(() => []);
  regions.forEach((r, k) => {
    if (r.area >= 0 && r.area < areaCount) regionsOfArea[r.area].push(k);
  });
  const pickRegionOfArea = (ai: number, r: Rng): number => {
    const ids = ai >= 0 ? (regionsOfArea[ai] ?? []) : [];
    if (!ids.length) return -1;
    const total = ids.reduce((s, k) => s + regions[k].ids.length, 0);
    let x = r() * total;
    for (const k of ids) {
      x -= regions[k].ids.length;
      if (x <= 0) return k;
    }
    return ids[ids.length - 1];
  };

  /* =========================================================
   * BRAIN : un vrai cerveau, lu comme un ATLAS CÉRÉBRAL.
   * Chaque groupe de fiches occupe une aire compacte du cortex
   * (comme les aires de Brodmann) : ses fiches sont posées sur les
   * circonvolutions de cette aire, la matière grise l'entoure.
   * MAIN est au thalamus, au cœur du cerveau.
   * ========================================================= */
  const brain = makeSet(BRAIN_DECOR);
  {
    const w = regions.map((r) => r.ids.length + extra);
    const sumW = w.reduce((s, x) => s + x, 0) || 1;
    const decorOf = regions.map((_, k) => Math.floor((BRAIN_DECOR * w[k]) / sumW));
    let left = BRAIN_DECOR - decorOf.reduce((s, x) => s + x, 0);
    for (let k = 0; left > 0 && regions.length > 0; k = (k + 1) % regions.length, left--) decorOf[k]++;
    const total = BRAIN_DECOR + regions.reduce((s, r) => s + r.ids.length, 0);
    const samples: { p: Vec3; key: number }[] = [];
    for (let i = 0; i < total; i++) {
      const { p } = sampleCortex(rng);
      samples.push({ p, key: atlasKey(p) });
    }
    samples.sort((a, b) => a.key - b.key);
    let cursor = 0;
    let decor = 0;
    const putDecor = (p: Vec3, area: number) => {
      put(brain.pos.brain, decor, p);
      put(brain.anc.brain, decor, p);
      brain.area[decor] = area;
      brain.u[decor] = rng();
      brain.rand[decor] = rng();
      brain.birth[decor] = rng();
      brain.size[decor] = 0.45 + rng() * 0.4;
      decor++;
    };
    regions.forEach((r, k) => {
      const chunk = samples.slice(cursor, cursor + r.ids.length + decorOf[k]);
      cursor += chunk.length;
      const center = mean(chunk.map((s) => s.p));
      shuffle(chunk, rng);
      r.ids.forEach((i, j) => {
        put(noteSet.pos.brain, i, chunk[j].p);
        put(noteSet.anc.brain, i, softAnchor(chunk[j].p, center));
      });
      for (let j = r.ids.length; j < chunk.length; j++) putDecor(chunk[j].p, r.area);
    });
    while (decor < BRAIN_DECOR) putDecor(samples[cursor++ % samples.length].p, -1); // vault vide
  }

  /* =========================================================
   * CLUSTERS : un amas par sous-dossier, en anneau
   * ========================================================= */
  notes.forEach((_, i) => {
    const c = clusters[clusterOf(i)];
    put(noteSet.pos.clusters, i, add(c.center, inBall(noteRng[i]), c.radius * 0.9));
    put(noteSet.anc.clusters, i, c.center);
  });
  for (let k = 0; k < brain.count; k++) {
    const ai = brain.area[k];
    if (ai >= 0 && clustersOfArea[ai]?.length) {
      const ci = pickClusterOfArea(ai, rng);
      put(brain.pos.clusters, k, clusterDecor(ci, rng));
      put(brain.anc.clusters, k, clusters[ci].center);
    } else {
      const p = add(ORIGIN, inBall(rng), 3);
      put(brain.pos.clusters, k, p);
      put(brain.anc.clusters, k, p);
    }
  }

  /* =========================================================
   * BLACK HOLE (Gargantua) : ombre noire + anneau de photons,
   * disque d'accrétion fait d'anneaux concentriques (un groupe
   * d'anneaux par zone), et deux arches de lentille gravitationnelle
   * (image du disque courbée au-dessus et en dessous de l'ombre).
   * Les arches sont des points « lens » : le shader les tourne
   * toujours face à la caméra, comme une vraie lentille.
   * ========================================================= */
  const BH_INNER = 1.7;
  const BH_OUTER = 6.2;
  const bands: [number, number][] = [];
  {
    let r = BH_INNER;
    const span = BH_OUTER - BH_INNER;
    areas.forEach((_, ai) => {
      const w = (areaWeights[ai] / sumAreaWeights) * span;
      bands.push([r, r + w]);
      r += w;
    });
  }
  // Anneaux concentriques : le rayon est attiré vers des anneaux fins (plus il y a de fiches, plus il y en a)
  const BH_RINGS = Math.round(18 + Math.min(14, Math.sqrt(N) * 0.3));
  const bhRing = (r: number, rr: Rng) => {
    const t = (r - BH_INNER) / (BH_OUTER - BH_INNER);
    const snapped = BH_INNER + (Math.round(t * BH_RINGS) / BH_RINGS) * (BH_OUTER - BH_INNER);
    // anneaux plus fins et plus nets, avec de vrais espaces sombres entre eux
    return snapped + (r - snapped) * 0.2 + gauss(rr) * 0.012;
  };
  const diskPoint = (r: number, rr: Rng): Vec3 => {
    const th = rr() * Math.PI * 2;
    // disque très mince près de l'ombre, qui s'évase doucement vers l'extérieur
    return [r * Math.cos(th), gauss(rr) * (0.008 + 0.012 * (r - BH_INNER)) * r * 0.5, r * Math.sin(th)];
  };
  /** Image « lentillée » du disque au rayon r, dans le plan face caméra (XY). */
  const archPoint = (r: number, rr: Rng, upper: boolean): Vec3 => {
    const t = Math.min(1, Math.max(0, (r - BH_INNER) / (BH_OUTER - BH_INNER)));
    // bande fine et brillante près de l'ombre, qui s'élargit doucement vers l'extérieur
    const R = upper ? 1.24 + Math.pow(t, 1.4) * 1.35 : 1.12 + Math.pow(t, 1.4) * 0.45;
    // demi-cercle : les extrémités rejoignent le disque à gauche et à droite
    const th = (upper ? 0 : Math.PI) + Math.PI * rr();
    const thickness = 1 + gauss(rr) * 0.025;
    return [R * Math.cos(th) * thickness, R * Math.sin(th) * (upper ? 0.94 : 0.78) * thickness, gauss(rr) * 0.02];
  };
  notes.forEach((n, i) => {
    const [r0, r1] = bands[n.area];
    const rr = noteRng[i];
    const r = bhRing(r0 + (r1 - r0) * rr(), rr);
    const onArch = rr() < 0.18; // une partie des fiches dessine les arches
    if (onArch) {
      put(noteSet.pos.blackhole, i, archPoint(r, rr, rr() < 0.78));
      noteSet.lens[i] = 1;
    } else {
      put(noteSet.pos.blackhole, i, diskPoint(r, rr));
    }
    put(noteSet.anc.blackhole, i, ORIGIN);
  });
  for (let k = 0; k < brain.count; k++) {
    const ai = brain.area[k];
    let r: number;
    if (ai >= 0) {
      const [r0, r1] = bands[ai];
      r = r0 + (r1 - r0) * rng();
    } else {
      r = BH_INNER + (BH_OUTER - BH_INNER) * Math.pow(rng(), 1.6);
    }
    r = bhRing(r, rng);
    const pick = rng();
    if (pick < 0.27) {
      put(brain.pos.blackhole, k, archPoint(r, rng, true));
      brain.lens[k] = 1;
    } else if (pick < 0.36) {
      put(brain.pos.blackhole, k, archPoint(r, rng, false));
      brain.lens[k] = 1;
    } else {
      put(brain.pos.blackhole, k, diskPoint(r, rng));
    }
    put(brain.anc.blackhole, k, ORIGIN);
  }

  /* =========================================================
   * GALAXY : galaxie spirale symétrique. MAIN = le noyau.
   * Chaque bras part du bulbe et s'enroule jusqu'au bord ; les
   * groupes sont répartis entre les bras pour les équilibrer, et
   * chaque groupe occupe un tronçon continu de son bras.
   * Les fiches DESSINENT les bras : on lit la spirale d'un coup d'œil.
   * ========================================================= */
  const ARMS = Math.max(2, Math.min(6, Math.round(opts.arms)));
  const R0 = 0.75;
  const RMAX = 6.2;
  const PITCH = 0.32;
  /** s = 0 au départ du bras (bord du bulbe), 1 au bout. */
  const armPoint = (arm: number, s: number): Vec3 => {
    const r = R0 + s * (RMAX - R0);
    const th = (arm / ARMS) * Math.PI * 2 + Math.log(r / R0) / PITCH;
    return [r * Math.cos(th), 0, r * Math.sin(th)];
  };
  /** Direction perpendiculaire au bras (dans le disque), pour l'épaisseur. */
  const armNormal = (arm: number, s: number): Vec3 => {
    const a = armPoint(arm, Math.max(0, s - 0.01));
    const b = armPoint(arm, Math.min(1, s + 0.01));
    const t = norm([b[0] - a[0], 0, b[2] - a[2]]);
    return [-t[2], 0, t[0]];
  };
  const armWidth = (s: number) => 0.08 + 0.2 * s;
  const onArm = (arm: number, s: number, across: number, up: number): Vec3 => {
    const p = armPoint(arm, s);
    const n = armNormal(arm, s);
    return [p[0] + n[0] * across, up, p[2] + n[2] * across];
  };
  // Groupes → bras (les plus gros d'abord, sur le bras le moins chargé), puis tronçons
  const armOfGroup: number[] = [];
  const segOfGroup: [number, number][] = [];
  {
    const W = groups.map((g) => g.count + Math.max(1, N * 0.02));
    const load = new Array(ARMS).fill(0);
    const perArm: number[][] = Array.from({ length: ARMS }, () => []);
    const order = groups.map((_, gi) => gi).sort((a, b) => W[b] - W[a] || a - b);
    for (const gi of order) {
      let best = 0;
      for (let k = 1; k < ARMS; k++) if (load[k] < load[best]) best = k;
      armOfGroup[gi] = best;
      perArm[best].push(gi);
      load[best] += W[gi];
    }
    // Chaque bras est rempli sur toute sa longueur : spirale symétrique
    for (const list of perArm) {
      list.sort((a, b) => a - b);
      const total = list.reduce((s, gi) => s + W[gi], 0) || 1;
      let s = 0.04;
      for (const gi of list) {
        const w = (W[gi] / total) * 0.94;
        segOfGroup[gi] = [s, s + w];
        s += w;
      }
    }
  }
  groups.forEach((_, gi) => {
    const ids = notesOfGroup[gi];
    const [s0, s1] = segOfGroup[gi];
    ids.forEach((i, rank) => {
      const rr = noteRng[i];
      const s = s0 + ((rank + 0.5) / ids.length) * (s1 - s0);
      const p = onArm(armOfGroup[gi], s, gauss(rr) * armWidth(s) * 0.55, gauss(rr) * 0.03);
      put(noteSet.pos.galaxy, i, p);
      put(noteSet.anc.galaxy, i, softAnchor(p, armPoint(armOfGroup[gi], s)));
    });
  });
  notes.forEach((n, i) => {
    if (n.folder >= 0) return;
    // Fiches posées dans MAIN : un anneau serré autour du noyau
    const rr = noteRng[i];
    const a = rr() * Math.PI * 2;
    const r = 0.45 + rr() * 0.2;
    const p: Vec3 = [r * Math.cos(a), gauss(rr) * 0.04, r * Math.sin(a)];
    put(noteSet.pos.galaxy, i, p);
    put(noteSet.anc.galaxy, i, softAnchor(p, ORIGIN));
  });
  for (let k = 0; k < brain.count; k++) {
    const gi = pickGroupOfArea(brain.area[k], rng);
    let p: Vec3;
    const pick = rng();
    if (pick < 0.2) {
      // Bulbe : profil exponentiel (très dense au centre), aplati
      const [x, y, z] = inBall(rng);
      const l = Math.hypot(x, y, z) || 1;
      const r = Math.min(1.5, -Math.log(1 - rng() * 0.995) * 0.3);
      p = [(x / l) * r, (y / l) * r * 0.55, (z / l) * r];
    } else if (pick < 0.28) {
      // Disque diffus très léger entre les bras
      const r = R0 + Math.min(5.4, -Math.log(1 - rng() * 0.99) * 1.6);
      const a = rng() * Math.PI * 2;
      p = [r * Math.cos(a), gauss(rng) * 0.04, r * Math.sin(a)];
    } else if (pick < 0.42 || gi < 0) {
      // Poussière sur tous les bras : la spirale reste complète même avec peu de dossiers
      const arm = Math.floor(rng() * ARMS);
      const s = rng();
      p = onArm(arm, s, gauss(rng) * armWidth(s), gauss(rng) * (0.03 + s * 0.04));
    } else {
      const [s0, s1] = segOfGroup[gi];
      const arm = armOfGroup[gi];
      const s = s0 + (s1 - s0) * rng();
      const w = armWidth(s);
      if (rng() < 0.14) {
        // Nébuleuses / amas jeunes : petits nœuds serrés sur le bord du bras
        const knot = (Math.floor(s * 26) + 0.5) / 26;
        const side = (Math.floor(knot * 97) % 2 === 0 ? 1 : -1) * w * 0.6;
        p = onArm(arm, knot, side + gauss(rng) * 0.05, gauss(rng) * 0.025);
      } else {
        p = onArm(arm, s, gauss(rng) * w, gauss(rng) * (0.03 + s * 0.04));
      }
    }
    put(brain.pos.galaxy, k, p);
    put(brain.anc.galaxy, k, p); // le décor ne bouge pas avec l'Écartement : il reste aligné sur les bras
  }

  /* =========================================================
   * DNA : double hélice, fiches classées par date
   * ========================================================= */
  const DNA_H = 10;
  const DNA_R = 1.5;
  const DNA_W = (Math.PI * 2 * Math.max(0.5, opts.turns)) / DNA_H;
  // Les deux brins ne sont pas diamétralement opposés : grand sillon / petit sillon, comme le vrai ADN
  const DNA_GROOVE = Math.PI * 0.8;
  const strand = (y: number, side: number): Vec3 => [
    DNA_R * Math.cos(y * DNA_W + side * DNA_GROOVE),
    y,
    DNA_R * Math.sin(y * DNA_W + side * DNA_GROOVE),
  ];
  /** Paires de bases : ~10 par tour d'hélice. */
  const DNA_RUNGS = Math.max(10, Math.round(10.5 * Math.max(0.5, opts.turns)));
  const rungY = (k: number) => -DNA_H / 2 + ((k + 0.5) / DNA_RUNGS) * DNA_H;
  const byTime = [...notes].sort((a, b) => a.time - b.time || a.path.localeCompare(b.path));
  // Beaucoup de fiches : elles s'enroulent en tube autour du brin (angle d'or) au lieu de s'empiler
  const dnaTube = 0.04 + 0.32 * Math.min(1, N / 900);
  const goldenA = Math.PI * (3 - Math.sqrt(5));
  byTime.forEach((n, rank) => {
    const y = -DNA_H / 2 + (N > 1 ? (rank / (N - 1)) * DNA_H : DNA_H / 2);
    const side = rank % 2;
    const p = strand(y, side);
    const rr = noteRng[n.index];
    // repère local du brin : radial (vers l'extérieur) et vertical
    const ang = y * DNA_W + side * DNA_GROOVE;
    const a = goldenA * rank;
    const tr = dnaTube * Math.sqrt(0.35 + 0.65 * rr());
    const radial = Math.cos(a) * tr;
    put(noteSet.pos.dna, n.index, [p[0] + Math.cos(ang) * radial, p[1] + Math.sin(a) * tr, p[2] + Math.sin(ang) * radial]);
    put(noteSet.anc.dna, n.index, [0, y, 0]);
  });
  for (let k = 0; k < brain.count; k++) {
    const side = rng() < 0.5 ? 0 : 1;
    let y: number;
    let w: number;
    if (rng() < 0.6) {
      // Squelette sucre-phosphate : une perle par paire de bases, sur chaque brin
      y = rungY(Math.floor(rng() * DNA_RUNGS)) + gauss(rng) * 0.03;
      w = 0.055;
    } else {
      // Gaine du brin, continue entre les perles
      y = -DNA_H / 2 - 0.3 + rng() * (DNA_H + 0.6);
      w = 0.11;
    }
    const p = strand(y, side);
    put(brain.pos.dna, k, [p[0] + gauss(rng) * w, y + gauss(rng) * w * 0.4, p[2] + gauss(rng) * w]);
    put(brain.anc.dna, k, [0, y, 0]);
  }

  /* =========================================================
   * CONSTELLATION : une voûte céleste, comme une carte du ciel.
   * Chaque groupe est une constellation (sa région du ciel), ses
   * fiches sont les étoiles (les plus liées brillent le plus) et ses
   * étoiles principales sont reliées par des traits. Un quadrillage
   * céleste discret et des nébuleuses habillent la voûte ; MAIN est
   * l'observateur, au centre.
   * ========================================================= */
  const SPH_R = 4.2;
  /** Traits des constellations (dessinés par la couche « nerfs »). */
  const constLines: [Vec3, Vec3][] = [];
  const sky = regions.map(() => ({ c: [0, 1, 0] as Vec3, e1: [1, 0, 0] as Vec3, e2: [0, 0, 1] as Vec3, a: 0.3 }));
  {
    const K = regions.length;
    // Taille angulaire de chaque constellation, réduite si le ciel est trop chargé
    let ang = regions.map((r) => 0.16 + 0.045 * Math.sqrt(r.ids.length));
    const cover = ang.reduce((s, a) => s + Math.PI * a * a, 0) / (4 * Math.PI);
    if (cover > 0.42) ang = ang.map((a) => a * Math.sqrt(0.42 / cover));
    const onSky = (c: Vec3, e1: Vec3, e2: Vec3, x: number, y: number, r = SPH_R): Vec3 => {
      const d = norm([c[0] + e1[0] * x + e2[0] * y, c[1] + e1[1] * x + e2[1] * y, c[2] + e1[2] * x + e2[2] * y]);
      return [d[0] * r, d[1] * r, d[2] * r];
    };
    regions.forEach((r, k) => {
      // Centres répartis régulièrement sur la voûte (spirale de Fibonacci)
      const yy = K === 1 ? 0.3 : (1 - (2 * (k + 0.5)) / K) * 0.88;
      const rad = Math.sqrt(1 - yy * yy);
      const th = 2.399963 * k + 0.7;
      const c = norm([rad * Math.cos(th), yy, rad * Math.sin(th)]);
      const ref: Vec3 = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e1 = norm(cross(c, ref));
      const e2 = cross(c, e1);
      const A = ang[k];
      sky[k] = { c, e1, e2, a: A };
      const center: Vec3 = [c[0] * SPH_R, c[1] * SPH_R, c[2] * SPH_R];
      for (const i of r.ids) {
        const rr = noteRng[i];
        const a = rr() * Math.PI * 2;
        const d = A * Math.pow(rr(), 0.6);
        const p = onSky(c, e1, e2, Math.cos(a) * d, Math.sin(a) * d, SPH_R * (1 + gauss(rr) * 0.008));
        put(noteSet.pos.sphere, i, p);
        put(noteSet.anc.sphere, i, softAnchor(p, center));
      }
      // Traits : arbre couvrant minimal entre les étoiles les plus brillantes (les plus liées)
      const bright = [...r.ids].sort((a, b) => notes[b].degree - notes[a].degree || a - b).slice(0, 9);
      const pos = bright.map((i) => get(noteSet.pos.sphere, i));
      const linked = [0];
      const best = pos.map((p) => dist3(p, pos[0]));
      const from = pos.map(() => 0);
      while (linked.length < pos.length) {
        let j = -1;
        for (let q = 0; q < pos.length; q++) if (!linked.includes(q) && (j < 0 || best[q] < best[j])) j = q;
        constLines.push([pos[from[j]], pos[j]]);
        linked.push(j);
        for (let q = 0; q < pos.length; q++) {
          const dd = dist3(pos[q], pos[j]);
          if (!linked.includes(q) && dd < best[q]) {
            best[q] = dd;
            from[q] = j;
          }
        }
      }
    });
    for (let k = 0; k < brain.count; k++) {
      const ri = pickRegionOfArea(brain.area[k], rng);
      const pick = rng();
      let p: Vec3;
      if (ri >= 0 && pick < 0.5) {
        // Nébuleuse derrière la constellation
        const s = sky[ri];
        p = onSky(s.c, s.e1, s.e2, gauss(rng) * s.a * 0.75, gauss(rng) * s.a * 0.75, SPH_R * (1.03 + Math.abs(gauss(rng)) * 0.02));
      } else if (pick < 0.9) {
        // Quadrillage céleste : méridiens tous les 30°, parallèles à ±30° et ±60°, en pointillés
        const R = SPH_R * 1.07;
        let lat: number;
        let lon: number;
        if (rng() < 0.55) {
          lon = Math.floor(rng() * 12) * (Math.PI / 6);
          lat = (rng() * 2 - 1) * (Math.PI / 2) * 0.97;
        } else {
          lat =[-Math.PI / 3, -Math.PI / 6, Math.PI / 6, Math.PI / 3][Math.floor(rng() * 4)];
          lon = rng() * Math.PI * 2;
        }
        p = [R * Math.cos(lat) * Math.cos(lon), R * Math.sin(lat), R * Math.cos(lat) * Math.sin(lon)];
      } else {
        // Écliptique : grand cercle incliné de 23°
        const a = rng() * Math.PI * 2;
        const t = (23 * Math.PI) / 180;
        const R = SPH_R * 1.07;
        const x = R * Math.cos(a);
        const z = R * Math.sin(a);
        p = [x, z * Math.sin(t), z * Math.cos(t)];
      }
      put(brain.pos.sphere, k, p);
      put(brain.anc.sphere, k, p);
    }
  }

  /* ----- Tesseract, Orbitales, Vortex, Tore ----- */
  placeExtraNotesAndMatter({ notes, regions, noteRng, rng, noteSet, brain, pickRegionOfArea, softAnchor });

  /* =========================================================
   * ARBRE : MAIN = la souche. Les dossiers « enveloppes » forment
   * le tronc ; les groupes sont les branches maîtresses, en éventail
   * depuis le haut du tronc (un secteur proportionnel à leur taille),
   * et leurs sous-dossiers se partagent ce secteur, et ainsi de suite.
   * Les branches ne se croisent jamais ; les fiches sont les feuilles,
   * en bouquet au bout de leur rameau.
   * Réglage « Ouverture des branches » = largeur de l'éventail.
   * ========================================================= */
  const rngT = mulberry32(0x7ee5);
  const treeFolderPos: Vec3[] = folders.map(() => [...TREE_TOP] as Vec3);
  const treeFolderBase: Vec3[] = folders.map(() => [...TREE_TOP] as Vec3);
  const treeFolderDir: Vec3[] = folders.map(() => [0, 1, 0]);
  const fan = (Math.min(88, Math.max(45, (opts.branch ?? 42) * 1.75)) * Math.PI) / 180;
  const treeWeight = (fi: number) => Math.sqrt(folders[fi].total + 1);
  const leafR = (count: number) => 0.2 + 0.045 * Math.sqrt(count);

  const placeSector = (fi: number, a0: number, a1: number, origin: Vec3, depth: number) => {
    const f = folders[fi];
    const mid = (a0 + a1) / 2;
    const len = 2.5 * Math.pow(0.68, depth - 1) * (0.85 + 0.07 * Math.log2(1 + f.total));
    // un peu de profondeur (axe Z) pour que la couronne ait du volume sans masquer la structure
    const h = mulberry32(hashString(f.path));
    const zj = (h() - 0.5) * 0.9 * Math.pow(0.8, depth - 1);
    const dir = norm([Math.sin(mid), Math.cos(mid), zj]);
    const tip = add(origin, dir, len);
    treeFolderBase[fi] = origin;
    treeFolderPos[fi] = tip;
    treeFolderDir[fi] = dir;
    const kids = f.children;
    if (!kids.length) return;
    // Les rameaux se partagent le secteur du parent (jamais plus étroit que ±20°)
    const half = Math.max((a1 - a0) / 2, 0.35);
    const total = kids.reduce((s, c) => s + treeWeight(c), 0) || 1;
    let acc = mid - half;
    for (const c of kids) {
      const w = (treeWeight(c) / total) * half * 2;
      placeSector(c, acc, acc + w, tip, depth + 1);
      acc += w;
    }
  };
  // Dossiers enveloppes : ils montent le long du tronc (MAIN en bas, le plus profond en haut)
  {
    const wraps = [...splitFolders].sort((a, b) => folders[a].depth - folders[b].depth);
    wraps.forEach((fi, k) => {
      const y = TREE_BASE[1] + (TREE_TOP[1] - TREE_BASE[1]) * ((k + 1) / (wraps.length + 1));
      treeFolderPos[fi] = [0, y, 0];
      treeFolderBase[fi] = [0, y, 0];
    });
  }
  // Groupes : branches maîtresses
  const treeGroupTip: Vec3[] = groups.map(() => [...TREE_TOP] as Vec3);
  const treeGroupBase: Vec3[] = groups.map(() => [...TREE_TOP] as Vec3);
  const treeGroupDir: Vec3[] = groups.map(() => [0, 1, 0]);
  {
    const gw = (g: Group) => Math.sqrt(g.count + 1);
    const total = groups.reduce((s, g) => s + gw(g), 0) || 1;
    let acc = -fan;
    groups.forEach((g, gi) => {
      const w = (gw(g) / total) * fan * 2;
      if (!g.own) {
        placeSector(g.folder, acc, acc + w, TREE_TOP, 1);
        treeGroupTip[gi] = treeFolderPos[g.folder];
        treeGroupBase[gi] = treeFolderBase[g.folder];
        treeGroupDir[gi] = treeFolderDir[g.folder];
      } else {
        // Fiches directes d'un dossier enveloppe : une branche à elles
        const mid = acc + w / 2;
        const dir = norm([Math.sin(mid), Math.cos(mid), 0]);
        treeGroupDir[gi] = dir;
        treeGroupTip[gi] = add(TREE_TOP, dir, 2.5 * (0.85 + 0.07 * Math.log2(1 + g.count)));
      }
      acc += w;
    });
  }
  notes.forEach((n, i) => {
    const rr = noteRng[i];
    const gi = groupOfNote[i];
    let p: Vec3;
    let anchor: Vec3 = TREE_TOP;
    if (n.folder < 0 || gi < 0) {
      p = add(TREE_TOP, inBall(rr), 0.5);
    } else {
      const own = groups[gi].own;
      const tip = own ? treeGroupTip[gi] : treeFolderPos[n.folder];
      const base = own ? treeGroupBase[gi] : treeFolderBase[n.folder];
      const d = own ? treeGroupDir[gi] : treeFolderDir[n.folder];
      const R = leafR(own ? groups[gi].count : folders[n.folder].notes.length);
      anchor = tip;
      const b = inBall(rr);
      if (rr() < 0.3) {
        // feuilles le long de la fin du rameau
        const t = 0.55 + rr() * 0.4;
        p = [
          base[0] + (tip[0] - base[0]) * t + b[0] * R * 0.6,
          base[1] + (tip[1] - base[1]) * t + b[1] * R * 0.6 + 0.06,
          base[2] + (tip[2] - base[2]) * t + b[2] * R * 0.6,
        ];
      } else {
        // bouquet de feuilles au bout du rameau
        p = [tip[0] + d[0] * R * 0.45 + b[0] * R, tip[1] + d[1] * R * 0.45 + b[1] * R * 0.85, tip[2] + d[2] * R * 0.45 + b[2] * R];
      }
    }
    put(noteSet.pos.tree, i, p);
    put(noteSet.anc.tree, i, softAnchor(p, anchor));
  });
  // Bois des branches : un segment par dossier placé (de sa base à son bout) + branches des fiches directes
  // `cum` : poids cumulé (longueur × épaisseur) pour répartir les points selon la taille de la branche
  type Branch = { a: Vec3; b: Vec3; w: number; cum: number };
  const branchesOfArea: Branch[][] = areas.map(() => []);
  const pushBranch = (area: number, a: Vec3, b: Vec3, depth: number) => {
    if (area < 0 || area >= areaCount) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (len < 1e-3) return;
    const w = Math.max(0.022, 0.075 / Math.max(1, depth));
    const list = branchesOfArea[area];
    const prev = list.length ? list[list.length - 1].cum : 0;
    list.push({ a, b, w, cum: prev + len * (0.5 + w * 10) });
  };
  {
    // profondeur relative à la branche maîtresse (pour l'épaisseur)
    const rel = new Int16Array(folders.length).fill(0);
    const mark = (fi: number, d: number) => {
      rel[fi] = d;
      for (const c of folders[fi].children) mark(c, d + 1);
    };
    groups.forEach((g) => {
      if (!g.own) mark(g.folder, 1);
    });
    folders.forEach((f, fi) => {
      if (!splitFolders.has(fi)) pushBranch(f.area, treeFolderBase[fi], treeFolderPos[fi], rel[fi] || 1);
    });
    groups.forEach((g, gi) => {
      if (g.own) pushBranch(g.area, treeGroupBase[gi], treeGroupTip[gi], 1);
    });
  }
  // Toutes les branches (toutes zones), pour le bois lumineux dessiné par la couche « tronc »
  const allBranches: Branch[] = [];
  for (const list of branchesOfArea) {
    let prev = 0;
    for (const br of list) {
      const len = br.cum - prev;
      prev = br.cum;
      allBranches.push({ ...br, cum: (allBranches.length ? allBranches[allBranches.length - 1].cum : 0) + len });
    }
  }
  const branchPoint = (br: { a: Vec3; b: Vec3; w: number }, t: number, r: Rng, wScale: number): Vec3 => {
    const w = br.w * (1 - t * 0.35) * wScale;
    // légère courbure : la branche se cambre vers le haut à mi-longueur
    const lift = Math.sin(t * Math.PI) * 0.12 * Math.hypot(br.b[0] - br.a[0], br.b[2] - br.a[2]);
    return [
      br.a[0] + (br.b[0] - br.a[0]) * t + gauss(r) * w,
      br.a[1] + (br.b[1] - br.a[1]) * t + lift + gauss(r) * w,
      br.a[2] + (br.b[2] - br.a[2]) * t + gauss(r) * w,
    ];
  };
  const pickBranch = (list: { cum: number }[], r: number) => {
    const x = r * list[list.length - 1].cum;
    let i = 0;
    while (i < list.length - 1 && list[i].cum < x) i++;
    return i;
  };
  for (let k = 0; k < brain.count; k++) {
    // Feuillage : autour des feuilles de la zone (80 %), le reste = halo doux autour des branches
    const ai = brain.area[k];
    const ids = ai >= 0 ? notesByArea[ai] : [];
    const wood = ai >= 0 ? branchesOfArea[ai] : [];
    let p: Vec3;
    if (wood.length && rngT() < 0.2) {
      p = branchPoint(wood[pickBranch(wood, rngT())], rngT(), rngT, 2.2);
    } else if (ids.length) {
      const base = get(noteSet.pos.tree, ids[Math.floor(rngT() * ids.length)]);
      p = [base[0] + gauss(rngT) * 0.22, base[1] + gauss(rngT) * 0.2 + 0.05, base[2] + gauss(rngT) * 0.22];
    } else {
      p = add(TREE_TOP, inBall(rngT), 1.2);
    }
    put(brain.pos.tree, k, p);
    put(brain.anc.tree, k, p);
  }

  /* =========================================================
   * SYSTÈME SOLAIRE : MAIN = le soleil. Chaque groupe est une
   * PLANÈTE : une sphère dont la surface est faite de ses fiches,
   * sur sa propre orbite bien séparée des autres. Ses sous-dossiers
   * sont des LUNES (petites sphères de fiches) qui tournent autour
   * d'elle sur des orbites visibles ; les dossiers plus profonds sont
   * des satellites de ces lunes. Les dossiers enveloppes sont au
   * cœur du soleil.
   * ========================================================= */
  const rngS = mulberry32(0x50a1);
  const spacing = opts.orbit ?? 1;
  const solarFolderPos: Vec3[] = folders.map(() => [0, 0, 0]);
  /** Niveau d'un dossier sous sa planète (0 = la planète, 1 = lune, 2+ = satellite). */
  const solarLevel = new Int16Array(folders.length).fill(-1);
  groups.forEach((g) => {
    if (g.own) return;
    const mark = (fi: number, d: number) => {
      solarLevel[fi] = d;
      for (const c of folders[fi].children) mark(c, d + 1);
    };
    mark(g.folder, 0);
  });
  const sizeOf = (count: number, level: number) =>
    level <= 0
      ? Math.min(0.42, 0.14 + 0.03 * Math.sqrt(count))
      : level === 1
        ? Math.min(0.16, 0.05 + 0.016 * Math.sqrt(count))
        : Math.min(0.08, 0.035 + 0.01 * Math.sqrt(count));
  const baseBodyR = folders.map((f, fi) => sizeOf(f.total, solarLevel[fi]));
  const basePlanetR = groups.map((g) => sizeOf(g.count, 0));
  let bodyR = baseBodyR;
  let planetR = basePlanetR;
  /** Échelle des systèmes (astres + écarts) : réduite si le système solaire déborde du cadre. */
  let sysK = 1;
  /** Orbites des lunes autour de chaque astre : rayons des « voies » (2 au plus, les lunes s'y partagent la place). */
  let lanesOf: number[][] = folders.map(() => []);
  const lanesFor = (kids: number) => (kids > 3 ? 2 : 1);
  /** Rayon du système complet d'un astre (astre + lunes), pour espacer les orbites. */
  const sysR = (fi: number): number => {
    const kids = folders[fi].children;
    if (!kids.length) return bodyR[fi];
    const maxKid = Math.max(...kids.map(sysR));
    const step = maxKid * 2 + 0.05 * sysK;
    return bodyR[fi] + 0.1 * sysK + maxKid + (lanesFor(kids.length) - 1) * step + maxKid;
  };
  const groupSysR = (gi: number) => (groups[gi].own ? planetR[gi] : sysR(groups[gi].folder));
  const placeMoons = (fi: number, center: Vec3) => {
    const kids = folders[fi].children;
    if (!kids.length) return;
    const maxKid = Math.max(...kids.map(sysR));
    const lanes = lanesFor(kids.length);
    const step = maxKid * 2 + 0.05 * sysK;
    const ph = rngS() * Math.PI * 2;
    for (let l = 0; l < lanes; l++) lanesOf[fi].push(bodyR[fi] + 0.1 * sysK + maxKid + l * step);
    kids.forEach((ci, j) => {
      const lane = j % lanes;
      const onLane = Math.ceil((kids.length - lane) / lanes);
      const a = ph + lane * 1.3 + (Math.floor(j / lanes) / onLane) * Math.PI * 2;
      const r = lanesOf[fi][lane];
      const p: Vec3 = [center[0] + r * Math.cos(a), center[1], center[2] + r * Math.sin(a)];
      solarFolderPos[ci] = p;
      placeMoons(ci, p);
    });
  };
  // Orbites des planètes : chaque système a sa place, sans chevauchement
  const groupPos: Vec3[] = groups.map(() => [0, 0, 0]);
  const orbitOfGroup: number[] = groups.map(() => 0);
  let orbits: number[] = [];
  let beltRaw = -1;
  const SUN_CLEAR = 1.75; // au-delà de la couronne du soleil et de la ceinture de MAIN
  const SOLAR_MAX = 8.5; // rayon maximal du système (même ordre de grandeur que les autres formes)
  // Les 10 plus gros groupes sont des planètes ; les petits dossiers sont des planètes naines
  // sur une ceinture extérieure (sinon des dizaines d'orbites se marchent dessus)
  const MAX_PLANETS = 10;
  const planetIdx: number[] = [];
  const dwarfIdx: number[] = [];
  {
    const minPlanet = Math.max(3, N * 0.02);
    const bySize = groups.map((_, gi) => gi).sort((a, b) => groups[b].count - groups[a].count || a - b);
    bySize.forEach((gi, rank) => {
      if (rank < MAX_PLANETS && (groups[gi].count >= minPlanet || rank < 3)) planetIdx.push(gi);
      else dwarfIdx.push(gi);
    });
    planetIdx.sort((a, b) => a - b); // ordre du vault
  }
  const placeGroupAt = (gi: number, pos: Vec3) => {
    groupPos[gi] = pos;
    const g = groups[gi];
    if (!g.own) {
      solarFolderPos[g.folder] = pos;
      placeMoons(g.folder, pos);
    }
  };
  const layoutOrbits = () => {
    let r = SUN_CLEAR;
    orbits = [];
    lanesOf = folders.map(() => []);
    planetIdx.forEach((gi, k) => {
      if (k === 2) {
        beltRaw = r + 0.5 * sysK; // place libre pour la ceinture d'astéroïdes
        r += 1.0 * sysK;
      }
      const s = groupSysR(gi);
      r += s + 0.4 * sysK;
      const R = r * spacing;
      orbits.push(R);
      orbitOfGroup[gi] = R;
      const th = k * 2.399963 + 0.5; // angle d'or : les planètes ne s'alignent pas
      placeGroupAt(gi, [R * Math.cos(th), 0, R * Math.sin(th)]);
      r += s;
    });
    if (dwarfIdx.length) {
      // Ceinture de planètes naines au-delà de la dernière orbite, régulièrement espacées
      const ds = Math.max(...dwarfIdx.map(groupSysR));
      r += ds + 0.45 * sysK;
      const kuiperR = r * spacing;
      dwarfIdx.forEach((gi, j) => {
        const th = (j / dwarfIdx.length) * Math.PI * 2 + 0.2;
        orbitOfGroup[gi] = kuiperR;
        placeGroupAt(gi, [kuiperR * Math.cos(th), 0, kuiperR * Math.sin(th)]);
      });
      r += ds;
    }
    return r;
  };
  {
    // 1er passage à taille normale ; si ça déborde, on réduit astres et écarts (pas le soleil) et on recommence
    const end = layoutOrbits();
    if (end > SOLAR_MAX) {
      sysK = Math.max(0.2, (SOLAR_MAX - SUN_CLEAR) / (end - SUN_CLEAR));
      bodyR = baseBodyR.map((r) => r * sysK);
      planetR = basePlanetR.map((r) => r * sysK);
      layoutOrbits();
    }
  }
  // Dossiers enveloppes : au cœur du soleil
  for (const fi of splitFolders) solarFolderPos[fi] = [0, 0, 0];
  // La plus grosse planète porte des anneaux (façon Saturne)
  const ringed = groups.length >= 2 ? groups.map((g, gi) => [g.count, gi]).sort((a, b) => b[0] - a[0])[0][1] : -1;
  /** Point d'une sphère de Fibonacci (répartition régulière de m points). */
  const fibo = (c: Vec3, R: number, j: number, m: number): Vec3 => {
    const yy = 1 - (2 * (j + 0.5)) / Math.max(1, m);
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
    const th = 2.399963 * j;
    return [c[0] + R * rad * Math.cos(th), c[1] + R * yy, c[2] + R * rad * Math.sin(th)];
  };
  {
    const ownRank = new Map<number, number>();
    groups.forEach((g, gi) => {
      if (g.own) notesOfGroup[gi].forEach((i, j) => ownRank.set(i, j));
    });
    notes.forEach((n, i) => {
      const rr = noteRng[i];
      const gi = groupOfNote[i];
      let p: Vec3;
      let anchor: Vec3 = ORIGIN;
      if (n.folder < 0 || gi < 0) {
        // Fiches posées dans MAIN : une ceinture fine juste autour du soleil
        const a = rr() * Math.PI * 2;
        const r = 1.42 + rr() * 0.18;
        p = [r * Math.cos(a), gauss(rr) * 0.025, r * Math.sin(a)];
      } else if (groups[gi].own) {
        anchor = groupPos[gi];
        p = fibo(anchor, planetR[gi] * (1 + gauss(rr) * 0.02), ownRank.get(i) ?? 0, groups[gi].count);
      } else {
        // Surface de l'astre (planète, lune ou satellite) de son dossier
        const fi = n.folder;
        const list = folders[fi].notes;
        anchor = solarFolderPos[fi];
        p = fibo(anchor, bodyR[fi] * (1 + gauss(rr) * 0.02), list.indexOf(i), list.length);
      }
      put(noteSet.pos.solar, i, p);
      put(noteSet.anc.solar, i, softAnchor(p, anchor));
    });
  }
  /** Point sur un cercle horizontal (orbite) autour d'un centre. */
  const ringPoint = (c: Vec3, r: number, w: number, h: number, rr: Rng): Vec3 => {
    const a = rr() * Math.PI * 2;
    const R = r + gauss(rr) * w;
    return [c[0] + R * Math.cos(a), c[1] + gauss(rr) * h, c[2] + R * Math.sin(a)];
  };
  for (let k = 0; k < brain.count; k++) {
    const gi = pickGroupOfArea(brain.area[k], rngS);
    let p: Vec3;
    if (gi < 0) {
      p = ringPoint(ORIGIN, 1.5, 0.06, 0.02, rngS);
    } else {
      const g = groups[gi];
      const c = groupPos[gi];
      const pick = rngS();
      // orbites des lunes de cette planète (et de ses lunes)
      const moonHosts = g.own ? [] : [g.folder, ...folders[g.folder].children].filter((fi) => lanesOf[fi].length);
      if (pick < 0.62 || (pick < 0.8 && !moonHosts.length)) {
        // Orbite de la planète : un trait fin et net autour du soleil
        p = ringPoint(ORIGIN, orbitOfGroup[gi], 0.012, 0.005, rngS);
      } else if (pick < 0.8) {
        const host = moonHosts[Math.floor(rngS() * moonHosts.length)];
        const lanes = lanesOf[host];
        p = ringPoint(solarFolderPos[host], lanes[Math.floor(rngS() * lanes.length)], 0.006, 0.004, rngS);
      } else if (pick < 0.9 && gi === ringed) {
        // Anneaux de la grosse planète, inclinés
        const R = planetR[gi] * (1.45 + rngS() * 0.65);
        const a = rngS() * Math.PI * 2;
        const x = R * Math.cos(a);
        const z = R * Math.sin(a);
        const t = 0.45;
        p = [c[0] + x, c[1] + z * Math.sin(t) + gauss(rngS) * 0.006, c[2] + z * Math.cos(t)];
      } else {
        // Atmosphère : fin halo lumineux autour de la planète
        const [x, y, z] = inBall(rngS);
        const l = Math.hypot(x, y, z) || 1;
        const R = planetR[gi] * (1.08 + Math.abs(gauss(rngS)) * 0.08);
        p = [c[0] + (x / l) * R, c[1] + (y / l) * R, c[2] + (z / l) * R];
      }
    }
    put(brain.pos.solar, k, p);
    put(brain.anc.solar, k, p); // orbites fixes : l'Écartement ne grossit que les astres
  }
  // Ceinture d'astéroïdes : entre la 2e et la 3e planète (ou au-delà de la dernière)
  const beltR =
    beltRaw > 0
      ? beltRaw * spacing
      : (orbits.length ? orbits[orbits.length - 1] : 2) + (groups.length ? groupSysR(groups.length - 1) : 0) + 0.9;

  /* =========================================================
   * COLONNE : vertèbres + échos des fiches
   * ========================================================= */
  const spine = makeSet(SPINE_DECOR + N);
  for (let i = 0; i < SPINE_DECOR; i++) {
    // Cerveau : cervelet (55 %) puis tronc cérébral et moelle
    const p = rng() < 0.55 ? sampleCerebellum(rng) : sampleBrainstem(rng);
    const u = brainHeight(p[1]);
    put(spine.pos.brain, i, p);
    put(spine.pos.clusters, i, [p[0] * 0.2, p[1] * 0.25, p[2]]);

    // Trou noir
    {
      // anneau de photons primaire (32 %) + secondaire plus fin (13 %), bord intérieur brûlant (30 %),
      // liserés intérieurs des arches haute (17 %) et basse (8 %)
      const pick = rng();
      const a = rng() * Math.PI * 2;
      if (pick < 0.32) {
        const rr = 1.06 + gauss(rng) * 0.012;
        put(spine.pos.blackhole, i, [rr * Math.cos(a), rr * Math.sin(a), gauss(rng) * 0.008]);
        spine.lens[i] = 1;
      } else if (pick < 0.45) {
        const rr = 1.012 + gauss(rng) * 0.005;
        put(spine.pos.blackhole, i, [rr * Math.cos(a), rr * Math.sin(a), gauss(rng) * 0.005]);
        spine.lens[i] = 1;
      } else if (pick < 0.75) {
        const rr = BH_INNER - 0.08 + Math.abs(gauss(rng)) * 0.09;
        put(spine.pos.blackhole, i, [rr * Math.cos(a), gauss(rng) * 0.01, rr * Math.sin(a)]);
      } else if (pick < 0.92) {
        const rr = 1.27 + Math.abs(gauss(rng)) * 0.05;
        const th = rng() * Math.PI;
        put(spine.pos.blackhole, i, [rr * Math.cos(th), rr * Math.sin(th) * 0.94, gauss(rng) * 0.008]);
        spine.lens[i] = 1;
      } else {
        const rr = 1.14 + Math.abs(gauss(rng)) * 0.04;
        const th = Math.PI + rng() * Math.PI;
        put(spine.pos.blackhole, i, [rr * Math.cos(th), rr * Math.sin(th) * 0.78, gauss(rng) * 0.008]);
        spine.lens[i] = 1;
      }
    }
    // Galaxie : cœur brillant (gaussien) + barre centrale qui rejoint le départ des bras
    if (rng() < 0.42) {
      const t = rng() * 2 - 1;
      const w = 0.07 + 0.1 * (1 - Math.abs(t));
      put(spine.pos.galaxy, i, [t * R0 * 1.05, gauss(rng) * w * 0.5, gauss(rng) * w]);
    } else {
      put(spine.pos.galaxy, i, [gauss(rng) * 0.22, gauss(rng) * 0.11, gauss(rng) * 0.22]);
    }
    // ADN : barreaux entre les deux brins
    {
      // Barreau = deux bases qui se rejoignent au milieu (petit espace : liaisons hydrogène)
      const ry = rungY(Math.floor(rng() * DNA_RUNGS));
      let f = 0.06 + rng() * 0.88;
      if (Math.abs(f - 0.5) < 0.035) f += f < 0.5 ? -0.035 : 0.035;
      const pa = strand(ry, 0);
      const pb = strand(ry, 1);
      const j = 0.018;
      put(spine.pos.dna, i, [pa[0] + (pb[0] - pa[0]) * f + gauss(rng) * j, ry + gauss(rng) * j, pa[2] + (pb[2] - pa[2]) * f + gauss(rng) * j]);
    }
    // Constellation : axe du monde (30 %), équateur céleste (45 %), petit cœur de l'observateur (25 %)
    {
      const pick = rng();
      if (pick < 0.3) put(spine.pos.sphere, i, [gauss(rng) * 0.01, (rng() * 2 - 1) * SPH_R * 1.2, gauss(rng) * 0.01]);
      else if (pick < 0.75) {
        const a = rng() * Math.PI * 2;
        const R = SPH_R * 1.07 + gauss(rng) * 0.01;
        put(spine.pos.sphere, i, [R * Math.cos(a), gauss(rng) * 0.01, R * Math.sin(a)]);
      } else {
        const [cx, cy, cz] = inBall(rng);
        put(spine.pos.sphere, i, [cx * 0.25, cy * 0.25, cz * 0.25]);
      }
    }
    // Arbre : tronc (62 %) + racines qui s'enfoncent sous la souche
    const treePick = rngT();
    if (allBranches.length && treePick < 0.36) {
      // Branches maîtresses et rameaux : le bois lumineux qui relie le tronc au feuillage
      put(spine.pos.tree, i, branchPoint(allBranches[pickBranch(allBranches, rngT())], rngT(), rngT, 1));
    } else if (treePick < 0.76) {
      // Tronc : évasé au pied, écorce (points surtout en surface, stries verticales), léger galbe
      const t = rngT();
      const y = TREE_BASE[1] + (TREE_TOP[1] - TREE_BASE[1]) * t;
      const a = rngT() * Math.PI * 2;
      const bark = 1 + 0.06 * Math.sin(a * 11 + t * 3);
      const w = 0.22 * (1 - t * 0.45) * (1 + 0.7 * Math.exp(-t * 7)) * bark * (rngT() < 0.75 ? 0.92 + rngT() * 0.08 : Math.sqrt(rngT()));
      const sway = 0.06 * Math.sin(t * 2.6);
      put(spine.pos.tree, i, [w * Math.cos(a) + sway, y, w * Math.sin(a)]);
    } else {
      // Racines : 9 racines sinueuses qui s'amincissent en s'enfonçant
      const root = Math.floor(rngT() * 9);
      const l = Math.pow(rngT(), 0.7) * 2.1;
      const a = (root / 9) * Math.PI * 2 + 0.25 * Math.sin(root * 7.1) + 0.35 * Math.sin(l * 1.7 + root);
      const w = 0.09 * (1 - l / 2.4) + 0.015;
      put(spine.pos.tree, i, [
        Math.cos(a) * (l + 0.15) + gauss(rngT) * w,
        TREE_BASE[1] - 0.42 * Math.pow(l, 1.3) + 0.08 + gauss(rngT) * w,
        Math.sin(a) * (l + 0.15) + gauss(rngT) * w,
      ]);
    }
    // Système solaire : couronne du soleil
    {
      // Soleil : photosphère dense (48 %), jets de couronne (30 %), protubérances en arches (22 %)
      const [qx, qy, qz] = inBall(rngS);
      const len = Math.hypot(qx, qy, qz) || 1;
      const ux = qx / len;
      const uy = qy / len;
      const uz = qz / len;
      const pick = rngS();
      let p: Vec3;
      if (pick < 0.48) {
        const r = 0.5 * (1 - Math.abs(gauss(rngS)) * 0.035);
        p = [ux * r, uy * r, uz * r];
      } else if (pick < 0.78) {
        // jets : 18 directions fixes, longueur variable, de plus en plus ténus
        const ray = SUN_RAYS[Math.floor(rngS() * SUN_RAYS.length)];
        const r = 0.52 + Math.pow(rngS(), 1.8) * 0.75;
        const w = 0.02 + (r - 0.5) * 0.12;
        p = [ray[0] * r + gauss(rngS) * w, ray[1] * r + gauss(rngS) * w, ray[2] * r + gauss(rngS) * w];
      } else {
        // protubérance : arc entre deux pieds voisins à la surface
        const loop = SUN_LOOPS[Math.floor(rngS() * SUN_LOOPS.length)];
        const t = rngS();
        const h = 1 + Math.sin(t * Math.PI) * loop.h;
        const b = norm([
          loop.a[0] + (loop.b[0] - loop.a[0]) * t,
          loop.a[1] + (loop.b[1] - loop.a[1]) * t,
          loop.a[2] + (loop.b[2] - loop.a[2]) * t,
        ]);
        const r = 0.5 * h;
        p = [b[0] * r + gauss(rngS) * 0.012, b[1] * r + gauss(rngS) * 0.012, b[2] * r + gauss(rngS) * 0.012];
      }
      put(spine.pos.solar, i, p);
    }

    for (const shape of SHAPES) put(spine.anc[shape], i, get(spine.pos[shape], i));
    spine.u[i] = u;
    spine.rand[i] = rng();
    spine.birth[i] = u;
    spine.size[i] = 0.55 + rng() * 0.35;
  }
  notes.forEach((n, k) => {
    const i = SPINE_DECOR + k;
    const nr = mulberry32(hashString(n.path) ^ 0x9e3779b9);
    for (const shape of SHAPES) {
      put(spine.pos[shape], i, get(noteSet.pos[shape], k)); // l'écho se fond dans sa fiche
      put(spine.anc[shape], i, get(noteSet.anc[shape], k));
    }
    spine.lens[i] = noteSet.lens[k]; // l'écho suit sa fiche (arches du trou noir)
    spine.area[i] = n.area;
    spine.note[i] = k;
    spine.u[i] = n.t;
    spine.rand[i] = nr();
    spine.birth[i] = n.t;
    spine.size[i] = 0.9;
  });

  /* =========================================================
   * DÉCOR LOINTAIN (couche « corps ») et FAISCEAUX (couche « nerfs »)
   * Brain : substance blanche + aura ; faisceaux de fibres.
   * Constellation : traits des constellations.
   * ========================================================= */
  const body = makeSet(BODY_DECOR);
  const bodyOther = (i: number, p: Vec3) => {
    put(body.pos.clusters, i, [p[0] * 1.6, p[1] * 0.4, p[2] * 1.6]);
    // Trou noir : poussière lointaine du disque (72 %), en anneaux diffus, + ciel étoilé lointain
    if (rng() < 0.72) {
      const r = bhRing(BH_OUTER + 0.2 + Math.pow(rng(), 0.9) * 3.8, rng) + gauss(rng) * 0.05;
      const a = rng() * Math.PI * 2;
      put(body.pos.blackhole, i, [r * Math.cos(a), gauss(rng) * 0.02 * r, r * Math.sin(a)]);
    } else {
      put(body.pos.blackhole, i, skyPoint(rng, 17, 7));
    }
    // Galaxie : halo stellaire (densité qui décroît avec la distance) + amas globulaires
    if (rng() < 0.78) {
      const [hx, hy, hz] = inBall(rng);
      const hl = Math.hypot(hx, hy, hz) || 1;
      const hr = 1.6 + Math.pow(rng(), 1.8) * 7.4;
      put(body.pos.galaxy, i, [(hx / hl) * hr, (hy / hl) * hr * 0.42, (hz / hl) * hr]);
    } else {
      const g = GLOBULARS[Math.floor(rng() * GLOBULARS.length)];
      const s = 0.09 + 0.06 * Math.abs(gauss(rng));
      put(body.pos.galaxy, i, [g[0] + gauss(rng) * s, g[1] + gauss(rng) * s, g[2] + gauss(rng) * s]);
    }
    // ADN : deux rubans hélicoïdaux diffus qui enveloppent la molécule
    {
      const y = -DNA_H / 2 - 0.5 + rng() * (DNA_H + 1);
      const side = rng() < 0.5 ? 0 : Math.PI;
      const ca = -y * DNA_W * 0.5 + side + gauss(rng) * 0.22;
      const cr = 2.35 + gauss(rng) * 0.14;
      put(body.pos.dna, i, [cr * Math.cos(ca), y, cr * Math.sin(ca)]);
    }
    // Constellation : ciel étoilé lointain avec sa Voie lactée
    put(body.pos.sphere, i, skyPoint(rng, 11, 6));
    // Arbre : sol (moitié) + lucioles
    if (rngT() < 0.5) {
      // Sol : plus dense autour du pied de l'arbre, qui se fond dans le noir au loin
      const a = rngT() * Math.PI * 2;
      const r = 0.3 + Math.pow(rngT(), 0.8) * 5;
      put(body.pos.tree, i, [r * Math.cos(a), TREE_BASE[1] - 0.2 + gauss(rngT) * 0.025, r * Math.sin(a)]);
    } else {
      const [fx, fy, fz] = inBall(rngT);
      put(body.pos.tree, i, [fx * 6, fy * 4 + 0.5, fz * 6]);
    }
    // Système solaire : ceinture d'astéroïdes (22 %) + ciel étoilé lointain avec sa Voie lactée
    if (rngS() < 0.22) {
      const a = rngS() * Math.PI * 2;
      const r = beltR + gauss(rngS) * 0.13;
      put(body.pos.solar, i, [r * Math.cos(a), gauss(rngS) * 0.05, r * Math.sin(a)]);
    } else {
      put(body.pos.solar, i, skyPoint(rngS, 12, 6));
    }
    for (const shape of SHAPES) put(body.anc[shape], i, get(body.pos[shape], i));
  };
  for (let i = 0; i < BODY_DECOR; i++) {
    // Cerveau : brume de substance blanche (55 %) + aura juste au-dessus du cortex
    const p = rng() < 0.55 ? sampleWhiteMatter(rng) : sampleAura(rng);
    put(body.pos.brain, i, p);
    bodyOther(i, p);
    body.u[i] = brainHeight(p[1]);
    body.rand[i] = rng();
    body.birth[i] = body.u[i];
    body.size[i] = 0.35 + rng() * 0.3;
  }

  const NV = NERVE_CURVES * NERVE_SEG * 2;
  const nerves: LineSet = { count: NV, pos: shapeArrays(NV), u: new Float32Array(NV) };
  // Autres formes : segments repliés sur MAIN (invisibles), sauf les traits des constellations
  for (const shape of SHAPES) {
    if (shape === "brain") continue;
    for (let v = 0; v < NV; v++) put(nerves.pos[shape], v, ROOT_SPECS[shape].pos);
  }
  for (let c = 0; c < NERVE_CURVES; c++) {
    const [A, C, B] = sampleFiber(rng);
    for (let s = 0; s < NERVE_SEG; s++) {
      const v = (c * NERVE_SEG + s) * 2;
      const p0 = bezier(A, C, B, s / NERVE_SEG);
      const p1 = bezier(A, C, B, (s + 1) / NERVE_SEG);
      put(nerves.pos.brain, v, p0);
      put(nerves.pos.brain, v + 1, p1);
      nerves.u[v] = brainHeight(p0[1]);
      nerves.u[v + 1] = brainHeight(p1[1]);
    }
  }
  constLines.slice(0, NV / 2).forEach(([a, b], k) => {
    put(nerves.pos.sphere, k * 2, a);
    put(nerves.pos.sphere, k * 2 + 1, b);
  });

  placeExtraDecor(rng, spine, SPINE_DECOR, body, nerves);

  /* =========================================================
   * DOSSIERS : un point par dossier, posé SUR ses fiches
   * (médoïde : la fiche la plus centrale du groupe, jamais le vide
   * au milieu d'un anneau), sauf Arbre / Système solaire où les
   * dossiers sont la structure elle-même.
   * ========================================================= */
  const rngM = mulberry32(0x3ed01d);
  const folderSet = makeSet(folders.length);
  const descendants: number[][] = folders.map(() => []);
  notes.forEach((n) => {
    for (let f = n.folder; f >= 0; f = folders[f].parent) descendants[f].push(n.index);
  });
  // Du plus profond au moins profond : un dossier se place d'après ses enfants déjà placés
  const bottomUp = folders.map((f) => f.index).sort((a, b) => folders[b].depth - folders[a].depth);
  /** Formes plates (disques) : les dossiers s'élèvent au-dessus du disque plutôt que vers l'extérieur. */
  const FLAT = new Set<ShapeId>(["blackhole", "galaxy"]);
  for (const shape of SHAPES) {
    const fp: Vec3[] = folders.map(() => [0, 0, 0]);
    const fa: Vec3[] = folders.map(() => [0, 0, 0]);
    const rootPos = ROOT_SPECS[shape].pos;
    if (shape === "tree" || shape === "solar") {
      folders.forEach((_, fi) => {
        fp[fi] = [...(shape === "tree" ? treeFolderPos[fi] : solarFolderPos[fi])] as Vec3;
        fa[fi] = fp[fi];
      });
    } else {
      for (const fi of bottomUp) {
        const f = folders[fi];
        const ids = descendants[fi];
        if (ids.length === 0) {
          fp[fi] = [...rootPos] as Vec3;
          fa[fi] = rootPos;
          continue;
        }
        // Enfants directs : ses fiches + ses sous-dossiers (déjà sortis de la matière)
        // Trou noir : le dossier se pose sur le disque (les fiches des arches tournent face caméra)
        const onDisk = shape === "blackhole" ? f.notes.filter((i) => !noteSet.lens[i]) : f.notes;
        const own = onDisk.length || f.children.length ? onDisk : f.notes;
        const pts = [...own.map((i) => get(noteSet.pos[shape], i)), ...f.children.map((c) => fp[c])];
        const m = medoid(pts, rngM);
        const c = mean(pts);
        const base: Vec3 = [(pts[m][0] + c[0]) / 2, (pts[m][1] + c[1]) / 2, (pts[m][2] + c[2]) / 2];
        // Le dossier « sort » de ses enfants : vers l'extérieur de la forme (ou au-dessus du disque)
        let dir = norm([base[0] - rootPos[0], base[1] - rootPos[1], base[2] - rootPos[2]]);
        if (FLAT.has(shape)) dir = norm([dir[0] * 0.35, 1, dir[2] * 0.35]);
        // Galaxie : le dossier flotte juste au-dessus de son bras (sinon il masquerait la spirale)
        const lift = shape === "galaxy" ? 0.22 : 0.55 + 0.1 * Math.min(4, Math.sqrt(pts.length));
        fp[fi] = add(base, dir, lift);
        const anchorNote = ids[medoid(ids.map((i) => get(noteSet.pos[shape], i)), rngM)];
        fa[fi] = get(noteSet.anc[shape], anchorNote);
      }
    }

    // Aucun dossier collé à un autre dossier ou à une de ses fiches
    const MIN_FOLDER = 0.55;
    const MIN_NOTE = 0.4;
    for (let iter = 0; iter < 10; iter++) {
      for (let a = 0; a < folders.length; a++) {
        for (let b = a + 1; b < folders.length; b++) {
          const d: Vec3 = [fp[b][0] - fp[a][0], fp[b][1] - fp[a][1], fp[b][2] - fp[a][2]];
          const dist = Math.hypot(d[0], d[1], d[2]);
          if (dist >= MIN_FOLDER) continue;
          const dir = dist > 1e-4 ? norm(d) : norm([rngM() - 0.5, rngM() - 0.5, rngM() - 0.5]);
          const push = (MIN_FOLDER - dist) / 2;
          fp[a] = add(fp[a], dir, -push);
          fp[b] = add(fp[b], dir, push);
        }
        const np = noteSet.pos[shape];
        for (let i = 0; i < N; i++) {
          const dx0 = fp[a][0] - np[i * 3];
          if (dx0 > MIN_NOTE || dx0 < -MIN_NOTE) continue; // rejet rapide
          const q = get(np, i);
          const d: Vec3 = [fp[a][0] - q[0], fp[a][1] - q[1], fp[a][2] - q[2]];
          const dist = Math.hypot(d[0], d[1], d[2]);
          if (dist >= MIN_NOTE) continue;
          const dir = dist > 1e-4 ? norm(d) : [0, 1, 0] as Vec3;
          fp[a] = add(fp[a], dir, MIN_NOTE - dist);
        }
      }
    }
    folders.forEach((_, fi) => {
      put(folderSet.pos[shape], fi, fp[fi]);
      put(folderSet.anc[shape], fi, fa[fi]);
    });
  }
  folders.forEach((f, fi) => {
    folderSet.area[fi] = f.area;
    folderSet.u[fi] = f.depth / Math.max(1, data.maxDepth);
    folderSet.rand[fi] = rngM();
    folderSet.size[fi] = 2.3 + Math.min(2.5, Math.log2(1 + f.total) * 0.5) + (f.depth === 1 ? 0.9 : 0);
    folderSet.birth[fi] = descendants[fi].length ? Math.min(...descendants[fi].map((i) => notes[i].t)) : 0;
  });

  /* ----- zones : point d'ancrage (racines de MAIN) et étiquettes ----- */
  const labels = shapeArrays(areaCount);
  const centers = shapeArrays(areaCount);
  for (const shape of SHAPES) {
    areas.forEach((_, ai) => {
      const top = tops.find((f) => f.area === ai);
      let c: Vec3;
      if (top) {
        c = get(folderSet.pos[shape], top.index);
      } else {
        // Fiches posées directement dans MAIN : sur la fiche la plus centrale
        const pts = notesByArea[ai].map((i) => get(noteSet.pos[shape], i));
        c = pts.length ? pts[medoid(pts, rngM)] : ROOT_SPECS[shape].pos;
      }
      put(centers[shape], ai, c);
      const l: Vec3 =
        shape === "brain"
          ? // poussée hors du cerveau pour rester lisible
            [BRAIN_ROOT[0] + (c[0] - BRAIN_ROOT[0]) * 1.35, BRAIN_ROOT[1] + (c[1] - BRAIN_ROOT[1]) * 1.35, BRAIN_ROOT[2] + (c[2] - BRAIN_ROOT[2]) * 1.35]
          : [c[0], c[1] + 0.45, c[2]]; // juste au-dessus du point de la zone
      put(labels[shape], ai, l);
    });
  }

  /* ----- échelle selon la taille du vault : les gros vaults ont plus de place ----- */
  const S = vaultScale(N);
  const root = Object.fromEntries(
    SHAPES.map((s) => [s, ROOT_SPECS[s].pos.map((v) => v * S) as Vec3]),
  ) as Record<ShapeId, Vec3>;
  if (S !== 1) {
    const scaleArr = (a: Float32Array) => {
      for (let i = 0; i < a.length; i++) a[i] *= S;
    };
    for (const set of [noteSet, brain, spine, body, folderSet]) {
      for (const shape of SHAPES) {
        scaleArr(set.pos[shape]);
        scaleArr(set.anc[shape]);
      }
    }
    for (const shape of SHAPES) {
      scaleArr(nerves.pos[shape]);
      scaleArr(labels[shape]);
      scaleArr(centers[shape]);
    }
  }

  return { notes: noteSet, brain, spine, body, nerves, labels, centers, folders: folderSet, root, scale: S };
}

/* ---------- géométrie ---------- */

/** Index du médoïde (point qui minimise la distance aux autres), sur un échantillon. */
function medoid(pts: Vec3[], rng: Rng): number {
  if (pts.length <= 2) return 0;
  const sample = pts.length > 60 ? Array.from({ length: 60 }, () => Math.floor(rng() * pts.length)) : pts.map((_, i) => i);
  let best = sample[0];
  let bestCost = Infinity;
  for (const i of sample) {
    let cost = 0;
    for (const j of sample) cost += Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1], pts[i][2] - pts[j][2]);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

/**
 * Paramètre 0..1 « d'un bout à l'autre » de chaque forme (dégradé 2 couleurs) :
 * du bas vers le haut (cerveau, ADN, sphère), du centre vers le bord (trou noir,
 * galaxie), autour de l'anneau (clusters).
 */
export function shapeAxis(shape: ShapeId, x: number, y: number, z: number): number {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  switch (shape) {
    case "brain":
      return brainHeight(y);
    case "clusters":
      return (Math.atan2(y, x) + Math.PI) / (Math.PI * 2);
    case "blackhole":
      return c((Math.max(Math.hypot(x, z), Math.abs(y)) - 1) / 5);
    case "galaxy":
      return c(Math.hypot(x, z) / 6);
    case "dna":
      return c((y + 5.5) / 11);
    case "sphere":
      return c((y + 4.4) / 8.8);
    case "tree":
      return c((y + 5.2) / 9.5);
    case "solar":
      return c(Math.hypot(x, z) / 9);
    default:
      return extraShapeAxis(shape, x, y, z);
  }
}

/** Applique le « Spread » : écarte chaque point de son ancre. */
export function applySpread(base: Float32Array, anchor: Float32Array, spread: number, out: Float32Array) {
  const k = 1 + spread * 1.6;
  for (let i = 0; i < base.length; i++) out[i] = anchor[i] + (base[i] - anchor[i]) * k;
}
