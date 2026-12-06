import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readTextFile, stat } from "@tauri-apps/plugin-fs";
import { buildLinkResolver, extractWikiLinks } from "../lib/links";
import { fold, type SearchableNote } from "../lib/search";
import { flattenTree, normalize, relativeTo, type TreeNode } from "../lib/vault";

export interface NoteEntry extends SearchableNote {
  /** Cibles brutes des liens [[...]] sortants (utilisées par le Brain View). */
  links: string[];
  /** Date de dernière modification (ms), null si inconnue. */
  mtime: number | null;
}

interface Parsed {
  content: string;
  searchText: string;
  links: string[];
  mtime: number | null;
}

const keyOf = (path: string) => normalize(path).toLowerCase();

const parseNote = (content: string, mtime: number | null): Parsed => ({
  content,
  searchText: fold(content),
  links: extractWikiLinks(content),
  mtime,
});

/** Lit le contenu et la date de modification d'une fiche. */
async function loadNote(path: string): Promise<Parsed> {
  const [content, info] = await Promise.all([
    readTextFile(path),
    stat(path).catch(() => null), // permission ou fichier spécial : la date reste inconnue
  ]);
  return parseNote(content, info?.mtime ? info.mtime.getTime() : null);
}

async function mapPool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await fn(item);
      }
    }),
  );
}

/**
 * Index en mémoire du vault : liste des fiches, contenu, liens sortants.
 * La liste des fiches vient de l'arborescence ; le contenu est lu en tâche de fond.
 */
export function useVaultIndex(vault: string, tree: TreeNode[]) {
  const files = useMemo(() => flattenTree(tree), [tree]);
  const [parsed, setParsed] = useState<Record<string, Parsed>>({});
  const parsedRef = useRef(parsed);
  const filesRef = useRef(files);

  useEffect(() => {
    parsedRef.current = parsed;
  }, [parsed]);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  // Arborescence modifiée : retire les fiches disparues, lit les nouvelles
  useEffect(() => {
    const present = new Set(files.map((f) => keyOf(f.path)));

    setParsed((prev) => {
      const keys = Object.keys(prev);
      const kept = keys.filter((k) => present.has(k));
      if (kept.length === keys.length) return prev;
      return Object.fromEntries(kept.map((k) => [k, prev[k]]));
    });

    const missing = files.filter((f) => !(keyOf(f.path) in parsedRef.current));
    if (missing.length === 0) return;

    const batch: Record<string, Parsed> = {};
    void mapPool(missing, 8, async (f) => {
      try {
        batch[keyOf(f.path)] = await loadNote(f.path);
      } catch {
        /* fichier illisible : ignoré */
      }
    }).then(() =>
      setParsed((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(batch)) {
          if (!(k in next)) next[k] = v; // ne jamais écraser une version plus récente
        }
        return next;
      }),
    );
  }, [files]);

  /** Relit les fiches connues dont le chemin figure dans `paths` (appelé par le watcher). */
  const refresh = useCallback(async (paths: string[]) => {
    const byKey = new Map(filesRef.current.map((f) => [keyOf(f.path), f.path]));
    const targets = new Set<string>();
    for (const p of paths) {
      const k = keyOf(p);
      if (byKey.has(k)) targets.add(k);
    }
    if (targets.size === 0) return;

    const updates: Record<string, Parsed> = {};
    await Promise.all(
      [...targets].map(async (k) => {
        const path = byKey.get(k);
        if (!path) return;
        try {
          updates[k] = await loadNote(path);
        } catch {
          /* supprimée : le rechargement de l'arborescence fera le ménage */
        }
      }),
    );
    setParsed((prev) => ({ ...prev, ...updates }));
  }, []);

  const base = useMemo(
    () =>
      files.map((f) => ({
        path: f.path,
        name: f.name.replace(/\.md$/i, ""),
        relPath: relativeTo(vault, f.path),
      })),
    [files, vault],
  );

  const resolveLink = useMemo(() => buildLinkResolver(base), [base]);

  const notes = useMemo<NoteEntry[]>(
    () =>
      base.map((b) => {
        const p = parsed[keyOf(b.path)];
        return {
          ...b,
          content: p?.content ?? "",
          searchText: p?.searchText ?? "",
          links: p?.links ?? [],
          mtime: p?.mtime ?? null,
        };
      }),
    [base, parsed],
  );

  const indexing = useMemo(
    () => base.some((b) => !(keyOf(b.path) in parsed)),
    [base, parsed],
  );

  return { notes, resolveLink, indexing, refresh };
}