import { useSyncExternalStore } from "react";

/**
 * Thèmes d'INTERFACE : menus, panneaux, barres d'outils, fond de l'éditeur.
 * Ils ne touchent jamais au rendu 3D (nœuds, liens), réglé dans « Couleurs ».
 */
export type UiStyle =
  /** Panneaux opaques (thèmes classiques). */
  | "solid"
  /** Verre dépoli : panneaux translucides floutés sur un fond de halos colorés. */
  | "glass"
  /** Dégradés fluides animés derrière des panneaux translucides. */
  | "liquid"
  /** Couleurs vives : panneaux teintés, titres en dégradé. */
  | "color"
  /** Verre sombre façon Obsidian : panneaux translucides, reflet qui passe au survol. */
  | "obsidian"
  /** Terminal : lignes de balayage discrètes, lueur néon, titres en police à chasse fixe. */
  | "matrix"
  /** Nébuleuse : micro-particules qui dérivent lentement derrière l'interface. */
  | "space"
  /** OLED : noir pur, aucun effet, contraste maximal. */
  | "oled"
  /** Aurore boréale : rubans de lumière qui ondulent dans un ciel étoilé. */
  | "aurora"
  /** Synthwave : soleil rétro rayé, grille néon qui défile vers l'horizon. */
  | "synthwave"
  /** Abysses : rayons de lumière sous l'eau, reflets mouvants, bulles. */
  | "ocean"
  /** Personnalisé : couleurs, image / GIF / vidéo de fond, effet au choix. */
  | "custom";

export interface UiTheme {
  id: string;
  name: string;
  /** Accent principal / secondaire (boutons, sélection, curseurs, liens). */
  accent: string;
  accent2: string;
  /** Troisième teinte (halos des thèmes Glass / Liquid / Color). */
  accent3?: string;
  /** Fond de l'application. */
  bg: string;
  /** Fond des panneaux latéraux et barres (peut être translucide). */
  panel: string;
  /** Fond de la zone d'écriture (peut être translucide). */
  editor: string;
  /** Rendu des panneaux de l'écran Fiches. */
  style?: UiStyle;
}

