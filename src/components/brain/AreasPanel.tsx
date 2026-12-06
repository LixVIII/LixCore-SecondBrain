import { memo, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ROOT_FOLDER, type BrainData, type FolderStyles } from "../../lib/brainGraph";
import { rootDisplayColor, TIME_GRADIENT, type BrainSettings } from "../../lib/brainSettings";
import { ContextMenu, type MenuState } from "../ContextMenu";
import { FOLDER_COLORS, FOLDER_ICONS } from "../../lib/folderStyle";
import { ChevronIcon, DotsIcon, FileIcon, FolderIcon, NewFileIcon, NewFolderIcon, PencilIcon, TrashIcon } from "../icons";

interface FolderNode {
  key: string;
  name: string;
  color: string | null;
  icon?: string | null;
  children: FolderNode[];
  files: number[];
  count: number;
}

interface AreasPanelProps {
  data: BrainData;
  settings: BrainSettings;
  focusFolder: string | null;
  selectedNote: number | null;
  onFocusFolder: (folder: string | null) => void;
  onSelectNote: (note: number) => void;
  onOpenNote: (note: number) => void;
  onReset: () => void;
  /** Création dans un dossier (clé relative, ou ROOT_FOLDER pour la racine MAIN). */
  onNewFile: (folder: string) => void;
  onNewFolder: (folder: string) => void;
  onRenameNote: (note: number) => void;
  onDeleteNote: (note: number) => void;
  onRenameFolder: (folder: string) => void;
  onDeleteFolder: (folder: string) => void;
  folderStyles: FolderStyles;
  onSetFolderStyle: (folder: string, patch: { color?: string; icon?: string }) => void;
  /** Fiches trouvées par la recherche (null = pas de recherche) : l'arbre se filtre en direct. */
  matches?: Set<number> | null;
}

const EXPANDED_KEY = "secondBrain.brainPanelExpanded";
const loadExpanded = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};

/** Nombre maximal de fiches listées pendant une recherche (le reste est résumé). */
const SEARCH_ROWS = 150;

const monthLabel =(ms: number) => new Date(ms).toLocaleDateString("fr-FR", { month: "short", year: "numeric" });

/** Arborescence zones (sous-dossiers de MAIN) → sous-dossiers → fiches. */
function buildTree(data: BrainData, styles: FolderStyles): FolderNode[] {
  const styleOf = (key: string) => {
    const k = key.toLowerCase();
    for (const [s, v] of Object.entries(styles)) if (s.toLowerCase() === k) return v;
    return undefined;
  };
  const roots = data.areas.map<FolderNode>((a) => ({
    key: a.folder,
    name: a.name,
    color: a.color,
    icon: a.icon,
    children: [],
    files: [],
    count: a.count,
  }));
  const byKey = new Map<string, FolderNode>(roots.map((r) => [r.key, r]));

  for (const n of data.notes) {
    const area = data.areas[n.area];
    if (area.folder === ROOT_FOLDER) {
      byKey.get(ROOT_FOLDER)?.files.push(n.index);
      continue;
    }
    const dirs = n.relPath.split("/").slice(0, -1);
    const start = area.folder.split("/").length;
    let node = byKey.get(area.folder)!;
    for (let d = start; d < dirs.length; d++) {
      const key = dirs.slice(0, d + 1).join("/");
      let child = byKey.get(key);
      if (!child) {
        const st = styleOf(key);
        child = { key, name: dirs[d], color: st?.color ?? null, icon: st?.icon ?? null, children: [], files: [], count: 0 };
        byKey.set(key, child);
        node.children.push(child);
      }
      child.count++;
      node = child;
    }
    node.files.push(n.index);
  }

  const sortRec = (node: FolderNode) => {
    node.children.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
    node.files.sort((a, b) => data.notes[a].name.localeCompare(data.notes[b].name, "fr", { sensitivity: "base" }));
    node.children.forEach(sortRec);
  };
  roots.forEach(sortRec);
  return roots;
}

