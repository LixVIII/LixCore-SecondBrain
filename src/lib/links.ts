export interface WikiLink {
  target: string; // "Note" ou "dossier/Note"
  heading?: string;
  alias?: string;
  label: string; // texte affiché
}

/** Analyse l'intérieur d'un lien : "Note", "Note|alias", "Note#Titre", "Note#Titre|alias". */
export function parseWikiLink(inner: string): WikiLink | null {
  const pipe = inner.indexOf("|");
  const left = pipe === -1 ? inner : inner.slice(0, pipe);
  const alias = pipe === -1 ? undefined : inner.slice(pipe + 1).trim() || undefined;

  const hash = left.indexOf("#");
  const target = (hash === -1 ? left : left.slice(0, hash)).trim();
  const heading = hash === -1 ? undefined : left.slice(hash + 1).trim() || undefined;

  if (!target) return null;
  return {
    target,
    heading,
    alias,
    label: alias ?? (heading ? `${target} › ${heading}` : target),
  };
}

/** Cibles de tous les liens [[...]] d'une fiche (hors blocs de code). */
export function extractWikiLinks(content: string): string[] {
  const clean = content.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  const targets = new Set<string>();
  for (const m of clean.matchAll(/\[\[([^[\]\n]+?)\]\]/g)) {
    const link = parseWikiLink(m[1]);
    if (link) targets.add(link.target);
  }
  return [...targets];
}

const normalizeTarget = (t: string) =>
  t.trim().replace(/\\/g, "/").replace(/\.md$/i, "").toLowerCase();

export interface LinkableNote {
  path: string;
  name: string; // sans .md
  relPath: string; // relatif au vault, avec .md
}

/**
 * Construit une fonction cible -> chemin absolu (ou null si la fiche n'existe pas).
 * Règles proches d'Obsidian : insensible à la casse ; "dossier/Note" désigne un chemin ;
 * un simple nom désigne la fiche la plus proche de la racine.
 */
export function buildLinkResolver(notes: LinkableNote[]) {
  const byRel = new Map<string, string>();
  const byName = new Map<string, string>();

  const sorted = [...notes].sort(
    (a, b) => a.relPath.length - b.relPath.length || a.relPath.localeCompare(b.relPath),
  );
  for (const n of sorted) {
    byRel.set(normalizeTarget(n.relPath), n.path);
    const name = normalizeTarget(n.name);
    if (!byName.has(name)) byName.set(name, n.path);
  }

  return (target: string): string | null => {
    const t = normalizeTarget(target);
    if (!t) return null;
    if (t.includes("/")) {
      const exact = byRel.get(t);
      if (exact) return exact;
      for (const [rel, path] of byRel) {
        if (rel.endsWith("/" + t)) return path;
      }
      return null;
    }
    return byName.get(t) ?? null;
  };
}