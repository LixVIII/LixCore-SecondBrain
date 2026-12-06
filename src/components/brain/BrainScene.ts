import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/** Remplace les pixels NaN / infinis par du noir et borne les valeurs extrêmes, avant le bloom. */
const NAN_GUARD_SHADER = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0);
      gl_FragColor = clamp(c, 0.0, 64.0);
    }
  `,
};
import { areaOfFolder, inFolder, ROOT_FOLDER, type BrainData } from "../../lib/brainGraph";
import {
  applySpread,
  ROOT_SPECS,
  shapeAxis,
  IDENTITY_XFORM,
  SHAPE_OPTION_UI,
  SHAPE_SPECS,
  shapeTransform,
  type BrainLayout,
  type LayerVisibility,
  type PointSet,
  type ShapeId,
  type ShapeOptions,
  type ShapeXform,
  type Vec3,
} from "../../lib/brainLayout";
import { MAX_DENSITY, TIME_GRADIENT, type BrainSettings } from "../../lib/brainSettings";
import { Backdrop } from "./Backdrop";

/**
 * Moteur Three.js du Brain View (impératif, piloté par BrainCanvas).
 *
 * Chaque couche garde deux jeux de positions : « from » (attribut position) et « to »
 * (attribut aPosB). Le shader les mélange selon uMorph et applique la rotation propre
 * de chaque forme (disque képlérien du trou noir, galaxie...). Pour changer de forme,
 * on « photographie » la position courante dans « from » puis on vise la nouvelle forme :
 * les transitions s'enchaînent sans à-coup, même interrompues.
 */

// Rechargement à chaud : une scène déjà créée garderait l'ancien code → rechargement complet
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());

export interface BrainFocus {
  /** Dossier mis en avant (chemin relatif, ou ROOT_FOLDER), ou null. */
  folder: string | null;
  /** Fiche sélectionnée (son voisinage est mis en avant), ou null. */
  note: number | null;
  /** Fiches trouvées par la recherche, ou null si pas de recherche. */
  matches: Set<number> | null;
}

export interface BrainSceneCallbacks {
  onHover: (note: number | null, x: number, y: number) => void;
  onSelect: (note: number | null) => void;
  onOpen: (note: number) => void;
  /** Clic sur le nœud racine MAIN. */
  onRoot?: () => void;
  /** Survol du nœud racine MAIN (position écran), null quand on le quitte. */
  onRootHover?: (at: { x: number; y: number } | null) => void;
  /** Survol / clic d'un point-dossier (index dans data.folders). */
  onFolderHover?: (folder: number | null, x: number, y: number) => void;
  onFolder?: (folder: number) => void;
}

type LayerKey = keyof LayerVisibility;

const BACKGROUND = 0x050505;
const DIM = 0.06;
const DEFAULT_FOV = 45;
const DEG = Math.PI / 180;

/**
 * Rendu adaptatif : tout est calibré pour une vue de REF_VIEW_HEIGHT px CSS de haut.
 * Particules, halos, épaisseur apparente des liens et étiquettes suivent la hauteur réelle
 * de la vue : la forme garde exactement les mêmes proportions en 1080p, 1440p, 4K,
 * sur un petit portable, ou avec un zoom Windows de 100 % à 250 %.
 */
const REF_VIEW_HEIGHT = 900;
/** Plafond de pixels du rendu (≈ 4K) : au-delà, on réduit la définition interne plutôt que les FPS. */
const MAX_RENDER_PIXELS = 3840 * 2160;
/** Étiquettes : on suit l'écran, mais sans devenir illisibles sur une toute petite fenêtre. */
const LABEL_SCALE_MIN = 0.8;
const LABEL_SCALE_MAX = 2.4;

/** Visibilité des couches d'une forme, avec les réglages « matière » / « signature ». */
function composeVisibility(shape: ShapeId, o: ShapeOptions): LayerVisibility {
  const vis = { ...SHAPE_SPECS[shape].vis };
  vis.brain *= o.dust;
  vis[SHAPE_OPTION_UI[shape].accentLayer] *= o.accent;
  return vis;
}

const xformOf = (shape: ShapeId, o: ShapeOptions, phase = 0): ShapeXform => ({
  phase,
  kepler: SHAPE_SPECS[shape].kepler,
  tilt: o.tilt * DEG,
  scale: o.scale,
});

/* ---------- shaders ---------- */

const SHAPE_GLSL = /* glsl */ `
  uniform float uMorph;
  uniform vec4 uShapeA; // phase, kepler, tilt, scale
  uniform vec4 uShapeB;
  uniform float uCamAz;
  // Points « lentille » (arches du trou noir) : face caméra au lieu de tourner avec le disque.
  // Absents de la géométrie = 0 (comportement normal).
  attribute float aLensA;
  attribute float aLensB;

  vec3 shapeT(vec3 p, vec4 s, float lens) {
    p *= s.w;
    float r = length(p.xz) / s.w;
    float kep = 1.4 / pow(max(r, 0.4), 1.5);
    float edge = smoothstep(0.25, 0.6, r + (1.0 - s.y));
    float a = mix(s.x * (1.0 + (kep - 1.0) * s.y) * edge, -uCamAz, lens);
    float c = cos(a);
    float sn = sin(a);
    vec3 q = vec3(c * p.x - sn * p.z, p.y, sn * p.x + c * p.z);
    float ct = cos(s.z);
    float st = sin(s.z);
    return vec3(q.x, q.y * ct - q.z * st, q.y * st + q.z * ct);
  }

  // Brouillard de profondeur (façon FogExp2) : au-delà du pivot MAIN, les points s'estompent dans le noir
  uniform float uFog;
  uniform float uFogNear;
  float fogFactor(float depth) {
    float d = max(0.0, depth - uFogNear) * uFog;
    return exp(-d * d);
  }

  vec3 morphed(vec3 a, vec3 b) {
    float m = smoothstep(0.0, 1.0, uMorph);
    return mix(shapeT(a, uShapeA, aLensA), shapeT(b, uShapeB, aLensB), m);
  }
`;

const POINT_VERTEX = /* glsl */ `
  ${SHAPE_GLSL}
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uPulse;
  uniform float uSpeed;
  uniform float uCut;
  uniform float uVisA;
  uniform float uVisB;
  uniform float uOpacity;
  attribute vec3 aPosB;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aActive;
  attribute float aBirth;
  attribute float aExcite;
  attribute float aHeat;
  uniform float uHeat;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float m = smoothstep(0.0, 1.0, uMorph);
    vec3 p = morphed(position, aPosB);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // Heatmap : modifiée < 24 h = halo qui bat, ancienne = atténuée
    float heat = aHeat * uHeat;
    float hot = max(heat, 0.0);
    float beat = 0.5 + 0.5 * sin(uTime * 3.2 + aPhase);
    float heatGain = 1.0 + hot * (0.9 + 0.9 * beat) + min(heat, 0.0);
    float t = uTime * (0.3 + uSpeed);
    float pulse = 1.0 + uPulse * 0.55 * sin(t * 1.6 + aPhase);
    // « influx nerveux » : une vague lumineuse qui descend le long de la forme
    float wave = uPulse * pow(max(0.0, sin(p.y * 0.9 + t * 1.3)), 24.0) * 1.6;
    // Replay du temps : apparition + éclair de naissance
    float born = smoothstep(aBirth - 0.012, aBirth, uCut);
    float flash = born * (1.0 - smoothstep(0.0, 0.05, uCut - aBirth));
    vAlpha = aActive * mix(uVisA, uVisB, m) * uOpacity * born * fogFactor(-mv.z);
    vColor = aColor * (pulse + wave + flash * 2.5 + aExcite * 3.0) * heatGain;
    float size = aSize * uSize * (0.9 + 0.1 * pulse) * (1.0 + flash * 1.5 + aExcite * 1.8) * (1.0 + hot * (0.35 + 0.5 * beat));
    gl_PointSize = max(1.0, size * uPixelRatio * (40.0 / -mv.z));
    gl_Position = projectionMatrix * mv;
    // Point éteint (hors sélection, pas encore né…) : rejeté hors écran, aucun pixel à dessiner
    if (vAlpha < 0.0005) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
    }
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    // Particule « étoile » : cœur net et légèrement blanchi + halo doux qui s'éteint au bord
    float core = exp(-d * d * 14.0);
    float halo = pow(max(1.0 - d, 0.0), 2.2) * 0.85;
    float a = (core * 0.9 + halo) * vAlpha;
    vec3 col = mix(vColor, vec3(max(vColor.r, max(vColor.g, vColor.b))), core * 0.28);
    gl_FragColor = vec4(col * a, a);
  }
`;

const LINE_VERTEX = /* glsl */ `
  ${SHAPE_GLSL}
  uniform float uTime;
  uniform float uPulse;
  uniform float uSpeed;
  uniform float uCut;
  uniform float uVisA;
  uniform float uVisB;
  uniform float uOpacity;
  uniform float uFolder;
  uniform float uLineGain;
  attribute vec3 aPosB;
  attribute vec3 aColor;
  attribute float aActive;
  attribute float aKind;
  attribute float aPhase;
  attribute float aBirth;
  attribute float aExcite;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float m = smoothstep(0.0, 1.0, uMorph);
    vec3 p = morphed(position, aPosB);
    float flicker = 1.0 + uPulse * 0.6 * sin(uTime * (0.3 + uSpeed) * 2.2 + aPhase);
    float born = smoothstep(aBirth - 0.012, aBirth, uCut);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // uLineGain : les lignes WebGL font toujours 1 px → plus lumineuses sur les écrans très définis
    vAlpha = (aActive + aExcite * 2.0) * mix(uVisA, uVisB, m) * uOpacity * mix(1.0, uFolder, aKind) * born * fogFactor(-mv.z) * uLineGain;
    vColor = aColor * (flicker + aExcite * 2.5);
    gl_Position = projectionMatrix * mv;
  #ifdef CULL_HIDDEN
    // Segment éteint : ses deux extrémités ont le même état (pas d'excitation sur ces couches)
    // → rejeté hors écran sans aucun coût de remplissage
    if (aActive * born < 0.0005) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #endif
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    gl_FragColor = vec4(vColor * vAlpha, vAlpha);
  }
`;

/** Liens du dossier sélectionné : tracé progressif + flux lumineux le long de chaque lien. */
const FOLDER_LINK_VERTEX = /* glsl */ `
  ${SHAPE_GLSL}
  uniform float uCut;
  uniform float uOpacity;
  uniform float uLineGain;
  attribute vec3 aPosB;
  attribute vec3 aColor;
  attribute float aT;
  attribute float aBirth;
  varying vec3 vColor;
  varying float vT;
  varying float vAlpha;

  void main() {
    vec3 p = morphed(position, aPosB);
    vT = aT;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vAlpha = uOpacity * smoothstep(aBirth - 0.012, aBirth, uCut) * fogFactor(-mv.z) * uLineGain;
    gl_Position = projectionMatrix * mv;
  }
`;

const FOLDER_LINK_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uFlow;
  uniform float uAppear;
  varying vec3 vColor;
  varying float vT;
  varying float vAlpha;

  void main() {
    if (vT > uAppear) discard; // le lien se dessine de la fiche vers sa voisine
    float pulse = 0.0;
    if (uFlow > 0.0) {
      float x = fract(vT - uTime * uFlow * 0.6);
      pulse = pow(smoothstep(0.7, 1.0, x), 3.0) * 2.5;
    }
    float head = smoothstep(uAppear - 0.08, uAppear, vT) * step(uAppear, 0.999) * 2.0; // pointe brillante
    float a = vAlpha * (0.55 + pulse + head);
    gl_FragColor = vec4(vColor * a, a);
  }
`;

/** Halo du cœur : noyau éblouissant, couronne qui respire et rayons qui tournent. */
const CORE_VERTEX = /* glsl */ `
  uniform float uSize;
  uniform float uPixelRatio;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * uPixelRatio * (220.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const CORE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float ang = atan(c.y, c.x);
    float beat = 0.82 + 0.18 * pow(max(0.5 + 0.5 * sin(uTime * 2.4), 0.0), 3.0); // battement
    float core = exp(-d * d * 60.0) * 3.5;
    float halo = exp(-d * d * 7.0) * 0.9 * beat;
    float rd = (d - 0.42 * beat) * 18.0;
    float ring = exp(-rd * rd) * 0.35; // pas de pow() sur un nombre négatif (NaN sous Windows)
    float rays = (pow(abs(cos(ang * 4.0 + uTime * 0.25)), 40.0) + pow(abs(cos(ang * 7.0 - uTime * 0.4)), 60.0) * 0.6)
      * exp(-d * 2.5) * 0.9;
    float a = (core + halo + ring + rays) * uIntensity * smoothstep(1.0, 0.6, d);
    vec3 col = mix(uColor, vec3(1.0), clamp(core * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a);
  }
`;

/**
 * Flux nerveux (survol / dossier mis en avant) : les positions sont recalculées
 * côté CPU à chaque image, le tracé part du nœud source (aT = 0) vers la cible (aT = 1)
 * et se propage niveau par niveau (aDelay).
 */
const FLOW_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aT;
  attribute float aDelay;
  varying vec3 vColor;
  varying float vT;
  varying float vDelay;
  void main() {
    vColor = aColor;
    vT = aT;
    vDelay = aDelay;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLOW_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uAppear;
  uniform float uOpacity;
  uniform float uLineGain;
  varying vec3 vColor;
  varying float vT;
  varying float vDelay;
  void main() {
    float reach = clamp((uAppear - vDelay) * 2.2, 0.0, 1.0);
    if (vT > reach) discard;
    float x = fract(vT * 1.6 - uTime * 0.9 - vDelay);
    float pulse = pow(smoothstep(0.55, 1.0, x), 4.0) * 3.0;
    float head = smoothstep(reach - 0.12, reach, vT) * step(reach, 0.999) * 2.5;
    float a = uOpacity * uLineGain * (0.4 + pulse + head);
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const SPARK_VERTEX = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vColor = aColor;
    vAlpha = aAlpha;
    gl_PointSize = max(1.0, uSize * uPixelRatio * (40.0 / -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0 || vAlpha <= 0.001) discard;
    float a = (exp(-d * d * 9.0) * 1.6 + exp(-d * d * 40.0) * 2.0) * vAlpha;
    gl_FragColor = vec4(mix(vColor, vec3(1.0), exp(-d * d * 40.0) * 0.6) * a, a);
  }
`;

/** Étoile repère d'une fiche épinglée : cœur éclatant + 4 branches qui tournent doucement. */
const PIN_COLOR = "#ffd76a";
const PIN_VERTEX = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSize;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(uSize * uPixelRatio * (40.0 / -mv.z), 12.0 * uPixelRatio, 64.0 * uPixelRatio);
    gl_Position = projectionMatrix * mv;
  }
`;
const PIN_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float ang = uTime * 0.3;
    vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * c * 2.0;
    float spikes = exp(-abs(q.x) * 28.0) * exp(-abs(q.y) * 2.5) + exp(-abs(q.y) * 28.0) * exp(-abs(q.x) * 2.5);
    float core = exp(-d * d * 30.0) * 1.6 + exp(-d * d * 6.0) * 0.35;
    float pulse = 0.85 + 0.15 * sin(uTime * 2.0);
    float a = (core + spikes * 0.9) * pulse * smoothstep(1.0, 0.7, d);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), clamp(core * 0.4, 0.0, 1.0)) * a, a);
  }
