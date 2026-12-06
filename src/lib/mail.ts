import { invoke } from "@tauri-apps/api/core";
import { exists, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";

/** Client mail (Gmail via IMAP, partie réseau en Rust : src-tauri/src/mail.rs). */
export interface MailAccount {
  id: string;
  email: string;
  name: string;
  color: string;
  signature?: string;
}
export type MailFolder = "inbox" | "unread" | "starred" | "sent" | "all" | "spam" | "trash";
export const MAIL_FOLDERS: { id: MailFolder; label: string; icon: string }[] = [
  { id: "inbox", label: "Boîte de réception", icon: "inbox" },
  { id: "unread", label: "Non lus", icon: "dot" },
  { id: "starred", label: "Suivis", icon: "star" },
  { id: "sent", label: "Envoyés", icon: "send" },
  { id: "all", label: "Tous les messages", icon: "archive" },
  { id: "spam", label: "Spam", icon: "alert" },
  { id: "trash", label: "Corbeille", icon: "trash" },
];

export interface MailSummary {
  account: string;
  uid: number;
  from_name: string;
  from_addr: string;
  to_name: string;
  subject: string;
  snippet: string;
  attachment: boolean;
  date: number;
  seen: boolean;
  flagged: boolean;
}
export interface MailMessage extends Omit<MailSummary, "seen" | "flagged" | "snippet" | "attachment" | "to_name"> {
  to: string;
  cc: string;
  html: string | null;
  text: string | null;
  attachments: { name: string; size: number; mime: string }[];
  message_id: string;
  references: string;
  reply_to: string;
}

/** Mail à envoyer. */
export interface Outgoing {
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  in_reply_to?: string | null;
  references?: string | null;
  attachments: { path?: string | null; forward?: [MailFolder, number, number] | null }[];
}

export const mailApi = {
  accounts: () => invoke<MailAccount[]>("mail_accounts"),
  add: (email: string, password: string, name: string, color: string) => invoke<MailAccount>("mail_add_account", { email, password, name, color }),
  update: (id: string, name: string, color: string, signature?: string) => invoke<void>("mail_update_account", { id, name, color, signature: signature ?? null }),
  send: (mail: Outgoing) => invoke<void>("mail_send", { mail }),
  remove: (id: string) => invoke<void>("mail_remove_account", { id }),
  list: (id: string, folder: MailFolder, query?: string, limit = 60) => invoke<MailSummary[]>("mail_list", { id, folder, query: query || null, limit }),
  get: (id: string, folder: MailFolder, uid: number) => invoke<MailMessage>("mail_get", { id, folder, uid }),
  attachment: (id: string, folder: MailFolder, uid: number, index: number) => invoke<string>("mail_attachment", { id, folder, uid, index }),
  flag: (id: string, folder: MailFolder, uid: number, flag: "seen" | "flagged", on: boolean) => invoke<void>("mail_flag", { id, folder, uid, flag, on }),
  move: (id: string, folder: MailFolder, uid: number, to: "archive" | "trash" | "inbox") => invoke<void>("mail_move", { id, folder, uid, to }),
};

/** Réglage : afficher les images distantes des mails (oui par défaut). */
const IMG_KEY = "secondBrain.mailImages";
export const getMailImages = () => {
  try {
    return localStorage.getItem(IMG_KEY) !== "0";
  } catch {
    return true;
  }
};
export const setMailImages = (on: boolean) => {
  try {
    localStorage.setItem(IMG_KEY, on ? "1" : "0");
  } catch {
    /* rien */
  }
};

/** Couleur d'avatar stable pour un expéditeur. */
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hues = [210, 260, 290, 330, 10, 30, 150, 175, 195, 45];
  return `hsl(${hues[h % hues.length]} 62% 58%)`;
}
export const initials = (name: string) => {
  const parts = name.replace(/["'<>]/g, "").trim().split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[1][0] : "")).toUpperCase();
};

/** Groupe de date d'un mail (en-têtes de la liste). */
export function dateGroup(sec: number): string {
  const d = new Date(sec * 1000);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff <= 0) return "Aujourd'hui";
  if (diff === 1) return "Hier";
  if (diff < 7) return "Cette semaine";
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return "Ce mois-ci";
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString("fr-FR", { month: "long" }).replace(/^./, (c) => c.toUpperCase());
  return String(d.getFullYear());
}

export const ACCOUNT_COLORS = ["#60a5fa", "#f472b6", "#4ade80", "#fbbf24", "#a78bfa", "#fb923c", "#22d3ee", "#f87171"];

/** Date courte façon messagerie : heure aujourd'hui, « hier », jour de la semaine, sinon date. */
export function mailDate(sec: number): string {
  if (!sec) return "";
  const d = new Date(sec * 1000);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (diff === 1) return "hier";
  if (diff < 7) return d.toLocaleDateString("fr-FR", { weekday: "short" });
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** HTML d'un mail → texte lisible (pour l'enregistrer en fiche). */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, head").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc.querySelectorAll("p, div, tr, li, h1, h2, h3, h4, blockquote").forEach((n) => n.append("\n"));
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href") ?? "";
    if (/^https?:/.test(href) && a.textContent?.trim() && a.textContent.trim() !== href) a.append(` (${href})`);
  });
  return (doc.body.textContent ?? "")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Enregistre un mail comme fiche du vault (dossier Mails/). Renvoie le chemin créé. */
