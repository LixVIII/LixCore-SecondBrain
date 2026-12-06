import { appConfigDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readFile, remove, writeFile } from "@tauri-apps/plugin-fs";
import type { CustomThemeConfig } from "./uiTheme";

/**
 * Fond du thème personnalisé (image, GIF animé ou vidéo) : copié dans le dossier de l'app
 * (%APPDATA%\com.lix.secondbrain\theme), jamais dans le vault ni dans les réglages synchronisés.
 */
const DIR = "theme";
const MAX = 60 * 1024 * 1024;

const kindOf = (file: File): "image" | "video" | null =>
  file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name) ? "video" : file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(file.name) ? "image" : null;

/** Enregistre le fichier choisi comme fond ; renvoie la référence à garder dans le thème. */
export async function saveCustomMedia(file: File): Promise<NonNullable<CustomThemeConfig["media"]>> {
  const kind = kindOf(file);
  if (!kind) throw new Error("Choisis une image (PNG, JPG, GIF, WebP) ou une vidéo (MP4, WebM).");
  if (file.size > MAX) throw new Error("Fichier trop lourd (60 Mo maximum).");
  const dir = await join(await appConfigDir(), DIR);
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? (kind === "video" ? "mp4" : "png")).toLowerCase();
  // Nom unique : l'ancien fond reste affiché jusqu'au remplacement
  const name = `fond-${Date.now()}.${ext}`;
  await writeFile(await join(dir, name), new Uint8Array(await file.arrayBuffer()));
  cache = null;
  return { file: name, kind };
}

/** Supprime les anciens fonds (garde celui en cours). */
export async function cleanCustomMedia(keep: string | null) {
  try {
    const { readDir } = await import("@tauri-apps/plugin-fs");
    const dir = await join(await appConfigDir(), DIR);
    if (!(await exists(dir))) return;
    for (const e of await readDir(dir)) if (e.isFile && e.name !== keep) await remove(await join(dir, e.name));
  } catch {
    /* rien de grave */
  }
}

let cache: { file: string; url: string } | null = null;

/** Adresse affichable du fond (lu une seule fois, puis gardé en mémoire). */
export async function customMediaUrl(file: string): Promise<string | null> {
  if (cache?.file === file) return cache.url;
  try {
    const bytes = await readFile(await join(await appConfigDir(), DIR, file));
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    const type =
      { gif: "image/gif", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" }[ext] ??
      "application/octet-stream";
    if (cache) URL.revokeObjectURL(cache.url);
    cache = { file, url: URL.createObjectURL(new Blob([bytes], { type })) };
    return cache.url;
  } catch {
    return null;
  }
}
