import { DEFAULT_SHAPE_OPTIONS, SHAPES, type ShapeId, type ShapeOptions } from "./brainLayout";

/** Filaments transversaux : aucun, #tags partagés, ou #tags + [[liens]] entre dossiers. */
export type CrossLinkMode = "off" | "tags" | "all";

export type ColorBy = "one" | "gradient" | "folder" | "time" | "level";

/** Mode « Niveaux » : une couleur par niveau de l'arborescence. */
export interface LevelColors {
  root: string;
  folder: string;
  sub: string;
  note: string;
}

/** Dégradé 2 couleurs : selon la profondeur dans l'arborescence ou d'un bout à l'autre de la forme. */
export type GradientAxis = "depth" | "shape";

export type FolderLinkStyle = "web" | "star" | "chain";

/** Liens tracés entre les fiches du dossier sélectionné. */
export interface FolderLinkSettings {
  enabled: boolean;
  /** Toile (chaque fiche reliée à ses voisines), étoile (vers le centre du dossier), chaîne (ordre chronologique). */
  style: FolderLinkStyle;
  /** Toile : connexions par fiche (MAX_DENSITY = toutes). */
  density: number;
  /** "area" = couleur de la zone, "rainbow", ou une couleur hex. */
  color: string;
  /** 0..3 */
  brightness: number;
  /** Vitesse du flux lumineux qui parcourt les liens (0 = immobile). */
  flow: number;
}

export const MAX_DENSITY = 30;

export interface BrainSettings {
  /** Forme affichée (Brain, Clusters, Black Hole, Galaxy, DNA, Constellation). */
  shape: ShapeId;
  /** 0..1 : écartement des points. */
  spread: number;
  colorBy: ColorBy;
  /** Couleurs du mode « Niveaux » : MAIN, dossiers principaux, sous-dossiers, fiches. */
  levelColors: LevelColors;
  /** Couleur unique (hex) ou "rainbow". */
  color: string;
  showBody: boolean;
  showNotes: boolean;
  showLabels: boolean;
  allLinks: boolean;
  /** Dossiers en points + liens de l'arborescence (MAIN → dossiers → fiches). */
  showHierarchy: boolean;
  /** 0..2 : écart de taille MAIN > dossiers > sous-dossiers > fiches (Folder Scale). */
  folderScale: number;
  /** Faux = aucun lien permanent : seulement les points, les liens apparaissent au survol. */
  showLinks: boolean;
  /** 0..1 : intensité des liens affichés en permanence (les flux au survol ne sont pas touchés). */
  linkIntensity: number;
  /** 0..1 : brouillard de profondeur (les nœuds du fond s'estompent dans le noir). */
  fog: number;
  /** Filaments transversaux : #tags partagés, et aussi [[liens]] entre dossiers différents. */
  crossLinks: CrossLinkMode;
  crossColor: string;
  /** Heatmap : fiches modifiées dans les 24 h plus brillantes (halo pulsant), anciennes atténuées. */
  heatmap: boolean;
  /** Mode économie : boucle 3D en pause dans l'éditeur ou quand la fenêtre est inactive. */
  eco: boolean;
  turning: boolean;
  /** Formes immobiles : plus de rotation propre (disque, galaxie, hélice...). */
  freeze: boolean;
  /** Réglages propres à chaque forme. */
  shapeOptions: Record<ShapeId, ShapeOptions>;
  folderLinks: FolderLinkSettings;
  /** Couleur secondaire du dégradé (la primaire est `color`). */
  color2: string;
  /** Nœud racine MAIN : "auto" (suit la couleur principale) ou une couleur hex. */
  rootColor: string;
  /** 0..2 : luminosité du halo de MAIN et de ses racines. */
  rootBrightness: number;
  gradientAxis: GradientAxis;
  /** 0..2 : vitesse de rotation et de l'influx. */
  speed: number;
  /** 0.2..2 : taille des points (Mesh size). */
  pointSize: number;
  /** 0..2 : intensité du halo (bloom). */
  glow: number;
  /** 0..1 : amplitude de la pulsation. */
  pulsing: number;
  /** 0..2 : luminosité des liens. */
  brightness: number;
  /** 0..1 : ciel étoilé et nébuleuse d'ambiance derrière les formes (0 = masqués). */
  backdrop: number;
  /** Fiches épinglées affichées comme des étoiles repères étiquetées. */
  showPinned: boolean;
  /** Étoiles filantes dans le ciel. */
  shootingStars: boolean;
  /** 0..1 : aurores boréales (0 = aucune). */
  aurora: number;
  /** Couleurs des aurores : bas du rideau → haut. */
  auroraColor1: string;
  auroraColor2: string;
}

