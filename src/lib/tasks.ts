/**
 * Tâches `- [ ]` du vault (écran « Aujourd'hui »).
 * Échéance reconnue : `📅 2026-11-25`, `due:2026-11-25` ou `@2026-11-25`.
 */
export interface VaultTask {
  path: string;
  /** Ligne (1-indexée) dans la fiche. */
  line: number;
  text: string;
  done: boolean;
  /** Échéance AAAA-MM-JJ, si indiquée. */
  due: string | null;
}

const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/;
const DUE = /(?:📅|due::?|@)\s*(\d{4}-\d{2}-\d{2})/;

export function extractTasks(path: string, content: string): VaultTask[] {
  const out: VaultTask[] = [];
  const lines = content.split("\n");
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) inCode = !inCode;
    if (inCode) continue;
    const m = l.match(TASK);
    if (!m) continue;
    const due = m[2].match(DUE)?.[1] ?? null;
    const text = m[2].replace(DUE, "").replace(/\s{2,}/g, " ").trim();
    if (!text) continue; // case vide (« - [ ] » sans texte) : pas une vraie tâche
    out.push({ path, line: i + 1, text, done: m[1] !== " ", due });
  }
  return out;
}

/** Date locale AAAA-MM-JJ. */
export function isoDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type TaskBucket = "overdue" | "today" | "upcoming" | "nodate";

export function bucketOf(task: VaultTask, today: string): TaskBucket {
  if (!task.due) return "nodate";
  if (task.due < today) return "overdue";
  if (task.due === today) return "today";
  return "upcoming";
}
