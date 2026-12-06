import { useEffect, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { setBlock, toggleInline } from "../editor/commands";

/**
 * Barre de mise en forme flottante (façon Notion) : elle apparaît au-dessus du texte
 * sélectionné et disparaît sinon. Remplace la barre fixe (option dans « Aa »).
 */
interface Props {
  view: EditorView | null;
  disabled?: boolean;
}

interface Pos {
  top: number;
  left: number;
}

export function FloatingToolbar({ view, disabled }: Props) {
  const [pos, setPos] = useState<Pos | null>(null);

  useEffect(() => {
    if (!view || disabled) {
      setPos(null);
      return;
    }
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const sel = view.state.selection.main;
        if (sel.empty || !view.hasFocus) return setPos(null);
        const a = view.coordsAtPos(sel.from);
        const b = view.coordsAtPos(sel.to);
        if (!a || !b) return setPos(null);
        const top = Math.min(a.top, b.top) - 44;
        const left = a.top === b.top ? (a.left + b.right) / 2 : a.left + 120;
        setPos({ top: Math.max(8, top), left: Math.min(window.innerWidth - 170, Math.max(170, left)) });
      });
    };
    const hide = () => setPos(null);
    const dom = view.dom;
    dom.addEventListener("mouseup", update);
    dom.addEventListener("keyup", update);
    dom.addEventListener("focusout", hide);
    view.scrollDOM.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      dom.removeEventListener("mouseup", update);
      dom.removeEventListener("keyup", update);
      dom.removeEventListener("focusout", hide);
      view.scrollDOM.removeEventListener("scroll", update);
    };
  }, [view, disabled]);

  if (!pos || !view) return null;

  const run = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault(); // garder la sélection
    fn();
    view.focus();
    window.setTimeout(() => {
      const sel = view.state.selection.main;
      if (sel.empty) setPos(null);
    }, 0);
  };
  const btn = (label: React.ReactNode, title: string, fn: () => void, cls = "") => (
    <button key={title} className={`fx-float-btn ${cls}`} title={title} onMouseDown={run(fn)}>
      {label}
    </button>
  );

  return (
    <div className="fx-float-bar anim-fade-up" style={{ top: pos.top, left: pos.left }}>
      {btn(<b>B</b>, "Gras (Ctrl+B)", () => toggleInline(view, "**"))}
      {btn(<i>I</i>, "Italique (Ctrl+I)", () => toggleInline(view, "*"))}
      {btn(<s>S</s>, "Barré", () => toggleInline(view, "~~"))}
      {btn(<span className="fx-float-hl">H</span>, "Surligner", () => toggleInline(view, "=="))}
      {btn(<code>{"<>"}</code>, "Code", () => toggleInline(view, "`"))}
      {btn("[[ ]]", "Lien vers une fiche", () => toggleInline(view, "[[", "]]"))}
      <span className="fx-float-sep" />
      {btn("H1", "Titre 1", () => setBlock(view, "h1"))}
      {btn("H2", "Titre 2", () => setBlock(view, "h2"))}
      {btn("¶", "Paragraphe", () => setBlock(view, "p"))}
    </div>
  );
}