export async function saveMailAsNote(vault: string, m: MailMessage, account?: MailAccount): Promise<string> {
  const dir = `${vault.replace(/[\\/]+$/, "")}/Mails`;
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  const day = new Date(m.date * 1000);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const title = (m.subject || "Sans objet").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  let path = `${dir}/${iso} ${title}.md`;
  for (let i = 2; await exists(path); i++) path = `${dir}/${iso} ${title} (${i}).md`;
  const body = m.text?.trim() || (m.html ? htmlToText(m.html) : "");
  const yaml = (v: string) => JSON.stringify(v);
  const content = [
    "---",
    "type: mail",
    `de: ${yaml(m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr)}`,
    `objet: ${yaml(m.subject)}`,
    `date: ${iso}`,
    account ? `compte: ${yaml(account.email)}` : null,
    "tags: [mail]",
    "---",
    "",
    `# ${m.subject || "Sans objet"}`,
    "",
    `> De **${m.from_name || m.from_addr}** · ${day.toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })}`,
    m.attachments.length ? `> Pièces jointes : ${m.attachments.map((a) => a.name).join(", ")}` : null,
    "",
    body,
    "",
  ]
    .filter((l) => l !== null)
    .join("\n");
  await writeTextFile(path, content);
  return path;
}

/* Mail à ouvrir dès que l'onglet Mails s'affiche (clic dans le widget de l'accueil) */
let pendingMail: MailSummary | null = null;
export const requestOpenMail = (m: MailSummary | null) => {
  pendingMail = m;
};
export const takePendingMail = () => {
  const m = pendingMail;
  pendingMail = null;
  return m;
};

/* ---------- Cache des mails ouverts + préchargement ---------- */
const cache = new Map<string, MailMessage>();
const inflight = new Map<string, Promise<MailMessage>>();
const ckey = (id: string, folder: MailFolder, uid: number) => `${id}|${folder}|${uid}`;

/** Mail complet : instantané s'il est déjà en mémoire (ou en cours de préchargement). */
export function getMail(id: string, folder: MailFolder, uid: number, background = false): Promise<MailMessage> {
  const k = ckey(id, folder, uid);
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(k);
  if (pending) return pending;
  const p = invoke<MailMessage>("mail_get", { id, folder, uid, background })
    .then((m) => {
      cache.set(k, m);
      // 60 mails gardés au plus (les plus anciens sortent)
      if (cache.size > 60) cache.delete(cache.keys().next().value as string);
      return m;
    })
    .finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}
export const cachedMail = (id: string, folder: MailFolder, uid: number) => cache.get(ckey(id, folder, uid)) ?? null;
export const forgetMail = (id: string, folder: MailFolder, uid: number) => cache.delete(ckey(id, folder, uid));

/** Précharge en arrière-plan (connexion séparée, un mail après l'autre) les mails donnés. */
let queue: Promise<unknown> = Promise.resolve();
export function prefetchMails(list: MailSummary[], folder: MailFolder) {
  for (const m of list) {
    if (m.attachment || cache.has(ckey(m.account, folder, m.uid)) || inflight.has(ckey(m.account, folder, m.uid))) continue;
    queue = queue.then(() => getMail(m.account, folder, m.uid, true).catch(() => undefined));
  }
}
