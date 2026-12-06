import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { importDroppedFile, loadVaultImage, vaultOf } from "../lib/assets";
import type { LinkMods } from "../editor/livePreview";
import type { EditorView } from "@codemirror/view";
import { openUrl } from "@tauri-apps/plugin-opener";
import { MarkdownEditor, type EditorFont } from "./MarkdownEditor";
import { FormatToolbar } from "./FormatToolbar";
import { LinksPanel } from "./LinksPanel";
import { Outline } from "./Outline";
import type { NotePreview } from "./LinkPreview";
import { normalize } from "../lib/vault";
import { estimateTokens } from "../lib/tokens";
import { noteStats, parseHeadings } from "../lib/noteStats";
import { READING_WIDTHS, setUiPref, SIDE_PANEL_WIDTH, useUiPrefs } from "../lib/uiPrefs";
import { ResizeHandle } from "./ResizeHandle";
import { PropertiesPanel } from "./PropertiesPanel";
import { FloatingToolbar } from "./FloatingToolbar";
import { jumpToLine } from "../editor/jump";
import type { BrainData } from "../lib/brainGraph";
import type { BlockType } from "../editor/commands";
import type { NoteRef } from "../editor/completions";
import type { ViewMode } from "../types";

interface EditorProps {
  path: string;
  relativePath: string;
  content: string;
  dirty: boolean;
  /** Ancien message d'état (remplacé par les toasts) : ignoré, gardé pour compatibilité. */
  status?: string | null;
  /** "preview" = aperçu modifiable (live), "edit" = Markdown brut. */
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onNewAiSession: () => void;
  resolveLink: (target: string) => string | null;
  onOpenLink: (target: string, mods?: LinkMods) => void;
  notes: NoteRef[];
  brainData: BrainData;
  onOpenPath: (path: string) => void;
  /** Aperçu d'une fiche liée au survol d'un [[lien]]. */
  previewOf?: (target: string) => NotePreview | null;
  /** Historique de navigation (Alt+← / Alt+→). */
  canBack?: boolean;
  canForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  /** Éditeur côte à côte. */
  splitActive?: boolean;
  onToggleSplit?: () => void;
  /** Volet droit : fermer le volet et changer de fiche affichée. */
  onClosePane?: () => void;
  paneTabs?: { path: string; title: string }[];
  onPaneSwitch?: (path: string) => void;
  /** Mode focus : seule la zone d'écriture reste visible. */
  zen?: boolean;
  onToggleZen?: () => void;
  /** Vue CodeMirror prête (pour « aller au titre » depuis la palette). */
  onViewReady?: (view: EditorView | null) => void;
  /** Fil d'Ariane : montrer un dossier (chemin relatif au vault, "" = racine) dans l'arborescence. */
  onRevealFolder?: (relDir: string) => void;
  vaultName?: string;
}

const FONT_KEY = "secondBrain.editorFont";

const readPref = <T extends string>(key: string, fallback: T, allowed: readonly T[]): T => {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
};
const writePref = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible */
  }
};