/** Ne garde que les dossiers qui contiennent des fiches trouvées (compteurs = nombre de résultats). */
function pruneTree(nodes: FolderNode[], keep: Set<number>): FolderNode[] {
  const out: FolderNode[] = [];
  for (const n of nodes) {
    const children = pruneTree(n.children, keep);
    const files = n.files.filter((i) => keep.has(i));
    const count = files.length + children.reduce((s, c) => s + c.count, 0);
    if (count > 0) out.push({ ...n, children, files, count });
  }
  return out;
}

/** Clés des dossiers qui contiennent la fiche (pour les déplier). */
function ancestorsOf(data: BrainData, note: number): string[] {
  const n = data.notes[note];
  const area = data.areas[n.area];
  if (area.folder === ROOT_FOLDER) return [ROOT_FOLDER];
  const dirs = n.relPath.split("/").slice(0, -1);
  const start = area.folder.split("/").length;
  const keys = [area.folder];
  for (let d = start; d < dirs.length; d++) keys.push(dirs.slice(0, d + 1).join("/"));
  return keys;
}

const HoverBtn = ({ title, onClick, children }: { title: string; onClick: (e: MouseEvent) => void; children: ReactNode }) => (
  <button
    title={title}
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    onDoubleClick={(e) => e.stopPropagation()}
    className="flex h-5 w-5 items-center justify-center rounded text-zinc-400 transition hover:bg-white/15 hover:text-white"
  >
    {children}
  </button>
);

