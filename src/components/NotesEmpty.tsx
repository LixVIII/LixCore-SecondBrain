import type { NoteEntry } from "../hooks/useVaultIndex";
import { LineIcon } from "./LineIcons";

/**
 * Onglet Notes sans fiche ouverte : écran sobre à côté de l'arborescence (le tableau de bord
 * reste dans l'onglet Accueil). Raccourcis utiles + dernières fiches.
 */
interface Props {
  recent: NoteEntry[];
  onOpen: (path: string) => void;
  onNew: () => void;
  onDaily: () => void;
  onSearch: () => void;
}

export function NotesEmpty({ recent, onOpen, onNew, onDaily, onSearch }: Props) {
  return (
    <div className="nx-empty">
      <div className="nx-card">
        <span className="nx-icon">
          <LineIcon name="folders" size={26} />
        </span>
        <h2>Aucune fiche ouverte</h2>
        <p>Choisis une fiche dans l'arborescence à gauche, ou :</p>
        <div className="nx-actions">
          <button onClick={onNew}>
            <LineIcon name="filePlus" size={15} /> Nouvelle fiche <kbd>Ctrl N</kbd>
          </button>
          <button onClick={onDaily}>
            <LineIcon name="calendar" size={15} /> Note du jour <kbd>Ctrl Alt D</kbd>
          </button>
          <button onClick={onSearch}>
            <LineIcon name="search" size={15} /> Chercher une fiche <kbd>Ctrl K</kbd>
          </button>
        </div>
        {recent.length > 0 && (
          <>
            <p className="nx-label">Récentes</p>
            <div className="nx-recent">
              {recent.map((n) => (
                <button key={n.path} onClick={() => onOpen(n.path)} title={n.relPath}>
                  <span className="nx-name">{n.name}</span>
                  <span className="nx-folder">{n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "racine"}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
