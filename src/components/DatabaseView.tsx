import { useEffect, useMemo, useState, type DragEvent } from "react";
import type { NoteEntry } from "../hooks/useVaultIndex";
import { parseProperties, propText, type PropValue } from "../lib/properties";

/**
 * Vues « base de données » façon Notion : les fiches d'un dossier en tableau (colonnes =
 * propriétés, tri, édition) ou en Kanban groupé par une propriété (glisser une carte = la modifier).
 */
interface Props {
  notes: NoteEntry[];
  /** Dossier de départ (relatif au vault, "" = racine). */
  initialFolder: string;
  onOpen: (path: string) => void;
  onUpdate: (path: string, key: string, value: PropValue | null) => Promise<void>;
  onClose: () => void;
}

interface Row {
  note: NoteEntry;
  props: Record<string, PropValue>;
}

const EMPTY = "(vide)";
const folderOf = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

export function DatabaseView({ notes, initialFolder, onOpen, onUpdate, onClose }: Props) {
  const [folder, setFolder] = useState(initialFolder);
  const [deep, setDeep] = useState(true);
  const [mode, setMode] = useState<"table" | "kanban">("table");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "__name", dir: 1 });
  const [groupBy, setGroupBy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ path: string; key: string; value: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !editing && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, editing]);

  const folders = useMemo(() => [...new Set(notes.map((n) => folderOf(n.relPath)))].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr")), [notes]);

  const rows = useMemo<Row[]>(() => {
    const q = filter.trim().toLowerCase();
    return notes
      .filter((n) => {
        const f = folderOf(n.relPath);
        const inFolder = folder === "" ? deep || f === "" : f === folder || (deep && f.startsWith(folder + "/"));
        return inFolder && (!q || n.name.toLowerCase().includes(q) || n.content.toLowerCase().includes(q));
      })
      .slice(0, 2000)
      .map((note) => ({ note, props: Object.fromEntries(parseProperties(note.content).map((p) => [p.key, p.value])) }));
  }, [notes, folder, deep, filter]);

  // Colonnes : propriétés les plus fréquentes du dossier
  const columns = useMemo(() => {
    const freq = new Map<string, number>();
    for (const r of rows) for (const k of Object.keys(r.props)) freq.set(k, (freq.get(k) ?? 0) + 1);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k]) => k);
  }, [rows]);

  const groupKey = groupBy ?? (columns.includes("status") ? "status" : columns[0] ?? "status");

  const sorted = useMemo(() => {
    const val = (r: Row) =>
      sort.key === "__name" ? r.note.name.toLowerCase() : sort.key === "__mtime" ? String(r.note.mtime ?? 0).padStart(15, "0") : propText(r.props[sort.key]).toLowerCase();
    return [...rows].sort((a, b) => val(a).localeCompare(val(b), "fr", { numeric: true }) * sort.dir);
  }, [rows, sort]);

  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of sorted) {
      const v = r.props[groupKey];
      const keys = Array.isArray(v) ? (v.length ? v : [EMPTY]) : [v ? String(v) : EMPTY];
      for (const k of keys.slice(0, 1)) m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()].sort((a, b) => (a[0] === EMPTY ? 1 : b[0] === EMPTY ? -1 : a[0].localeCompare(b[0], "fr")));
  }, [sorted, groupKey]);

  const head = (key: string, label: string) => (
    <th key={key} onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))} title="Trier">
      {label} {sort.key === key ? (sort.dir === 1 ? "↑" : "↓") : ""}
    </th>
  );

  const commitEdit = async () => {
    if (!editing) return;
    const { path, key, value } = editing;
    setEditing(null);
    const row = rows.find((r) => r.note.path === path);
    const before = row?.props[key];
    const next: PropValue | null = value.trim() === "" ? null : Array.isArray(before) ? value.split(",").map((s) => s.trim()).filter(Boolean) : value;
    if (propText(before) !== (Array.isArray(next) ? next.join(", ") : next ?? "")) await onUpdate(path, key, next);
  };

  const drop = async (e: DragEvent, value: string) => {
    e.preventDefault();
    const path = dragging;
    setDragging(null);
    if (!path) return;
    const row = rows.find((r) => r.note.path === path);
    const cur = propText(row?.props[groupKey]) || EMPTY;
    if (cur === value) return;
    await onUpdate(path, groupKey, value === EMPTY ? null : value);
  };

  return (
    <div className="fx-db-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fx-db anim-fade-up">
        <header className="fx-db-head">
          <div className="fx-seg">
            <button className={`fx-seg-btn ${mode === "table" ? "is-active" : ""}`} onClick={() => setMode("table")}>
              ▦ Tableau
            </button>
            <button className={`fx-seg-btn ${mode === "kanban" ? "is-active" : ""}`} onClick={() => setMode("kanban")}>
              ▥ Kanban
            </button>
          </div>
          <select className="fx-select max-w-72" value={folder} onChange={(e) => setFolder(e.target.value)} title="Dossier affiché">
            <option value="">Tout le vault</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-zinc-400">
            <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> sous-dossiers
          </label>
          {mode === "kanban" && (
            <select className="fx-select" value={groupKey} onChange={(e) => setGroupBy(e.target.value)} title="Colonnes du Kanban">
              {[...new Set([groupKey, "status", ...columns])].map((k) => (
                <option key={k} value={k}>
                  par « {k} »
                </option>
              ))}
            </select>
          )}
          <input className="fx-db-filter" placeholder="Filtrer…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <span className="text-xs text-zinc-500">{rows.length} fiche{rows.length > 1 ? "s" : ""}</span>
          <button className="fx-icon-btn ml-auto" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>

        {mode === "table" ? (
          <div className="fx-db-scroll">
            <table className="fx-db-table">
              <thead>
                <tr>
                  {head("__name", "Nom")}
                  {columns.map((c) => head(c, c))}
                  {head("__mtime", "Modifiée")}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.note.path}>
                    <td>
                      <button className="fx-db-name" onClick={() => onOpen(r.note.path)} title={r.note.relPath}>
                        {r.note.name}
                      </button>
                    </td>
                    {columns.map((c) => {
                      const isEdit = editing?.path === r.note.path && editing.key === c;
                      return (
                        <td key={c} onDoubleClick={() => setEditing({ path: r.note.path, key: c, value: propText(r.props[c]) })} title="Double-clic pour modifier">
                          {isEdit ? (
                            <input
                              autoFocus
                              className="fx-prop-input"
                              value={editing.value}
                              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                              onBlur={() => void commitEdit()}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void commitEdit();
                                if (e.key === "Escape") setEditing(null);
                              }}
                            />
                          ) : Array.isArray(r.props[c]) ? (
                            <span className="fx-prop-chips">
                              {(r.props[c] as string[]).slice(0, 4).map((v) => (
                                <span key={v} className="fx-prop-chip is-static">
                                  {v}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="text-zinc-300">{propText(r.props[c])}</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="text-zinc-500">{r.note.mtime ? new Date(r.note.mtime).toLocaleDateString("fr-FR") : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">Aucune fiche ici.</p>}
          </div>
        ) : (
          <div className="fx-kanban">
            {groups.map(([value, items]) => (
              <div key={value} className="fx-kanban-col" onDragOver={(e) => e.preventDefault()} onDrop={(e) => void drop(e, value)}>
                <h3>
                  {value} <span>{items.length}</span>
                </h3>
                <div className="fx-kanban-cards">
                  {items.slice(0, 200).map((r) => (
                    <button
                      key={r.note.path}
                      draggable
                      onDragStart={() => setDragging(r.note.path)}
                      onDragEnd={() => setDragging(null)}
                      onClick={() => onOpen(r.note.path)}
                      className={`fx-kanban-card ${dragging === r.note.path ? "is-dragging" : ""}`}
                      title={r.note.relPath}
                    >
                      <span className="font-medium text-zinc-100">{r.note.name}</span>
                      {Array.isArray(r.props.tags) && r.props.tags.length > 0 && (
                        <span className="fx-prop-chips mt-1">
                          {r.props.tags.slice(0, 3).map((t) => (
                            <span key={t} className="fx-prop-chip is-static">
                              {t}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="fx-hint self-end">Glisse une carte dans une autre colonne pour changer sa propriété « {groupKey} ».</p>
          </div>
        )}
      </div>
    </div>
  );
}
