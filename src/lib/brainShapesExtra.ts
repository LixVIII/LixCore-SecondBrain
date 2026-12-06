import type { BrainNote } from "./brainGraph";
import { gauss, inBall, lerp3, norm, onSphere, cross, type Rng, type Vec3 } from "./brainMath";

/**
 * Formes « géométriques » du Brain View : Tesseract, Orbitales, Vortex, Tore.
 * Mêmes principes que les autres formes : chaque groupe de fiches (région) a sa place
 * dans la structure, la matière (couche « brain ») dessine la structure, la signature
 * (« spine ») son élément marquant, le décor lointain (« body ») l'ambiance, et la couche
 * « nerfs » des lignes continues (lignes de champ du tore).
 */

export const EXTRA_SHAPES = ["tesseract", "orbital", "vortex", "torus"] as const;
export type ExtraShape = (typeof EXTRA_SHAPES)[number];

interface Arrays {
  pos: Record<string, Float32Array>;
  anc: Record<string, Float32Array>;
}

export interface ExtraContext {
  notes: BrainNote[];
  /** Régions de fiches (un groupe effectif chacune, + les fiches posées dans MAIN). */
  regions: { ids: number[]; area: number }[];
  noteRng: Rng[];
  rng: Rng;
  noteSet: Arrays;
  /** Matière : son index de zone sert à la rattacher à une région. */
  brain: Arrays & { count: number; area: Int16Array };
  pickRegionOfArea: (area: number, r: Rng) => number;
  softAnchor: (p: Vec3, a: Vec3, k?: number) => Vec3;
}

const put = (arr: Float32Array, i: number, v: Vec3) => {
  arr[i * 3] = v[0];
  arr[i * 3 + 1] = v[1];
  arr[i * 3 + 2] = v[2];
};

/** Position du nœud MAIN dans chaque forme. */
export const EXTRA_ROOTS: Record<ExtraShape, Vec3> = {
  tesseract: [0, 0, 0],
  orbital: [0, 0, 0],
  vortex: [0, -4.6, 0],
  torus: [0, 0, 0],
};

/* =========================================================
 * TESSERACT : un cube dans un cube, reliés sommet à sommet
 * ========================================================= */
const T_OUT = 3.0;
const T_IN = 1.3;
const T_VERTS: Vec3[] = [];
for (const s of [T_OUT, T_IN])
  for (let k = 0; k < 8; k++) T_VERTS.push([k & 1 ? s : -s, k & 2 ? s : -s, k & 4 ? s : -s]);
/** 12 arêtes du grand cube, 12 du petit, 8 diagonales qui les relient. */
const T_EDGES: [number, number][] = [];
for (const off of [0, 8])
  for (let a = 0; a < 8; a++)
    for (const bit of [1, 2, 4]) if (!(a & bit)) T_EDGES.push([off + a, off + (a | bit)]);
for (let k = 0; k < 8; k++) T_EDGES.push([k, k + 8]);
const edgeLen = (e: [number, number]) => Math.hypot(...([0, 1, 2].map((d) => T_VERTS[e[0]][d] - T_VERTS[e[1]][d]) as Vec3));
const T_EDGE_CUM = (() => {
  let acc = 0;
  return T_EDGES.map((e) => (acc += edgeLen(e)));
})();
const pickEdge = (r: Rng) => {
  const x = r() * T_EDGE_CUM[T_EDGE_CUM.length - 1];
  return T_EDGES[T_EDGE_CUM.findIndex((c) => c >= x)];
};

/* =========================================================
 * ORBITALES : anneaux inclinés autour d'une étoile (modèle atomique)
 * ========================================================= */
