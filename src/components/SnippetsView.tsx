import { useEffect, useMemo, useState } from "react";
import type { NoteEntry } from "../hooks/useVaultIndex";
import { extractCodeBlocks, langFamily, type CodeBlock } from "../lib/codeBlocks";

/**
 * Bibliothèque de snippets : tous les blocs de code du vault, filtrables par langage
 * (Luau en premier) et par texte, prêts à copier en un clic.
 */
interface Props {
  notes: NoteEntry[];
  onOpenAt: (path: string, line: number) => void;
  onClose: () => void;
}

export function SnippetsView({ notes, onOpenAt, onClose }: Props) {
  const [lang, setLang] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const byPath = useMemo(() => new Map(notes.map((n) => [n.path, n])), [notes]);
  const blocks = useMemo(() => {
    const out: CodeBlock[] = [];
    for (const n of notes) if (n.content.includes("```") || n.content.includes("~~~")) out.push(...extractCodeBlocks(n.path, n.content));
    return out;
  }, [notes]);

  const langs = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of blocks) m.set(langFamily(b.lang), (m.get(langFamily(b.lang)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === "luau" ? -1 : b[0] === "luau" ? 1 : b[1] - a[1]));
  }, [blocks]);
  const current = lang ?? (langs.some(([l]) => l === "luau") ? "luau" : null);

  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return blocks
      .filter((b) => !current || langFamily(b.lang) === current)
      .filter((b) => {
        if (!terms.length) return true;
        const hay = `${b.code}\n${b.heading ?? ""}\n${byPath.get(b.path)?.name ?? ""}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 300);
  }, [blocks, current, q, byPath]);

  const copy = async (b: CodeBlock) => {
    await navigator.clipboard.writeText(b.code);
    const id = `${b.path}:${b.line}`;
    setCopied(id);
    window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 1400);
  };

  return (
    <div className="fx-db-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fx-db anim-fade-up">
        <header className="fx-db-head">
          <span className="text-sm font-semibold text-zinc-100">⌗ Snippets</span>
          <input autoFocus className="fx-db-filter" style={{ width: 260 }} placeholder="Chercher dans le code…" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="text-xs text-zinc-500">
            {shown.length}
            {shown.length === 300 ? "+" : ""} bloc{shown.length > 1 ? "s" : ""}
          </span>
          <button className="fx-icon-btn ml-auto" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>
        <div className="fx-snip-langs">
          <button className={`fx-snip-lang ${current === null ? "is-on" : ""}`} onClick={() => setLang(null)}>
            Tous <span>{blocks.length}</span>
          </button>
          {langs.map(([l, n]) => (
            <button key={l} className={`fx-snip-lang ${current === l ? "is-on" : ""}`} onClick={() => setLang(l)}>
              {l} <span>{n}</span>
            </button>
          ))}
        </div>
        <div className="fx-db-scroll fx-snip-list">
          {shown.map((b) => {
            const id = `${b.path}:${b.line}`;
            const lines = b.code.split("\n");
            const long = lines.length > 14 && !expanded.has(id);
            return (
              <article key={id} className="fx-snip">
                <header>
                  <button className="fx-db-name" onClick={() => onOpenAt(b.path, b.line)} title="Ouvrir la fiche à ce bloc">
                    {byPath.get(b.path)?.name}
                    {b.heading && <span className="font-normal text-zinc-500"> › {b.heading}</span>}
                  </button>
                  <span className="fx-snip-tag">{b.lang}</span>
                  <button className={`fx-btn ml-auto ${copied === id ? "is-copied" : ""}`} onClick={() => void copy(b)}>
                    {copied === id ? "Copié ✓" : "Copier"}
                  </button>
                </header>
                <pre>{long ? lines.slice(0, 14).join("\n") : b.code}</pre>
                {lines.length > 14 && (
                  <button className="fx-link-btn px-3 pb-2" onClick={() => setExpanded((s) => new Set(s).add(id))} hidden={!long}>
                    … {lines.length - 14} lignes de plus
                  </button>
                )}
              </article>
            );
          })}
          {shown.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">Aucun bloc de code trouvé.</p>}
        </div>
      </div>
    </div>
  );
}
