import type { NoteEntry } from "../hooks/useVaultIndex";
import { normalize } from "./vault";

/** Nom de la zone regroupant les fiches posées à la racine du vault. */
export const ROOT_AREA = "Racine";

/** Couleurs néon des zones (mode « By folder »), dans l'ordre d'affichage. */
export const AREA_COLORS = [
  "#0a84ff",
  "#30d158",
  "#ff375f",
  "#ffd60a",
  "#bf5af2",
  "#ff9f0a",
  "#40c8e0",
  "#ff453a",
  "#64d2ff",
  "#ac8e68",
];
const ROOT_COLOR = "#e5e5ea";

export interface BrainNote {
  index: number;
  path: string;
  name: string;
  relPath: string;
  /** Index de la zone (dossier racine) dans `BrainData.areas`. */
  area: number;
  /** Sous-dossier de 2e niveau, ou null. */
  sub: string | null;
  /** Date de modification (ms). */
  time: number;
  /** Position dans la frise du temps : 0 = plus ancienne, 1 = plus récente. */
  t: number;
  /** Nombre de liens [[...]] (entrants + sortants). */
  degree: number;
  /** Fiche posée directement dans le dossier racine (MAIN). */
  atRoot: boolean;
  /** Profondeur sous la racine (0 = directement dans MAIN). */
  depth: number;
  /** Couleur choisie pour le dossier le plus proche qui en a une (clic droit), sinon null. */
  folderColor: string | null;
  /** Dossier parent direct (index dans `BrainData.folders`), -1 = directement dans la racine. */
  folder: number;
}

/** Un dossier sous la racine : c'est un point de la 3D, relié à ses fiches et sous-dossiers. */
export interface BrainFolder {
  index: number;
  /** Chemin relatif au vault (clé utilisée partout : « MAIN/Cours/Maths »). */
  path: string;
  name: string;
  /** Dossier parent (index), -1 = la racine (MAIN). */
  parent: number;
  /** 1 = zone (sous-dossier direct de la racine), 2 = sous-dossier... */
  depth: number;
  area: number;
  /** Fiches directement dedans. */
  notes: number[];
  /** Sous-dossiers directs. */
  children: number[];
  /** Nombre total de fiches (sous-dossiers compris). */
  total: number;
  color: string | null;
  icon: string | null;
}

export interface BrainArea {
  name: string;
  /** Dossier de la zone, relatif au vault (ou ROOT_FOLDER pour les fiches posées à la racine). */
  folder: string;
  color: string;
  /** Icône choisie au clic droit (emoji), ou null. */
  icon: string | null;
  count: number;
  subs: { name: string; count: number }[];
}

/** Couleur / icône choisies pour un dossier (chemins relatifs au vault). */
export type FolderStyles = Record<string, { color?: string; icon?: string }>;

/** Racine du vault : le dossier qui contient tout (ex. « MAIN »), ou le vault lui-même. */
export interface BrainRoot {
  /** Chemin relatif au vault ("" = le vault lui-même). */
  folder: string;
  name: string;
}

export interface BrainData {
  notes: BrainNote[];
  /** Liens [[...]] résolus, dédoublonnés (indices de notes). */
  wikiLinks: [number, number][];
  /** Fiches d'un même dossier reliées dans l'ordre chronologique. */
  folderLinks: [number, number][];
  /** #tags de chaque fiche (minuscules, sans #). */
  tags: string[][];
  /** Fiches de dossiers différents qui partagent un #tag (anneau par tag). */
  tagLinks: [number, number][];
  /** Liens sortants / entrants par fiche (orientés). */
  outLinks: number[][];
  inLinks: number[][];
  /** Voisins (liens [[...]] dans les deux sens), dédoublonnés. */
  neighbors: number[][];
  areas: BrainArea[];
  /** Tous les dossiers sous la racine, parents avant enfants. */
  folders: BrainFolder[];
  root: BrainRoot;
  /** Profondeur maximale des fiches sous la racine. */
  maxDepth: number;
  timeMin: number;
  timeMax: number;
}

const keyOf = (path: string) => normalize(path).toLowerCase();

/**
 * Si toutes les fiches vivent dans un même dossier de premier niveau (ex. « MAIN »),
 * ce dossier devient la racine et ses sous-dossiers deviennent les zones.
 */
function detectRoot(entries: NoteEntry[], vaultName: string): BrainRoot {
  if (entries.length === 0) return { folder: "", name: vaultName };
  const first = entries[0].relPath.split("/");
  if (first.length < 2) return { folder: "", name: vaultName };
  const top = first[0];
  const shared = entries.every((e) => e.relPath.startsWith(top + "/"));
  return shared ? { folder: top, name: top } : { folder: "", name: vaultName };
}

