import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

/**
 * Musique en cours, toutes apps confondues (Spotify, Deezer, YouTube Music, Apple Music…),
 * lue via les commandes multimédia de Windows (commande Rust `media_now`).
 * Une seule interrogation toutes les 2 s, partagée par tous les composants, et seulement
 * quand l'app est visible.
 */
export interface NowPlaying {
  app: string;
  title: string;
  artist: string;
  album: string;
  playing: boolean;
  position_ms: number;
  duration_ms: number;
  thumb: string | null;
  key: string;
  shuffle: boolean | null;
  repeat: "none" | "track" | "list" | null;
  can_shuffle: boolean;
  can_repeat: boolean;
  can_seek: boolean;
}

let state: NowPlaying | null = null;
let thumb: string | null = null;
let polledAt = 0;
let timer: number | null = null;
let users = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function poll(fresh = false) {
  if (document.hidden && !fresh) return;
  try {
    const r = await invoke<NowPlaying | null>("media_now", { fresh });
    polledAt = Date.now();
    if (r?.thumb) thumb = r.thumb;
    if (!r) thumb = null;
    const next = r ? { ...r, thumb } : null;
    const changed =
      JSON.stringify({ ...state, position_ms: 0 }) !== JSON.stringify({ ...next, position_ms: 0 }) ||
      Math.abs((state?.position_ms ?? 0) - (next?.position_ms ?? 0)) > 1500;
    state = next;
    if (changed) emit();
  } catch {
    /* hors Windows / hors Tauri */
  }
}

