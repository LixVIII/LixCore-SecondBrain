import type { Heading } from "../lib/noteStats";

interface OutlineProps {
  headings: Heading[];
  /** Ligne du curseur : le titre de la section en cours est mis en avant. */
  cursorLine: number;
  onJump: (line: number) => void;
}

/** Plan de la fiche (table des matières) : un clic amène au titre. */
export function Outline({ headings, cursorLine, onJump }: OutlineProps) {
  const minLevel = headings.reduce((m, h) => Math.min(m, h.level), 6);
  let current = -1;
  for (let i = 0; i < headings.length; i++) if (headings[i].line <= cursorLine) current = i;

  if (headings.length === 0) {
    return (
      <div className="fx-empty-mini">
        <span className="fx-empty-mini-icon">☰</span>
        <p>Pas encore de titres.</p>
        <p className="text-zinc-600">
          Commence une ligne par <kbd>#</kbd> ou tape <kbd>/</kbd> › Titre pour structurer la fiche.
        </p>
      </div>
    );
  }

  return (
    <nav className="fx-outline" aria-label="Plan de la fiche">
      {headings.map((h, i) => (
        <button
          key={`${h.line}-${h.text}`}
          onClick={() => onJump(h.line)}
          title={`Ligne ${h.line}`}
          className={`fx-outline-item ${i === current ? "is-current" : ""}`}
          style={{ paddingLeft: 10 + (h.level - minLevel) * 14 }}
        >
          <span className={`fx-outline-dot lvl-${Math.min(3, h.level - minLevel + 1)}`} />
          <span className="truncate">{h.text || "Sans titre"}</span>
        </button>
      ))}
    </nav>
  );
}
