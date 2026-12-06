import { splitFrontmatter } from "./markdown";

/**
 * Propriétés d'une fiche (frontmatter YAML), façon Notion / Obsidian.
 * Volontairement simple : `clé: valeur`, `clé: [a, b]` et listes `- a` sous une clé.
 * Tout ce qui est plus complexe (objets imbriqués…) est gardé tel quel et marqué `raw`,
 * pour ne JAMAIS abîmer un frontmatter qu'on ne comprend pas.
 */
export type PropValue = string | string[];

export interface Property {
  key: string;
  value: PropValue;
  /** Bloc YAML non reconnu : affiché en lecture seule, réécrit à l'identique. */
  raw?: string;
}

const unquote = (s: string) => {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
};

/** Lit les propriétés d'une fiche (liste vide s'il n'y a pas de frontmatter). */
export function parseProperties(content: string): Property[] {
  const { frontmatter } = splitFrontmatter(content);
  if (frontmatter === null) return [];
  const lines = frontmatter.split(/\r?\n/);
  const props: Property[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = line.match(/^([A-Za-z0-9_\-À-ÿ. ]+?):\s*(.*)$/);
    if (!m || /^\s/.test(line)) {
      // ligne orpheline : rattachée à la propriété précédente en brut
      const last = props[props.length - 1];
      if (last) last.raw = (last.raw ?? "") + "\n" + line;
      continue;
    }
    const key = m[1].trim();
    const rest = m[2];
    if (rest === "" || rest === "|" || rest === ">") {
      // liste en bloc (`- a`) ou bloc complexe
      const items: string[] = [];
      const block: string[] = [];
      let j = i + 1;
      while (j < lines.length && (/^\s+\S/.test(lines[j]) || lines[j].trim() === "")) {
        block.push(lines[j]);
        const it = lines[j].match(/^\s*-\s+(.*)$/);
        if (it) items.push(unquote(it[1]));
        j++;
      }
      const isList = block.filter((b) => b.trim()).every((b) => /^\s*-\s+/.test(b));
      if (rest === "" && isList) props.push({ key, value: items });
      else props.push({ key, value: block.map((b) => b.trim()).join(" "), raw: [line, ...block].join("\n") });
      i = j - 1;
    } else if (rest.trim().startsWith("[") && rest.trim().endsWith("]")) {
      const inner = rest.trim().slice(1, -1);
      props.push({ key, value: inner.trim() ? inner.split(",").map(unquote).filter(Boolean) : [] });
    } else if (rest.trim().startsWith("{")) {
      props.push({ key, value: rest.trim(), raw: line });
    } else {
      props.push({ key, value: unquote(rest) });
    }
  }
  return props;
}

const needsQuotes = (s: string) => s === "" || /^[\s[\]{}>|*&!%@`#'"-]|: | #|\s$/.test(s) || /^(true|false|null|~)$/i.test(s);
const quote = (s: string) => (needsQuotes(s) ? JSON.stringify(s) : s);

/** Écrit les propriétés en YAML (sans les `---`). */
export function serializeProperties(props: Property[]): string {
  return props
    .map((p) => {
      if (p.raw !== undefined) return p.raw;
      if (Array.isArray(p.value)) return p.value.length ? `${p.key}: [${p.value.map(quote).join(", ")}]` : `${p.key}: []`;
      return `${p.key}: ${quote(p.value)}`;
    })
    .join("\n");
}

/** Remplace (ou crée) le frontmatter d'une fiche ; aucune propriété → frontmatter retiré. */
export function setProperties(content: string, props: Property[]): string {
  const { frontmatter, body } = splitFrontmatter(content);
  const base = frontmatter === null ? content : body;
  if (props.length === 0) return base;
  return `---\n${serializeProperties(props)}\n---\n${base}`;
}

/** Valeur d'une propriété sous forme de texte (listes jointes). */
export function propText(v: PropValue | undefined): string {
  if (v === undefined) return "";
  return Array.isArray(v) ? v.join(", ") : v;
}

/** Change (ou retire, si `value` est null) une seule propriété. */
export function updateProperty(content: string, key: string, value: PropValue | null): string {
  const props = parseProperties(content);
  const i = props.findIndex((p) => p.key === key);
  if (value === null) return i < 0 ? content : setProperties(content, props.filter((_, j) => j !== i));
  if (i < 0) return setProperties(content, [...props, { key, value }]);
  return setProperties(content, props.map((p, j) => (j === i ? { key, value } : p)));
}