export const DEFAULT_BRAIN_SETTINGS: BrainSettings = {
  shape: "brain",
  spread: 0,
  colorBy: "one",
  levelColors: { root: "#ffd27a", folder: "#ff2d92", sub: "#a78bfa", note: "#67e8f9" },
  color: "#ff3b30",
  showBody: true,
  showNotes: true,
  showLabels: false,
  allLinks: true,
  showHierarchy: true,
  folderScale: 1,
  showLinks: true,
  linkIntensity: 1,
  fog: 0.35,
  crossLinks: "tags",
  crossColor: "#ffd166",
  heatmap: true,
  eco: true,
  turning: true,
  freeze: false,
  shapeOptions: DEFAULT_SHAPE_OPTIONS,
  folderLinks: { enabled: true, style: "web", density: 6, color: "area", brightness: 1, flow: 0.6 },
  color2: "#32ade6",
  gradientAxis: "depth",
  rootColor: "auto",
  rootBrightness: 1,
  speed: 1,
  pointSize: 1,
  glow: 1,
  pulsing: 0.5,
  brightness: 1,
  backdrop: 0.6,
  showPinned: true,
  shootingStars: true,
  aurora: 0.6,
  auroraColor1: "#2bff9a",
  auroraColor2: "#8a5cff",
};

export const SWATCHES = [
  "#ff3b30",
  "#ff9500",
  "#ffcc00",
  "#34c759",
  "#32ade6",
  "#3b82f6",
  "#a855f7",
  "#ff2d92",
  "#ffffff",
  "rainbow",
];

/** Dégradé de la frise du temps : ancien (rouge) → récent (cyan). */
export const TIME_GRADIENT = ["#ff2d55", "#ff9500", "#ffd60a", "#30d158", "#64d2ff"];

/** Thèmes prêts à l'emploi : couleurs des nœuds, halo de MAIN, liens et éclat en un clic. */
export interface BrainTheme {
  id: string;
  name: string;
  /** Aperçu (dégradé CSS) */
  preview: string;
  patch: Partial<Omit<BrainSettings, "folderLinks">> & { folderLinks?: Partial<FolderLinkSettings> };
}

export const THEMES: BrainTheme[] = [
  {
    id: "neon",
    name: "Néon",
    preview: "linear-gradient(135deg, #ff2d92, #a855f7 50%, #32ade6)",
    patch: {
      colorBy: "gradient", color: "#ff2d92", color2: "#32ade6", gradientAxis: "shape",
      rootColor: "#f0abfc", rootBrightness: 1.3, glow: 1.4, brightness: 1.3, pulsing: 0.6, pointSize: 1,
      folderLinks: { color: "#f0abfc", brightness: 1.4, flow: 0.9 },
    },
  },
  {
    id: "aurore",
    name: "Aurore",
    preview: "linear-gradient(135deg, #34d399, #22d3ee 45%, #a78bfa)",
    patch: {
      colorBy: "gradient", color: "#34d399", color2: "#a78bfa", gradientAxis: "depth",
      rootColor: "#d1fae5", rootBrightness: 1.1, glow: 1.2, brightness: 1, pulsing: 0.45, pointSize: 1,
      folderLinks: { color: "#67e8f9", brightness: 1.1, flow: 0.5 },
    },
  },
  {
    id: "braise",
    name: "Braise",
    preview: "linear-gradient(135deg, #fde047, #f97316 45%, #dc2626)",
    patch: {
      colorBy: "gradient", color: "#fbbf24", color2: "#dc2626", gradientAxis: "depth",
      rootColor: "#fff1c9", rootBrightness: 1.5, glow: 1.5, brightness: 1.1, pulsing: 0.7, pointSize: 1.05,
      folderLinks: { color: "#fb923c", brightness: 1.3, flow: 1 },
    },
  },
  {
    id: "ocean",
    name: "Océan",
    preview: "linear-gradient(135deg, #67e8f9, #3b82f6 50%, #1e3a8a)",
    patch: {
      colorBy: "gradient", color: "#67e8f9", color2: "#2563eb", gradientAxis: "shape",
      rootColor: "#e0f2fe", rootBrightness: 1.1, glow: 1.1, brightness: 0.9, pulsing: 0.35, pointSize: 0.95,
      folderLinks: { color: "#38bdf8", brightness: 1, flow: 0.4 },
    },
  },
  {
    id: "cosmos",
    name: "Cosmos",
    preview: "linear-gradient(135deg, #fef3c7, #c084fc 45%, #312e81)",
    patch: {
      colorBy: "gradient", color: "#fef3c7", color2: "#7c3aed", gradientAxis: "shape",
      rootColor: "#ffffff", rootBrightness: 1.4, glow: 1.3, brightness: 0.8, pulsing: 0.3, pointSize: 0.9,
      folderLinks: { color: "#c4b5fd", brightness: 1, flow: 0.3 },
    },
  },
  {
    id: "foret",
    name: "Forêt",
    preview: "linear-gradient(135deg, #d9f99d, #22c55e 50%, #14532d)",
    patch: {
      colorBy: "gradient", color: "#bef264", color2: "#15803d", gradientAxis: "depth",
      rootColor: "#fef9c3", rootBrightness: 1, glow: 0.9, brightness: 0.9, pulsing: 0.4, pointSize: 1,
      folderLinks: { color: "#86efac", brightness: 0.9, flow: 0.35 },
    },
  },
  {
    id: "dossiers",
    name: "Arc-en-ciel",
    preview: "conic-gradient(#0a84ff, #30d158, #ffd60a, #ff9f0a, #ff375f, #bf5af2, #0a84ff)",
    patch: {
      colorBy: "folder", rootColor: "auto", rootBrightness: 1.2, glow: 1.1, brightness: 1, pulsing: 0.5, pointSize: 1,
      folderLinks: { color: "area", brightness: 1, flow: 0.6 },
    },
  },
  {
    id: "mono",
    name: "Monochrome",
    preview: "linear-gradient(135deg, #ffffff, #71717a 60%, #27272a)",
    patch: {
      colorBy: "one", color: "#ffffff", rootColor: "#ffffff", rootBrightness: 1, glow: 0.8, brightness: 0.7,
      pulsing: 0.2, pointSize: 0.9,
      folderLinks: { color: "#d4d4d8", brightness: 0.8, flow: 0.25 },
    },
  },
];

