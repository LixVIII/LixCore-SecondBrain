import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ACCOUNT_COLORS,
  avatarColor,
  dateGroup,
  getMailImages,
  initials,
  MAIL_FOLDERS,
  mailApi,
  mailDate,
  saveMailAsNote,
  htmlToText,
  type Outgoing,
  setMailImages,
  takePendingMail,
  cachedMail,
  forgetMail,
  getMail,
  prefetchMails,
  type MailAccount,
  type MailFolder,
  type MailMessage,
  type MailSummary,
} from "../lib/mail";
import { LineIcon } from "./LineIcons";
import { clearDraft, loadDraft, MailCompose, type ComposeDraft } from "./MailCompose";

/**
 * Onglet Mails : boîte unifiée de tes comptes Gmail (ou un seul compte), dossiers Gmail,
 * aperçu du texte, lecture complète avec images, pièces jointes téléchargeables.
 * Sécurité : le HTML des mails s'affiche dans un cadre sans aucun script ; les liens s'ouvrent
 * dans le navigateur. Les images distantes peuvent être bloquées dans les réglages.
 */
interface Props {
  vault: string;
  /** L'onglet est affiché (raccourcis clavier actifs). */
  active: boolean;
  /** Nombre de non lus de la boîte de réception (pastille de l'onglet). */
  onUnread: (n: number) => void;
  onOpenNote: (path: string) => void;
}

const key = (m: { account: string; uid: number }) => `${m.account}:${m.uid}`;

/* ---------- petites icônes propres à la messagerie ---------- */
const PATHS: Record<string, string> = {
  dot: "M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  send: "M4 12 20 4l-6 16-3-7z M11 13l9-9",
  alert: "M12 3 2.5 20h19z M12 10v4 M12 17h.01",
  trash: "M4 7h16 M9 7V4.5h6V7 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  reply: "M9 8 4 12.5 9 17 M4 12.5h10a6 6 0 0 1 6 6v.5",
  replyAll: "M7 8 2.5 12.5 7 17 M12 8 7.5 12.5 12 17 M7.5 12.5h7a6 6 0 0 1 6 6v.5",
  forward: "M15 8l5 4.5-5 4.5 M20 12.5H10a6 6 0 0 0-6 6v.5",
  clip: "M20 11.5 12.5 19a5 5 0 0 1-7-7l8-8a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4L15 7.4",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  unread: "M3 7l9 6 9-6 M3 5h18v14H3z",
  inboxIn: "M4 13h5l1.5 2.5h3L15 13h5 M6 5h12l2 8v6H4v-6z M12 3v7 M9.5 7.5 12 10l2.5-2.5",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.3 14H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9 4.6V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  image: "M4 5h16v14H4z M4 16l5-5 4 4 2-2 5 5 M15 9.5h.01",
};
function Ico({ name, size = 16 }: { name: string; size?: number }) {
  if (["inbox", "star", "archive"].includes(name)) return <LineIcon name={name as "inbox"} size={size} />;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}

function Avatar({ name, addr, size = 34 }: { name: string; addr: string; size?: number }) {
  return (
    <span className="ml-avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: avatarColor(addr || name) }}>
      {initials(name || addr)}
    </span>
  );
}

/** Document du cadre de lecture (aucun script ; images distantes selon le réglage). */
function mailDoc(m: MailMessage, images: boolean) {
  const remote = images ? "https: http:" : "";
  const csp = `default-src 'none'; img-src data: ${remote}; style-src 'unsafe-inline' ${remote}; font-src data: ${remote}; media-src ${remote || "'none'"}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html,body{margin:0;background:#fff}body{padding:22px 26px;color:#1f2328;font:14.5px/1.6 system-ui,"Segoe UI",sans-serif;word-wrap:break-word;overflow:hidden}img{max-width:100%;height:auto}table{max-width:100%}a{color:#2563eb}blockquote{margin:0 0 0 8px;padding-left:12px;border-left:3px solid #d0d7de;color:#57606a}</style></head><body>${m.html}</body></html>`;
}

/** Texte brut avec liens cliquables (mails sans HTML). */
function PlainText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')]+)/g);
  return (
    <div className="ml-plain">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} onClick={(e) => (e.preventDefault(), void openUrl(p).catch(() => undefined))}>
            {p}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </div>
  );
}

