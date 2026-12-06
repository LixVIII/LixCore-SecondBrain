import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { LinkPreviewCard, type NotePreview } from "./LinkPreview";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { currentBlock, formattingKeymap, type BlockType } from "../editor/commands";
import { slashSource, wikiBrackets, wikiSource, type NoteRef } from "../editor/completions";
import { liveHandlers, livePreview, type LinkMods } from "../editor/livePreview";
import { blockDrag } from "../editor/blockDrag";

export type EditorFont = "sans" | "serif" | "mono";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** true = aperçu modifiable (live preview), false = Markdown brut. */
  live: boolean;
  /** Mode Lecture : rendu non modifiable (pas de curseur, symboles Markdown cachés). */
  readOnly?: boolean;
  /** Images intégrées ![[x.png]] (aperçu). */
  loadImage?: (target: string) => Promise<string | null>;
  font: EditorFont;
  notes: NoteRef[];
  resolveLink: (target: string) => string | null;
  onOpenLink: (target: string, mods?: LinkMods) => void;
  onOpenUrl: (url: string) => void;
  onReady: (view: EditorView | null) => void;
  onBlockChange: (block: BlockType) => void;
  /** Contenu d'une fiche liée, pour l'aperçu au survol d'un [[lien]]. */
  previewOf?: (target: string) => NotePreview | null;
  /** Ligne du curseur (1 = première), pour le plan de la fiche. */
  onCursorLine?: (line: number) => void;
}

/** Type MIME posé par l'arborescence quand on glisse une fiche (déposée ici = [[lien]]). */
export const NOTE_DRAG_MIME = "application/x-secondbrain-note";

/** Délais de l'aperçu au survol des [[liens]] (ms). */
const HOVER_IN = 320;
const HOVER_OUT = 220;

/** Changement venu de l'extérieur (disque, MCP) : ne pas le renvoyer en onChange. */
const External = Annotation.define<boolean>();

const highlight = HighlightStyle.define([
  { tag: t.heading, fontWeight: "700", color: "#f4f4f5" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700", color: "#fafafa" },
  { tag: t.strikethrough, textDecoration: "line-through", color: "#71717a" },
  { tag: t.link, color: "#a5b4fc" },
  { tag: t.url, color: "#71717a" },
  { tag: t.monospace, color: "#fcd34d", fontFamily: "var(--font-mono)" },
  { tag: t.quote, color: "#a1a1aa" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "#52525b" },
]);

/** Remplace seulement la partie qui diffère (le curseur ne saute pas). */
function minimalChange(oldText: string, newText: string) {
  let start = 0;
  const max = Math.min(oldText.length, newText.length);
  while (start < max && oldText.charCodeAt(start) === newText.charCodeAt(start)) start++;
  let endOld = oldText.length;
  let endNew = newText.length;
  while (endOld > start && endNew > start && oldText.charCodeAt(endOld - 1) === newText.charCodeAt(endNew - 1)) {
    endOld--;
    endNew--;
  }
  return { from: start, to: endOld, insert: newText.slice(start, endNew) };
}

export function MarkdownEditor(props: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const liveCompartment = useRef(new Compartment());
  const readCompartment = useRef(new Compartment());

  // Aperçu au survol d'un [[lien]] : petite temporisation à l'entrée et à la sortie
  const [hover, setHover] = useState<{ target: string; x: number; y: number } | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const hoverEl = useRef<HTMLElement | null>(null);
  const clearTimer = () => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  const scheduleHide = () => {
    clearTimer();
    hoverTimer.current = window.setTimeout(() => setHover(null), HOVER_OUT);
  };
  const onMouseOver = (e: ReactMouseEvent) => {
    if (!propsRef.current.previewOf) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-wiki]");
    if (el === hoverEl.current) return;
    hoverEl.current = el;
    if (!el) {
      if (hover) scheduleHide();
      else clearTimer();
      return;
    }
    clearTimer();
    hoverTimer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      setHover({ target: el.dataset.wiki!, x: r.left, y: r.bottom });
    }, HOVER_IN);
  };
  useEffect(() => clearTimer, []);
  const preview = hover ? props.previewOf?.(hover.target) ?? null : null;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const p = propsRef.current;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: p.value,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage, addKeymap: true }),
          syntaxHighlighting(highlight),
          autocompletion({
            override: [slashSource, wikiSource(() => propsRef.current.notes)],
            icons: false,
            activateOnTyping: true,
          }),
          keymap.of([
            ...formattingKeymap,
            ...completionKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
            ...defaultKeymap,
          ]),
          wikiBrackets,
          placeholder("Commence à écrire… tape / pour insérer un bloc, [[ pour lier une fiche"),
          liveHandlers.of({
            openWiki: (target, mods) => propsRef.current.onOpenLink(target, mods),
            openUrl: (url) => propsRef.current.onOpenUrl(url),
            exists: (target) => propsRef.current.resolveLink(target) !== null,
            loadImage: (target) => propsRef.current.loadImage?.(target) ?? Promise.resolve(null),
          }),
          liveCompartment.current.of(p.live ? livePreview() : []),
          blockDrag(),
          readCompartment.current.of(p.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
          // Fiche glissée depuis l'arborescence : insère un [[lien]] là où on la dépose
          EditorView.domEventHandlers({
            drop: (e, v) => {
              const path = e.dataTransfer?.getData(NOTE_DRAG_MIME);
              if (!path) return false;
              e.preventDefault();
              const name = (path.split("/").pop() ?? path).replace(/\.md$/i, "");
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.selection.main.head;
              const insert = `[[${name}]]`;
              v.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length }, userEvent: "input.drop" });
              v.focus();
              return true;
            },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(External))) {
              propsRef.current.onChange(u.state.doc.toString());
            }
            if (u.docChanged || u.selectionSet) {
              propsRef.current.onBlockChange(currentBlock(u.state));
              propsRef.current.onCursorLine?.(u.state.doc.lineAt(u.state.selection.main.head).number);
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    p.onReady(view);
    p.onBlockChange(currentBlock(view.state));
    view.focus();

    return () => {
      propsRef.current.onReady(null);
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Contenu modifié hors de l'éditeur (disque, MCP, case cochée ailleurs)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (props.value === current) return;
    view.dispatch({ changes: minimalChange(current, props.value), annotations: External.of(true) });
  }, [props.value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: liveCompartment.current.reconfigure(props.live ? livePreview() : []),
    });
  }, [props.live]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readCompartment.current.reconfigure(props.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
    });
  }, [props.readOnly]);

  return (
    <>
      <div
        ref={hostRef}
        onMouseOver={onMouseOver}
        onMouseLeave={() => {
          hoverEl.current = null;
          if (hover) scheduleHide();
          else clearTimer();
        }}
        onMouseDown={() => {
          clearTimer();
          setHover(null);
        }}
        className={`md-editor h-full ${props.live ? "is-live" : "is-raw"} ed-font-${props.live ? props.font : "mono"}`}
      />
      {hover && (
        <LinkPreviewCard
          note={preview}
          missing={preview ? null : hover.target}
          x={hover.x}
          y={hover.y}
          onEnter={clearTimer}
          onLeave={scheduleHide}
        />
      )}
    </>
  );
}
