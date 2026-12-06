import { memo, useEffect, useMemo, useState, type MouseEvent } from "react";
import { FileTree, type TreeHandlers } from "./FileTree";
import { ContextMenu, type MenuState } from "./ContextMenu";
import { CaretIcon, ChevronIcon, CollapseIcon, FolderIcon, NewFileIcon, NewFolderIcon, PackIcon, SidebarIcon, TrashIcon } from "./icons";
import { ResizeHandle } from "./ResizeHandle";
import { setUiPref, SIDEBAR_WIDTH, useUiPrefs } from "../lib/uiPrefs";
import { flattenTree, toWindowsPath, type TreeNode } from "../lib/vault";

interface SidebarProps {
  vault: string;
  isDefaultVault: boolean;
  tree: TreeNode[];
  hasError: boolean;
  selectedDirLabel: string;
  treeHandlers: Omit<TreeHandlers, "openMenu">;
  /** (ancien clic sur le vault : créer à la racine ; désormais dans le menu du vault) */
  onSelectRoot?: () => void;
  onChooseVault: () => void;
  onResetVault: () => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  /** (ancienne recherche de la barre : remplacée par la recherche du haut) */
  onOpenSearch?: () => void;
  pinned: string[];
  recent: string[];
  onOpenNote: (path: string) => void;
  trashCount: number;
  onOpenTrash: () => void;
  /** Replier tous les dossiers ouverts. */
  onCollapseAll: () => void;
  /** Élément à montrer (clic dans la 3D) et visibilité de la barre (pour le faire défiler). */
  revealPath: string | null;
  visible: boolean;
  /** Context Pack : mode sélection + bilan. */
  packMode: boolean;
  onTogglePackMode: () => void;
  packCount: number;
  packTokens: number;
  onCopyPack: () => void;
  onClearPack: () => void;
}

