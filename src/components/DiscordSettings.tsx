import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { setUiPref, useUiPrefs } from "../lib/uiPrefs";
import { BUILTIN_DISCORD_APP_ID, discordAppId } from "../lib/discordPresence";

/** Réglages du statut Discord (dans la page Intégrations). */
export function DiscordSettings() {
  const { discord } = useUiPrefs();
  const [connected, setConnected] = useState(false);
  const set = (p: Partial<typeof discord>) => setUiPref("discord", { ...discord, ...p });

  // État de la connexion à l'application Discord (relu toutes les 3 s pendant que la page est ouverte)
  useEffect(() => {
    if (!discord.enabled) return setConnected(false);
    const read = () => void invoke<boolean>("discord_connected").then(setConnected).catch(() => setConnected(false));
    read();
    const id = window.setInterval(read, 3000);
    return () => window.clearInterval(id);
  }, [discord.enabled, discord.appId]);

  const builtIn = !!BUILTIN_DISCORD_APP_ID;
  const [advanced, setAdvanced] = useState(!!discord.appId);
  const validId = /^\d{15,22}$/.test(discordAppId(discord.appId));

  return (
    <div className="dc">
      <label className="cc-toggle">
        <input type="checkbox" checked={discord.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>
          <b>Afficher mon activité sur Discord</b>
          <span>Ton profil Discord montre « Second Brain · Écrit une fiche », « Explore le 3D View »… avec le temps écoulé. Rien n'est envoyé sur Internet par l'app : elle parle seulement à Discord ouvert sur ton PC.</span>
        </span>
      </label>

      {discord.enabled && builtIn && (
        <button className="dc-adv" onClick={() => setAdvanced((v) => !v)}>
          {advanced ? "▾" : "▸"} Avancé : utiliser ma propre application Discord
        </button>
      )}

      {discord.enabled && (!builtIn || advanced) && (
        <>
          <p className="cc-step">
            <span>1</span> Ouvre le{" "}
            <button className="ml-link" onClick={() => void openUrl("https://discord.com/developers/applications").catch(() => undefined)}>
              portail développeur de Discord
            </button>
            , clique « New Application » et nomme-la <b>Second Brain</b> (c'est ce nom qui s'affiche sur ton profil).
          </p>
          <p className="cc-step">
            <span>2</span> Dans « General Information », copie l'<b>Application ID</b> et colle-le ici :
          </p>
          <input
            className="wa-input dc-id"
            placeholder="Ex. 1234567890123456789"
            value={discord.appId}
            onChange={(e) => set({ appId: e.target.value.replace(/[^\d]/g, "") })}
          />
          {discord.appId && !validId && <p className="wa-error">Un Application ID est une suite de 17 à 20 chiffres.</p>}
          <p className="cc-step">
            <span>3</span> Optionnel : dans « Rich Presence › Art Assets », ajoute une image nommée <b>logo</b> pour avoir une icône.
          </p>
        </>
      )}

      {discord.enabled && (
        <>

          <label className="cc-toggle">
            <input type="checkbox" checked={discord.showTitle} onChange={(e) => set({ showTitle: e.target.checked })} />
            <span>
              <b>Montrer le titre de la fiche en cours</b>
              <span>Désactivé : seulement « Écrit une fiche ». Activé : « Écrit une fiche · « Titre » ».</span>
            </span>
          </label>

          <p className={`dc-status ${connected ? "is-ok" : ""}`}>
            <span />
            {!validId
              ? "En attente de l'Application ID."
              : connected
                ? "Connecté à Discord : ton statut est affiché."
                : "En attente de Discord : ouvre l'application Discord sur ce PC (et active « Partager mon activité » dans Paramètres › Confidentialité des activités)."}
          </p>
        </>
      )}
    </div>
  );
}