/** Contenu HTML dans un cadre sans scripts, à la hauteur de son contenu. */
function HtmlBody({ msg, images }: { msg: MailMessage; images: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);
  const onLoad = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setHeight(Math.max(120, doc.body.scrollHeight + 2)));
    };
    setHeight(Math.max(120, doc.body.scrollHeight + 2));
    // Les images arrivent après : on réajuste la hauteur à chaque chargement
    doc.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    const ro = new ResizeObserver(fit);
    ro.observe(doc.body);
    doc.addEventListener("click", (e) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("href") ?? "";
      if (/^(https?:|mailto:)/i.test(href)) void openUrl(href).catch(() => undefined);
    });
  };
  return <iframe ref={frame} title="Contenu du mail" sandbox="allow-same-origin" srcDoc={mailDoc(msg, images)} onLoad={onLoad} style={{ height }} />;
}

function AddAccount({ onDone, onCancel }: { onDone: (a: MailAccount) => void; onCancel?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState(ACCOUNT_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      onDone(await mailApi.add(email, password, name, color));
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ml-add">
      <span className="ml-add-icon">
        <LineIcon name="mail" size={26} />
      </span>
      <h3>Ajouter un compte Gmail</h3>
      <ol className="ml-steps">
        <li>
          Active la <b>validation en 2 étapes</b> sur ton compte Google (si ce n'est pas déjà fait).
        </li>
        <li>
          Crée un <b>mot de passe d'application</b> sur{" "}
          <button className="ml-link" onClick={() => void openUrl("https://myaccount.google.com/apppasswords").catch(() => undefined)}>
            myaccount.google.com/apppasswords
          </button>{" "}
          (nom : « Second Brain ») : Google affiche 16 lettres.
        </li>
        <li>Colle-le ici. Il est rangé dans le coffre de Windows, jamais dans l'app ni dans ton vault.</li>
      </ol>
      <div className="ml-form">
        <input placeholder="ton.adresse@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <input type="password" placeholder="Mot de passe d'application (16 lettres)" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
        <input placeholder="Nom affiché (ex. Perso, Travail)" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="ml-colors">
          {ACCOUNT_COLORS.map((c) => (
            <button key={c} className={c === color ? "is-on" : ""} style={{ background: c }} onClick={() => setColor(c)} title="Couleur du compte" />
          ))}
        </div>
      </div>
      {err && <p className="ml-err">{err}</p>}
      <div className="ml-add-actions">
        {onCancel && (
          <button className="ml-btn" onClick={onCancel}>
            Annuler
          </button>
        )}
        <button className="ml-btn is-main" disabled={busy || !email.includes("@") || password.replace(/\s/g, "").length < 8} onClick={() => void submit()}>
          {busy ? "Connexion à Gmail…" : "Ajouter le compte"}
        </button>
      </div>
    </div>
  );
}

export function MailView({ vault, active, onUnread, onOpenNote }: Props) {
  const [accounts, setAccounts] = useState<MailAccount[] | null>(null);
  const [acc, setAcc] = useState<string>("all");
  const [folder, setFolder] = useState<MailFolder>("inbox");
  const [mails, setMails] = useState<Record<string, MailSummary[]>>({});
  const [inboxUnread, setInboxUnread] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [limit, setLimit] = useState(60);
  const [sel, setSel] = useState<MailSummary | null>(null);
  const [msg, setMsg] = useState<MailMessage | null>(null);
  const [msgErr, setMsgErr] = useState("");
  const [images, setImages] = useState(getMailImages);
  const [showImagesOnce, setShowImagesOnce] = useState(false);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [toast, setToast] = useState("");
  const [compose, setCompose] = useState<ComposeDraft | null>(null);
  /** Envoi différé de 5 s (annulable). */
  const [sending, setSending] = useState<{ out: Outgoing; draft: ComposeDraft; left: number } | null>(null);
  const sendTimer = useRef<number | null>(null);
  // Source de vérité de l'envoi en attente (jamais d'envoi depuis une mise à jour d'état React,
  // que le mode développement rejoue deux fois)
  const sendingRef = useRef<{ out: Outgoing; draft: ComposeDraft; left: number } | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts]);
  const flash = (t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(""), 2400);
  };
  const slot = (f: MailFolder, id: string) => `${f}|${id}`;

  useEffect(() => {
    void mailApi.accounts().then(setAccounts).catch(() => setAccounts([]));
  }, []);

  const refresh = useCallback(async () => {
    if (!accounts?.length) return;
    setLoading(true);
    const targets = acc === "all" ? accounts : accounts.filter((a) => a.id === acc);
    await Promise.all(
      targets.map(async (a) => {
        try {
          const list = await mailApi.list(a.id, folder, activeQuery, limit);
          setMails((m) => ({ ...m, [slot(folder, a.id)]: list }));
          if (folder === "inbox" && !activeQuery) setInboxUnread((u) => ({ ...u, [a.id]: list.filter((x) => !x.seen).length }));
          setErrors((e) => {
            const n = { ...e };
            delete n[a.id];
            return n;
          });
        } catch (e) {
          setErrors((er) => ({ ...er, [a.id]: String(e) }));
        }
      }),
    );
    setLoading(false);
  }, [accounts, acc, folder, activeQuery, limit]);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => !document.hidden && void refresh(), 3 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [refresh]);

  // Mail demandé depuis le widget de l'accueil : ouvert dès que l'onglet s'affiche
  useEffect(() => {
    if (!active || !accounts?.length) return;
    const m = takePendingMail();
    if (!m) return;
    setFolder("inbox");
    setAcc("all");
    window.setTimeout(() => void openIn("inbox", m), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, accounts]);

  // Pastille de l'onglet
  useEffect(() => {
    onUnread(Object.entries(inboxUnread).reduce((s, [id, n]) => (byId.has(id) ? s + n : s), 0));
  }, [inboxUnread, byId, onUnread]);

  const list = useMemo(() => {
    const ids = acc === "all" ? [...byId.keys()] : [acc];
    return ids.flatMap((id) => mails[slot(folder, id)] ?? []).sort((a, b) => b.date - a.date);
  }, [mails, folder, acc, byId]);

  // Le haut de la liste est préchargé en arrière-plan : les premiers mails s'ouvrent instantanément
  useEffect(() => {
    if (list.length) prefetchMails(list.slice(0, 8), folder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length, folder, acc]);

  const patch = (m: MailSummary, p: Partial<MailSummary>) =>
    setMails((all) => {
      const k = slot(folder, m.account);
      return { ...all, [k]: (all[k] ?? []).map((x) => (x.uid === m.uid ? { ...x, ...p } : x)) };
    });
  const drop = (m: MailSummary) =>
    setMails((all) => {
      const k = slot(folder, m.account);
      return { ...all, [k]: (all[k] ?? []).filter((x) => x.uid !== m.uid) };
    });

  const open = (m: MailSummary) => openIn(folder, m);
  const openIn = async (f: MailFolder, m: MailSummary) => {
    setSel(m);
    setMsgErr("");
    setShowImagesOnce(false);
    // Déjà en mémoire (ouvert ou préchargé) : affichage immédiat
    const hit = cachedMail(m.account, f, m.uid);
    setMsg(hit);
    // Précharge les voisins pour que ↑ / ↓ soient instantanés
    const i = list.findIndex((x) => key(x) === key(m));
    if (i >= 0) prefetchMails([list[i + 1], list[i - 1], list[i + 2]].filter(Boolean) as MailSummary[], f);
    try {
      const full = hit ?? (await getMail(m.account, f, m.uid));
      setSel((cur) => {
        if (cur && key(cur) === key(m)) setMsg(full);
        return cur;
      });
      if (!m.seen) {
        patch(m, { seen: true });
        if (f === "inbox") setInboxUnread((u) => ({ ...u, [m.account]: Math.max(0, (u[m.account] ?? 1) - 1) }));
        void mailApi.flag(m.account, f, m.uid, "seen", true).catch(() => undefined);
      }
    } catch (e) {
      setMsgErr(String(e));
    }
  };

  const act = async (what: "archive" | "trash" | "unread" | "star" | "inbox", target = sel) => {
    if (!target) return;
    const current = list.find((x) => key(x) === key(target)) ?? target;
    try {
      if (what === "star") {
        patch(current, { flagged: !current.flagged });
        await mailApi.flag(current.account, folder, current.uid, "flagged", !current.flagged);
      } else if (what === "unread") {
        const seen = !current.seen;
        patch(current, { seen });
        await mailApi.flag(current.account, folder, current.uid, "seen", seen);
        if (!seen && sel && key(sel) === key(current)) {
          setSel(null);
          setMsg(null);
        }
      } else {
        const i = list.findIndex((x) => key(x) === key(current));
        drop(current);
        forgetMail(current.account, folder, current.uid);
        await mailApi.move(current.account, folder, current.uid, what);
        flash(what === "trash" ? "Mis à la corbeille" : what === "inbox" ? "Remis dans la boîte de réception" : "Archivé");
        if (sel && key(sel) === key(current)) {
          const next = list[i + 1] ?? list[i - 1];
          if (next && key(next) !== key(current)) void open(next);
          else {
            setSel(null);
            setMsg(null);
          }
        }
      }
    } catch (e) {
      flash(String(e));
      void refresh();
    }
  };

  const saveNote = async () => {
    if (!msg) return;
    try {
      const path = await saveMailAsNote(vault, msg, byId.get(msg.account));
      flash("Fiche créée dans Mails/");
      onOpenNote(path);
    } catch (e) {
      flash(`Fiche impossible : ${String(e)}`);
    }
  };

  const download = async (index: number) => {
    if (!msg) return;
    setDownloading(index);
    try {
      const path = await mailApi.attachment(msg.account, folder, msg.uid, index);
      flash(`Enregistré dans Téléchargements : ${path.split(/[\\/]/).pop()}`);
    } catch (e) {
      flash(String(e));
    } finally {
      setDownloading(null);
    }
  };

  /* ---------- rédaction ---------- */
  const signatureOf = (id: string) => {
    const sig = byId.get(id)?.signature?.trim();
    return sig ? `\n\n-- \n${sig}` : "";
  };
  const firstAccount = () => (acc !== "all" && byId.has(acc) ? acc : (accounts?.[0]?.id ?? ""));
  const quote = (m: MailMessage) => {
    const body = (m.text?.trim() || (m.html ? htmlToText(m.html) : "")).split("\n");
    const when = new Date(m.date * 1000).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
    return `Le ${when}, ${m.from_name || m.from_addr} <${m.from_addr}> a écrit :\n${body.map((l) => `> ${l}`).join("\n")}`;
  };
  const prefix = (p: string, subject: string) => (new RegExp(`^${p}\\s*:`, "i").test(subject) ? subject : `${p}: ${subject}`);

  const newMail = () => {
    const saved = loadDraft();
    setCompose(saved && saved.mode === "new" ? saved : { mode: "new", account: firstAccount(), to: "", cc: "", bcc: "", subject: "", text: signatureOf(firstAccount()), forwarded: [], files: [] });
  };
  const replyTo = (mode: "reply" | "replyAll" | "forward") => {
    if (!msg) return;
    const accountId = msg.account;
    const me = byId.get(accountId)?.email.toLowerCase() ?? "";
    const sender = msg.reply_to || (msg.from_name ? `${msg.from_name} <${msg.from_addr}>` : msg.from_addr);
    const others = [msg.to, msg.cc]
      .join(",")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x && !x.toLowerCase().includes(me) && !x.toLowerCase().includes(msg.from_addr.toLowerCase()));
    if (mode === "forward") {
      const when = new Date(msg.date * 1000).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
      const body = msg.text?.trim() || (msg.html ? htmlToText(msg.html) : "");
      setCompose({
        mode,
        account: accountId,
        to: "",
        cc: "",
        bcc: "",
        subject: prefix("Fwd", msg.subject),
        text: `${signatureOf(accountId)}\n\n---------- Message transféré ----------\nDe : ${msg.from_name} <${msg.from_addr}>\nDate : ${when}\nObjet : ${msg.subject}\nÀ : ${msg.to}\n\n${body}`,
        forwarded: msg.attachments.map((a, i) => ({ name: a.name, size: a.size, folder, uid: msg.uid, index: i })),
        files: [],
      });
      return;
    }
    setCompose({
      mode,
      account: accountId,
      to: sender,
      cc: mode === "replyAll" ? others.join(", ") : "",
      bcc: "",
      subject: prefix("Re", msg.subject),
      text: `${signatureOf(accountId)}\n\n${quote(msg)}`,
      in_reply_to: msg.message_id,
      references: msg.references,
      forwarded: [],
      files: [],
    });
  };

  const stopTimer = () => {
    if (sendTimer.current) window.clearInterval(sendTimer.current);
    sendTimer.current = null;
  };
  const cancelSend = () => {
    stopTimer();
    const cur = sendingRef.current;
    sendingRef.current = null;
    setSending(null);
    if (cur) setCompose(cur.draft); // on revient à la rédaction, rien n'est perdu
  };
  const queueSend = (out: Outgoing, draft: ComposeDraft) => {
    setCompose(null);
    stopTimer();
    sendingRef.current = { out, draft, left: 5 };
    setSending({ ...sendingRef.current });
    sendTimer.current = window.setInterval(() => {
      const cur = sendingRef.current;
      if (!cur) return stopTimer();
      if (cur.left > 1) {
        cur.left -= 1;
        setSending({ ...cur });
        return;
      }
      // Fin du délai : un seul envoi, une seule fois
      stopTimer();
      sendingRef.current = null;
      setSending(null);
      void mailApi
        .send(cur.out)
        .then(() => {
          if (cur.draft.mode === "new") clearDraft();
          flash("Mail envoyé ✓");
          if (folder === "sent") void refresh();
        })
        .catch((e) => {
          flash(String(e));
          setCompose(cur.draft); // rien n'est perdu : la rédaction se rouvre
        });
    }, 1000);
  };
  useEffect(() => stopTimer, []);

  // Adresses déjà vues : suggestions dans À / Cc
  const known = useMemo(() => {
    const set = new Map<string, string>();
    for (const l of Object.values(mails))
      for (const m of l) if (m.from_addr && !set.has(m.from_addr.toLowerCase())) set.set(m.from_addr.toLowerCase(), m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr);
    return [...set.values()];
  }, [mails]);

  // Raccourcis clavier (onglet affiché, hors saisie)
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (compose || t.closest("input, textarea, select, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
      const i = sel ? list.findIndex((x) => key(x) === key(sel)) : -1;
      const go = (j: number) => {
        const m = list[Math.max(0, Math.min(list.length - 1, j))];
        if (m) {
          void open(m);
          listRef.current?.querySelector(`[data-k="${key(m)}"]`)?.scrollIntoView({ block: "nearest" });
        }
      };
      if (e.key === "ArrowDown" || e.key === "j") go(i + 1);
      else if (e.key === "ArrowUp" || e.key === "k") go(i - 1);
      else if (e.key === "e") void act("archive");
      else if (e.key === "Delete" || e.key === "#") void act("trash");
      else if (e.key === "s") void act("star");
      else if (e.key === "u") void act("unread");
      else if (e.key === "/") search.current?.focus();
      else if (e.key === "r" && msg) replyTo("reply");
      else if (e.key === "a" && msg) replyTo("replyAll");
      else if (e.key === "f" && msg) replyTo("forward");
      else if (e.key === "c" || e.key === "n") newMail();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const folderInfo = MAIL_FOLDERS.find((f) => f.id === folder)!;
  const selAccount = sel ? byId.get(sel.account) : undefined;
  const current = sel ? (list.find((x) => key(x) === key(sel)) ?? sel) : null;
  const totalUnread = Object.entries(inboxUnread).reduce((s, [id, n]) => (byId.has(id) ? s + n : s), 0);
  const unreadOf = (id: string) => inboxUnread[id] ?? 0;
  const showImages = images || showImagesOnce;
  const hasRemoteImages = !!msg?.html && /<img[^>]+src=["']?https?:/i.test(msg.html);
  const isSent = folder === "sent";

  // Liste groupée par date
  const grouped: { label: string; items: MailSummary[] }[] = [];
  for (const m of list) {
    const g = dateGroup(m.date);
    if (grouped[grouped.length - 1]?.label !== g) grouped.push({ label: g, items: [] });
    grouped[grouped.length - 1].items.push(m);
  }

  const noAccount = accounts !== null && accounts.length === 0;

  let reader: ReactNode;
  if (!sel || !current) {
    reader = (
      <div className="ml-placeholder">
        <span className="ml-placeholder-icon">
          <LineIcon name="mail" size={30} />
        </span>
        <p>Choisis un mail à lire</p>
        <span className="ml-keys">
          <kbd>↑</kbd>
          <kbd>↓</kbd> naviguer · <kbd>E</kbd> archiver · <kbd>Suppr</kbd> corbeille · <kbd>S</kbd> suivre · <kbd>U</kbd> non lu · <kbd>/</kbd> chercher
        </span>
      </div>
    );
  } else {
    reader = (
      <>
        <div className="ml-read-bar">
          {folder === "trash" || folder === "spam" || folder === "all" ? (
            <button onClick={() => void act("inbox")} title="Remettre dans la boîte de réception">
              <Ico name="inboxIn" /> Réception
            </button>
          ) : (
            <button onClick={() => void act("archive")} title="Archiver (E) : reste dans Tous les messages">
              <Ico name="archive" />
            </button>
          )}
          {folder !== "trash" && (
            <button onClick={() => void act("trash")} title="Corbeille (Suppr)">
              <Ico name="trash" />
            </button>
          )}
          <button onClick={() => void act("unread")} title={current.seen ? "Marquer non lu (U)" : "Marquer lu (U)"}>
            <Ico name="unread" />
          </button>
          <button onClick={() => void act("star")} className={current.flagged ? "is-star" : ""} title="Suivre (S)">
            <Ico name="star" />
          </button>
          <span className="flex-1" />
          <button onClick={() => replyTo("reply")} disabled={!msg} title="Répondre (R)">
            <Ico name="reply" /> Répondre
          </button>
          <button onClick={() => replyTo("replyAll")} disabled={!msg} title="Répondre à tous (A)">
            <Ico name="replyAll" /> À tous
          </button>
          <button onClick={() => replyTo("forward")} disabled={!msg} title="Transférer (F)">
            <Ico name="forward" /> Transférer
          </button>
          <button className="is-main" onClick={() => void saveNote()} disabled={!msg} title="Créer une fiche dans le dossier Mails/ de ton vault">
            <LineIcon name="filePlus" size={15} /> En fiche
          </button>
        </div>

        <div className="ml-read-scroll">
          <div className="ml-read-inner">
            <h1 className="ml-title">{(msg ?? current).subject || "(sans objet)"}</h1>
            <div className="ml-sender">
              <Avatar name={current.from_name} addr={current.from_addr} size={42} />
              <div className="ml-sender-main">
                <p>
                  <b>{current.from_name || current.from_addr}</b>
                  {current.from_name && <span> &lt;{current.from_addr}&gt;</span>}
                </p>
                {msg?.to && <p className="ml-sender-to">À : {msg.to}</p>}
                {msg?.cc && <p className="ml-sender-to">Cc : {msg.cc}</p>}
              </div>
              <div className="ml-sender-date">
                {new Date(current.date * 1000).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {selAccount && (
                  <span className="ml-pill" style={{ "--c": selAccount.color } as React.CSSProperties}>
                    {selAccount.name}
                  </span>
                )}
              </div>
            </div>

            {msg && msg.attachments.length > 0 && (
              <div className="ml-atts">
                {msg.attachments.map((a, i) => (
                  <button key={i} className="ml-att" onClick={() => void download(i)} disabled={downloading === i} title="Enregistrer dans Téléchargements">
                    <span className="ml-att-ext">{(a.name.split(".").pop() ?? "").slice(0, 4).toUpperCase() || "FIC"}</span>
                    <span className="ml-att-name">
                      {a.name}
                      <i>{downloading === i ? "Téléchargement…" : a.size > 1e6 ? `${(a.size / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(a.size / 1e3))} Ko`}</i>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {hasRemoteImages && !showImages && (
              <div className="ml-images">
                <Ico name="image" size={15} /> Images bloquées pour ce mail.
                <button onClick={() => setShowImagesOnce(true)}>Afficher</button>
              </div>
            )}

            <div className="ml-paper">
              {msgErr ? (
                <p className="ml-err">{msgErr}</p>
              ) : !msg ? (
                <div className="ml-skeleton">
                  <span />
                  <span />
                  <span />
                </div>
              ) : msg.html ? (
                <HtmlBody key={`${key(msg)}:${showImages}`} msg={msg} images={showImages} />
              ) : (
                <PlainText text={msg.text ?? ""} />
              )}
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="ml is-tab">
      {/* Colonne de gauche : dossiers + comptes */}
      <aside className="ml-side">
        <button className="ml-compose" onClick={newMail} disabled={!accounts?.length} title="Nouveau message (C)">
          <span>✎</span> Nouveau message
        </button>
        <nav className="ml-folders">
          {MAIL_FOLDERS.map((f) => (
            <button
              key={f.id}
              className={`ml-folder ${folder === f.id ? "is-on" : ""}`}
              onClick={() => {
                setFolder(f.id);
                setSel(null);
                setMsg(null);
                setLimit(60);
              }}
            >
              <Ico name={f.icon} />
              <span>{f.label}</span>
              {f.id === "inbox" && totalUnread > 0 && <b>{totalUnread}</b>}
            </button>
          ))}
        </nav>

        <p className="ml-side-label">Comptes</p>
        {accounts && accounts.length > 1 && (
          <button className={`ml-acc ${acc === "all" ? "is-on" : ""}`} onClick={() => setAcc("all")}>
            <span className="ml-dot is-all" />
            <span className="ml-acc-name">Tous les comptes</span>
          </button>
        )}
        {(accounts ?? []).map((a) => (
          <div key={a.id} className={`ml-acc ${acc === a.id || (accounts?.length === 1 && acc === "all") ? "is-on" : ""}`} onClick={() => setAcc(a.id)} title={a.email}>
            <span className="ml-dot" style={{ background: a.color }} />
            <span className="ml-acc-name">
              {a.name}
              <i>{a.email}</i>
            </span>
            {unreadOf(a.id) > 0 && <b>{unreadOf(a.id)}</b>}
            <button
              className="ml-acc-del"
              title="Retirer ce compte (le mot de passe est aussi effacé de Windows)"
              onClick={(e) => {
                e.stopPropagation();
                if (!window.confirm(`Retirer le compte ${a.email} de Second Brain ? (Tes mails restent sur Gmail.)`)) return;
                void mailApi.remove(a.id).then(() => {
                  setAccounts((l) => (l ?? []).filter((x) => x.id !== a.id));
                  setAcc("all");
                });
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button className="ml-acc-add" onClick={() => setAdding(true)}>
          + Ajouter un compte
        </button>
        {Object.entries(errors).map(([id, e]) => (
          <p key={id} className="ml-err is-side">
            {byId.get(id)?.name} : {e}
          </p>
        ))}

        <span className="flex-1" />
        <button className={`ml-folder ${settings ? "is-on" : ""}`} onClick={() => setSettings((v) => !v)}>
          <Ico name="gear" />
          <span>Réglages</span>
        </button>
        {settings && (
          <label className="ml-setting">
            <input
              type="checkbox"
              checked={images}
              onChange={(e) => {
                setImages(e.target.checked);
                setMailImages(e.target.checked);
              }}
            />
            <span>
              Afficher les images des mails
              <i>Décoché : bloquées (elles peuvent servir à savoir que tu as ouvert un mail).</i>
            </span>
          </label>
        )}
        {settings &&
          (accounts ?? []).map((a) => (
            <label key={a.id} className="ml-sig">
              <span>
                Signature · <b style={{ color: a.color }}>{a.name}</b>
              </span>
              <textarea
                rows={3}
                defaultValue={a.signature ?? ""}
                placeholder={"Ex. :\nPrénom Nom\n06 00 00 00 00"}
                onBlur={(e) => {
                  const signature = e.target.value;
                  if (signature === (a.signature ?? "")) return;
                  void mailApi.update(a.id, a.name, a.color, signature).then(() => {
                    setAccounts((l) => (l ?? []).map((x) => (x.id === a.id ? { ...x, signature } : x)));
                    flash("Signature enregistrée");
                  });
                }}
              />
            </label>
          ))}
      </aside>

      {noAccount || adding ? (
        <div className="ml-empty">
          <AddAccount
            onDone={(a) => {
              setAccounts((l) => [...(l ?? []), a]);
              setAdding(false);
            }}
            onCancel={noAccount ? undefined : () => setAdding(false)}
          />
        </div>
      ) : (
        <>
          {/* Liste */}
          <section className="ml-list">
            <div className="ml-list-head">
              <div className="ml-list-title">
                <h2>{folderInfo.label}</h2>
                <span>
                  {acc === "all" ? "Tous les comptes" : byId.get(acc)?.name}
                  {list.length > 0 && ` · ${list.length}`}
                </span>
              </div>
              <button className={`ml-icon ${loading ? "is-spin" : ""}`} title="Actualiser (R)" onClick={() => void refresh()}>
                <Ico name="refresh" />
              </button>
            </div>
            <div className="ml-search-wrap">
              <LineIcon name="search" size={14} />
              <input
                ref={search}
                className="ml-search"
                placeholder="Rechercher… (from:, has:attachment)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setActiveQuery(query.trim());
                  if (e.key === "Escape") {
                    setQuery("");
                    setActiveQuery("");
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
              {activeQuery && (
                <button
                  title="Effacer la recherche"
                  onClick={() => {
                    setQuery("");
                    setActiveQuery("");
                  }}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="ml-items" ref={listRef}>
              {list.length === 0 && (
                <div className="ml-none">
                  {loading ? (
                    <div className="ml-skeleton is-list">
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : activeQuery ? (
                    "Aucun résultat."
                  ) : (
                    "Rien ici."
                  )}
                </div>
              )}
              {grouped.map((g) => (
                <Fragment key={g.label}>
                  <p className="ml-group">{g.label}</p>
                  {g.items.map((m) => {
                    const a = byId.get(m.account);
                    const who = isSent ? `À : ${m.to_name}` : m.from_name || m.from_addr;
                    return (
                      <div
                        key={key(m)}
                        data-k={key(m)}
                        role="button"
                        tabIndex={-1}
                        className={`ml-item ${m.seen ? "" : "is-unread"} ${sel && key(sel) === key(m) ? "is-on" : ""}`}
                        onClick={() => void open(m)}
                      >
                        <Avatar name={isSent ? m.to_name : m.from_name} addr={isSent ? m.to_name : m.from_addr} />
                        <div className="ml-item-main">
                          <div className="ml-item-top">
                            <span className="ml-from">{who}</span>
                            {m.attachment && (
                              <span className="ml-clip" title="Pièce jointe">
                                <Ico name="clip" size={13} />
                              </span>
                            )}
                            <span className="ml-date">{mailDate(m.date)}</span>
                          </div>
                          <div className="ml-subject">{m.subject || "(sans objet)"}</div>
                          <div className="ml-snippet">{m.snippet}</div>
                        </div>
                        {acc === "all" && accounts && accounts.length > 1 && a && <span className="ml-acc-strip" style={{ background: a.color }} title={a.name} />}
                        <div className="ml-quick" onClick={(e) => e.stopPropagation()}>
                          <button title="Archiver" onClick={() => void act("archive", m)}>
                            <Ico name="archive" size={14} />
                          </button>
                          <button title="Corbeille" onClick={() => void act("trash", m)}>
                            <Ico name="trash" size={14} />
                          </button>
                          <button title={m.seen ? "Marquer non lu" : "Marquer lu"} onClick={() => void act("unread", m)}>
                            <Ico name="unread" size={14} />
                          </button>
                        </div>
                        {m.flagged && <span className="ml-star">★</span>}
                      </div>
                    );
                  })}
                </Fragment>
              ))}
              {list.length >= limit && !activeQuery && (
                <button className="ml-more" onClick={() => setLimit((l) => l + 60)}>
                  Charger plus
                </button>
              )}
            </div>
          </section>

          {/* Lecture */}
          <section className="ml-read">
            {compose && accounts ? (
              <MailCompose key={`${compose.mode}:${compose.subject}`} accounts={accounts} initial={compose} known={known} onSend={queueSend} onClose={() => setCompose(null)} />
            ) : (
              reader
            )}
          </section>
        </>
      )}
      {toast && !sending && <div className="ml-toast">{toast}</div>}
      {sending && (
        <div className="ml-toast is-sending">
          Envoi dans {sending.left} s…
          <button onClick={cancelSend}>Annuler</button>
        </div>
      )}
    </div>
  );
}
