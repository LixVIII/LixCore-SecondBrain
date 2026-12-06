import { memo, useState } from "react";
import { LineIcon, type LineIconName } from "./LineIcons";
import { faviconOf, type WebApp } from "../lib/webApps";

/**
 * Barre d'outils verticale (façon ruban Obsidian) : chaque fonction de l'app est visible
 * et nommée, accessible en un clic — les raccourcis ne sont qu'un bonus (dans l'info-bulle).
 * Au milieu : « Mes applications » (sites ajoutés par l'utilisateur).
 */
export interface RailItem {
  id: string;
  icon: LineIconName;
  label: string;
  /** Info-bulle : description + raccourci éventuel. */
  hint: string;
  run: () => void;
  active?: boolean;
  /** Pastille (ex. nombre d'idées dans l'Inbox). */
  badge?: number;
}

interface Props {
  top: RailItem[];
  bottom: RailItem[];
  apps?: WebApp[];
  onOpenApp?: (app: WebApp) => void;
  /** Ajouter une app, ou gérer la liste (clic droit sur une app). */
  onManageApps?: (focusId?: string) => void;
}

function Btn({ it }: { it: RailItem }) {
  return (
    <button className={`fx-rail-btn ${it.active ? "is-on" : ""}`} onClick={it.run} title={it.hint}>
      <span className="fx-rail-icon" aria-hidden>
        <LineIcon name={it.icon} size={19} />
        {!!it.badge && <span className="fx-rail-badge">{it.badge > 99 ? "99+" : it.badge}</span>}
      </span>
      <span className="fx-rail-label">{it.label}</span>
    </button>
  );
}

/** Icône personnalisée : image (data URL / adresse) ; sinon c'est un emoji. */
const isImageIcon = (icon: string) => /^(data:|https?:|blob:)/.test(icon);

/**
 * Icône d'une app : l'icône choisie par l'utilisateur (image ou emoji), sinon le favicon du site,
 * ou sa première lettre si le site n'en fournit pas.
 */
export function AppIcon({ app, size = 20 }: { app: WebApp; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (app.icon && !isImageIcon(app.icon)) {
    return (
      <span className="fx-app-emoji" style={{ width: size, height: size, fontSize: size * 0.8 }}>
        {app.icon}
      </span>
    );
  }
  if (app.icon?.startsWith("data:")) {
    return <img className="fx-app-img is-custom" src={app.icon} width={size} height={size} alt="" draggable={false} />;
  }
  if (broken) {
    return (
      <span className="fx-app-letter" style={{ width: size, height: size, fontSize: size * 0.55 }}>
        {app.name.charAt(0).toUpperCase()}
      </span>
    );
  }
  return <img className="fx-app-img" src={app.icon || faviconOf(app.url)} width={size} height={size} alt="" onError={() => setBroken(true)} draggable={false} />;
}

export const ToolRail = memo(function ToolRail({ top, bottom, apps = [], onOpenApp, onManageApps }: Props) {
  return (
    <nav className="fx-rail ui-panel" aria-label="Outils">
      <div className="fx-rail-group">
        {top.map((it) => (
          <Btn key={it.id} it={it} />
        ))}
      </div>

      {onManageApps && (
        <div className="fx-rail-group fx-rail-apps">
          <span className="fx-rail-sep" aria-hidden />
          {apps.map((a) => (
            <button
              key={a.id}
              className="fx-rail-btn"
              onClick={() => onOpenApp?.(a)}
              onContextMenu={(e) => {
                e.preventDefault();
                onManageApps(a.id);
              }}
              title={`${a.name} — ${a.url}\nClic droit : renommer, retirer, ranger`}
            >
              <span className="fx-rail-icon" aria-hidden>
                <AppIcon app={a} />
              </span>
              <span className="fx-rail-label">{a.name}</span>
            </button>
          ))}
          <button className="fx-rail-btn fx-rail-add" onClick={() => onManageApps()} title="Ajouter une application (Gmail, Notion, Agenda… n'importe quel site)">
            <span className="fx-rail-icon fx-rail-add-icon" aria-hidden>
              +
            </span>
            <span className="fx-rail-label">{apps.length ? "Apps" : "Ajouter"}</span>
          </button>
        </div>
      )}

      <div className="fx-rail-group">
        {bottom.map((it) => (
          <Btn key={it.id} it={it} />
        ))}
      </div>
    </nav>
  );
});
