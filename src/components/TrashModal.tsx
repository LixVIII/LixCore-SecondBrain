import { useCallback, useEffect, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { deleteForever, listTrash, RETENTION_DAYS, restoreFromTrash, type TrashEntry } from "../lib/trash";
import { FileIcon, FolderIcon, TrashIcon } from "./icons";

interface TrashModalProps {
  vault: string;
  onClose: () => void;
  /** Appelé après une restauration (pour recharger l'arborescence). */
  onRestored: (path: string) => void;
  onError: (message: string) => void;
}

const when = (ms: number) =>
  new Date(ms).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function TrashModal({ vault, onClose, onRestored, onError }: TrashModalProps) {
  const [entries, setEntries] = useState<TrashEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setEntries(await listTrash(vault));
    } catch (e) {
      onError(`Corbeille illisible : ${String(e)}`);
      setEntries([]);
    }
  }, [vault, onError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const restore = async (e: TrashEntry) => {
    setBusy(e.id);
    try {
      onRestored(await restoreFromTrash(vault, e));
    } catch (err) {
      onError(`Restauration impossible : ${String(err)}`);
    }
    setBusy(null);
    await reload();
  };

  const destroy = async (e: TrashEntry) => {
    const ok = await ask(`Supprimer « ${e.name} » définitivement ?\nCette action est irréversible.`, {
      title: "Supprimer définitivement",
      kind: "warning",
      okLabel: "Supprimer",
      cancelLabel: "Annuler",
    });
    if (!ok) return;
    setBusy(e.id);
    try {
      await deleteForever(e);
    } catch (err) {
      onError(String(err));
    }
    setBusy(null);
    await reload();
  };

  const emptyAll = async () => {
    if (!entries?.length) return;
    const ok = await ask(`Vider la corbeille ?\n${entries.length} élément(s) seront supprimés définitivement.`, {
      title: "Vider la corbeille",
      kind: "warning",
      okLabel: "Vider",
      cancelLabel: "Annuler",
    });
    if (!ok) return;
    for (const e of entries) {
      try {
        await deleteForever(e);
      } catch (err) {
        onError(String(err));
      }
    }
    await reload();
  };

  return (
    <div
      className="anim-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="anim-fade-up flex max-h-[75vh] w-[34rem] flex-col rounded-xl border border-white/10 bg-zinc-900/95 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.8)]">
        <header className="flex items-center justify-between border-b border-white/5 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <TrashIcon size={16} /> Corbeille
            </h2>
            <p className="text-xs text-zinc-500">Les éléments sont gardés {RETENTION_DAYS} jours, puis supprimés définitivement.</p>
          </div>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-200" title="Fermer">
            ✕
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {entries === null && <p className="p-4 text-sm text-zinc-500">Chargement…</p>}
          {entries?.length === 0 && (
            <p className="p-8 text-center text-sm text-zinc-500">La corbeille est vide. ✨</p>
          )}
          {entries?.map((e) => (
            <div
              key={e.id}
              className="group flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-white/5"
            >
              {e.isDir ? (
                <FolderIcon size={16} className="shrink-0 text-zinc-400" />
              ) : (
                <FileIcon size={16} className="shrink-0 text-zinc-500" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-zinc-200">{e.name.replace(/\.md$/i, "")}</p>
                <p className="truncate text-[11px] text-zinc-500">
                  {e.originalRel} · supprimé le {when(e.deletedAt)} ·{" "}
                  <span className={e.daysLeft <= 3 ? "text-amber-400" : ""}>
                    {e.daysLeft} j restant{e.daysLeft > 1 ? "s" : ""}
                  </span>
                </p>
              </div>
              <button
                disabled={busy !== null}
                onClick={() => void restore(e)}
                className="rounded-md bg-[var(--accent)]/20 px-2.5 py-1 text-xs text-[var(--accent)] transition hover:bg-[var(--accent)]/35 disabled:opacity-40"
              >
                Restaurer
              </button>
              <button
                disabled={busy !== null}
                onClick={() => void destroy(e)}
                title="Supprimer définitivement"
                className="rounded-md px-1.5 py-1 text-zinc-500 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-40"
              >
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
        </div>

        <footer className="flex justify-between border-t border-white/5 px-5 py-3">
          <button
            onClick={() => void emptyAll()}
            disabled={!entries?.length}
            className="text-xs text-red-300/80 transition hover:text-red-200 disabled:opacity-30"
          >
            Vider la corbeille
          </button>
          <button
            onClick={onClose}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Fermer
          </button>
        </footer>
      </div>
    </div>
  );
}
