import { invoke } from "@tauri-apps/api/core";
import { exists, readFile } from "@tauri-apps/plugin-fs";

/**
 * Images et fichiers intégrés aux fiches (![[image.png]]).
 * Recherche, dans l'ordre : à côté de la fiche, dans `_assets`, à la racine du vault.
 */
const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  avif: "image/avif",
};
export const IMAGE_EXT = new Set(Object.keys(MIME));

const cache = new Map<string, Promise<string | null>>();

/** Dossier du vault déduit du chemin d'une fiche et de son chemin relatif. */
export const vaultOf = (path: string, relativePath: string) => path.slice(0, path.length - relativePath.length).replace(/\/$/, "");

export function loadVaultImage(target: string, notePath: string, vault: string): Promise<string | null> {
  const name = target.trim();
  const dir = notePath.slice(0, notePath.lastIndexOf("/"));
  const candidates = [`${dir}/${name}`, `${vault}/_assets/${name}`, `${vault}/${name}`];
  const key = candidates.join("|");
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      for (const c of candidates) {
        try {
          if (!(await exists(c))) continue;
          const bytes = await readFile(c);
          const ext = name.split(".").pop()?.toLowerCase() ?? "";
          return URL.createObjectURL(new Blob([bytes], { type: MIME[ext] ?? "application/octet-stream" }));
        } catch {
          /* suivant */
        }
      }
      cache.delete(key); // pas trouvée : on retentera plus tard (image ajoutée entre-temps)
      return null;
    })();
    cache.set(key, p);
  }
  return p;
}

/** Copie un fichier glissé depuis Windows dans `<vault>/_assets` ; renvoie le texte à insérer. */
export async function importDroppedFile(src: string, vault: string): Promise<string> {
  const name = await invoke<string>("import_asset", { src, vault });
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXT.has(ext) ? `![[${name}]]` : `[[${name}]]`;
}
