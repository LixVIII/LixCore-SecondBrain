import { createContext, memo, useContext, useEffect, useState, type ReactNode } from "react";
import {
  applyTheme,
  DEFAULT_BRAIN_SETTINGS,
  MAX_DENSITY,
  SWATCHES,
  THEMES,
  type BrainTheme,
  type BrainSettings,
  type ColorBy,
  type FolderLinkSettings,
  type GradientAxis,
  type FolderLinkStyle,
  type CrossLinkMode,
} from "../../lib/brainSettings";
import {
  DEFAULT_SHAPE_OPTIONS,
  SHAPE_OPTION_UI,
  SHAPES,
  SHAPE_SPECS,
  type ShapeId,
  type ShapeOptions,
} from "../../lib/brainLayout";
import { ChevronIcon } from "../icons";
import { UiThemeGrid } from "../ThemePicker";
import { useUiTheme } from "../../lib/uiTheme";

const SHAPE_ICONS: Record<ShapeId, string> = {
  brain: "🧠",
  clusters: "✺",
  blackhole: "🕳️",
  galaxy: "🌌",
  dna: "🧬",
  sphere: "✦",
  tree: "🌳",
  solar: "🪐",
  tesseract: "🧊",
  orbital: "⚛️",
  vortex: "🌪️",
  torus: "🍩",
};

interface ViewPanelProps {
  settings: BrainSettings;
  onChange: (patch: Partial<BrainSettings>) => void;
  onClose: () => void;
}

/* =========================================================
 * Mise en page du panneau : sections repliées / masquées (mémorisé)
 * ========================================================= */

type SectionId = "themes" | "form" | "shape" | "colors" | "root" | "folderLinks" | "show" | "motion" | "drawn";

const SECTION_LABELS: Record<SectionId, string> = {
  themes: "Thème de l'interface",
  form: "Forme",
  shape: "Réglages de la forme",
  colors: "Couleurs",
  root: "MAIN · racine",
  folderLinks: "Liens du dossier",
  show: "Éléments affichés",
  motion: "Mouvement",
  drawn: "Rendu",
};

interface PanelLayout {
  collapsed: SectionId[];
  hidden: SectionId[];
}

const LAYOUT_KEY = "secondBrain.viewPanelLayout";
const DEFAULT_LAYOUT: PanelLayout = { collapsed: ["root", "folderLinks", "motion", "drawn"], hidden: [] };

function loadLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (raw) return { ...DEFAULT_LAYOUT, ...(JSON.parse(raw) as Partial<PanelLayout>) };
  } catch {
    /* mise en page illisible */
  }
  return DEFAULT_LAYOUT;
}

const LayoutCtx = createContext<{
  layout: PanelLayout;
  editing: boolean;
  toggleCollapsed: (id: SectionId) => void;
  toggleHidden: (id: SectionId) => void;
} | null>(null);

function Section({
  id,
  icon,
  summary,
  children,
}: {
  id: SectionId;
  icon: string;
  /** Petit résumé affiché à droite quand la section est repliée. */
  summary?: ReactNode;
  children: ReactNode;
}) {
  const ctx = useContext(LayoutCtx)!;
  const hidden = ctx.layout.hidden.includes(id);
  const open = !ctx.layout.collapsed.includes(id);
  if (hidden && !ctx.editing) return null;

  return (
    <section className={`border-t border-white/[0.06] first:border-t-0 ${hidden ? "opacity-40" : ""}`}>
      <div className="flex items-center">
        <button
          onClick={() => ctx.toggleCollapsed(id)}
          className="group flex min-w-0 flex-1 items-center gap-2 px-4 py-2.5 text-left"
          aria-expanded={open}
        >
          <span className="w-4 text-center text-[13px]">{icon}</span>
          <span className="flex-1 truncate text-[12px] font-semibold tracking-wide text-zinc-200 group-hover:text-white">
            {SECTION_LABELS[id]}
          </span>
          {!open && summary && <span className="max-w-24 truncate text-[11px] text-zinc-500">{summary}</span>}
          <span className="text-zinc-500 group-hover:text-zinc-300">
            <ChevronIcon open={open} />
          </span>
        </button>
        {ctx.editing && (
          <button
            onClick={() => ctx.toggleHidden(id)}
            title={hidden ? "Afficher cette section" : "Masquer cette section"}
            className={`mr-3 flex h-6 w-6 items-center justify-center rounded-md text-[13px] transition ${
              hidden ? "bg-white/5 text-zinc-500 hover:text-zinc-200" : "bg-[var(--accent)]/20 text-white hover:bg-[var(--accent)]/35"
            }`}
          >
            {hidden ? "🙈" : "👁"}
          </button>
        )}
      </div>
      {open && <div className="anim-tree-in space-y-3 px-4 pb-4">{children}</div>}
    </section>
  );
}

