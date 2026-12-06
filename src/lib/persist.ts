import { appConfigDir, join } from "@tauri-apps/api/path";
import { onBeforeClose } from "./closeGuard";
import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";

/**
 * Sauvegarde durable des réglages dans un FICHIER de l'app (dossier de config Windows,
 * `%APPDATA%\com.lix.secondbrain\reglages.json`) en plus du localStorage.
 *
 * Pourquoi : le localStorage dépend du WebView. L'app installée et `tauri dev` n'ont pas le
 * même, et une réinstallation peut le vider : thème, réglages 3D et vault choisi se perdaient.
 * Toutes les clés `secondBrain.*` (vault, vue, thème, réglages 3D, dossiers ouverts, épinglées…)
 * sont recopiées dans le fichier à chaque modification, et rechargées au démarrage.
 *
 * Aucun module de l'app n'est modifié : on observe simplement les écritures du localStorage.
 */

const PREFIX = "secondBrain.";
const FILE = "reglages.json";
const SAVE_DELAY = 400;

let filePath: string | null = null;
let timer: number | null = null;
let hooked = false;

const rawSet = Storage.prototype.setItem;
const rawRemove = Storage.prototype.removeItem;

/** Toutes les clés de l'app actuellement dans le localStorage. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) {
      const v = localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  }
  return out;
}

async function saveNow() {
  if (!filePath) return;
  try {
    await writeTextFile(filePath, JSON.stringify(snapshot(), null, 2));
  } catch (e) {
    console.warn("[réglages] écriture impossible :", e);
  }
}

function scheduleSave() {
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void saveNow();
  }, SAVE_DELAY);
}

/** Chaque écriture d'une clé `secondBrain.*` déclenche une sauvegarde (regroupée) dans le fichier. */
function hookStorage() {
  if (hooked) return;
  hooked = true;
  Storage.prototype.setItem = function (key: string, value: string) {
    rawSet.call(this, key, value);
    if (this === localStorage && key.startsWith(PREFIX)) scheduleSave();
  };
  Storage.prototype.removeItem = function (key: string) {
    rawRemove.call(this, key);
    if (this === localStorage && key.startsWith(PREFIX)) scheduleSave();
  };
  // Fermeture de la fenêtre : Tauri attend la fin de l'écriture avant de fermer,
  // pour qu'un réglage changé juste avant la fermeture ne soit pas perdu.
  onBeforeClose(() => flushPending());
  // Rechargement de la page (dev) : meilleur effort
  window.addEventListener("beforeunload", () => void flushPending());
}

/** Écrit tout de suite une sauvegarde encore en attente. */
async function flushPending() {
  if (!timer) return;
  window.clearTimeout(timer);
  timer = null;
  await saveNow();
}

/**
 * À appeler AVANT le premier rendu : recharge les réglages du fichier dans le localStorage
 * (le fichier fait foi), puis active la sauvegarde automatique.
 * Sans Tauri (navigateur de test) : ne fait rien, l'app garde son localStorage.
 */
export async function restoreSettings(): Promise<void> {
  try {
    const dir = await appConfigDir();
    filePath = await join(dir, FILE);
    if (!(await exists(dir))) await mkdir(dir, { recursive: true });
    if (await exists(filePath)) {
      const data = JSON.parse(await readTextFile(filePath)) as Record<string, unknown>;
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith(PREFIX) && typeof v === "string") rawSet.call(localStorage, k, v);
      }
    } else {
      // Premier lancement avec cette version : on garde ce que le localStorage connaissait déjà
      await saveNow();
    }
  } catch (e) {
    filePath = null;
    console.warn("[réglages] fichier indisponible, localStorage seul :", e);
    return;
  }
  hookStorage();
}
