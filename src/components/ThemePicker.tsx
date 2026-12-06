import { useEffect, useRef, useState } from "react";
import { getCustomTheme, setUiTheme, styleOf, UI_THEMES, useUiTheme, type UiTheme } from "../lib/uiTheme";
import { openCustomThemeEditor } from "./CustomThemeEditor";
import { setUiPref, useUiPrefs } from "../lib/uiPrefs";

const ANIMATED = new Set(["obsidian", "matrix", "space", "oled", "aurora", "synthwave", "ocean"]);
const STYLE_LABEL: Record<string, string> = {
  glass: "verre",
  liquid: "fluide",
  color: "vif",
  obsidian: "reflets",
  matrix: "terminal",
  space: "étoiles",
  oled: "OLED",
  aurora: "aurore",
  synthwave: "rétro néon",
  ocean: "sous-marin",
};

/** Mini aperçu d'un thème : panneau, zone d'écriture, accent (et halos pour les ambiances). */
function Swatch({ t, active }: { t: UiTheme; active: boolean }) {
  const style = styleOf(t);
  const fancy = style !== "solid";
  return (
    <span
      className={`relative h-9 w-full overflow-hidden rounded-lg transition-all duration-200 group-hover:-translate-y-0.5 ${
        active ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-950" : "ring-1 ring-white/10"
      }`}
      style={{
        background: fancy
          ? `radial-gradient(circle at 15% 20%, ${t.accent}aa, transparent 55%), radial-gradient(circle at 85% 90%, ${t.accent2}aa, transparent 55%), radial-gradient(circle at 80% 10%, ${t.accent3 ?? t.accent2}77, transparent 50%), ${t.bg}`
          : t.panel,
      }}
    >
      <span
        className={`absolute inset-y-1 right-1 w-1/2 rounded-md ${style === "glass" || style === "liquid" ? "backdrop-blur-sm" : ""}`}
        style={{ background: t.editor, border: fancy ? "1px solid rgb(255 255 255 / 0.14)" : undefined }}
      />
      <span
        className="absolute bottom-1.5 left-1.5 h-1.5 w-1/3 rounded-full"
        style={{ background: `linear-gradient(90deg, ${t.accent}, ${t.accent2})` }}
      />
      <span className="absolute top-1.5 left-1.5 h-1 w-1/4 rounded-full bg-white/30" />
      {style === "liquid" && <span className="ui-swatch-flow absolute inset-0" />}
    </span>
  );
}

/** Grille des thèmes d'interface (menus, panneaux, éditeur — jamais la 3D). */
export function UiThemeGrid({ columns = 4 }: { columns?: number }) {
  const current = useUiTheme();
  const custom = getCustomTheme();
  const groups: [string, UiTheme[]][] = [
    ["Animés", UI_THEMES.filter((t) => ANIMATED.has(styleOf(t)))],
    ["Ambiances", UI_THEMES.filter((t) => styleOf(t) !== "solid" && !ANIMATED.has(styleOf(t)))],
    ["Classiques", UI_THEMES.filter((t) => styleOf(t) === "solid")],
  ];
  return (
    <div className="space-y-3">
      {groups.map(([title, list]) => (
        <div key={title}>
          <p className="mb-1.5 text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">{title}</p>
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {list.map((t) => {
              const active = current.id === t.id;
              const s = STYLE_LABEL[styleOf(t)];
              return (
                <button
                  key={t.id}
                  onClick={() => setUiTheme(t.id)}
                  title={`Thème d'interface ${t.name}${s ? ` (${s})` : ""}`}
                  className="group flex flex-col items-center gap-1"
                >
                  <Swatch t={t} active={active} />
                  <span className={`text-[10.5px] ${active ? "font-medium text-white" : "text-zinc-400 group-hover:text-zinc-200"}`}>
                    {t.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div>
        <p className="mb-1.5 text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">Le tien</p>
        <div className="ct-tile-row">
          <button
            className={`ct-tile ${current.id === "custom" ? "is-on" : ""}`}
            onClick={() => setUiTheme("custom")}
            title="Ton thème : couleurs, image / GIF / vidéo de fond, effet animé"
            style={{ background: `linear-gradient(135deg, ${custom.accent}55, ${custom.accent2}55), ${custom.bg}` }}
          >
            <span>Personnalisé</span>
            {custom.media && <i>{custom.media.kind === "video" ? "vidéo" : "image"}</i>}
          </button>
          <button
            className="ct-edit"
            onClick={() => {
              setUiTheme("custom");
              openCustomThemeEditor();
            }}
          >
            Modifier…
          </button>
        </div>
      </div>
    </div>
  );
}

/** Bouton « Thème » de la barre du haut : choisir le thème d'interface depuis n'importe quelle vue. */
export function ThemePickerButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = useUiTheme();
  const prefs = useUiPrefs();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Thème de l'interface"
        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
          open ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 text-white" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"
        }`}
      >
        <span
          className="h-2.5 w-2.5 rounded-full"
          style={{ background: `linear-gradient(135deg, ${current.accent}, ${current.accent2})` }}
        />
        Thème
      </button>
      {open && (
        <div className="brain-panel anim-menu absolute top-full right-0 z-50 mt-2 w-80 p-3">
          <p className="mb-3 text-[11px] text-zinc-400">
            Style de l'interface : menus, panneaux, barres d'outils et fond de l'éditeur.
            <br />
            <span className="text-zinc-500">Les couleurs de la 3D se règlent dans View › Couleurs.</span>
          </p>
          <UiThemeGrid />
          <label className="fx-toggle mt-3 border-t border-white/5 pt-3">
            <input type="checkbox" checked={prefs.intro} onChange={(e) => setUiPref("intro", e.target.checked)} />
            <span>Animation d'ouverture au lancement</span>
          </label>
        </div>
      )}
    </div>
  );
}
