import { useCallback, useEffect, useState } from "react";
import { normalize, relativeTo } from "../lib/vault";

/**
 * Préférences d'interface propres à chaque vault, gardées en localStorage :
 * fiches épinglées, récentes, dossiers ouverts, couleur / icône des dossiers.
 * Tout est stocké en chemins RELATIFS au vault (« MAIN/Cours/Maths »).
 */

export interface FolderStyle {
  color?: string;
  icon?: string;
}

interface Prefs {
  pinned: string[];
  recent: string[];
  /** Dossier (relatif, en minuscules) → ouvert ? Absent = comportement par défaut. */
  expanded: Record<string, boolean>;
  folderStyles: Record<string, FolderStyle>;
}

const EMPTY: Prefs = { pinned: [], recent: [], expanded: {}, folderStyles: {} };
const MAX_RECENT = 8;

const keyFor = (vault: string) => `secondBrain.prefs.${normalize(vault).toLowerCase()}`;

function load(vault: string): Prefs {
  try {
    const raw = localStorage.getItem(keyFor(vault));
    if (raw) {
      const saved = { ...EMPTY, ...(JSON.parse(raw) as Partial<Prefs>) };
      if (Array.isArray(saved.expanded)) saved.expanded = {};
      return saved;
    }
  } catch {
    /* préférences illisibles : on repart de zéro */
  }
  return EMPTY;
}

/** Remplace le préfixe `from` par `to` (chemin exact ou contenu du dossier). */
function remapRel(p: string, from: string, to: string): string {
  const pl = p.toLowerCase();
  const fl = from.toLowerCase();
  if (pl === fl) return to;
  if (pl.startsWith(fl + "/")) return to + p.slice(from.length);
  return p;
}

const isUnder = (p: string, base: string) => {
  const pl = p.toLowerCase();
  const bl = base.toLowerCase();
  return pl === bl || pl.startsWith(bl + "/");
};

export function useVaultPrefs(vault: string) {
  const [prefs, setPrefs] = useState<Prefs>(() => load(vault));

  useEffect(() => setPrefs(load(vault)), [vault]);

  useEffect(() => {
    try {
      localStorage.setItem(keyFor(vault), JSON.stringify(prefs));
    } catch {
      /* stockage indisponible */
    }
  }, [prefs, vault]);

  const rel = useCallback((abs: string) => relativeTo(vault, normalize(abs)), [vault]);
  const abs = useCallback((r: string) => `${normalize(vault)}/${r}`, [vault]);

  const togglePin = useCallback(
    (path: string) => {
      const r = rel(path);
      setPrefs((p) => ({
        ...p,
        pinned: p.pinned.some((x) => x.toLowerCase() === r.toLowerCase())
          ? p.pinned.filter((x) => x.toLowerCase() !== r.toLowerCase())
          : [...p.pinned, r],
      }));
    },
    [rel],
  );

  const touchRecent = useCallback(
    (path: string) => {
      const r = rel(path);
      setPrefs((p) => {
        if (p.recent[0]?.toLowerCase() === r.toLowerCase()) return p;
        return { ...p, recent: [r, ...p.recent.filter((x) => x.toLowerCase() !== r.toLowerCase())].slice(0, MAX_RECENT) };
      });
    },
    [rel],
  );

  const setExpanded = useCallback(
    (path: string, open: boolean) => {
      const r = rel(path).toLowerCase();
      setPrefs((p) => (p.expanded[r] === open ? p : { ...p, expanded: { ...p.expanded, [r]: open } }));
    },
    [rel],
  );

  /** Replie d'un coup tous les dossiers donnés (chemins absolus). */
  const collapseAll = useCallback(
    (paths: string[]) => {
      setPrefs((p) => {
        const expanded = { ...p.expanded };
        for (const path of paths) expanded[rel(path).toLowerCase()] = false;
        return { ...p, expanded };
      });
    },
    [rel],
  );

  /** Déplie tous les dossiers parents d'un chemin (fichier ou dossier). */
  const revealParents = useCallback(
    (path: string) => {
      const parts = rel(path).split("/");
      setPrefs((p) => {
        const expanded = { ...p.expanded };
        let changed = false;
        for (let i = 1; i < parts.length; i++) {
          const k = parts.slice(0, i).join("/").toLowerCase();
          if (expanded[k] !== true) {
            expanded[k] = true;
            changed = true;
          }
        }
        return changed ? { ...p, expanded } : p;
      });
    },
    [rel],
  );

  const setFolderStyle = useCallback(
    (path: string, patch: FolderStyle | null) => {
      const r = rel(path);
      setPrefs((p) => {
        const styles = { ...p.folderStyles };
        if (patch === null) delete styles[r];
        else {
          const next = { ...styles[r], ...patch };
          if (!next.color) delete next.color;
          if (!next.icon) delete next.icon;
          if (Object.keys(next).length) styles[r] = next;
          else delete styles[r];
        }
        return { ...p, folderStyles: styles };
      });
    },
    [rel],
  );

  /** Un fichier ou dossier a été déplacé / renommé : tout ce qui pointait dessus suit. */
  const remap = useCallback(
    (oldAbs: string, newAbs: string) => {
      const from = rel(oldAbs);
      const to = rel(newAbs);
      setPrefs((p) => ({
        pinned: p.pinned.map((x) => remapRel(x, from, to)),
        recent: p.recent.map((x) => remapRel(x, from, to)),
        expanded: Object.fromEntries(Object.entries(p.expanded).map(([k, v]) => [remapRel(k, from.toLowerCase(), to.toLowerCase()), v])),
        folderStyles: Object.fromEntries(Object.entries(p.folderStyles).map(([k, v]) => [remapRel(k, from, to), v])),
      }));
    },
    [rel],
  );

  /** Un fichier ou dossier a quitté le vault (corbeille) : on l'oublie. */
  const forget = useCallback(
    (oldAbs: string) => {
      const r = rel(oldAbs);
      setPrefs((p) => ({
        ...p,
        pinned: p.pinned.filter((x) => !isUnder(x, r)),
        recent: p.recent.filter((x) => !isUnder(x, r)),
        expanded: Object.fromEntries(Object.entries(p.expanded).filter(([k]) => !isUnder(k, r.toLowerCase()))),
      }));
    },
    [rel],
  );

  /** Dossier ouvert ? `fallback` s'applique tant que l'utilisateur n'y a jamais touché. */
  const isExpanded = useCallback(
    (path: string, fallback: boolean) => prefs.expanded[rel(path).toLowerCase()] ?? fallback,
    [prefs.expanded, rel],
  );

  return {
    pinned: prefs.pinned.map(abs),
    recent: prefs.recent.map(abs),
    isExpanded,
    folderStyles: prefs.folderStyles,
    togglePin,
    touchRecent,
    setExpanded,
    collapseAll,
    revealParents,
    setFolderStyle,
    remap,
    forget,
  };
}

export type VaultPrefs = ReturnType<typeof useVaultPrefs>;
