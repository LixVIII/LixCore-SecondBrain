import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Fermeture de la fenêtre : un seul écouteur Tauri, qui lance dans l'ordre les tâches
 * enregistrées (enregistrer les fiches, écrire les réglages…) AVANT de fermer.
 * Une tâche qui renvoie `false` annule la fermeture (ex. : l'utilisateur clique « Annuler »).
 */
type CloseTask = () => Promise<boolean | void> | boolean | void;

const tasks: CloseTask[] = [];
let installed = false;
/** Fermeture de la fenêtre = ranger l'app près de l'horloge au lieu de quitter ? */
let hideInsteadOfClose: () => boolean = () => false;

export function setHideOnClose(fn: () => boolean) {
  hideInsteadOfClose = fn;
}

function install() {
  if (installed) return;
  installed = true;
  try {
    getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (!(await runCloseTasks())) {
          event.preventDefault();
          return;
        }
        if (hideInsteadOfClose()) {
          // Tout est enregistré ; l'app reste disponible (capture rapide, icône près de l'horloge)
          event.preventDefault();
          await getCurrentWindow().hide();
        }
      })
      .catch((e) => console.warn("[fermeture] non surveillée :", e));
  } catch {
    /* hors Tauri (navigateur de test) */
  }
}

/** Lance les tâches de fermeture ; false si l'une d'elles annule (aussi utilisé avant une mise à jour). */
export async function runCloseTasks(): Promise<boolean> {
  for (const task of [...tasks]) {
    try {
      if ((await task()) === false) return false;
    } catch (e) {
      console.warn("[fermeture] tâche en échec :", e);
    }
  }
  return true;
}

/** Ajoute une tâche à lancer avant la fermeture ; renvoie la fonction qui la retire. */
export function onBeforeClose(task: CloseTask): () => void {
  install();
  tasks.push(task);
  return () => {
    const i = tasks.indexOf(task);
    if (i >= 0) tasks.splice(i, 1);
  };
}
