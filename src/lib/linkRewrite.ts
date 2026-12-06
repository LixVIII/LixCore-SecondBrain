import { parseWikiLink } from "./links";
import { normalize } from "./vault";

/**
 * Après un déplacement, réécrit les liens [[...]] qui visaient les fiches déplacées.
 *
 * - « [[Note]] » (nom seul) continue de marcher tant que le nom ne change pas : on n'y
 *   touche pas, sauf si le nom devient ambigu (on passe alors au chemin complet).
 * - « [[dossier/Note]] » (chemin) est réécrit avec le nouveau chemin.
 * Alias (« |texte ») et titres (« #section ») sont conservés. Les blocs de code sont ignorés.
 */

export interface MovedNote {
  oldPath: string;
  /** Nouveau chemin relatif au vault, sans .md */
  newRel: string;
  oldName: string;
  newName: string;
}

export interface NoteSource {
  path: string;
  content: string;
}

const key = (p: string) => normalize(p).toLowerCase();

export function rewriteLinks(
  sources: NoteSource[],
  moved: MovedNote[],
  /** Résolution AVANT le déplacement */
  resolveBefore: (target: string) => string | null,
  /** Noms de fiches qui existent plusieurs fois après le déplacement */
  ambiguousNames: Set<string>,
): { path: string; content: string; count: number }[] {
  const byOld = new Map(moved.map((m) => [key(m.oldPath), m]));
  const out: { path: string; content: string; count: number }[] = [];

  for (const src of sources) {
    if (!src.content.includes("[[")) continue;
    let count = 0;
    // On découpe autour des blocs de code pour ne jamais les modifier
    const parts = src.content.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
    for (let i = 0; i < parts.length; i += 2) {
      parts[i] = parts[i].replace(/\[\[([^[\]\n]+?)\]\]/g, (whole, inner: string) => {
        const link = parseWikiLink(inner);
        if (!link) return whole;
        const resolved = resolveBefore(link.target);
        const m = resolved ? byOld.get(key(resolved)) : undefined;
        if (!m) return whole;
        const byPath = link.target.includes("/");
        const renamed = m.oldName.toLowerCase() !== m.newName.toLowerCase();
        const ambiguous = ambiguousNames.has(m.newName.toLowerCase());
        // Lien par nom, fiche seulement déplacée, nom toujours unique : rien à changer
        if (!byPath && !renamed && !ambiguous) return whole;
        count++;
        const heading = link.heading ? `#${link.heading}` : "";
        const alias = link.alias ? `|${link.alias}` : "";
        const target = byPath || ambiguous ? m.newRel : m.newName;
        return `[[${target}${heading}${alias}]]`;
      });
    }
    if (count > 0) out.push({ path: src.path, content: parts.join(""), count });
  }
  return out;
}
