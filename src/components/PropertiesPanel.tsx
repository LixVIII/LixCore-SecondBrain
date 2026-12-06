import { memo, useMemo, useState, type KeyboardEvent } from "react";
import { parseProperties, setProperties, type Property } from "../lib/properties";

/**
 * Propriétés de la fiche (frontmatter) en champs éditables, façon Notion.
 * Une valeur est enregistrée en quittant le champ (ou Entrée) : pas de réécriture à chaque frappe.
 */
interface Props {
  content: string;
  onChange: (content: string) => void;
  readOnly?: boolean;
}

const LIST_KEYS = new Set(["tags", "tag", "aliases", "alias", "cssclasses"]);

function ValueField({ value, onCommit, readOnly }: { value: string; onCommit: (v: string) => void; readOnly?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <input
      className="fx-prop-input"
      value={draft ?? value}
      readOnly={readOnly}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      placeholder="vide"
    />
  );
}

function ListField({ items, onCommit, readOnly }: { items: string[]; onCommit: (v: string[]) => void; readOnly?: boolean }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim().replace(/^#/, "");
    if (v && !items.includes(v)) onCommit([...items, v]);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && items.length) onCommit(items.slice(0, -1));
  };
  return (
    <div className="fx-prop-chips">
      {items.map((it) => (
        <span key={it} className="fx-prop-chip">
          {it}
          {!readOnly && (
            <button title="Retirer" onClick={() => onCommit(items.filter((x) => x !== it))}>
              ×
            </button>
          )}
        </span>
      ))}
      {!readOnly && (
        <input className="fx-prop-input is-inline" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder="ajouter…" />
      )}
    </div>
  );
}

export const PropertiesPanel = memo(function PropertiesPanel({ content, onChange, readOnly }: Props) {
  const props = useMemo(() => parseProperties(content), [content]);
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState("");

  const write = (next: Property[]) => onChange(setProperties(content, next));
  const update = (i: number, value: Property["value"]) => write(props.map((p, j) => (j === i ? { key: p.key, value } : p)));
  const remove = (i: number) => write(props.filter((_, j) => j !== i));
  const addKey = () => {
    const key = newKey.trim().replace(/:$/, "");
    setNewKey("");
    setAdding(false);
    if (!key || props.some((p) => p.key === key) || !/^[A-Za-z0-9_\-À-ÿ. ]+$/.test(key)) return;
    write([...props, { key, value: LIST_KEYS.has(key.toLowerCase()) ? [] : "" }]);
  };

  if (props.length === 0 && !adding) {
    if (readOnly) return null;
    return (
      <div className="fx-props is-empty">
        <button className="fx-prop-add" onClick={() => setAdding(true)}>
          + Ajouter une propriété
        </button>
      </div>
    );
  }

  return (
    <div className="fx-props">
      <button className="fx-props-toggle" onClick={() => setOpen((o) => !o)}>
        {open ? "▾" : "▸"} Propriétés <span>{props.length}</span>
      </button>
      {open && (
        <div className="fx-props-grid">
          {props.map((p, i) => (
            <div key={p.key} className="fx-prop-row">
              <span className="fx-prop-key" title={p.key}>
                {p.key}
              </span>
              <div className="fx-prop-val">
                {p.raw !== undefined ? (
                  <span className="fx-prop-raw" title="Valeur complexe : modifie-la dans le YAML (clic sur la pastille YAML)">
                    {p.raw.split("\n").slice(1).join(" ").trim() || String(p.value)}
                  </span>
                ) : Array.isArray(p.value) ? (
                  <ListField items={p.value} onCommit={(v) => update(i, v)} readOnly={readOnly} />
                ) : (
                  <ValueField value={p.value} onCommit={(v) => update(i, v)} readOnly={readOnly} />
                )}
              </div>
              {!readOnly && (
                <button className="fx-prop-del" title="Supprimer la propriété" onClick={() => remove(i)}>
                  ×
                </button>
              )}
            </div>
          ))}
          {!readOnly &&
            (adding ? (
              <div className="fx-prop-row">
                <input
                  autoFocus
                  className="fx-prop-input"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  onBlur={addKey}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addKey();
                    if (e.key === "Escape") {
                      setNewKey("");
                      setAdding(false);
                    }
                  }}
                  placeholder="nom (ex. status, tags, projet)"
                />
              </div>
            ) : (
              <button className="fx-prop-add" onClick={() => setAdding(true)}>
                + Ajouter une propriété
              </button>
            ))}
        </div>
      )}
    </div>
  );
});
