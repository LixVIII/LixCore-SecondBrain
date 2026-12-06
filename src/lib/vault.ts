import { readDir } from "@tauri-apps/plugin-fs";

export interface TreeNode {
  name: string;
  path: string; // toujours avec des "/"
  isDir: boolean;
  children?: TreeNode[];
}

/**
 * Vault par défaut de CET utilisateur (« Documents/Second Brain », ou le vault déjà retenu sur ce PC),
 * fixé au démarrage par `initDefaultVault` (main.tsx). Jamais de chemin propre au développeur ici.
 */
export let DEFAULT_VAULT = "";

export async function initDefaultVault(): Promise<void> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    DEFAULT_VAULT = normalize(await invoke<string>("default_vault"));
  } catch {
    // hors Tauri (navigateur de test) : pas de vault par défaut
  }
}

export const normalize = (p: string) =>
  p
    .replace(/\\/g, "/")
    .replace(/^\/\/\?\//, "") // préfixe Windows \\?\
    .replace(/\/+$/, "");

export const toWindowsPath = (p: string) => p.replace(/\//g, "\\");

export const joinPath = (dir: string, name: string) =>
  `${normalize(dir)}/${name}`;

export const dirname = (p: string) => {
  const n = normalize(p);
  const i = n.lastIndexOf("/");
  return i > 0 ? n.slice(0, i) : n;
};

export const samePath = (a: string, b: string) =>
  normalize(a).toLowerCase() === normalize(b).toLowerCase();

/** Vrai si le chemin est dans un dossier/fichier caché (.obsidian, .git...) du vault. */
export function isHiddenPath(path: string, vault: string): boolean {
  const p = normalize(path);
  const v = normalize(vault);
  const rel = p.toLowerCase().startsWith(v.toLowerCase()) ? p.slice(v.length) : p;
  return rel.split("/").some((seg) => seg.startsWith("."));
}

/** Retourne un message d'erreur, ou null si le nom est valide. */
export function validateName(name: string): string | null {
  const n = name.trim();
  if (!n) return "Le nom est vide.";
  if (/[\\/:*?"<>|]/.test(n)) return 'Caractères interdits : \\ / : * ? " < > |';
  if (/[. ]$/.test(n)) return "Le nom ne peut pas finir par un point ou un espace.";
  if (n.startsWith(".")) return "Le nom ne peut pas commencer par un point (élément masqué).";
  return null;
}

/** Lit récursivement le vault : dossiers + fichiers .md, sans les éléments cachés. */
export async function readTree(dir: string): Promise<TreeNode[]> {
  const entries = await readDir(dir);
  const nodes: TreeNode[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const path = joinPath(dir, entry.name);

    if (entry.isDirectory) {
      nodes.push({
        name: entry.name,
        path,
        isDir: true,
        children: await readTree(path),
      });
    } else if (entry.isFile && entry.name.toLowerCase().endsWith(".md")) {
      nodes.push({ name: entry.name, path, isDir: false });
    }
  }

  nodes.sort((a, b) =>
    a.isDir === b.isDir
      ? a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
      : a.isDir
        ? -1
        : 1,
  );
  return nodes;
}

/** Liste à plat de toutes les fiches (sans les dossiers). */
export function flattenTree(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.isDir) out.push(...flattenTree(n.children ?? []));
    else out.push(n);
  }
  return out;
}

/** Chemin relatif au vault (avec des "/"). */
export function relativeTo(vault: string, path: string): string {
  const v = normalize(vault);
  const p = normalize(path);
  return p.toLowerCase().startsWith(v.toLowerCase() + "/") ? p.slice(v.length + 1) : p;
}

/** Titre affiché : nom du fichier sans ".md". */
export function fileTitle(path: string): string {
  return (normalize(path).split("/").pop() ?? path).replace(/\.md$/i, "");
}