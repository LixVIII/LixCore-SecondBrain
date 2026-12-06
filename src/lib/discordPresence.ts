import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useUiPrefs } from "./uiPrefs";

/**
 * Statut Discord (Rich Presence) : décrit ce que l'on fait dans Second Brain et l'envoie à
 * l'application Discord locale (commande Rust `discord_set`). Le titre de la fiche n'est montré
 * que si l'utilisateur l'a autorisé.
 */
const SESSION_START = Date.now();

/**
 * Application Discord « Second Brain » intégrée à l'app (créée une fois par le développeur sur
 * discord.com/developers). Si elle est renseignée, l'utilisateur n'a qu'à cocher la case ;
 * sinon il colle l'identifiant de sa propre application dans Intégrations.
 */
export const BUILTIN_DISCORD_APP_ID = "1574869839674343465";

/** Identifiant utilisé : celui saisi (avancé), sinon celui intégré à l'app. */
export const discordAppId = (custom: string) => custom.trim() || BUILTIN_DISCORD_APP_ID;

export function describeActivity(view: string, title: string | null, showTitle: boolean): [string, string] {
  switch (view) {
    case "apps":
      return ["Sur l'accueil", ""];
    case "home":
      return ["Parcourt son vault", ""];
    case "brain":
      return ["Explore le 3D View", ""];
    case "canvas":
      return ["Dessine sur un tableau", ""];
    case "mail":
      return ["Lit ses mails", ""];
    case "games":
      return ["Choisit un jeu", ""];
    default:
      if (!title) return ["Parcourt ses fiches", ""];
      return ["Écrit une fiche", showTitle ? `« ${title} »` : ""];
  }
}

export function useDiscordPresence(view: string, title: string | null) {
  const { discord } = useUiPrefs();
  useEffect(() => {
    const appId = discordAppId(discord.appId);
    if (!discord.enabled || !appId) {
      void invoke("discord_clear").catch(() => undefined);
      return;
    }
    // Petit délai : on n'envoie pas un statut à chaque clic (Discord limite le rythme)
    const t = window.setTimeout(() => {
      const [details, status] = describeActivity(view, title, discord.showTitle);
      void invoke("discord_set", { appId, details, status, startMs: SESSION_START }).catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [discord.enabled, discord.appId, discord.showTitle, view, title]);
}