export const AreasPanel = memo(function AreasPanel({
  data,
  settings,
  focusFolder,
  selectedNote,
  onFocusFolder,
  onSelectNote,
  onOpenNote,
  onReset,
  onNewFile,
  onNewFolder,
  onRenameNote,
  onDeleteNote,
  onRenameFolder,
  onDeleteFolder,
  folderStyles,
  onSetFolderStyle,
  matches = null,
}: AreasPanelProps) {
  const fullTree = useMemo(() => buildTree(data, folderStyles), [data, folderStyles]);
  // Recherche en cours : arbre filtré en temps réel, tout déplié
  const searching = matches !== null;
  const tree = useMemo(() => (matches ? pruneTree(fullTree, matches) : fullTree), [fullTree, matches]);
  // Dossiers ouverts mémorisés entre deux lancements
  const [expanded, setExpanded] = useState<Set<string>>(loadExpanded);
  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    } catch {
      /* stockage indisponible */
    }
  }, [expanded]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const rowRefs = useRef(new Map<number, HTMLButtonElement>());
  const colorBy = settings.colorBy;

  useEffect(() => {
    if (selectedNote === null || !data.notes[selectedNote]) return;
    const keys = ancestorsOf(data, selectedNote);
    setExpanded((prev) => (keys.every((k) => prev.has(k)) ? prev : new Set([...prev, ...keys])));
    const id = window.setTimeout(
      () => rowRefs.current.get(selectedNote)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      60,
    );
    return () => window.clearTimeout(id);
  }, [selectedNote, data]);

  // Dossier mis en avant (clic dans la 3D) : on déplie ses parents et on le fait défiler jusqu'à lui
  const folderRefs = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    if (!focusFolder || focusFolder === ROOT_FOLDER) return;
    const parts = focusFolder.split("/");
    const keys = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
    setExpanded((prev) => (keys.every((k) => prev.has(k)) ? prev : new Set([...prev, ...keys])));
    const id = window.setTimeout(
      () => folderRefs.current.get(focusFolder)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      60,
    );
    return () => window.clearTimeout(id);
  }, [focusFolder]);

  /** Replie tous les dossiers du panneau. */
  const collapseAll = () => setExpanded(new Set());

  const toggle = (key: string, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const want = open ?? !next.has(key);
      if (want) next.add(key);
      else next.delete(key);
      return next;
    });

  const clickFolder = (key: string) => {
    if (focusFolder === key) {
      toggle(key, false);
      onFocusFolder(null);
    } else {
      toggle(key, true);
      onFocusFolder(key);
    }
  };

  const dimmedByFocus = (key: string) =>
    focusFolder !== null && focusFolder !== key && !key.startsWith(focusFolder + "/") && !focusFolder.startsWith(key + "/");

  /* ---------- menus contextuels ---------- */

  const at = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY });

  const rootMenu = (e: MouseEvent) => {
    e.preventDefault();
    setMenu({
      ...at(e),
      title: data.root.name,
      items: [
        { label: "Nouvelle fiche ici", icon: <NewFileIcon />, onClick: () => onNewFile(ROOT_FOLDER) },
        { label: "Nouveau sous-dossier", icon: <NewFolderIcon />, onClick: () => onNewFolder(ROOT_FOLDER) },
        "separator",
        { label: "Renommer", icon: <PencilIcon />, onClick: () => undefined, disabled: true, hint: "Dossier racine protégé" },
        { label: "Supprimer", icon: <TrashIcon />, onClick: () => undefined, disabled: true, danger: true, hint: "Dossier racine protégé" },
      ],
    });
  };

  const folderMenu = (e: MouseEvent, node: FolderNode) => {
    e.preventDefault();
    e.stopPropagation();
    const real = node.key !== ROOT_FOLDER; // « Racine » = fiches posées dans MAIN, pas un vrai dossier
    setMenu({
      ...at(e),
      title: node.name,
      items: [
        { label: "Nouvelle fiche ici", icon: <NewFileIcon />, onClick: () => onNewFile(node.key) },
        { label: "Nouveau sous-dossier", icon: <NewFolderIcon />, onClick: () => onNewFolder(node.key) },
        "separator",
        { label: "Mettre en avant", icon: <FolderIcon open />, onClick: () => clickFolder(node.key) },
        ...(real
          ? ([
              "separator",
              {
                kind: "colors",
                label: "Couleur du dossier",
                colors: FOLDER_COLORS,
                value: node.color && folderStyles[node.key]?.color ? node.color : null,
                onPick: (color: string | null) => onSetFolderStyle(node.key, { color: color ?? undefined }),
              },
              {
                kind: "icons",
                label: "Icône",
                icons: FOLDER_ICONS,
                value: node.icon ?? null,
                onPick: (icon: string | null) => onSetFolderStyle(node.key, { icon: icon ?? undefined }),
              },
            ] as MenuState["items"])
          : []),
        "separator",
        {
          label: "Renommer",
          icon: <PencilIcon />,
          onClick: () => onRenameFolder(node.key),
          disabled: !real,
          hint: "Ce groupe n'est pas un dossier",
        },
        {
          label: "Supprimer le dossier",
          icon: <TrashIcon />,
          onClick: () => onDeleteFolder(node.key),
          danger: true,
          disabled: !real,
          hint: "Ce groupe n'est pas un dossier",
        },
      ],
    });
  };

  const fileMenu = (e: MouseEvent, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      ...at(e),
      title: data.notes[i].name,
      items: [
        { label: "Ouvrir", icon: <FileIcon />, onClick: () => onOpenNote(i) },
        { label: "Centrer dans la 3D", icon: <DotsIcon />, onClick: () => onSelectNote(i) },
        "separator",
        { label: "Renommer", icon: <PencilIcon />, onClick: () => onRenameNote(i) },
        { label: "Supprimer", icon: <TrashIcon />, onClick: () => onDeleteNote(i), danger: true },
      ],
    });
  };

  /* ---------- rendu ---------- */

  // Recherche : l'arbre est tout déplié → on plafonne le nombre de fiches affichées
  // (« s » trouverait tout le vault : des milliers de lignes à chaque frappe)
  let budget = searching ? SEARCH_ROWS : Infinity;
  let hidden = 0;

  const renderFolder = (node: FolderNode, depth: number): ReactNode => {
    if (searching && budget <= 0) {
      hidden += node.count;
      return null;
    }
    const open = searching || expanded.has(node.key);
    const active = focusFolder === node.key;
    const dim = dimmedByFocus(node.key);
    return (
      <li key={node.key}>
        <div
          ref={(el) => {
            if (el) folderRefs.current.set(node.key, el);
            else folderRefs.current.delete(node.key);
          }}
          onContextMenu={(e) => folderMenu(e, node)}
          className={`group flex items-center rounded-md transition-colors ${
            active ? "bg-[var(--accent)]/20 text-white shadow-[inset_2px_0_0_var(--accent)]" : "hover:bg-white/5"
          } ${dim ? "text-zinc-600" : "text-zinc-200"}`}
          style={{ paddingLeft: depth * 12 }}
        >
          <button
            onClick={() => toggle(node.key)}
            className="flex h-6 w-5 shrink-0 items-center justify-center text-zinc-500 hover:text-zinc-200"
            title={open ? "Replier" : "Déplier"}
          >
            <ChevronIcon open={open} />
          </button>
          <button onClick={() => clickFolder(node.key)} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 text-left">
            {node.icon && <span className="shrink-0 text-[12px] leading-none">{node.icon}</span>}
            {node.color ? (
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: node.color, boxShadow: `0 0 6px ${node.color}` }} />
            ) : (
              !node.icon && <FolderIcon open={open} size={13} className="shrink-0 text-zinc-500" />
            )}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <span className="text-zinc-500 tabular-nums group-hover:hidden">{node.count}</span>
          </button>
          <span className="hidden shrink-0 items-center gap-0.5 pr-1 group-hover:flex">
            <HoverBtn title={`Nouvelle fiche dans « ${node.name} »`} onClick={() => onNewFile(node.key)}>
              <NewFileIcon size={12} />
            </HoverBtn>
            <HoverBtn title="Plus d'actions" onClick={(e) => folderMenu(e, node)}>
              <DotsIcon size={12} />
            </HoverBtn>
          </span>
        </div>
        {open && (
          <ul className="anim-tree-in ml-[9px] border-l border-white/5">
            {node.children.map((c) => renderFolder(c, depth + 1))}
            {node.files.map((i) => renderFile(i, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  const renderFile = (i: number, depth: number) => {
    if (budget <= 0) {
      hidden++;
      return null;
    }
    budget--;
    const n = data.notes[i];
    const selected = selectedNote === i;
    const hit = searching && matches!.has(i);
    return (
      <li key={n.path} className="group relative" onContextMenu={(e) => fileMenu(e, i)}>
        <button
          ref={(el) => {
            if (el) rowRefs.current.set(i, el);
            else rowRefs.current.delete(i);
          }}
          onClick={() => onSelectNote(i)}
          onDoubleClick={() => onOpenNote(i)}
          title={`${n.relPath}\nClic : centrer · Double-clic : ouvrir · Clic droit : actions`}
          className={`flex w-full items-center gap-2 rounded-md py-1 pr-8 text-left text-[11px] transition-colors ${
            selected
              ? "bg-[var(--accent)]/20 text-white shadow-[inset_2px_0_0_var(--accent)]"
              : hit
                ? "text-zinc-100 hover:bg-white/5"
                : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
          }`}
          style={{ paddingLeft: depth * 12 + 8 }}
        >
          <FileIcon size={12} className={`shrink-0 ${selected ? "text-[var(--accent)]" : "text-zinc-600"}`} />
          <span className="min-w-0 flex-1 truncate">{n.name}</span>
        </button>
        <span className="absolute top-1/2 right-1 hidden -translate-y-1/2 items-center group-hover:flex">
          <HoverBtn title="Actions" onClick={(e) => fileMenu(e, i)}>
            <DotsIcon size={12} />
          </HoverBtn>
        </span>
      </li>
    );
  };

  // Même logique que le halo 3D : couleur choisie, sinon couleur principale, sinon doré
  const rootColor = rootDisplayColor(settings);

  const swatch =
    colorBy === "time"
      ? `linear-gradient(90deg, ${TIME_GRADIENT.join(",")})`
      : colorBy === "gradient"
        ? `linear-gradient(90deg, ${settings.color}, ${settings.color2})`
        : null;

  return (
    <div className="brain-panel anim-panel-left pointer-events-auto absolute top-3 left-3 flex max-h-[calc(100%-1.5rem)] w-64 flex-col">
      <div className="px-4 pt-3 pb-2">
        <div className="flex items-center">
          <p className="flex-1 text-[10px] font-semibold tracking-[0.18em] text-zinc-500 uppercase">Areas of your brain</p>
          <button
            onClick={collapseAll}
            title="Tout replier"
            className="rounded px-1.5 py-0.5 text-[10px] text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200"
          >
            ⇤ Replier
          </button>
        </div>
        <div className="mt-2 flex gap-1.5">
          <button
            onClick={() => onNewFile(focusFolder ?? ROOT_FOLDER)}
            title={focusFolder ? "Nouvelle fiche dans le dossier sélectionné" : `Nouvelle fiche dans ${data.root.name}`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--accent)]/25 py-1 text-[11px] text-white transition hover:bg-[var(--accent)]/40"
          >
            <NewFileIcon size={12} /> Fiche
          </button>
          <button
            onClick={() => onNewFolder(focusFolder ?? ROOT_FOLDER)}
            title={focusFolder ? "Nouveau sous-dossier dans le dossier sélectionné" : `Nouveau dossier dans ${data.root.name}`}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-white/10 py-1 text-[11px] text-zinc-300 transition hover:border-white/25 hover:text-white"
          >
            <NewFolderIcon size={12} /> Dossier
          </button>
        </div>
        {swatch ? (
          <div className="mt-2">
            <div className="h-1.5 rounded-full" style={{ background: swatch }} />
            {colorBy === "time" && (
              <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                <span>{monthLabel(data.timeMin)}</span>
                <span>{monthLabel(data.timeMax)}</span>
              </div>
            )}
            {colorBy === "gradient" && (
              <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                <span>{settings.gradientAxis === "depth" ? data.root.name : "début"}</span>
                <span>{settings.gradientAxis === "depth" ? "plus profond" : "fin de la forme"}</span>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-1 text-[11px] text-zinc-500">{colorBy === "folder" ? "Une couleur par dossier" : colorBy === "level" ? "Une couleur par niveau" : "Tout dans ta couleur"}</p>
        )}
      </div>

      {/* Racine du vault : le point d'origine de tout */}
      <button
        onClick={onReset}
        onContextMenu={rootMenu}
        title={`${data.root.name} · racine du vault\nClic : tout afficher · Clic droit : actions`}
        className="brain-root-row mx-2 mb-1 flex items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition hover:brightness-125"
        style={{ ["--root" as string]: rootColor }}
      >
        <span className="brain-root-dot" />
        <span className="min-w-0 flex-1 truncate font-semibold tracking-wide text-zinc-50">{data.root.name}</span>
        <span className="text-[10px] text-zinc-400 tabular-nums">{data.notes.length} fiches</span>
      </button>

      {searching && (
        <p className="mx-3 mb-1 flex items-center gap-1.5 text-[10px] text-zinc-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
          {matches!.size} résultat{matches!.size > 1 ? "s" : ""} · clic : centrer · double-clic : ouvrir
        </p>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-1 text-xs">
        {tree.length === 0 && <li className="px-2 py-2 text-zinc-500">{searching ? "Aucun résultat." : "Aucune fiche."}</li>}
        {tree.map((node) => renderFolder(node, 0))}
        {hidden > 0 && (
          <li className="px-2 py-2 text-[10px] text-zinc-500">
            + {hidden} autre{hidden > 1 ? "s" : ""} résultat{hidden > 1 ? "s" : ""} · affine la recherche pour les voir
          </li>
        )}
      </ul>

      <div className="space-y-2 border-t border-white/5 px-4 py-3 text-xs">
        <p className="text-[10px] leading-relaxed text-zinc-500">
          Clic : mettre en avant · Double-clic : ouvrir · Clic droit : actions
          <br />
          Glisser pour tourner · Molette pour zoomer
        </p>
        <button
          onClick={onReset}
          className="w-full rounded-full border border-white/10 py-1.5 text-zinc-300 transition hover:border-white/20 hover:bg-white/5"
        >
          Show everything
        </button>
      </div>

      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
});
