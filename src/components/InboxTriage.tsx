import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { INBOX } from "../capture/CaptureApp";
import { isoDay } from "../lib/tasks";
import { joinPath } from "../lib/vault";

/**
 * Tri de l'Inbox, une idée à la fois : en faire une fiche, une tâche du jour, une ligne du
 * journal, l'archiver ou la passer. Rien n'est jamais effacé : les idées archivées partent
 * dans « Inbox - archives.md ».
 */
interface Entry {
  /** Lignes exactes dans Inbox.md (pour la retirer telle quelle). */
  raw: string;
  text: string;
  task: boolean;
  stamp: string;
}

const ARCHIVE = "Inbox - archives.md";
const IDEAS_DIR = "Idées";

export function parseInbox(content: string): Entry[] {
  const lines = content.split("\n");
  const out: Entry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!/^- /.test(l)) continue;
    const block = [l];
    while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1])) block.push(lines[++i]);
    const first = l.replace(/^- (\[[ xX]\] )?/, "");
    const stamp = first.match(/_\(([^)]*)\)_\s*$/)?.[1] ?? "";
    const text = [first.replace(/\s*_\([^)]*\)_\s*$/, ""), ...block.slice(1).map((b) => b.trim())].join("\n").trim();
    out.push({ raw: block.join("\n"), text, task: /^- \[[ xX]\]/.test(l), stamp });
  }
  return out;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

async function appendTo(path: string, header: string, line: string) {
  const before = (await exists(path)) ? await readTextFile(path) : header;
  await writeTextFile(path, `${before.replace(/\s*$/, "")}\n${line}\n`);
}

/** Note du jour (créée avec le même petit modèle que le bouton Journal si elle n'existe pas). */
async function dailyPath(vault: string) {
  const dir = joinPath(vault, "Journal");
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  const day = isoDay();
  const path = joinPath(dir, `${day}.md`);
  if (!(await exists(path))) {
    const title = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    await writeTextFile(path, `---\ntype: journal\ndate: ${day}\n---\n# ${title}\n\n`);
  }
  return path;
}

interface Props {
  vault: string;
  onClose: () => void;
  onOpenNote: (path: string) => void;
}