`;
/** Arête de flux : nœud source → nœud cible (0 = fiche, 1 = dossier, 2 = racine MAIN). */
interface FlowEdge {
  ka: number;
  ia: number;
  kb: number;
  ib: number;
  /** Retard de propagation (niveau dans l'arborescence). */
  delay: number;
  offset: number;
}

const FLOW_MAX_EDGES = 900;
/** Filaments transversaux : segments par arc, nombre maximal d'arcs. */
const CROSS_SEG = 8;
const CROSS_MAX = 8000;
/** Onde de choc (écriture externe / MCP) : durée du trajet MAIN → fiche, longueur de la traîne. */
const SHOCK_SECONDS = 1.15;
const SHOCK_TRAIL = 12;
const SHOCK_MAX = 48;

const SHOCK_LINE_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const SHOCK_LINE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(vColor * vAlpha, vAlpha);
  }
`;
const SPARKS_PER_EDGE = 2;

/* ---------- uniforms partagés ---------- */

type Uniform<T> = { value: T };

interface SharedUniforms {
  uMorph: Uniform<number>;
  uTime: Uniform<number>;
  uShapeA: Uniform<THREE.Vector4>;
  uShapeB: Uniform<THREE.Vector4>;
  uSize: Uniform<number>;
  uPixelRatio: Uniform<number>;
  uPulse: Uniform<number>;
  uSpeed: Uniform<number>;
  uCut: Uniform<number>;
  /** Azimut de la caméra autour de la forme (arches de lentille du trou noir). */
  uCamAz: Uniform<number>;
  /** Brouillard : densité et profondeur où il commence (le pivot). */
  uFog: Uniform<number>;
  uFogNear: Uniform<number>;
  /** Heatmap d'activité (0 = coupée, 1 = active). */
  uHeat: Uniform<number>;
  /** Compensation de luminosité des lignes (1 px fixe) selon la définition de l'écran. */
  uLineGain: Uniform<number>;
}

/** Fait converger `current` vers `target` ; renvoie true si quelque chose a bougé. */
function easeArray(current: Float32Array, target: Float32Array, k: number): boolean {
  let moved = false;
  for (let i = 0; i < current.length; i++) {
    const d = target[i] - current[i];
    if (d === 0) continue;
    current[i] = Math.abs(d) > 0.002 ? current[i] + d * k : target[i];
    moved = true;
  }
  return moved;
}

const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInCubic = (t: number) => t * t * t;

/* ---------- couches ---------- */

class Layer {
  readonly geo = new THREE.BufferGeometry();
  readonly object: THREE.Points | THREE.LineSegments;
  readonly material: THREE.ShaderMaterial;
  readonly from: Float32Array;
  readonly to: Float32Array;
  readonly color: Float32Array;
  readonly active: Float32Array;
  readonly target: Float32Array;
  readonly excite: Float32Array;
  readonly birth: Float32Array;
  /** Point « lentille » dans la position de départ / d'arrivée (arches du trou noir). */
  readonly lensFrom: Float32Array;
  readonly lensTo: Float32Array;
  private exciting = false;

  constructor(
    readonly count: number,
    readonly key: LayerKey,
    kind: "points" | "lines",
    shared: SharedUniforms,
    opacity: number,
    extra: {
      size?: Float32Array;
      rand?: Float32Array;
      kinds?: Float32Array;
      birth?: Float32Array;
      /** Lignes jamais « excitées » : les segments éteints peuvent être rejetés (GPU). */
      cull?: boolean;
    },
  ) {
    const n = count;
    this.from = new Float32Array(n * 3);
    this.to = new Float32Array(n * 3);
    this.color = new Float32Array(n * 3);
    this.active = new Float32Array(n).fill(1);
    this.target = new Float32Array(n).fill(1);
    this.excite = new Float32Array(n);
    this.birth = extra.birth ?? new Float32Array(n);
    this.lensFrom = new Float32Array(n);
    this.lensTo = new Float32Array(n);
    const phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      phase[i] = (extra.rand ? extra.rand[i] : Math.random()) * Math.PI * 2;
      if (kind === "lines" && i % 2 === 1) phase[i] = phase[i - 1];
    }

    const g = this.geo;
    g.setAttribute("position", new THREE.BufferAttribute(this.from, 3));
    g.setAttribute("aPosB", new THREE.BufferAttribute(this.to, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.color, 3));
    g.setAttribute("aActive", new THREE.BufferAttribute(this.active, 1));
    g.setAttribute("aExcite", new THREE.BufferAttribute(this.excite, 1));
    g.setAttribute("aBirth", new THREE.BufferAttribute(this.birth, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    g.setAttribute("aLensA", new THREE.BufferAttribute(this.lensFrom, 1));
    g.setAttribute("aLensB", new THREE.BufferAttribute(this.lensTo, 1));
    if (kind === "points") g.setAttribute("aSize", new THREE.BufferAttribute(extra.size ?? new Float32Array(n).fill(1), 1));
    else g.setAttribute("aKind", new THREE.BufferAttribute(extra.kinds ?? new Float32Array(n), 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uVisA: { value: 1 },
        uVisB: { value: 1 },
        uOpacity: { value: opacity },
        uFolder: { value: 1 },
      },
      defines: kind === "lines" && extra.cull ? { CULL_HIDDEN: 1 } : {},
      vertexShader: kind === "points" ? POINT_VERTEX : LINE_VERTEX,
      fragmentShader: kind === "points" ? POINT_FRAGMENT : LINE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.object = kind === "points" ? new THREE.Points(g, this.material) : new THREE.LineSegments(g, this.material);
    this.object.frustumCulled = false;
  }

  /**
   * from ← position actuellement affichée. `baked` : rotation propre (et orientation
   * des points lentille) incluse — sinon on reste dans le repère local de la forme.
   */
  snapshot(e: number, a: ShapeXform, b: ShapeXform, baked: boolean, camAz: number) {
    const pa: Vec3 = [0, 0, 0];
    const pb: Vec3 = [0, 0, 0];
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      const la = baked ? this.lensFrom[i] : 0;
      const lb = baked ? this.lensTo[i] : 0;
      shapeTransform(this.from[k], this.from[k + 1], this.from[k + 2], a, pa, la, camAz);
      shapeTransform(this.to[k], this.to[k + 1], this.to[k + 2], b, pb, lb, camAz);
      this.from[k] = pa[0] + (pb[0] - pa[0]) * e;
      this.from[k + 1] = pa[1] + (pb[1] - pa[1]) * e;
      this.from[k + 2] = pa[2] + (pb[2] - pa[2]) * e;
    }
    // Rotation « cuite » : plus rien à orienter ; sinon même forme, mêmes points lentille
    if (baked) this.lensFrom.fill(0);
    else this.lensFrom.set(this.lensTo);
  }

  positionsChanged() {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aPosB.needsUpdate = true;
    this.geo.attributes.aLensA.needsUpdate = true;
    this.geo.attributes.aLensB.needsUpdate = true;
  }

  colorsChanged() {
    this.geo.attributes.aColor.needsUpdate = true;
  }

  setVisibility(a: number, b: number) {
    this.material.uniforms.uVisA.value = a;
    this.material.uniforms.uVisB.value = b;
  }

  step(k: number, dt: number) {
    if (easeArray(this.active, this.target, k)) this.geo.attributes.aActive.needsUpdate = true;
    if (this.exciting) {
      const decay = Math.exp(-dt * 0.8);
      let any = false;
      for (let i = 0; i < this.count; i++) {
        if (this.excite[i] > 0.01) {
          this.excite[i] *= decay;
          any = true;
        } else this.excite[i] = 0;
      }
      this.exciting = any;
      this.geo.attributes.aExcite.needsUpdate = true;
    }
  }

  setExcite(i: number, v: number) {
    if (v > this.excite[i]) this.excite[i] = v;
    this.exciting = true;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}

/* ---------- couleurs ---------- */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

class Palette {
  private readonly grad = TIME_GRADIENT.map((h) => new THREE.Color(h));
  private readonly white = new THREE.Color(1, 1, 1);

  timeColor(u: number, out: THREE.Color) {
    const x = clamp01(u) * (this.grad.length - 1);
    const i = Math.min(this.grad.length - 2, Math.floor(x));
    return out.copy(this.grad[i]).lerp(this.grad[i + 1], x - i);
  }

  rainbow(r: number, out: THREE.Color) {
    return out.setHSL(r, 0.95, 0.6, THREE.SRGBColorSpace);
  }

  toWhite(c: THREE.Color, k: number, out: THREE.Color) {
    return out.copy(c).lerp(this.white, k);
  }
}

function writeColor(arr: Float32Array, i: number, c: THREE.Color, scale = 1) {
  arr[i * 3] = c.r * scale;
  arr[i * 3 + 1] = c.g * scale;
  arr[i * 3 + 2] = c.b * scale;
}

/* ---------- caméra ---------- */

interface CameraTween {
  t: number;
  dur: number;
  ease: (t: number) => number;
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  fromFov: number;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  toFov: number;
  /** Fiche suivie pendant le trajet (elle peut tourner avec la forme). */
  track: number | null;
  trackOffset: THREE.Vector3 | null;
  resolve: (() => void) | null;
}

/* ---------- scène ---------- */

export class BrainScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.05, 200);
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly horizon: THREE.Mesh;
  private readonly labelRoot: HTMLDivElement;
  private readonly selectionLabel: HTMLDivElement;
  /** Fiche dont le nom est affiché par l'étiquette de sélection (clic = ouvrir). */
  private selectionLabelNote: number | null = null;
  private readonly resizeObserver: ResizeObserver;
  private readonly clock = new THREE.Clock();
  private readonly palette = new Palette();

  private readonly shared: SharedUniforms = {
    uMorph: { value: 1 },
    uTime: { value: 0 },
    uShapeA: { value: new THREE.Vector4(0, 0, 0, 1) },
    uShapeB: { value: new THREE.Vector4(0, 0, 0, 1) },
    uSize: { value: 1 },
    uPixelRatio: { value: 1 },
    uPulse: { value: 0.5 },
    uSpeed: { value: 1 },
    uCut: { value: 2 },
    uCamAz: { value: 0 },
    uFog: { value: 0 },
    uFogNear: { value: 15 },
    uHeat: { value: 1 },
    uLineGain: { value: 1 },
  };

  private data: BrainData | null = null;
  private layout: BrainLayout | null = null;
  private layers: {
    notes: Layer;
    brain: Layer;
    spine: Layer;
    body: Layer;
    links: Layer;
    nerves: Layer;
    folders: Layer;
    hierarchy: Layer;
    /** Filaments transversaux (#tags partagés, [[liens]] entre dossiers) en arcs. */
    cross: Layer;
  } | null = null;
  private crossPairs: [number, number][] = [];
  /** Atténuation automatique des liens selon la densité du graphe (1 = vault peu maillé). */
  private linkDensityGain = 1;
  /** Ciel étoilé + nébuleuse d'ambiance. */
  private readonly backdrop: Backdrop;
  /** Fiches épinglées (étoiles repères). */
  private pinned: number[] = [];
  private pinFx: { points: THREE.Points; geo: THREE.BufferGeometry; material: THREE.ShaderMaterial; labels: HTMLElement[] } | null = null;
  /** Meilleur résultat de la recherche (chemin lumineux depuis MAIN), ou null. */
  private searchNote: number | null = null;
  /** Distance caméra de la vue d'ensemble. */
  private overviewDist = 15;
  /** 0 = #tag partagé, 1 = [[lien]] entre dossiers différents. */
  private crossKind: number[] = [];
  /** Ondes de choc en cours (écriture détectée) : fiche visée + avancement 0..1. */
  private shocks: { note: number; t: number; arrived: boolean }[] = [];
  private shockFx: {
    lines: THREE.LineSegments;
    sparks: THREE.Points;
    linePos: Float32Array;
    lineColor: Float32Array;
    lineAlpha: Float32Array;
    sparkPos: Float32Array;
    sparkColor: Float32Array;
    sparkAlpha: Float32Array;
  } | null = null;
  /** Éclat bref du halo de MAIN au départ d'une onde. */
  private coreBurst = 0;
  /**
   * Arborescence : [type, index] pour chaque extrémité.
   * type 0 = fiche, 1 = dossier, 2 = racine MAIN.
   */
  private hierEdges: [number, number, number, number][] = [];
  private hoveredFolder: number | null = null;
  /** Flux nerveux du nœud survolé (ou du dossier mis en avant). */
  private flow: {
    key: string;
    persistent: boolean;
    edges: FlowEdge[];
    appear: number;
    lines: THREE.LineSegments;
    lgeo: THREE.BufferGeometry;
    lmat: THREE.ShaderMaterial;
    sparks: THREE.Points;
    sgeo: THREE.BufferGeometry;
    smat: THREE.ShaderMaterial;
    pos: Float32Array;
    sparkPos: Float32Array;
    sparkAlpha: Float32Array;
  } | null = null;
  private readonly flowA = new THREE.Vector3();
  private readonly flowB = new THREE.Vector3();
  private linkPairs: [number, number][] = [];
  /** Liens du dossier sélectionné (b = -1 : centre du dossier). */
  private folderLinks: {
    object: THREE.LineSegments;
    geo: THREE.BufferGeometry;
    material: THREE.ShaderMaterial;
    pairs: [number, number][];
    members: number[];
    from: Float32Array;
    to: Float32Array;
    color: Float32Array;
  } | null = null;
  private labels: HTMLDivElement[] = [];
  /** Point-dossier de chaque zone (-1 : fiches posées dans MAIN), pour y accrocher son étiquette. */
  private areaFolder: number[] = [];
  private labelFrom = new Float32Array(0);
  private labelTo = new Float32Array(0);
  /** Centres des zones (départ / arrivée), pour les racines du cœur. */
  private centerFrom = new Float32Array(0);
  private centerTo = new Float32Array(0);

  // Cœur (fiche racine)
  /** Nœud racine MAIN (virtuel) : position de départ / d'arrivée dans la forme. */
  private rootFrom = new Float32Array(3);
  /** Centre de la forme (pivot de la caméra) : départ / arrivée, repère local. */
  private pivotFrom = new Float32Array(3);
  private pivotTo = new Float32Array(3);
  /** Fiches du dossier mis en avant : le pivot de la caméra suit leur centre (null = centre de la forme). */
  private focusNotes: number[] | null = null;
  private rootTo = new Float32Array(3);
  private readonly coreGlow: THREE.Points;
  private readonly coreLabel: HTMLDivElement;
  private coreRoots: { object: THREE.LineSegments; geo: THREE.BufferGeometry; material: THREE.ShaderMaterial; from: Float32Array; to: Float32Array; color: Float32Array } | null = null;

  // Transition de forme
  private shape: ShapeId = "brain";
  private spread = 0;
  /** Transformation de la forme de départ (identité après une « photo »). */
  private xfA: ShapeXform = { ...IDENTITY_XFORM };
  /** Transformation de la forme visée ; tilt/scale glissent vers leurs cibles. */
  private xfB: ShapeXform = { ...IDENTITY_XFORM };
  private tiltTarget = 0;
  private scaleTarget = 1;
  private visA: LayerVisibility = SHAPE_SPECS.brain.vis;
  private visB: LayerVisibility = { ...SHAPE_SPECS.brain.vis };
  private visBTarget: LayerVisibility = SHAPE_SPECS.brain.vis;
  private morphDur = 1.4;
  /** Échelle du vault (gros vault = formes plus grandes) : horizon, halo de MAIN. */
  private horizonScale = 1;
  /** true = la caméra cadre la forme entière et se recale quand elle change. */
  private framingAll = true;

  private settings: BrainSettings | null = null;
  private focus: BrainFocus = { folder: null, note: null, matches: null };
  private running = false;
  private frame = 0;
  private width = 1;
  private height = 1;
  /** Ratio d'écran (DPI / zoom Windows) au dernier redimensionnement. */
  private dpr = 0;
  /** Échelle de la vue par rapport à REF_VIEW_HEIGHT (hauteur CSS). */
  private viewScale = 1;
  /** Échelle des étiquettes et des zones de clic (bornée pour rester lisible). */
  private uiScale = 1;
  /** Facteur de cadrage de la caméra pour le ratio actuel (1 / sin(champ utile / 2)). */
  private fitFactor = 0;

