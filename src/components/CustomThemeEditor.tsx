import { useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { cleanCustomMedia, saveCustomMedia } from "../lib/customBg";
import { getCustomTheme, setCustomTheme, setUiTheme, useUiTheme, type CustomFx } from "../lib/uiTheme";

/**
 * Éditeur du thème personnalisé : couleurs, fond (image, GIF animé ou vidéo), assombrissement,
 * transparence des panneaux, verre, effet animé. Tout s'applique en direct.
 */
const FX: { id: CustomFx; label: string }[] = [
  { id: "none", label: "Aucun" },
  { id: "stars", label: "Étoiles" },
  { id: "bokeh", label: "Bulles de lumière" },
  { id: "aurora", label: "Aurore" },
  { id: "rain", label: "Pluie" },
];
const PRESETS: { name: string; accent: string; accent2: string; bg: string; panel: string }[] = [
  { name: "Ambre", accent: "#f59e0b", accent2: "#ec4899", bg: "#0b0b12", panel: "#14141c" },
  { name: "Menthe", accent: "#34d399", accent2: "#22d3ee", bg: "#06110e", panel: "#0c1a16" },
  { name: "Lavande", accent: "#c4b5fd", accent2: "#f0abfc", bg: "#0d0a14", panel: "#171222" },
  { name: "Corail", accent: "#fb7185", accent2: "#fdba74", bg: "#120a0b", panel: "#1d1214" },
  { name: "Glacier", accent: "#7dd3fc", accent2: "#a5b4fc", bg: "#070b12", panel: "#0f1520" },
];

export function CustomThemeEditor({ onClose }: { onClose: () => void }) {
  useUiTheme(); // se met à jour quand le thème change
  const c = getCustomTheme();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const media = await saveCustomMedia(file);
      setCustomTheme({ media });
      setUiTheme("custom");
      void cleanCustomMedia(media.file);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const color = (label: string, key: "accent" | "accent2" | "bg" | "panel") => (
    <label className="ct-color">
      <input type="color" value={c[key]} onChange={(e) => setCustomTheme({ [key]: e.target.value })} />
      <span>{label}</span>
    </label>
  );

  return createPortal(
    <div className="ct-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ct anim-menu">
        <header className="ct-head">
          <b>Thème personnalisé</b>
          <span>Tout s'applique en direct.</span>
          <button className="fx-icon-btn ml-auto" onClick={onClose} title="Fermer">
            ✕
          </button>
        </header>

        <div className="ct-body">
          <p className="ct-label">Fond : image, GIF animé ou vidéo</p>
          <div className="ct-media">
            <div className="ct-media-info">
              {c.media ? (
                <>
                  <b>{c.media.kind === "video" ? "Vidéo" : /\.gif$/i.test(c.media.file) ? "GIF animé" : "Image"}</b> en fond
                </>
              ) : (
                "Aucun : couleur de fond seule"
              )}
            </div>
            <input ref={input} type="file" accept="image/*,video/mp4,video/webm" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            <button className="ct-btn is-main" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Copie…" : c.media ? "Changer…" : "Choisir un fichier…"}
            </button>
            {c.media && (
              <button
                className="ct-btn"
                onClick={() => {
                  setCustomTheme({ media: null });
                  void cleanCustomMedia(null);
                }}
              >
                Retirer
              </button>
            )}
          </div>
          {err && <p className="ct-err">{err}</p>}
          <p className="ct-hint">Le fichier est copié dans le dossier de l'app (pas dans ton vault). Une vidéo ou un gros GIF consomme un peu plus de processeur.</p>

          <label className="ct-range">
            <span>Assombrir le fond</span>
            <input type="range" min={0} max={85} value={c.dim} onChange={(e) => setCustomTheme({ dim: Number(e.target.value) })} />
            <i>{c.dim} %</i>
          </label>
          <label className="ct-range">
            <span>Opacité des panneaux</span>
            <input type="range" min={20} max={100} value={c.panelAlpha} onChange={(e) => setCustomTheme({ panelAlpha: Number(e.target.value) })} />
            <i>{c.panelAlpha} %</i>
          </label>
          <label className="ct-check">
            <input type="checkbox" checked={c.glass} onChange={(e) => setCustomTheme({ glass: e.target.checked })} />
            Panneaux en verre dépoli (léger flou)
          </label>

          <p className="ct-label">Couleurs</p>
          <div className="ct-colors">
            {color("Accent", "accent")}
            {color("Accent 2", "accent2")}
            {color("Fond", "bg")}
            {color("Panneaux", "panel")}
          </div>
          <div className="ct-presets">
            {PRESETS.map((p) => (
              <button key={p.name} onClick={() => setCustomTheme({ accent: p.accent, accent2: p.accent2, bg: p.bg, panel: p.panel })} title={p.name}>
                <span style={{ background: `linear-gradient(135deg, ${p.accent}, ${p.accent2})` }} />
                {p.name}
              </button>
            ))}
          </div>

          <p className="ct-label">Effet animé par-dessus</p>
          <div className="ct-fx">
            {FX.map((f) => (
              <button key={f.id} className={c.fx === f.id ? "is-on" : ""} onClick={() => setCustomTheme({ fx: f.id })}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* L'éditeur vit en dehors du menu des thèmes (qui se ferme au premier clic ailleurs) :
   un petit interrupteur global, affiché par <CustomThemeEditorHost /> dans l'app. */
let open = false;
const subs = new Set<() => void>();
const setOpen = (v: boolean) => {
  open = v;
  subs.forEach((l) => l());
};
export const openCustomThemeEditor = () => setOpen(true);

export function CustomThemeEditorHost() {
  const isOpen = useSyncExternalStore(
    (l) => {
      subs.add(l);
      return () => subs.delete(l);
    },
    () => open,
  );
  return isOpen ? <CustomThemeEditor onClose={() => setOpen(false)} /> : null;
}
