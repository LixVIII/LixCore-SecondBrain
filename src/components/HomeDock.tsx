import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { setUiPref, useUiPrefs } from "../lib/uiPrefs";
import { faviconOf, guessName, normalizeUrl } from "../lib/webApps";
import { LineIcon } from "./LineIcons";

/**
 * Dock de l'accueil : une rangée d'accès rapides vers tes sites (GitHub, Claude, Proxmox…)
 * et tes dossiers locaux. Sites ouverts dans le navigateur par défaut, dossiers dans l'Explorateur.
 */
type Item = ReturnType<typeof useUiPrefs>["dock"][number];

const SUGGEST: Omit<Item, "id">[] = [
  { name: "GitHub", target: "https://github.com", kind: "web" },
  { name: "Claude", target: "https://claude.ai", kind: "web" },
  { name: "YouTube", target: "https://www.youtube.com", kind: "web" },
  { name: "Gmail", target: "https://mail.google.com", kind: "web" },
  { name: "Drive", target: "https://drive.google.com", kind: "web" },
];

/** Icône personnalisée : image (data URL) ou emoji. */
const isImage = (icon?: string) => !!icon && icon.startsWith("data:");

/** Ouvre un raccourci du dock : dossier dans l'Explorateur, site dans le navigateur. */
export function openDockItem(it: Item): Promise<unknown> {
  return it.kind === "folder" ? invoke("open_folder", { path: it.target }) : openUrl(it.target);
}

/** Icône d'un raccourci du dock (aussi utilisée par les tuiles « Mes apps » de l'accueil). */
export function DockIcon({ it }: { it: Item }) {
  const [broken, setBroken] = useState(false);
  if (isImage(it.icon)) return <img className="dz-dock-custom" src={it.icon} alt="" draggable={false} />;
  if (it.icon) return <span className="dz-dock-emoji">{it.icon}</span>;
  if (it.kind === "folder") return <LineIcon name="folders" size={20} />;
  if (broken) return <span className="dz-dock-letter">{it.name.charAt(0).toUpperCase()}</span>;
  return <img src={faviconOf(it.target)} alt="" width={22} height={22} draggable={false} onError={() => setBroken(true)} />;
}

/**
 * Image choisie → petite icône carrée (96 px, PNG) pour ne pas alourdir les réglages.
 * Un petit GIF est gardé tel quel (il reste animé).
 */
