import "../App.css";
import "../fiches.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { DEFAULT_VAULT, joinPath } from "../lib/vault";

/**
 * Capture rapide (Ctrl+Alt+N, même app en arrière-plan) : une idée tapée ici est
 * ajoutée à la fin de `Inbox.md`, à la racine du vault. Ctrl+Entrée l'ajoute comme tâche.
 */
export const INBOX = "Inbox.md";

const stamp = () =>
  new Date().toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export async function appendToInbox(text: string, asTask: boolean) {
  const vault = localStorage.getItem("secondBrain.vaultPath") ?? DEFAULT_VAULT;
  const path = joinPath(vault, INBOX);
  const lines = text.trim().split("\n");
  const first = `${asTask ? "- [ ] " : "- "}${lines[0]} _(${stamp()})_`;
  const rest = lines.slice(1).map((l) => `  ${l}`);
  const entry = [first, ...rest].join("\n");
  const before = (await exists(path)) ? await readTextFile(path) : "# Inbox\n\nIdées capturées au vol (Ctrl+Alt+N).\n";
  await writeTextFile(path, `${before.replace(/\s*$/, "")}\n${entry}\n`);
}

const hide = () => void invoke("hide_capture").catch(() => getCurrentWindow().hide());

export function CaptureApp() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  // À chaque ouverture : champ vide et prêt à écrire
  useEffect(() => {
    const w = getCurrentWindow();
    const un = w.listen("capture-open", () => {
      setStatus(null);
      window.setTimeout(() => ref.current?.focus(), 30);
    });
    const blur = w.onFocusChanged(({ payload }) => {
      if (!payload && !busy) hide(); // clic ailleurs : la fenêtre se range
    });
    ref.current?.focus();
    return () => {
      void un.then((f) => f());
      void blur.then((f) => f());
    };
  }, [busy]);

  const save = useCallback(
    async (asTask: boolean) => {
      if (!text.trim() || busy) return;
      setBusy(true);
      try {
        await appendToInbox(text, asTask);
        setText("");
        setStatus({ kind: "ok", msg: asTask ? "Tâche ajoutée à l'Inbox ✓" : "Ajouté à l'Inbox ✓" });
        window.setTimeout(hide, 500);
      } catch (e) {
        setStatus({ kind: "error", msg: `Impossible d'écrire dans l'Inbox : ${String(e)}` });
      } finally {
        setBusy(false);
      }
    },
    [text, busy],
  );

  return (
    <div className="capture-shell" data-tauri-drag-region>
      <div className="capture-head" data-tauri-drag-region>
        <span className="titlebar-logo" aria-hidden />
        <span data-tauri-drag-region>Capture rapide</span>
        <span className="capture-dest" data-tauri-drag-region>→ {INBOX}</span>
      </div>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") hide();
          else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void save(e.ctrlKey || e.metaKey);
          }
        }}
        placeholder="Une idée, un lien, une tâche…"
        className="capture-input"
        spellCheck
      />
      <div className="capture-foot">
        {status ? (
          <span className={status.kind === "ok" ? "text-emerald-400" : "text-red-400"}>{status.msg}</span>
        ) : (
          <span>
            <kbd className="fx-kbd">Entrée</kbd> ajouter · <kbd className="fx-kbd">Ctrl Entrée</kbd> tâche ·{" "}
            <kbd className="fx-kbd">Maj Entrée</kbd> ligne · <kbd className="fx-kbd">Échap</kbd> fermer
          </span>
        )}
      </div>
    </div>
  );
}
