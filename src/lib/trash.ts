import { exists, mkdir, readDir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { dirname, joinPath, normalize, relativeTo } from "./vault";

/**
 * Corbeille du vault : `<vault>/.trash/<id>/` contient l'élément supprimé + `meta.json`.
 * Le dossier commence par un point : il est ignoré par l'arborescence, l'index et le
 * watcher. Les éléments de plus de RETENTION_DAYS jours sont purgés au chargement.
 */

export const TRASH_DIR = ".trash";
export const RETENTION_DAYS = 30;
const DAY = 24 * 3600 * 1000;

export interface TrashEntry {
  id: string;
  /** Dossier de l'entrée dans .trash */
  dir: string;
  name: string;
  /** Chemin d'origine relatif au vault */
  originalRel: string;
  isDir: boolean;
  deletedAt: number;
  /** Jours restants avant purge définitive */
  daysLeft: number;
}

interface Meta {
  name: string;
  originalRel: string;
  isDir: boolean;
  deletedAt: number;
}

const trashRoot = (vault: string) => joinPath(vault, TRASH_DIR);

/** Déplace un fichier ou dossier dans la corbeille ; renvoie l'id de l'entrée. */
export async function moveToTrash(vault: string, path: string, isDir: boolean): Promise<string> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const dir = joinPath(trashRoot(vault), id);
  const name = normalize(path).split("/").pop() ?? "element";
  await mkdir(dir, { recursive: true });
  await rename(path, joinPath(dir, name));
  const meta: Meta = { name, originalRel: relativeTo(vault, path), isDir, deletedAt: Date.now() };
  await writeTextFile(joinPath(dir, "meta.json"), JSON.stringify(meta, null, 2));
  return id;
}

export async function listTrash(vault: string): Promise<TrashEntry[]> {
  const root = trashRoot(vault);
  if (!(await exists(root))) return [];
  const out: TrashEntry[] = [];
  for (const e of await readDir(root)) {
    if (!e.isDirectory) continue;
    const dir = joinPath(root, e.name);
    try {
      const meta = JSON.parse(await readTextFile(joinPath(dir, "meta.json"))) as Meta;
      out.push({
        id: e.name,
        dir,
        ...meta,
        daysLeft: Math.max(0, Math.ceil(RETENTION_DAYS - (Date.now() - meta.deletedAt) / DAY)),
      });
    } catch {
      /* entrée abîmée : ignorée */
    }
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt);
}

/** Remet l'élément à sa place (avec « (restauré) » si le nom est déjà pris). Renvoie le chemin final. */
export async function restoreFromTrash(vault: string, entry: TrashEntry): Promise<string> {
  let target = joinPath(vault, entry.originalRel);
  if (await exists(target)) {
    const dot = entry.isDir ? -1 : entry.name.lastIndexOf(".");
    const base = dot > 0 ? entry.name.slice(0, dot) : entry.name;
    const ext = dot > 0 ? entry.name.slice(dot) : "";
    let k = 1;
    do {
      target = joinPath(dirname(target), `${base} (restauré${k > 1 ? ` ${k}` : ""})${ext}`);
      k++;
    } while (await exists(target));
  }
  const parent = dirname(target);
  if (!(await exists(parent))) await mkdir(parent, { recursive: true });
  await rename(joinPath(entry.dir, entry.name), target);
  await remove(entry.dir, { recursive: true });
  return target;
}

export async function deleteForever(entry: TrashEntry) {
  await remove(entry.dir, { recursive: true });
}

/** Supprime définitivement les entrées de plus de 30 jours ; renvoie le nombre purgé. */
export async function purgeExpired(vault: string): Promise<number> {
  const entries = await listTrash(vault);
  let n = 0;
  for (const e of entries) {
    if (Date.now() - e.deletedAt > RETENTION_DAYS * DAY) {
      await remove(e.dir, { recursive: true });
      n++;
    }
  }
  return n;
}
