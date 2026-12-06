import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { flattenTree, type TreeNode } from "../lib/vault";
import { FOLDER_COLORS, FOLDER_ICONS } from "../lib/folderStyle";
import type { FolderStyle } from "../hooks/useVaultPrefs";
import type { MenuState } from "./ContextMenu";
import {
  ChevronIcon,
  DotsIcon,
  FileIcon,
  FolderIcon,
  NewFileIcon,
  NewFolderIcon,
  PencilIcon,
  TrashIcon,
} from "./icons";

export interface TreeHandlers {
  selected: string | null;
  selectedDir: string;
  onSelect: (path: string) => void;
  onSelectDir: (path: string) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  onNewFileIn: (dir: string) => void;
  onNewFolderIn: (dir: string) => void;
  onRenameDir: (path: string) => void;
  onDeleteDir: (path: string) => void;
  /** Dossier racine (MAIN) : ni renommage, ni suppression, ni déplacement. */
  isProtected: (path: string) => boolean;
  openMenu: (menu: MenuState) => void;
  /** Dossiers ouverts / repliés, mémorisés entre deux lancements. */
  isExpanded: (path: string, fallback: boolean) => boolean;
  setExpanded: (path: string, open: boolean) => void;
  folderStyle: (path: string) => FolderStyle | undefined;
  setFolderStyle: (path: string, patch: FolderStyle | null) => void;
  /** Glisser-déposer : déplacer `src` dans le dossier `destDir`. */
  onMove: (src: string, destDir: string) => void;
  isPinned: (path: string) => boolean;
  onTogglePin: (path: string) => void;
  /** Élément mis en évidence (clic dans la 3D). */
  highlighted?: string | null;
  /** Ouvrir dans le volet droit (éditeur côte à côte). */
  onOpenRight?: (path: string) => void;
  /** Sélection « Context Pack » : cases à cocher sur les fiches. */
  packMode?: boolean;
  isPacked?: (path: string) => boolean;
  /** Coche / décoche des fiches (une fiche, ou toutes celles d'un dossier). */
  setPacked?: (paths: string[], on: boolean) => void;
}

const samePathCI = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

