import { invoke } from "@tauri-apps/api/core";
import { exists, mkdir, readDir, readTextFile, rename, stat, writeTextFile } from "@tauri-apps/plugin-fs";
import { moveToTrash } from "./trash";
import { joinPath } from "./vault";

/**
 * Tableaux blancs (cahier libre façon OneNote) : un fichier « .tableau » (JSON) par tableau,
 * dans `<vault>/Tableaux/`. Images et fichiers joints : `Tableaux/_fichiers/` (commandes Rust).
 * Supprimer un tableau le met dans la corbeille du vault (restaurable 30 jours).
 */
export type BoardBg = "white" | "grid" | "lines" | "dots" | "dark";
export type ShapeKind = "rect" | "ellipse" | "line" | "arrow";

interface Base {
  id: string;
  x: number;
  y: number;
}
export type BoardItem =
  | (Base & { type: "text"; w: number; html: string })
  | (Base & { type: "stroke"; points: number[]; color: string; width: number; highlighter?: boolean })
  | (Base & { type: "shape"; kind: ShapeKind; w: number; h: number; color: string; width: number; fill?: string })
  | (Base & { type: "image"; w: number; h: number; src: string })
  | (Base & { type: "file"; name: string; src: string; size: number })
  | (Base & { type: "note"; w: number; h: number; file: string });

export interface Board {
  version: 1;
  bg: BoardBg;
  items: BoardItem[];
}

export interface BoardMeta {
  path: string;
  name: string;
  mtime: number;
}

export const BOARD_DIR = "Tableaux";
export const BOARD_EXT = ".tableau";
export const emptyBoard = (): Board => ({ version: 1, bg: "white", items: [] });
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const cleanName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

export async function listBoards(vault: string): Promise<BoardMeta[]> {
  const dir = joinPath(vault, BOARD_DIR);
  if (!(await exists(dir))) return [];
  const out: BoardMeta[] = [];
  for (const e of await readDir(dir)) {
    if (!e.isFile || !e.name.toLowerCase().endsWith(BOARD_EXT)) continue;
    const path = joinPath(dir, e.name);
    let mtime = 0;
    try {
      mtime = (await stat(path)).mtime?.getTime() ?? 0;
    } catch {
      /* rien */
    }
    out.push({ path, name: e.name.slice(0, -BOARD_EXT.length), mtime });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

export async function readBoard(path: string): Promise<Board> {
  try {
    const j = JSON.parse(await readTextFile(path));
    return { version: 1, bg: j.bg ?? "white", items: Array.isArray(j.items) ? j.items : [] };
  } catch {
    return emptyBoard();
  }
}

export const writeBoard = (path: string, b: Board) => writeTextFile(path, JSON.stringify(b));

export async function createBoard(vault: string, name: string): Promise<string> {
  const dir = joinPath(vault, BOARD_DIR);
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  const base = cleanName(name) || "Sans titre";
  let path = joinPath(dir, `${base}${BOARD_EXT}`);
  for (let i = 2; await exists(path); i++) path = joinPath(dir, `${base} ${i}${BOARD_EXT}`);
  await writeBoard(path, emptyBoard());
  return path;
}

export async function renameBoard(path: string, name: string): Promise<string> {
  const base = cleanName(name);
  if (!base) return path;
  const dir = path.slice(0, path.lastIndexOf("/"));
  const target = joinPath(dir, `${base}${BOARD_EXT}`);
  if (target.toLowerCase() === path.toLowerCase()) return path;
  if (await exists(target)) throw new Error("Un tableau porte déjà ce nom.");
  await rename(path, target);
  return target;
}

/** Corbeille du vault (restaurable 30 jours), jamais d'effacement définitif. */
export const trashBoard = (vault: string, path: string) => moveToTrash(vault, path, false);

/* ---------- fichiers joints (Rust) ---------- */
export const importBoardFile = (vault: string, src: string) => invoke<string>("board_import_file", { vault, src });
export const openBoardFile = (vault: string, rel: string) => invoke<void>("board_open_file", { vault, rel });
export async function saveBoardImage(vault: string, blob: Blob, name = "image.png"): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return invoke<string>("board_save_image", { vault, name, data: btoa(bin) });
}

export const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

/** Tracé lissé d'un trait (courbes passant par le milieu des segments). */
export function strokePath(pts: number[]): string {
  if (pts.length < 4) return pts.length === 2 ? `M${pts[0]},${pts[1]} l0.01,0` : "";
  let d = `M${pts[0]},${pts[1]}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2;
    const my = (pts[i + 1] + pts[i + 3]) / 2;
    d += ` Q${pts[i]},${pts[i + 1]} ${mx.toFixed(1)},${my.toFixed(1)}`;
  }
  d += ` L${pts[pts.length - 2]},${pts[pts.length - 1]}`;
  return d;
}

/** Allège un trait : retire les points trop proches du précédent. */
export function simplify(pts: number[], min = 1.5): number[] {
  if (pts.length <= 4) return pts;
  const out = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) {
    const dx = pts[i] - out[out.length - 2];
    const dy = pts[i + 1] - out[out.length - 1];
    if (dx * dx + dy * dy >= min * min || i === pts.length - 2) out.push(Math.round(pts[i] * 10) / 10, Math.round(pts[i + 1] * 10) / 10);
  }
  return out;
}

/** Retire scripts et attributs d'événements du HTML des blocs de texte. */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  doc.querySelectorAll("script, style, iframe, object, embed, link, meta").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) el.removeAttribute(a.name);
  });
  return doc.body.firstElementChild?.innerHTML ?? "";
}
