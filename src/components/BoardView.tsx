import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import { readFile } from "@tauri-apps/plugin-fs";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { NoteEntry } from "../hooks/useVaultIndex";
import {
  createBoard,
  IMAGE_RE,
  importBoardFile,
  listBoards,
  openBoardFile,
  readBoard,
  renameBoard,
  sanitizeHtml,
  saveBoardImage,
  simplify,
  strokePath,
  trashBoard,
  uid,
  writeBoard,
  type Board,
  type BoardBg,
  type BoardItem,
  type BoardMeta,
  type ShapeKind,
} from "../lib/board";
import { joinPath, relativeTo } from "../lib/vault";
import { LineIcon } from "./LineIcons";

/**
 * Tableau blanc libre, façon OneNote (onglet Notes › Tableau) : page blanche infinie où l'on écrit
 * n'importe où, dessine à main levée, pose des formes, des images, des fichiers et des fiches.
 * Tableaux rangés dans Tableaux/ du vault ; suppression = corbeille du vault (30 jours).
 */
interface Props {
  vault: string;
  notes: NoteEntry[];
  active: boolean;
  onOpenNote: (path: string) => void;
}

type Tool = "select" | "hand" | "text" | "pen" | "highlighter" | "eraser" | ShapeKind;
type Box = { x: number; y: number; w: number; h: number };

const LAST_KEY = "secondBrain.boardLast";
const INKS = ["auto", "#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"];
const HIGHLIGHTS = ["#fde047", "#86efac", "#f9a8d4", "#93c5fd", "#fdba74"];
const BGS: { id: BoardBg; label: string }[] = [
  { id: "white", label: "Blanc" },
  { id: "grid", label: "Quadrillé" },
  { id: "lines", label: "Lignes" },
  { id: "dots", label: "Points" },
  { id: "dark", label: "Sombre (thème)" },
];
const TOOLS: { id: Tool; label: string; key: string; icon: string }[] = [
  { id: "select", label: "Sélection", key: "V", icon: "M5 3l12 9-5 1 3 6-2 1-3-6-4 4z" },
  { id: "hand", label: "Déplacer la page (ou Espace)", key: "M", icon: "M8 13V5.5a1.5 1.5 0 0 1 3 0V12 M11 11V4a1.5 1.5 0 0 1 3 0v7 M14 11V5.5a1.5 1.5 0 0 1 3 0V14 M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-2a6 6 0 0 1-5.2-3L4 13.6a1.5 1.5 0 0 1 2.6-1.5L8 14" },
  { id: "text", label: "Texte", key: "T", icon: "M5 5h14 M12 5v14 M9 19h6" },
  { id: "pen", label: "Stylo", key: "P", icon: "M4 20l4-1 11-11-3-3L5 16z M14 6l3 3" },
  { id: "highlighter", label: "Surligneur", key: "H", icon: "M9 15l-4 4h6l1-1 M8 14l7-7 3 3-7 7z M13 9l3 3" },
  { id: "eraser", label: "Gomme (efface les traits)", key: "E", icon: "M7 20h11 M4.5 14.5l8-8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 18H8z" },
  { id: "rect", label: "Rectangle", key: "R", icon: "M4 6h16v12H4z" },
  { id: "ellipse", label: "Cercle", key: "O", icon: "M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z" },
  { id: "line", label: "Ligne", key: "L", icon: "M5 19L19 5" },
  { id: "arrow", label: "Flèche", key: "A", icon: "M5 19L19 5 M10 5h9v9" },
];
const isDraw = (t: Tool) => t === "pen" || t === "highlighter";
const isShape = (t: Tool): t is ShapeKind => t === "rect" || t === "ellipse" || t === "line" || t === "arrow";

function Ico({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Image du vault (lue une fois, gardée en mémoire). */
const imgCache = new Map<string, Promise<string | null>>();
function vaultImageUrl(path: string) {
  let p = imgCache.get(path);
  if (!p) {
    p = readFile(path)
      .then((b) => URL.createObjectURL(new Blob([b])))
      .catch(() => {
        imgCache.delete(path);
        return null;
      });
    imgCache.set(path, p);
  }
  return p;
}
function VaultImg({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void vaultImageUrl(path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [path]);
  return url ? <img src={url} alt="" draggable={false} /> : <span className="bd-missing">Image introuvable</span>;
}
async function imageSize(path: string): Promise<{ w: number; h: number }> {
  const url = await vaultImageUrl(path);
  if (!url) return { w: 320, h: 240 };
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 560 / Math.max(im.width, im.height));
      ok({ w: Math.round(im.width * k), h: Math.round(im.height * k) });
    };
    im.onerror = () => ok({ w: 320, h: 240 });
    im.src = url;
  });
}

const fileSize = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);
const ago = (ms: number) => {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};

