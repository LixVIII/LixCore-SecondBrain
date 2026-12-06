import type { ReactNode } from "react";
import type { EditorView } from "@codemirror/view";
import {
  CODE_TEMPLATE,
  insertBlock,
  setBlock,
  TABLE_TEMPLATE,
  toggleInline,
  toggleLinePrefix,
  type BlockType,
} from "../editor/commands";
import { startCompletion } from "@codemirror/autocomplete";
import type { EditorFont } from "./MarkdownEditor";

interface FormatToolbarProps {
  view: EditorView | null;
  block: BlockType;
  font: EditorFont;
  onFont: (font: EditorFont) => void;
  live: boolean;
}

function Btn({
  title,
  onClick,
  children,
  disabled,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      // mousedown : garder la sélection de l'éditeur
      onMouseDown={(e) => {
        e.preventDefault();
        if (!disabled) onClick();
      }}
      className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-[13px] text-zinc-300 transition-all duration-150 hover:bg-white/10 hover:text-white active:scale-90 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-4 w-px bg-zinc-800" />;

const selectCls =
  "h-7 rounded-md border border-zinc-800 bg-zinc-900 px-2 text-xs text-zinc-300 outline-none transition hover:border-zinc-700 focus:border-[var(--accent)]/60";

export function FormatToolbar({ view, block, font, onFont, live }: FormatToolbarProps) {
  const run = (fn: (v: EditorView) => unknown) => () => {
    if (view) fn(view);
  };
  const off = view === null;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-zinc-800/80 bg-zinc-950/60 px-4 py-1.5 backdrop-blur">
      <select
        value={block}
        disabled={off}
        onChange={(e) => view && setBlock(view, e.target.value as BlockType)}
        className={selectCls}
        title="Niveau de titre"
      >
        <option value="p">Paragraphe</option>
        <option value="h1">Titre 1</option>
        <option value="h2">Titre 2</option>
        <option value="h3">Titre 3</option>
      </select>

      <select
        value={font}
        onChange={(e) => onFont(e.target.value as EditorFont)}
        disabled={!live}
        className={`${selectCls} ml-1`}
        title={live ? "Police d'affichage" : "Police disponible dans l'Aperçu"}
      >
        <option value="sans">Sans-serif</option>
        <option value="serif">Serif éditorial</option>
        <option value="mono">Monospace</option>
      </select>

      <Sep />
      <Btn title="Gras (Ctrl+B)" disabled={off} onClick={run((v) => toggleInline(v, "**"))}>
        <b>B</b>
      </Btn>
      <Btn title="Italique (Ctrl+I)" disabled={off} onClick={run((v) => toggleInline(v, "*"))}>
        <i className="font-serif">I</i>
      </Btn>
      <Btn title="Souligné (Ctrl+U)" disabled={off} onClick={run((v) => toggleInline(v, "<u>", "</u>"))}>
        <u>U</u>
      </Btn>
      <Btn title="Barré (Ctrl+Maj+X)" disabled={off} onClick={run((v) => toggleInline(v, "~~"))}>
        <s>S</s>
      </Btn>
      <Btn title="Surligné (Ctrl+Maj+H)" disabled={off} onClick={run((v) => toggleInline(v, "=="))}>
        <span className="rounded-sm bg-amber-300/80 px-1 text-zinc-900">H</span>
      </Btn>
      <Btn title="Code (Ctrl+E)" disabled={off} onClick={run((v) => toggleInline(v, "`"))}>
        <span className="font-mono text-xs">{"<>"}</span>
      </Btn>

      <Sep />
      <Btn title="Liste à puces (Ctrl+Maj+8)" disabled={off} onClick={run((v) => toggleLinePrefix(v, "bullet"))}>
        •≡
      </Btn>
      <Btn title="Liste numérotée (Ctrl+Maj+7)" disabled={off} onClick={run((v) => toggleLinePrefix(v, "ordered"))}>
        <span className="text-xs">1.≡</span>
      </Btn>
      <Btn title="Liste de tâches (Ctrl+Maj+9)" disabled={off} onClick={run((v) => toggleLinePrefix(v, "task"))}>
        ☑
      </Btn>
      <Btn title="Citation" disabled={off} onClick={run((v) => toggleLinePrefix(v, "quote"))}>
        ❝
      </Btn>

      <Sep />
      <Btn title="Bloc de code" disabled={off} onClick={run((v) => insertBlock(v, CODE_TEMPLATE, 4))}>
        <span className="font-mono text-xs">{"{ }"}</span>
      </Btn>
      <Btn title="Tableau" disabled={off} onClick={run((v) => insertBlock(v, TABLE_TEMPLATE, 2, 9))}>
        ▦
      </Btn>
      <Btn title="Séparateur" disabled={off} onClick={run((v) => insertBlock(v, "---"))}>
        —
      </Btn>
      <Btn
        title="Lien vers une fiche ([[)"
        disabled={off}
        onClick={run((v) => {
          const { from, to } = v.state.selection.main;
          const text = v.state.sliceDoc(from, to);
          v.dispatch({
            changes: { from, to, insert: `[[${text}]]` },
            selection: { anchor: from + 2 + text.length },
          });
          v.focus();
          if (!text) startCompletion(v);
        })}
      >
        ↗
      </Btn>

      <span className="ml-auto hidden text-[11px] text-zinc-600 lg:inline">
        Tape <kbd className="rounded bg-zinc-800 px-1 text-zinc-400">/</kbd> pour insérer un bloc
      </span>
    </div>
  );
}
