import { EditorSelection, type EditorState } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";

/** Commandes de mise en forme : elles modifient le texte Markdown, rien d'autre. */

export type BlockType = "p" | "h1" | "h2" | "h3";

/** Entoure (ou désentoure) la sélection : **gras**, *italique*, ==surligné==... */
export function toggleInline(view: EditorView, before: string, after = before): boolean {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const outerBefore = state.sliceDoc(range.from - before.length, range.from);
    const outerAfter = state.sliceDoc(range.to, range.to + after.length);

    if (outerBefore === before && outerAfter === after) {
      return {
        changes: [
          { from: range.from - before.length, to: range.from },
          { from: range.to, to: range.to + after.length },
        ],
        range: EditorSelection.range(range.from - before.length, range.to - before.length),
      };
    }
    if (text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after)) {
      const inner = text.slice(before.length, text.length - after.length);
      return {
        changes: { from: range.from, to: range.to, insert: inner },
        range: EditorSelection.range(range.from, range.from + inner.length),
      };
    }
    return {
      changes: { from: range.from, to: range.to, insert: before + text + after },
      range: EditorSelection.range(range.from + before.length, range.to + before.length),
    };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input.format" }));
  view.focus();
  return true;
}

/** Lignes touchées par la sélection (sans doublon). */
function selectedLines(state: EditorState) {
  const seen = new Set<number>();
  const lines = [];
  for (const r of state.selection.ranges) {
    for (let pos = r.from; pos <= r.to; ) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.number)) {
        seen.add(line.number);
        lines.push(line);
      }
      pos = line.to + 1;
    }
  }
  return lines;
}

export function currentBlock(state: EditorState): BlockType {
  const line = state.doc.lineAt(state.selection.main.head);
  const m = /^(#{1,6})\s/.exec(line.text);
  if (!m) return "p";
  const level = Math.min(3, m[1].length);
  return `h${level}` as BlockType;
}

export function setBlock(view: EditorView, type: BlockType): boolean {
  const level = type === "p" ? 0 : Number(type.slice(1));
  const changes = selectedLines(view.state).map((line) => {
    const stripped = line.text.replace(/^#{1,6}\s+/, "");
    const insert = (level ? "#".repeat(level) + " " : "") + stripped;
    return { from: line.from, to: line.to, insert };
  });
  view.dispatch({ changes, scrollIntoView: true, userEvent: "input.format" });
  view.focus();
  return true;
}

type LineKind = "bullet" | "ordered" | "task" | "quote";

const LINE_PATTERNS: Record<LineKind, RegExp> = {
  task: /^(\s*)[-*+]\s\[[ xX]\]\s/,
  bullet: /^(\s*)[-*+]\s(?!\[[ xX]\]\s)/,
  ordered: /^(\s*)\d+[.)]\s/,
  quote: /^(\s*)>\s?/,
};
const ANY_LIST = /^(\s*)(?:[-*+]\s\[[ xX]\]\s|[-*+]\s|\d+[.)]\s)/;

/** Ajoute ou retire un préfixe de ligne (puce, numéro, case à cocher, citation). */
export function toggleLinePrefix(view: EditorView, kind: LineKind): boolean {
  const lines = selectedLines(view.state);
  const all = lines.every((l) => LINE_PATTERNS[kind].test(l.text));
  let n = 0;
  const changes = lines.map((line) => {
    let text = line.text;
    if (all) {
      text = text.replace(LINE_PATTERNS[kind], "$1");
    } else {
      const indent = /^\s*/.exec(text)![0];
      const rest = kind === "quote" ? text.slice(indent.length) : text.replace(ANY_LIST, "$1").slice(indent.length);
      n++;
      const prefix = { bullet: "- ", ordered: `${n}. `, task: "- [ ] ", quote: "> " }[kind];
      text = indent + prefix + rest;
    }
    return { from: line.from, to: line.to, insert: text };
  });
  view.dispatch({ changes, scrollIntoView: true, userEvent: "input.format" });
  view.focus();
  return true;
}

/**
 * Insère un bloc sur sa propre ligne. `cursor` = position du curseur dans `text`
 * (par défaut à la fin).
 */
export function insertBlock(view: EditorView, text: string, cursor = text.length, selectLength = 0): boolean {
  const { from, to } = view.state.selection.main;
  return insertBlockAt(view, from, to, text, cursor, selectLength);
}

/**
 * Remplace [from, to] par un bloc entouré de lignes vides : sans elles, un tableau
 * ou une citation « avalerait » le paragraphe voisin.
 */
export function insertBlockAt(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  cursor = text.length,
  /** Nombre de caractères à sélectionner après le curseur (ex. « Colonne 1 »). */
  selectLength = 0,
): boolean {
  const { doc } = view.state;
  const startLine = doc.lineAt(from);
  const endLine = doc.lineAt(to);
  let prefix = "";
  let suffix = "";

  if (view.state.sliceDoc(startLine.from, from).trim()) prefix = "\n\n";
  else {
    from = startLine.from;
    if (startLine.number > 1 && doc.line(startLine.number - 1).text.trim()) prefix = "\n";
  }
  if (view.state.sliceDoc(to, endLine.to).trim()) suffix = "\n\n";
  else {
    to = endLine.to;
    if (endLine.number < doc.lines && doc.line(endLine.number + 1).text.trim()) suffix = "\n";
  }

  view.dispatch({
    changes: { from, to, insert: prefix + text + suffix },
    selection: { anchor: from + prefix.length + cursor, head: from + prefix.length + cursor + selectLength },
    scrollIntoView: true,
    userEvent: "input.format",
  });
  view.focus();
  return true;
}

export const TABLE_TEMPLATE = "| Colonne 1 | Colonne 2 | Colonne 3 |\n| --- | --- | --- |\n|  |  |  |";
export const CODE_TEMPLATE = "```\n\n```";

export const formattingKeymap: KeyBinding[] = [
  { key: "Mod-b", run: (v) => toggleInline(v, "**") },
  { key: "Mod-i", run: (v) => toggleInline(v, "*") },
  { key: "Mod-u", run: (v) => toggleInline(v, "<u>", "</u>") },
  { key: "Mod-Shift-h", run: (v) => toggleInline(v, "==") },
  { key: "Mod-e", run: (v) => toggleInline(v, "`") },
  { key: "Mod-Shift-x", run: (v) => toggleInline(v, "~~") },
  { key: "Mod-Alt-1", run: (v) => setBlock(v, "h1") },
  { key: "Mod-Alt-2", run: (v) => setBlock(v, "h2") },
  { key: "Mod-Alt-3", run: (v) => setBlock(v, "h3") },
  { key: "Mod-Alt-0", run: (v) => setBlock(v, "p") },
  { key: "Mod-Shift-7", run: (v) => toggleLinePrefix(v, "ordered") },
  { key: "Mod-Shift-8", run: (v) => toggleLinePrefix(v, "bullet") },
  { key: "Mod-Shift-9", run: (v) => toggleLinePrefix(v, "task") },
];