/** Petite section repliable (Épinglées / Récentes). */
function QuickList({
  title,
  icon,
  paths,
  activePath,
  onOpen,
  onUnpin,
}: {
  title: string;
  icon: string;
  paths: string[];
  activePath: string | null;
  onOpen: (path: string) => void;
  onUnpin?: (path: string) => void;
}) {
  const [open, setOpen] = useState(true);
  if (paths.length === 0) return null;
  return (
    <div className="fx-quick px-2 pb-1">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 px-1.5 py-1 text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase transition hover:text-zinc-300"
      >
        <ChevronIcon open={open} />
        {title}
        <span className="ml-auto font-normal tracking-normal text-zinc-600">{paths.length}</span>
      </button>
      {open && (
        <ul className="anim-tree-in">
          {paths.map((p) => {
            const name = (p.split("/").pop() ?? p).replace(/\.md$/i, "");
            const folder = p.split("/").slice(-2, -1)[0] ?? "";
            const active = activePath !== null && p.toLowerCase() === activePath.toLowerCase();
            return (
              <li key={p} className="group relative">
                <button
                  onClick={() => onOpen(p)}
                  title={p}
                  className={`flex w-full items-center gap-2 rounded-md py-1 pr-6 pl-2 text-left text-[13px] transition-colors ${
                    active ? "fx-row is-active" : "fx-row"
                  }`}
                >
                  <span className="w-3.5 shrink-0 text-center text-[11px]">{icon}</span>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="max-w-20 truncate text-[10px] text-zinc-600">{folder}</span>
                </button>
                {onUnpin && (
                  <button
                    onClick={() => onUnpin(p)}
                    title="Désépingler"
                    className="absolute top-1/2 right-1 hidden h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[11px] text-zinc-500 group-hover:flex hover:bg-zinc-700 hover:text-white"
                  >
                    ✕
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const Sidebar = memo(function Sidebar({
  vault,
  isDefaultVault,
  tree,
  hasError,
  selectedDirLabel,
  treeHandlers,
  onChooseVault,
  onResetVault,
  onNewFile,
  onNewFolder,
  pinned,
  recent,
  onOpenNote,
  trashCount,
  onOpenTrash,
  onCollapseAll,
  revealPath,
  visible,
  packMode,
  onTogglePackMode,
  packCount,
  packTokens,
  onCopyPack,
  onClearPack,
}: SidebarProps) {
  // Clic dans la 3D : l'élément est déplié dans l'arbre, on le fait défiler jusqu'à lui
  useEffect(() => {
    if (!revealPath || !visible) return;
    const id = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`aside [data-path="${CSS.escape(revealPath)}"]`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(id);
  }, [revealPath, visible]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  // Largeur : suivie en direct pendant le glissement, enregistrée à la fin
  const { sidebarWidth } = useUiPrefs();
  const [width, setWidth] = useState(sidebarWidth);
  useEffect(() => setWidth(sidebarWidth), [sidebarWidth]);
  const handlers: TreeHandlers = { ...treeHandlers, openMenu: setMenu };
  const vaultName = vault.split("/").pop() ?? vault;
  const allNotes = useMemo(() => flattenTree(tree), [tree]);
  const noteCount = allNotes.length;

  // On n'affiche que ce qui existe encore (une fiche a pu être supprimée hors de l'app)
  const existing = useMemo(() => new Set(allNotes.map((n) => n.path.toLowerCase())), [allNotes]);
  const pinnedShown = pinned.filter((p) => existing.has(p.toLowerCase()));
  const pinnedSet = new Set(pinnedShown.map((p) => p.toLowerCase()));
  const recentShown = recent.filter((p) => existing.has(p.toLowerCase()) && !pinnedSet.has(p.toLowerCase())).slice(0, 5);

  // Clic droit dans le vide : créer à la racine du vault
  const emptyMenu = (e: MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      title: vaultName,
      items: [
        { label: "Nouvelle fiche à la racine", icon: <NewFileIcon />, onClick: () => treeHandlers.onNewFileIn(vault) },
        { label: "Nouveau dossier à la racine", icon: <NewFolderIcon />, onClick: () => treeHandlers.onNewFolderIn(vault) },
      ],
    });
  };

  // Menu du vault (clic sur son nom) : changer de dossier, vault de test, créer à la racine
  const vaultMenu = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({
      x: r.left,
      y: r.bottom + 4,
      title: toWindowsPath(vault),
      items: [
        { label: "Changer de dossier…", icon: <FolderIcon open size={14} />, onClick: onChooseVault },
        ...(isDefaultVault ? [] : [{ label: "Revenir au vault par défaut", icon: <FolderIcon size={14} />, onClick: onResetVault }]),
        "separator",
        { label: "Nouvelle fiche à la racine", icon: <NewFileIcon />, onClick: () => treeHandlers.onNewFileIn(vault) },
        { label: "Nouveau dossier à la racine", icon: <NewFolderIcon />, onClick: () => treeHandlers.onNewFolderIn(vault) },
      ],
    });
  };

  return (
    <aside
      className="ui-panel fx-sidebar relative z-[2] flex shrink-0 flex-col border-r border-zinc-800/80"
      style={{ width }}
    >
      {/* En-tête compact : vault (menu) + masquer la barre, façon Obsidian */}
      <div className="fx-side-head">
        <button onClick={vaultMenu} className="fx-vault-btn" title={`${toWindowsPath(vault)} — changer de dossier, créer à la racine`}>
          <span className="fx-vault-icon">
            <FolderIcon open size={13} />
          </span>
          <span className="min-w-0 flex-1 truncate">{vaultName}</span>
          <span className="fx-vault-count">{noteCount}</span>
          <CaretIcon />
        </button>
        <button onClick={() => setUiPref("sidebarOpen", false)} className="fx-icon-btn" title="Masquer la barre des fichiers (Ctrl+Maj+E)">
          <SidebarIcon />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <QuickList
          title="Épinglées"
          icon="📌"
          paths={pinnedShown}
          activePath={treeHandlers.selected}
          onOpen={onOpenNote}
          onUnpin={treeHandlers.onTogglePin}
        />
        <QuickList title="Récentes" icon="🕘" paths={recentShown} activePath={treeHandlers.selected} onOpen={onOpenNote} />

        <div className="fx-tree-head">
          <span className="flex-1">Fiches</span>
          <button onClick={onNewFile} className="fx-mini-btn" title={`Nouvelle fiche dans « ${selectedDirLabel} » (Ctrl+N)`}>
            <NewFileIcon size={14} />
          </button>
          <button onClick={onNewFolder} className="fx-mini-btn" title={`Nouveau dossier dans « ${selectedDirLabel} »`}>
            <NewFolderIcon size={14} />
          </button>
          <button
            onClick={onTogglePackMode}
            className={`fx-mini-btn ${packMode ? "is-on" : ""}`}
            title="Context Pack : cocher des fiches pour les copier ensemble (prêt pour une IA)"
          >
            <PackIcon size={14} />
          </button>
          <button onClick={onCollapseAll} className="fx-mini-btn" title="Tout replier">
            <CollapseIcon size={14} />
          </button>
        </div>

        <nav className="min-h-40 px-2 pb-2" onContextMenu={emptyMenu}>
          {tree.length > 0 ? (
            <FileTree nodes={tree} handlers={handlers} />
          ) : (
            !hasError && <p className="px-3 text-sm text-zinc-500">Aucun fichier .md trouvé.</p>
          )}
        </nav>
      </div>

      {(packMode || packCount > 0) && (
        <div className="anim-fade-up border-t border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2.5">
          <p className="text-[11px] text-zinc-300">
            📦 <b className="text-white">{packCount}</b> fiche{packCount > 1 ? "s" : ""} ·{" "}
            <span className="tabular-nums">~{packTokens.toLocaleString("fr-FR")}</span> tokens
          </p>
          <div className="mt-2 flex gap-1.5">
            <button
              onClick={onCopyPack}
              disabled={packCount === 0}
              className="ui-accent-btn flex-1 rounded-md py-1 text-xs font-medium disabled:opacity-40"
            >
              Copier le pack
            </button>
            <button
              onClick={onClearPack}
              disabled={packCount === 0}
              className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
            >
              Vider
            </button>
            <button
              onClick={onTogglePackMode}
              title={packMode ? "Masquer les cases" : "Afficher les cases"}
              className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 transition hover:bg-zinc-800"
            >
              {packMode ? "✓" : "☐"}
            </button>
          </div>
        </div>
      )}

      <button
        onClick={onOpenTrash}
        className="flex items-center gap-2 border-t border-zinc-800/80 px-4 py-2.5 text-xs text-zinc-500 transition hover:bg-zinc-800/40 hover:text-zinc-200"
      >
        <TrashIcon size={14} /> Corbeille
        {trashCount > 0 && (
          <span className="ml-auto rounded-full bg-zinc-800 px-1.5 text-[10px] text-zinc-400 tabular-nums">{trashCount}</span>
        )}
      </button>

      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}

      <ResizeHandle
        edge="right"
        width={width}
        min={SIDEBAR_WIDTH.min}
        max={SIDEBAR_WIDTH.max}
        defaultWidth={SIDEBAR_WIDTH.def}
        onResize={setWidth}
        onCommit={(w) => setUiPref("sidebarWidth", w)}
        label="Largeur de la barre des fichiers"
      />
    </aside>
  );
});
