import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LineIcon } from "./LineIcons";
import { AppIcon } from "./ToolRail";
import { guessName, newAppId, normalizeUrl, type WebApp } from "../lib/webApps";
import { toIcon } from "./HomeDock";

/**
 * « Mes applications » : ajouter n'importe quel site, avec son icône personnalisée (image / GIF de
 * l'ordinateur, ou emoji ; sinon l'icône du site), renommer, changer l'adresse, ranger, retirer.
 * Aucune app proposée d'office. Les apps s'ouvrent dans une fenêtre isolée.
 */

/** Choix de l'icône d'une app : image de l'ordinateur, emoji, ou icône du site (par défaut). */
function IconPicker({ app, onChange, label }: { app: WebApp; onChange: (icon: string | undefined) => void; label?: boolean }) {
  /** Menu ouvert : position à l'écran (fixe → jamais rogné par la fenêtre qui défile). */
  const [open, setOpen] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const [emoji, setEmoji] = useState("");
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(null);
    };
    const shut = () => setOpen(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("resize", shut);
    window.addEventListener("scroll", shut, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("resize", shut);
      window.removeEventListener("scroll", shut, true);
    };
  }, [open]);
  return (
    <div className="wa-iconpick" ref={box}>
      <button
        type="button"
        className={`wa-iconbtn ${label ? "has-label" : ""}`}
        onClick={(e) => {
          if (open) return setOpen(null);
          const r = e.currentTarget.getBoundingClientRect();
          // en bas de l'écran : le menu s'ouvre vers le haut
          const up = window.innerHeight - r.bottom < 190;
          setOpen({ x: Math.min(r.left, window.innerWidth - 262), y: up ? r.top - 6 : r.bottom + 6, up });
        }}
        title="Choisir l'icône"
      >
        {app.icon || app.url ? <AppIcon app={app} size={20} /> : <LineIcon name="sparkles" size={16} />}
        {label && <span>Icône</span>}
      </button>
      {open &&
        // à la racine de la page : jamais rogné par la fenêtre qui défile, ni décalé par son animation
        createPortal(
        <div
          ref={pop}
          className="wa-iconpop"
          role="dialog"
          aria-label="Icône de l'app"
          style={{ left: open.x, top: open.up ? undefined : open.y, bottom: open.up ? window.innerHeight - open.y : undefined }}
        >
          <button type="button" className="wa-iconopt" onClick={() => file.current?.click()}>
            <LineIcon name="filePlus" size={14} /> Image ou GIF de l'ordinateur…
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                onChange(await toIcon(f));
                setErr("");
                setOpen(null);
              } catch (x) {
                setErr(String((x as Error).message ?? x));
              }
            }}
          />
          <form
            className="wa-iconemoji"
            onSubmit={(e) => {
              e.preventDefault();
              const v = emoji.trim();
              if (!v) return;
              onChange(Array.from(v).slice(0, 2).join(""));
              setEmoji("");
              setOpen(null);
            }}
          >
            <input className="wa-input" placeholder="Emoji (ex. 🎮)" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
            <button type="submit" className="wa-iconopt is-small" disabled={!emoji.trim()}>
              OK
            </button>
          </form>
          {app.icon && (
            <button
              type="button"
              className="wa-iconopt"
              onClick={() => {
                onChange(undefined);
                setOpen(null);
              }}
            >
              ↺ Icône du site
            </button>
          )}
          {err && <p className="wa-error">{err}</p>}
        </div>
          ,
          document.body,
        )}
    </div>
  );
}
interface Props {
  apps: WebApp[];
  /** App mise en avant (clic droit dans le ruban). */
  focusId?: string;
  onChange: (apps: WebApp[]) => void;
  onOpen: (app: WebApp) => void;
  onRemoved: (id: string) => void;
  onClose: () => void;
}

