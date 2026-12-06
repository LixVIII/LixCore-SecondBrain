import type { Conflict } from "../types";

interface ConflictBannerProps {
  conflict: Conflict;
  onLoadDisk: () => void;
  onKeepMine: () => void;
  onRecreate: () => void;
  onDiscard: () => void;
}

const btn =
  "rounded border border-amber-400/60 px-2 py-1 text-xs hover:bg-amber-800";

export function ConflictBanner({
  conflict,
  onLoadDisk,
  onKeepMine,
  onRecreate,
  onDiscard,
}: ConflictBannerProps) {
  if (!conflict) return null;

  return (
    <div className="flex shrink-0 items-center justify-between gap-4 bg-amber-900/60 px-4 py-2 text-sm text-amber-100">
      {conflict.kind === "changed" ? (
        <>
          <span>
            Ce fichier a été modifié sur le disque (par exemple par Claude) alors que tu as des
            changements non enregistrés.
          </span>
          <span className="flex shrink-0 gap-2">
            <button onClick={onLoadDisk} className={btn}>
              Charger la version du disque
            </button>
            <button onClick={onKeepMine} className={btn}>
              Garder la mienne
            </button>
          </span>
        </>
      ) : (
        <>
          <span>
            Ce fichier a été supprimé ou renommé sur le disque. Tes modifications sont toujours dans
            l'éditeur.
          </span>
          <span className="flex shrink-0 gap-2">
            <button onClick={onRecreate} className={btn}>
              Recréer le fichier
            </button>
            <button onClick={onDiscard} className={btn}>
              Fermer sans enregistrer
            </button>
          </span>
        </>
      )}
    </div>
  );
}