  // Caméra
  private tween: CameraTween | null = null;
  private follow: number | null = null;
  private savedView: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;

  // Pointeur
  private pointer: { x: number; y: number } | null = null;
  private pointerDirty = false;
  private downAt: { x: number; y: number } | null = null;
  private lastClick = { note: -1, at: 0 };
  private hovered: number | null = null;
  private rootHovered = false;

  private readonly tmp: Vec3 = [0, 0, 0];
  private readonly tmpB: Vec3 = [0, 0, 0];
  private readonly tmpVec = new THREE.Vector3();

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: BrainSceneCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(BACKGROUND, 1);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);
    this.shared.uPixelRatio.value = this.renderer.getPixelRatio();

    this.labelRoot = document.createElement("div");
    this.labelRoot.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;";
    container.appendChild(this.labelRoot);

    this.selectionLabel = document.createElement("div");
    this.selectionLabel.className = "brain-selection-label";
    this.selectionLabel.style.display = "none";
    this.selectionLabel.title = "Clic : ouvrir la fiche";
    this.selectionLabel.addEventListener("click", () => {
      if (this.selectionLabelNote !== null) this.callbacks.onOpen(this.selectionLabelNote);
    });
    container.appendChild(this.selectionLabel);

    this.scene.background = new THREE.Color(BACKGROUND);
    this.camera.position.set(0, 0.8, 15.5);

    // Horizon des événements : sphère noire qui masque ce qui passe derrière
    this.horizon = new THREE.Mesh(
      new THREE.SphereGeometry(0.98, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    this.horizon.renderOrder = -1;
    this.horizon.scale.setScalar(0.0001);
    this.scene.add(this.horizon);

    // Halo du cœur : dessiné par-dessus tout (il brille même au fond du trou noir)
    const coreGeo = new THREE.BufferGeometry();
    coreGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3));
    this.coreGlow = new THREE.Points(
      coreGeo,
      new THREE.ShaderMaterial({
        uniforms: {
          uSize: { value: 3 },
          uPixelRatio: this.shared.uPixelRatio,
          uTime: this.shared.uTime,
          uIntensity: { value: 1 },
          uColor: { value: new THREE.Color("#ffd27a") },
        },
        vertexShader: CORE_VERTEX,
        fragmentShader: CORE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.coreGlow.frustumCulled = false;
    this.coreGlow.renderOrder = 10;
    this.coreGlow.visible = false;
    this.scene.add(this.coreGlow);

    this.backdrop = new Backdrop(this.shared);
    this.scene.add(this.backdrop.group);

    this.coreLabel = document.createElement("div");
    this.coreLabel.className = "brain-core-label";
    this.coreLabel.style.display = "none";
    container.appendChild(this.coreLabel);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, -0.3, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 40;
    this.controls.rotateSpeed = 0.6;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Garde-fou : un seul pixel NaN/infini serait étalé par le bloom sur tout l'écran (flash noir)
    this.composer.addPass(new ShaderPass(NAN_GUARD_SHADER));
    // Seuil > 0 : le fond reste noir, seuls les points lumineux « bavent »
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 1, 0.6, 0.08);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  /* =========================================================
   * API
   * ========================================================= */

  setGraph(data: BrainData, layout: BrainLayout) {
    this.disposeGraph();
    this.data = data;
    this.layout = layout;

    const pts = (set: PointSet, key: LayerKey, opacity: number) =>
      new Layer(set.count, key, "points", this.shared, opacity, { size: set.size, rand: set.rand, birth: set.birth });

    this.linkPairs = [...data.wikiLinks, ...data.folderLinks];
    // Vault très maillé (beaucoup de [[liens]] par fiche) : les liens s'atténuent pour laisser voir la forme
    const density = data.wikiLinks.length / Math.max(1, data.notes.length);
    this.linkDensityGain = THREE.MathUtils.clamp(4 / Math.max(1e-3, density), 0.3, 1);
    const kinds = new Float32Array(this.linkPairs.length * 2);
    kinds.fill(1, data.wikiLinks.length * 2);
    const linkBirth = new Float32Array(this.linkPairs.length * 2);
    this.linkPairs.forEach(([a, b], k) => {
      const t = Math.max(data.notes[a].t, data.notes[b].t);
      linkBirth[k * 2] = linkBirth[k * 2 + 1] = t;
    });

    this.layers = {
      notes: pts(layout.notes, "notes", 1),
      brain: pts(layout.brain, "brain", 0.4),
      spine: pts(layout.spine, "spine", 0.9),
      body: pts(layout.body, "body", 0.82),
      links: new Layer(this.linkPairs.length * 2, "links", "lines", this.shared, 0.2, {
        kinds,
        birth: linkBirth,
      }),
      nerves: new Layer(layout.nerves.count, "nerves", "lines", this.shared, 0.22, {
        birth: new Float32Array(layout.nerves.u),
      }),
      // tailles copiées : Folder Scale les réécrit sans toucher au layout
      folders: new Layer(layout.folders.count, "folders", "points", this.shared, 1.15, {
        size: new Float32Array(layout.folders.size),
        rand: layout.folders.rand,
        birth: layout.folders.birth,
      }),
      hierarchy: this.buildHierarchyLayer(data, layout),
      cross: this.buildCrossLayer(data),
    };

    // Heatmap : âge de chaque fiche → éclat (récente) ou atténuation (ancienne)
    {
      const heat = new Float32Array(data.notes.length);
      const now = Date.now();
      const DAY = 24 * 3600e3;
      data.notes.forEach((n, i) => {
        const age = now - n.time;
        heat[i] = age < DAY ? 1 - 0.5 * (age / DAY) : age < 7 * DAY ? 0.15 : age > 30 * DAY ? -0.35 : 0;
      });
      this.layers.notes.geo.setAttribute("aHeat", new THREE.BufferAttribute(heat, 1));
    }

    const L = this.layers;
    this.scene.add(
      L.body.object,
      L.nerves.object,
      L.spine.object,
      L.brain.object,
      L.hierarchy.object,
      L.cross.object,
      L.links.object,
      L.notes.object,
      L.folders.object,
    );

    this.labels = data.areas.map((area) => {
      const el = document.createElement("div");
      el.className = "brain-area-label";
      const dot = document.createElement("span");
      dot.style.background = area.color;
      dot.style.boxShadow = `0 0 6px ${area.color}`;
      el.append(dot, document.createTextNode(area.icon ? `${area.icon} ${area.name}` : area.name));
      this.labelRoot.appendChild(el);
      return el;
    });
    this.areaFolder = data.areas.map((_, ai) => data.folders.findIndex((f) => f.parent === -1 && f.area === ai));
    this.labelFrom = new Float32Array(data.areas.length * 3);
    this.labelTo = new Float32Array(data.areas.length * 3);
    this.centerFrom = new Float32Array(data.areas.length * 3);
    this.centerTo = new Float32Array(data.areas.length * 3);
    // Forme courante, sans animation
    this.fillTargets(this.shape, this.spread);
    for (const layer of Object.values(L)) {
      layer.from.set(layer.to);
      layer.lensFrom.set(layer.lensTo);
      layer.positionsChanged();
    }
    this.controls.maxDistance = 40 * layout.scale;
    this.horizonScale = layout.scale;
    this.labelFrom.set(this.labelTo);
    this.centerFrom.set(this.centerTo);
    this.rootFrom.set(this.rootTo);
    this.pivotFrom.set(this.pivotTo);
    this.buildCoreRoots();
    const opts = this.shapeOpts();
    const phase = this.xfB.phase; // la rotation continue après un recalcul
    this.xfB = xformOf(this.shape, opts, phase);
    this.xfA = { ...this.xfB };
    this.tiltTarget = this.xfB.tilt;
    this.scaleTarget = this.xfB.scale;
    this.visBTarget = composeVisibility(this.shape, opts);
    this.visA = this.visBTarget;
    this.visB = { ...this.visBTarget };
    this.shared.uMorph.value = 1;
    this.applySpecUniforms();

    if (this.settings) this.applySettings(this.settings, true);
    this.applyFocus(true);
    this.rebuildFolderLinks(true);
    // Vault relu : les fiches du dossier mis en avant ont pu changer d'index
    if (this.focus.note !== null && this.focusNotes) {
      this.focusNotes = this.focus.note < data.notes.length ? [this.focus.note] : null;
    } else if (this.focus.folder !== null && this.focusNotes) {
      const folder = this.focus.folder;
      const ids = data.notes.filter((n) => inFolder(n, folder)).map((n) => n.index);
      const step = Math.max(1, Math.floor(ids.length / 400));
      this.focusNotes = ids.filter((_, k) => k % step === 0);
    } else this.focusNotes = null;
    if (this.framingAll && !this.tween) this.fitView(0.6);
  }

  setSettings(s: BrainSettings) {
    this.applySettings(s, false);
  }

  setFocus(focus: BrainFocus) {
    const folderChanged = focus.folder !== this.focus.folder;
    this.focus = focus;
    // Plus rien de mis en avant (ni dossier ni fiche) : le pivot revient au centre de la forme
    if (focus.folder === null && focus.note === null) this.focusNotes = null;
    this.applyFocus(false);
    if (folderChanged) this.rebuildFolderLinks();
  }

  /** Replay du temps : null = tout afficher, sinon 0..1. */
  setTimeCut(cut: number | null) {
    this.shared.uCut.value = cut === null ? 2 : cut;
  }

  /** Activité en direct : fait briller les fiches modifiées et leurs liens. */
  excite(indices: number[]) {
    if (!this.layers || !this.data) return;
    const L = this.layers;
    for (const i of indices) {
      if (i < 0 || i >= L.notes.count) continue;
      L.notes.setExcite(i, 1);
      for (const j of this.data.neighbors[i] ?? []) L.notes.setExcite(j, 0.35);
    }
    this.linkPairs.forEach(([a, b], k) => {
      L.links.setExcite(k * 2, L.notes.excite[a]);
      L.links.setExcite(k * 2 + 1, L.notes.excite[b]);
    });
  }

  /**
   * Onde de choc : une impulsion part de MAIN et file jusqu'à chaque fiche écrite
   * (création / modification détectée sur le disque, par exemple via MCP).
   */
  shockwave(indices: number[]) {
    if (!this.layers) return;
    for (const i of indices) {
      if (i < 0 || i >= this.layers.notes.count) continue;
      if (this.shocks.length >= SHOCK_MAX) this.shocks.shift();
      this.shocks.push({ note: i, t: 0, arrived: false });
    }
    this.coreBurst = 1;
  }

  private ensureShockFx() {
    if (this.shockFx) return this.shockFx;
    const nLine = SHOCK_MAX * 2;
    const nSpark = SHOCK_MAX * SHOCK_TRAIL;
    const mk = (n: number, size: number) => new Float32Array(n * size);
    const linePos = mk(nLine, 3);
    const lineColor = mk(nLine, 3);
    const lineAlpha = mk(nLine, 1);
    const sparkPos = mk(nSpark, 3);
    const sparkColor = mk(nSpark, 3);
    const sparkAlpha = mk(nSpark, 1);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(linePos, 3));
    lg.setAttribute("aColor", new THREE.BufferAttribute(lineColor, 3));
    lg.setAttribute("aAlpha", new THREE.BufferAttribute(lineAlpha, 1));
    const lines = new THREE.LineSegments(
      lg,
      new THREE.ShaderMaterial({
        vertexShader: SHOCK_LINE_VERTEX,
        fragmentShader: SHOCK_LINE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
    sg.setAttribute("aColor", new THREE.BufferAttribute(sparkColor, 3));
    sg.setAttribute("aAlpha", new THREE.BufferAttribute(sparkAlpha, 1));
    const sparks = new THREE.Points(
      sg,
      new THREE.ShaderMaterial({
        uniforms: { uPixelRatio: this.shared.uPixelRatio, uSize: { value: 5 } },
        vertexShader: SPARK_VERTEX,
        fragmentShader: SPARK_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    for (const o of [lines, sparks]) {
      o.frustumCulled = false;
      o.renderOrder = 7;
      this.scene.add(o);
    }
    this.shockFx = { lines, sparks, linePos, lineColor, lineAlpha, sparkPos, sparkColor, sparkAlpha };
    return this.shockFx;
  }

  /** Fait avancer les ondes : traîne lumineuse MAIN → fiche, puis éclat de la fiche à l'arrivée. */
  private updateShocks(dt: number) {
    if (this.shocks.length === 0 && !this.shockFx) return;
    const fx = this.ensureShockFx();
    const L = this.layers;
    fx.lineAlpha.fill(0);
    fx.sparkAlpha.fill(0);
    if (!L || !this.settings?.showNotes) {
      this.shocks = [];
    }
    const root = this.pivot(new THREE.Vector3());
    const target = new THREE.Vector3();
    const col = this.palette.toWhite(this.rootColor(), 0.35, new THREE.Color());
    this.shocks.forEach((sh, k) => {
      sh.t += dt / SHOCK_SECONDS;
      if (!L || sh.note >= L.notes.count) return;
      this.notePosition(sh.note, target);
      const head = Math.min(1, easeInOutCubic(Math.min(1, sh.t)));
      if (sh.t >= 1 && !sh.arrived) {
        sh.arrived = true;
        this.excite([sh.note]); // la fiche s'illumine à l'arrivée
      }
      const fade = sh.t <= 1 ? 1 : Math.max(0, 1 - (sh.t - 1) * 2.5);
      // trait MAIN → fiche, de plus en plus visible puis qui s'efface
      for (let e = 0; e < 2; e++) {
        const p = e === 0 ? root : target;
        fx.linePos.set([p.x, p.y, p.z], (k * 2 + e) * 3);
        fx.lineColor.set([col.r, col.g, col.b], (k * 2 + e) * 3);
        fx.lineAlpha[k * 2 + e] = 0.35 * fade * (e === 0 ? 1 : head);
      }
      // tête lumineuse + traîne
      for (let s = 0; s < SHOCK_TRAIL; s++) {
        const u = head - s * 0.035;
        const idx = k * SHOCK_TRAIL + s;
        if (u < 0 || sh.t > 1.05) continue;
        fx.sparkPos.set(
          [root.x + (target.x - root.x) * u, root.y + (target.y - root.y) * u, root.z + (target.z - root.z) * u],
          idx * 3,
        );
        fx.sparkColor.set([col.r, col.g, col.b], idx * 3);
        fx.sparkAlpha[idx] = (1 - s / SHOCK_TRAIL) * (s === 0 ? 1.6 : 0.9);
      }
    });
    this.shocks = this.shocks.filter((sh) => sh.t < 1.45);
    (fx.sparks.material as THREE.ShaderMaterial).uniforms.uSize.value = 4.5 * (this.settings?.pointSize ?? 1);
    for (const g of [fx.lines.geometry, fx.sparks.geometry]) {
      for (const name of ["position", "aColor", "aAlpha"]) g.attributes[name].needsUpdate = true;
    }
  }

  /** Cadre la caméra sur un ensemble de fiches (vide = vue d'ensemble). */
  frameNotes(indices: number[]) {
    this.follow = null;
    if (!this.layers || indices.length === 0) return this.resetView();
    this.framingAll = false;
    // Dossier mis en avant : le pivot de la caméra devient le centre du dossier (il suit la rotation)
    const step = Math.max(1, Math.floor(indices.length / 400));
    this.focusNotes = indices.filter((_, k) => k % step === 0);
    const center = this.pivot(new THREE.Vector3());
    const pts = indices.map((i) => this.notePosition(i).clone());
    const dists = pts.map((p) => p.distanceTo(center)).sort((a, b) => a - b);
    const radius = Math.max(0.6, dists[Math.floor(dists.length * 0.9)] ?? 0.6);
    const dist = THREE.MathUtils.clamp(radius * this.computeFitFactor() * 1.15, 3, this.controls.maxDistance);
    this.tweenTo(center, dist, DEFAULT_FOV, 0.9, easeInOutCubic);
  }

  /** Centre la caméra sur une fiche : elle devient le pivot (et la caméra la suit si la forme tourne). */
  focusNote(i: number) {
    if (!this.layers) return;
    this.follow = null;
    this.framingAll = false;
    this.focusNotes = [i];
    const center = this.pivot(new THREE.Vector3());
    // Zoom franc vers la fiche, quelle que soit la taille de la forme cadrée
    this.tweenTo(center, Math.min(6 * this.horizonScale, this.overviewDist * 0.38), DEFAULT_FOV, 0.9, easeInOutCubic);
  }

  /** Vue d'ensemble : la caméra cadre toute la forme et la suivra ensuite. */
  resetView() {
    this.follow = null;
    this.focusNotes = null; // tout affiché : le pivot revient au centre de la forme
    this.framingAll = true;
    this.fitView(1.1);
  }

  /**
   * Cadre la forme visée (fiches + matière), en ignorant les 8 % de points les plus
   * éloignés (halos d'étoiles) pour ne pas dézoomer pour rien.
   */
  private fitView(seconds: number) {
    if (!this.layers) return;
    const L = this.layers;
    const xf: ShapeXform = { ...this.xfB, tilt: this.tiltTarget, scale: this.scaleTarget };
    const pts: Vec3[] = [];
    const sample = (layer: Layer, max: number) => {
      const step = Math.max(1, Math.floor(layer.count / max));
      for (let i = 0; i < layer.count; i += step) {
        const k = i * 3;
        pts.push(shapeTransform(layer.to[k], layer.to[k + 1], layer.to[k + 2], xf, [0, 0, 0]));
      }
    };
    if (this.visBTarget.notes > 0) sample(L.notes, 1500);
    if (this.visBTarget.brain > 0.05) sample(L.brain, 1500);
    if (this.visBTarget.spine > 0.05) sample(L.spine, 600);
    if (this.visBTarget.body > 0.05 && this.shape === "brain") sample(L.body, 600);
    if (pts.length === 0 || !this.layout) return;
    // Pivot verrouillé au centre de la forme : on cadre la forme autour de lui
    const pv = this.pivotTo;
    const pvPt = shapeTransform(pv[0], pv[1], pv[2], xf, [0, 0, 0]);
    const center = this.tmpVec.set(pvPt[0], pvPt[1], pvPt[2]).clone();
    const dists = pts.map((p) => Math.hypot(p[0] - center.x, p[1] - center.y, p[2] - center.z)).sort((a, b) => a - b);
    const radius = Math.max(1, dists[Math.floor(dists.length * 0.92)]);
    const dist = THREE.MathUtils.clamp(radius * this.computeFitFactor(), 3, this.controls.maxDistance);
    this.overviewDist = dist;
    this.tweenTo(center, dist, DEFAULT_FOV, seconds, easeInOutCubic);
  }

  /** Point de pivot de la caméra : le centre de la forme affichée (transition comprise). */
  private pivot(out: THREE.Vector3) {
    if (!this.layers) return out.set(0, 0, 0);
    if (this.focusNotes && this.focusNotes.length) {
      // Centre (vivant) des fiches du dossier mis en avant
      out.set(0, 0, 0);
      const v = new THREE.Vector3();
      let n = 0;
      for (const i of this.focusNotes) {
        if (i >= this.layers.notes.count) continue;
        out.add(this.notePosition(i, v));
        n++;
      }
      if (n > 0) return out.divideScalar(n);
    }
    return this.livePosition(this.pivotFrom, this.pivotTo, 0, out);
  }

  /**
   * Centre de la forme (repère local) : milieu de la boîte englobante de la matière visible,
   * en ignorant les 3 % de points extrêmes de chaque côté (halos d'étoiles lointains).
   */
  private computePivot(shape: ShapeId) {
    if (!this.layers) return;
    const L = this.layers;
    const vis = SHAPE_SPECS[shape].vis;
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const sample = (layer: Layer, max: number) => {
      const step = Math.max(1, Math.floor(layer.count / max));
      for (let i = 0; i < layer.count; i += step) {
        xs.push(layer.to[i * 3]);
        ys.push(layer.to[i * 3 + 1]);
        zs.push(layer.to[i * 3 + 2]);
      }
    };
    sample(L.notes, 1500);
    if (vis.brain > 0.05) sample(L.brain, 1500);
    if (vis.spine > 0.05) sample(L.spine, 600);
    if (vis.body > 0.05 && shape === "brain") sample(L.body, 600);
    if (xs.length === 0) {
      this.pivotTo.set(this.rootTo);
      return;
    }
    const mid = (arr: number[]) => {
      arr.sort((a, b) => a - b);
      const lo = arr[Math.floor(arr.length * 0.03)];
      const hi = arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.97))];
      return (lo + hi) / 2;
    };
    this.pivotTo[0] = mid(xs);
    this.pivotTo[1] = mid(ys);
    this.pivotTo[2] = mid(zs);
  }



  private shapeOpts(): ShapeOptions {
    return this.settings?.shapeOptions[this.shape] ?? {
      scale: 1,
      spin: SHAPE_SPECS[this.shape].spin,
      tilt: SHAPE_SPECS[this.shape].tilt / DEG,
      dust: 1,
      accent: 1,
      detail: 0,
    };
  }

  /** Plongée vers une fiche ; se résout à l'arrivée. */
  flyTo(i: number, ms: number): Promise<void> {
    if (!this.layers) return Promise.resolve();
    this.savedView = {
      pos: this.camera.position.clone(),
      target: this.controls.target.clone(),
      fov: this.camera.fov,
    };
    this.follow = null;
    return new Promise((resolve) => {
      this.tweenTo(this.notePosition(i).clone(), 0.7, 24, ms / 1000, easeInCubic, i, resolve);
    });
  }

  /** Remet la caméra comme avant la plongée (appelé une fois l'éditeur affiché). */
  restoreAfterFly() {
    if (!this.savedView) return;
    this.tween = null;
    this.camera.position.copy(this.savedView.pos);
    this.controls.target.copy(this.savedView.target);
    this.camera.fov = this.savedView.fov;
    this.camera.updateProjectionMatrix();
    this.savedView = null;
  }

  setRunning(running: boolean) {
    if (running === this.running) return;
    this.running = running;
    if (running) {
      this.clock.getDelta();
      this.resize();
      this.frame = requestAnimationFrame(this.tick);
    } else {
      cancelAnimationFrame(this.frame);
    }
  }

  dispose() {
    this.setRunning(false);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    this.disposeGraph();
    this.horizon.geometry.dispose();
    (this.horizon.material as THREE.Material).dispose();
    this.coreGlow.geometry.dispose();
    (this.coreGlow.material as THREE.Material).dispose();
    this.coreLabel.remove();
    if (this.shockFx) {
      for (const o of [this.shockFx.lines, this.shockFx.sparks]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    }
    this.controls.dispose();
    this.backdrop.dispose();
    this.disposePins();
    this.composer.dispose();
    this.bloom.dispose();
    this.renderer.dispose();
    canvas.remove();
    this.labelRoot.remove();
    this.selectionLabel.remove();
  }

  /* =========================================================
   * Arborescence : MAIN → dossiers → sous-dossiers → fiches
   * ========================================================= */

  private buildHierarchyLayer(data: BrainData, layout: BrainLayout): Layer {
    const edges: [number, number, number, number][] = [];
    data.folders.forEach((f) => edges.push([1, f.index, f.parent >= 0 ? 1 : 2, Math.max(0, f.parent)]));
    data.notes.forEach((n) => edges.push([0, n.index, n.folder >= 0 ? 1 : 2, Math.max(0, n.folder)]));
    this.hierEdges = edges;
    const birth = new Float32Array(edges.length * 2);
    edges.forEach(([ka, ia], k) => {
      birth[k * 2] = birth[k * 2 + 1] = ka === 0 ? data.notes[ia].t : layout.folders.birth[ia];
    });
    return new Layer(edges.length * 2, "hierarchy", "lines", this.shared, 0.28, { birth, cull: true });
  }

  /** Recopie les extrémités de l'arborescence depuis fiches / dossiers / racine. */
  private fillHierarchy(which: "to" | "from") {
    if (!this.layers) return;
    const L = this.layers;
    const out = L.hierarchy[which];
    const src = (kind: number, idx: number, c: number) =>
      kind === 0 ? L.notes[which][idx * 3 + c] : kind === 1 ? L.folders[which][idx * 3 + c] : (which === "to" ? this.rootTo : this.rootFrom)[c];
    this.hierEdges.forEach(([ka, ia, kb, ib], k) => {
      for (let c = 0; c < 3; c++) {
        out[k * 6 + c] = src(ka, ia, c);
        out[k * 6 + 3 + c] = src(kb, ib, c);
      }
    });
  }

  /* =========================================================
   * Formes et transitions
   * ========================================================= */

  /** Remplit les positions « to » de toutes les couches pour une forme. */
  private fillTargets(shape: ShapeId, spread: number) {
    if (!this.layers || !this.layout) return;
    const L = this.layers;
    const lay = this.layout;
    applySpread(lay.notes.pos[shape], lay.notes.anc[shape], spread, L.notes.to);
    applySpread(lay.brain.pos[shape], lay.brain.anc[shape], spread, L.brain.to);
    applySpread(lay.spine.pos[shape], lay.spine.anc[shape], spread, L.spine.to);
    applySpread(lay.body.pos[shape], lay.body.anc[shape], spread, L.body.to);
    L.nerves.to.set(lay.nerves.pos[shape]);
    this.linkPairs.forEach(([a, b], k) => {
      for (let c = 0; c < 3; c++) {
        L.links.to[k * 6 + c] = L.notes.to[a * 3 + c];
        L.links.to[k * 6 + 3 + c] = L.notes.to[b * 3 + c];
      }
    });
    this.labelTo.set(lay.labels[shape]);
    this.centerTo.set(lay.centers[shape]);
    this.rootTo.set(lay.root[shape]);
    applySpread(lay.folders.pos[shape], lay.folders.anc[shape], spread, L.folders.to);
    this.fillHierarchy("to");

    // Points lentille : seulement dans la forme Black Hole (arches face caméra)
    const bh = shape === "blackhole";
    const lens = (layer: Layer, set: PointSet) => (bh ? layer.lensTo.set(set.lens) : layer.lensTo.fill(0));
    lens(L.notes, lay.notes);
    lens(L.brain, lay.brain);
    lens(L.spine, lay.spine);
    lens(L.body, lay.body);
    L.folders.lensTo.fill(0);
    L.nerves.lensTo.fill(0);
    const nl = L.notes.lensTo;
    this.linkPairs.forEach(([a, b], k) => {
      L.links.lensTo[k * 2] = nl[a];
      L.links.lensTo[k * 2 + 1] = nl[b];
    });
    this.hierEdges.forEach(([ka, ia, kb, ib], k) => {
      L.hierarchy.lensTo[k * 2] = ka === 0 ? nl[ia] : 0;
      L.hierarchy.lensTo[k * 2 + 1] = kb === 0 ? nl[ib] : 0;
    });
    this.fillCross();
    this.computePivot(shape);
  }

  /* =========================================================
   * Filaments transversaux : arcs lumineux entre dossiers
   * ========================================================= */

  private buildCrossLayer(data: BrainData): Layer {
    const notes = data.notes;
    const pairs: [number, number][] = [];
    const kinds: number[] = [];
    for (const p of data.tagLinks) {
      if (pairs.length >= CROSS_MAX) break;
      pairs.push(p);
      kinds.push(0);
    }
    for (const [a, b] of data.wikiLinks) {
      if (pairs.length >= CROSS_MAX) break;
      if (notes[a].folder === notes[b].folder && notes[a].area === notes[b].area) continue; // même dossier : pas transversal
      pairs.push([a, b]);
      kinds.push(1);
    }
    this.crossPairs = pairs;
    this.crossKind = kinds;
    const per = CROSS_SEG * 2;
    const birth = new Float32Array(pairs.length * per);
    pairs.forEach(([a, b], k) => birth.fill(Math.max(notes[a].t, notes[b].t), k * per, (k + 1) * per));
    return new Layer(pairs.length * per, "links", "lines", this.shared, 0.55, { birth, cull: true });
  }

  /** Arcs de Bézier entre les deux fiches, bombés vers l'extérieur de la forme. */
  private fillCross() {
    if (!this.layers) return;
    const L = this.layers;
    const to = L.notes.to;
    const nl = L.notes.lensTo;
    const out = L.cross.to;
    const lens = L.cross.lensTo;
    const r = this.rootTo;
    const A: Vec3 = [0, 0, 0];
    const B: Vec3 = [0, 0, 0];
    const C: Vec3 = [0, 0, 0];
    const at = (t: number, o: number) => {
      const u = 1 - t;
      for (let d = 0; d < 3; d++) out[o + d] = u * u * A[d] + 2 * u * t * C[d] + t * t * B[d];
    };
    this.crossPairs.forEach(([a, b], k) => {
      for (let d = 0; d < 3; d++) {
        A[d] = to[a * 3 + d];
        B[d] = to[b * 3 + d];
      }
      const mid: Vec3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
      let dx = mid[0] - r[0];
      let dy = mid[1] - r[1];
      let dz = mid[2] - r[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-3) [dx, dy, dz] = [0, 1, 0];
      else [dx, dy, dz] = [dx / len, dy / len, dz / len];
      const bulge = 0.18 * Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) + 0.15;
      C[0] = mid[0] + dx * bulge;
      C[1] = mid[1] + dy * bulge;
      C[2] = mid[2] + dz * bulge;
      for (let s = 0; s < CROSS_SEG; s++) {
        const v = (k * CROSS_SEG + s) * 2;
        const t0 = s / CROSS_SEG;
        const t1 = (s + 1) / CROSS_SEG;
        at(t0, v * 3);
        at(t1, v * 3 + 3);
        lens[v] = t0 < 0.5 ? nl[a] : nl[b];
        lens[v + 1] = t1 <= 0.5 ? nl[a] : nl[b];
      }
    });
  }

  /** Couleur secondaire des filaments, plus vive au sommet de l'arc ([[liens]] un peu plus blancs). */
  private colorCross(s: BrainSettings) {
    if (!this.layers) return;
    const L = this.layers;
    const base = new THREE.Color(s.crossColor ?? "#ffd166");
    const wiki = this.palette.toWhite(base, 0.35, new THREE.Color());
    const c = new THREE.Color();
    this.crossPairs.forEach((_, k) => {
      const src = this.crossKind[k] === 1 ? wiki : base;
      for (let s2 = 0; s2 < CROSS_SEG; s2++) {
        const v = (k * CROSS_SEG + s2) * 2;
        writeColor(L.cross.color, v, c.copy(src), 0.55 + 0.45 * Math.sin((Math.PI * s2) / CROSS_SEG));
        writeColor(L.cross.color, v + 1, c.copy(src), 0.55 + 0.45 * Math.sin((Math.PI * (s2 + 1)) / CROSS_SEG));
      }
    });
    L.cross.colorsChanged();
  }

  private transitionTo(shape: ShapeId, spread: number, duration: number) {
    if (!this.layers) {
      this.shape = shape;
      this.spread = spread;
      return;
    }
    const e = smooth01(this.shared.uMorph.value);
    // La spread change seulement les positions : on garde la rotation en cours
    const sameShape = shape === this.shape;
    if (sameShape) {
      // Même forme (Spread) : on reste dans le repère local de la forme, la rotation continue
      for (const layer of Object.values(this.layers)) layer.snapshot(e, IDENTITY_XFORM, IDENTITY_XFORM, false, 0);
    } else {
      const az = this.shared.uCamAz.value;
      for (const layer of Object.values(this.layers)) layer.snapshot(e, this.xfA, this.xfB, true, az);
    }
    this.snapshotLabels(e, sameShape);

    const visNow = {} as LayerVisibility;
    for (const k of Object.keys(this.visA) as LayerKey[]) {
      visNow[k] = this.visA[k] + (this.visB[k] - this.visA[k]) * e;
    }

    const opts = this.settings?.shapeOptions[shape] ?? this.shapeOpts();
    this.shape = shape;
    this.spread = spread;
    if (sameShape) {
      // from est exprimé dans le repère de B : A = B (même rotation, même inclinaison)
      this.xfA = this.xfB;
    } else {
      this.xfA = { ...IDENTITY_XFORM }; // la rotation est déjà « cuite » dans from
      this.xfB = xformOf(shape, opts, 0);
      this.tiltTarget = this.xfB.tilt;
      this.scaleTarget = this.xfB.scale;
    }
    this.visA = visNow;
    this.visBTarget = composeVisibility(shape, opts);
    this.visB = { ...this.visBTarget };
    this.fillTargets(shape, spread);
    for (const layer of Object.values(this.layers)) layer.positionsChanged();
    this.shared.uMorph.value = 0;
    this.morphDur = duration;
    this.applySpecUniforms();
    this.syncCoreRoots();
    // La toile dépend des voisins dans la nouvelle forme : on la recalcule sans la retracer
    if (this.folderLinks) {
      if (this.settings?.folderLinks.style === "web" && !sameShape) this.rebuildFolderLinks(true);
      else this.syncFolderLinks();
    }
  }

  private snapshotLabels(e: number, sameShape: boolean) {
    const a = sameShape ? IDENTITY_XFORM : this.xfA;
    const b = sameShape ? IDENTITY_XFORM : this.xfB;
    for (const [from, to] of [
      [this.labelFrom, this.labelTo],
      [this.centerFrom, this.centerTo],
      [this.rootFrom, this.rootTo],
      [this.pivotFrom, this.pivotTo],
    ]) {
      for (let i = 0; i < from.length / 3; i++) {
        const k = i * 3;
        shapeTransform(from[k], from[k + 1], from[k + 2], a, this.tmp);
        shapeTransform(to[k], to[k + 1], to[k + 2], b, this.tmpB);
        for (let c = 0; c < 3; c++) from[k + c] = this.tmp[c] + (this.tmpB[c] - this.tmp[c]) * e;
      }
    }
  }

  private applySpecUniforms() {
    const a = this.xfA;
    const b = this.xfB;
    this.shared.uShapeA.value.set(a.phase, a.kepler, a.tilt, a.scale);
    this.shared.uShapeB.value.set(b.phase, b.kepler, b.tilt, b.scale);
    if (!this.layers) return;
    for (const layer of Object.values(this.layers)) layer.setVisibility(this.visA[layer.key], this.visB[layer.key]);
  }

  /** Position affichée d'un point (miroir CPU du shader). */
  private livePosition(from: Float32Array, to: Float32Array, i: number, out: THREE.Vector3, lensA = 0, lensB = 0) {
    const e = smooth01(this.shared.uMorph.value);
    const k = i * 3;
    const az = this.shared.uCamAz.value;
    shapeTransform(from[k], from[k + 1], from[k + 2], this.xfA, this.tmp, lensA, az);
    shapeTransform(to[k], to[k + 1], to[k + 2], this.xfB, this.tmpB, lensB, az);
    return out.set(
      this.tmp[0] + (this.tmpB[0] - this.tmp[0]) * e,
      this.tmp[1] + (this.tmpB[1] - this.tmp[1]) * e,
      this.tmp[2] + (this.tmpB[2] - this.tmp[2]) * e,
    );
  }

  private notePosition(i: number, out: THREE.Vector3 = this.tmpVec) {
    const L = this.layers!;
    return this.livePosition(L.notes.from, L.notes.to, i, out, L.notes.lensFrom[i], L.notes.lensTo[i]);
  }

  /* =========================================================
   * Réglages
   * ========================================================= */

  private applySettings(s: BrainSettings, force: boolean) {
    const prev = force ? null : this.settings;
    this.settings = s;

    this.shared.uSize.value = s.pointSize;
    this.shared.uPulse.value = s.pulsing;
    this.shared.uSpeed.value = s.speed;
    this.bloom.strength = s.glow * 0.7;
    this.bloom.radius = 0.3 + s.glow * 0.15;
    this.controls.autoRotate = s.turning;
    this.controls.autoRotateSpeed = 0.35 + s.speed * 0.8;
    // Nébuleuse aux couleurs du thème (couleur principale → secondaire)
    this.backdrop.configure({
      intensity: s.backdrop ?? 0.6,
      nebulaA: new THREE.Color(s.color.startsWith("#") ? s.color : "#7c3aed"),
      nebulaB: new THREE.Color(s.color2 ?? "#32ade6"),
      shootingStars: s.shootingStars !== false,
      aurora: s.aurora ?? 0.6,
      auroraA: new THREE.Color(s.auroraColor1 ?? "#2bff9a"),
      auroraB: new THREE.Color(s.auroraColor2 ?? "#8a5cff"),
    });

    if (!this.layers) {
      this.shape = s.shape;
      this.spread = s.spread;
      return;
    }
    const L = this.layers;

    L.notes.object.visible = s.showNotes;
    const links = s.showLinks ?? true; // liens permanents (sinon : au survol seulement)
    // Intensité des liens permanents : courbe quadratique pour un réglage fin vers le bas
    const li = Math.max(0, Math.min(1, s.linkIntensity ?? 1));
    const dimLinks = li * li;
    L.links.object.visible = s.showNotes && links;
    L.body.object.visible = s.showBody;
    L.nerves.object.visible = s.showBody;
    L.folders.object.visible = s.showNotes && s.showHierarchy;
    L.hierarchy.object.visible = s.showNotes && s.showHierarchy && links;
    L.cross.object.visible = s.showNotes && links && s.crossLinks !== "off";
    // la couche suit la visibilité « liens » de la forme (0,2 à 0,9) : on compense pour que les arcs se voient
    L.cross.material.uniforms.uOpacity.value = 1.0 * s.brightness * dimLinks * this.linkDensityGain;
    this.shared.uHeat.value = s.heatmap === false ? 0 : 1;
    // Brouillard : densité relative à la taille de la forme (gros vault = forme plus grande)
    this.shared.uFog.value = ((s.fog ?? 0) * 0.11) / this.horizonScale;
    this.scene.fog = (s.fog ?? 0) > 0 ? new THREE.FogExp2(BACKGROUND, this.shared.uFog.value) : null;
    if (prev && prev.crossLinks !== s.crossLinks) this.applyFocus(false);
    if (prev && prev.crossColor !== s.crossColor) this.colorCross(s);
    L.hierarchy.material.uniforms.uOpacity.value = 0.28 * s.brightness * dimLinks;
    L.links.material.uniforms.uOpacity.value = 0.2 * s.brightness * dimLinks * this.linkDensityGain;
    L.links.material.uniforms.uFolder.value = s.allLinks ? 0.35 : 0;
    L.nerves.material.uniforms.uOpacity.value = 0.22 * s.brightness;
    this.labelRoot.style.display = s.showLabels ? "" : "none";

    if (prev && prev.shape !== s.shape) {
      this.transitionTo(s.shape, s.spread, 1.6);
      if (this.follow === null) this.resetView();
    } else if (prev && prev.spread !== s.spread) {
      this.transitionTo(s.shape, s.spread, 0.5);
      if (this.framingAll) this.fitView(0.6);
    } else if (prev) {
      // Réglages propres à la forme : inclinaison / taille glissent, intensités suivent
      const o = s.shapeOptions[s.shape];
      const po = prev.shapeOptions[s.shape];
      if (o !== po) {
        this.tiltTarget = o.tilt * DEG;
        this.scaleTarget = o.scale;
        this.visBTarget = composeVisibility(s.shape, o);
        if (this.framingAll && (o.scale !== po.scale || o.tilt !== po.tilt)) this.fitView(0.6);
      }
    }
    if (!prev || prev.folderScale !== s.folderScale) this.applyFolderScale(s.folderScale ?? 1);
    const levelsChanged = !!prev && s.colorBy === "level" && prev.levelColors !== s.levelColors;
    if (!prev || prev.colorBy !== s.colorBy || prev.color !== s.color || levelsChanged) this.applyColors(s);
    if (!prev || prev.folderLinks !== s.folderLinks) this.applyFolderLinkSettings(prev, s);
    if (!prev || prev.colorBy !== s.colorBy || prev.color !== s.color || prev.rootColor !== s.rootColor || levelsChanged) {
      (this.coreGlow.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(this.rootColor());
      this.colorCoreRoots();
      this.colorStructure(s);
    }
    // Dégradé « d'un bout à l'autre de la forme » : il suit la forme affichée
    if (
      prev &&
      s.colorBy === "gradient" &&
      (prev.color2 !== s.color2 || prev.gradientAxis !== s.gradientAxis || (s.gradientAxis === "shape" && prev.shape !== s.shape))
    ) {
      this.applyColors(s);
    }
  }

  /**
   * Taille hiérarchique des points-dossiers : zones > sous-dossiers > ... > fiches.
   * `scale` (Folder Scale) règle l'écart entre deux niveaux ; 0 = taille d'une fiche.
   */
  private applyFolderScale(scale: number) {
    if (!this.layers || !this.data) return;
    const attr = this.layers.folders.geo.attributes.aSize as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const folders = this.data.folders;
    let maxDepth = 1;
    for (const f of folders) maxDepth = Math.max(maxDepth, f.depth);
    folders.forEach((f, i) => {
      const level = maxDepth - f.depth + 1; // zones = maxDepth, plus profond = 1
      const weight = Math.min(0.8, Math.log2(1 + f.total) * 0.15) * Math.min(1, scale);
      arr[i] = 2.6 + scale * (0.9 * level + 0.4) + weight;
    });
    attr.needsUpdate = true;
  }

  private applyColors(s: BrainSettings) {
    if (!this.data || !this.layers || !this.layout) return;
    const L = this.layers;
    const lay = this.layout;
    const p = this.palette;
    // Mode « Niveaux » : fiches et matière dans la couleur choisie pour les fichiers .md
    const level = s.colorBy === "level";
    const rainbow = !level && s.color === "rainbow";
    const base = new THREE.Color(level ? s.levelColors.note : rainbow ? "#ffffff" : s.color);
    const areaColors = this.data.areas.map((a) => new THREE.Color(a.color));
    const neutral = new THREE.Color(0.75, 0.78, 0.85);
    const c = new THREE.Color();

    if (s.colorBy === "gradient") {
      this.applyGradient(s);
      return;
    }

    // Couleur choisie au clic droit sur un sous-dossier : prioritaire sur celle de la zone
    const subColors = new Map<number, THREE.Color>();
    this.data.notes.forEach((n) => {
      if (n.folderColor) subColors.set(n.index, new THREE.Color(n.folderColor));
    });
    const noteColor = (set: PointSet, i: number, out: THREE.Color) => {
      if (s.colorBy === "time") return p.timeColor(set.u[i], out);
      if (s.colorBy === "folder") {
        const own = set.note[i] >= 0 ? subColors.get(set.note[i]) : undefined;
        return p.toWhite(own ?? areaColors[set.area[i]] ?? neutral, 0.15, out);
      }
      return rainbow ? p.rainbow(set.rand[i], out) : p.toWhite(base, level ? 0.1 : 0.35, out);
    };

    for (let i = 0; i < lay.notes.count; i++) writeColor(L.notes.color, i, noteColor(lay.notes, i, c));
    L.notes.colorsChanged();

    for (let i = 0; i < lay.brain.count; i++) {
      const r = lay.brain.rand[i];
      if (s.colorBy === "time") p.timeColor(lay.brain.u[i], c);
      else if (s.colorBy === "folder") c.copy(areaColors[lay.brain.area[i]] ?? neutral);
      else if (rainbow) p.rainbow(r, c);
      else c.copy(base);
      writeColor(L.brain.color, i, c, 0.55 + 0.6 * r);
    }
    L.brain.colorsChanged();

    for (let i = 0; i < lay.spine.count; i++) {
      const echo = lay.spine.note[i];
      if (echo >= 0) noteColor(lay.notes, echo, c);
      else if (s.colorBy === "time") p.timeColor(lay.spine.u[i], c);
      else if (s.colorBy === "folder") c.setRGB(0.9, 0.9, 0.92);
      else if (rainbow) p.rainbow(lay.spine.u[i], c);
      else p.toWhite(base, 0.75, c);
      writeColor(L.spine.color, i, c);
    }
    L.spine.colorsChanged();

    const bodyColor = (u: number, r: number, out: THREE.Color) => {
      if (s.colorBy === "time") return p.timeColor(u, out);
      if (s.colorBy === "folder") return out.copy(neutral);
      if (rainbow) return p.rainbow(u * 0.85 + r * 0.1, out);
      return out.copy(base);
    };
    for (let i = 0; i < lay.body.count; i++) {
      writeColor(L.body.color, i, bodyColor(lay.body.u[i], lay.body.rand[i], c), 0.9);
    }
    L.body.colorsChanged();

    for (let i = 0; i < lay.nerves.count; i++) writeColor(L.nerves.color, i, bodyColor(lay.nerves.u[i], 0.5, c));
    L.nerves.colorsChanged();

    this.linkPairs.forEach(([a, b], k) => {
      for (let ch = 0; ch < 3; ch++) {
        L.links.color[k * 6 + ch] = L.notes.color[a * 3 + ch];
        L.links.color[k * 6 + 3 + ch] = L.notes.color[b * 3 + ch];
      }
    });
    L.links.colorsChanged();
    this.colorStructure(s);
  }

  /** Couleur des points-dossiers et des liens de l'arborescence (suivent le mode de couleur). */
  private colorStructure(s: BrainSettings) {
    if (!this.data || !this.layers || !this.layout) return;
    const L = this.layers;
    const lay = this.layout;
    const p = this.palette;
    const c = new THREE.Color();
    const c1 = new THREE.Color(s.color.startsWith("#") ? s.color : "#ff3b30");
    const c2 = new THREE.Color(s.color2);
    this.data.folders.forEach((f, fi) => {
      if (s.colorBy === "level") c.set(f.depth <= 1 ? s.levelColors.folder : s.levelColors.sub);
      else if (f.color) c.set(f.color);
      else if (s.colorBy === "gradient") c.copy(c1).lerp(c2, lay.folders.u[fi]);
      else if (s.colorBy === "time") p.timeColor(lay.folders.birth[fi], c);
      else if (s.colorBy === "folder") c.set(this.data!.areas[f.area]?.color ?? "#ffffff");
      else if (s.color === "rainbow") p.rainbow(lay.folders.rand[fi], c);
      else c.copy(c1);
      writeColor(L.folders.color, fi, p.toWhite(c, 0.3, c), 1.25);
    });
    L.folders.colorsChanged();

    const root = this.rootColor();
    const pick = (kind: number, idx: number, ch: number) =>
      kind === 0 ? L.notes.color[idx * 3 + ch] : kind === 1 ? L.folders.color[idx * 3 + ch] : [root.r, root.g, root.b][ch];
    this.hierEdges.forEach(([ka, ia, kb, ib], k) => {
      for (let ch = 0; ch < 3; ch++) {
        L.hierarchy.color[k * 6 + ch] = pick(ka, ia, ch);
        L.hierarchy.color[k * 6 + 3 + ch] = pick(kb, ib, ch);
      }
    });
    L.hierarchy.colorsChanged();
    this.colorCross(s);
  }

  /**
   * Dégradé 2 couleurs : primaire → secondaire, selon la profondeur des fiches dans
   * l'arborescence (MAIN → sous-dossiers) ou d'un bout à l'autre de la forme affichée.
   * La matière (décor) suit toujours la forme.
   */
  private applyGradient(s: BrainSettings) {
    if (!this.data || !this.layers || !this.layout) return;
    const L = this.layers;
    const lay = this.layout;
    const shape = this.shape;
    const c1 = new THREE.Color(s.color.startsWith("#") ? s.color : "#ff3b30");
    const c2 = new THREE.Color(s.color2);
    const c = new THREE.Color();
    const mix = (t: number) => c.copy(c1).lerp(c2, Math.min(1, Math.max(0, t)));
    const axisOf = (set: PointSet, i: number) =>
      shapeAxis(shape, set.pos[shape][i * 3], set.pos[shape][i * 3 + 1], set.pos[shape][i * 3 + 2]);

    const notes = this.data.notes;
    const noteT = (i: number) =>
      s.gradientAxis === "depth" ? notes[i].depth / this.data!.maxDepth : axisOf(lay.notes, i);

    for (let i = 0; i < lay.notes.count; i++) {
      writeColor(L.notes.color, i, this.palette.toWhite(mix(noteT(i)), 0.25, c));
    }
    L.notes.colorsChanged();

    const decor = (layer: Layer, set: PointSet, scale: (i: number) => number) => {
      for (let i = 0; i < set.count; i++) {
        const echo = set.note[i];
        mix(echo >= 0 ? noteT(echo) : axisOf(set, i));
        writeColor(layer.color, i, c, scale(i));
      }
      layer.colorsChanged();
    };
    decor(L.brain, lay.brain, (i) => 0.55 + 0.6 * lay.brain.rand[i]);
    decor(L.spine, lay.spine, () => 1);
    decor(L.body, lay.body, () => 0.9);

    for (let i = 0; i < lay.nerves.count; i++) {
      writeColor(L.nerves.color, i, mix(lay.nerves.u[i]));
    }
    L.nerves.colorsChanged();

    this.linkPairs.forEach(([a, b], k) => {
      for (let ch = 0; ch < 3; ch++) {
        L.links.color[k * 6 + ch] = L.notes.color[a * 3 + ch];
        L.links.color[k * 6 + 3 + ch] = L.notes.color[b * 3 + ch];
      }
    });
    L.links.colorsChanged();
    this.colorStructure(s);
  }

  /* =========================================================
   * Mise en avant (dossier, voisinage, recherche)
   * ========================================================= */

  private applyFocus(immediate: boolean) {
    if (!this.data || !this.layers || !this.layout) return;
    const L = this.layers;
    const lay = this.layout;
    const { folder, note, matches } = this.focus;
    const notes = this.data.notes;
    const focused = matches !== null || folder !== null || note !== null;
    const folderArea = folder !== null ? areaOfFolder(this.data, folder) : null;

    const nt = L.notes.target;
    if (matches) {
      for (let i = 0; i < notes.length; i++) nt[i] = matches.has(i) ? 1 : DIM;
    } else if (note !== null && note < notes.length) {
      nt.fill(DIM);
      for (const j of this.data.neighbors[note]) {
        for (const k of this.data.neighbors[j]) nt[k] = Math.max(nt[k], 0.4);
      }
      for (const j of this.data.neighbors[note]) nt[j] = 0.9;
      nt[note] = 1;
    } else if (folder !== null) {
      // Dossier : tout ce qui n'en fait pas partie s'éteint complètement
      for (let i = 0; i < notes.length; i++) nt[i] = inFolder(notes[i], folder) ? 1 : 0;
    } else {
      nt.fill(1);
    }

    // Dossier racine (zone entière) ou sous-dossier : la matière de la zone reste plus ou moins allumée
    const folderIsArea = folder !== null && !folder.includes("/");
    const noteArea = note !== null ? notes[note]?.area ?? null : null;
    for (let i = 0; i < lay.brain.count; i++) {
      const a = lay.brain.area[i];
      if (matches) L.brain.target[i] = 0.3;
      else if (noteArea !== null) L.brain.target[i] = a === noteArea ? 0.45 : 0.12;
      else if (folder !== null) L.brain.target[i] = a === folderArea && folderArea !== null ? (folderIsArea ? 1 : 0.3) : 0;
      else L.brain.target[i] = 1;
    }

    const ambient = folder !== null && !matches && note === null ? 0 : focused ? 0.3 : 1;
    for (let i = 0; i < lay.spine.count; i++) {
      const echo = lay.spine.note[i];
      L.spine.target[i] = echo >= 0 ? (folder !== null ? nt[echo] : Math.max(0.12, nt[echo])) : ambient;
    }
    L.body.target.fill(ambient);
    L.nerves.target.fill(ambient);

    this.linkPairs.forEach(([a, b], k) => {
      const v = Math.min(nt[a], nt[b]);
      L.links.target[k * 2] = v;
      L.links.target[k * 2 + 1] = v;
    });

    // Points-dossiers : allumés s'ils sont dans la sélection (ou en sont les parents)
    const folders = this.data.folders;
    const noteFolders = new Set<number>();
    if (note !== null && notes[note]) {
      for (let f = notes[note].folder; f >= 0; f = folders[f].parent) noteFolders.add(f);
    }
    const ft = L.folders.target;
    folders.forEach((f, fi) => {
      if (matches) ft[fi] = 0.25;
      else if (note !== null) ft[fi] = noteFolders.has(fi) ? 1 : 0.08;
      else if (folder !== null) {
        const inside = f.path === folder || f.path.startsWith(folder + "/");
        const ancestor = folder.startsWith(f.path + "/");
        ft[fi] = inside ? 1 : ancestor ? 0.15 : 0;
      } else ft[fi] = 1;
    });
    // Filaments transversaux : allumés si leurs deux fiches le sont ; [[liens]] seulement en mode « + liens »
    const crossMode = this.settings?.crossLinks ?? "tags";
    const per = CROSS_SEG * 2;
    this.crossPairs.forEach(([a, b], k) => {
      const on = crossMode === "off" ? 0 : this.crossKind[k] === 1 && crossMode !== "all" ? 0 : 1;
      L.cross.target.fill(Math.min(nt[a], nt[b]) * on, k * per, (k + 1) * per);
    });

    const endpoint = (kind: number, idx: number) => (kind === 0 ? nt[idx] : kind === 1 ? ft[idx] : 1);
    this.hierEdges.forEach(([ka, ia, kb, ib], k) => {
      const v = Math.min(endpoint(ka, ia), endpoint(kb, ib));
      L.hierarchy.target[k * 2] = v;
      L.hierarchy.target[k * 2 + 1] = v;
    });

    if (immediate) {
      for (const layer of Object.values(L)) {
        layer.active.set(layer.target);
        layer.geo.attributes.aActive.needsUpdate = true;
      }
    }

    if (note === null) this.follow = null;
  }

  /* =========================================================
   * Nœud racine MAIN : halo, racines vers les zones, étiquette
   * ========================================================= */

  /** Couleur du nœud racine : la couleur principale choisie, sinon un blanc doré. */
  private rootColor(): THREE.Color {
    const s = this.settings;
    if (s && s.colorBy === "level") return new THREE.Color(s.levelColors.root);
    if (s && s.rootColor.startsWith("#")) return new THREE.Color(s.rootColor);
    if (s && (s.colorBy === "one" || s.colorBy === "gradient") && s.color.startsWith("#")) {
      return this.palette.toWhite(new THREE.Color(s.color), 0.25, new THREE.Color());
    }
    return new THREE.Color("#fff1c9");
  }

  /** Position affichée du nœud racine (miroir du shader). */
  private rootPosition(out: THREE.Vector3) {
    return this.livePosition(this.rootFrom, this.rootTo, 0, out);
  }

  /** Vrai si le pointeur (coordonnées écran) est sur le nœud racine. */
  private pointerOnRoot(p: { x: number; y: number }): boolean {
    if (!this.coreGlow.visible) return false;
    const s = this.project(this.rootPosition(new THREE.Vector3()));
    return !!s && Math.hypot(s.x - p.x, s.y - p.y) < 22 * this.uiScale;
  }

  private buildCoreRoots() {
    this.disposeCoreRoots();
    if (!this.data || this.data.areas.length === 0) return;
    const n = this.data.areas.length * 2;
    const from = new Float32Array(n * 3);
    const to = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const tAttr = new Float32Array(n);
    for (let k = 0; k < n; k += 2) tAttr[k + 1] = 1;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(from, 3));
    geo.setAttribute("aPosB", new THREE.BufferAttribute(to, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    geo.setAttribute("aT", new THREE.BufferAttribute(tAttr, 1));
    geo.setAttribute("aBirth", new THREE.BufferAttribute(new Float32Array(n), 1));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMorph: this.shared.uMorph,
        uShapeA: this.shared.uShapeA,
        uShapeB: this.shared.uShapeB,
        uCamAz: this.shared.uCamAz,
        uFog: this.shared.uFog,
        uFogNear: this.shared.uFogNear,
        uTime: this.shared.uTime,
        uCut: this.shared.uCut,
        uOpacity: { value: 0.5 },
        uFlow: { value: 0.45 },
        uLineGain: this.shared.uLineGain,
        uAppear: { value: 1 },
      },
      vertexShader: FOLDER_LINK_VERTEX,
      fragmentShader: FOLDER_LINK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const object = new THREE.LineSegments(geo, material);
    object.frustumCulled = false;
    this.scene.add(object);
    this.coreRoots = { object, geo, material, from, to, color };
    this.syncCoreRoots();
    this.colorCoreRoots();
  }

  /** Racines : de MAIN vers le centre de chaque zone (couleur de la zone). */
  private syncCoreRoots() {
    const r = this.coreRoots;
    if (!r) return;
    for (let ai = 0; ai < this.centerFrom.length / 3; ai++) {
      for (let d = 0; d < 3; d++) {
        r.from[ai * 6 + d] = this.rootFrom[d];
        r.to[ai * 6 + d] = this.rootTo[d];
        r.from[ai * 6 + 3 + d] = this.centerFrom[ai * 3 + d];
        r.to[ai * 6 + 3 + d] = this.centerTo[ai * 3 + d];
      }
    }
    r.geo.attributes.position.needsUpdate = true;
    r.geo.attributes.aPosB.needsUpdate = true;
  }

  private colorCoreRoots() {
    const r = this.coreRoots;
    if (!r || !this.data) return;
    const coreColor = this.rootColor();
    const c = new THREE.Color();
    this.data.areas.forEach((a, ai) => {
      writeColor(r.color, ai * 2, coreColor);
      writeColor(r.color, ai * 2 + 1, c.set(a.color));
    });
    r.geo.attributes.aColor.needsUpdate = true;
  }

  private disposeCoreRoots() {
    if (!this.coreRoots) return;
    this.scene.remove(this.coreRoots.object);
    this.coreRoots.geo.dispose();
    this.coreRoots.material.dispose();
    this.coreRoots = null;
  }

  /** Place le halo de MAIN à chaque image (il suit la rotation propre de la forme). */
  private updateCore() {
    const bright = this.settings?.rootBrightness ?? 1;
    const show = !!this.layers && !!this.data && this.data.notes.length > 0 && !!this.settings?.showNotes && bright > 0;
    this.coreGlow.visible = show;
    const focused = this.focus.folder !== null || this.focus.note !== null || this.focus.matches !== null;
    if (this.coreRoots) {
      // L'arborescence relie déjà MAIN à ses zones : pas de doublon
      this.coreRoots.object.visible = show && !this.settings?.showHierarchy && this.settings?.showLinks !== false;
      this.coreRoots.material.uniforms.uOpacity.value = (focused ? 0.12 : 0.55) * bright;
    }
    if (!show) {
      this.coreLabel.style.display = "none";
      return;
    }
    const p = this.rootPosition(new THREE.Vector3());
    const attr = this.coreGlow.geometry.attributes.position as THREE.BufferAttribute;
    attr.setXYZ(0, p.x, p.y, p.z);
    attr.needsUpdate = true;
    const u = (this.coreGlow.material as THREE.ShaderMaterial).uniforms;
    const e = smooth01(this.shared.uMorph.value);
    const halo = ROOT_SPECS[this.shape].halo * this.horizonScale;
    u.uIntensity.value = (focused ? 0.55 : 1.15) * bright + this.coreBurst * 1.6; // éclat au départ d'une onde
    const fs = this.settings?.folderScale ?? 1; // MAIN reste le plus gros nœud
    u.uSize.value =
      2.6 * halo * this.xfB.scale * (0.75 + 0.25 * e) * (0.7 + 0.3 * Math.min(bright, 2)) * (0.75 + 0.25 * fs);

    const sp = this.project(p.clone());
    if (!sp || this.tween) {
      this.coreLabel.style.display = "none";
      return;
    }
    const name = `◉ ${this.data!.root.name}`;
    if (this.coreLabel.textContent !== name) this.coreLabel.textContent = name;
    this.coreLabel.style.display = "";
    this.coreLabel.style.setProperty("--core", `#${this.rootColor().getHexString(THREE.SRGBColorSpace)}`);
    this.coreLabel.style.transform = `translate(${sp.x.toFixed(1)}px, ${(sp.y + 24 * this.uiScale).toFixed(1)}px) translate(-50%, 0)`;
  }

  /* =========================================================
   * Liens du dossier sélectionné
   * ========================================================= */

  /** (Re)construit les liens entre les fiches du dossier sélectionné. */
  private rebuildFolderLinks(keepAppear = false) {
    const appear = this.folderLinks?.material.uniforms.uAppear.value ?? 0;
    this.disposeFolderLinks();
    const s = this.settings?.folderLinks;
    const folder = this.focus.folder;
    if (!s?.enabled || folder === null || !this.data || !this.layers) return;

    const notes = this.data.notes;
    const members = notes.filter((n) => inFolder(n, folder)).map((n) => n.index);
    if (members.length < 2) return;

    const pairs: [number, number][] = [];
    if (s.style === "star") {
      for (const i of members) pairs.push([i, -1]);
    } else if (s.style === "chain") {
      const sorted = [...members].sort((a, b) => notes[a].time - notes[b].time);
      for (let k = 1; k < sorted.length; k++) pairs.push([sorted[k - 1], sorted[k]]);
    } else {
      // Toile : chaque fiche reliée à ses k plus proches voisines dans la forme actuelle
      const to = this.layers.notes.to;
      const k = Math.min(members.length - 1, s.density >= MAX_DENSITY ? Infinity : Math.round(s.density));
      const seen = new Set<string>();
      const add = (a: number, b: number) => {
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (seen.has(key)) return;
        seen.add(key);
        pairs.push([a, b]);
      };
      if (k >= members.length - 1 && members.length <= 160) {
        for (let x = 0; x < members.length; x++) for (let y = x + 1; y < members.length; y++) add(members[x], members[y]);
      } else {
        const d2 = (a: number, b: number) =>
          (to[a * 3] - to[b * 3]) ** 2 + (to[a * 3 + 1] - to[b * 3 + 1]) ** 2 + (to[a * 3 + 2] - to[b * 3 + 2]) ** 2;
        for (const a of members) {
          const nearest = members
            .filter((b) => b !== a)
            .map((b) => [b, d2(a, b)] as const)
            .sort((x, y) => x[1] - y[1])
            .slice(0, Math.min(k, 40));
          for (const [b] of nearest) add(a, b);
        }
      }
    }

    const n = pairs.length * 2;
    const from = new Float32Array(n * 3);
    const toArr = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const tAttr = new Float32Array(n);
    const birth = new Float32Array(n);
    pairs.forEach(([a, b], k) => {
      tAttr[k * 2] = 0;
      tAttr[k * 2 + 1] = 1;
      birth[k * 2] = birth[k * 2 + 1] = Math.max(notes[a].t, b >= 0 ? notes[b].t : 0);
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(from, 3));
    geo.setAttribute("aPosB", new THREE.BufferAttribute(toArr, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    geo.setAttribute("aT", new THREE.BufferAttribute(tAttr, 1));
    geo.setAttribute("aBirth", new THREE.BufferAttribute(birth, 1));
    geo.setAttribute("aLensA", new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute("aLensB", new THREE.BufferAttribute(new Float32Array(n), 1));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMorph: this.shared.uMorph,
        uShapeA: this.shared.uShapeA,
        uShapeB: this.shared.uShapeB,
        uCamAz: this.shared.uCamAz,
        uFog: this.shared.uFog,
        uFogNear: this.shared.uFogNear,
        uTime: this.shared.uTime,
        uCut: this.shared.uCut,
        uOpacity: { value: 0.35 * s.brightness },
        uFlow: { value: s.flow },
        uLineGain: this.shared.uLineGain,
        uAppear: { value: keepAppear ? appear : 0 },
      },
      vertexShader: FOLDER_LINK_VERTEX,
      fragmentShader: FOLDER_LINK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const object = new THREE.LineSegments(geo, material);
    object.frustumCulled = false;
    this.scene.add(object);
    this.folderLinks = { object, geo, material, pairs, members, from, to: toArr, color };
    this.syncFolderLinks();
    this.colorFolderLinks();
  }

  /** Recopie la position des extrémités depuis les fiches (après une transition). */
  private syncFolderLinks() {
    const fl = this.folderLinks;
    if (!fl || !this.layers) return;
    const { from: nf, to: nt } = this.layers.notes;
    const hubFrom: Vec3 = [0, 0, 0];
    const hubTo: Vec3 = [0, 0, 0];
    for (const i of fl.members) {
      for (let c = 0; c < 3; c++) {
        hubFrom[c] += nf[i * 3 + c] / fl.members.length;
        hubTo[c] += nt[i * 3 + c] / fl.members.length;
      }
    }
    const { lensFrom, lensTo } = this.layers.notes;
    const la = fl.geo.attributes.aLensA.array as Float32Array;
    const lb = fl.geo.attributes.aLensB.array as Float32Array;
    fl.pairs.forEach(([a, b], k) => {
      for (let c = 0; c < 3; c++) {
        fl.from[k * 6 + c] = nf[a * 3 + c];
        fl.to[k * 6 + c] = nt[a * 3 + c];
        fl.from[k * 6 + 3 + c] = b >= 0 ? nf[b * 3 + c] : hubFrom[c];
        fl.to[k * 6 + 3 + c] = b >= 0 ? nt[b * 3 + c] : hubTo[c];
      }
      la[k * 2] = lensFrom[a];
      lb[k * 2] = lensTo[a];
      la[k * 2 + 1] = b >= 0 ? lensFrom[b] : 0;
      lb[k * 2 + 1] = b >= 0 ? lensTo[b] : 0;
    });
    fl.geo.attributes.position.needsUpdate = true;
    fl.geo.attributes.aPosB.needsUpdate = true;
    fl.geo.attributes.aLensA.needsUpdate = true;
    fl.geo.attributes.aLensB.needsUpdate = true;
  }

  private colorFolderLinks() {
    const fl = this.folderLinks;
    const s = this.settings?.folderLinks;
    if (!fl || !s || !this.data || !this.layers) return;
    const c = new THREE.Color();
    const custom = s.color !== "area" && s.color !== "rainbow" ? new THREE.Color(s.color) : null;
    fl.pairs.forEach(([a, b], k) => {
      for (const [v, note] of [
        [0, a],
        [1, b >= 0 ? b : a],
      ] as const) {
        if (custom) c.copy(custom);
        else if (s.color === "rainbow") this.palette.rainbow((k * 0.618) % 1, c);
        else this.palette.toWhite(new THREE.Color(this.data!.areas[this.data!.notes[note].area].color), 0.2, c);
        writeColor(fl.color, k * 2 + v, c);
      }
    });
    fl.geo.attributes.aColor.needsUpdate = true;
  }

  private applyFolderLinkSettings(prev: BrainSettings | null, s: BrainSettings) {
    const p = prev?.folderLinks;
    const f = s.folderLinks;
    if (!p || p.enabled !== f.enabled || p.style !== f.style || p.density !== f.density) {
      this.rebuildFolderLinks(true);
      return;
    }
    if (!this.folderLinks) return;
    this.folderLinks.material.uniforms.uOpacity.value = 0.35 * f.brightness;
    this.folderLinks.material.uniforms.uFlow.value = f.flow;
    if (p.color !== f.color) this.colorFolderLinks();
  }

  private disposeFolderLinks() {
    if (!this.folderLinks) return;
    this.scene.remove(this.folderLinks.object);
    this.folderLinks.geo.dispose();
    this.folderLinks.material.dispose();
    this.folderLinks = null;
  }

  /* =========================================================
   * Flux nerveux : survol d'un nœud, ou dossier mis en avant
   * ========================================================= */

  /** Source du flux : nœud survolé, sinon dossier mis en avant, sinon rien. */
  private flowKey(): string | null {
    if (!this.settings?.showNotes || !this.data || !this.layers) return null;
    if (this.hovered !== null) return `n${this.hovered}`;
    if (this.hoveredFolder !== null) return `f${this.hoveredFolder}`;
    if (this.rootHovered) return "r";
    if (this.searchNote !== null && this.focus.note === null) return `P${this.searchNote}`;
    if (this.focus.folder !== null && this.focus.note === null && !this.focus.matches) return `F${this.focus.folder}`;
    return null;
  }

  private buildFlowEdges(key: string): FlowEdge[] {
    const d = this.data!;
    const edges: FlowEdge[] = [];
    const add = (ka: number, ia: number, kb: number, ib: number, delay: number) => {
      if (edges.length < FLOW_MAX_EDGES) edges.push({ ka, ia, kb, ib, delay, offset: Math.random() });
    };
    const parentOf = (f: number): [number, number] => (f >= 0 ? [1, f] : [2, 0]);
    /** Arêtes d'un dossier (-1 = MAIN) vers ses sous-dossiers et ses fiches. */
    const fromFolder = (fi: number, delay: number, withParent: boolean, withFolders = true): number[] => {
      const k = fi >= 0 ? 1 : 2;
      const i = Math.max(0, fi);
      if (withParent && fi >= 0) {
        const [pk, pi] = parentOf(d.folders[fi].parent);
        add(k, i, pk, pi, delay);
      }
      const kids = !withFolders ? [] : fi >= 0 ? d.folders[fi].children : d.folders.filter((f) => f.parent === -1).map((f) => f.index);
      const notes = fi >= 0 ? d.folders[fi].notes : d.notes.filter((n) => n.folder === -1).map((n) => n.index);
      for (const c of kids) add(k, i, 1, c, delay);
      for (const n of notes) add(k, i, 0, n, delay);
      return kids;
    };

    if (key[0] === "n") {
      const i = Number(key.slice(1));
      const note = d.notes[i];
      if (!note) return edges;
      // dossier parent seulement si les points-dossiers sont affichés
      if (this.settings?.showHierarchy) {
        const [pk, pi] = parentOf(note.folder);
        add(0, i, pk, pi, 0);
      }
      for (const j of d.neighbors[i] ?? []) add(0, i, 0, j, 0);
    } else if (key[0] === "P") {
      // Chemin de recherche : MAIN → dossiers → fiche, allumé niveau par niveau
      const i = Number(key.slice(1));
      const note = d.notes[i];
      if (!note) return edges;
      const chain: number[] = [];
      for (let f = note.folder; f >= 0; f = d.folders[f].parent) chain.unshift(f);
      let pk = 2;
      let pi = 0;
      chain.forEach((f, k) => {
        add(pk, pi, 1, f, k * 0.3);
        pk = 1;
        pi = f;
      });
      add(pk, pi, 0, i, chain.length * 0.3);
    } else if (key[0] === "f") {
      fromFolder(Number(key.slice(1)), 0, true);
    } else if (key === "r") {
      fromFolder(-1, 0, false);
    } else {
      // Dossier mis en avant : tout son contenu, niveau par niveau
      const path = key.slice(1);
      if (path === ROOT_FOLDER) {
        fromFolder(-1, 0, false, false);
        return edges;
      }
      const start = d.folders.findIndex((f) => f.path === path);
      if (start < 0) return edges;
      let level = [start];
      for (let depth = 0; level.length > 0 && edges.length < FLOW_MAX_EDGES; depth++) {
        const next: number[] = [];
        for (const fi of level) next.push(...fromFolder(fi, depth * 0.35, false));
        level = next;
      }
    }
    return edges;
  }

  /** Position affichée d'un nœud (fiche, dossier ou racine). */
  private nodePosition(kind: number, idx: number, out: THREE.Vector3) {
    const L = this.layers!;
    if (kind === 0) return this.notePosition(idx, out);
    if (kind === 1) return this.livePosition(L.folders.from, L.folders.to, idx, out);
    return this.rootPosition(out);
  }

  private nodeColor(kind: number, idx: number, root: THREE.Color, out: THREE.Color) {
    const L = this.layers!;
    if (kind === 2) out.copy(root);
    else {
      const arr = kind === 0 ? L.notes.color : L.folders.color;
      out.setRGB(arr[idx * 3], arr[idx * 3 + 1], arr[idx * 3 + 2]);
    }
    return this.palette.toWhite(out, 0.3, out);
  }

  private rebuildFlow(key: string | null) {
    this.disposeFlow();
    if (key === null || !this.layers) return;
    const edges = this.buildFlowEdges(key);
    if (edges.length === 0) return;

    const n = edges.length;
    const pos = new Float32Array(n * 6);
    const color = new Float32Array(n * 6);
    const tAttr = new Float32Array(n * 2);
    const delay = new Float32Array(n * 2);
    const ns = n * SPARKS_PER_EDGE;
    const sparkPos = new Float32Array(ns * 3);
    const sparkColor = new Float32Array(ns * 3);
    const sparkAlpha = new Float32Array(ns);
    const root = this.rootColor();
    const ca = new THREE.Color();
    const cb = new THREE.Color();
    edges.forEach((e, k) => {
      tAttr[k * 2 + 1] = 1;
      delay[k * 2] = delay[k * 2 + 1] = e.delay;
      this.nodeColor(e.ka, e.ia, root, ca);
      this.nodeColor(e.kb, e.ib, root, cb);
      writeColor(color, k * 2, ca, 1.2);
      writeColor(color, k * 2 + 1, cb, 1.2);
      for (let s = 0; s < SPARKS_PER_EDGE; s++) writeColor(sparkColor, k * SPARKS_PER_EDGE + s, cb, 1.3);
    });

    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    lgeo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    lgeo.setAttribute("aT", new THREE.BufferAttribute(tAttr, 1));
    lgeo.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
    const lmat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.shared.uTime, uAppear: { value: 0 }, uOpacity: { value: 0.6 }, uLineGain: this.shared.uLineGain },
      vertexShader: FLOW_VERTEX,
      fragmentShader: FLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(lgeo, lmat);
    lines.frustumCulled = false;
    lines.renderOrder = 5;

    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
    sgeo.setAttribute("aColor", new THREE.BufferAttribute(sparkColor, 3));
    sgeo.setAttribute("aAlpha", new THREE.BufferAttribute(sparkAlpha, 1));
    const smat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: this.shared.uPixelRatio, uSize: { value: 3 } },
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sparks = new THREE.Points(sgeo, smat);
    sparks.frustumCulled = false;
    sparks.renderOrder = 6;

    this.scene.add(lines, sparks);
    this.flow = {
      key,
      persistent: key[0] === "F" || key[0] === "P",
      edges,
      appear: 0,
      lines,
      lgeo,
      lmat,
      sparks,
      sgeo,
      smat,
      pos,
      sparkPos,
      sparkAlpha,
    };
  }

  /** Suit les nœuds (rotation, transitions) et fait voyager les influx le long des liens. */
  private updateFlow(dt: number) {
    const key = this.flowKey();
    if (key !== (this.flow?.key ?? null)) this.rebuildFlow(key);
    const fl = this.flow;
    if (!fl || !this.layers) return;
    const s = this.settings!;
    fl.appear += dt;
    fl.lmat.uniforms.uAppear.value = fl.appear;
    // Chemin de recherche bien visible ; dossier mis en avant plus discret
    fl.lmat.uniforms.uOpacity.value = (fl.key[0] === "P" ? 0.95 : fl.persistent ? 0.4 : 0.6) * s.brightness;
    fl.smat.uniforms.uSize.value = 3.2 * s.pointSize;
    // Dossier sélectionné : seulement les faisceaux, sans les étincelles qui voyagent
    const sparks = fl.key[0] !== "F";
    fl.sparks.visible = sparks;
    const time = this.shared.uTime.value * (0.45 + s.speed * 0.25);
    const a = this.flowA;
    const b = this.flowB;
    const L = this.layers;
    fl.edges.forEach((e, k) => {
      this.nodePosition(e.ka, e.ia, a);
      this.nodePosition(e.kb, e.ib, b);
      fl.pos[k * 6] = a.x;
      fl.pos[k * 6 + 1] = a.y;
      fl.pos[k * 6 + 2] = a.z;
      fl.pos[k * 6 + 3] = b.x;
      fl.pos[k * 6 + 4] = b.y;
      fl.pos[k * 6 + 5] = b.z;
      const reach = clamp01((fl.appear - e.delay) * 2.2);
      for (let sp = 0; sparks && sp < SPARKS_PER_EDGE; sp++) {
        const t = (time + e.offset + sp / SPARKS_PER_EDGE) % 1;
        const idx = k * SPARKS_PER_EDGE + sp;
        fl.sparkPos[idx * 3] = a.x + (b.x - a.x) * t;
        fl.sparkPos[idx * 3 + 1] = a.y + (b.y - a.y) * t;
        fl.sparkPos[idx * 3 + 2] = a.z + (b.z - a.z) * t;
        fl.sparkAlpha[idx] = t < reach ? Math.sin(Math.PI * t) : 0;
      }
      // la cible s'illumine quand l'influx l'atteint (survol seulement)
      if (!fl.persistent && reach >= 1) {
        if (e.kb === 0) L.notes.setExcite(e.ib, 0.3);
        else if (e.kb === 1) L.folders.setExcite(e.ib, 0.3);
      }
    });
    fl.lgeo.attributes.position.needsUpdate = true;
    fl.sgeo.attributes.position.needsUpdate = true;
    fl.sgeo.attributes.aAlpha.needsUpdate = true;
  }

  private disposeFlow() {
    if (!this.flow) return;
    this.scene.remove(this.flow.lines, this.flow.sparks);
    this.flow.lgeo.dispose();
    this.flow.lmat.dispose();
    this.flow.sgeo.dispose();
    this.flow.smat.dispose();
    this.flow = null;
  }

  /* =========================================================
   * Fiches épinglées : étoiles repères toujours visibles et nommées
   * ========================================================= */

  /** Fiches épinglées (index dans data.notes) : étoile à 4 branches + étiquette cliquable. */
  setPinned(indices: number[]) {
    this.disposePins();
    this.pinned = [...new Set(indices)].filter((i) => i >= 0);
    if (!this.pinned.length) return;
    const n = this.pinned.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: this.shared.uPixelRatio, uSize: { value: 9 }, uTime: this.shared.uTime, uColor: { value: new THREE.Color(PIN_COLOR) } },
      vertexShader: PIN_VERTEX,
      fragmentShader: PIN_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    points.renderOrder = 8;
    this.scene.add(points);
    const labels = this.pinned.map((i) => {
      const el = document.createElement("button");
      el.className = "brain-pin-label";
      el.title = "Clic : sélectionner · double-clic : ouvrir";
      el.addEventListener("click", () => this.callbacks.onSelect(i));
      el.addEventListener("dblclick", () => this.callbacks.onOpen(i));
      this.container.appendChild(el);
      return el;
    });
    this.pinFx = { points, geo, material, labels };
  }

  private updatePins() {
    const fx = this.pinFx;
    if (!fx) return;
    const show = !!this.layers && !!this.data && !!this.settings?.showNotes && this.settings.showPinned !== false && !this.savedView;
    fx.points.visible = show;
    const attr = fx.geo.attributes.position as THREE.BufferAttribute;
    fx.material.uniforms.uSize.value = 9 * (this.settings?.pointSize ?? 1);
    this.pinned.forEach((i, k) => {
      const el = fx.labels[k];
      if (!show || i >= this.layers!.notes.count) {
        el.style.display = "none";
        attr.setXYZ(k, 0, -1e4, 0);
        return;
      }
      const p = this.notePosition(i, this.tmpVec);
      attr.setXYZ(k, p.x, p.y, p.z);
      const s = this.project(p.clone());
      if (!s) {
        el.style.display = "none";
        return;
      }
      const name = `★ ${this.data!.notes[i].name}`;
      if (el.textContent !== name) el.textContent = name;
      el.style.display = "";
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y - 12 * this.uiScale).toFixed(1)}px) translate(-50%, -100%)`;
    });
    attr.needsUpdate = true;
  }

  private disposePins() {
    if (!this.pinFx) return;
    this.scene.remove(this.pinFx.points);
    this.pinFx.geo.dispose();
    this.pinFx.material.dispose();
    this.pinFx.labels.forEach((el) => el.remove());
    this.pinFx = null;
  }

  /* =========================================================
   * Recherche : la caméra vole vers le meilleur résultat et le
   * chemin MAIN → dossiers → fiche s'allume
   * ========================================================= */

  /** Meilleur résultat de la recherche (null = recherche effacée). */
  showSearchResult(i: number | null) {
    if (i === this.searchNote) return;
    const had = this.searchNote !== null;
    this.searchNote = i !== null && this.layers && i < this.layers.notes.count ? i : null;
    if (this.searchNote !== null) this.focusNote(this.searchNote);
    else if (had && this.focus.note === null && this.focus.folder === null) this.resetView();
  }

  /* =========================================================
   * Boucle
   * ========================================================= */

  private tick = () => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.tick);

    // Fenêtre déplacée sur un écran d'un autre DPI, ou zoom Windows changé : on se recale
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const dt = Math.min(0.1, this.clock.getDelta());
    this.shared.uTime.value += dt;

    // Rotation propre de la forme : phase accumulée (figée si « Formes immobiles »)
    if (!this.settings?.freeze) this.xfB.phase += dt * this.shapeOpts().spin;
    // Inclinaison, taille et intensités glissent vers leurs réglages
    const g = Math.min(1, dt * 5);
    // Balancement lent (Tesseract, Orbitales, Tore) : la forme tourne sur plusieurs axes
    const wobble = this.settings?.freeze ? 0 : (SHAPE_SPECS[this.shape].wobble ?? 0) * Math.sin(this.shared.uTime.value * 0.21);
    this.xfB.tilt += (this.tiltTarget + wobble - this.xfB.tilt) * g;
    this.xfB.scale += (this.scaleTarget - this.xfB.scale) * g;
    for (const key of Object.keys(this.visB) as LayerKey[]) {
      this.visB[key] += (this.visBTarget[key] - this.visB[key]) * g;
    }
    this.applySpecUniforms();

    const morph = this.shared.uMorph;
    if (morph.value < 1) morph.value = Math.min(1, morph.value + dt / this.morphDur);

    // Horizon du trou noir
    const e = smooth01(morph.value);
    const h = (this.visA.horizon + (this.visB.horizon - this.visA.horizon) * e) * this.xfB.scale * this.horizonScale;
    this.horizon.scale.setScalar(Math.max(0.0001, h));
    this.horizon.visible = h > 0.01;

    if (this.layers) {
      const k = Math.min(1, dt * 7);
      for (const layer of Object.values(this.layers)) layer.step(k, dt);
    }
    if (this.folderLinks) {
      const u = this.folderLinks.material.uniforms.uAppear;
      if (u.value < 1) u.value = Math.min(1, u.value + dt * 1.6); // tracé en ~0,6 s
    }

    this.updateCamera(dt);
    this.backdrop.update(this.camera, this.controls.target, dt);
    // Azimut de la caméra dans le repère de la forme (avant inclinaison) : les arches
    // de lentille du trou noir restent toujours face à l'observateur
    {
      const c = this.camera.position;
      const t = this.xfB.tilt;
      this.shared.uCamAz.value = Math.atan2(c.x, -c.y * Math.sin(t) + c.z * Math.cos(t));
    }
    // Brouillard : il commence au pivot MAIN (le premier plan reste net)
    this.shared.uFogNear.value = this.camera.position.distanceTo(this.controls.target) * 0.92;
    this.coreBurst = Math.max(0, this.coreBurst - dt * 1.4);
    this.updateShocks(dt);
    this.updateCore();
    if (this.pointer || this.pointerDirty) this.updateHover();
    this.updateFlow(dt);
    if (this.settings?.showLabels) this.updateLabels();
    this.updateSelectionLabel();
    this.updatePins();

    this.composer.render(dt);
  };

  private tweenTo(
    target: THREE.Vector3,
    distance: number,
    fov: number,
    seconds: number,
    ease: (t: number) => number,
    track: number | null = null,
    resolve: (() => void) | null = null,
    direction: THREE.Vector3 | null = null,
  ) {
    this.tween?.resolve?.();
    const dir = direction ? direction.clone() : this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    this.tween = {
      t: 0,
      dur: Math.max(0.05, seconds),
      ease,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      fromFov: this.camera.fov,
      toPos: target.clone().addScaledVector(dir, distance),
      toTarget: target.clone(),
      toFov: fov,
      track,
      trackOffset: track !== null ? dir.clone().multiplyScalar(distance) : null,
      resolve,
    };
  }

  private updateCamera(dt: number) {
    const tw = this.tween;
    // Pivot verrouillé sur MAIN, sauf pendant la plongée vers une fiche (ouverture)
    const diving = this.savedView !== null;
    if (tw) {
      tw.t += dt;
      if (tw.track !== null && this.layers && tw.trackOffset) {
        // la fiche peut bouger (rotation de la forme) : on vise sa position actuelle
        const p = this.notePosition(tw.track);
        tw.toTarget.copy(p);
        tw.toPos.copy(p).add(tw.trackOffset);
      } else if (!diving && this.layers) {
        // MAIN peut bouger (changement de forme) : le cadrage le suit
        const r = this.pivot(this.tmpVec);
        tw.toPos.sub(tw.toTarget).add(r);
        tw.toTarget.copy(r);
      }
      const k = tw.ease(Math.min(1, tw.t / tw.dur));
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      this.camera.fov = tw.fromFov + (tw.toFov - tw.fromFov) * k;
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(this.controls.target);
      if (tw.t >= tw.dur) {
        this.tween = null;
        tw.resolve?.();
      }
      return;
    }

    if (!diving && this.layers) {
      // Le pivot (centre de la forme, du dossier ou de la fiche) : on ne peut que tourner autour et zoomer.
      // Glissement doux quand il change (désélection, rotation de la forme).
      const delta = this.pivot(this.tmpVec).sub(this.controls.target).multiplyScalar(Math.min(1, dt * 5));
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }
    this.controls.update(dt);
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    if (w === this.width && h === this.height && dpr === this.dpr) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;

    // Définition interne : le DPI de l'écran (plafonné à 2), sans dépasser ~4K de pixels rendus
    const pr = Math.max(0.5, Math.min(dpr, 2, Math.sqrt(MAX_RENDER_PIXELS / (w * h))));
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);

    // Taille des particules proportionnelle à la hauteur de la vue (comme la géométrie projetée)
    this.viewScale = h / REF_VIEW_HEIGHT;
    this.shared.uPixelRatio.value = pr * this.viewScale;
    // Lignes 1 px : plus il y a de pixels physiques, plus elles sont fines → on compense l'éclat
    const physical = (h * pr) / REF_VIEW_HEIGHT;
    this.shared.uLineGain.value = THREE.MathUtils.clamp(Math.pow(physical, 0.6), 0.85, 2.2);
    this.uiScale = THREE.MathUtils.clamp(this.viewScale, LABEL_SCALE_MIN, LABEL_SCALE_MAX);
    this.container.style.setProperty("--brain-ui-scale", this.uiScale.toFixed(3));

    // Cadrage : si le ratio change (fenêtre étroite, panneau ouvert), la caméra recule ou avance
    // d'autant pour que la forme garde la même place, en respectant le zoom de l'utilisateur
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const factor = this.computeFitFactor();
    if (this.fitFactor > 0 && Math.abs(factor / this.fitFactor - 1) > 0.002 && !this.savedView) {
      const k = factor / this.fitFactor;
      this.overviewDist *= k;
      const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(k);
      this.camera.position.copy(this.controls.target).add(offset);
      if (this.tween) this.tween.toPos.sub(this.tween.toTarget).multiplyScalar(k).add(this.tween.toTarget);
    }
    this.fitFactor = factor;
  }

  /**
   * Distance nécessaire pour qu'une sphère de rayon 1 tienne dans la vue :
   * on prend le plus petit des deux champs (vertical, ou horizontal sur un écran étroit).
   */
  private computeFitFactor() {
    const fov = THREE.MathUtils.degToRad(DEFAULT_FOV);
    const fitFov = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * this.camera.aspect));
    return 1 / Math.sin(fitFov / 2);
  }

  /* =========================================================
   * Survol, clics, étiquettes
   * ========================================================= */

  private project(v: THREE.Vector3): { x: number; y: number } | null {
    v.project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  private updateHover() {
    this.pointerDirty = false;
    let best: number | null = null;
    let bestDist = 12 * this.uiScale;
    const L = this.layers;
    if (this.pointer && L && this.settings?.showNotes && !this.tween) {
      for (let i = 0; i < L.notes.count; i++) {
        if (L.notes.target[i] < 0.3) continue;
        const s = this.project(this.notePosition(i));
        if (!s) continue;
        const d = Math.hypot(s.x - this.pointer.x, s.y - this.pointer.y);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
    }
    // Points-dossiers (si aucune fiche sous la souris)
    let bestFolder: number | null = null;
    if (best === null && this.pointer && L && this.settings?.showNotes && this.settings.showHierarchy && !this.tween) {
      let fd = 15 * this.uiScale;
      for (let i = 0; i < L.folders.count; i++) {
        if (L.folders.target[i] < 0.3) continue;
        const s = this.project(this.livePosition(L.folders.from, L.folders.to, i, this.tmpVec));
        if (!s) continue;
        const d = Math.hypot(s.x - this.pointer.x, s.y - this.pointer.y);
        if (d < fd) {
          fd = d;
          bestFolder = i;
        }
      }
    }
    if (bestFolder !== this.hoveredFolder) {
      this.hoveredFolder = bestFolder;
      const at = bestFolder === null || !L ? null : this.project(this.livePosition(L.folders.from, L.folders.to, bestFolder, this.tmpVec));
      this.callbacks.onFolderHover?.(bestFolder, at?.x ?? 0, at?.y ?? 0);
    }

    const onRoot =
      best === null && bestFolder === null && this.pointer !== null && !this.tween && this.pointerOnRoot(this.pointer);
    this.renderer.domElement.style.cursor = best !== null || bestFolder !== null || onRoot ? "pointer" : "";
    if (onRoot !== this.rootHovered) {
      this.rootHovered = onRoot;
      const at = onRoot ? this.project(this.rootPosition(new THREE.Vector3())) : null;
      this.callbacks.onRootHover?.(at);
    }
    if (best !== this.hovered) {
      this.hovered = best;
      const at = best === null ? null : this.project(this.notePosition(best));
      this.callbacks.onHover(best, at?.x ?? 0, at?.y ?? 0);
    }
  }

  private updateLabels() {
    const L = this.layers;
    const folderArea = this.focus.folder !== null && this.data ? areaOfFolder(this.data, this.focus.folder) : null;
    this.labels.forEach((el, i) => {
      const fi = this.areaFolder[i] ?? -1;
      let v: THREE.Vector3;
      let anchored = false;
      if (L && fi >= 0 && fi < L.folders.count) {
        // Position réelle du point-dossier de la zone (écartement et rotation compris)
        v = this.livePosition(L.folders.from, L.folders.to, fi, this.tmpVec);
        anchored = true;
      } else {
        v = this.livePosition(this.labelFrom, this.labelTo, i, this.tmpVec);
      }
      const s = this.project(v);
      if (!s) {
        el.style.opacity = "0";
        return;
      }
      el.style.opacity = folderArea !== null && folderArea !== i ? "0" : "1";
      // Juste au-dessus de son étoile
      el.style.transform = anchored
        ? `translate(${s.x.toFixed(1)}px, ${(s.y - 10 * this.uiScale).toFixed(1)}px) translate(-50%, -100%)`
        : `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  private updateSelectionLabel() {
    const i = this.focus.note ?? this.searchNote;
    const el = this.selectionLabel;
    this.selectionLabelNote = i;
    if (i === null || !this.layers || !this.data || i >= this.data.notes.length || this.tween) {
      el.style.display = "none";
      return;
    }
    const s = this.project(this.notePosition(i));
    if (!s) {
      el.style.display = "none";
      return;
    }
    if (el.textContent !== this.data.notes[i].name) el.textContent = this.data.notes[i].name;
    el.style.display = "";
    el.style.transform = `translate(${s.x.toFixed(1)}px, ${(s.y - 16 * this.uiScale).toFixed(1)}px) translate(-50%, -100%)`;
  }

  private localPos(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerMove = (e: PointerEvent) => {
    this.pointer = this.localPos(e);
    this.pointerDirty = true;
  };

  private onPointerLeave = () => {
    this.pointer = null;
    this.pointerDirty = true;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.downAt = this.localPos(e);
    // Une rotation manuelle interrompt le suivi de la fiche
    if (!this.tween) this.follow = null;
  };

  private onPointerUp = (e: PointerEvent) => {
    const up = this.localPos(e);
    const down = this.downAt;
    this.downAt = null;
    if (!down || Math.hypot(up.x - down.x, up.y - down.y) > 4) return; // c'était une rotation
    this.pointer = up;
    this.updateHover();
    const now = performance.now();
    const note = this.hovered;
    if (note === null) {
      this.lastClick = { note: -1, at: 0 };
      if (this.hoveredFolder !== null) this.callbacks.onFolder?.(this.hoveredFolder);
      else if (this.pointerOnRoot(up)) this.callbacks.onRoot?.();
      else this.callbacks.onSelect(null);
      return;
    }
    if (this.lastClick.note === note && now - this.lastClick.at < 350) {
      this.lastClick = { note: -1, at: 0 };
      this.callbacks.onOpen(note);
    } else {
      this.lastClick = { note, at: now };
      this.callbacks.onSelect(note);
    }
  };

  /* ---------- nettoyage ---------- */

  private disposeGraph() {
    this.disposeFlow();
    this.shocks = [];
    this.disposeFolderLinks();
    this.disposeCoreRoots();
    if (this.layers) {
      for (const layer of Object.values(this.layers)) {
        this.scene.remove(layer.object);
        layer.dispose();
      }
    }
    this.layers = null;
    this.labels.forEach((el) => el.remove());
    this.labels = [];
    if (this.hovered !== null) {
      this.hovered = null;
      this.callbacks.onHover(null, 0, 0);
    }
  }
}
