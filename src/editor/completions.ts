import {
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { CODE_TEMPLATE, insertBlockAt, TABLE_TEMPLATE } from "./commands";

/* ---------- menu « / » façon Notion ---------- */

interface SlashItem {
  label: string;
  detail: string;
  icon: string;
  /** Texte inséré à la place de « /commande ». */
  insert: string;
  /** Position du curseur dans `insert` (fin par défaut). */
  cursor?: number;
  /** Ouvre la liste des fiches juste après. */
  complete?: boolean;
  /** Bloc à isoler par des lignes vides (tableau, code...). */
  block?: boolean;
  /** Caractères sélectionnés après le curseur. */
  select?: number;
}

const SLASH_ITEMS: SlashItem[] = [
  { label: "Titre 1", detail: "Grand titre", icon: "H1", insert: "# " },
  { label: "Titre 2", detail: "Titre de section", icon: "H2", insert: "## " },
  { label: "Titre 3", detail: "Sous-titre", icon: "H3", insert: "### " },
  { label: "Liste à puces", detail: "- élément", icon: "•", insert: "- " },
  { label: "Liste numérotée", detail: "1. élément", icon: "1.", insert: "1. " },
  { label: "Tâche", detail: "- [ ] à faire", icon: "☑", insert: "- [ ] " },
  { label: "Citation", detail: "> texte", icon: "❝", insert: "> " },
  { label: "Bloc de code", detail: "```", icon: "</>", insert: CODE_TEMPLATE, cursor: 4, block: true },
  { label: "Tableau", detail: "3 colonnes", icon: "▦", insert: TABLE_TEMPLATE, cursor: 2, select: 9, block: true },
  { label: "Séparateur", detail: "---", icon: "—", insert: "---", block: true },
  { label: "Lien vers une fiche", detail: "[[…]]", icon: "↗", insert: "[[]]", cursor: 2, complete: true },
  { label: "Surligné", detail: "==texte==", icon: "✎", insert: "====", cursor: 2 },
  { label: "Callout", detail: "> [!note]", icon: "💡", insert: "> [!note]\n> ", block: true },
];

function slashApply(item: SlashItem) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    const start = from - 1; // inclut le « / »
    if (item.block) {
      insertBlockAt(view, start, to, item.insert, item.cursor ?? item.insert.length, item.select ?? 0);
      return;
    }
    view.dispatch({
      changes: { from: start, to, insert: item.insert },
      selection: { anchor: start + (item.cursor ?? item.insert.length) },
      userEvent: "input.complete",
    });
    if (item.complete) startCompletion(view);
  };
}

export function slashSource(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/\/[\p{L}\d-]*$/u);
  if (!m) return null;
  const before = ctx.state.sliceDoc(m.from - 1, m.from);
  if (m.from > 0 && before !== "" && !/\s/.test(before)) return null; // « / » en milieu de mot
  return {
    from: m.from + 1,
    options: SLASH_ITEMS.map((item, i) => ({
      label: item.label,
      detail: item.detail,
      type: "slash",
      boost: -i,
      apply: slashApply(item),
      displayLabel: `${item.icon}  ${item.label}`,
    })),
    validFor: /^[\p{L}\d-]*$/u,
  };
}

/* ---------- autocomplétion [[ ---------- */

export interface NoteRef {
  name: string;
  relPath: string;
}

export function wikiSource(getNotes: () => NoteRef[]) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/\[\[[^[\]\n|#]*$/);
    if (!m) return null;
    const seen = new Set<string>();
    const options: Completion[] = [];
    for (const n of getNotes()) {
      const key = n.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const folder = n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "racine";
      options.push({
        label: n.name,
        detail: folder,
        type: "note",
        apply: (view, _c, from, to) => {
          const closing = view.state.sliceDoc(to, to + 2) === "]]";
          const insert = n.name + (closing ? "" : "]]");
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + n.name.length + 2 },
            userEvent: "input.complete",
          });
        },
      });
    }
    return { from: m.from + 2, options, validFor: /^[^[\]\n|#]*$/ };
  };
}

/** Taper « [[ » ferme automatiquement le lien et ouvre la liste des fiches. */
export const wikiBrackets = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== "[" || view.state.sliceDoc(from - 1, from) !== "[") return false;
  if (view.state.sliceDoc(to, to + 2) === "]]") return false;
  view.dispatch({
    changes: { from, to, insert: "[]]" },
    selection: { anchor: from + 1 },
    userEvent: "input.type",
  });
  startCompletion(view);
  return true;
});