export function WebAppsModal({ apps, focusId, onChange, onOpen, onRemoved, onClose }: Props) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  /** Icône choisie pour la nouvelle app (avant de l'ajouter). */
  const [newIcon, setNewIcon] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    if (!focusId) urlRef.current?.focus();
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, focusId]);

  const add = (rawName: string, rawUrl: string) => {
    const u = normalizeUrl(rawUrl);
    if (!u) {
      setError("Adresse invalide : par exemple mail.google.com ou https://notion.so");
      return;
    }
    if (apps.some((a) => a.url === u)) {
      setError("Cette app est déjà dans ta liste.");
      return;
    }
    onChange([...apps, { id: newAppId(), name: rawName.trim() || guessName(u), url: u, ...(newIcon ? { icon: newIcon } : {}) }]);
    setName("");
    setUrl("");
    setNewIcon(undefined);
    setError(null);
  };

  const patch = (id: string, p: Partial<WebApp>) => onChange(apps.map((a) => (a.id === id ? { ...a, ...p } : a)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= apps.length) return;
    const next = [...apps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const remove = (id: string) => {
    onChange(apps.filter((a) => a.id !== id));
    onRemoved(id);
  };

  const draft: WebApp = { id: "draft", name: name || "App", url: normalizeUrl(url) ?? "", ...(newIcon ? { icon: newIcon } : {}) };

  return (
    <div className="fx-db-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wa anim-fade-up">
        <header className="wa-head">
          <span className="text-sm font-semibold text-zinc-100">Mes applications</span>
          <span className="text-xs text-zinc-500">N'importe quel site, ouvert dans Second Brain. Ta connexion est retenue.</span>
          <button className="fx-icon-btn ml-auto" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>

        <div className="wa-body">
          {/* Ajouter */}
          <form
            className="wa-add"
            onSubmit={(e) => {
              e.preventDefault();
              add(name, url);
            }}
          >
            <IconPicker app={draft} onChange={setNewIcon} label />
            <input ref={urlRef} className="wa-input is-url" placeholder="Adresse du site (ex. monsite.com)" value={url} onChange={(e) => setUrl(e.target.value)} />
            <input className="wa-input" placeholder="Nom (facultatif)" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="ui-accent-btn rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40" disabled={!url.trim()}>
              Ajouter
            </button>
          </form>
          {error && <p className="wa-error">{error}</p>}


          <p className="wa-label">Tes apps {apps.length > 0 && <span className="opacity-60">· {apps.length}</span>}</p>
          {apps.length === 0 ? (
            <p className="wa-empty">Aucune app pour l'instant : entre l'adresse d'un site ci-dessus, choisis son icône si tu veux, puis Ajouter.</p>
          ) : (
            <ul className="wa-list">
              {apps.map((a, i) => (
                <li key={a.id} className={`wa-row ${a.id === focusId ? "is-focus" : ""}`}>
                  <IconPicker app={a} onChange={(icon) => onChange(apps.map((x) => (x.id === a.id ? (icon ? { ...x, icon } : (({ icon: _old, ...rest }) => rest)(x)) : x)))} />
                  <input className="wa-input is-name" value={a.name} onChange={(e) => patch(a.id, { name: e.target.value })} title="Nom affiché dans le ruban" />
                  <input
                    className="wa-input is-url"
                    defaultValue={a.url}
                    onBlur={(e) => {
                      const u = normalizeUrl(e.target.value);
                      if (u) patch(a.id, { url: u });
                      else e.target.value = a.url;
                    }}
                    title="Adresse du site"
                  />
                  <button className="dz-icon-btn" onClick={() => onOpen(a)} title="Ouvrir">
                    <LineIcon name="eye" size={14} />
                  </button>
                  <button className="dz-icon-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Monter dans le ruban">
                    <LineIcon name="arrowUp" size={13} />
                  </button>
                  <button className="dz-icon-btn" disabled={i === apps.length - 1} onClick={() => move(i, 1)} title="Descendre dans le ruban">
                    <LineIcon name="arrowDown" size={13} />
                  </button>
                  <button className="dz-icon-btn wa-del" onClick={() => remove(a.id)} title="Retirer du ruban">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="wa-note">
            Ces sites s'ouvrent dans une fenêtre à part, <b>isolée</b> : ils n'ont aucun accès à tes fiches ni à ton disque. Second Brain affiche le site,
            mais ne lit pas son contenu.
          </p>
        </div>
      </div>
    </div>
  );
}
