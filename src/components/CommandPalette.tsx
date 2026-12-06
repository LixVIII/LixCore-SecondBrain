import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  fold,
  highlightParts,
  parseQuery,
  searchNotes,
  snippetAround,
  type SearchHit,
} from "../lib/search";
import type { NoteEntry } from "../hooks/useVaultIndex";
import type { Heading } from "../lib/noteStats";

const LIMIT = 50;

export interface PaletteCommand {
  id: string;
  label: string;
  icon: string;
  /** Groupe affiché à droite (Fiche, Affichage, Vault…). */
  group: string;
  /** Raccourci clavier affiché. */
  shortcut?: string;
  /** Mots-clés supplémentaires pour la recherche. */
  keywords?: string;
  disabled?: boolean;
  run: () => void;
}

export type PaletteMode = "notes" | "commands" | "headings";

interface CommandPaletteProps {
  notes: NoteEntry[];
  openPaths: string[];
  recent: string[];
  pinned: string[];
  indexing: boolean;
  commands: PaletteCommand[];
  /** Titres de la fiche active (mode « @ »). */
  headings: Heading[];
  initialMode: PaletteMode;
  onOpen: (path: string) => void;
  onJumpHeading: (line: number) => void;
  /** Créer une fiche portant le nom tapé. */
  onCreate: (name: string) => void;
  onClose: () => void;
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightParts(text, terms).map((part, i) =>
        part.hit ? (
          <mark key={i} className="fx-mark">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

const folderOf = (relPath: string) =>
  relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";

const PREFIX: Record<PaletteMode, string> = { notes: "", commands: ">", headings: "@" };

type Row =
  | { kind: "note"; hit: SearchHit; badge?: string }
  | { kind: "command"; cmd: PaletteCommand }
  | { kind: "heading"; h: Heading }
  | { kind: "create"; name: string };

export function CommandPalette({
  notes,
  openPaths,
  recent,
  pinned,
  indexing,
  commands,
  headings,
  initialMode,
  onOpen,
  onJumpHeading,
  onCreate,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState(PREFIX[initialMode]);
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const mode: PaletteMode = query.startsWith(">") ? "commands" : query.startsWith("@") ? "headings" : "notes";
  const text = mode === "notes" ? query : query.slice(1);
  const deferred = useDeferredValue(text);
  const terms = useMemo(() => parseQuery(deferred), [deferred]);
  const openSet = useMemo(() => new Set(openPaths.map((p) => p.toLowerCase())), [openPaths]);

  const rows = useMemo<Row[]>(() => {
    if (mode === "commands") {
      return commands
        .filter((c) => {
          const hay = fold(`${c.label} ${c.group} ${c.keywords ?? ""}`);
          return terms.every((t) => hay.includes(t));
        })
        .map((cmd) => ({ kind: "command", cmd }));
    }
    if (mode === "headings") {
      return headings
        .filter((h) => terms.every((t) => fold(h.text).includes(t)))
        .map((h) => ({ kind: "heading", h }));
    }
    if (terms.length === 0) {
      // Requête vide : récentes, épinglées, ouvertes, puis le reste par ordre alphabétique
      const byPath = new Map(notes.map((n) => [n.path.toLowerCase(), n]));
      const seen = new Set<string>();
      const out: Row[] = [];
      const add = (p: string, badge?: string) => {
        const n = byPath.get(p.toLowerCase());
        if (!n || seen.has(p.toLowerCase())) return;
        seen.add(p.toLowerCase());
        out.push({ kind: "note", hit: { note: n, score: 0 }, badge });
      };
      recent.slice(0, 6).forEach((p) => add(p, "récente"));
      pinned.forEach((p) => add(p, "épinglée"));
      openPaths.forEach((p) => add(p, "ouverte"));
      [...notes].sort((a, b) => a.relPath.localeCompare(b.relPath, "fr")).forEach((n) => out.length < LIMIT && add(n.path));
      return out;
    }
    const hits: Row[] = searchNotes(notes, terms, LIMIT).map((hit) => ({
      kind: "note",
      hit,
      badge: openSet.has(hit.note.path.toLowerCase()) ? "ouverte" : undefined,
    }));
    const name = text.trim();
    if (name && !notes.some((n) => n.name.toLowerCase() === name.toLowerCase())) hits.push({ kind: "create", name });
    return hits;
  }, [mode, commands, headings, notes, terms, text, recent, pinned, openPaths, openSet]);

  const index = Math.max(0, Math.min(selected, rows.length - 1));

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, rows]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    if (row.kind === "note") onOpen(row.hit.note.path);
    else if (row.kind === "heading") {
      onClose();
      onJumpHeading(row.h.line);
    } else if (row.kind === "create") {
      onClose();
      onCreate(row.name);
    } else if (!row.cmd.disabled) {
      onClose();
      row.cmd.run();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rows.length > 0) setSelected((index + 1) % rows.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length > 0) setSelected((index - 1 + rows.length) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(rows[index]);
    } else if (e.key === "Backspace" && query.length === 1 && mode !== "notes") {
      // effacer le préfixe revient à la recherche de fiches
      e.preventDefault();
      setQuery("");
    }
  };

  const modeTab = (m: PaletteMode, label: string, hint: string) => (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        setQuery(PREFIX[m] + text);
        setSelected(0);
      }}
      className={`fx-palette-mode ${mode === m ? "is-active" : ""}`}
    >
      {label} <span className="opacity-50">{hint}</span>
    </button>
  );

