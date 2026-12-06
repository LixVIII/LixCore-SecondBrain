/** Blocs de code ``` du vault (bibliothèque de snippets). */
export interface CodeBlock {
  path: string;
  /** Ligne (1-indexée) de la clôture ouvrante. */
  line: number;
  lang: string;
  code: string;
  /** Titre le plus proche au-dessus du bloc (contexte). */
  heading: string | null;
}

export function extractCodeBlocks(path: string, content: string): CodeBlock[] {
  const out: CodeBlock[] = [];
  const lines = content.split("\n");
  let heading: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (h) heading = h[1];
    const open = lines[i].match(/^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)/);
    if (!open) continue;
    const fence = open[2];
    const body: string[] = [];
    let j = i + 1;
    while (j < lines.length && !lines[j].trimStart().startsWith(fence)) {
      body.push(lines[j]);
      j++;
    }
    const code = body.join("\n").replace(/\s+$/, "");
    if (code.trim()) out.push({ path, line: i + 1, lang: (open[3] || "texte").toLowerCase(), code, heading });
    i = j;
  }
  return out;
}

/** Langage normalisé (lua et luau regroupés). */
export const langFamily = (lang: string) => (lang === "lua" ? "luau" : lang);
