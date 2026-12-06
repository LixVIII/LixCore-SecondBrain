/** Plan (titres) et statistiques d'une fiche Markdown. */

export interface Heading {
  level: number;
  text: string;
  /** Numéro de ligne (1 = première ligne). */
  line: number;
}

/** Titres ATX (# …) hors blocs de code et hors en-tête YAML. */
export function parseHeadings(content: string): Heading[] {
  const out: Heading[] = [];
  const lines = content.split("\n");
  let fence: string | null = null;
  let i = 0;
  if (lines[0]?.trim() === "---") {
    // en-tête YAML (front matter)
    for (i = 1; i < lines.length && lines[i].trim() !== "---"; i++);
    i++;
  }
  for (; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if (m) out.push({ level: m[1].length, text: cleanInline(m[2]), line: i + 1 });
  }
  return out;
}

/** Retire la syntaxe Markdown courante d'un texte de titre. */
function cleanInline(s: string): string {
  return s
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|==|~~|\*|_|`)/g, "")
    .trim();
}

export interface NoteStats {
  words: number;
  chars: number;
  /** Minutes de lecture (≈ 230 mots / min), au moins 1 s'il y a du texte. */
  minutes: number;
}

export function noteStats(content: string): NoteStats {
  const body = content.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const text = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_=~`|[\]()-]+/g, " ");
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
  return { words, chars: body.length, minutes: words === 0 ? 0 : Math.max(1, Math.round(words / 230)) };
}
