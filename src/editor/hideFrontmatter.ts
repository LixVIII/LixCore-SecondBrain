import { StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";

/**
 * Aperçu : le bloc YAML (frontmatter) est replié en une petite pastille, puisque les
 * propriétés s'éditent dans le panneau au-dessus de la fiche. Curseur dedans → YAML visible.
 */
function fmEnd(state: EditorState): number {
  const head = state.sliceDoc(0, Math.min(state.doc.length, 8000));
  const m = head.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*/);
  return m ? m[0].length : 0;
}

class FmChip extends WidgetType {
  eq() {
    return true;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "cm-fm-chip";
    el.textContent = "YAML";
    el.title = "Voir le YAML brut des propriétés";
    // Clic : curseur placé dans le YAML, qui se déplie
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: Math.min(4, view.state.doc.length) } });
      view.focus();
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const end = fmEnd(state);
  if (end === 0) return Decoration.none;
  const inside = state.selection.ranges.some((r) => r.head > 0 && r.head <= end);
  if (inside) return Decoration.none;
  return Decoration.set([Decoration.replace({ block: true, widget: new FmChip() }).range(0, end)]);
}

export const hideFrontmatter = StateField.define<DecorationSet>({
  create: build,
  update(value, tr) {
    return tr.docChanged || tr.selection ? build(tr.state) : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});
