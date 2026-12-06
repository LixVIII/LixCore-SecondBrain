import { useEffect, useRef, type RefObject } from "react";
import type { BrainData } from "../../lib/brainGraph";
import type { BrainLayout } from "../../lib/brainLayout";
import type { BrainSettings } from "../../lib/brainSettings";
import { BrainScene, type BrainFocus, type BrainSceneCallbacks } from "./BrainScene";

interface BrainCanvasProps extends BrainSceneCallbacks {
  data: BrainData;
  /** null tant que le premier calcul (en arrière-plan) n'est pas prêt. */
  layout: BrainLayout | null;
  settings: BrainSettings;
  focus: BrainFocus;
  /** Replay du temps (0..1) ou null. */
  timeCut: number | null;
  /** Faux quand la vue est masquée : la boucle de rendu est mise en pause. */
  running: boolean;
  /** Accès impératif à la scène (caméra, activité...). */
  sceneRef: RefObject<BrainScene | null>;
  /** Fiches épinglées (index) : étoiles repères. */
  pinned: number[];
  /** Meilleur résultat de la recherche (index) : la caméra y vole, le chemin depuis MAIN s'allume. */
  searchNote: number | null;
}

/** Monte la scène Three.js et lui transmet les props. */
export function BrainCanvas({
  data,
  layout,
  settings,
  focus,
  timeCut,
  running,
  sceneRef,
  pinned,
  searchNote,
  onHover,
  onSelect,
  onOpen,
  onRoot,
  onRootHover,
  onFolderHover,
  onFolder,
}: BrainCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef<BrainSceneCallbacks>({ onHover, onSelect, onOpen, onRoot, onRootHover, onFolderHover, onFolder });
  callbacks.current = { onHover, onSelect, onOpen, onRoot, onRootHover, onFolderHover, onFolder };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new BrainScene(container, {
      onHover: (n, x, y) => callbacks.current.onHover(n, x, y),
      onSelect: (n) => callbacks.current.onSelect(n),
      onOpen: (n) => callbacks.current.onOpen(n),
      onRoot: () => callbacks.current.onRoot?.(),
      onRootHover: (at) => callbacks.current.onRootHover?.(at),
      onFolderHover: (f, x, y) => callbacks.current.onFolderHover?.(f, x, y),
      onFolder: (f) => callbacks.current.onFolder?.(f),
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [sceneRef]);

  // L'ordre compte : réglages d'abord, pour que setGraph les applique d'emblée
  useEffect(() => {
    sceneRef.current?.setSettings(settings);
  }, [settings, sceneRef]);

  useEffect(() => {
    if (layout) sceneRef.current?.setGraph(data, layout);
  }, [data, layout, sceneRef]);

  useEffect(() => {
    sceneRef.current?.setFocus(focus);
  }, [focus, layout, sceneRef]);

  useEffect(() => {
    sceneRef.current?.setTimeCut(timeCut);
  }, [timeCut, sceneRef]);

  useEffect(() => {
    sceneRef.current?.setRunning(running);
  }, [running, sceneRef]);

  // Après setGraph (les index de fiches dépendent du vault relu)
  useEffect(() => {
    sceneRef.current?.setPinned(pinned);
  }, [pinned, layout, sceneRef]);

  useEffect(() => {
    sceneRef.current?.showSearchResult(searchNote);
  }, [searchNote, layout, sceneRef]);

  return <div ref={containerRef} className="absolute inset-0" />;
}
