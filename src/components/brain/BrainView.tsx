import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inFolder, ROOT_FOLDER, type BrainData, type FolderStyles } from "../../lib/brainGraph";
import { useBrainLayout } from "../../lib/useBrainLayout";
import {
  loadBrainSettings,
  rootDisplayColor,
  saveBrainSettings,
  type BrainSettings,
} from "../../lib/brainSettings";
import { RootMap } from "./RootMap";
import { normalize } from "../../lib/vault";
import { AreasPanel } from "./AreasPanel";
import { BrainCanvas } from "./BrainCanvas";
import type { BrainFocus, BrainScene } from "./BrainScene";
import { GuidedTour } from "./GuidedTour";
import { ReplayBar } from "./ReplayBar";
import { ViewPanel } from "./ViewPanel";
import { useStableHandlers } from "../../lib/perf";

export interface VaultActivity {
  id: number;
  paths: string[];
}

interface BrainViewProps {
  data: BrainData;
  /** Fiches trouvées par la recherche de la barre du haut (null = pas de recherche). */
  matches: Set<number> | null;
  /** Faux quand l'éditeur est affiché : rendu en pause. */
  running: boolean;
  viewPanelOpen: boolean;
  onCloseViewPanel: () => void;
  /** Mode immersif : uniquement la 3D (aucun panneau). */
  immersive?: boolean;
  onExitImmersive?: () => void;
  /** Appelé à la fin de la plongée caméra. */
  onOpenNote: (path: string) => void;
  /** Dernière modification détectée sur le disque (activité en direct). */
  activity: VaultActivity | null;
  /** Chemin du vault (pour créer dans un dossier). */
  vault: string;
  onCreateFile: (dir: string) => void;
  onCreateFolder: (dir: string) => void;
  onRenameNote: (path: string) => void;
  onDeleteNote: (path: string) => void;
  onRenameFolder: (path: string) => void;
  onDeleteFolder: (path: string) => void;
  folderStyles: FolderStyles;
  /** Couleur / icône d'un dossier (chemin absolu). */
  onSetFolderStyle: (path: string, patch: { color?: string; icon?: string }) => void;
  /** Sélection dans la 3D : montrer l'élément (chemin absolu) dans l'arborescence des fiches. */
  onReveal?: (path: string, isDir: boolean) => void;
  /** Fiches épinglées (chemins absolus) : étoiles repères dans la 3D. */
  pinned?: string[];
  /** Meilleur résultat de la recherche (chemin absolu), ou null. */
  searchTop?: string | null;
}

const FLY_MS = 480;

/** Infobulle d'un point-dossier. */
function FolderTip({ data, folder, x, y }: { data: BrainData; folder: number; x: number; y: number }) {
  const f = data.folders[folder];
  const area = data.areas[f.area];
  const color = f.color ?? area?.color ?? "#ffffff";
  return (
    <div
      className="anim-pop absolute z-10 max-w-xs -translate-x-1/2 rounded-lg border border-white/10 bg-zinc-950/90 px-3 py-2 text-xs shadow-xl backdrop-blur"
      style={{ left: x, top: y + 16 }}
    >
      <p className="flex items-center gap-1.5 font-medium text-zinc-100">
        <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
        {f.icon ? `${f.icon} ` : "📁 "}
        {f.name}
      </p>
      <p className="mt-0.5 text-[11px] text-zinc-500">
        {f.total} fiche{f.total > 1 ? "s" : ""}
        {f.children.length > 0 && ` · ${f.children.length} sous-dossier${f.children.length > 1 ? "s" : ""}`}
      </p>
      <p className="mt-0.5 text-[10px] text-zinc-600">{f.path} · clic pour mettre en avant</p>
    </div>
  );
}
const keyOf = (p: string) => normalize(p).toLowerCase();