export function buildBrainData(
  entries: NoteEntry[],
  resolveLink: (target: string) => string | null,
  vaultName = "Vault",
  folderStyles: FolderStyles = {},
): BrainData {
  const styleOf = (rel: string) => {
    const k = rel.toLowerCase();
    for (const [key, v] of Object.entries(folderStyles)) if (key.toLowerCase() === k) return v;
    return undefined;
  };
  /** Couleur du dossier stylé le plus proche (en remontant vers la racine). */
  const nearestColor = (relPath: string): string | null => {
    const dirs = relPath.split("/").slice(0, -1);
    for (let d = dirs.length; d > 0; d--) {
      const c = styleOf(dirs.slice(0, d).join("/"))?.color;
      if (c) return c;
    }
    return null;
  };
  const root = detectRoot(entries, vaultName);
  const rootDepth = root.folder ? 1 : 0;

  /* ---------- zones (sous-dossiers de la racine) ---------- */
  const areaMap = new Map<string, Map<string | null, number>>();
  const located = entries.map((e) => {
    const parts = e.relPath.split("/").slice(rootDepth);
    const area = parts.length > 1 ? parts[0] : ROOT_AREA;
    const sub = parts.length > 2 ? parts[1] : null;
    const subs = areaMap.get(area) ?? new Map<string | null, number>();
    subs.set(sub, (subs.get(sub) ?? 0) + 1);
    areaMap.set(area, subs);
    return { area, sub, depth: Math.max(0, parts.length - 1) };
  });
  const maxDepth = Math.max(1, ...located.map((l) => l.depth));

  const areaNames = [...areaMap.keys()].sort((a, b) => {
    if (a === ROOT_AREA) return 1;
    if (b === ROOT_AREA) return -1;
    return a.localeCompare(b, "fr", { sensitivity: "base" });
  });
  const areaIndex = new Map(areaNames.map((n, i) => [n, i]));
  const areas: BrainArea[] = areaNames.map((name, i) => {
    const subs = areaMap.get(name)!;
    const folder = name === ROOT_AREA ? ROOT_FOLDER : root.folder ? `${root.folder}/${name}` : name;
    const style = folder === ROOT_FOLDER ? undefined : styleOf(folder);
    return {
      name,
      folder,
      color: style?.color ?? (name === ROOT_AREA ? ROOT_COLOR : AREA_COLORS[i % AREA_COLORS.length]),
      icon: style?.icon ?? null,
      count: [...subs.values()].reduce((s, c) => s + c, 0),
      subs: [...subs.entries()]
        .filter((s): s is [string, number] => s[0] !== null)
        .map(([n, count]) => ({ name: n, count }))
        .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" })),
    };
  });

  /* ---------- frise du temps ---------- */
  const known = entries.map((e) => e.mtime).filter((t): t is number => t !== null && t > 0);
  const timeMin = known.length ? Math.min(...known) : Date.now();
  const timeMax = known.length ? Math.max(...known) : timeMin;
  const span = Math.max(1, timeMax - timeMin);

  const notes: BrainNote[] = entries.map((e, i) => {
    const time = e.mtime && e.mtime > 0 ? e.mtime : timeMin;
    return {
      index: i,
      path: e.path,
      name: e.name,
      relPath: e.relPath,
      area: areaIndex.get(located[i].area)!,
      sub: located[i].sub,
      time,
      t: timeMax === timeMin ? 1 : (time - timeMin) / span,
      degree: 0,
      atRoot: located[i].area === ROOT_AREA,
      depth: located[i].depth,
      folderColor: nearestColor(e.relPath),
      folder: -1,
    };
  });

  /* ---------- dossiers (points de la 3D) ---------- */
  const folders: BrainFolder[] = [];
  const folderByPath = new Map<string, number>();
  const ensureFolder = (rel: string, area: number): number => {
    const k = rel.toLowerCase();
    const found = folderByPath.get(k);
    if (found !== undefined) return found;
    const parts = rel.split("/");
    const parentRel = parts.slice(0, -1).join("/");
    const isTop = parts.length - rootDepth === 1;
    const parent = isTop ? -1 : ensureFolder(parentRel, area);
    const style = styleOf(rel);
    const f: BrainFolder = {
      index: folders.length,
      path: rel,
      name: parts[parts.length - 1],
      parent,
      depth: parts.length - rootDepth,
      area,
      notes: [],
      children: [],
      total: 0,
      color: style?.color ?? null,
      icon: style?.icon ?? null,
    };
    folders.push(f);
    folderByPath.set(k, f.index);
    if (parent >= 0) folders[parent].children.push(f.index);
    return f.index;
  };
  for (const n of notes) {
    const dir = n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "";
    if (n.atRoot || dir.split("/").length <= rootDepth) continue;
    n.folder = ensureFolder(dir, n.area);
    folders[n.folder].notes.push(n.index);
    for (let f = n.folder; f >= 0; f = folders[f].parent) folders[f].total++;
  }

  /* ---------- liens [[...]] ---------- */
  const byPath = new Map(notes.map((n) => [keyOf(n.path), n.index]));
  const seen = new Set<string>();
  const wikiLinks: [number, number][] = [];
  const outLinks: number[][] = notes.map(() => []);
  const inLinks: number[][] = notes.map(() => []);
  const neighbors: number[][] = notes.map(() => []);
  entries.forEach((e, i) => {
    for (const target of e.links) {
      const resolved = resolveLink(target);
      if (!resolved) continue;
      const j = byPath.get(keyOf(resolved));
      if (j === undefined || j === i) continue;
      if (!outLinks[i].includes(j)) {
        outLinks[i].push(j);
        inLinks[j].push(i);
      }
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      const k = `${a}:${b}`;
      if (seen.has(k)) continue;
      seen.add(k);
      wikiLinks.push([a, b]);
      neighbors[a].push(b);
      neighbors[b].push(a);
      notes[a].degree++;
      notes[b].degree++;
    }
  });

  /* ---------- liens de dossier (chaîne chronologique) ---------- */
  const byDir = new Map<string, BrainNote[]>();
  for (const n of notes) {
    const dir = n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "";
    const list = byDir.get(dir) ?? [];
    list.push(n);
    byDir.set(dir, list);
  }
  const folderLinks: [number, number][] = [];
  for (const list of byDir.values()) {
    list.sort((a, b) => a.time - b.time);
    for (let k = 1; k < list.length; k++) folderLinks.push([list[k - 1].index, list[k].index]);
  }

  /* ---------- #tags partagés entre dossiers différents ---------- */
  const tags = entries.map((e) => extractTags(e.content ?? ""));
  const byTag = new Map<string, number[]>();
  tags.forEach((list, i) => {
    for (const t of list) {
      const arr = byTag.get(t) ?? [];
      arr.push(i);
      byTag.set(t, arr);
    }
  });
  const tagSeen = new Set<string>();
  const tagLinks: [number, number][] = [];
  for (const members of byTag.values()) {
    if (members.length < 2) continue;
    // anneau dans l'ordre chronologique : chaque fiche reliée à la suivante qui porte le tag
    const ordered = [...members].sort((a, b) => notes[a].time - notes[b].time);
    const n = ordered.length;
    for (let k = 0; k < (n === 2 ? 1 : n); k++) {
      const a = ordered[k];
      const b = ordered[(k + 1) % n];
      if (notes[a].folder === notes[b].folder && notes[a].area === notes[b].area) continue; // transversal seulement
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (tagSeen.has(key)) continue;
      tagSeen.add(key);
      tagLinks.push([a, b]);
    }
  }

  return {
    notes,
    wikiLinks,
    folderLinks,
    tags,
    tagLinks,
    outLinks,
    inLinks,
    neighbors,
    areas,
    folders,
    root,
    maxDepth,
    timeMin,
    timeMax,
  };
}