/** Couleur affichée pour MAIN : choisie, sinon couleur principale, sinon doré. */
export function rootDisplayColor(s: BrainSettings): string {
  if (s.colorBy === "level") return s.levelColors.root;
  if (s.rootColor.startsWith("#")) return s.rootColor;
  if ((s.colorBy === "one" || s.colorBy === "gradient") && s.color.startsWith("#")) return s.color;
  return "#ffd27a";
}

/** Couleurs d'accent de l'interface (menus, curseurs, boutons) : elles suivent le thème. */
export function interfaceAccent(s: BrainSettings): { accent: string; accent2: string } {
  const primary = s.color.startsWith("#") ? s.color : null;
  if (s.colorBy === "gradient" && primary) return { accent: primary, accent2: s.color2 };
  if (s.colorBy === "one" && primary && primary.toLowerCase() !== "#ffffff") return { accent: primary, accent2: primary };
  if (s.colorBy === "one" && primary) return { accent: "#a1a1aa", accent2: "#e4e4e7" }; // monochrome
  if (s.colorBy === "time") return { accent: "#ff9500", accent2: "#64d2ff" };
  if (s.colorBy === "level") return { accent: s.levelColors.folder, accent2: s.levelColors.note };
  return { accent: "#818cf8", accent2: "#c084fc" };
}

/** Applique un thème en gardant les autres réglages (forme, affichage...). */
export function applyTheme(s: BrainSettings, theme: BrainTheme): BrainSettings {
  const { folderLinks, ...rest } = theme.patch;
  return { ...s, ...rest, folderLinks: { ...s.folderLinks, ...folderLinks } };
}

const STORAGE_KEY = "secondBrain.brainView";

export function loadBrainSettings(): BrainSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BrainSettings> & { form?: number };
      const merged = { ...DEFAULT_BRAIN_SETTINGS, ...saved };
      // Ancienne version : slider Anatomy ↔ Clusters
      if (!saved.shape && typeof saved.form === "number") merged.shape = saved.form >= 0.5 ? "clusters" : "brain";
      if (!SHAPES.includes(merged.shape)) merged.shape = "brain";
      // Options par forme : on complète forme par forme (nouvelles formes, nouveaux champs)
      merged.shapeOptions = Object.fromEntries(
        SHAPES.map((s) => [s, { ...DEFAULT_SHAPE_OPTIONS[s], ...(saved.shapeOptions?.[s] ?? {}) }]),
      ) as Record<ShapeId, ShapeOptions>;
      merged.folderLinks = { ...DEFAULT_BRAIN_SETTINGS.folderLinks, ...(saved.folderLinks ?? {}) };
      merged.levelColors = { ...DEFAULT_BRAIN_SETTINGS.levelColors, ...(saved.levelColors ?? {}) };
      delete (merged as { core?: unknown }).core; // ancienne fonction « Cœur », retirée
      if (merged.color === "rainbow" && merged.colorBy === "gradient") merged.color = "#ff3b30";
      delete (merged as { form?: number }).form;
      return merged;
    }
  } catch {
    /* réglages illisibles : valeurs par défaut */
  }
  return DEFAULT_BRAIN_SETTINGS;
}

export function saveBrainSettings(s: BrainSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* stockage indisponible : tant pis */
  }
}
