import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import type { NoteEntry } from "../hooks/useVaultIndex";
import { searchVault, type SearchOpts } from "../lib/vaultSearch";

/**
 * Recherche plein texte dans tout le vault (Ctrl+Maj+H), avec aperçu des lignes trouvées
 * et remplacement dans toutes les fiches (après confirmation).
 */
interface Props {
  notes: NoteEntry[];
  onOpenAt: (path: string, line: number) => void;
  /** Remplace dans les fiches indiquées ; renvoie le nombre de remplacements faits. */
  onReplaceAll: (paths: string[], query: string, replacement: string, opts: SearchOpts) => Promise<number>;
  onClose: () => void;
}

function Highlight({ text, ranges }: { text: string; ranges: [number, number][] }) {
  // Aperçu centré sur la première occurrence
  const start = Math.max(0, ranges[0][0] - 50);
  const parts: { t: string; hit: boolean }[] = [];
  let pos = start;
  for (const [a, b] of ranges) {
    if (b <= start) continue;
    if (a > pos) parts.push({ t: text.slice(pos, a), hit: false });
    parts.push({ t: text.slice(Math.max(a, start), b), hit: true });
    pos = b;
  }
  parts.push({ t: text.slice(pos, pos + 160), hit: false });
  return (
    <>
      {start > 0 && "…"}
      {parts.map((p, i) => (p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>))}
    </>
  );
}

export function SearchPanel({ notes, onOpenAt, onReplaceAll, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [showReplace, setShowReplace] = useState(false);
  const [opts, setOpts] = useState<SearchOpts>({ caseSensitive: false, wholeWord: false, regex: false });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const deferred = useDeferredValue(query);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const results = useMemo(() => (deferred.length >= 2 || opts.regex ? searchVault(notes, deferred, opts) : []), [notes, deferred, opts]);
  const total = results.reduce((s, r) => s + r.count, 0);
  const nameOf = useMemo(() => new Map(notes.map((n) => [n.path, n])), [notes]);

  const toggle = (k: keyof SearchOpts, label: string, title: string) => (
    <button className={`fx-search-opt ${opts[k] ? "is-on" : ""}`} title={title} onClick={() => setOpts((o) => ({ ...o, [k]: !o[k] }))}>
      {label}
    </button>
  );

  const replaceAll = async () => {
    if (!results.length || busy) return;
    const ok = await ask(
      `Remplacer ${total} occurrence${total > 1 ? "s" : ""} de « ${query} » par « ${replacement} » dans ${results.length} fiche${results.length > 1 ? "s" : ""} ?\n\nLes fiches ouvertes sont modifiées dans leur onglet (sauvegarde auto).`,
      { title: "Remplacer dans le vault", kind: "warning", okLabel: "Remplacer", cancelLabel: "Annuler" },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await onReplaceAll(
        results.map((r) => r.path),
        query,
        replacement,
        opts,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fx-db-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fx-db fx-search-panel anim-fade-up">
        <header className="fx-db-head">
          <button className="fx-icon-btn" title="Afficher le remplacement" onClick={() => setShowReplace((s) => !s)}>
            {showReplace ? "▾" : "▸"}
          </button>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="fx-search-field">
              <input autoFocus placeholder="Rechercher dans tout le vault…" value={query} onChange={(e) => setQuery(e.target.value)} />
              {toggle("caseSensitive", "Aa", "Respecter la casse")}
              {toggle("wholeWord", "ab", "Mot entier")}
              {toggle("regex", ".*", "Expression régulière")}
            </div>
            {showReplace && (
              <div className="fx-search-field">
                <input placeholder={opts.regex ? "Remplacer par… ($1, $2 pour les groupes)" : "Remplacer par…"} value={replacement} onChange={(e) => setReplacement(e.target.value)} />
                <button className="fx-btn" disabled={!results.length || busy} onClick={() => void replaceAll()}>
                  {busy ? "…" : "Tout remplacer"}
                </button>
              </div>
            )}
          </div>
          <span className="shrink-0 text-xs text-zinc-500">
            {query && `${total} résultat${total > 1 ? "s" : ""} · ${results.length} fiche${results.length > 1 ? "s" : ""}`}
          </span>
          <button className="fx-icon-btn" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>
        <div className="fx-db-scroll">
          {results.map((r) => (
            <section key={r.path} className="fx-search-file">
              <button className="fx-search-file-head" onClick={() => setCollapsed((s) => {
                const n = new Set(s);
                if (n.has(r.path)) n.delete(r.path);
                else n.add(r.path);
                return n;
              })}>
                <span>{collapsed.has(r.path) ? "▸" : "▾"}</span>
                <span className="font-medium text-zinc-100">{nameOf.get(r.path)?.name}</span>
                <span className="truncate text-zinc-500">{nameOf.get(r.path)?.relPath}</span>
                <span className="fx-search-count">{r.count}</span>
              </button>
              {!collapsed.has(r.path) &&
                r.matches.map((m) => (
                  <button key={m.line} className="fx-search-line" onClick={() => onOpenAt(r.path, m.line)}>
                    <span className="fx-search-ln">{m.line}</span>
                    <span className="truncate">
                      <Highlight text={m.text} ranges={m.ranges} />
                    </span>
                  </button>
                ))}
            </section>
          ))}
          {query.length >= 2 && results.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">Aucun résultat.</p>}
          {query.length < 2 && <p className="p-6 text-center text-sm text-zinc-500">Tape au moins 2 caractères. Clique un résultat pour ouvrir la fiche à la bonne ligne.</p>}
        </div>
      </div>
    </div>
  );
}