export function BrainView({
  data: liveData,
  matches,
  running,
  viewPanelOpen,
  onCloseViewPanel,
  immersive = false,
  onExitImmersive,
  onOpenNote,
  activity,
  vault,
  onCreateFile,
  onCreateFolder,
  onRenameNote,
  onDeleteNote,
  onRenameFolder,
  onDeleteFolder,
  folderStyles,
  onSetFolderStyle,
  onReveal,
  pinned = [],
  searchTop = null,
}: BrainViewProps) {
  // ROOT_FOLDER = la racine du vault (MAIN) : on crée dedans, pas à côté
  const dirOf = (folder: string) => {
    const rel = folder === ROOT_FOLDER ? data.root.folder : folder;
    return rel ? `${normalize(vault)}/${rel}` : vault;
  };
  const sceneRef = useRef<BrainScene | null>(null);
  const [settings, setSettings] = useState<BrainSettings>(loadBrainSettings);
  const [focusFolder, setFocusFolder] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [hover, setHover] = useState<{ note: number; x: number; y: number } | null>(null);
  const [flying, setFlying] = useState(false);
  const [replay, setReplay] = useState<number | null>(null);
  const [toasts, setToasts] = useState<{ id: number; names: string[] }[]>([]);
  const [rootHover, setRootHover] = useState<{ x: number; y: number } | null>(null);
  /** Modifications détectées en direct depuis l'ouverture, par zone (mini-carte de MAIN). */
  const [liveByArea, setLiveByArea] = useState<Map<number, number>>(() => new Map());

  useEffect(() => saveBrainSettings(settings), [settings]);

  // Mode économie : la boucle 3D s'arrête quand la fenêtre n'est pas active (0 % GPU)
  const [windowActive, setWindowActive] = useState(() => document.visibilityState === "visible" && document.hasFocus());
  useEffect(() => {
    const update = () => setWindowActive(document.visibilityState === "visible" && document.hasFocus());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  // Économie activée : pause dans l'éditeur ET quand la fenêtre est inactive ; sinon la 3D tourne toujours
  const sceneRunning = settings.eco === false ? true : running && windowActive;

  // Bras de la galaxie et tours de l'ADN changent la géométrie : recalcul du layout
  const arms = settings.shapeOptions.galaxy.detail;
  const turns = settings.shapeOptions.dna.detail;
  const branch = settings.shapeOptions.tree.detail;
  const orbit = settings.shapeOptions.solar.detail;
  // Calcul en arrière-plan (Web Worker) : `data` et `layout` restent appariés, l'ancien graphe
  // reste affiché le temps du calcul → plus de gel de l'interface quand une fiche change
  const graph = useBrainLayout(liveData, { arms, turns, branch, orbit });
  const data = graph?.data ?? liveData;
  const layout = graph?.layout ?? null;
  const [folderHover, setFolderHover] = useState<{ folder: number; x: number; y: number } | null>(null);

  const indexByPath = useMemo(() => new Map(data.notes.map((n) => [keyOf(n.path), n.index])), [data]);
  const selectedNote = selectedPath ? indexByPath.get(keyOf(selectedPath)) ?? null : null;

  const pinnedIdx = useMemo(
    () => pinned.map((p) => indexByPath.get(keyOf(p))).filter((i): i is number => i !== undefined),
    [pinned, indexByPath],
  );

  // Recherche : on attend que la frappe se calme avant de faire voler la caméra
  const [searchNote, setSearchNote] = useState<number | null>(null);
  useEffect(() => {
    const target = searchTop ? (indexByPath.get(keyOf(searchTop)) ?? null) : null;
    if (target === null) {
      setSearchNote(null);
      return;
    }
    const id = window.setTimeout(() => setSearchNote(target), 380);
    return () => window.clearTimeout(id);
  }, [searchTop, indexByPath]);

  const focus = useMemo<BrainFocus>(
    () => ({ folder: focusFolder, note: selectedNote, matches }),
    [focusFolder, selectedNote, matches],
  );

  /* ---------- actions ---------- */

  const changeSettings = useCallback(
    (patch: Partial<BrainSettings>) => setSettings((s) => ({ ...s, ...patch })),
    [],
  );

  /** Incrémenté quand l'utilisateur reprend la main : arrête la visite guidée. */
  const [tourInterrupt, setTourInterrupt] = useState(0);
  const interruptTour = useCallback(() => setTourInterrupt((n) => n + 1), []);

  const selectNote = useCallback(
    (i: number | null) => {
      interruptTour();
      setFocusFolder(null);
      if (i === null) {
        setSelectedPath(null);
        return;
      }
      setSelectedPath(data.notes[i].path);
      sceneRef.current?.focusNote(i);
      onReveal?.(data.notes[i].path, false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.notes, onReveal],
  );

  const selectFolder = useCallback(
    (folder: string | null) => {
      setSelectedPath(null);
      setFocusFolder(folder);
      if (folder === null) sceneRef.current?.resetView();
      else sceneRef.current?.frameNotes(data.notes.filter((n) => inFolder(n, folder)).map((n) => n.index));
    },
    [data.notes],
  );

  /** Clic de l'utilisateur sur un dossier (3D ou panneau gauche). */
  const pickFolder = useCallback(
    (folder: string | null) => {
      interruptTour();
      selectFolder(folder);
      if (folder !== null && folder !== ROOT_FOLDER) onReveal?.(`${normalize(vault)}/${folder}`, true);
    },
    [interruptTour, selectFolder, onReveal, vault],
  );

  const resetAll = useCallback(() => {
    interruptTour();
    setSelectedPath(null);
    setFocusFolder(null);
    sceneRef.current?.resetView();
  }, [interruptTour]);

  const openNote = useCallback(
    async (i: number) => {
      const note = data.notes[i];
      const scene = sceneRef.current;
      if (!note || flying) return;
      setSelectedPath(note.path);
      setFlying(true);
      if (scene) await scene.flyTo(i, FLY_MS);
      onOpenNote(note.path);
      // la vue est masquée : on remet la caméra en place pour le retour
      window.setTimeout(() => {
        sceneRef.current?.restoreAfterFly();
        setFlying(false);
      }, 120);
    },
    [data.notes, flying, onOpenNote],
  );

  const endTour = useCallback(() => {
    setSelectedPath(null);
    setFocusFolder(null);
    sceneRef.current?.resetView();
  }, []);

  const onHover = useCallback((note: number | null, x: number, y: number) => {
    setHover(note === null ? null : { note, x, y });
  }, []);

  /* ---------- activité en direct ---------- */

  useEffect(() => {
    if (!activity) return;
    const indices = activity.paths
      .map((p) => indexByPath.get(keyOf(p)))
      .filter((i): i is number => i !== undefined);
    if (indices.length === 0) return;
    // Onde de choc : l'impulsion part de MAIN et allume la fiche à son arrivée
    sceneRef.current?.shockwave(indices);
    setLiveByArea((prev) => {
      const next = new Map(prev);
      for (const i of indices) next.set(data.notes[i].area, (next.get(data.notes[i].area) ?? 0) + 1);
      return next;
    });
    const names = indices.slice(0, 3).map((i) => data.notes[i].name);
    setToasts((t) => [...t.slice(-2), { id: activity.id, names }]);
    const timer = window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== activity.id)), 4000);
    return () => window.clearTimeout(timer);
    // indexByPath change à chaque relecture : seule une nouvelle activité doit déclencher
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity]);

  /* ---------- Échap : tout réafficher ---------- */

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === "Escape" && el?.tagName !== "INPUT" && el?.tagName !== "TEXTAREA") resetAll();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, resetAll]);

  // Callbacks à identité stable : le survol de la 3D (setHover) ne re-rend plus les panneaux mémorisés
  const panel = useStableHandlers({
    openNote: (i: number) => void openNote(i),
    newFile: (folder: string) => onCreateFile(dirOf(folder)),
    newFolder: (folder: string) => onCreateFolder(dirOf(folder)),
    renameNote: (i: number) => onRenameNote(data.notes[i].path),
    deleteNote: (i: number) => onDeleteNote(data.notes[i].path),
    setFolderStyle: (folder: string, patch: { color?: string; icon?: string }) => onSetFolderStyle(dirOf(folder), patch),
    renameFolder: (folder: string) => onRenameFolder(dirOf(folder)),
    deleteFolder: (folder: string) => {
      if (focusFolder === folder || focusFolder?.startsWith(folder + "/")) selectFolder(null);
      onDeleteFolder(dirOf(folder));
    },
    closeViewPanel: () => onCloseViewPanel(),
  });

  const hovered = hover ? data.notes[hover.note] : undefined;
  const hoveredArea = hovered ? data.areas[hovered.area] : undefined;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#050505]">
      <BrainCanvas
        data={data}
        layout={layout}
        settings={settings}
        focus={focus}
        timeCut={replay}
        running={sceneRunning}
        sceneRef={sceneRef}
        pinned={pinnedIdx}
        searchNote={searchNote}
        onHover={onHover}
        onSelect={selectNote}
        onOpen={(i) => void openNote(i)}
        onRoot={resetAll}
        onRootHover={setRootHover}
        onFolderHover={(f, x, y) => setFolderHover(f === null ? null : { folder: f, x, y })}
        onFolder={(f) => data.folders[f] && pickFolder(data.folders[f].path)}
      />

      <div className="pointer-events-none absolute inset-0">
        {!immersive && (
        <AreasPanel
          data={data}
          settings={settings}
          focusFolder={focusFolder}
          selectedNote={selectedNote}
          onFocusFolder={pickFolder}
          onSelectNote={selectNote}
          onOpenNote={panel.openNote}
          onReset={resetAll}
          onNewFile={panel.newFile}
          onNewFolder={panel.newFolder}
          onRenameNote={panel.renameNote}
          onDeleteNote={panel.deleteNote}
          folderStyles={folderStyles}
          matches={matches}
          onSetFolderStyle={panel.setFolderStyle}
          onRenameFolder={panel.renameFolder}
          onDeleteFolder={panel.deleteFolder}
        />
        )}

        {!immersive && (
        <GuidedTour
          data={data}
          onStep={selectFolder}
          onEnd={endTour}
          interrupt={tourInterrupt}
          disabled={data.notes.length === 0}
        />
        )}

        {viewPanelOpen && !immersive && <ViewPanel settings={settings} onChange={changeSettings} onClose={panel.closeViewPanel} />}

        {immersive ? (
          <ImmersiveExit onExit={() => onExitImmersive?.()} />
        ) : (
        <ReplayBar
          value={replay}
          timeMin={data.timeMin}
          timeMax={data.timeMax}
          onChange={setReplay}
          disabled={data.notes.length === 0}
        />
        )}

        {hover && hovered && !flying && (
          <div
            className="anim-pop absolute z-10 max-w-xs -translate-x-1/2 rounded-lg border border-white/10 bg-zinc-950/90 px-3 py-2 text-xs shadow-xl backdrop-blur"
            style={{ left: hover.x, top: hover.y + 14 }}
          >
            <p className="font-medium text-zinc-100">{hovered.name}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
              {hoveredArea && <span className="h-1.5 w-1.5 rounded-full" style={{ background: hoveredArea.color }} />}
              <span className="truncate">{hovered.relPath}</span>
            </p>
            <p className="mt-0.5 text-[10px] text-zinc-600">
              {new Date(hovered.time).toLocaleDateString("fr-FR")} · {data.neighbors[hovered.index].length} lien(s) ·
              double-clic pour ouvrir
            </p>
          </div>
        )}

        <div className="absolute right-3 bottom-16 flex flex-col items-end gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="anim-toast flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-[11px] text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.25)] backdrop-blur"
            >
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-cyan-300" />
              Activité : {t.names.join(", ")}
            </div>
          ))}
        </div>

        {data.notes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-zinc-600">
            Aucune fiche dans ce vault pour l'instant.
          </div>
        )}

        {folderHover && !flying && data.folders[folderHover.folder] && (
          <FolderTip data={data} folder={folderHover.folder} x={folderHover.x} y={folderHover.y} />
        )}

        {rootHover && !flying && data.notes.length > 0 && (
          <RootMap data={data} x={rootHover.x} y={rootHover.y} color={rootDisplayColor(settings)} live={liveByArea} />
        )}

        {flying && <div className="brain-flash absolute inset-0" />}

        {!graph && liveData.notes.length > 0 && (
          <div className="anim-fade-in absolute inset-0 flex items-center justify-center">
            <p className="flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-xs text-zinc-400 backdrop-blur">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
              Construction de la vue 3D…
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Mode immersif : petit bouton de sortie discret + rappel « Échap » qui s'efface. */
function ImmersiveExit({ onExit }: { onExit: () => void }) {
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const id = window.setTimeout(() => setHint(false), 2600);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <>
      <button
        onClick={onExit}
        title="Quitter le mode immersif (Échap ou F)"
        className="pointer-events-auto absolute top-3 right-3 rounded-full border border-white/10 bg-black/40 px-3 py-1 text-xs text-zinc-400 opacity-30 backdrop-blur transition hover:opacity-100 hover:text-white"
      >
        ✕ Quitter l'immersif
      </button>
      {hint && (
        <div className="anim-fade-up absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-black/50 px-4 py-1.5 text-xs text-zinc-300 backdrop-blur">
          Mode immersif · <kbd className="rounded bg-white/10 px-1">Échap</kbd> ou <kbd className="rounded bg-white/10 px-1">F</kbd> pour revenir
        </div>
      )}
    </>
  );
}