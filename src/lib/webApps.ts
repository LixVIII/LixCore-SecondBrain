import { invoke } from "@tauri-apps/api/core";

/**
 * « Mes applications » : n'importe quel site ajouté par l'utilisateur (Gmail, Notion, Agenda…),
 * ouvert dans une fenêtre isolée de Second Brain (commande Rust `open_web_app`).
 */
export interface WebApp {
  id: string;
  name: string;
  url: string;
  /** Adresse de l'icône, si le site ne la sert pas à l'emplacement habituel. */
  icon?: string;
}

/** Suggestions proposées dans la fenêtre d'ajout. */
export const WEB_APP_SUGGESTIONS: Omit<WebApp, "id">[] = [
  { name: "Gmail", url: "https://mail.google.com", icon: "https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico" },
  { name: "Agenda", url: "https://calendar.google.com", icon: "https://calendar.google.com/googlecalendar/images/favicons_2020q4/calendar_31.ico" },
  { name: "Drive", url: "https://drive.google.com" },
  { name: "Notion", url: "https://www.notion.so", icon: "https://www.notion.so/images/favicon.ico" },
  { name: "ChatGPT", url: "https://chatgpt.com", icon: "https://cdn.oaistatic.com/assets/favicon-o20kmmos.svg" },
  { name: "Claude", url: "https://claude.ai" },
  { name: "Discord", url: "https://discord.com/app", icon: "https://discord.com/assets/favicon.ico" },
  { name: "YouTube", url: "https://www.youtube.com" },
  { name: "GitHub", url: "https://github.com" },
  { name: "Figma", url: "https://www.figma.com/files" },
  { name: "Outlook", url: "https://outlook.live.com/mail", icon: "https://res.cdn.office.net/assets/mail/pwa/v1/pngs/apple-touch-icon.png" },
];

/** Ajoute https:// si besoin ; null si ce n'est pas une adresse web valable. */
export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Nom proposé à partir de l'adresse (mail.google.com → Mail). */
export function guessName(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const part = host.split(".")[0];
    return part.charAt(0).toUpperCase() + part.slice(1);
  } catch {
    return "App";
  }
}

/** Icône du site, demandée au site lui-même (aucun service tiers). */
export const faviconOf = (url: string) => {
  try {
    return `${new URL(url).origin}/favicon.ico`;
  } catch {
    return "";
  }
};

export const newAppId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const openWebApp = (app: WebApp) => invoke("open_web_app", { id: app.id, name: app.name, url: app.url });
export const closeWebApp = (id: string) => invoke("close_web_app", { id }).catch(() => undefined);
