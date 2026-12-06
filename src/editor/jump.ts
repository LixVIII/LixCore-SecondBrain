import { EditorView } from "@codemirror/view";

/** Place le curseur au début d'une ligne (1 = première) et la fait défiler en haut de la vue. */
export function jumpToLine(view: EditorView, lineNo: number) {
  const n = Math.max(1, Math.min(lineNo, view.state.doc.lines));
  const line = view.state.doc.line(n);
  view.dispatch({
    selection: { anchor: line.to },
    effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 48 }),
  });
  view.focus();
  // petit repère visuel sur la ligne atteinte
  requestAnimationFrame(() => {
    const dom = view.domAtPos(line.from).node;
    const el = (dom.nodeType === 1 ? (dom as HTMLElement) : dom.parentElement)?.closest(".cm-line");
    if (!el) return;
    el.classList.remove("fx-jump-flash");
    void (el as HTMLElement).offsetWidth;
    el.classList.add("fx-jump-flash");
    window.setTimeout(() => el.classList.remove("fx-jump-flash"), 1200);
  });
}
