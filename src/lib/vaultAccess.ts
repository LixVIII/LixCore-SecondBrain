import { invoke } from "@tauri-apps/api/core";
import { normalize } from "./vault";

/**
 * Accès au disque limité aux vaults choisis par l'utilisateur (voir `src-tauri/src/lib.rs`).
 * Le choix du dossier passe par Rust, qui l'autorise et le retient pour les prochains démarrages.
 */

/** Ouvre la fenêtre de choix du vault ; renvoie le chemin choisi (déjà autorisé) ou null. */
export async function chooseVaultFolder(): Promise<string | null> {
  const picked = await invoke<string | null>("choose_vault");
  return picked ? normalize(picked) : null;
}

/** Ce vault est-il accessible ? (au 1er lancement de cette version, le vault déjà utilisé est repris) */
export async function ensureVaultAccess(path: string): Promise<boolean> {
  try {
    return await invoke<boolean>("vault_access", { path });
  } catch {
    return false; // hors Tauri (navigateur de test)
  }
}

/** Message clair quand une lecture échoue faute d'autorisation. */
export function explainFsError(e: unknown): string {
  const msg = String(e);
  return /forbidden|not allowed|scope/i.test(msg)
    ? "Accès refusé à ce dossier : choisis-le avec « Changer de dossier » pour l'autoriser."
    : msg;
}