export function Editor({
  path,
  relativePath,
  content,
  dirty,
  mode,
  onModeChange,
  onChange,
  onSave,
  onNewAiSession,
  resolveLink,
  onOpenLink,
  notes,
  brainData,
  onOpenPath,
  previewOf,
  canBack,
  canForward,
  onBack,
  onForward,
  splitActive,
  onToggleSplit,
  onClosePane,
  paneTabs,
  onPaneSwitch,
  zen,
  onToggleZen,
  onViewReady,
  onRevealFolder,
  vaultName,
}: EditorProps) {
  const isPane = !!onClosePane;
  const prefs = useUiPrefs();
  const fileName = relativePath.split("/").pop()?.replace(/\.md$/i, "") ?? "";
  const [view, setViewState] = useState<EditorView | null>(null);
  const [block, setBlock] = useState<BlockType>("p");
  const [cursorLine, setCursorLine] = useState(1);
  const [font, setFontState] = useState<EditorFont>(() => readPref(FONT_KEY, "sans", ["sans", "serif", "mono"]));
  const [displayOpen, setDisplayOpen] = useState(false);
  const live = mode !== "edit";
  const reading = mode === "read";
  const vaultDir = useMemo(() => vaultOf(path, relativePath), [path, relativePath]);
  const loadImage = useCallback((target: string) => loadVaultImage(target, path, vaultDir), [path, vaultDir]);

  // Fichiers glissés depuis Windows sur la fiche : copiés dans _assets, puis ![[lien]] inséré
  useEffect(() => {
    if (!view || reading) return;
    let off: (() => void) | null = null;
    let alive = true;
    void getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (event.payload.type !== "drop" || !event.payload.paths.length) return;
        const r = view.dom.getBoundingClientRect();
        const x = event.payload.position.x / window.devicePixelRatio;
        const y = event.payload.position.y / window.devicePixelRatio;
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return; // déposé ailleurs
        const at = view.posAtCoords({ x, y }) ?? view.state.selection.main.head;
        const parts: string[] = [];
        for (const src of event.payload.paths) {
          try {
            parts.push(await importDroppedFile(src, vaultDir));
          } catch (e) {
            parts.push(`<!-- ${src.split(/[\\/]/).pop()} non importé : ${String(e)} -->`);
          }
        }
        const line = view.state.doc.lineAt(Math.min(at, view.state.doc.length));
        const insert = (line.text.trim() ? "\n" : "") + parts.join("\n") + "\n";
        view.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, userEvent: "input.drop" });
        view.focus();
      })
      .then((u) => {
        if (alive) off = u;
        else u();
      });
    return () => {
      alive = false;
      off?.();
    };
  }, [view, reading, vaultDir]);

  // Statistiques et plan calculés sur une valeur différée : la frappe reste fluide
  const deferred = useDeferredValue(content);
  const stats = useMemo(() => noteStats(deferred), [deferred]);
  const tokens = useMemo(() => estimateTokens(deferred), [deferred]);
  const headings = useMemo(() => parseHeadings(deferred), [deferred]);

  const setView = useCallback(
    (v: EditorView | null) => {
      setViewState(v);
      onViewReady?.(v);
    },
    [onViewReady],
  );

  const setFont = useCallback((f: EditorFont) => {
    setFontState(f);
    writePref(FONT_KEY, f);
  }, []);

  const openExternal = useCallback((url: string) => {
    if (/^(https?:|mailto:)/i.test(url)) void openUrl(url);
  }, []);

  const jump = useCallback((line: number) => view && jumpToLine(view, line), [view]);

  const showSide = !isPane && !splitActive && !zen && prefs.sidePanel !== "none";
  // Largeur du panneau de droite : en direct pendant le glissement, enregistrée à la fin
  const [sideWidth, setSideWidth] = useState(prefs.sidePanelWidth);
  useEffect(() => setSideWidth(prefs.sidePanelWidth), [prefs.sidePanelWidth]);
  const togglePanel = (p: "outline" | "links") => setUiPref("sidePanel", prefs.sidePanel === p ? "none" : p);
  const width = READING_WIDTHS.find((w) => w.id === prefs.readingWidth)?.px ?? "780px";

  const parts = relativePath.split("/");
  const crumbs = parts.slice(0, -1);

  const modeTab = (m: ViewMode, label: string, title: string) => (
    <button onClick={() => onModeChange(m)} title={title} className={`fx-seg-btn ${mode === m ? "is-active" : ""}`}>
      {label}
    </button>
  );

  return (
    <div className={`ui-editor fx-editor flex h-full flex-col ${zen ? "is-zen" : ""}`}>
      {!zen && (
        <header className="fx-editor-head">
          {(onBack || onForward) && (
            <div className="flex shrink-0 items-center">
              <button onClick={onBack} disabled={!canBack} title="Fiche précédente (Alt+←)" className="fx-icon-btn">
                ‹
              </button>
              <button onClick={onForward} disabled={!canForward} title="Fiche suivante (Alt+→)" className="fx-icon-btn">
                ›
              </button>
            </div>
          )}

          {/* Chemin et titre sur une seule ligne, façon Obsidian */}
          <nav className="fx-crumbs min-w-0 flex-1" aria-label="Chemin de la fiche">
            <button onClick={() => onRevealFolder?.("")} title="Racine du vault">
              {vaultName ?? "racine"}
            </button>
            {crumbs.map((c, i) => (
              <span key={i} className="contents">
                <span className="fx-crumb-sep">/</span>
                <button onClick={() => onRevealFolder?.(crumbs.slice(0, i + 1).join("/"))} title="Montrer dans l'arborescence">
                  {c}
                </button>
              </span>
            ))}
            <span className="fx-crumb-sep">/</span>
            <span className="fx-crumb-title">{fileName}</span>
            <span className={`fx-save-dot ${dirty ? "is-dirty" : ""}`} title={dirty ? "Modifications non enregistrées" : "Enregistré"} />
          </nav>

          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {isPane && paneTabs && paneTabs.length > 1 && (
              <select
                value={path}
                onChange={(e) => onPaneSwitch?.(e.target.value)}
                title="Fiche affichée dans ce volet"
                className="fx-select max-w-40"
              >
                {paneTabs.map((t) => (
                  <option key={t.path} value={t.path}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}

            <div className="fx-seg">
              {modeTab("preview", "Aperçu", "Aperçu modifiable — les symboles Markdown apparaissent sur la ligne en cours (Ctrl+Maj+M)")}
              {modeTab("edit", "Markdown", "Code Markdown brut (Ctrl+Maj+M)")}
              {modeTab("read", "Lecture", "Lecture seule : la fiche rendue, sans curseur (Ctrl+E)")}
            </div>

            {!isPane && (
              <>
                <button
                  onClick={() => togglePanel("outline")}
                  title="Plan de la fiche (Ctrl+Maj+O)"
                  className={`fx-icon-btn ${prefs.sidePanel === "outline" && !splitActive ? "is-on" : ""}`}
                >
                  ☰
                </button>
                <button
                  onClick={() => togglePanel("links")}
                  title="Liens entrants, sortants et mini-graphe (Ctrl+Maj+L)"
                  className={`fx-icon-btn ${prefs.sidePanel === "links" && !splitActive ? "is-on" : ""}`}
                >
                  🔗
                </button>
              </>
            )}
            {onToggleSplit && (
              <button
                onClick={onToggleSplit}
                title={splitActive ? "Fermer le volet droit (Ctrl+\\)" : "Éditeur côte à côte (Ctrl+\\)"}
                className={`fx-icon-btn ${splitActive ? "is-on" : ""}`}
              >
                ◫
              </button>
            )}

            {!isPane && (
              <div className="relative">
                <button
                  onClick={() => setDisplayOpen((o) => !o)}
                  title="Affichage : police, largeur de lecture, mode focus"
                  className={`fx-icon-btn font-serif ${displayOpen ? "is-on" : ""}`}
                >
                  Aa
                </button>
                {displayOpen && (
                  <DisplayMenu
                    font={font}
                    onFont={setFont}
                    live={live}
                    onClose={() => setDisplayOpen(false)}
                    onZen={() => {
                      setDisplayOpen(false);
                      onToggleZen?.();
                    }}
                  />
                )}
              </div>
            )}

            {onClosePane && (
              <button onClick={onClosePane} title="Fermer ce volet" className="fx-icon-btn">
                ✕
              </button>
            )}

            {/* Avec la sauvegarde automatique, le bouton est inutile (Ctrl+S marche toujours) */}
            {!prefs.autoSave && (
              <button onClick={onSave} disabled={!dirty} className="fx-btn" title="Enregistrer (Ctrl+S)">
                Enregistrer
              </button>
            )}
            {!isPane && (
              <button onClick={onNewAiSession} className="fx-icon-btn fx-ai-btn" title="Session IA : copier un prompt pour reprendre cette fiche avec une IA">
                ✨
              </button>
            )}
          </div>
        </header>
      )}

      {/* Barre fixe et barre flottante sont indépendantes : on peut avoir les deux */}
      {!zen && !reading && prefs.toolbar && <FormatToolbar view={view} block={block} font={font} onFont={setFont} live={live} />}

      <div className="flex min-h-0 flex-1">
        <div className="fx-editor-body flex min-w-0 flex-1 flex-col" style={{ ["--ed-width" as string]: zen && prefs.readingWidth === "full" ? "860px" : width }}>
          {live && <PropertiesPanel content={content} onChange={onChange} readOnly={reading} />}
          {prefs.floatingToolbar && <FloatingToolbar view={view} disabled={reading} />}
          <div className="min-h-0 flex-1">
          <MarkdownEditor
            key={path}
            value={content}
            onChange={onChange}
            live={live}
            readOnly={reading}
            loadImage={loadImage}
            font={font}
            notes={notes}
            resolveLink={resolveLink}
            onOpenLink={onOpenLink}
            onOpenUrl={openExternal}
            onReady={setView}
            onBlockChange={setBlock}
            onCursorLine={setCursorLine}
            previewOf={previewOf}
          />
          </div>
        </div>
        {showSide && (
          <aside className="fx-side anim-panel-right relative" style={{ width: sideWidth }}>
            <ResizeHandle
              edge="left"
              width={sideWidth}
              min={SIDE_PANEL_WIDTH.min}
              max={SIDE_PANEL_WIDTH.max}
              defaultWidth={SIDE_PANEL_WIDTH.def}
              onResize={setSideWidth}
              onCommit={(w) => setUiPref("sidePanelWidth", w)}
              label="Largeur du panneau"
            />
            <div className="fx-side-tabs">
              <button
                className={prefs.sidePanel === "outline" ? "is-active" : ""}
                onClick={() => setUiPref("sidePanel", "outline")}
              >
                Plan {headings.length > 0 && <span className="opacity-50">{headings.length}</span>}
              </button>
              <button className={prefs.sidePanel === "links" ? "is-active" : ""} onClick={() => setUiPref("sidePanel", "links")}>
                Liens
              </button>
              <button className="fx-side-close" title="Masquer le panneau" onClick={() => setUiPref("sidePanel", "none")}>
                ✕
              </button>
            </div>
            {prefs.sidePanel === "outline" ? (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <Outline headings={headings} cursorLine={cursorLine} onJump={jump} />
              </div>
            ) : (
              <LinksPanel data={brainData} path={path} onOpen={onOpenPath} embedded />
            )}
          </aside>
        )}
      </div>

      {!zen && <Backlinks data={brainData} path={path} onOpen={onOpenPath} />}

      <footer className={`fx-status ${zen ? "is-floating" : ""}`}>
        <span className={`fx-status-save ${dirty ? "is-dirty" : ""}`}>{dirty ? "● Modifié" : "✓ Enregistré"}</span>
        <span title="Mots">{stats.words.toLocaleString("fr-FR")} mot{stats.words > 1 ? "s" : ""}</span>
        <span title="Temps de lecture (≈ 230 mots par minute)">{stats.minutes > 0 ? `${stats.minutes} min de lecture` : "—"}</span>
        <span title="Estimation (≈ 3,5 caractères par token). Le compte réel dépend du modèle.">~{tokens.toLocaleString("fr-FR")} tokens</span>
        <span className="flex-1" />
        <span className="tabular-nums" title="Ligne du curseur">
          Ligne {cursorLine}
        </span>
        {onToggleZen && (
          <button onClick={onToggleZen} className="fx-status-btn" title="Mode focus (Ctrl+Maj+F · Échap pour quitter)">
            {zen ? "⤡ Quitter le focus" : "◎ Focus"}
          </button>
        )}
      </footer>
    </div>
  );
}

/** Menu « Aa » : police, largeur de lecture, barre d'outils, mode focus. */
function DisplayMenu({
  font,
  onFont,
  live,
  onClose,
  onZen,
}: {
  font: EditorFont;
  onFont: (f: EditorFont) => void;
  live: boolean;
  onClose: () => void;
  onZen: () => void;
}) {
  const prefs = useUiPrefs();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);

  const fonts: [EditorFont, string, string][] = [
    ["sans", "Sans", "font-sans"],
    ["serif", "Serif", "font-serif"],
    ["mono", "Mono", "font-mono"],
  ];

  return (
    <div ref={ref} className="fx-popover anim-menu right-0" style={{ transformOrigin: "top right" }}>
      <p className="fx-popover-label">Police {live ? "" : <span className="normal-case opacity-60">(en Aperçu)</span>}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {fonts.map(([id, label, cls]) => (
          <button key={id} onClick={() => onFont(id)} className={`fx-choice ${font === id ? "is-active" : ""}`}>
            <span className={`text-lg ${cls}`}>Ag</span>
            <span className="text-[10px] opacity-70">{label}</span>
          </button>
        ))}
      </div>

      <p className="fx-popover-label mt-3">Largeur de lecture</p>
      <div className="grid grid-cols-4 gap-1.5">
        {READING_WIDTHS.map((w, i) => (
          <button
            key={w.id}
            onClick={() => setUiPref("readingWidth", w.id)}
            className={`fx-choice ${prefs.readingWidth === w.id ? "is-active" : ""}`}
            title={w.px}
          >
            <span className="fx-width-glyph" style={{ width: 10 + i * 6 }} />
            <span className="text-[10px] opacity-70">{w.label}</span>
          </button>
        ))}
      </div>

      <label className="fx-toggle mt-3">
        <input type="checkbox" checked={prefs.floatingToolbar} onChange={(e) => setUiPref("floatingToolbar", e.target.checked)} />
        <span>Barre flottante sur la sélection</span>
      </label>
      <label className="fx-toggle mt-2">
        <input type="checkbox" checked={prefs.toolbar} onChange={(e) => setUiPref("toolbar", e.target.checked)} />
        <span>Barre de mise en forme fixe</span>
      </label>

      <button onClick={onZen} className="fx-btn mt-3 w-full justify-center">
        ◎ Mode focus <kbd className="fx-kbd ml-auto">Ctrl Maj F</kbd>
      </button>
    </div>
  );
}

/** Rétroliens : fiches qui mentionnent celle-ci via [[...]], discrètement en bas. */
function Backlinks({ data, path, onOpen }: { data: BrainData; path: string; onOpen: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const incoming = useMemo(() => {
    const key = normalize(path).toLowerCase();
    const idx = data.notes.find((n) => normalize(n.path).toLowerCase() === key)?.index;
    return idx === undefined ? [] : data.inLinks[idx].map((i) => data.notes[i]);
  }, [data, path]);

  const shown = open ? incoming : incoming.slice(0, 8);
  if (incoming.length === 0) return null; // rien à montrer : pas de bandeau vide
  return (
    <div className="fx-backlinks">
      <div className={`flex flex-wrap items-center gap-1.5 ${open ? "max-h-32 overflow-y-auto" : "max-h-6 overflow-hidden"}`}>
        <span className="mr-1 text-zinc-500" title="Fiches du vault qui mentionnent celle-ci via [[...]]">
          ↩ Liens entrants · {incoming.length}
        </span>
        {shown.map((n) => (
          <button key={n.path} onClick={() => onOpen(n.path)} title={n.relPath} className="fx-chip">
            {n.name}
          </button>
        ))}
        {incoming.length > 8 && (
          <button onClick={() => setOpen((o) => !o)} className="text-zinc-500 hover:text-zinc-200">
            {open ? "réduire" : `+${incoming.length - 8}`}
          </button>
        )}
      </div>
    </div>
  );
}
