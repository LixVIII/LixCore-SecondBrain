import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

/**
 * App « Jeux » : bibliothèque qui réunit les jeux installés de tous les launchers (détectés côté
 * Rust, `games.rs`) et les jeux ajoutés à la main (.exe). Réglages par jeu gardés ici (localStorage,
 * clé `secondBrain.games`, donc aussi dans reglages.json) : favoris, cachés, nom, jaquette perso,
 * dernière partie lancée depuis Second Brain.
 */
export type Launcher = "steam" | "epic" | "gog" | "ubisoft" | "ea" | "battlenet" | "riot" | "custom";

export interface Game {
  id: string;
  name: string;
  launcher: Launcher;
  /** Adresse du launcher (steam://…) ou exécutable. */
  launch: string;
  args: string[];
  cover: string;
  banner: string;
  /** Icône du jeu (data URL), quand le launcher en garde une (Riot). */
  icon: string;
  install_dir: string;
}

export const LAUNCHERS: Record<Launcher, { label: string; color: string; short: string }> = {
  steam: { label: "Steam", color: "#66c0f4", short: "S" },
  epic: { label: "Epic Games", color: "#e5e5e5", short: "E" },
  gog: { label: "GOG", color: "#a35bdc", short: "G" },
  ubisoft: { label: "Ubisoft", color: "#3d8bff", short: "U" },
  ea: { label: "EA", color: "#ff4d5a", short: "EA" },
  battlenet: { label: "Battle.net", color: "#29a8ff", short: "B" },
  riot: { label: "Riot", color: "#ff4655", short: "R" },
  custom: { label: "Ajoutés", color: "#a1a1aa", short: "+" },
};

export interface CustomGame {
  id: string;
  name: string;
  exe: string;
}

export interface GamesState {
  fav: string[];
  hidden: string[];
  /** Nom choisi par jeu. */
  names: Record<string, string>;
  /** Jaquette choisie par jeu (data URL JPEG ~300 × 450). */
  covers: Record<string, string>;
  /** Dernière partie lancée depuis Second Brain (ms). */
  played: Record<string, number>;
  /** Jaquettes trouvées automatiquement (boutique Steam) ; "" = cherché, rien trouvé. */
  found: Record<string, { cover: string; banner: string } | "">;
  custom: CustomGame[];
}

const KEY = "secondBrain.games";
const EMPTY: GamesState = { fav: [], hidden: [], names: {}, covers: {}, played: {}, found: {}, custom: [] };

const load = (): GamesState => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<GamesState>) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
};
let state = load();
const listeners = new Set<() => void>();

export function setGames(patch: Partial<GamesState> | ((s: GamesState) => Partial<GamesState>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* stockage plein (trop de jaquettes ?) : on garde en mémoire */
  }
  listeners.forEach((l) => l());
}

export function useGamesState(): GamesState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Jeux ajoutés à la main → même forme que les jeux détectés. */
export const customToGame = (c: CustomGame): Game => ({ id: `custom:${c.id}`, name: c.name, launcher: "custom", launch: c.exe, args: [], cover: "", banner: "", icon: "", install_dir: "" });

/**
 * Jaquettes manquantes (Ubisoft, EA, GOG, Battle.net, jeux ajoutés…) : recherche du même titre dans
 * la boutique Steam (côté Rust). Les résultats sont gardés ; `force` refait la recherche des jeux
 * restés sans image.
 */
let finding = false;
export async function findMissingCovers(games: Game[], force = false) {
  if (finding) return;
  const found = state.found;
  const todo = games.filter((g) => !g.cover && (force ? !found[g.id] : found[g.id] === undefined)).map((g) => ({ id: g.id, name: state.names[g.id] || g.name }));
  if (!todo.length) return;
  finding = true;
  try {
    const res = await invoke<{ id: string; steam_id: number; cover: string; banner: string }[]>("games_find_covers", { items: todo });
    setGames((s) => {
      const next = { ...s.found };
      for (const r of res) next[r.id] = r.steam_id ? { cover: r.cover, banner: r.banner } : "";
      return { found: next };
    });
  } catch {
    /* hors ligne : on réessaiera plus tard */
  } finally {
    finding = false;
  }
}

/* ----- détection (mise en cache le temps de la session) ----- */
let scanCache: Promise<Game[]> | null = null;
export function scanGames(force = false): Promise<Game[]> {
  if (!force && scanCache) return scanCache;
  scanCache = invoke<Game[]>("games_scan").catch((e) => {
    scanCache = null;
    throw e;
  });
  return scanCache;
}

export async function launchGame(g: Game) {
  await invoke("games_launch", { target: g.launch, args: g.args });
  setGames((s) => ({ played: { ...s.played, [g.id]: Date.now() } }));
}

/** Image choisie → jaquette JPEG 300 × 450 (recadrée au centre), légère pour les réglages. */
export function toCover(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Ce fichier n'est pas une image lisible"));
    };
    img.onload = () => {
      const W = 300;
      const H = 450;
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d")!;
      const k = Math.max(W / img.width, H / img.height);
      const w = img.width * k;
      const h = img.height * k;
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.src = url;
  });
}
