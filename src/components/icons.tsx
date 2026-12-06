/** Petites icônes SVG (les caractères ▶ ❚❚ s'affichent en emoji sous Windows). */

export function ChevronIcon({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="10"
      height="10"
      aria-hidden="true"
      className={`inline-block shrink-0 transition-transform duration-200 ${open ? "rotate-90" : ""} ${className}`}
    >
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type IconProps = { size?: number; className?: string };

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function FolderIcon({ open = false, size = 15, className = "" }: IconProps & { open?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" className={className}>
      {open ? (
        <path {...stroke} d="M1.8 12.5V4.3c0-.6.5-1 1-1h3.3l1.5 1.6h5.1c.6 0 1 .4 1 1v1.3M1.8 12.5l1.8-5.2c.2-.5.6-.8 1.1-.8h9.6c.6 0 1 .6.8 1.2l-1.6 4.3c-.2.4-.6.7-1 .7H2.8" />
      ) : (
        <path {...stroke} d="M1.8 12.2V4.3c0-.6.5-1 1-1h3.3l1.5 1.6h5.6c.6 0 1 .4 1 1v6.3c0 .6-.4 1-1 1H2.8c-.5 0-1-.4-1-1z" />
      )}
    </svg>
  );
}

export function FileIcon({ size = 14, className = "" }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" className={className}>
      <path {...stroke} d="M4 1.8h5.2L12.5 5v8.2c0 .6-.4 1-1 1H4c-.6 0-1-.4-1-1V2.8c0-.6.4-1 1-1z" />
      <path {...stroke} d="M9 1.9V5h3.4M5.4 8.3h5M5.4 10.8h3.4" />
    </svg>
  );
}

export function NewFileIcon({ size = 14 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M8.5 14.2H4c-.6 0-1-.4-1-1V2.8c0-.6.4-1 1-1h5.2L12.5 5v3.2M9 1.9V5h3.4M12 10.5v4M10 12.5h4" />
    </svg>
  );
}

export function NewFolderIcon({ size = 14 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M8 13.2H2.8c-.5 0-1-.4-1-1V4.3c0-.6.5-1 1-1h3.3l1.5 1.6h5.6c.6 0 1 .4 1 1v2.4M12 10v4.4M9.8 12.2h4.4" />
    </svg>
  );
}

export function PencilIcon({ size = 13 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M10.8 2.6l2.6 2.6-8 8H2.8v-2.6zM9.3 4.1l2.6 2.6" />
    </svg>
  );
}

export function TrashIcon({ size = 13 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M2.5 4.3h11M6.2 4.3V2.6h3.6v1.7M3.8 4.3l.7 9c0 .5.4.9 1 .9h5c.6 0 1-.4 1-.9l.7-9M6.6 7v4.6M9.4 7v4.6" />
    </svg>
  );
}

export function DotsIcon({ size = 14 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
      <circle cx="8" cy="8" r="1.3" fill="currentColor" />
      <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function PlayIcon({ size = 10 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d="M4.5 2.8v10.4L13 8z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ size = 10 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <rect x="3.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
    </svg>
  );
}

/** Panneau latéral (afficher / masquer la barre des fichiers). */
export function SidebarIcon({ size = 15 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <rect {...stroke} x="1.8" y="2.6" width="12.4" height="10.8" rx="2" />
      <path {...stroke} d="M6 2.8v10.4M3.4 5.4h1.1M3.4 7.4h1.1" />
    </svg>
  );
}

/** Tout replier. */
export function CollapseIcon({ size = 14 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M4.5 2.5L8 6l3.5-3.5M4.5 13.5L8 10l3.5 3.5" />
    </svg>
  );
}

/** Context Pack (boîte). */
export function PackIcon({ size = 14 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M2.5 5L8 2.3 13.5 5v6L8 13.7 2.5 11zM2.5 5L8 7.7 13.5 5M8 7.7v6" />
    </svg>
  );
}

/** Chevron vers le bas (menus). */
export function CaretIcon({ size = 10 }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path {...stroke} d="M4 6l4 4 4-4" />
    </svg>
  );
}