export function BoardView({ vault, notes, active, onOpenNote }: Props) {
  const [boards, setBoards] = useState<BoardMeta[] | null>(null);
  const [path, setPath] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_KEY);
    } catch {
      return null;
    }
  });
  const [board, setBoard] = useState<Board>({ version: 1, bg: "white", items: [] });
  const [view, setView] = useState({ x: 80, y: 60, k: 1 });
  const [tool, setTool] = useState<Tool>("select");
  const [ink, setInk] = useState("auto");
  const [hl, setHl] = useState(HIGHLIGHTS[0]);
  const [width, setWidth] = useState(3);
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ pts?: number[]; shape?: Box } | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [saved, setSaved] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picker, setPicker] = useState(false);
  const [pickQuery, setPickQuery] = useState("");
  const [toast, setToast] = useState("");
  const [space, setSpace] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const boardRef = useRef(board);
  boardRef.current = board;
  const loaded = useRef<string | null>(null);
  const undo = useRef<BoardItem[][]>([]);
  const redo = useRef<BoardItem[][]>([]);
  const gesture = useRef<
    | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
    | { kind: "draw"; pts: number[] }
    | { kind: "erase"; before: BoardItem[]; changed: boolean }
    | { kind: "shape"; x: number; y: number; shape: ShapeKind; w: number; h: number }
    | { kind: "move"; sx: number; sy: number; before: BoardItem[]; moved: boolean }
    | { kind: "resize"; id: string; sx: number; sy: number; before: BoardItem[]; item: BoardItem }
    | { kind: "marquee"; x: number; y: number; add: string[]; box: Box }
    | null
  >(null);

  const flash = (t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(""), 2400);
  };

  /* ---------- fichiers des tableaux ---------- */
  const refresh = useCallback(async () => {
    const list = await listBoards(vault).catch(() => [] as BoardMeta[]);
    setBoards(list);
    return list;
  }, [vault]);

  useEffect(() => {
    void refresh().then(async (list) => {
      if (path && list.some((b) => b.path === path)) return;
      if (list.length) setPath(list[0].path);
      else {
        // Premier lancement : un tableau vierge est prêt
        const p = await createBoard(vault, "Mon premier tableau");
        await refresh();
        setPath(p);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  useEffect(() => {
    if (!path) return;
    try {
      localStorage.setItem(LAST_KEY, path);
    } catch {
      /* rien */
    }
    loaded.current = null;
    void readBoard(path).then((b) => {
      setBoard(b);
      setSel([]);
      setEditing(null);
      undo.current = [];
      redo.current = [];
      loaded.current = path;
      setView({ x: 80, y: 60, k: 1 });
    });
  }, [path]);

  // Enregistrement automatique
  useEffect(() => {
    if (!path || loaded.current !== path) return;
    setSaved(false);
    const t = window.setTimeout(() => void writeBoard(path, board).then(() => setSaved(true)), 700);
    return () => window.clearTimeout(t);
  }, [board, path]);

  /* ---------- modifications (avec annuler / rétablir) ---------- */
  const setItems = (fn: (items: BoardItem[]) => BoardItem[]) => setBoard((b) => ({ ...b, items: fn(b.items) }));
  const snapshot = (before = boardRef.current.items) => {
    undo.current.push(before);
    if (undo.current.length > 150) undo.current.shift();
    redo.current = [];
  };
  const commit = (fn: (items: BoardItem[]) => BoardItem[]) => {
    snapshot();
    setItems(fn);
  };
  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(boardRef.current.items);
    setItems(() => prev);
    setSel([]);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(boardRef.current.items);
    setItems(() => next);
  };

  /* ---------- coordonnées ---------- */
  const toWorld = (cx: number, cy: number) => {
    const r = page.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
  };
  const viewCenter = () => {
    const r = page.current!.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };
  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    const r = page.current!.getBoundingClientRect();
    const px = cx ?? r.left + r.width / 2;
    const py = cy ?? r.top + r.height / 2;
    setView((v) => {
      const k = Math.min(4, Math.max(0.2, v.k * factor));
      const wx = (px - r.left - v.x) / v.k;
      const wy = (py - r.top - v.y) / v.k;
      return { k, x: px - r.left - wx * k, y: py - r.top - wy * k };
    });
  };

  /** Rectangle occupé par un élément (en coordonnées de la page). */
  const boxOf = (it: BoardItem): Box => {
    switch (it.type) {
      case "stroke": {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (let i = 0; i < it.points.length; i += 2) {
          minX = Math.min(minX, it.points[i]);
          maxX = Math.max(maxX, it.points[i]);
          minY = Math.min(minY, it.points[i + 1]);
          maxY = Math.max(maxY, it.points[i + 1]);
        }
        const p = it.width / 2;
        return { x: minX + it.x - p, y: minY + it.y - p, w: maxX - minX + 2 * p, h: maxY - minY + 2 * p };
      }
      case "shape":
        return { x: Math.min(it.x, it.x + it.w), y: Math.min(it.y, it.y + it.h), w: Math.abs(it.w), h: Math.abs(it.h) };
      case "text": {
        const el = page.current?.querySelector<HTMLElement>(`[data-id="${it.id}"]`);
        return { x: it.x, y: it.y, w: it.w, h: el ? el.offsetHeight : 40 };
      }
      case "file":
        return { x: it.x, y: it.y, w: 240, h: 64 };
      default:
        return { x: it.x, y: it.y, w: it.w, h: it.h };
    }
  };

  /* ---------- ajout d'éléments ---------- */
  const addItems = (items: BoardItem[], select = true) => {
    commit((list) => [...list, ...items]);
    if (select) setSel(items.map((i) => i.id));
  };
  const addText = (x: number, y: number, html = "") => {
    const it: BoardItem = { id: uid(), type: "text", x, y, w: 320, html };
    addItems([it]);
    setEditing(it.id);
    setTool("select");
  };
  const addFileFromVault = async (rel: string, size: number, at?: { x: number; y: number }) => {
    const c = at ?? viewCenter();
    const abs = joinPath(vault, rel);
    if (IMAGE_RE.test(rel)) {
      const { w, h } = await imageSize(abs);
      addItems([{ id: uid(), type: "image", x: c.x - w / 2, y: c.y - h / 2, w, h, src: rel }]);
    } else addItems([{ id: uid(), type: "file", x: c.x - 120, y: c.y - 32, name: rel.split("/").pop() ?? rel, src: rel, size }]);
  };
  const importPaths = async (paths: string[], at?: { x: number; y: number }) => {
    let dy = 0;
    for (const p of paths) {
      try {
        const rel = await importBoardFile(vault, p);
        let size = 0;
        try {
          size = (await readFile(joinPath(vault, rel))).length;
        } catch {
          /* rien */
        }
        await addFileFromVault(rel, size, at ? { x: at.x, y: at.y + dy } : undefined);
        dy += 90;
      } catch (e) {
        flash(String(e));
      }
    }
  };
  const pickFiles = async () => {
    const picked = await openDialog({ multiple: true, title: "Ajouter des images ou des fichiers au tableau" }).catch(() => null);
    const list = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (list.length) await importPaths(list);
  };
  const addNote = (n: NoteEntry) => {
    const c = viewCenter();
    addItems([{ id: uid(), type: "note", x: c.x - 150, y: c.y - 80, w: 300, h: 160, file: relativeTo(vault, n.path).replace(/\\/g, "/") }]);
    setPicker(false);
    setPickQuery("");
  };

  /* ---------- souris / stylet ---------- */
  const erase = (x: number, y: number) => {
    const r = Math.max(10 / viewRef.current.k, 6);
    let hit = false;
    const left = boardRef.current.items.filter((it) => {
      if (it.type !== "stroke") return true;
      for (let i = 0; i < it.points.length; i += 2) {
        const dx = it.points[i] + it.x - x;
        const dy = it.points[i + 1] + it.y - y;
        if (dx * dx + dy * dy < (r + it.width / 2) ** 2) {
          hit = true;
          return false;
        }
      }
      return true;
    });
    if (hit) setItems(() => left);
    return hit;
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (editing && (e.target as HTMLElement | null)?.closest?.(".bd-text.is-editing")) return;
    if (editing) {
      finishEdit();
      setEditing(null);
    }
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    const targetId = (e.target as Element).closest?.("[data-id]")?.getAttribute("data-id") ?? null;
    const handle = (e.target as Element).closest?.("[data-resize]")?.getAttribute("data-resize") ?? null;

    if (e.button === 1 || tool === "hand" || space) {
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
      return;
    }
    if (e.button !== 0) return;
    if (isDraw(tool)) {
      gesture.current = { kind: "draw", pts: [w.x, w.y] };
      setDraft({ pts: [w.x, w.y] });
      return;
    }
    if (tool === "eraser") {
      const before = boardRef.current.items;
      gesture.current = { kind: "erase", before, changed: erase(w.x, w.y) };
      return;
    }
    if (isShape(tool)) {
      gesture.current = { kind: "shape", x: w.x, y: w.y, shape: tool, w: 0, h: 0 };
      setDraft({ shape: { x: w.x, y: w.y, w: 0, h: 0 } });
      return;
    }
    if (tool === "text") {
      const t = targetId ? boardRef.current.items.find((i) => i.id === targetId) : null;
      if (t?.type === "text") {
        setSel([t.id]);
        setEditing(t.id);
      } else addText(w.x, w.y - 10);
      return;
    }
    // Sélection
    if (handle) {
      const it = boardRef.current.items.find((i) => i.id === handle)!;
      gesture.current = { kind: "resize", id: handle, sx: e.clientX, sy: e.clientY, before: boardRef.current.items, item: it };
      return;
    }
    if (targetId) {
      const next = e.shiftKey ? (sel.includes(targetId) ? sel.filter((s) => s !== targetId) : [...sel, targetId]) : sel.includes(targetId) ? sel : [targetId];
      setSel(next);
      gesture.current = { kind: "move", sx: e.clientX, sy: e.clientY, before: boardRef.current.items, moved: false };
      return;
    }
    gesture.current = { kind: "marquee", x: w.x, y: w.y, add: e.shiftKey ? sel : [], box: { x: w.x, y: w.y, w: 0, h: 0 } };
    if (!e.shiftKey) setSel([]);
    setMarquee({ x: w.x, y: w.y, w: 0, h: 0 });
  };

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const w = toWorld(e.clientX, e.clientY);
    const k = viewRef.current.k;
    if (g.kind === "pan") setView((v) => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }));
    else if (g.kind === "draw") {
      // Points intermédiaires du stylet (plus fluide)
      const co = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
      const evs = co.length ? co : [e.nativeEvent];
      for (const ev of evs) {
        const p = toWorld(ev.clientX, ev.clientY);
        g.pts.push(p.x, p.y);
      }
      setDraft({ pts: [...g.pts] });
    } else if (g.kind === "erase") {
      if (erase(w.x, w.y)) g.changed = true;
    } else if (g.kind === "shape") {
      let dw = w.x - g.x;
      let dh = w.y - g.y;
      if (e.shiftKey) {
        // Maj : carré / cercle / angle droit
        if (g.shape === "rect" || g.shape === "ellipse") dw = dh = Math.sign(dw || 1) * Math.max(Math.abs(dw), Math.abs(dh));
        else if (Math.abs(dw) > Math.abs(dh)) dh = 0;
        else dw = 0;
      }
      g.w = dw;
      g.h = dh;
      setDraft({ shape: { x: g.x, y: g.y, w: dw, h: dh } });
    } else if (g.kind === "move") {
      const dx = (e.clientX - g.sx) / k;
      const dy = (e.clientY - g.sy) / k;
      if (Math.abs(dx) + Math.abs(dy) > 1) g.moved = true;
      const ids = new Set(sel);
      setItems(() => g.before.map((it) => (ids.has(it.id) ? { ...it, x: it.x + dx, y: it.y + dy } : it)));
    } else if (g.kind === "resize") {
      const dx = (e.clientX - g.sx) / k;
      const dy = (e.clientY - g.sy) / k;
      const it = g.item;
      setItems(() =>
        g.before.map((x) => {
          if (x.id !== it.id) return x;
          if (it.type === "text") return { ...it, w: Math.max(120, it.w + dx) };
          if (it.type === "image") {
            const ratio = it.h / it.w;
            const nw = Math.max(40, it.w + dx);
            return { ...it, w: nw, h: nw * ratio };
          }
          if (it.type === "shape" || it.type === "note") return { ...it, w: it.type === "note" ? Math.max(180, it.w + dx) : it.w + dx, h: it.type === "note" ? Math.max(90, it.h + dy) : it.h + dy };
          return x;
        }),
      );
    } else if (g.kind === "marquee") {
      g.box = { x: Math.min(g.x, w.x), y: Math.min(g.y, w.y), w: Math.abs(w.x - g.x), h: Math.abs(w.y - g.y) };
      setMarquee(g.box);
    }
  };

  const onUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === "draw") {
      const pts = simplify(g.pts);
      setDraft(null);
      if (pts.length >= 2) {
        const hlMode = tool === "highlighter";
        addItems([{ id: uid(), type: "stroke", x: 0, y: 0, points: pts, color: hlMode ? hl : ink, width: hlMode ? Math.max(12, width * 4) : width, highlighter: hlMode || undefined }], false);
      }
    } else if (g.kind === "erase") {
      if (g.changed) snapshot(g.before);
    } else if (g.kind === "shape") {
      setDraft(null);
      if (Math.abs(g.w) + Math.abs(g.h) > 6) {
        addItems([{ id: uid(), type: "shape", kind: g.shape, x: g.x, y: g.y, w: g.w, h: g.h, color: ink, width: Math.max(2, width) }]);
      }
    } else if (g.kind === "move" || g.kind === "resize") {
      if (g.kind === "resize" || g.moved) snapshot(g.before);
    } else if (g.kind === "marquee") {
      const m = g.box;
      setMarquee(null);
      if (m && m.w + m.h > 4) {
        const inside = boardRef.current.items
          .filter((it) => {
            const b = boxOf(it);
            return b.x < m.x + m.w && b.x + b.w > m.x && b.y < m.y + m.h && b.y + b.h > m.y;
          })
          .map((i) => i.id);
        setSel([...new Set([...g.add, ...inside])]);
      }
    }
  };

  const onDouble = (e: React.MouseEvent) => {
    if (tool !== "select") return;
    const id = (e.target as Element).closest?.("[data-id]")?.getAttribute("data-id");
    const it = id ? boardRef.current.items.find((i) => i.id === id) : null;
    if (!it) {
      const w = toWorld(e.clientX, e.clientY);
      addText(w.x, w.y - 10);
    } else if (it.type === "text") setEditing(it.id);
    else if (it.type === "file") void openBoardFile(vault, it.src).catch((er) => flash(String(er)));
    else if (it.type === "note") onOpenNote(joinPath(vault, it.file));
  };

  // Molette : défiler ; Ctrl + molette (ou pincement du pavé tactile) : zoom
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.(".bd-text.is-editing")) return;
      e.preventDefault();
      if (e.ctrlKey) zoomAt(Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY);
      else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Clavier
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']");
      if (typing) {
        if (e.key === "Escape") setEditing(null);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setSpace(true);
        return;
      }
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        doRedo();
      } else if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSel(boardRef.current.items.map((i) => i.id));
      } else if (mod && e.key.toLowerCase() === "d" && sel.length) {
        e.preventDefault();
        const copies = boardRef.current.items.filter((i) => sel.includes(i.id)).map((i) => ({ ...i, id: uid(), x: i.x + 24, y: i.y + 24 }) as BoardItem);
        addItems(copies);
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel.length) {
        e.preventDefault();
        commit((list) => list.filter((i) => !sel.includes(i.id)));
        setSel([]);
      } else if (e.key === "Escape") {
        setSel([]);
        setTool("select");
      } else if (!mod && !e.altKey) {
        const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (t) setTool(t.id);
      }
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && setSpace(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  // Coller : image du presse-papiers → image ; texte → bloc de texte
  useEffect(() => {
    if (!active) return;
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
      const files = [...(e.clipboardData?.files ?? [])];
      const img = files.find((f) => f.type.startsWith("image/"));
      if (img) {
        e.preventDefault();
        void saveBoardImage(vault, img, img.name || `capture.${img.type.split("/")[1] || "png"}`)
          .then((rel) => addFileFromVault(rel, img.size))
          .catch((er) => flash(String(er)));
        return;
      }
      const text = e.clipboardData?.getData("text/plain");
      if (text?.trim()) {
        e.preventDefault();
        const c = viewCenter();
        const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
        addText(c.x - 160, c.y - 20, esc);
        setEditing(null);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });

  // Fichiers glissés depuis Windows
  useEffect(() => {
    if (!active) return;
    let off: (() => void) | null = null;
    let alive = true;
    let webview;
    try {
      webview = getCurrentWebview();
    } catch {
      return; // hors de l'app (aperçu) : pas de glisser-déposer de fichiers
    }
    void webview
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop" || !event.payload.paths.length || !page.current) return;
        const x = event.payload.position.x / window.devicePixelRatio;
        const y = event.payload.position.y / window.devicePixelRatio;
        const r = page.current.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
        void importPaths(event.payload.paths, toWorld(x, y));
      })
      .then((u) => {
        if (alive) off = u;
        else u();
      });
    return () => {
      alive = false;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, vault, path]);

  /* ---------- texte enrichi ---------- */
  const exec = (cmd: string, value?: string) => {
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(cmd, false, value);
  };
  const editRef = useRef<HTMLDivElement | null>(null);
  const finishEdit = () => {
    const el = editRef.current;
    const id = editing;
    if (!el || !id) return;
    editRef.current = null; // une seule fois (clic ailleurs puis perte du focus)
    const html = sanitizeHtml(el.innerHTML);
    const it = boardRef.current.items.find((i) => i.id === id);
    if (it?.type !== "text") return;
    if (!el.textContent?.trim() && !el.querySelector("img")) commit((list) => list.filter((i) => i.id !== id));
    else if (html !== it.html) commit((list) => list.map((i) => (i.id === id ? { ...it, html } : i)));
  };

  /* ---------- liste des tableaux ---------- */
  const newBoard = async () => {
    const p = await createBoard(vault, "Sans titre");
    await refresh();
    setPath(p);
    setRenaming(p);
  };
  const doRename = async (p: string, name: string) => {
    setRenaming(null);
    try {
      const np = await renameBoard(p, name);
      await refresh();
      if (p === path) setPath(np);
    } catch (e) {
      flash(String(e));
    }
  };
  const doDelete = async (b: BoardMeta) => {
    if (!window.confirm(`Mettre le tableau « ${b.name} » à la corbeille du vault ?\nIl reste restaurable pendant 30 jours.`)) return;
    try {
      await trashBoard(vault, b.path);
      const list = await refresh();
      if (b.path === path) setPath(list[0]?.path ?? null);
      flash("Tableau mis à la corbeille (restaurable 30 jours)");
    } catch (e) {
      flash(String(e));
    }
  };

  /* ---------- rendu ---------- */
  const dark = board.bg === "dark";
  const inkColor = (c: string) => (c === "auto" ? "var(--pg-ink)" : c);
  const byRel = useMemo(() => new Map(notes.map((n) => [n.relPath.replace(/\\/g, "/").toLowerCase(), n])), [notes]);
  const filtered = (boards ?? []).filter((b) => b.name.toLowerCase().includes(query.toLowerCase()));
  const results = pickQuery.trim()
    ? notes.filter((n) => n.name.toLowerCase().includes(pickQuery.toLowerCase())).slice(0, 30)
    : [...notes].sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0)).slice(0, 30);
  const single = sel.length === 1 ? board.items.find((i) => i.id === sel[0]) : undefined;
  const resizable = single && single.type !== "stroke" && single.type !== "file" && !(single.type === "shape" && (single.kind === "line" || single.kind === "arrow"));
  const strokesAndShapes = board.items.filter((i) => i.type === "stroke" || i.type === "shape");
  const blocks = board.items.filter((i) => i.type !== "stroke" && i.type !== "shape");
  const cursor = space || tool === "hand" ? (gesture.current?.kind === "pan" ? "grabbing" : "grab") : isDraw(tool) || isShape(tool) ? "crosshair" : tool === "eraser" ? "cell" : tool === "text" ? "text" : "default";
  const bgSize = 24 * view.k;

  const shapeEl = (it: { kind: ShapeKind; x: number; y: number; w: number; h: number }, color: string, w: number, id?: string, fill?: string) => {
    const common = { stroke: color, strokeWidth: w, fill: fill ?? "none", "data-id": id, className: id ? "bd-hit" : undefined, strokeLinecap: "round" as const };
    if (it.kind === "rect") return <rect key={id} x={Math.min(it.x, it.x + it.w)} y={Math.min(it.y, it.y + it.h)} width={Math.abs(it.w)} height={Math.abs(it.h)} rx={6} {...common} />;
    if (it.kind === "ellipse") return <ellipse key={id} cx={it.x + it.w / 2} cy={it.y + it.h / 2} rx={Math.abs(it.w / 2)} ry={Math.abs(it.h / 2)} {...common} />;
    const line = <line x1={it.x} y1={it.y} x2={it.x + it.w} y2={it.y + it.h} {...common} key={id} />;
    if (it.kind !== "arrow") return line;
    // Pointe de flèche dessinée à la couleur du trait
    const ang = Math.atan2(it.h, it.w);
    const L = 10 + w * 2.2;
    const tx = it.x + it.w;
    const ty = it.y + it.h;
    const p1 = `${tx - L * Math.cos(ang - 0.45)},${ty - L * Math.sin(ang - 0.45)}`;
    const p2 = `${tx - L * Math.cos(ang + 0.45)},${ty - L * Math.sin(ang + 0.45)}`;
    return (
      <g key={id}>
        {line}
        <polygon points={`${tx},${ty} ${p1} ${p2}`} fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" data-id={id} className={id ? "bd-hit-fill" : undefined} />
      </g>
    );
  };

  return (
    <div className={`bd ${dark ? "is-dark" : ""}`}>
      {/* Liste des tableaux */}
      <aside className="bd-side">
        <button className="bd-new" onClick={() => void newBoard()}>
          ＋ Nouveau tableau
        </button>
        <input className="bd-search" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="bd-list">
          {filtered.map((b) => (
            <div key={b.path} className={`bd-row ${b.path === path ? "is-on" : ""}`} onClick={() => setPath(b.path)} onDoubleClick={() => setRenaming(b.path)}>
              {renaming === b.path ? (
                <input
                  className="bd-rename"
                  autoFocus
                  defaultValue={b.name}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => void doRename(b.path, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <>
                  <span className="bd-row-name">
                    {b.name}
                    <i>{ago(b.mtime)}</i>
                  </span>
                  <button
                    title="Renommer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenaming(b.path);
                    }}
                  >
                    ✎
                  </button>
                  <button
                    className="is-del"
                    title="Mettre à la corbeille (restaurable 30 jours)"
                    onClick={(e) => {
                      e.stopPropagation();
                      void doDelete(b);
                    }}
                  >
                    🗑
                  </button>
                </>
              )}
            </div>
          ))}
          {boards && filtered.length === 0 && <p className="bd-none">Aucun tableau.</p>}
        </div>
      </aside>

      <section className="bd-main">
        {/* Outils */}
        <div className="bd-bar">
          <div className="bd-tools">
            {TOOLS.map((t) => (
              <button key={t.id} className={tool === t.id ? "is-on" : ""} onClick={() => setTool(t.id)} title={`${t.label} (${t.key})`}>
                <Ico d={t.icon} />
              </button>
            ))}
          </div>
          <span className="bd-sep" />
          <div className="bd-inks">
            {(tool === "highlighter" ? HIGHLIGHTS : INKS).map((c) => (
              <button
                key={c}
                className={(tool === "highlighter" ? hl : ink) === c ? "is-on" : ""}
                style={{ background: c === "auto" ? (dark ? "#f4f4f5" : "#1f2328") : c }}
                title={c === "auto" ? "Encre (noir sur page claire, blanc sur page sombre)" : c}
                onClick={() => (tool === "highlighter" ? setHl(c) : setInk(c))}
              />
            ))}
          </div>
          <label className="bd-width" title="Épaisseur">
            <input type="range" min={1} max={14} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
            <span style={{ width: Math.min(14, width) + 2, height: Math.min(14, width) + 2, background: inkColor(ink) }} />
          </label>
          <span className="bd-sep" />
          <button className="bd-btn" onClick={() => void pickFiles()} title="Images ou fichiers (aussi : glisser depuis Windows, Ctrl+V)">
            <LineIcon name="filePlus" size={15} /> Insérer
          </button>
          <button className="bd-btn" onClick={() => setPicker((v) => !v)} title="Poser une fiche du vault">
            <LineIcon name="folders" size={15} /> Fiche
          </button>
          <span className="bd-sep" />
          <button className="bd-btn" onClick={doUndo} disabled={!undo.current.length} title="Annuler (Ctrl+Z)">
            ↶
          </button>
          <button className="bd-btn" onClick={doRedo} disabled={!redo.current.length} title="Rétablir (Ctrl+Y)">
            ↷
          </button>
          {sel.length > 0 && (
            <button
              className="bd-btn is-danger"
              onClick={() => {
                commit((list) => list.filter((i) => !sel.includes(i.id)));
                setSel([]);
              }}
              title="Supprimer la sélection (Suppr)"
            >
              Supprimer
            </button>
          )}
          <span className="flex-1" />
          <select className="bd-bg" value={board.bg} onChange={(e) => setBoard((b) => ({ ...b, bg: e.target.value as BoardBg }))} title="Fond de la page">
            {BGS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
          <span className="bd-saved">{saved ? "Enregistré" : "…"}</span>
          <button className="bd-btn" onClick={() => zoomAt(1 / 1.2)} title="Dézoomer (Ctrl+molette)">
            −
          </button>
          <button className="bd-btn bd-zoom" onClick={() => setView((v) => ({ ...v, k: 1 }))} title="Taille réelle">
            {Math.round(view.k * 100)} %
          </button>
          <button className="bd-btn" onClick={() => zoomAt(1.2)} title="Zoomer">
            +
          </button>
        </div>

        {/* Barre de mise en forme du texte en cours d'écriture */}
        {editing && (
          <div className="bd-format" onMouseDown={(e) => e.preventDefault()}>
            <button onClick={() => exec("bold")} title="Gras (Ctrl+B)">
              <b>G</b>
            </button>
            <button onClick={() => exec("italic")} title="Italique (Ctrl+I)">
              <i>I</i>
            </button>
            <button onClick={() => exec("underline")} title="Souligné (Ctrl+U)">
              <u>S</u>
            </button>
            <button onClick={() => exec("strikeThrough")} title="Barré">
              <s>B</s>
            </button>
            <span className="bd-sep" />
            <button onClick={() => exec("formatBlock", "H2")} title="Titre">
              Titre
            </button>
            <button onClick={() => exec("formatBlock", "P")} title="Texte normal">
              Normal
            </button>
            <button onClick={() => exec("insertUnorderedList")} title="Liste à puces">
              • Liste
            </button>
            <button onClick={() => exec("insertOrderedList")} title="Liste numérotée">
              1. Liste
            </button>
            <button onClick={() => exec("insertHTML", "<span>☐&nbsp;</span>")} title="Case à cocher">
              ☐
            </button>
            <span className="bd-sep" />
            {["#1f2328", "#ef4444", "#f97316", "#22c55e", "#3b82f6", "#a855f7"].map((c) => (
              <button key={c} className="bd-dot" style={{ background: c }} onClick={() => exec("foreColor", c)} title="Couleur du texte" />
            ))}
            <span className="bd-sep" />
            {HIGHLIGHTS.slice(0, 3).map((c) => (
              <button key={c} className="bd-dot is-hl" style={{ background: c }} onClick={() => exec("hiliteColor", c)} title="Surligner" />
            ))}
            <span className="bd-sep" />
            <button onClick={() => exec("fontSize", "2")} title="Petit">
              A−
            </button>
            <button onClick={() => exec("fontSize", "3")} title="Normal">
              A
            </button>
            <button onClick={() => exec("fontSize", "5")} title="Grand">
              A+
            </button>
            <button onClick={() => exec("removeFormat")} title="Effacer la mise en forme">
              ⌫
            </button>
          </div>
        )}

        {picker && (
          <div className="bd-picker">
            <input autoFocus placeholder="Chercher une fiche…" value={pickQuery} onChange={(e) => setPickQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setPicker(false)} />
            <div className="bd-picker-list">
              {results.map((n) => (
                <button key={n.path} onClick={() => addNote(n)}>
                  <b>{n.name}</b>
                  <i>{n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "racine"}</i>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Page */}
        <div
          ref={page}
          className={`bd-page bg-${board.bg}`}
          style={{ cursor, backgroundSize: `${bgSize}px ${bgSize}px`, backgroundPosition: `${view.x}px ${view.y}px` } as CSSProperties}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onDoubleClick={onDouble}
        >
          <div className="bd-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            {/* Blocs : texte, images, fichiers, fiches */}
            {blocks.map((it) => {
              const isSel = sel.includes(it.id);
              if (it.type === "text") {
                const isEdit = editing === it.id;
                return isEdit ? (
                  <div
                    key={`${it.id}:edit`}
                    data-id={it.id}
                    className="bd-text is-editing"
                    style={{ left: it.x, top: it.y, width: it.w }}
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck
                    ref={(el) => {
                      if (el && editRef.current !== el) {
                        editRef.current = el;
                        el.innerHTML = it.html;
                        el.focus();
                        const r = document.createRange();
                        r.selectNodeContents(el);
                        r.collapse(false);
                        const s = window.getSelection();
                        s?.removeAllRanges();
                        s?.addRange(r);
                      }
                    }}
                    onBlur={() => {
                      finishEdit();
                      editRef.current = null;
                      setEditing((cur) => (cur === it.id ? null : cur));
                    }}
                    onPaste={(e) => {
                      // Collage en texte simple (pas de mise en page étrangère)
                      const t = e.clipboardData.getData("text/plain");
                      if (t) {
                        e.preventDefault();
                        document.execCommand("insertText", false, t);
                      }
                    }}
                  />
                ) : (
                  <div key={it.id} data-id={it.id} className={`bd-text ${isSel ? "is-sel" : ""}`} style={{ left: it.x, top: it.y, width: it.w }} dangerouslySetInnerHTML={{ __html: it.html || "<p></p>" }} />
                );
              }
              if (it.type === "image")
                return (
                  <div key={it.id} data-id={it.id} className={`bd-image ${isSel ? "is-sel" : ""}`} style={{ left: it.x, top: it.y, width: it.w, height: it.h }}>
                    <VaultImg path={joinPath(vault, it.src)} />
                  </div>
                );
              if (it.type === "file")
                return (
                  <div key={it.id} data-id={it.id} className={`bd-file ${isSel ? "is-sel" : ""}`} style={{ left: it.x, top: it.y }} title="Double-clic pour ouvrir">
                    <span className="bd-file-ext">{(it.name.split(".").pop() ?? "").slice(0, 4).toUpperCase() || "FIC"}</span>
                    <span className="bd-file-name">
                      {it.name}
                      <i>{it.size ? fileSize(it.size) : "Fichier"} · double-clic pour ouvrir</i>
                    </span>
                  </div>
                );
              if (it.type === "note") {
                const n = byRel.get(it.file.toLowerCase());
                return (
                  <div key={it.id} data-id={it.id} className={`bd-note ${isSel ? "is-sel" : ""}`} style={{ left: it.x, top: it.y, width: it.w, height: it.h }} title="Double-clic pour ouvrir la fiche">
                    <span className="bd-note-tag">
                      <LineIcon name="filePlus" size={12} /> Fiche
                    </span>
                    <b>{n?.name ?? it.file.split("/").pop()?.replace(/\.md$/i, "")}</b>
                    <p>{n ? n.content.replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/[#*_`>[\]]/g, "").slice(0, 240) : "Fiche introuvable"}</p>
                  </div>
                );
              }
              return null;
            })}

            {/* Encre et formes (au-dessus, comme dans OneNote) */}
            <svg className="bd-ink" aria-hidden>
              {strokesAndShapes.map((it) =>
                it.type === "stroke" ? (
                  <path
                    key={it.id}
                    data-id={it.id}
                    className="bd-hit"
                    d={strokePath(it.points)}
                    transform={it.x || it.y ? `translate(${it.x} ${it.y})` : undefined}
                    stroke={inkColor(it.color)}
                    strokeWidth={it.width}
                    strokeOpacity={it.highlighter ? 0.38 : 1}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={it.highlighter ? { mixBlendMode: dark ? "screen" : "multiply" } : undefined}
                  />
                ) : it.type === "shape" ? (
                  shapeEl(it, inkColor(it.color), it.width, it.id, it.fill)
                ) : null,
              )}
              {/* Trait / forme en cours */}
              {draft?.pts && (
                <path
                  d={strokePath(draft.pts)}
                  stroke={inkColor(tool === "highlighter" ? hl : ink)}
                  strokeWidth={tool === "highlighter" ? Math.max(12, width * 4) : width}
                  strokeOpacity={tool === "highlighter" ? 0.38 : 1}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {draft?.shape && isShape(tool) && shapeEl({ kind: tool, ...draft.shape }, inkColor(ink), Math.max(2, width))}
              {/* Sélection */}
              {sel.map((id) => {
                const it = board.items.find((i) => i.id === id);
                if (!it) return null;
                const b = boxOf(it);
                return <rect key={`s-${id}`} className="bd-selbox" x={b.x - 6} y={b.y - 6} width={b.w + 12} height={b.h + 12} rx={8} />;
              })}
              {marquee && <rect className="bd-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} />}
            </svg>

            {/* Poignée de redimensionnement */}
            {resizable &&
              single &&
              (() => {
                const b = boxOf(single);
                return <span className="bd-handle" data-resize={single.id} style={{ left: b.x + b.w + 2, top: b.y + b.h + 2 }} title="Redimensionner" />;
              })()}
          </div>

          {board.items.length === 0 && (
            <div className="bd-hint">
              Double-clic n'importe où pour écrire · <b>P</b> stylo · <b>H</b> surligneur · <b>R</b> formes · glisse des images ou fichiers depuis Windows · Ctrl+V pour coller
            </div>
          )}
        </div>
      </section>
      {toast && <div className="bd-toast">{toast}</div>}
    </div>
  );
}