/** Clé de dossier spéciale : les fiches posées directement dans la racine (MAIN). */
export const ROOT_FOLDER = "\u0000racine";

/** Vrai si la fiche est dans le dossier (relatif au vault), sous-dossiers compris. */
export function inFolder(note: BrainNote, folder: string): boolean {
  if (folder === ROOT_FOLDER) return note.atRoot;
  return note.relPath.startsWith(folder + "/");
}

/** Index de la zone qui contient un dossier relatif. */
export function areaOfFolder(data: BrainData, folder: string): number | null {
  const i = data.areas.findIndex(
    (a) => a.folder === folder || (a.folder !== ROOT_FOLDER && folder.startsWith(a.folder + "/")),
  );
  return i === -1 ? null : i;
}

/**
 * #tags d'une fiche : frontmatter (`tags: [a, b]` ou liste YAML) et #mots du texte,
 * hors blocs de code, code en ligne et titres Markdown.
 */
export function extractTags(content: string): string[] {
  const out = new Set<string>();
  let body = content;
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (fm) {
    body = content.slice(fm[0].length);
    const inline = /^tags?[ \t]*:[ \t]*\[([^\]]*)\]/im.exec(fm[1]);
    if (inline) for (const t of inline[1].split(",")) addTag(out, t);
    const block = /^tags?[ \t]*:[ \t]*\r?\n((?:[ \t]*-[ \t]*.+\r?\n?)+)/im.exec(fm[1]);
    if (block) for (const line of block[1].split(/\r?\n/)) addTag(out, line.replace(/^\s*-\s*/, ""));
    const single = /^tags?[ \t]*:[ \t]*([^\[\r\n].*)$/im.exec(fm[1]);
    if (single) for (const t of single[1].split(/[,\s]+/)) addTag(out, t);
  }
  body = body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");
  for (const m of body.matchAll(/(?:^|[\s(,;])#([\p{L}\p{N}_\-/]+)/gu)) addTag(out, m[1]);
  return [...out];
}

function addTag(out: Set<string>, raw: string) {
  const t = raw.trim().replace(/^["'#]+|["']+$/g, "").toLowerCase();
  if (t && !/^\d+$/.test(t) && t.length <= 60) out.add(t);
}