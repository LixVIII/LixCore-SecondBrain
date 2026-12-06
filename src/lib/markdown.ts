export interface FrontmatterSplit {
  frontmatter: string | null;
  body: string;
  /** Nombre de lignes retirées avant le corps (pour recaler les numéros de ligne). */
  lineOffset: number;
}

export function splitFrontmatter(content: string): FrontmatterSplit {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { frontmatter: null, body: content, lineOffset: 0 };
  const consumed = m[0];
  return {
    frontmatter: m[1],
    body: content.slice(consumed.length),
    lineOffset: (consumed.match(/\n/g) ?? []).length,
  };
}

/** Coche/décoche la case `- [ ]` située à la ligne donnée (1-indexée). Retourne null si introuvable. */
export function toggleTaskAtLine(content: string, line: number): string | null {
  const lines = content.split("\n");
  const i = line - 1;
  const current = lines[i];
  if (current === undefined) return null;

  const m = current.match(/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\][\s\S]*)$/);
  if (!m) return null;

  lines[i] = `${m[1]}${m[2] === " " ? "x" : " "}${m[3]}`;
  return lines.join("\n");
}