export const UI_THEMES: UiTheme[] = [
  // Ambiances
  {
    id: "glass",
    name: "Glass",
    style: "glass",
    accent: "#a5b4fc",
    accent2: "#f0abfc",
    accent3: "#5eead4",
    bg: "#070812",
    panel: "rgba(22, 24, 40, 0.42)",
    editor: "rgba(12, 13, 24, 0.34)",
  },
  {
    id: "liquid",
    name: "Liquid",
    style: "liquid",
    accent: "#38bdf8",
    accent2: "#a855f7",
    accent3: "#f472b6",
    bg: "#05060f",
    panel: "rgba(14, 16, 32, 0.46)",
    editor: "rgba(8, 9, 20, 0.40)",
  },
  {
    id: "color",
    name: "Color",
    style: "color",
    accent: "#ff5c8a",
    accent2: "#ffb547",
    accent3: "#5b8cff",
    bg: "#120a1f",
    panel: "#1c1030",
    editor: "#150c25",
  },
  {
    id: "sunset",
    name: "Sunset",
    style: "liquid",
    accent: "#fb923c",
    accent2: "#f43f5e",
    accent3: "#facc15",
    bg: "#0d0608",
    panel: "rgba(30, 14, 16, 0.48)",
    editor: "rgba(18, 8, 10, 0.40)",
  },
  {
    id: "frost",
    name: "Givre",
    style: "glass",
    accent: "#7dd3fc",
    accent2: "#e0f2fe",
    accent3: "#818cf8",
    bg: "#060a10",
    panel: "rgba(20, 30, 44, 0.42)",
    editor: "rgba(10, 16, 26, 0.34)",
  },
  {
    id: "candy",
    name: "Candy",
    style: "color",
    accent: "#22d3ee",
    accent2: "#a3e635",
    accent3: "#e879f9",
    bg: "#061217",
    panel: "#0b1e26",
    editor: "#08171e",
  },
  // Thèmes animés
  {
    id: "obsidian-glass",
    name: "Obsidian Glass",
    style: "obsidian",
    accent: "#a78bfa",
    accent2: "#7c3aed",
    accent3: "#c4b5fd",
    bg: "#0b0a10",
    panel: "rgba(24, 22, 33, 0.72)",
    editor: "rgba(14, 13, 20, 0.6)",
  },
  {
    id: "cyber-matrix",
    name: "Cyber Matrix",
    style: "matrix",
    accent: "#4ade80",
    accent2: "#22d3ee",
    accent3: "#a3e635",
    bg: "#020604",
    panel: "#04100a",
    editor: "#030b07",
  },
  {
    id: "deep-space",
    name: "Deep Space",
    style: "space",
    accent: "#7aa2ff",
    accent2: "#2f5bea",
    accent3: "#38bdf8",
    bg: "#01040f",
    panel: "rgba(3, 9, 28, 0.8)",
    editor: "rgba(2, 6, 20, 0.62)",
  },
  {
    id: "aurora-borealis",
    name: "Aurore boréale",
    style: "aurora",
    accent: "#5eead4",
    accent2: "#a78bfa",
    accent3: "#4ade80",
    bg: "#020a10",
    panel: "rgba(4, 16, 24, 0.78)",
    editor: "rgba(3, 12, 18, 0.6)",
  },
  {
    id: "synthwave",
    name: "Synthwave",
    style: "synthwave",
    accent: "#f472b6",
    accent2: "#22d3ee",
    accent3: "#fbbf24",
    bg: "#0d0418",
    panel: "rgba(20, 8, 34, 0.8)",
    editor: "rgba(14, 5, 26, 0.62)",
  },
  {
    id: "abyss",
    name: "Abysses",
    style: "ocean",
    accent: "#38bdf8",
    accent2: "#2dd4bf",
    accent3: "#818cf8",
    bg: "#010d17",
    panel: "rgba(2, 20, 34, 0.78)",
    editor: "rgba(2, 15, 26, 0.6)",
  },
  {
    id: "oled",
    name: "Monochrome OLED",
    style: "oled",
    accent: "#e5e5e5",
    accent2: "#a3a3a3",
    accent3: "#737373",
    bg: "#000000",
    panel: "#000000",
    editor: "#000000",
  },
  // Classiques
  { id: "indigo", name: "Indigo", accent: "#818cf8", accent2: "#c084fc", bg: "#09090b", panel: "#131316", editor: "#0b0b0e" },
  { id: "neon", name: "Néon", accent: "#ff2d92", accent2: "#32ade6", bg: "#0a070c", panel: "#150f18", editor: "#0c0810" },
  { id: "aurora", name: "Aurore", accent: "#34d399", accent2: "#a78bfa", bg: "#060c0a", panel: "#0e1714", editor: "#08100d" },
  { id: "ember", name: "Braise", accent: "#fbbf24", accent2: "#f97316", bg: "#0d0906", panel: "#18110b", editor: "#110c08" },
  { id: "ocean", name: "Océan", accent: "#67e8f9", accent2: "#3b82f6", bg: "#05090f", panel: "#0c1420", editor: "#070d15" },
  { id: "cosmos", name: "Cosmos", accent: "#c4b5fd", accent2: "#7c3aed", bg: "#08060f", panel: "#120e1d", editor: "#0b0814" },
  { id: "forest", name: "Forêt", accent: "#a3e635", accent2: "#22c55e", bg: "#070a06", panel: "#10160d", editor: "#090d08" },
  { id: "mono", name: "Monochrome", accent: "#d4d4d8", accent2: "#71717a", bg: "#0a0a0a", panel: "#141414", editor: "#0c0c0c" },
];

export const styleOf = (t: UiTheme): UiStyle => t.style ?? "solid";