interface Ring {
  r: number;
  u: Vec3;
  v: Vec3;
}
const ringPoint = (g: Ring, a: number, rad = g.r): Vec3 => [
  (g.u[0] * Math.cos(a) + g.v[0] * Math.sin(a)) * rad,
  (g.u[1] * Math.cos(a) + g.v[1] * Math.sin(a)) * rad,
  (g.u[2] * Math.cos(a) + g.v[2] * Math.sin(a)) * rad,
];
function makeRings(count: number): Ring[] {
  return Array.from({ length: count }, (_, k) => {
    const tilt = (k / count) * Math.PI; // inclinaisons réparties comme un gyroscope
    const az = k * 2.399963;
    const n = norm([Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az)]);
    const ref: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(n, ref));
    return { r: 2.3 + (k % 4) * 0.42, u, v: cross(n, u) };
  });
}

/* =========================================================
 * VORTEX : entonnoir qui s'évase vers le haut, MAIN à la pointe
 * ========================================================= */
const V_Y0 = -4.6;
const V_H = 9.2;
const V_TURNS = 4.5;
const vRadius = (t: number) => 0.18 + 3.9 * Math.pow(t, 1.7);
const vortexPoint = (t: number, a: number, k = 1): Vec3 => {
  const r = vRadius(t) * k;
  return [r * Math.cos(a), V_Y0 + t * V_H, r * Math.sin(a)];
};

/* =========================================================
 * TORE : anneau de fusion (tokamak) couché dans le plan XZ
 * ========================================================= */
const TOR_R = 3.5;
const TOR_A = 1.15;
const torusPoint = (phi: number, theta: number, rho = TOR_A): Vec3 => [
  (TOR_R + rho * Math.cos(theta)) * Math.cos(phi),
  rho * Math.sin(theta),
  (TOR_R + rho * Math.cos(theta)) * Math.sin(phi),
];
/** Lignes de champ : hélices fermées qui font 3 tours de tube par tour d'anneau. */
const TOR_FIELD_LINES = 24;
const TOR_Q = 3;

/** Secteurs proportionnels (avec un petit espace) d'un cercle entre les régions. */
function sectors(regions: { ids: number[] }[], gap: number): [number, number][] {
  const w = regions.map((r) => r.ids.length + 1);
  const total = w.reduce((s, x) => s + x, 0) || 1;
  const free = Math.PI * 2 - gap * regions.length;
  let acc = 0;
  return w.map((x) => {
    const span = (x / total) * free;
    const s: [number, number] = [acc, acc + span];
    acc += span + gap;
    return s;
  });
}

