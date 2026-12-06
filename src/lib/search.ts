/** Minuscules + suppression des accents : "Épure" et "epure" se valent. */
export const fold = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const parseQuery = (q: string) => fold(q).split(/\s+/).filter(Boolean);

export interface SearchableNote {
  path: string;
  name: string; // sans .md
  relPath: string;
  content: string;
  searchText: string; // fold(content), précalculé
}

export interface MatchLine {
  number: number;
  text: string;
}

export interface SearchHit {
  note: SearchableNote;
  score: number;
  line?: MatchLine;
}

function findLine(content: string, terms: string[]): MatchLine | undefined {
  const lines = content.split("\n");
  let fallback: MatchLine | undefined;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const folded = fold(raw);
    if (terms.every((t) => folded.includes(t))) return { number: i + 1, text: raw.trim() };
    if (!fallback && terms.some((t) => folded.includes(t))) {
      fallback = { number: i + 1, text: raw.trim() };
    }
  }
  return fallback;
}

/** Titre et nom repliés, calculés une seule fois par fiche (l'objet change quand la fiche est réindexée). */
const foldedNames = new WeakMap<SearchableNote, { title: string; name: string }>();
const namesOf = (note: SearchableNote) => {
  let n = foldedNames.get(note);
  if (!n) {
    n = { title: fold(note.relPath.replace(/\.md$/i, "")), name: fold(note.name) };
    foldedNames.set(note, n);
  }
  return n;
};

const collator = new Intl.Collator("fr");

/**
 * Recherche incrémentale : quand on continue de taper (« pro » → « proj »), les résultats
 * sont forcément parmi les précédents → on ne re-parcourt que ceux-là.
 */
let last: { notes: SearchableNote[]; terms: string[]; matched: SearchableNote[] } | null = null;

const refines = (prev: string[], next: string[]) => prev.every((p) => next.some((n) => n.includes(p)));

export interface SearchOptions {
  /** Calculer la ligne trouvée (extrait) pour chaque résultat affiché. Défaut : oui. */
  lines?: boolean;
}

/** Tous les termes doivent apparaître, dans le titre et/ou le contenu. */
export function searchNotes(
  notes: SearchableNote[],
  terms: string[],
  limit: number,
  opts: SearchOptions = {},
): SearchHit[] {
  const joined = terms.join(" ");
  const candidates: { note: SearchableNote; score: number; inContent: boolean }[] = [];
  // Le terme le plus long d'abord : c'est lui qui élimine le plus de fiches, le plus vite
  const order = [...terms].sort((a, b) => b.length - a.length);
  const pool = last && last.notes === notes && refines(last.terms, terms) ? last.matched : notes;
  const matched: SearchableNote[] = [];

  for (const note of pool) {
    const { title, name } = namesOf(note);
    let titleTerms = 0;
    let contentTerms = 0;
    let ok = true;

    for (const t of order) {
      const inTitle = title.includes(t);
      const inContent = note.searchText.includes(t);
      if (!inTitle && !inContent) {
        ok = false;
        break;
      }
      if (inTitle) titleTerms++;
      if (inContent) contentTerms++;
    }
    if (!ok) continue;
    matched.push(note);

    let score = titleTerms * 50 + contentTerms * 5;
    if (titleTerms === terms.length) {
      if (name === joined) score += 200;
      else if (name.startsWith(terms[0])) score += 60;
      else if (name.includes(terms[0])) score += 30;
    }
    candidates.push({ note, score, inContent: contentTerms > 0 });
  }

  last = { notes, terms, matched };

  candidates.sort((a, b) => b.score - a.score || collator.compare(a.note.relPath, b.note.relPath));

  // La ligne trouvée n'est calculée que pour les résultats réellement affichés (et si demandée)
  const withLines = opts.lines !== false;
  return candidates.slice(0, limit).map((c) => ({
    note: c.note,
    score: c.score,
    line: withLines && c.inContent ? findLine(c.note.content, terms) : undefined,
  }));
}

/** Découpe un texte en morceaux surlignés / non surlignés. */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const folded = fold(text);
  if (terms.length === 0 || folded.length !== text.length) return [{ text, hit: false }];

  const mask = new Uint8Array(text.length);
  for (const t of terms) {
    if (!t) continue;
    let i = folded.indexOf(t);
    while (i !== -1) {
      mask.fill(1, i, i + t.length);
      i = folded.indexOf(t, i + t.length);
    }
  }

  const parts: { text: string; hit: boolean }[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || mask[i] !== mask[start]) {
      parts.push({ text: text.slice(start, i), hit: mask[start] === 1 });
      start = i;
    }
  }
  return parts.length > 0 ? parts : [{ text, hit: false }];
}

/** Extrait une portion de ligne centrée sur le premier terme trouvé. */
export function snippetAround(text: string, terms: string[], max = 150): string {
  if (text.length <= max) return text;
  const folded = fold(text);
  let idx = -1;
  if (folded.length === text.length) {
    for (const t of terms) {
      const i = folded.indexOf(t);
      if (i !== -1 && (idx === -1 || i < idx)) idx = i;
    }
  }
  const start = Math.max(0, (idx === -1 ? 0 : idx) - 40);
  const end = Math.min(text.length, start + max);
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}