/* ---------- Thème personnalisé ---------- */
export type CustomFx = "none" | "stars" | "bokeh" | "aurora" | "rain";
export interface CustomThemeConfig {
  accent: string;
  accent2: string;
  bg: string;
  panel: string;
  /** Opacité des panneaux (0 = transparents, 100 = opaques). */
  panelAlpha: number;
  /** Fond : image / GIF / vidéo copiée dans le dossier de l'app (null = couleur seule). */
  media: { file: string; kind: "image" | "video" } | null;
  /** Assombrissement du fond (0 à 85 %) : lisibilité du texte par-dessus. */
  dim: number;
  /** Effet animé par-dessus le fond. */
  fx: CustomFx;
  /** Panneaux en verre dépoli (léger flou). */
  glass: boolean;
}
const CUSTOM_KEY = "secondBrain.customTheme";
const CUSTOM_DEFAULT: CustomThemeConfig = { accent: "#f59e0b", accent2: "#ec4899", bg: "#0b0b12", panel: "#14141c", panelAlpha: 78, media: null, dim: 35, fx: "none", glass: true };

export function getCustomTheme(): CustomThemeConfig {
  try {
    return { ...CUSTOM_DEFAULT, ...JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "{}") };
  } catch {
    return { ...CUSTOM_DEFAULT };
  }
}
export function setCustomTheme(patch: Partial<CustomThemeConfig>) {
  const next = { ...getCustomTheme(), ...patch };
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(next));
  } catch {
    /* stockage indisponible */
  }
  customVersion++;
  if (current === "custom") applyUiTheme(getUiTheme());
  listeners.forEach((l) => l());
}
let customVersion = 0;

const hexA = (hex: string, alpha: number) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${(alpha / 100).toFixed(2)})`;
};

function customTheme(): UiTheme {
  const c = getCustomTheme();
  return {
    id: "custom",
    name: "Personnalisé",
    style: "custom",
    accent: c.accent,
    accent2: c.accent2,
    accent3: c.accent2,
    bg: c.bg,
    panel: hexA(c.panel, c.panelAlpha),
    editor: hexA(c.bg, Math.max(0, c.panelAlpha - 18)),
  };
}

const KEY = "secondBrain.uiTheme";
const listeners = new Set<() => void>();

const load = (): string => {
  try {
    const id = localStorage.getItem(KEY);
    return id && (id === "custom" || UI_THEMES.some((t) => t.id === id)) ? id : "indigo";
  } catch {
    return "indigo";
  }
};

let current = load();

export function getUiTheme(): UiTheme {
  if (current === "custom") return customTheme();
  return UI_THEMES.find((t) => t.id === current) ?? UI_THEMES[0];
}

export function setUiTheme(id: string) {
  if (id !== "custom" && !UI_THEMES.some((t) => t.id === id)) return;
  current = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* stockage indisponible */
  }
  applyUiTheme(getUiTheme());
  listeners.forEach((l) => l());
}

/** Passe au thème suivant (palette de commandes). */
export function cycleUiTheme(delta = 1) {
  const i = UI_THEMES.findIndex((t) => t.id === current);
  const next = UI_THEMES[(i + delta + UI_THEMES.length) % UI_THEMES.length];
  setUiTheme(next.id);
  return next;
}

/** Pose les variables CSS du thème sur la page (toute l'interface les lit). */
export function applyUiTheme(t: UiTheme) {
  const root = document.documentElement;
  const s = root.style;
  s.setProperty("--accent", t.accent);
  s.setProperty("--accent2", t.accent2);
  s.setProperty("--accent3", t.accent3 ?? t.accent2);
  s.setProperty("--ui-bg", t.bg);
  s.setProperty("--ui-panel", t.panel);
  s.setProperty("--ui-editor", t.editor);
  root.dataset.uiStyle = styleOf(t);
  if (t.id === "custom") {
    const c = getCustomTheme();
    root.dataset.customFx = c.fx;
    root.toggleAttribute("data-custom-glass", c.glass);
    s.setProperty("--custom-dim", String(c.dim / 100));
  } else {
    delete root.dataset.customFx;
    root.removeAttribute("data-custom-glass");
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Thème d'interface courant (partagé entre la Brain View et l'éditeur). */
export function useUiTheme(): UiTheme {
  useSyncExternalStore(subscribe, () => `${current}:${customVersion}`);
  return getUiTheme();
}