/** Case à cocher du Context Pack (cochée, partielle ou vide). */
function PackBox({ state, onToggle }: { state: "on" | "off" | "some"; onToggle: () => void }) {
  return (
    <span
      role="checkbox"
      aria-checked={state === "on" ? true : state === "some" ? "mixed" : false}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border text-[9px] leading-none transition ${
        state === "off"
          ? "border-zinc-600 hover:border-[var(--accent)]"
          : "border-[var(--accent)] bg-[var(--accent)] text-zinc-950"
      }`}
    >
      {state === "on" ? "✓" : state === "some" ? "–" : ""}
    </span>
  );
}

/** Chemin en cours de glisser (dataTransfer n'est pas lisible pendant dragover). */
let dragging: string | null = null;

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** Le dossier `dest` peut-il recevoir `src` ? */
function canDrop(src: string | null, dest: string): boolean {
  if (!src) return false;
  const s = src.toLowerCase();
  const d = dest.toLowerCase();
  if (d === s || d.startsWith(s + "/")) return false; // dans lui-même
  return parentOf(s) !== d; // déjà dedans
}

interface FileTreeProps {
  nodes: TreeNode[];
  handlers: TreeHandlers;
  depth?: number;
}

export function FileTree({ nodes, handlers, depth = 0 }: FileTreeProps) {
  return (
    <ul className={depth > 0 ? "ml-[13px] border-l border-zinc-800/80 pl-1" : ""}>
      {nodes.map((node) => (
        <TreeItem key={node.path} node={node} handlers={handlers} depth={depth} />
      ))}
    </ul>
  );
}

const ROW =
  "group relative flex w-full items-center gap-1.5 rounded-md py-[5px] pr-1.5 pl-1 text-left text-[13px] transition-colors duration-150";

function ActionBtn({ title, onClick, children }: { title: string; onClick: (e: MouseEvent) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 transition hover:bg-zinc-700/80 hover:text-white"
    >
      {children}
    </button>
  );
}

function useDropTarget(dest: string, h: TreeHandlers, onHoverLong?: () => void) {
  const [over, setOver] = useState(false);
  const timer = useRef<number | null>(null);
  const clear = () => {
    setOver(false);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!canDrop(dragging, dest)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) {
          setOver(true);
          if (onHoverLong) timer.current = window.setTimeout(onHoverLong, 650); // ouvre le dossier survolé
        }
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) clear();
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        clear();
        const src = dragging;
        dragging = null;
        if (src && canDrop(src, dest)) h.onMove(src, dest);
      },
    },
  };
}

const dragProps = (path: string, label: string, enabled: boolean) =>
  enabled
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          dragging = path;
          // copyMove : déplacer dans l'arbre, ou déposer dans l'éditeur pour insérer un [[lien]]
          e.dataTransfer.effectAllowed = "copyMove";
          e.dataTransfer.setData("text/plain", label);
          if (/\.md$/i.test(path)) e.dataTransfer.setData("application/x-secondbrain-note", path);
        },
        onDragEnd: () => {
          dragging = null;
        },
      }
    : {};

function TreeItem({ node, handlers: h, depth }: { node: TreeNode; handlers: TreeHandlers; depth: number }) {
  if (node.isDir) return <FolderItem node={node} h={h} depth={depth} />;
  return <FileItem node={node} h={h} />;
}

function FolderItem({ node, h, depth }: { node: TreeNode; h: TreeHandlers; depth: number }) {
  const open = h.isExpanded(node.path, depth === 0);
  const setOpen = (v: boolean) => h.setExpanded(node.path, v);
  const isSelectedDir = h.selectedDir === node.path;
  const locked = h.isProtected(node.path);
  const files = flattenTree(node.children ?? []);
  const count = files.length;
  const style = h.folderStyle(node.path);
  const highlighted = samePathCI(h.highlighted, node.path);
  const packedCount = h.packMode && h.isPacked ? files.filter((f) => h.isPacked!(f.path)).length : 0;
  const packState = packedCount === 0 ? "off" : packedCount === count ? "on" : "some";
  const drop = useDropTarget(node.path, h, () => setOpen(true));

  const menu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    h.openMenu({
      x: e.clientX,
      y: e.clientY,
      title: node.name,
      items: [
        { label: "Nouvelle fiche ici", icon: <NewFileIcon />, onClick: () => h.onNewFileIn(node.path) },
        { label: "Nouveau sous-dossier", icon: <NewFolderIcon />, onClick: () => h.onNewFolderIn(node.path) },
        "separator",
        {
          kind: "colors",
          label: "Couleur du dossier (aussi dans la 3D)",
          colors: FOLDER_COLORS,
          value: style?.color ?? null,
          onPick: (color) => h.setFolderStyle(node.path, { color: color ?? undefined }),
        },
        {
          kind: "icons",
          label: "Icône",
          icons: FOLDER_ICONS,
          value: style?.icon ?? null,
          onPick: (icon) => h.setFolderStyle(node.path, { icon: icon ?? undefined }),
        },
        "separator",
        { label: "Renommer", icon: <PencilIcon />, onClick: () => h.onRenameDir(node.path), disabled: locked, hint: "Dossier racine protégé" },
        {
          label: "Mettre à la corbeille…",
          icon: <TrashIcon />,
          onClick: () => h.onDeleteDir(node.path),
          danger: true,
          disabled: locked,
          hint: "Dossier racine protégé",
        },
      ],
    });
  };

  const iconColor = style?.color ?? (locked ? "#fcd34d" : isSelectedDir ? "#a5b4fc" : undefined);

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        {...dragProps(node.path, node.name, !locked)}
        {...drop.props}
        onClick={() => {
          setOpen(!open);
          h.onSelectDir(node.path);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(!open);
            h.onSelectDir(node.path);
          }
        }}
        onContextMenu={menu}
        data-path={node.path}
        className={`${ROW} cursor-pointer ${
          drop.over
            ? "bg-[var(--accent)]/25 text-white ring-1 ring-[var(--accent)]/60"
            : highlighted
              ? "tree-reveal bg-[var(--accent)]/20 text-white ring-1 ring-[var(--accent)]/50"
              : isSelectedDir
                ? "bg-zinc-800/90 text-white"
                : "text-zinc-300 hover:bg-zinc-800/50 hover:text-zinc-100"
        }`}
      >
        <span className="flex w-3.5 shrink-0 justify-center text-zinc-500">
          <ChevronIcon open={open} />
        </span>
        {h.packMode && count > 0 && (
          <PackBox state={packState} onToggle={() => h.setPacked?.(files.map((f) => f.path), packState !== "on")} />
        )}
        {style?.icon ? (
          <span className="w-[15px] shrink-0 text-center text-[13px] leading-none">{style.icon}</span>
        ) : (
          <FolderIcon open={open} size={15} className="shrink-0 text-zinc-500" />
        )}
        <span
          className={`min-w-0 flex-1 truncate ${locked ? "font-semibold tracking-wide" : "font-medium"}`}
          style={iconColor && style?.color ? { color: style.color } : undefined}
        >
          {node.name}
        </span>
        {style?.color && (
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: style.color, boxShadow: `0 0 6px ${style.color}` }} />
        )}
        {locked && (
          <span className="rounded bg-amber-400/10 px-1 text-[9px] font-semibold tracking-wider text-amber-300/80 uppercase group-hover:hidden">
            racine
          </span>
        )}
        <span className="text-[11px] text-zinc-600 tabular-nums group-hover:hidden">{count}</span>
        <span className="hidden items-center gap-0.5 group-hover:flex">
          <ActionBtn title="Nouvelle fiche ici" onClick={() => h.onNewFileIn(node.path)}>
            <NewFileIcon size={13} />
          </ActionBtn>
          <ActionBtn title="Plus d'actions (clic droit)" onClick={menu}>
            <DotsIcon size={13} />
          </ActionBtn>
        </span>
      </div>
      {open && node.children && node.children.length > 0 && (
        <div className="anim-tree-in">
          <FileTree nodes={node.children} handlers={h} depth={depth + 1} />
        </div>
      )}
      {open && node.children && node.children.length === 0 && (
        <p className="anim-tree-in ml-[13px] border-l border-zinc-800/80 py-1 pl-4 text-[11px] text-zinc-600 italic">
          Dossier vide — glisse une fiche ici
        </p>
      )}
    </li>
  );
}

function FileItem({ node, h }: { node: TreeNode; h: TreeHandlers }) {
  const isSelected = node.path === h.selected;
  const highlighted = samePathCI(h.highlighted, node.path);
  const packed = !!h.packMode && !!h.isPacked?.(node.path);
  const title = node.name.replace(/\.md$/i, "");
  const pinned = h.isPinned(node.path);
  // Déposer sur une fiche = déposer dans son dossier
  const drop = useDropTarget(parentOf(node.path), h);

  const menu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    h.openMenu({
      x: e.clientX,
      y: e.clientY,
      title,
      items: [
        { label: "Ouvrir", icon: <FileIcon />, onClick: () => h.onSelect(node.path) },
        ...(h.onOpenRight
          ? [{ label: "Ouvrir à droite (côte à côte)", icon: <span>◫</span>, onClick: () => h.onOpenRight!(node.path) }]
          : []),
        { label: pinned ? "Désépingler" : "Épingler en haut", icon: <span>📌</span>, onClick: () => h.onTogglePin(node.path) },
        ...(h.setPacked
          ? [
              {
                label: packed ? "Retirer du Context Pack" : "Ajouter au Context Pack",
                icon: <span>📦</span>,
                onClick: () => h.setPacked!([node.path], !h.isPacked?.(node.path)),
              },
            ]
          : []),
        "separator",
        { label: "Nouvelle fiche ici", icon: <NewFileIcon />, onClick: () => h.onNewFileIn(parentOf(node.path)) },
        { label: "Nouveau sous-dossier", icon: <NewFolderIcon />, onClick: () => h.onNewFolderIn(parentOf(node.path)) },
        "separator",
        { label: "Renommer", icon: <PencilIcon />, onClick: () => h.onRename(node.path) },
        { label: "Mettre à la corbeille", icon: <TrashIcon />, onClick: () => h.onDelete(node.path), danger: true },
      ],
    });
  };

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        {...dragProps(node.path, title, true)}
        {...drop.props}
        onClick={() => h.onSelect(node.path)}
        onKeyDown={(e) => {
          if (e.key === "Enter") h.onSelect(node.path);
        }}
        onContextMenu={menu}
        data-path={node.path}
        title={`${title}\nGlisser pour déplacer · Clic droit : actions`}
        className={`${ROW} cursor-pointer ${
          drop.over
            ? "bg-[var(--accent)]/10"
            : highlighted
              ? "tree-reveal bg-[var(--accent)]/20 text-white ring-1 ring-[var(--accent)]/50"
              : isSelected
                ? "bg-[var(--accent)]/15 text-white shadow-[inset_2px_0_0_var(--accent)]"
                : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100"
        }`}
      >
        {h.packMode ? (
          <PackBox state={packed ? "on" : "off"} onToggle={() => h.setPacked?.([node.path], !packed)} />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <FileIcon size={14} className={`shrink-0 ${isSelected ? "text-[var(--accent)]" : "text-zinc-600"}`} />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {pinned && <span className="text-[10px] opacity-70 group-hover:hidden">📌</span>}
        <span className="hidden items-center gap-0.5 group-hover:flex">
          <ActionBtn title={pinned ? "Désépingler" : "Épingler"} onClick={() => h.onTogglePin(node.path)}>
            <span className={`text-[10px] ${pinned ? "" : "opacity-50 grayscale"}`}>📌</span>
          </ActionBtn>
          <ActionBtn title="Plus d'actions (clic droit)" onClick={menu}>
            <DotsIcon size={13} />
          </ActionBtn>
        </span>
      </div>
    </li>
  );
}
