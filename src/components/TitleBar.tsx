import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Barre de titre de l'app (remplace celle de Windows : `decorations: false` dans tauri.conf.json).
 * Toute la barre sert à déplacer la fenêtre ; double-clic = agrandir / restaurer.
 * Les couleurs suivent le thème d'interface (variables --ui-*).
 */
interface Props {
  /** Texte de contexte à côté du nom de l'app (vault, fiche ouverte…). */
  context?: string;
  /** Mode immersif : la barre se cache et réapparaît au survol du haut de l'écran. */
  autoHide?: boolean;
}

const win = (() => {
  try {
    return getCurrentWindow();
  } catch {
    return null; // hors Tauri (navigateur de test)
  }
})();

export function TitleBar({ context, autoHide = false }: Props) {
  const [maximized, setMaximized] = useState(false);
  const [focused, setFocused] = useState(true);

  useEffect(() => {
    if (!win) return;
    let alive = true;
    const sync = () => void win.isMaximized().then((m) => alive && setMaximized(m)).catch(() => undefined);
    sync();
    const offs = [win.onResized(sync), win.onFocusChanged(({ payload }) => alive && setFocused(payload))];
    return () => {
      alive = false;
      offs.forEach((p) => void p.then((off) => off()).catch(() => undefined));
    };
  }, []);

  return (
    <div
      className={`titlebar ${autoHide ? "is-autohide" : ""} ${focused ? "" : "is-blurred"}`}
      data-tauri-drag-region
    >
      <div className="titlebar-brand" data-tauri-drag-region>
        <span className="titlebar-logo" aria-hidden />
        <span className="titlebar-name" data-tauri-drag-region>
          Second Brain
        </span>
        {context && (
          <>
            <span className="titlebar-sep" data-tauri-drag-region>
              /
            </span>
            <span className="titlebar-context" data-tauri-drag-region title={context}>
              {context}
            </span>
          </>
        )}
      </div>

      <div className="titlebar-controls">
        <button type="button" className="titlebar-btn" title="Réduire" onClick={() => void win?.minimize()}>
          <svg viewBox="0 0 10 10" aria-hidden>
            <path d="M1 5.5h8" />
          </svg>
        </button>
        <button
          type="button"
          className="titlebar-btn"
          title={maximized ? "Restaurer" : "Agrandir"}
          onClick={() => void win?.toggleMaximize()}
        >
          {maximized ? (
            <svg viewBox="0 0 10 10" aria-hidden>
              <rect x="1" y="3" width="6" height="6" rx="1.2" />
              <path d="M3 3V2.2C3 1.5 3.5 1 4.2 1H7.8C8.5 1 9 1.5 9 2.2V5.8C9 6.5 8.5 7 7.8 7H7" />
            </svg>
          ) : (
            <svg viewBox="0 0 10 10" aria-hidden>
              <rect x="1.2" y="1.2" width="7.6" height="7.6" rx="1.4" />
            </svg>
          )}
        </button>
        <button type="button" className="titlebar-btn is-close" title="Fermer" onClick={() => void win?.close()}>
          <svg viewBox="0 0 10 10" aria-hidden>
            <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
