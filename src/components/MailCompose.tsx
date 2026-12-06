import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { MailAccount, MailFolder, Outgoing } from "../lib/mail";

/**
 * Rédaction d'un mail (nouveau, réponse, réponse à tous, transfert) dans la colonne de lecture.
 * Brouillon sauvegardé en continu (nouveaux messages), Ctrl+Entrée pour envoyer.
 */
export interface ComposeDraft {
  mode: "new" | "reply" | "replyAll" | "forward";
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  in_reply_to?: string;
  references?: string;
  /** Pièces jointes reprises d'un mail transféré. */
  forwarded: { name: string; size: number; folder: MailFolder; uid: number; index: number }[];
  /** Fichiers choisis sur le PC. */
  files: string[];
}

const DRAFT_KEY = "secondBrain.mailDraft";
export function loadDraft(): ComposeDraft | null {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
  } catch {
    return null;
  }
}
export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* rien */
  }
}

const TITLES: Record<ComposeDraft["mode"], string> = { new: "Nouveau message", reply: "Répondre", replyAll: "Répondre à tous", forward: "Transférer" };
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);

interface Props {
  accounts: MailAccount[];
  initial: ComposeDraft;
  /** Adresses déjà vues (suggestions). */
  known: string[];
  onSend: (mail: Outgoing, draft: ComposeDraft) => void;
  onClose: () => void;
}

export function MailCompose({ accounts, initial, known, onSend, onClose }: Props) {
  const [d, setD] = useState<ComposeDraft>(initial);
  const [showCc, setShowCc] = useState(!!(initial.cc || initial.bcc));
  const [err, setErr] = useState("");
  const body = useRef<HTMLTextAreaElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<ComposeDraft>) => setD((x) => ({ ...x, ...p }));

  // Focus : destinataire pour un nouveau mail / transfert, texte (en haut) pour une réponse
  useEffect(() => {
    if (initial.mode === "reply" || initial.mode === "replyAll") {
      body.current?.focus();
      body.current?.setSelectionRange(0, 0);
    } else toRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Brouillon : sauvegardé en continu pour les nouveaux messages
  useEffect(() => {
    if (d.mode !== "new") return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
      } catch {
        /* rien */
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [d]);

  const attach = async () => {
    const picked = await openDialog({ multiple: true, title: "Joindre des fichiers" }).catch(() => null);
    const list = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (list.length) set({ files: [...d.files, ...list.filter((p) => !d.files.includes(p))] });
  };

  const send = () => {
    setErr("");
    if (!(d.to + d.cc + d.bcc).trim()) return setErr("Ajoute au moins un destinataire.");
    if (!d.subject.trim() && !window.confirm("Envoyer sans objet ?")) return;
    onSend(
      {
        account: d.account,
        to: d.to,
        cc: d.cc,
        bcc: d.bcc,
        subject: d.subject,
        text: d.text,
        in_reply_to: d.in_reply_to ?? null,
        references: d.references ?? null,
        attachments: [...d.files.map((path) => ({ path })), ...d.forwarded.map((f) => ({ forward: [f.folder, f.uid, f.index] as [MailFolder, number, number] }))],
      },
      d,
    );
  };

  return (
    <div
      className="mc"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          send();
        }
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="mc-head">
        <b>{TITLES[d.mode]}</b>
        {d.mode === "new" && <span className="mc-saved">Brouillon enregistré automatiquement</span>}
        <button className="mc-x" onClick={onClose} title="Fermer (Échap)">
          ✕
        </button>
      </div>

      <div className="mc-fields">
        {accounts.length > 1 && (
          <label className="mc-row">
            <span>De</span>
            <select value={d.account} onChange={(e) => set({ account: e.target.value })}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} &lt;{a.email}&gt;
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="mc-row">
          <span>À</span>
          <input ref={toRef} list="mc-known" value={d.to} onChange={(e) => set({ to: e.target.value })} placeholder="adresse@exemple.fr, autre@exemple.fr" />
          {!showCc && (
            <button className="mc-cc" onClick={() => setShowCc(true)}>
              Cc / Cci
            </button>
          )}
        </label>
        {showCc && (
          <>
            <label className="mc-row">
              <span>Cc</span>
              <input list="mc-known" value={d.cc} onChange={(e) => set({ cc: e.target.value })} />
            </label>
            <label className="mc-row">
              <span>Cci</span>
              <input list="mc-known" value={d.bcc} onChange={(e) => set({ bcc: e.target.value })} placeholder="Copie cachée" />
            </label>
          </>
        )}
        <label className="mc-row">
          <span>Objet</span>
          <input className="mc-subject" value={d.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="Objet" />
        </label>
        <datalist id="mc-known">
          {known.slice(0, 300).map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      </div>

      <textarea ref={body} className="mc-body" value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder="Écris ton message…" spellCheck />

      {(d.files.length > 0 || d.forwarded.length > 0) && (
        <div className="mc-atts">
          {d.files.map((p) => (
            <span key={p} className="mc-att">
              📎 {p.split(/[\\/]/).pop()}
              <button onClick={() => set({ files: d.files.filter((x) => x !== p) })} title="Retirer">
                ✕
              </button>
            </span>
          ))}
          {d.forwarded.map((f) => (
            <span key={`${f.uid}:${f.index}`} className="mc-att">
              📎 {f.name} <i>{size(f.size)}</i>
              <button onClick={() => set({ forwarded: d.forwarded.filter((x) => x !== f) })} title="Retirer">
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {err && <p className="mc-err">{err}</p>}
      <div className="mc-foot">
        <button className="mc-send" onClick={send} title="Envoyer (Ctrl+Entrée)">
          Envoyer <kbd>Ctrl ↵</kbd>
        </button>
        <button className="mc-btn" onClick={() => void attach()}>
          📎 Joindre
        </button>
        <span className="flex-1" />
        <button
          className="mc-btn is-danger"
          onClick={() => {
            if (d.mode === "new") clearDraft();
            onClose();
          }}
          title={d.mode === "new" ? "Supprimer le brouillon" : "Abandonner"}
        >
          {d.mode === "new" ? "Supprimer le brouillon" : "Abandonner"}
        </button>
      </div>
    </div>
  );
}