function start() {
  if (timer !== null) return;
  void poll(true);
  timer = window.setInterval(() => void poll(), 2000);
}
function stop() {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Morceau en cours (null : rien ne joue). */
export function useNowPlaying(): NowPlaying | null {
  useEffect(() => {
    users++;
    start();
    return () => {
      users--;
      if (users === 0) stop();
    };
  }, []);
  return useSyncExternalStore(subscribe, () => state);
}

/** Position estimée en continu entre deux mesures (barre de progression fluide). */
export function livePosition(np: NowPlaying): number {
  if (!np.playing) return np.position_ms;
  return Math.min(np.duration_ms || Infinity, np.position_ms + (Date.now() - polledAt));
}

/** Va à une position du morceau (la barre bouge tout de suite, l'app suit). */
export async function mediaSeek(ms: number) {
  if (state) {
    state = { ...state, position_ms: Math.max(0, Math.round(ms)) };
    polledAt = Date.now();
    emit();
  }
  try {
    await invoke("media_seek", { positionMs: Math.max(0, Math.round(ms)) });
  } catch {
    /* rien */
  }
  window.setTimeout(() => void poll(), 400);
}

export async function mediaControl(action: "toggle" | "next" | "prev" | "shuffle" | "repeat") {
  try {
    await invoke("media_control", { action });
  } catch {
    /* rien */
  }
  window.setTimeout(() => void poll(), 350);
}

/** Volume général de Windows (0 à 1) + sourdine ; relu toutes les 3 s (il peut changer ailleurs). */
export function useVolume() {
  const [vol, setVol] = useState<{ level: number; muted: boolean } | null>(null);
  const dragging = useRef(false);
  useEffect(() => {
    let alive = true;
    const read = () => {
      if (document.hidden || dragging.current) return;
      invoke<{ level: number; muted: boolean }>("media_volume")
        .then((v) => alive && setVol(v))
        .catch(() => undefined);
    };
    read();
    const id = window.setInterval(read, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  const timer = useRef<number | null>(null);
  const setLevel = (level: number) => {
    setVol((v) => ({ level, muted: v?.muted && level > 0 ? false : (v?.muted ?? false) }));
    dragging.current = true;
    // Envoi groupé pendant qu'on fait glisser (pas un appel par pixel)
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void invoke("media_set_volume", { level }).finally(() => (dragging.current = false));
    }, 60);
  };
  const toggleMute = () => {
    const muted = !vol?.muted;
    setVol((v) => (v ? { ...v, muted } : v));
    void invoke("media_set_volume", { muted });
  };
  return { vol, setLevel, toggleMute };
}

/**
 * Volume de l'app qui joue (mélangeur de volume de Windows) : ne touche pas au volume du PC.
 * `vol` = null tant que Windows ne lui connaît pas de son (`missing` passe alors à true).
 */
export function useAppVolume(app: string) {
  const [vol, setVol] = useState<{ level: number; muted: boolean } | null>(null);
  const [missing, setMissing] = useState(false);
  const dragging = useRef(false);
  /** Dernier réglage par l'utilisateur : la relecture attend un peu pour ne pas l'écraser. */
  const lastSet = useRef(0);
  useEffect(() => {
    let alive = true;
    setVol(null);
    setMissing(false);
    const read = () => {
      if (!app || document.hidden || dragging.current || Date.now() - lastSet.current < 2000) return;
      invoke<{ level: number; muted: boolean } | null>("media_app_volume", { app })
        .then((v) => {
          if (!alive || dragging.current || Date.now() - lastSet.current < 2000) return;
          setVol(v);
          setMissing(!v);
        })
        .catch(() => alive && setMissing(true));
    };
    read();
    const id = window.setInterval(read, 3000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [app]);
  const timer = useRef<number | null>(null);
  const setLevel = (level: number) => {
    lastSet.current = Date.now();
    // remonter le son enlève la sourdine (comme côté Windows)
    setVol((v) => ({ level, muted: v?.muted && level > 0 ? false : (v?.muted ?? false) }));
    dragging.current = true;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void invoke("media_set_app_volume", { app, level }).finally(() => {
        dragging.current = false;
        lastSet.current = Date.now();
      });
    }, 40);
  };
  const toggleMute = () => {
    lastSet.current = Date.now();
    const muted = !vol?.muted;
    setVol((v) => (v ? { ...v, muted } : v));
    void invoke("media_set_app_volume", { app, muted });
  };
  return { vol, missing, setLevel, toggleMute };
}

/** Nom lisible de l'app qui joue. */
export function appLabel(app: string): string {
  const a = app.toLowerCase();
  if (/youtube[-_ ]?music|ytmusic|ytmdesktop/.test(a)) return "YouTube Music";
  if (a.includes("youtube")) return "YouTube";
  if (a.includes("soundcloud")) return "SoundCloud";
  if (a.includes("tidal")) return "Tidal";
  if (a.includes("amazonmusic") || a.includes("amazon music")) return "Amazon Music";
  if (a.includes("spotify")) return "Spotify";
  if (a.includes("deezer")) return "Deezer";
  if (a.includes("applemusic") || a.includes("itunes")) return "Apple Music";
  if (a.includes("chrome")) return "Chrome";
  if (a.includes("msedge") || a.includes("edge")) return "Edge";
  if (a.includes("firefox")) return "Firefox";
  if (a.includes("opera")) return "Opera";
  if (a.includes("brave")) return "Brave";
  if (a.includes("vlc")) return "VLC";
  if (a.includes("second-brain") || a.includes("secondbrain")) return "Second Brain";
  // Identifiant inconnu (« com.editeur.mon_app.mon-app-desktop ») : on garde le dernier morceau, nettoyé
  const last = app.replace(/\.exe$/i, "").split(/[!\\/.]/).filter(Boolean).pop() ?? "";
  const words = last
    .replace(/[-_](desktop|app|player|client)\b/gi, "")
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1));
  const label = words.join(" ");
  return label && label.length <= 24 ? label : "Lecteur";
}

/** Services proposés quand rien ne joue (ouverts dans le navigateur ou l'app installée). */
export const MUSIC_SERVICES = [
  { name: "Spotify", url: "https://open.spotify.com" },
  { name: "YouTube Music", url: "https://music.youtube.com" },
  { name: "Deezer", url: "https://www.deezer.com" },
  { name: "Apple Music", url: "https://music.apple.com" },
  { name: "SoundCloud", url: "https://soundcloud.com" },
  { name: "Tidal", url: "https://listen.tidal.com" },
];