/** Fiches et matière des 4 formes. */
export function placeExtraNotesAndMatter(ctx: ExtraContext) {
  const { regions, noteRng, rng, noteSet, brain, softAnchor } = ctx;
  const pn = (shape: ExtraShape, i: number, p: Vec3, a: Vec3) => {
    put(noteSet.pos[shape], i, p);
    put(noteSet.anc[shape], i, softAnchor(p, a));
  };
  const pb = (shape: ExtraShape, k: number, p: Vec3) => {
    put(brain.pos[shape], k, p);
    put(brain.anc[shape], k, p);
  };
  const isRoot = (r: { ids: number[] }) => r.ids.length > 0 && ctx.notes[r.ids[0]].folder < 0;

  /* ----- Tesseract : les groupes aux sommets (puis au milieu des arêtes), fiches le long des arêtes ----- */
  {
    const nonRoot = regions.map((_, k) => k).filter((k) => !isRoot(regions[k]));
    nonRoot.forEach((ri, slot) => {
      const ids = regions[ri].ids;
      if (slot < 16) {
        // Sommet : ses fiches s'alignent sur les 4 arêtes qui en partent
        const v = slot;
        const inc = T_EDGES.filter((e) => e[0] === v || e[1] === v).map((e) => (e[0] === v ? e[1] : e[0]));
        const per = inc.map(() => 0);
        ids.forEach((i, j) => {
          const e = j % inc.length;
          const rank = per[e]++;
          const onEdge = Math.ceil((ids.length - e) / inc.length);
          const t = 0.06 + 0.42 * ((rank + 0.5) / onEdge);
          const rr = noteRng[i];
          const p = lerp3(T_VERTS[v], T_VERTS[inc[e]], t);
          pn("tesseract", i, [p[0] + gauss(rr) * 0.03, p[1] + gauss(rr) * 0.03, p[2] + gauss(rr) * 0.03], T_VERTS[v]);
        });
      } else {
        // Plus de 16 groupes : le long d'une arête
        const e = T_EDGES[(slot - 16) % T_EDGES.length];
        const a = T_VERTS[e[0]];
        const b = T_VERTS[e[1]];
        const mid = lerp3(a, b, 0.5);
        ids.forEach((i, j) => {
          const rr = noteRng[i];
          const p = lerp3(a, b, 0.2 + 0.6 * ((j + 0.5) / ids.length));
          pn("tesseract", i, [p[0] + gauss(rr) * 0.04, p[1] + gauss(rr) * 0.04, p[2] + gauss(rr) * 0.04], mid);
        });
      }
    });
    for (const r of regions.filter(isRoot)) {
      // Fiches posées dans MAIN : le noyau, au centre du petit cube
      for (const i of r.ids) {
        const [x, y, z] = inBall(noteRng[i]);
        pn("tesseract", i, [x * 0.55, y * 0.55, z * 0.55], [0, 0, 0]);
      }
    }
    for (let k = 0; k < brain.count; k++) {
      const pick = rng();
      let p: Vec3;
      if (pick < 0.72) {
        // Arêtes lumineuses
        const e = pickEdge(rng);
        const q = lerp3(T_VERTS[e[0]], T_VERTS[e[1]], rng());
        p = [q[0] + gauss(rng) * 0.022, q[1] + gauss(rng) * 0.022, q[2] + gauss(rng) * 0.022];
      } else if (pick < 0.92) {
        // Quadrillage des faces du grand cube (pointillés)
        const axis = Math.floor(rng() * 3);
        const side = rng() < 0.5 ? -T_OUT : T_OUT;
        const line = (Math.floor(rng() * 3) - 1) * (T_OUT / 2);
        const along = (rng() * 2 - 1) * T_OUT;
        const other = rng() < 0.5;
        const q: Vec3 = [0, 0, 0];
        q[axis] = side;
        q[(axis + 1) % 3] = other ? line : along;
        q[(axis + 2) % 3] = other ? along : line;
        p = q;
      } else {
        // Voile léger dans le petit cube
        const [x, y, z] = inBall(rng);
        p = [x * T_IN, y * T_IN, z * T_IN];
      }
      pb("tesseract", k, p);
    }
  }

  /* ----- Orbitales : chaque région occupe un arc d'un anneau ----- */
  {
    const nonRoot = regions.map((_, k) => k).filter((k) => !isRoot(regions[k]));
    const K = Math.max(3, Math.min(8, nonRoot.length));
    const rings = makeRings(K);
    const onRing: number[][] = rings.map(() => []);
    nonRoot.forEach((ri, j) => onRing[j % K].push(ri));
    const arcOf = new Map<number, [number, number, number]>(); // région → [anneau, début, fin]
    onRing.forEach((list, k) => {
      sectors(list.map((ri) => regions[ri]), 0.12).forEach(([a0, a1], j) => arcOf.set(list[j], [k, a0, a1]));
    });
    regions.forEach((r, ri) => {
      if (isRoot(r)) {
        r.ids.forEach((i, j) => {
          // Fiches posées dans MAIN : la surface de l'étoile
          const yy = 1 - (2 * (j + 0.5)) / r.ids.length;
          const rad = Math.sqrt(Math.max(0, 1 - yy * yy));
          const th = 2.399963 * j;
          pn("orbital", i, [0.62 * rad * Math.cos(th), 0.62 * yy, 0.62 * rad * Math.sin(th)], [0, 0, 0]);
        });
        return;
      }
      const [k, a0, a1] = arcOf.get(ri)!;
      const mid = ringPoint(rings[k], (a0 + a1) / 2);
      r.ids.forEach((i, j) => {
        const rr = noteRng[i];
        const a = a0 + (a1 - a0) * ((j + 0.5) / r.ids.length);
        const p = ringPoint(rings[k], a, rings[k].r + gauss(rr) * 0.05);
        pn("orbital", i, [p[0] + gauss(rr) * 0.03, p[1] + gauss(rr) * 0.03, p[2] + gauss(rr) * 0.03], mid);
      });
    });
    for (let k = 0; k < brain.count; k++) {
      const pick = rng();
      let p: Vec3;
      if (pick < 0.68) {
        // Anneaux : traits fins et nets
        const g = rings[Math.floor(rng() * rings.length)];
        p = ringPoint(g, rng() * Math.PI * 2, g.r + gauss(rng) * 0.012);
      } else if (pick < 0.84) {
        // Traînées des « électrons » : arcs plus denses au milieu des régions
        const ri = ctx.pickRegionOfArea(brain.area[k], rng);
        const arc = ri >= 0 ? arcOf.get(ri) : undefined;
        if (arc) {
          const g = rings[arc[0]];
          const a = (arc[1] + arc[2]) / 2 + gauss(rng) * (arc[2] - arc[1]) * 0.25;
          p = ringPoint(g, a, g.r + gauss(rng) * 0.03);
        } else p = onSphere(rng).map((x) => x * 0.8) as Vec3;
      } else {
        // Couronne de l'étoile
        const d = onSphere(rng);
        const r = 0.65 + Math.abs(gauss(rng)) * 0.35;
        p = [d[0] * r, d[1] * r, d[2] * r];
      }
      pb("orbital", k, p);
    }
  }

  /* ----- Vortex : une longue spirale ascendante, groupe après groupe ----- */
  {
    const order: number[] = [];
    for (const r of regions) {
      const ids = [...r.ids].sort((a, b) => ctx.notes[a].depth - ctx.notes[b].depth || ctx.notes[a].relPath.localeCompare(ctx.notes[b].relPath, "fr"));
      order.push(...ids);
    }
    const n = Math.max(1, order.length);
    order.forEach((i, g) => {
      const rr = noteRng[i];
      const t = 0.06 + 0.92 * ((g + 0.5) / n);
      const a = t * V_TURNS * Math.PI * 2;
      const p = vortexPoint(t, a + gauss(rr) * 0.06, 1 + gauss(rr) * 0.05);
      pn("vortex", i, [p[0], p[1] + gauss(rr) * 0.05, p[2]], [0, p[1], 0]);
    });
    for (let k = 0; k < brain.count; k++) {
      const pick = rng();
      let p: Vec3;
      const t = Math.pow(rng(), 0.8);
      if (pick < 0.5) {
        // Lignes de courant : 36 spirales qui dessinent les bandes du tourbillon
        const line = Math.floor(rng() * 36);
        const a = (line / 36) * Math.PI * 2 + t * V_TURNS * Math.PI * 2;
        p = vortexPoint(t, a + gauss(rng) * 0.03, 1 + gauss(rng) * 0.02);
      } else {
        // Parois de l'entonnoir
        p = vortexPoint(t, rng() * Math.PI * 2, 0.9 + rng() * 0.12);
      }
      pb("vortex", k, p);
    }
  }

  /* ----- Tore : chaque région occupe un secteur de l'anneau ----- */
  {
    const nonRoot = regions.filter((r) => !isRoot(r));
    const sec = sectors(nonRoot, 0.05);
    nonRoot.forEach((r, j) => {
      const [a0, a1] = sec[j];
      r.ids.forEach((i, q) => {
        const rr = noteRng[i];
        const phi = a0 + (a1 - a0) * ((q + 0.5) / r.ids.length);
        const theta = 2.399963 * q;
        const p = torusPoint(phi, theta, TOR_A * (1 + gauss(rr) * 0.02));
        pn("torus", i, p, torusPoint(phi, 0, 0));
      });
    });
    for (const r of regions.filter(isRoot)) {
      // Fiches posées dans MAIN : un petit anneau au centre
      r.ids.forEach((i, j) => {
        const a = (j / r.ids.length) * Math.PI * 2;
        pn("torus", i, [0.7 * Math.cos(a), gauss(noteRng[i]) * 0.04, 0.7 * Math.sin(a)], [0, 0, 0]);
      });
    }
    for (let k = 0; k < brain.count; k++) {
      const pick = rng();
      let p: Vec3;
      if (pick < 0.55) {
        // Surface du tore
        p = torusPoint(rng() * Math.PI * 2, rng() * Math.PI * 2, TOR_A * (0.98 + rng() * 0.04));
      } else {
        // Le long des lignes de champ (hélices)
        const line = Math.floor(rng() * TOR_FIELD_LINES);
        const phi = rng() * Math.PI * 2;
        const theta = (line / TOR_FIELD_LINES) * Math.PI * 2 + TOR_Q * phi;
        p = torusPoint(phi, theta, TOR_A * 1.02 + gauss(rng) * 0.01);
      }
      pb("torus", k, p);
    }
  }
}

