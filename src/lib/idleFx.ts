/**
 * Économie d'énergie de l'interface :
 * - fenêtre cachée, réduite ou en arrière-plan → toutes les animations CSS sont mises en pause
 *   (classe `is-idle` sur <html>) : plus aucun calcul de rendu pour rien ;
 * - « Mode économie » (préférence `ecoFx`) → animations et flous coûteux coupés en permanence
 *   (attribut `data-eco` sur <html>).
 */
import { getUiPrefs, subscribeUiPrefs } from "./uiPrefs";

export function installIdleFx() {
  const root = document.documentElement;
  const sync = () => root.classList.toggle("is-idle", document.hidden || !document.hasFocus());
  window.addEventListener("focus", sync);
  window.addEventListener("blur", sync);
  document.addEventListener("visibilitychange", sync);
  sync();

  const eco = () => root.toggleAttribute("data-eco", getUiPrefs().ecoFx);
  subscribeUiPrefs(eco);
  eco();
}
