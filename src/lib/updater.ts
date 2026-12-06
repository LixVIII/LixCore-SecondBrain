import { getVersion } from "@tauri-apps/api/app";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { runCloseTasks } from "./closeGuard";

/**
 * Mises à jour automatiques : l'app regarde sur GitHub (dépôt public second-brain-releases)
 * si une version plus récente existe, et propose de l'installer.
 * Les installateurs sont signés : une mise à jour qui ne vient pas de toi est refusée.
 */

let busy = false;

/**
 * `manual` : lancée depuis la palette → on répond aussi « déjà à jour » et on montre les erreurs.
 * Au démarrage, la vérification est silencieuse si rien n'est disponible ou si on est hors ligne.
 */
export async function checkForUpdates(manual = false): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const update = await check();
    if (!update) {
      if (manual) {
        const current = await getVersion().catch(() => "?");
        await message(`Tu as la dernière version publiée de Second Brain (${current}).`, { title: "Mises à jour", kind: "info" });
      }
      return;
    }
    const notes = update.body?.trim() ? `\n\n${update.body.trim().slice(0, 600)}` : "";
    const ok = await ask(
      `La version ${update.version} est disponible (tu as la ${update.currentVersion}).${notes}\n\nL'installer maintenant ? Tes fiches sont enregistrées avant, puis l'app redémarre.`,
      { title: "Mise à jour disponible", kind: "info", okLabel: "Installer", cancelLabel: "Plus tard" },
    );
    if (!ok) return;
    // Comme une fermeture : fiches enregistrées, réglages écrits (l'utilisateur peut annuler)
    if (!(await runCloseTasks())) return;
    await update.downloadAndInstall();
    await relaunch();
  } catch (e) {
    console.warn("[mise à jour]", e);
    if (manual) await message(`Vérification impossible : ${String(e)}`, { title: "Mises à jour", kind: "error" });
  } finally {
    busy = false;
  }
}