export function InboxTriage({ vault, onClose, onOpenNote }: Props) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [i, setI] = useState(0);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [flash, setFlash] = useState("");
  const [lastNote, setLastNote] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const inboxPath = joinPath(vault, INBOX);

  const load = useCallback(async () => {
    try {
      setEntries(parseInbox(await readTextFile(inboxPath)));
    } catch {
      setEntries([]);
    }
  }, [inboxPath]);
  useEffect(() => {
    void load();
  }, [load]);

  const cur = entries?.[i] ?? null;
  useEffect(() => {
    setTitle(cur ? safeName(cur.text.split("\n")[0]).slice(0, 60) : "");
  }, [cur]);

  /** Retire l'idée de l'Inbox (relue juste avant : jamais d'écrasement d'une idée ajoutée entre-temps). */
  const removeFromInbox = async (e: Entry) => {
    const content = await readTextFile(inboxPath);
    const idx = content.indexOf(e.raw);
    if (idx < 0) return;
    const after = content.slice(idx + e.raw.length).replace(/^\r?\n/, "");
    await writeTextFile(inboxPath, content.slice(0, idx) + after);
  };

  const next = (removed: boolean) => {
    setEntries((list) => {
      if (!list) return list;
      if (!removed) return list;
      return list.filter((_, k) => k !== i);
    });
    if (!removed) setI((k) => k + 1);
  };

  const act = async (what: "note" | "task" | "journal" | "archive" | "skip") => {
    if (!cur || busy) return;
    if (what === "skip") return next(false);
    setBusy(true);
    try {
      if (what === "note") {
        const dir = joinPath(vault, IDEAS_DIR);
        if (!(await exists(dir))) await mkdir(dir, { recursive: true });
        const base = safeName(title) || "Idée";
        let path = joinPath(dir, `${base}.md`);
        for (let n = 2; await exists(path); n++) path = joinPath(dir, `${base} ${n}.md`);
        const body = cur.text.split("\n").slice(cur.text.split("\n")[0].trim() === title.trim() ? 1 : 0).join("\n").trim();
        await writeTextFile(path, `# ${base}\n\n${body || cur.text}\n\n> Idée capturée${cur.stamp ? ` le ${cur.stamp}` : ""}, triée depuis l'Inbox.\n`);
        setLastNote(path);
        setFlash(`Fiche créée dans ${IDEAS_DIR}/`);
      } else if (what === "task" || what === "journal") {
        const path = await dailyPath(vault);
        const one = cur.text.replace(/\n+/g, " — ");
        await appendTo(path, "", what === "task" ? `- [ ] ${one}` : `- ${one}`);
        setFlash(what === "task" ? "Tâche ajoutée à la note du jour" : "Ajouté au journal du jour");
      } else {
        await appendTo(joinPath(vault, ARCHIVE), "# Inbox — archives\n\nIdées triées et rangées (rien n'est effacé).\n", cur.raw);
        setFlash("Archivée");
      }
      await removeFromInbox(cur);
      setDone((d) => d + 1);
      next(true);
    } catch (e) {
      setFlash(`Impossible : ${String(e)}`);
    } finally {
      setBusy(false);
      window.setTimeout(() => setFlash(""), 1800);
    }
  };

  // Raccourcis : F T J A → / Échap (hors saisie du titre, sauf Entrée = fiche)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      const typing = (e.target as HTMLElement).closest("input, textarea");
      if (typing) {
        if (e.key === "Enter") {
          e.preventDefault();
          void act("note");
        }
        return;
      }
      const k = e.key.toLowerCase();
      const map: Record<string, "note" | "task" | "journal" | "archive" | "skip"> = { f: "note", t: "task", j: "journal", a: "archive", arrowright: "skip", s: "skip" };
      if (map[k]) {
        e.preventDefault();
        void act(map[k]);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const total = (entries?.length ?? 0) + done;
  const position = Math.min(total, done + i + 1);

  return createPortal(
    <div className="tri-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="tri anim-menu">
        <header className="tri-head">
          <b>Trier l'Inbox</b>
          {entries && entries.length > 0 && cur && (
            <span className="tri-count">
              {position} / {total}
            </span>
          )}
          <button className="tri-x" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>
        {entries && total > 0 && (
          <div className="tri-progress">
            <span style={{ width: `${(done / Math.max(1, total)) * 100}%` }} />
          </div>
        )}

        {entries === null ? (
          <p className="tri-empty">Lecture de l'Inbox…</p>
        ) : !cur ? (
          <div className="tri-done">
            <span>🎉</span>
            <b>{done > 0 ? "Inbox triée !" : entries.length ? "Fin de la liste" : "Inbox vide"}</b>
            <p>{done > 0 ? `${done} idée${done > 1 ? "s" : ""} rangée${done > 1 ? "s" : ""}. Rien n'a été effacé : les archives sont dans « ${ARCHIVE} ».` : "Rien à trier pour l'instant."}</p>
            <div className="tri-done-actions">
              {lastNote && (
                <button
                  onClick={() => {
                    onOpenNote(lastNote);
                    onClose();
                  }}
                >
                  Ouvrir la dernière fiche créée
                </button>
              )}
              {entries.length > 0 && i >= entries.length && <button onClick={() => setI(0)}>Revoir les idées passées</button>}
              <button className="is-main" onClick={onClose}>
                Terminer
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="tri-card" key={cur.raw}>
              <span className="tri-kind">{cur.task ? "Tâche" : "Idée"}{cur.stamp && ` · ${cur.stamp}`}</span>
              <p className="tri-text">{cur.text}</p>
            </div>
            <label className="tri-title">
              <span>Titre de la fiche</span>
              <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre si tu en fais une fiche" />
            </label>
            <div className="tri-actions">
              <button className="is-note" disabled={busy} onClick={() => void act("note")}>
                <kbd>F</kbd> Fiche
                <i>dans {IDEAS_DIR}/</i>
              </button>
              <button disabled={busy} onClick={() => void act("task")}>
                <kbd>T</kbd> Tâche
                <i>note du jour</i>
              </button>
              <button disabled={busy} onClick={() => void act("journal")}>
                <kbd>J</kbd> Journal
                <i>note du jour</i>
              </button>
              <button disabled={busy} onClick={() => void act("archive")}>
                <kbd>A</kbd> Archiver
                <i>garde une trace</i>
              </button>
              <button className="is-skip" disabled={busy} onClick={() => void act("skip")}>
                <kbd>→</kbd> Passer
              </button>
            </div>
          </>
        )}
        {flash && <div className="tri-flash">{flash}</div>}
      </div>
    </div>,
    document.body,
  );
}
