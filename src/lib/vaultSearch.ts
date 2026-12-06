/**
 * Recherche plein texte dans tout le vault, avec aperçu des lignes trouvées,
 * et remplacement (Ctrl+Maj+H).
 */
export interface SearchOpts {
  caseSensitive: boolean;
  /** Mot entier seulement. */
  wholeWord: boolean;
  /** Expression régulière. */
  regex: boolean;
}

export interface LineMatch {
  line: number;
  text: string;
  /** Plages [début, fin[ trouvées dans `text`. */
  ranges: [number, number][];
}

export interface FileMatches {
  path: string;
  matches: LineMatch[];
  count: number;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Construit l'expression de recherche ; null si la requête est vide ou invalide. */
export function buildRegex(query: string, opts: SearchOpts): RegExp | null {
  if (!query) return null;
  let src = opts.regex ? query : escapeRe(query);
  if (opts.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  try {
    return new RegExp(src, `gu${opts.caseSensitive ? "" : "i"}`);
  } catch {
    return null;
  }
}

export function searchInContent(content: string, re: RegExp, maxLines = 50): { matches: LineMatch[]; count: number } {
  const lines = content.split("\n");
  const matches: LineMatch[] = [];
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const ranges: [number, number][] = [];
    re.lastIndex = 0;
    for (let m = re.exec(lines[i]); m; m = re.exec(lines[i])) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      ranges.push([m.index, m.index + m[0].length]);
    }
    if (ranges.length) {
      count += ranges.length;
      if (matches.length < maxLines) matches.push({ line: i + 1, text: lines[i], ranges });
    }
  }
  return { matches, count };
}

export function searchVault(notes: { path: string; content: string }[], query: string, opts: SearchOpts, maxFiles = 300): FileMatches[] {
  const re = buildRegex(query, opts);
  if (!re) return [];
  const out: FileMatches[] = [];
  for (const n of notes) {
    if (!n.content) continue;
    const r = searchInContent(n.content, re);
    if (r.count) out.push({ path: n.path, ...r });
    if (out.length >= maxFiles) break;
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Remplace toutes les occurrences ; `$1`… utilisables en mode expression régulière. */
export function replaceInContent(content: string, query: string, replacement: string, opts: SearchOpts): { content: string; count: number } {
  const re = buildRegex(query, opts);
  if (!re) return { content, count: 0 };
  let count = 0;
  const next = content.replace(re, (...args) => {
    count++;
    if (!opts.regex) return replacement;
    // groupes $1..$9 en mode regex
    const groups = args.slice(1, -2) as (string | undefined)[];
    return replacement.replace(/\$(\d)/g, (_, d: string) => groups[Number(d) - 1] ?? "");
  });
  return { content: next, count };
}