export function toIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lecture impossible"));
    reader.onload = () => {
      const src = String(reader.result);
      if ((file.type === "image/gif" && file.size < 400_000) || file.type === "image/svg+xml") return resolve(src);
      const img = new Image();
      img.onerror = () => reject(new Error("Ce fichier n'est pas une image lisible"));
      img.onload = () => {
        const S = 96;
        const c = document.createElement("canvas");
        c.width = S;
        c.height = S;
        const ctx = c.getContext("2d")!;
        const k = Math.min(S / img.width, S / img.height);
        const w = img.width * k;
        const h = img.height * k;
        ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        resolve(c.toDataURL("image/png"));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function HomeDock() {
  const { dock } = useUiPrefs();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [iconFor, setIconFor] = useState<string | null>(null);
  const [emoji, setEmoji] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const update = (id: string, patch: Partial<Item>) => setUiPref("dock", dock.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const target = dock.find((d) => d.id === iconFor) ?? null;

  const add = (it: Omit<Item, "id">) => {
    setUiPref("dock", [...dock, { ...it, id: Math.random().toString(36).slice(2, 10) }]);
    setAdding(false);
    setUrl("");
    setName("");
    setErr("");
  };
  const addUrl = () => {
    const u = normalizeUrl(url);
    if (!u) return setErr("Adresse invalide");
    add({ name: name.trim() || guessName(u), target: u, kind: "web" });
  };
  const addFolder = async () => {
    const dir = await openDialog({ directory: true, title: "Dossier à ajouter au dock" }).catch(() => null);
    if (typeof dir !== "string") return;
    add({ name: name.trim() || dir.split(/[\\/]/).filter(Boolean).pop() || dir, target: dir, kind: "folder" });
  };
  const launch = (it: Item) => {
    if (editing) {
      // En mode Modifier, un clic ouvre le réglage de l'icône et du nom
      setIconFor((cur) => (cur === it.id ? null : it.id));
      setEmoji(it.icon && !isImage(it.icon) ? it.icon : "");
      return;
    }
    if (it.kind === "folder") void invoke("open_folder", { path: it.target }).catch((e) => setErr(String(e)));
    else void openUrl(it.target).catch(() => undefined);
  };
  const remove = (id: string) => setUiPref("dock", dock.filter((d) => d.id !== id));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= dock.length) return;
    const next = [...dock];
    [next[i], next[j]] = [next[j], next[i]];
    setUiPref("dock", next);
  };

  return (
    <div className="dz-dock">
      <div className={`dz-dock-row ${editing ? "is-editing" : ""}`}>
        {dock.map((it, i) => (
          <div key={it.id} className="dz-dock-item" style={{ animationDelay: `${i * 40}ms` }}>
            <button className="dz-dock-btn dz-glow" onClick={() => launch(it)} title={it.kind === "folder" ? it.target : it.target.replace(/^https?:\/\//, "")}>
              <span className="dz-dock-icon">
                <DockIcon it={it} />
              </span>
              <span className="dz-dock-name">{it.name}</span>
            </button>
            {editing && (
              <span className="dz-dock-tools">
                <button onClick={() => move(i, -1)} disabled={i === 0} title="Avancer">
                  ‹
                </button>
                <button onClick={() => remove(it.id)} title="Retirer" className="is-del">
                  ×
                </button>
                <button onClick={() => move(i, 1)} disabled={i === dock.length - 1} title="Reculer">
                  ›
                </button>
              </span>
            )}
          </div>
        ))}
        <button className="dz-dock-btn is-add" onClick={() => setAdding((a) => !a)} title="Ajouter un site ou un dossier">
          <span className="dz-dock-icon">+</span>
          <span className="dz-dock-name">Ajouter</span>
        </button>
        {dock.length > 0 && (
          <button
            className={`dz-dock-edit ${editing ? "is-on" : ""}`}
            onClick={() => {
              setEditing((e) => !e);
              setIconFor(null);
            }}
          >
            {editing ? "Terminé" : "Modifier"}
          </button>
        )}
      </div>

      {editing && !target && dock.length > 0 && <p className="dz-dock-tip">Clique sur un raccourci pour changer son icône ou son nom.</p>}

      {editing && target && (
        <div className="dz-dock-form dz-dock-iconform fx-rise">
          <span className="dz-dock-icon is-preview">
            <DockIcon it={target} />
          </span>
          <input className="is-name" value={target.name} onChange={(e) => update(target.id, { name: e.target.value })} placeholder="Nom" />
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void toIcon(f).then((icon) => update(target.id, { icon })).catch((x) => setErr(String(x instanceof Error ? x.message : x)));
          }} />
          <button className="is-main" onClick={() => fileInput.current?.click()}>
            Image ou GIF…
          </button>
          <input
            className="is-emoji"
            value={emoji}
            maxLength={4}
            placeholder="😀"
            title="Un emoji comme icône (Windows + . pour le clavier d'emojis)"
            onChange={(e) => {
              setEmoji(e.target.value);
              if (e.target.value.trim()) update(target.id, { icon: e.target.value.trim() });
            }}
          />
          {target.icon && (
            <button
              onClick={() => {
                update(target.id, { icon: undefined });
                setEmoji("");
              }}
            >
              Icône d'origine
            </button>
          )}
          <button onClick={() => setIconFor(null)}>OK</button>
          {err && <span className="dz-dock-err">{err}</span>}
        </div>
      )}

      {adding && (
        <div className="dz-dock-form fx-rise">
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addUrl()}
            placeholder="Adresse : github.com, 192.168.1.10:8006…"
            className="is-url"
          />
          <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addUrl()} placeholder="Nom (facultatif)" />
          <button className="is-main" onClick={addUrl}>
            Ajouter le site
          </button>
          <button onClick={() => void addFolder()}>
            <LineIcon name="folders" size={14} /> Un dossier…
          </button>
          {err && <span className="dz-dock-err">{err}</span>}
          <div className="dz-dock-suggest">
            {SUGGEST.filter((s) => !dock.some((d) => d.target === s.target)).map((s) => (
              <button key={s.name} onClick={() => add(s)}>
                + {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
