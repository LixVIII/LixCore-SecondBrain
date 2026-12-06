import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { samePath } from "../lib/vault";
import { ContextMenu, type MenuItem, type MenuState } from "./ContextMenu";

export interface TabItem {
  path: string;
  title: string;
  subtitle: string;
  dirty: boolean;
  conflict: boolean;
}

interface TabBarProps {
  tabs: TabItem[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  /** Glisser-déposer : place l'onglet avant `before` (null = à la fin). */
  onMove?: (path: string, before: string | null) => void;
  /** Menu clic droit. */
  onCloseOthers?: (path: string) => void;
  onCloseAll?: () => void;
  onOpenRight?: (path: string) => void;
  onReveal?: (path: string) => void;
  isPinned?: (path: string) => boolean;
  onTogglePin?: (path: string) => void;
  /** Bouton « + » : nouvelle fiche. */
  onNew?: () => void;
}

const TAB_MIME = "application/x-secondbrain-tab";

export function TabBar({
  tabs,
  activePath,
  onSelect,
  onClose,
  onMove,
  onCloseOthers,
  onCloseAll,
  onOpenRight,
  onReveal,
  isPinned,
  onTogglePin,
  onNew,
}: TabBarProps) {
  const activeRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activePath, tabs.length]);

  const openMenu = (e: ReactMouseEvent, tab: TabItem) => {
    e.preventDefault();
    const items: MenuItem[] = [{ label: "Fermer", icon: "✕", onClick: () => onClose(tab.path) }];
    if (onCloseOthers) items.push({ label: "Fermer les autres", icon: "⊟", onClick: () => onCloseOthers(tab.path), disabled: tabs.length < 2 });
    if (onCloseAll) items.push({ label: "Tout fermer", icon: "⊠", onClick: onCloseAll });
    items.push("separator");
    if (onOpenRight) items.push({ label: "Ouvrir à droite", icon: "◫", onClick: () => onOpenRight(tab.path) });
    if (onTogglePin) {
      const pinned = isPinned?.(tab.path);
      items.push({ label: pinned ? "Désépingler" : "Épingler", icon: "📌", onClick: () => onTogglePin(tab.path) });
    }
    if (onReveal) items.push({ label: "Montrer dans l'arborescence", icon: "⌖", onClick: () => onReveal(tab.path) });
    items.push({
      label: "Copier le chemin",
      icon: "⧉",
      onClick: () => void navigator.clipboard.writeText(tab.subtitle).catch(() => undefined),
    });
    setMenu({ x: e.clientX, y: e.clientY, title: tab.title, items });
  };

  return (
    <div className="fx-tabs">
      <div
        role="tablist"
        onWheel={(e) => {
          if (e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY;
        }}
        onDragOver={(e) => {
          if (!dragging || !e.dataTransfer.types.includes(TAB_MIME)) return;
          e.preventDefault();
          if (e.target === e.currentTarget) setDropBefore(null);
        }}
        onDrop={(e) => {
          if (!dragging) return;
          e.preventDefault();
          if (dropBefore !== undefined) onMove?.(dragging, dropBefore);
          setDragging(null);
          setDropBefore(undefined);
        }}
        onDoubleClick={(e) => {
          // Double-clic dans le vide de la barre : nouvelle fiche (comme Obsidian / un navigateur)
          if (e.target === e.currentTarget) onNew?.();
        }}
        className="fx-tabs-scroll"
      >
        {tabs.map((tab) => {
          const active = activePath !== null && samePath(tab.path, activePath);
          return (
            <div
              key={tab.path}
              ref={active ? activeRef : undefined}
              role="tab"
              aria-selected={active}
              title={tab.subtitle}
              draggable={!!onMove}
              onDragStart={(e) => {
                setDragging(tab.path);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData(TAB_MIME, tab.path);
              }}
              onDragEnd={() => {
                setDragging(null);
                setDropBefore(undefined);
              }}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                const after = e.clientX > r.left + r.width / 2;
                const idx = tabs.indexOf(tab);
                setDropBefore(after ? (tabs[idx + 1]?.path ?? null) : tab.path);
              }}
              onClick={() => onSelect(tab.path)}
              onContextMenu={(e) => openMenu(e, tab)}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(tab.path);
                }
              }}
              className={`fx-tab anim-fade-in group ${active ? "is-active" : ""} ${
                dragging === tab.path ? "is-dragging" : ""
              } ${dragging && dropBefore === tab.path ? "drop-before" : ""}`}
            >
              {tab.conflict ? (
                <span className="text-amber-400" title="Modifiée sur le disque">
                  ⚠
                </span>
              ) : (
                <span className="fx-tab-icon">{isPinned?.(tab.path) ? "📌" : "◇"}</span>
              )}
              <span className="truncate">{tab.title}</span>
              <button
                type="button"
                aria-label={`Fermer ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.path);
                }}
                className="fx-tab-close"
              >
                {tab.dirty ? (
                  <>
                    <span className="fx-dirty-dot group-hover:hidden" />
                    <span className="hidden group-hover:inline">×</span>
                  </>
                ) : (
                  <span className={active ? "" : "invisible group-hover:visible"}>×</span>
                )}
              </button>
            </div>
          );
        })}
        {dragging && dropBefore === null && <span className="fx-tab-drop-end" />}
      </div>
      {onNew && (
        <button onClick={onNew} className="fx-tab-new" title="Nouvelle fiche (Ctrl+N)">
          ＋
        </button>
      )}
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}
