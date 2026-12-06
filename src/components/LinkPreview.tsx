import { useMemo, type ReactNode } from "react";

export interface NotePreview {
  name: string;
  relPath: string;
  content: string;
}

/** Rendu Markdown très léger pour l'aperçu (titres, listes, code, citations, gras). */
function inline(text: string, key: number): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|==[^=]+==)/g;
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) parts.push(<strong key={k++} className="text-zinc-100">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) parts.push(<code key={k++} className="rounded bg-zinc-800 px-1 text-[0.9em] text-amber-300">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[[")) {
      const inner = t.slice(2, -2);
      const label = inner.includes("|") ? inner.split("|")[1] : inner;
      parts.push(<span key={k++} className="text-[var(--accent)]">{label}</span>);
    } else parts.push(<mark key={k++} className="rounded bg-yellow-400/25 px-0.5 text-yellow-100">{t.slice(2, -2)}</mark>);
    last = m.index! + t.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <span key={key}>{parts}</span>;
}

function renderPreview(content: string): ReactNode[] {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, "");
  const lines = body.split(/\r?\n/).slice(0, 60);
  const out: ReactNode[] = [];
  let code: string[] | null = null;
  lines.forEach((raw, i) => {
    if (/^\s*```/.test(raw)) {
      if (code) {
        out.push(
          <pre key={i} className="my-1 overflow-hidden rounded-md bg-zinc-900 px-2 py-1 font-mono text-[10.5px] text-zinc-300">
            {code.join("\n")}
          </pre>,
        );
        code = null;
      } else code = [];
      return;
    }
    if (code) {
      code.push(raw);
      return;
    }
    const line = raw.trimEnd();
    if (!line.trim()) return;
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const size = h[1].length <= 1 ? "text-[14px]" : h[1].length === 2 ? "text-[13px]" : "text-[12px]";
      out.push(<p key={i} className={`mt-1.5 font-semibold text-zinc-100 ${size}`}>{inline(h[2], i)}</p>);
      return;
    }
    const li = /^\s*(?:[-*+]|\d+\.)\s+(?:\[( |x|X)\]\s+)?(.*)$/.exec(line);
    if (li) {
      const mark = li[1] === undefined ? "•" : li[1].trim() ? "☑" : "☐";
      out.push(
        <p key={i} className="flex gap-1.5 pl-1">
          <span className="text-[var(--accent)]">{mark}</span>
          <span>{inline(li[2], i)}</span>
        </p>,
      );
      return;
    }
    if (line.startsWith(">")) {
      out.push(<p key={i} className="border-l-2 border-[var(--accent)]/60 pl-2 text-zinc-400 italic">{inline(line.replace(/^>\s?/, ""), i)}</p>);
      return;
    }
    if (/^\|/.test(line)) return; // tableaux : trop larges pour l'aperçu
    out.push(<p key={i}>{inline(line, i)}</p>);
  });
  return out;
}

/** Carte flottante : aperçu d'une fiche liée, affichée au survol d'un [[lien]]. */
export function LinkPreviewCard({
  note,
  missing,
  x,
  y,
  onEnter,
  onLeave,
}: {
  note: NotePreview | null;
  missing: string | null;
  x: number;
  y: number;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const body = useMemo(() => (note ? renderPreview(note.content) : []), [note]);
  // Reste dans la fenêtre
  const left = Math.max(12, Math.min(x, window.innerWidth - 392));
  const below = y + 300 < window.innerHeight;
  return (
    <div
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="brain-panel anim-pop-soft fixed z-50 w-[380px] overflow-hidden"
      style={{
        ...(below ? { left, top: y + 8 } : { left, bottom: window.innerHeight - y + 26 }),
        background: "linear-gradient(var(--ui-panel), var(--ui-panel)) var(--ui-bg)", // opaque même avec un thème translucide
      }}
    >
      {note ? (
        <>
          <div className="border-b border-white/[0.06] px-4 py-2.5">
            <p className="truncate text-[13px] font-semibold text-white">{note.name}</p>
            <p className="truncate text-[10.5px] text-zinc-500">{note.relPath}</p>
          </div>
          <div className="relative max-h-64 space-y-0.5 overflow-hidden px-4 py-2.5 text-[12px] leading-relaxed text-zinc-300">
            {body.length ? body : <p className="text-zinc-500 italic">Fiche vide.</p>}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#0d0d10] to-transparent" />
          </div>
          <p className="border-t border-white/[0.06] px-4 py-1.5 text-[10px] text-zinc-500">Clic sur le lien : ouvrir · Alt+clic : modifier</p>
        </>
      ) : (
        <p className="px-4 py-3 text-[12px] text-amber-200">« {missing} » n'existe pas encore — clic pour la créer.</p>
      )}
    </div>
  );
}