/**
 * Signature (couche « spine », indices 0..count-1), décor lointain (« body ») et
 * lignes continues (« nerfs ») des 4 formes.
 */
export function placeExtraDecor(
  rng: Rng,
  spine: Arrays,
  spineCount: number,
  body: Arrays & { count: number },
  nerves: { pos: Record<string, Float32Array>; count: number },
) {
  const both = (set: Arrays, shape: ExtraShape, i: number, p: Vec3) => {
    put(set.pos[shape], i, p);
    put(set.anc[shape], i, p);
  };
  const T_DIAG: [Vec3, Vec3][] = [0, 1, 2, 3].map((k) => [T_VERTS[k], T_VERTS[7 - k]]);
  for (let i = 0; i < spineCount; i++) {
    // Tesseract : 4 grandes diagonales + noyau éclatant
    if (rng() < 0.6) {
      const [a, b] = T_DIAG[Math.floor(rng() * 4)];
      const q = lerp3(a, b, rng());
      both(spine, "tesseract", i, [q[0] + gauss(rng) * 0.015, q[1] + gauss(rng) * 0.015, q[2] + gauss(rng) * 0.015]);
    } else {
      const d = onSphere(rng);
      const r = 0.38 * Math.pow(rng(), 0.5);
      both(spine, "tesseract", i, [d[0] * r, d[1] * r, d[2] * r]);
    }
    // Orbitales : l'étoile centrale (sphère dense) + rayons
    {
      const d = onSphere(rng);
      const r = rng() < 0.7 ? 0.5 * (1 - Math.abs(gauss(rng)) * 0.04) : 0.52 + Math.pow(rng(), 2) * 0.9;
      both(spine, "orbital", i, [d[0] * r, d[1] * r, d[2] * r]);
    }
    // Vortex : colonne centrale qui s'évase + anneau de débris au sommet
    if (rng() < 0.65) {
      const t = rng();
      const r = vRadius(t) * 0.12 * Math.sqrt(rng());
      const a = rng() * Math.PI * 2;
      both(spine, "vortex", i, [r * Math.cos(a), V_Y0 + t * V_H, r * Math.sin(a)]);
    } else {
      const a = rng() * Math.PI * 2;
      const r = vRadius(1) * (1.08 + Math.abs(gauss(rng)) * 0.12);
      both(spine, "vortex", i, [r * Math.cos(a), V_Y0 + V_H + gauss(rng) * 0.08, r * Math.sin(a)]);
    }
    // Tore : anneau de plasma au cœur du tube
    both(spine, "torus", i, torusPoint(rng() * Math.PI * 2, rng() * Math.PI * 2, 0.16 * Math.sqrt(rng())));
  }
  for (let i = 0; i < body.count; i++) {
    // Tesseract : « pluie numérique » en tirets verticaux autour de la matrice
    {
      const col = Math.floor(rng() * 220);
      const cr = mulberryLike(col);
      const x = (cr[0] * 2 - 1) * 9;
      const z = (cr[1] * 2 - 1) * 9;
      let y = 0;
      for (let tries = 0; tries < 6; tries++) {
        y = (rng() * 2 - 1) * 6;
        if (((y * 0.7 + cr[2] * 10) % 1 + 1) % 1 < 0.35) break;
      }
      both(body, "tesseract", i, [x, y, z]);
    }
    // Orbitales : essaim de Dyson (quadrillage pointillé d'une grande sphère)
    {
      const R = 5.8;
      let lat: number;
      let lon: number;
      if (rng() < 0.5) {
        lat = (Math.floor(rng() * 7) - 3) * (Math.PI / 9);
        lon = rng() * Math.PI * 2;
      } else {
        lon = Math.floor(rng() * 18) * (Math.PI / 9);
        lat = (rng() * 2 - 1) * (Math.PI / 2) * 0.95;
      }
      both(body, "orbital", i, [R * Math.cos(lat) * Math.cos(lon), R * Math.sin(lat), R * Math.cos(lat) * Math.sin(lon)]);
    }
    // Vortex : débris projetés autour du sommet + nuage de poussière à la pointe
    if (rng() < 0.6) {
      const t = 0.55 + rng() * 0.45;
      const a = rng() * Math.PI * 2;
      const r = vRadius(t) * (1.15 + Math.pow(rng(), 2) * 0.9);
      both(body, "vortex", i, [r * Math.cos(a), V_Y0 + t * V_H + gauss(rng) * 0.4, r * Math.sin(a)]);
    } else {
      const a = rng() * Math.PI * 2;
      const r = Math.pow(rng(), 0.6) * 3.2;
      both(body, "vortex", i, [r * Math.cos(a), V_Y0 - 0.15 + gauss(rng) * 0.06, r * Math.sin(a)]);
    }
    // Tore : bobines du tokamak (anneaux autour du tube) + solénoïde central
    if (rng() < 0.75) {
      const coil = Math.floor(rng() * 18);
      both(body, "torus", i, torusPoint((coil / 18) * Math.PI * 2, rng() * Math.PI * 2, TOR_A * 1.38));
    } else {
      const a = rng() * Math.PI * 2;
      both(body, "torus", i, [0.35 * Math.cos(a), (rng() * 2 - 1) * 2, 0.35 * Math.sin(a)]);
    }
  }
  // Tore : lignes de champ fermées (hélices) dessinées par la couche « nerfs »
  const segs = Math.floor(nerves.count / 2 / TOR_FIELD_LINES);
  for (let line = 0; line < TOR_FIELD_LINES && segs > 0; line++) {
    for (let s = 0; s < segs; s++) {
      const v = (line * segs + s) * 2;
      const at = (k: number): Vec3 => {
        const phi = (k / segs) * Math.PI * 2;
        return torusPoint(phi, (line / TOR_FIELD_LINES) * Math.PI * 2 + TOR_Q * phi, TOR_A * 1.04);
      };
      put(nerves.pos.torus, v, at(s));
      put(nerves.pos.torus, v + 1, at(s + 1));
    }
  }
}

/** Petit aléa stable par colonne (pluie numérique). */
function mulberryLike(seed: number): Vec3 {
  const f = (k: number) => {
    const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return [f(1), f(2), f(3)];
}

/** Paramètre 0..1 « d'un bout à l'autre » (dégradé de couleurs). */
export function extraShapeAxis(shape: ExtraShape, x: number, y: number, z: number): number {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  switch (shape) {
    case "tesseract":
      return c(Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) / T_OUT);
    case "orbital":
      return c(Math.hypot(x, y, z) / 4);
    case "vortex":
      return c((y - V_Y0) / V_H);
    case "torus":
      return (Math.atan2(z, x) + Math.PI) / (Math.PI * 2);
  }
}
