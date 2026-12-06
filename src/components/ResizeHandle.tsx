import { useRef, type PointerEvent } from "react";

/**
 * Poignée de redimensionnement (façon Obsidian / Notion) posée sur le bord d'un panneau.
 * Tirer change la largeur ; double-clic : retour à la largeur par défaut.
 * `edge` : bord sur lequel elle est posée ("right" = la barre de gauche s'élargit en tirant vers la droite).
 */
interface Props {
  edge: "left" | "right";
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  onResize: (width: number) => void;
  /** Fin du glissement (pour enregistrer la largeur une seule fois). */
  onCommit?: (width: number) => void;
  label?: string;
}

export function ResizeHandle({ edge, width, min, max, defaultWidth, onResize, onCommit, label = "Redimensionner" }: Props) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null);

  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: width, last: width };
    document.body.classList.add("is-resizing");
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = (e.clientX - d.x) * (edge === "right" ? 1 : -1);
    const next = clamp(d.w + delta);
    if (next !== d.last) {
      d.last = next;
      onResize(next);
    }
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    document.body.classList.remove("is-resizing");
    onCommit?.(d.last);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={`${label} · double-clic : taille par défaut`}
      className={`fx-resize is-${edge}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        onResize(defaultWidth);
        onCommit?.(defaultWidth);
      }}
    />
  );
}