  const placeholder =
    mode === "commands"
      ? "Tape une commande…"
      : mode === "headings"
        ? "Aller à un titre de la fiche…"
        : "Rechercher une fiche par titre ou contenu…";

  let lastGroup = "";
  const groupHeader = (g: string): ReactNode => {
    if (g === lastGroup) return null;
    lastGroup = g;
    return (
      <li key={`group:${g}`} className="fx-palette-group">
        {g}
      </li>
    );
  };

  return (
    <div
      className="fx-overlay anim-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fx-palette anim-pop-soft">
        <div className="fx-palette-input">
          <span className="text-base opacity-60">{mode === "commands" ? "⌘" : mode === "headings" ? "§" : "⌕"}</span>
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            spellCheck={false}
          />
        </div>
        <div className="fx-palette-modes">
          {modeTab("notes", "Fiches", "Ctrl K")}
          {modeTab("commands", "Commandes", ">")}
          {modeTab("headings", "Titres", "@")}
        </div>

        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {rows.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-zinc-500">
              {mode === "headings"
                ? headings.length === 0
                  ? "Cette fiche n'a pas de titre."
                  : "Aucun titre ne correspond."
                : mode === "commands"
                  ? "Aucune commande ne correspond."
                  : "Aucune fiche."}
            </li>
          )}

          {rows.map((row, i) => {
            const sel = i === index;
            const common = {
              "data-selected": sel,
              onMouseMove: () => setSelected(i),
              onClick: () => run(row),
              className: `fx-palette-row ${sel ? "is-selected" : ""}`,
            };
            if (row.kind === "command") {
              return [
                groupHeader(row.cmd.group),
                <li key={row.cmd.id}>
                  <button type="button" {...common} disabled={row.cmd.disabled}>
                    <span className="fx-palette-icon">{row.cmd.icon}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <Highlighted text={row.cmd.label} terms={terms} />
                    </span>
                    {row.cmd.shortcut && <kbd className="fx-kbd">{row.cmd.shortcut}</kbd>}
                  </button>
                </li>,
              ];
            }
            if (row.kind === "heading") {
              return (
                <li key={`${row.h.line}`}>
                  <button type="button" {...common}>
                    <span className="fx-palette-icon text-[10px]">H{row.h.level}</span>
                    <span className="min-w-0 flex-1 truncate" style={{ paddingLeft: (row.h.level - 1) * 10 }}>
                      <Highlighted text={row.h.text} terms={terms} />
                    </span>
                    <span className="text-[11px] text-zinc-500 tabular-nums">L{row.h.line}</span>
                  </button>
                </li>
              );
            }
            if (row.kind === "create") {
              return (
                <li key="create">
                  <button type="button" {...common}>
                    <span className="fx-palette-icon">＋</span>
                    <span className="min-w-0 flex-1 truncate">
                      Créer la fiche <b className="text-white">« {row.name} »</b>
                    </span>
                    <kbd className="fx-kbd">↵</kbd>
                  </button>
                </li>
              );
            }
            const { hit } = row;
            return (
              <li key={hit.note.path}>
                <button type="button" {...common}>
                  <span className="fx-palette-icon">📄</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-zinc-100">
                        <Highlighted text={hit.note.name} terms={terms} />
                      </span>
                      {row.badge && <span className="fx-badge">{row.badge}</span>}
                      <span className="ml-auto shrink-0 truncate pl-2 text-[11px] text-zinc-500">
                        {folderOf(hit.note.relPath)}
                      </span>
                    </span>
                    {hit.line && (
                      <span className="mt-0.5 block truncate text-xs text-zinc-400">
                        <span className="mr-2 tabular-nums text-zinc-600">L{hit.line.number}</span>
                        <Highlighted text={snippetAround(hit.line.text, terms)} terms={terms} />
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <footer className="fx-palette-foot">
          <span>
            <kbd className="fx-kbd">↑↓</kbd> naviguer <kbd className="fx-kbd">↵</kbd> ouvrir <kbd className="fx-kbd">Esc</kbd> fermer
          </span>
          <span>
            {indexing ? "Indexation en cours…" : `${rows.length} résultat${rows.length > 1 ? "s" : ""}`}
          </span>
        </footer>
      </div>
    </div>
  );
}
