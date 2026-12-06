import { useSyncExternalStore } from "react";

/**
 * Préférences d'affichage de l'écran Fiches (localStorage, communes à tous les vaults).
 * Petit magasin partagé : chaque composant lit la valeur à jour via `useUiPref`.
 */
export interface UiPrefs {
  /** Écran d'accueil animé au lancement. */
  intro: boolean;
  /** Largeur de lecture de la zone d'écriture. */
  readingWidth: ReadingWidth;
  /** Panneau de droite de l'éditeur : plan de la fiche, liens, ou rien. */
  sidePanel: SidePanel;
  /** Barre de mise en forme visible. */
  toolbar: boolean;
  /** Fiches enregistrées automatiquement peu après la dernière frappe. */
  autoSave: boolean;
  /** Barre des fichiers visible (Ctrl+Maj+E). */
  sidebarOpen: boolean;
  /** Largeur de la barre des fichiers (px, réglée en tirant son bord). */
  sidebarWidth: number;
  /** Largeur du panneau de droite (plan / liens). */
  sidePanelWidth: number;
  /** Fermer la fenêtre range l'app près de l'horloge (capture rapide toujours dispo). */
  closeToTray: boolean;
  /** Barre de mise en forme flottante au-dessus du texte sélectionné (compatible avec la barre fixe). */
  floatingToolbar: boolean;
  /** Dashboard : ordre des blocs et blocs masqués. */
  dashOrder: string[];
  dashOff: string[];
  /** « Mes applications » : sites ajoutés au ruban (Gmail, Notion…). */
  webApps: { id: string; name: string; url: string; icon?: string }[];
  /** Mode économie : animations de thème et flous coupés (moins de processeur / carte graphique). */
  ecoFx: boolean;
  /** Météo de l'accueil : ville choisie (null = pas de météo). */
  weather: { name: string; lat: number; lon: number } | null;
  /** Dock de l'accueil : sites et dossiers ouverts d'un clic. */
  dock: { id: string; name: string; target: string; kind: "web" | "folder"; icon?: string }[];
  /** Dashboard : largeur de chaque bloc (colonnes sur 12) et couleur choisie. */
  dashSize: Record<string, number>;
  dashColor: Record<string, string>;
  /** Dashboard libre : position et taille de chaque bloc (x, w sur 24 colonnes ; y, h en rangées de 10 px). */
  dashLayout: Record<string, { x: number; y: number; w: number; h: number }>;
  /** Transparence des blocs de l'accueil en % (null = rendu du thème). */
  dashAlpha: number | null;
  /** Pseudo affiché dans « Bonsoir, … » (vide = nom de la session Windows). */
  displayName: string;
  /** Statut Discord (Rich Presence). */
  discord: { enabled: boolean; appId: string; showTitle: boolean };
  /**
   * Apps épinglées dans la barre du haut, après « Accueil » : "vault", "mail",
   * "web:<id>" (app ajoutée) ou "dock:<id>" (raccourci du dock).
   */
  pinnedApps: string[];
  /** Couleur des cases de l'Accueil par app (même identifiants) : "#rrggbb" ou "accent" ; absente = transparente. */
  appColors: Record<string, string>;
  /** Disposition de l'Accueil : orbite 3D autour du logo, ou bento de cases. */
  homeLayout: "orbit" | "bento";
  /** Accueil : texte d'accueil choisi (vide = « Bonjour / Bonsoir… » selon l'heure). */
  greetingText: string;
  /** Accueil : phrase sous l'accueil choisie (vide = phrase automatique). */
  greetingSub: string;
}

/** Blocs du dashboard, dans l'ordre par défaut (colonne principale puis colonne de droite). */
export const HOME_WIDGETS = ["stats", "dock", "capture", "recent", "tasks", "tools", "inbox", "mail", "music", "week", "system", "rediscover"] as const;

export const SIDEBAR_WIDTH = { min: 200, max: 560, def: 288 };
export const SIDE_PANEL_WIDTH = { min: 200, max: 520, def: 272 };

export type ReadingWidth = "narrow" | "normal" | "wide" | "full";
export type SidePanel = "outline" | "links" | "none";

export const READING_WIDTHS: { id: ReadingWidth; label: string; px: string }[] = [
  { id: "narrow", label: "Étroite", px: "640px" },
  { id: "normal", label: "Normale", px: "780px" },
  { id: "wide", label: "Large", px: "1000px" },
  { id: "full", label: "Pleine", px: "100%" },
];

const KEY = "secondBrain.uiPrefs";
const DEFAULTS: UiPrefs = { intro: true, readingWidth: "normal", sidePanel: "outline", toolbar: true, autoSave: true, sidebarOpen: true, sidebarWidth: SIDEBAR_WIDTH.def, sidePanelWidth: SIDE_PANEL_WIDTH.def, closeToTray: true, floatingToolbar: true, dashOrder: [...HOME_WIDGETS], dashOff: ["tools"], webApps: [], ecoFx: false, weather: null, dock: [], dashSize: {}, dashColor: {}, dashLayout: {}, dashAlpha: null, displayName: "", discord: { enabled: false, appId: "", showTitle: false }, pinnedApps: ["vault", "mail"], appColors: {}, homeLayout: "orbit", greetingText: "", greetingSub: "" };

const load = (): UiPrefs => {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<UiPrefs>) : {};
    // Ancienne préférence du panneau Liens (avant ce magasin)
    if (!raw && localStorage.getItem("secondBrain.linksPanel") === "closed") parsed.sidePanel = "outline";
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
};

let state = load();
const listeners = new Set<() => void>();

export function getUiPrefs(): UiPrefs {
  return state;
}

export function setUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]) {
  if (state[key] === value) return;
  state = { ...state, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* stockage indisponible */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** Être prévenu de tout changement de préférence (hors React). */
export const subscribeUiPrefs = subscribe;

export function useUiPrefs(): UiPrefs {
  return useSyncExternalStore(subscribe, () => state);
}
