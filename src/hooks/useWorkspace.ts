import { useCallback, useMemo, useRef, useState } from "react";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { ask } from "@tauri-apps/plugin-dialog";
import { fileTitle, samePath } from "../lib/vault";
import { toggleTaskAtLine } from "../lib/markdown";
import { isDirty, type Tab, type ViewMode } from "../types";

interface Options {
  onError: (message: string) => void;
  onNotify: (message: string) => void;
}

const findTab = (tabs: Tab[], path: string) => tabs.find((t) => samePath(t.path, path));

/**
 * Gère les onglets ouverts : contenu, sauvegarde, synchro avec le disque.
 * Les refs (tabsRef/activeRef) permettent aux callbacks asynchrones et au watcher
 * de toujours lire l'état le plus récent.
 */
export function useWorkspace({ onError, onNotify }: Options) {
  const [tabs, setTabsState] = useState<Tab[]>([]);
  const [activePath, setActiveState] = useState<string | null>(null);
  const tabsRef = useRef<Tab[]>([]);
  const activeRef = useRef<string | null>(null);
  /** Onglets fermés récemment (Ctrl+Maj+T pour les rouvrir). */
  const closedRef = useRef<string[]>([]);

  const setTabs = useCallback((next: Tab[]) => {
    tabsRef.current = next;
    setTabsState(next);
  }, []);

  const setActive = useCallback((path: string | null) => {
    activeRef.current = path;
    setActiveState(path);
  }, []);

  const patchTab = useCallback(
    (path: string, patch: Partial<Tab>) => {
      setTabs(tabsRef.current.map((t) => (samePath(t.path, path) ? { ...t, ...patch } : t)));
    },
    [setTabs],
  );

  const activeTab = useMemo(
    () => (activePath ? findTab(tabs, activePath) : undefined),
    [tabs, activePath],
  );

  /* ---------- ouverture / fermeture ---------- */

  const openFile = useCallback(
    /** `activate: false` : charge l'onglet sans le mettre au premier plan (volet droit). */
    async (path: string, opts?: { mode?: ViewMode; activate?: boolean }) => {
      const activate = opts?.activate !== false;
      const existing = findTab(tabsRef.current, path);
      if (existing) {
        if (activate) setActive(existing.path);
        if (opts?.mode) patchTab(existing.path, { mode: opts.mode });
        return;
      }
      try {
        const text = await readTextFile(path);
        const raced = findTab(tabsRef.current, path);
        if (raced) {
          if (activate) setActive(raced.path);
          return;
        }
        setTabs([
          ...tabsRef.current,
          { path, content: text, saved: text, mode: opts?.mode ?? "preview", conflict: null }, // Aperçu modifiable par défaut
        ]);
        if (activate) setActive(path);
      } catch (e) {
        onError(`Lecture impossible : ${String(e)}`);
      }
    },
    [patchTab, setActive, setTabs, onError],
  );

  const activate = useCallback(
    (path: string) => {
      const tab = findTab(tabsRef.current, path);
      if (tab) setActive(tab.path);
    },
    [setActive],
  );

  /** Retire l'onglet sans confirmation (utilisé aussi après une suppression de fichier). */
  const dropTab = useCallback(
    (path: string) => {
      const current = tabsRef.current;
      const idx = current.findIndex((t) => samePath(t.path, path));
      if (idx === -1) return;
      const next = current.filter((_, i) => i !== idx);
      closedRef.current = [...closedRef.current.filter((p) => !samePath(p, current[idx].path)), current[idx].path].slice(-20);
      setTabs(next);
      if (activeRef.current && samePath(activeRef.current, path)) {
        setActive(next[idx]?.path ?? next[idx - 1]?.path ?? null);
      }
    },
    [setTabs, setActive],
  );

  const closeTab = useCallback(
    async (path: string) => {
      const tab = findTab(tabsRef.current, path);
      if (!tab) return;
      if (isDirty(tab)) {
        setActive(tab.path);
        const ok = await ask(
          `« ${fileTitle(tab.path)} » contient des modifications non enregistrées. Les abandonner ?`,
          {
            title: "Modifications non enregistrées",
            kind: "warning",
            okLabel: "Abandonner",
            cancelLabel: "Annuler",
          },
        );
        if (!ok) return;
      }
      dropTab(path);
    },
    [dropTab, setActive],
  );

  /** Rouvre le dernier onglet fermé qui existe encore sur le disque. */
  const reopenClosed = useCallback(async () => {
    while (closedRef.current.length > 0) {
      const path = closedRef.current.pop()!;
      if (findTab(tabsRef.current, path)) continue;
      try {
        if (!(await exists(path))) continue;
      } catch {
        continue;
      }
      await openFile(path);
      return true;
    }
    return false;
  }, [openFile]);

  const confirmDiscardAll = useCallback(async () => {
    const count = tabsRef.current.filter((t) => isDirty(t)).length;
    if (count === 0) return true;
    return ask(
      count === 1
        ? "Une fiche contient des modifications non enregistrées. Les abandonner ?"
        : `${count} fiches contiennent des modifications non enregistrées. Les abandonner ?`,
      {
        title: "Modifications non enregistrées",
        kind: "warning",
        okLabel: "Abandonner",
        cancelLabel: "Annuler",
      },
    );
  }, []);

  /** Accueil : plus aucun onglet au premier plan (les onglets restent ouverts). */
  const showHome = useCallback(() => setActive(null), [setActive]);

  const resetAll = useCallback(() => {
    setTabs([]);
    setActive(null);
  }, [setTabs, setActive]);

  /* ---------- édition / sauvegarde ---------- */

  const setContent = useCallback(
    (text: string) => {
      const path = activeRef.current;
      if (path) patchTab(path, { content: text });
    },
    [patchTab],
  );

  /** Contenu d'un onglet précis (volet droit de l'éditeur côte à côte). */
  const setContentOf = useCallback(
    (path: string, text: string) => patchTab(path, { content: text }),
    [patchTab],
  );

  const setMode = useCallback(
    (path: string, mode: ViewMode) => patchTab(path, { mode }),
    [patchTab],
  );

  const writeTab = useCallback(
    /** `silent` : sauvegarde automatique (pas de notification). Renvoie true si c'est écrit. */
    async (path: string, text: string, silent = false): Promise<boolean> => {
      const tab = findTab(tabsRef.current, path);
      if (!tab) return false;

      if (tab.conflict?.kind === "changed") {
        const ok = await ask(
          "Ce fichier a été modifié sur le disque depuis ton dernier chargement. Écraser cette version avec la tienne ?",
          { title: "Conflit de version", kind: "warning", okLabel: "Écraser", cancelLabel: "Annuler" },
        );
        if (!ok) return false;
      }

      try {
        await writeTextFile(tab.path, text);
        // L'utilisateur a pu continuer à taper pendant l'écriture : seul `saved` avance
        patchTab(path, { saved: text, conflict: null });
        if (!silent) onNotify("Enregistré ✓");
        return true;
      } catch (e) {
        onError(`Écriture impossible : ${String(e)}`);
        return false;
      }
    },
    [patchTab, onNotify, onError],
  );

  const save = useCallback(async () => {
    const path = activeRef.current;
    if (!path) return;
    const tab = findTab(tabsRef.current, path);
    if (!tab) return;
    if (!isDirty(tab) && tab.conflict?.kind !== "deleted") return;
    await writeTab(tab.path, tab.content);
  }, [writeTab]);

  /** Enregistre un onglet précis (volet droit). */
  const saveOf = useCallback(
    async (path: string) => {
      const tab = findTab(tabsRef.current, path);
      if (!tab || (!isDirty(tab) && tab.conflict?.kind !== "deleted")) return;
      await writeTab(tab.path, tab.content);
    },
    [writeTab],
  );

  /**
   * Sauvegarde automatique : écrit sans bruit chaque onglet modifié.
   * Les onglets en conflit avec le disque sont laissés de côté (c'est à l'utilisateur de choisir).
   */
  const autoSaveAll = useCallback(async () => {
    for (const tab of tabsRef.current) {
      if (isDirty(tab) && !tab.conflict) await writeTab(tab.path, tab.content, true);
    }
  }, [writeTab]);

  /** Nombre d'onglets encore non enregistrés. */
  const dirtyCount = useCallback(() => tabsRef.current.filter((t) => isDirty(t)).length, []);

  const toggleTask = useCallback(
    async (line: number) => {
      const path = activeRef.current;
      if (!path) return;
      const tab = findTab(tabsRef.current, path);
      if (!tab) return;
      const next = toggleTaskAtLine(tab.content, line);
      if (next === null) return;
      patchTab(path, { content: next });
      await writeTab(path, next);
    },
    [patchTab, writeTab],
  );

  const renamePath = useCallback(
    (oldPath: string, newPath: string) => {
      const tab = findTab(tabsRef.current, oldPath);
      if (!tab) return;
      patchTab(oldPath, { path: newPath });
      if (activeRef.current && samePath(activeRef.current, oldPath)) setActive(newPath);
    },
    [patchTab, setActive],
  );

  /* ---------- synchro avec le disque (watcher) ---------- */

  const syncTab = useCallback(
    async (path: string) => {
      let disk: string | null = null;
      try {
        if (await exists(path)) disk = await readTextFile(path);
      } catch {
        disk = null;
      }

      const tab = findTab(tabsRef.current, path);
      if (!tab) return; // fermé entre-temps
      const title = fileTitle(tab.path);

      if (disk === null) {
        if (!isDirty(tab)) {
          dropTab(tab.path);
          onNotify(`« ${title} » a été supprimée ou renommée : onglet fermé`);
        } else {
          patchTab(tab.path, { conflict: { kind: "deleted" } });
        }
        return;
      }

      if (disk === tab.saved) {
        if (tab.conflict) patchTab(tab.path, { conflict: null });
        return;
      }

      if (!isDirty(tab)) {
        patchTab(tab.path, { content: disk, saved: disk, conflict: null });
        onNotify(`« ${title} » mise à jour depuis le disque`);
      } else if (disk === tab.content) {
        patchTab(tab.path, { saved: disk, conflict: null });
      } else {
        // Modifs locales + modification externe : on ne touche à rien, on prévient
        patchTab(tab.path, { conflict: { kind: "changed", disk } });
      }
    },
    [patchTab, dropTab, onNotify],
  );

  const syncWithDisk = useCallback(
    (paths: string[], contentOnly: boolean) => {
      for (const tab of tabsRef.current) {
        const touched = paths.some((p) => samePath(p, tab.path));
        if (touched || !contentOnly) void syncTab(tab.path);
      }
    },
    [syncTab],
  );

  /* ---------- résolution des conflits ---------- */

  const loadDisk = useCallback(
    (path: string) => {
      const conflict = findTab(tabsRef.current, path)?.conflict;
      if (!conflict || conflict.kind !== "changed") return;
      patchTab(path, { content: conflict.disk, saved: conflict.disk, conflict: null });
    },
    [patchTab],
  );

  const keepMine = useCallback(
    (path: string) => {
      const conflict = findTab(tabsRef.current, path)?.conflict;
      if (!conflict || conflict.kind !== "changed") return;
      patchTab(path, { saved: conflict.disk, conflict: null });
    },
    [patchTab],
  );

  const recreate = useCallback(
    async (path: string) => {
      const tab = findTab(tabsRef.current, path);
      if (tab) await writeTab(tab.path, tab.content);
    },
    [writeTab],
  );

  /** Glisser-déposer d'un onglet : place `path` à la position de `before` (null = à la fin). */
  const moveTab = useCallback(
    (path: string, before: string | null) => {
      const list = tabsRef.current;
      const tab = findTab(list, path);
      if (!tab || (before && samePath(before, path))) return;
      const rest = list.filter((t) => t !== tab);
      const at = before ? rest.findIndex((t) => samePath(t.path, before)) : -1;
      setTabs(at < 0 ? [...rest, tab] : [...rest.slice(0, at), tab, ...rest.slice(at)]);
    },
    [setTabs],
  );

  return {
    tabs,
    activePath,
    moveTab,
    activeTab,
    openFile,
    activate,
    closeTab,
    dropTab,
    confirmDiscardAll,
    resetAll,
    setContent,
    setContentOf,
    setMode,
    save,
    saveOf,
    autoSaveAll,
    dirtyCount,
    reopenClosed,
    showHome,
    toggleTask,
    renamePath,
    syncWithDisk,
    loadDisk,
    keepMine,
    recreate,
  };
}