/* =========================================================
 * Contrôles
 * ========================================================= */

function Slider({
  label,
  value,
  min,
  max,
  right,
  step = 0.01,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  right?: string;
  step?: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
        <span className="text-zinc-300">{label}</span>
        <span className="text-[11px] font-medium text-zinc-400 tabular-nums">{right ?? `${Math.round(value * 100)}%`}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="brain-range w-full"
        style={{ ["--fill" as string]: `${pct}%` }}
      />
    </label>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 text-left text-[12px]"
      aria-pressed={checked}
    >
      <span>
        <span className="text-zinc-300">{label}</span>
        {hint && <span className="block text-[10.5px] leading-snug text-zinc-500">{hint}</span>}
      </span>
      <span
        className={`relative h-[18px] w-8 shrink-0 rounded-full transition ${
          checked ? "bg-[var(--accent)] shadow-[0_0_10px_var(--accent)]" : "bg-white/15"
        }`}
      >
        <span
          className={`absolute top-[3px] h-3 w-3 rounded-full bg-white shadow transition-all ${checked ? "left-[17px]" : "left-[3px]"}`}
        />
      </span>
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg bg-white/[0.06] p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          title={o.hint}
          onClick={() => onChange(o.id)}
          className={`min-w-0 flex-1 truncate rounded-md px-0.5 py-1.5 text-[11.5px] transition ${
            value === o.id ? "bg-[var(--accent)]/25 font-medium text-white shadow-inner" : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const RAINBOW_BG = "conic-gradient(#ff3b30, #ffcc00, #34c759, #32ade6, #a855f7, #ff2d92, #ff3b30)";

/** Rangée de pastilles + pipette de couleur libre. */
function ColorRow({
  value,
  onPick,
  allowRainbow = false,
  extra,
}: {
  value: string;
  onPick: (color: string) => void;
  allowRainbow?: boolean;
  extra?: ReactNode;
}) {
  const custom = value.startsWith("#") && !SWATCHES.includes(value);
  return (
    <div className="flex flex-wrap gap-1.5">
      {extra}
      {SWATCHES.filter((sw) => allowRainbow || sw !== "rainbow").map((sw) => (
        <button
          key={sw}
          onClick={() => onPick(sw)}
          title={sw === "rainbow" ? "Multicolore" : sw}
          className={`h-[22px] w-[22px] rounded-md transition ${
            value === sw ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-950" : "hover:scale-110"
          }`}
          style={{ background: sw === "rainbow" ? RAINBOW_BG : sw, boxShadow: sw === "rainbow" ? undefined : `0 0 8px ${sw}70` }}
        />
      ))}
      <label
        title="Couleur personnalisée"
        className={`relative h-[22px] w-[22px] cursor-pointer overflow-hidden rounded-md text-center text-[12px] leading-[20px] transition ${
          custom ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-950" : "border border-dashed border-white/30 text-zinc-400 hover:text-white"
        }`}
        style={custom ? { background: value, boxShadow: `0 0 8px ${value}70` } : undefined}
      >
        {custom ? "" : "+"}
        <input
          type="color"
          value={value.startsWith("#") ? value : "#818cf8"}
          onChange={(e) => onPick(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

const Field = ({ label, right, children }: { label: string; right?: ReactNode; children: ReactNode }) => (
  <div>
    <div className="mb-1.5 flex items-center justify-between text-[12px]">
      <span className="text-zinc-300">{label}</span>
      {right && <span className="text-[11px] text-zinc-500 uppercase">{right}</span>}
    </div>
    {children}
  </div>
);

/** Le thème est « actif » si ses couleurs principales correspondent aux réglages actuels. */
function isThemeActive(s: BrainSettings, t: BrainTheme): boolean {
  const p = t.patch;
  if (p.colorBy !== s.colorBy) return false;
  if (p.colorBy === "folder") return s.rootColor === p.rootColor && s.glow === p.glow;
  return p.color === s.color && (p.colorBy !== "gradient" || p.color2 === s.color2);
}

const LINK_STYLES: { id: FolderLinkStyle; label: string; hint: string }[] = [
  { id: "web", label: "Toile", hint: "Chaque fiche reliée à ses voisines" },
  { id: "star", label: "Étoile", hint: "Toutes les fiches reliées au cœur du dossier" },
  { id: "chain", label: "Chaîne", hint: "Les fiches reliées dans l'ordre chronologique" },
];

/* =========================================================
 * Panneau
 * ========================================================= */

function ViewPanelInner({ settings: s, onChange, onClose }: ViewPanelProps) {
  const [layout, setLayout] = useState<PanelLayout>(loadLayout);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* stockage indisponible */
    }
  }, [layout]);

  const toggle = (key: keyof PanelLayout) => (id: SectionId) =>
    setLayout((l) => ({ ...l, [key]: l[key].includes(id) ? l[key].filter((x) => x !== id) : [...l[key], id] }));

  const ui = SHAPE_OPTION_UI[s.shape];
  const o = s.shapeOptions[s.shape];
  const setShapeOpt = (patch: Partial<ShapeOptions>) =>
    onChange({ shapeOptions: { ...s.shapeOptions, [s.shape]: { ...o, ...patch } } });
  const f = s.folderLinks;
  const setLinks = (patch: Partial<FolderLinkSettings>) => onChange({ folderLinks: { ...f, ...patch } });
  const activeTheme = THEMES.find((t) => isThemeActive(s, t));
  const uiTheme = useUiTheme();
  const allIds = Object.keys(SECTION_LABELS) as SectionId[];

  return (
    <LayoutCtx.Provider value={{ layout, editing, toggleCollapsed: toggle("collapsed"), toggleHidden: toggle("hidden") }}>
      <div className="brain-panel anim-panel-right pointer-events-auto absolute top-3 right-3 flex max-h-[calc(100%-1.5rem)] w-[19rem] flex-col">
        {/* En-tête */}
        <div className="flex items-center gap-1 border-b border-white/[0.06] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-white">Affichage</p>
            <p className="truncate text-[11px] text-zinc-500">
              {SHAPE_ICONS[s.shape]} {SHAPE_SPECS[s.shape].label}
              {activeTheme ? ` · couleurs ${activeTheme.name}` : ""}
            </p>
          </div>
          <button
            onClick={() => setLayout((l) => ({ ...l, collapsed: l.collapsed.length >= allIds.length - 1 ? [] : allIds }))}
            title="Tout replier / tout déplier"
            className="rounded-md px-2 py-1 text-[11px] text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            ⇕
          </button>
          <button
            onClick={() => setEditing((e) => !e)}
            title="Choisir les sections affichées"
            className={`rounded-md px-2 py-1 text-[11px] transition ${
              editing ? "bg-[var(--accent)]/25 text-white" : "text-zinc-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            {editing ? "✓ Terminé" : "Personnaliser"}
          </button>
          <button onClick={onClose} className="rounded-md px-1.5 py-1 text-zinc-500 hover:bg-white/10 hover:text-white" title="Fermer">
            ✕
          </button>
        </div>
        {editing && (
          <p className="border-b border-white/[0.06] bg-[var(--accent)]/10 px-4 py-2 text-[11px] leading-snug text-zinc-300">
            Clique sur 👁 pour masquer les sections dont tu ne te sers pas. Elles restent disponibles ici.
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* ---------- Thèmes : interface seulement (menus, panneaux, éditeur) ---------- */}
          <Section id="themes" icon="🎨" summary={uiTheme.name}>
            <p className="text-[11px] leading-snug text-zinc-500">
              Style de l'interface uniquement. Les nœuds et liens 3D se règlent dans « Couleurs ».
            </p>
            <UiThemeGrid />
          </Section>

          {/* ---------- Forme ---------- */}
          <Section id="form" icon="◇" summary={SHAPE_SPECS[s.shape].label}>
            <div className="grid grid-cols-4 gap-1.5">
              {SHAPES.map((shape) => {
                const active = s.shape === shape;
                return (
                  <button
                    key={shape}
                    onClick={() => onChange({ shape })}
                    title={SHAPE_SPECS[shape].label}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-0.5 py-2 transition-all duration-200 ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)]/15 text-white shadow-[0_0_14px_-2px_var(--accent)]"
                        : "border-white/[0.06] text-zinc-400 hover:-translate-y-0.5 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    <span className="text-[17px] leading-none">{SHAPE_ICONS[shape]}</span>
                    <span className="w-full truncate text-center text-[10px]">{SHAPE_SPECS[shape].label}</span>
                  </button>
                );
              })}
            </div>
            <Slider label="Écartement (Spread)" value={s.spread} min={0} max={1} onChange={(spread) => onChange({ spread })} />
          </Section>

          {/* ---------- Réglages propres à la forme ---------- */}
          <Section id="shape" icon="⚙" summary={SHAPE_SPECS[s.shape].label}>
            <Slider label="Taille" value={o.scale} min={0.5} max={2} onChange={(scale) => setShapeOpt({ scale })} />
            <Slider
              label="Rotation propre"
              value={o.spin}
              min={0}
              max={2}
              right={o.spin === 0 ? "arrêt" : `${o.spin.toFixed(2)} rad/s`}
              onChange={(spin) => setShapeOpt({ spin: Math.round(spin * 100) / 100 })}
            />
            <Slider label="Inclinaison" value={o.tilt} min={-90} max={90} step={1} right={`${Math.round(o.tilt)}°`} onChange={(tilt) => setShapeOpt({ tilt })} />
            <Slider label={ui.dust} value={o.dust} min={0} max={2.5} onChange={(dust) => setShapeOpt({ dust })} />
            {ui.accent && <Slider label={ui.accent} value={o.accent} min={0} max={2.5} onChange={(accent) => setShapeOpt({ accent })} />}
            {ui.detail && (
              <Slider
                label={ui.detail.label}
                value={o.detail}
                min={ui.detail.min}
                max={ui.detail.max}
                step={ui.detail.step}
                right={`${o.detail}${ui.detail.unit}`}
                onChange={(detail) => setShapeOpt({ detail })}
              />
            )}
            <button
              onClick={() => onChange({ shapeOptions: { ...s.shapeOptions, [s.shape]: DEFAULT_SHAPE_OPTIONS[s.shape] } })}
              className="text-[11px] text-zinc-500 transition hover:text-zinc-200"
            >
              ↺ Réglages par défaut de la forme
            </button>
          </Section>

          {/* ---------- Couleurs ---------- */}
          <Section
            id="colors"
            icon="🌈"
            summary={{ one: "unie", gradient: "dégradé", folder: "par dossier", time: "par date", level: "par niveau" }[s.colorBy]}
          >
            {/* Préréglages de couleurs 3D (nœuds, halo de MAIN, liens) : l'interface n'est pas touchée */}
            <Field label="Préréglages 3D" right={activeTheme?.name ?? "perso"}>
              <div className="grid grid-cols-8 gap-1">
                {THEMES.map((t) => {
                  const active = activeTheme?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => onChange(applyTheme(s, t))}
                      title={`Couleurs 3D « ${t.name} »`}
                      className={`h-6 rounded-md transition hover:-translate-y-0.5 ${
                        active ? "ring-2 ring-white ring-offset-1 ring-offset-zinc-950" : "ring-1 ring-white/10"
                      }`}
                      style={{ background: t.preview }}
                    />
                  );
                })}
              </div>
            </Field>
            <Segmented<ColorBy>
              value={s.colorBy}
              onChange={(colorBy) => onChange({ colorBy })}
              options={[
                { id: "one", label: "Unie" },
                { id: "gradient", label: "Dégradé", hint: "Dual color : 2 couleurs" },
                { id: "folder", label: "Dossiers" },
                { id: "time", label: "Date" },
                { id: "level", label: "Niveaux", hint: "Une couleur pour MAIN, les dossiers, les sous-dossiers et les fiches" },
              ]}
            />
            {s.colorBy === "level" && (
              <>
                {(
                  [
                    ["root", "◉ Racine (MAIN)"],
                    ["folder", "🗂 Dossiers principaux"],
                    ["sub", "📁 Sous-dossiers"],
                    ["note", "📄 Fichiers .md"],
                  ] as const
                ).map(([key, label]) => (
                  <Field key={key} label={label} right={s.levelColors[key]}>
                    <ColorRow
                      value={s.levelColors[key]}
                      onPick={(c) => onChange({ levelColors: { ...s.levelColors, [key]: c } })}
                    />
                  </Field>
                ))}
              </>
            )}
            {s.colorBy === "one" && (
              <Field label="Couleur des nœuds" right={s.color === "rainbow" ? "multi" : s.color}>
                <ColorRow value={s.color} onPick={(color) => onChange({ color })} allowRainbow />
              </Field>
            )}
            {s.colorBy === "gradient" && (
              <>
                <div
                  className="h-2.5 rounded-full shadow-[0_0_14px_rgba(255,255,255,0.08)]"
                  style={{ background: `linear-gradient(90deg, ${s.color.startsWith("#") ? s.color : "#ff3b30"}, ${s.color2})` }}
                />
                <Field label="Couleur primaire" right={s.color.startsWith("#") ? s.color : "—"}>
                  <ColorRow value={s.color} onPick={(color) => onChange({ color })} />
                </Field>
                <Field label="Couleur secondaire" right={s.color2}>
                  <ColorRow value={s.color2} onPick={(color2) => onChange({ color2 })} />
                </Field>
                <Field label="Appliqué selon">
                  <Segmented<GradientAxis>
                    value={s.gradientAxis}
                    onChange={(gradientAxis) => onChange({ gradientAxis })}
                    options={[
                      { id: "depth", label: "Profondeur", hint: "MAIN → sous-dossiers les plus profonds" },
                      { id: "shape", label: "Forme", hint: "D'un bout à l'autre de la forme affichée" },
                    ]}
                  />
                </Field>
                <button
                  onClick={() => onChange({ color: s.color2, color2: s.color.startsWith("#") ? s.color : "#ff3b30" })}
                  className="text-[11px] text-zinc-500 transition hover:text-zinc-200"
                >
                  ⇄ Inverser les couleurs
                </button>
              </>
            )}
            {s.colorBy === "folder" && (
              <p className="text-[11px] leading-snug text-zinc-500">
                Chaque zone a sa couleur. Clic droit sur un dossier (panneau de gauche) pour la changer.
              </p>
            )}
          </Section>

          {/* ---------- MAIN ---------- */}
          <Section id="root" icon="◉" summary={`${Math.round(s.rootBrightness * 100)}%`}>
            <Slider
              label="Luminosité"
              value={s.rootBrightness}
              min={0}
              max={2}
              right={s.rootBrightness === 0 ? "masqué" : undefined}
              onChange={(rootBrightness) => onChange({ rootBrightness })}
            />
            <Field label="Couleur">
              <ColorRow
                value={s.rootColor}
                onPick={(rootColor) => onChange({ rootColor })}
                extra={
                  <button
                    onClick={() => onChange({ rootColor: "auto" })}
                    title="Suivre la couleur principale des nœuds"
                    className={`h-[22px] rounded-md px-1.5 text-[10.5px] transition ${
                      s.rootColor === "auto" ? "bg-white/20 text-white ring-2 ring-white ring-offset-2 ring-offset-zinc-950" : "bg-white/[0.06] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    auto
                  </button>
                }
              />
            </Field>
          </Section>

          {/* ---------- Liens du dossier ---------- */}
          <Section id="folderLinks" icon="🕸" summary={f.enabled ? LINK_STYLES.find((l) => l.id === f.style)?.label : "désactivés"}>
            <Toggle
              label="Relier les fiches du dossier"
              hint="Quand tu cliques sur un dossier (panneau de gauche ou point dans la 3D)."
              checked={f.enabled}
              onChange={(enabled) => setLinks({ enabled })}
            />
            {f.enabled && (
              <>
                <Segmented<FolderLinkStyle> value={f.style} onChange={(style) => setLinks({ style })} options={LINK_STYLES} />
                {f.style === "web" && (
                  <Slider
                    label="Connexions par fiche"
                    value={f.density}
                    min={1}
                    max={MAX_DENSITY}
                    step={1}
                    right={f.density >= MAX_DENSITY ? "toutes" : String(f.density)}
                    onChange={(density) => setLinks({ density })}
                  />
                )}
                <Field label="Couleur" right={f.color === "area" ? "du dossier" : f.color === "rainbow" ? "multi" : f.color}>
                  <ColorRow
                    value={f.color}
                    onPick={(color) => setLinks({ color })}
                    allowRainbow
                    extra={
                      <button
                        onClick={() => setLinks({ color: "area" })}
                        className={`h-[22px] rounded-md px-1.5 text-[10.5px] transition ${
                          f.color === "area" ? "bg-white/20 text-white ring-2 ring-white ring-offset-2 ring-offset-zinc-950" : "bg-white/[0.06] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        dossier
                      </button>
                    }
                  />
                </Field>
                <Slider label="Luminosité" value={f.brightness} min={0} max={3} onChange={(brightness) => setLinks({ brightness })} />
                <Slider
                  label="Flux lumineux"
                  value={f.flow}
                  min={0}
                  max={2}
                  right={f.flow === 0 ? "arrêt" : `${Math.round(f.flow * 100)}%`}
                  onChange={(flow) => setLinks({ flow })}
                />
              </>
            )}
          </Section>

          {/* ---------- Éléments affichés ---------- */}
          <Section id="show" icon="👁">
            <Toggle
              label="Afficher tous les liens"
              hint="Désactivé : seulement les points. Les liens apparaissent au survol d'une fiche ou d'un dossier."
              checked={s.showLinks}
              onChange={(showLinks) => onChange({ showLinks })}
            />
            {s.showLinks && (
              <Slider
                label="Intensité des liens"
                value={s.linkIntensity ?? 1}
                min={0.02}
                max={1}
                right={`${Math.round((s.linkIntensity ?? 1) * 100)}%`}
                onChange={(linkIntensity) => onChange({ linkIntensity })}
              />
            )}
            <Field label="Filaments transversaux" right={{ off: "aucun", tags: "#tags", all: "#tags + liens" }[s.crossLinks]}>
              <Segmented<CrossLinkMode>
                value={s.crossLinks}
                onChange={(crossLinks) => onChange({ crossLinks })}
                options={[
                  { id: "off", label: "Aucun" },
                  { id: "tags", label: "#tags", hint: "Arcs entre fiches de dossiers différents qui partagent un #tag" },
                  { id: "all", label: "+ [[liens]]", hint: "Aussi les [[liens]] entre dossiers différents" },
                ]}
              />
            </Field>
            {s.crossLinks !== "off" && (
              <Field label="Couleur des filaments" right={s.crossColor}>
                <ColorRow value={s.crossColor} onPick={(crossColor) => onChange({ crossColor })} />
              </Field>
            )}
            <Toggle
              label="Heatmap d'activité"
              hint="Fiches modifiées dans les dernières 24 h : halo pulsant. Les plus anciennes sont atténuées."
              checked={s.heatmap}
              onChange={(heatmap) => onChange({ heatmap })}
            />
            <Toggle
              label="Dossiers et arborescence"
              hint="Chaque dossier est un point relié à ses fiches et sous-dossiers."
              checked={s.showHierarchy}
              onChange={(showHierarchy) => onChange({ showHierarchy })}
            />
            <Slider
              label="Folder Scale"
              value={s.folderScale}
              min={0}
              max={2}
              right={`×${s.folderScale.toFixed(2)}`}
              onChange={(folderScale) => onChange({ folderScale })}
            />
            <Toggle label="Fiches" checked={s.showNotes} onChange={(showNotes) => onChange({ showNotes })} />
            <Toggle label="Noms des zones" checked={s.showLabels} onChange={(showLabels) => onChange({ showLabels })} />
            <Toggle
              label="Fiches épinglées"
              hint="Les fiches épinglées deviennent des étoiles repères, toujours visibles et nommées."
              checked={s.showPinned}
              onChange={(showPinned) => onChange({ showPinned })}
            />
            <Toggle label="Corps & décor" checked={s.showBody} onChange={(showBody) => onChange({ showBody })} />
            <Toggle label="Fiches d'un même dossier reliées" checked={s.allLinks} onChange={(allLinks) => onChange({ allLinks })} />
          </Section>

          {/* ---------- Mouvement ---------- */}
          <Section id="motion" icon="↻" summary={s.turning ? "rotation" : "fixe"}>
            <Toggle label="Rotation de la caméra" checked={s.turning} onChange={(turning) => onChange({ turning })} />
            <Toggle label="Formes immobiles" hint="Arrête la rotation propre (disque, galaxie, hélice...)." checked={s.freeze} onChange={(freeze) => onChange({ freeze })} />
            <Slider label="Vitesse" value={s.speed} min={0} max={2} onChange={(speed) => onChange({ speed })} />
            <Slider label="Pulsation" value={s.pulsing} min={0} max={1} onChange={(pulsing) => onChange({ pulsing })} />
          </Section>

          {/* ---------- Rendu ---------- */}
          <Section id="drawn" icon="✧">
            <Slider label="Taille des points" value={s.pointSize} min={0.2} max={2.5} onChange={(pointSize) => onChange({ pointSize })} />
            <Slider
              label="Ciel étoilé & nébuleuse"
              value={s.backdrop}
              min={0}
              max={1}
              right={s.backdrop === 0 ? "masqués" : `${Math.round(s.backdrop * 100)}%`}
              onChange={(backdrop) => onChange({ backdrop })}
            />
            <Toggle
              label="Étoiles filantes"
              hint="Une traînée lumineuse traverse le ciel de temps en temps."
              checked={s.shootingStars}
              onChange={(shootingStars) => onChange({ shootingStars })}
            />
            <Slider
              label="Aurores boréales"
              value={s.aurora}
              min={0}
              max={1}
              right={s.aurora === 0 ? "aucune" : `${Math.round(s.aurora * 100)}%`}
              onChange={(aurora) => onChange({ aurora })}
            />
            {s.aurora > 0 && (
              <>
                <Field label="Couleur basse des aurores" right={s.auroraColor1}>
                  <ColorRow value={s.auroraColor1} onPick={(auroraColor1) => onChange({ auroraColor1 })} />
                </Field>
                <Field label="Couleur haute des aurores" right={s.auroraColor2}>
                  <ColorRow value={s.auroraColor2} onPick={(auroraColor2) => onChange({ auroraColor2 })} />
                </Field>
              </>
            )}
            <Slider
              label="Brouillard de profondeur"
              value={s.fog}
              min={0}
              max={1}
              right={s.fog === 0 ? "aucun" : undefined}
              onChange={(fog) => onChange({ fog })}
            />
            <Toggle
              label="Mode économie"
              hint="Met la 3D en pause (0 % GPU) dans l'éditeur ou quand la fenêtre n'est pas active."
              checked={s.eco}
              onChange={(eco) => onChange({ eco })}
            />
            <Slider label="Halo (glow)" value={s.glow} min={0} max={2} onChange={(glow) => onChange({ glow })} />
            <Slider label="Luminosité des liens" value={s.brightness} min={0} max={2.5} onChange={(brightness) => onChange({ brightness })} />
          </Section>

          {/* Sections masquées */}
          {!editing && layout.hidden.length > 0 && (
            <button
              onClick={() => setEditing(true)}
              className="w-full border-t border-white/[0.06] px-4 py-2.5 text-left text-[11px] text-zinc-500 transition hover:text-zinc-200"
            >
              {layout.hidden.length} section{layout.hidden.length > 1 ? "s" : ""} masquée{layout.hidden.length > 1 ? "s" : ""} · Personnaliser
            </button>
          )}

          <div className="px-4 pt-1 pb-4">
            <button
              onClick={() => onChange(DEFAULT_BRAIN_SETTINGS)}
              className="w-full rounded-full border border-white/10 py-1.5 text-[11.5px] text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200"
            >
              Réinitialiser tous les réglages
            </button>
          </div>
        </div>
      </div>
    </LayoutCtx.Provider>
  );
}

/** Mémorisé : le survol de la 3D ou une recherche ne re-rend pas ce gros panneau. */
export const ViewPanel = memo(ViewPanelInner);
