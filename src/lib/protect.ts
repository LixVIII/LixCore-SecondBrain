import { relativeTo, samePath } from "./vault";

/** Dossier racine protégé : jamais supprimé, renommé ni déplacé. */
export const PROTECTED_ROOT = "MAIN";

/**
 * Le dossier est-il protégé ? Le vault lui-même, le dossier MAIN à la racine,
 * et le dossier racine détecté par le graphe (`rootFolder`, relatif au vault).
 */
export function isProtectedPath(vault: string, path: string, rootFolder: string): boolean {
  if (samePath(path, vault)) return true;
  const rel = relativeTo(vault, path);
  if (!rel.includes("/") && rel.toUpperCase() === PROTECTED_ROOT) return true;
  return rootFolder !== "" && samePath(rel, rootFolder);
}
