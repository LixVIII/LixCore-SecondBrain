import { EditorState, type Extension, type Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type PluginValue } from "@codemirror/view";

/**
 * Blocs déplaçables (façon Notion) : au survol, une poignée ⋮⋮ apparaît à gauche du bloc
 * (paragraphe, titre, élément de liste avec ses sous-éléments, bloc de code) ; on la glisse
 * pour déplacer tout le bloc. Alt+↑ / Alt+↓ déplacent aussi la ligne au clavier.
 */

interface Block {
  /** Première et dernière ligne (1-indexées, incluses). */
  first: number;
  last: number;
}

const isBlank = (s: string) => s.trim() === "";
const isList = (s: string) => /^\s*(?:[-*+]|\d+[.)])\s/.test(s);
const isHeading = (s: string) => /^#{1,6}\s/.test(s);
const isFence = (s: string) => /^\s*(```|~~~)/.test(s);
const indent = (s: string) => s.match(/^\s*/)![0].length;

/** Bloc qui contient la ligne `n` ; null sur une ligne vide ou dans le frontmatter. */
export function blockAt(doc: Text, n: number, fmLines: number): Block | null {
  if (n <= fmLines) return null;
  const text = (i: number) => doc.line(i).text;
  const cur = text(n);
  if (isBlank(cur)) return null;

  // Bloc de code : de la clôture ouvrante à la fermante
  let open = 0;
  for (let i = fmLines + 1; i <= doc.lines; i++) {
    if (isFence(text(i))) {
      if (!open) open = i;
      else {
        if (n >= open && n <= i) return { first: open, last: i };
        open = 0;
      }
    }
    if (i > n && !open) break;
  }

  if (isHeading(cur)) return { first: n, last: n };
  if (isList(cur)) {
    const base = indent(cur);
    let last = n;
    while (last < doc.lines && !isBlank(text(last + 1)) && indent(text(last + 1)) > base) last++;
    return { first: n, last };
  }
  // Paragraphe : lignes contiguës non vides (hors titres et listes)
  let first = n;
  while (first - 1 > fmLines && !isBlank(text(first - 1)) && !isHeading(text(first - 1)) && !isList(text(first - 1)) && !isFence(text(first - 1))) first--;
  let last = n;
  while (last < doc.lines && !isBlank(text(last + 1)) && !isHeading(text(last + 1)) && !isList(text(last + 1)) && !isFence(text(last + 1))) last++;
  return { first, last };
}

/** Déplace les lignes [first, last] avant la ligne `target` (doc.lines + 1 = tout à la fin). */
export function moveBlock(state: EditorState, block: Block, target: number) {
  const doc = state.doc;
  if (target >= block.first && target <= block.last + 1) return null;
  const from = doc.line(block.first).from;
  const to = doc.line(block.last).to;
  const text = doc.sliceString(from, to);
  // Retrait du bloc avec son saut de ligne (avant, s'il est en fin de document)
  const remove = block.last < doc.lines ? { from, to: to + 1 } : { from: Math.max(0, from - 1), to };
  const insert =
    target > doc.lines ? { from: doc.length, insert: "\n" + text } : { from: doc.line(target).from, insert: text + "\n" };
  return state.update({
    changes: [remove, insert],
    scrollIntoView: true,
    userEvent: "move.block",
  });
}

function fmLineCount(state: EditorState): number {
  const head = state.sliceDoc(0, Math.min(state.doc.length, 8000));
  const m = head.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  return m ? (m[0].match(/\n/g) ?? []).length : 0;
}

class BlockDrag implements PluginValue {
  handle: HTMLElement;
  indicator: HTMLElement;
  block: Block | null = null;
  dragging: Block | null = null;
  target = 0;

  constructor(readonly view: EditorView) {
    this.handle = document.createElement("div");
    this.handle.className = "cm-block-handle";
    this.handle.textContent = "⋮⋮";
    this.handle.title = "Glisser pour déplacer le bloc";
    this.handle.style.display = "none";
    this.indicator = document.createElement("div");
    this.indicator.className = "cm-block-drop";
    this.indicator.style.display = "none";
    view.dom.append(this.handle, this.indicator);

    view.contentDOM.addEventListener("mousemove", this.onHover);
    view.dom.addEventListener("mouseleave", this.onLeave);
    this.handle.addEventListener("mousedown", this.onDown);
  }

  get readOnly() {
    return this.view.state.readOnly || !this.view.state.facet(EditorView.editable);
  }

  lineTop(n: number) {
    const v = this.view;
    const rect = v.dom.getBoundingClientRect();
    const c = v.coordsAtPos(v.state.doc.line(n).from);
    return c ? c.top - rect.top : null;
  }

  onHover = (e: MouseEvent) => {
    if (this.dragging || this.readOnly) return;
    const pos = this.view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos === null) return;
    const n = this.view.state.doc.lineAt(pos).number;
    const b = blockAt(this.view.state.doc, n, fmLineCount(this.view.state));
    this.block = b;
    if (!b) {
      this.handle.style.display = "none";
      return;
    }
    const top = this.lineTop(b.first);
    if (top === null) return;
    const rect = this.view.dom.getBoundingClientRect();
    const contentLeft = this.view.contentDOM.getBoundingClientRect().left - rect.left;
    const firstLine = this.view.domAtPos(this.view.state.doc.line(b.first).from).node;
    const lineEl = (firstLine instanceof HTMLElement ? firstLine : firstLine.parentElement)?.closest(".cm-line") as HTMLElement | null;
    const textLeft = lineEl ? lineEl.getBoundingClientRect().left - rect.left + parseFloat(getComputedStyle(lineEl).paddingLeft || "0") : contentLeft;
    this.handle.style.display = "";
    this.handle.style.top = `${top + 2}px`;
    this.handle.style.left = `${Math.max(2, textLeft - 22)}px`;
  };

  onLeave = () => {
    if (!this.dragging) this.handle.style.display = "none";
  };

  onDown = (e: MouseEvent) => {
    if (!this.block || this.readOnly) return;
    e.preventDefault();
    this.dragging = this.block;
    this.handle.classList.add("is-dragging");
    document.body.classList.add("is-block-dragging");
    window.addEventListener("mousemove", this.onMove);
    window.addEventListener("mouseup", this.onUp, { once: true });
  };

  onMove = (e: MouseEvent) => {
    const v = this.view;
    const pos = v.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    const doc = v.state.doc;
    const line = doc.lineAt(pos);
    const c = v.coordsAtPos(line.from);
    const below = c ? e.clientY > (c.top + c.bottom) / 2 : false;
    this.target = Math.max(fmLineCount(v.state) + 1, below ? line.number + 1 : line.number);
    const top = this.target > doc.lines ? (v.coordsAtPos(doc.length)?.bottom ?? 0) - v.dom.getBoundingClientRect().top : this.lineTop(this.target);
    if (top === null) return;
    const rect = v.dom.getBoundingClientRect();
    this.indicator.style.display = "";
    this.indicator.style.top = `${top - 1}px`;
    this.indicator.style.left = `${v.contentDOM.getBoundingClientRect().left - rect.left}px`;
    this.indicator.style.width = `${v.contentDOM.getBoundingClientRect().width}px`;
    // Défilement automatique près des bords
    const sr = v.scrollDOM.getBoundingClientRect();
    if (e.clientY < sr.top + 30) v.scrollDOM.scrollTop -= 12;
    else if (e.clientY > sr.bottom - 30) v.scrollDOM.scrollTop += 12;
  };

  onUp = () => {
    window.removeEventListener("mousemove", this.onMove);
    document.body.classList.remove("is-block-dragging");
    this.handle.classList.remove("is-dragging");
    this.indicator.style.display = "none";
    const block = this.dragging;
    this.dragging = null;
    if (!block || !this.target) return;
    const tr = moveBlock(this.view.state, block, this.target);
    if (tr) this.view.dispatch(tr);
    this.handle.style.display = "none";
  };

  destroy() {
    this.view.contentDOM.removeEventListener("mousemove", this.onHover);
    this.view.dom.removeEventListener("mouseleave", this.onLeave);
    window.removeEventListener("mousemove", this.onMove);
    this.handle.remove();
    this.indicator.remove();
  }
}

export function blockDrag(): Extension {
  return ViewPlugin.fromClass(BlockDrag);
}
