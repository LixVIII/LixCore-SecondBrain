import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { NoteEntry } from "../hooks/useVaultIndex";
import { bucketOf, extractTasks, isoDay, type TaskBucket, type VaultTask } from "../lib/tasks";
import { appendToInbox, INBOX } from "../capture/CaptureApp";
import { HOME_WIDGETS, setUiPref, useUiPrefs } from "../lib/uiPrefs";
import { LineIcon, type LineIconName } from "./LineIcons";
import { MusicCard } from "./MusicPlayer";
import { HomeWeather } from "./HomeWeather";
import { HomeDock } from "./HomeDock";
import { HomeMail } from "./HomeMail";
import { WidgetGrid, type Layout } from "./WidgetGrid";

/**
 * Dashboard (accueil) : sobre et aéré. En-tête avec chiffres en une ligne, capture d'idée,
 * « Reprendre là où tu t'es arrêté » en grandes cartes, tâches ; à droite une colonne légère
 * (semaine, système, fiche à redécouvrir). Chaque bloc s'affiche / se masque / se range
 * avec « Personnaliser ».
 */
interface WelcomeScreenProps {
  vaultName: string;
  /** Chemin du vault (moniteur : disque du vault). */
  vault?: string;
  notes: NoteEntry[];
  pinned: string[];
  recent: string[];
  linkCount: number;
  indexing: boolean;
  hasError: boolean;
  onOpen: (path: string) => void;
  onNewNote: () => void;
  onSearch: () => void;
  onCommands: () => void;
  onBrain: () => void;
  onShortcuts: () => void;
  onDailyNote: () => void;
  onToggleTask: (task: VaultTask) => void;
  onOpenAt: (path: string, line: number) => void;
  onSearchVault?: () => void;
  onDatabase?: () => void;
  onSnippets?: () => void;
  /** Ouvre l'onglet Mails. */
  onMail?: () => void;
  /** Trier l'Inbox, une idée à la fois. */
  onTriage?: () => void;
}

type WidgetId = (typeof HOME_WIDGETS)[number];

const WIDGETS: Record<WidgetId, { title: string; icon: LineIconName; side: boolean; hint: string }> = {
  stats: { title: "Chiffres du vault", icon: "graph", side: false, hint: "Fiches, liens, mots, série (en-tête)" },
  dock: { title: "Dock", icon: "star", side: false, hint: "Tes sites et dossiers en un clic (GitHub, Claude, dossiers…)" },
  capture: { title: "Capture éclair", icon: "zap", side: false, hint: "Une idée en 2 secondes dans l'Inbox" },
  recent: { title: "Reprendre là où tu t'es arrêté", icon: "clock", side: false, hint: "Tes fiches récentes et favorites" },
  tasks: { title: "Tâches en cours", icon: "checkSquare", side: false, hint: "Les cases - [ ] de tes fiches" },
  tools: { title: "Outils", icon: "sliders", side: false, hint: "Raccourcis vers chaque outil" },
  inbox: { title: "Inbox", icon: "inbox", side: true, hint: "Tes idées capturées, à trier" },
  mail: { title: "Mails", icon: "mail", side: true, hint: "Non lus et derniers mails de tes boîtes Gmail" },
  music: { title: "Musique", icon: "music", side: true, hint: "Spotify, Deezer, YouTube Music… ce qui joue sur ton PC" },
  week: { title: "Cette semaine", icon: "activity", side: true, hint: "Fiches modifiées par jour" },
  system: { title: "Système", icon: "cpu", side: true, hint: "Processeur, mémoire, disque" },
  rediscover: { title: "À redécouvrir", icon: "shuffle", side: true, hint: "Une fiche oubliée au hasard" },
};

const DAY = 86400000;

/** Hauteur de départ de chaque bloc (rangées de 10 px), avant que l'utilisateur ne le redimensionne. */
const DEFAULT_H: Partial<Record<WidgetId, number>> = { capture: 8, recent: 36, tasks: 26, tools: 18, inbox: 22, mail: 33, music: 30, week: 24, system: 20, rediscover: 18 };
/** Taille minimum de chaque bloc (colonnes sur 24, rangées de 10 px) : en dessous, il deviendrait illisible. */
const MIN_SIZE: Partial<Record<WidgetId, [number, number]>> = {
  capture: [8, 7],
  recent: [7, 16],
  tasks: [6, 12],
  tools: [6, 10],
  inbox: [5, 12],
  mail: [5, 14],
  music: [5, 21],
  week: [5, 14],
  system: [5, 14],
  rediscover: [5, 11],
};

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
};
const longDate = () => new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

const ago = (ms: number | null) => {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "hier" : d < 30 ? `il y a ${d} j` : new Date(ms).toLocaleDateString("fr-FR");
};

/** Première phrase utile d'une fiche (sans YAML, titres, commentaires ni en-têtes d'encadrés). */
const excerpt = (content: string) => {
  const body = content.replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/<!--[\s\S]*?-->/g, "");
  for (const raw of body.split("\n")) {
    const l = raw.trim();
    if (!l || l.startsWith("#") || l.startsWith("```") || /^[-*_]{3,}$/.test(l) || l.startsWith("|")) continue;
    if (/^>\s*\[![^\]]+\][^a-z0-9]*[\w;:/ -]{0,12}$/i.test(l)) continue;
    return l
      .replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_m, a, b) => b || a)
      .replace(/^>\s*(\[![^\]]+\]\s*)?/, "")
      .replace(/[*=~`#]|^- \[.\] |^[-*] /g, "")
      .slice(0, 160);
  }
  return "";
};

const gb = (b: number) => (b / 1024 ** 3).toFixed(b >= 100 * 1024 ** 3 ? 0 : 1);

function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function Count({ value }: { value: number }) {
  return <>{useCountUp(value).toLocaleString("fr-FR")}</>;
}

/** Heure affichée dans l'en-tête (rafraîchie toutes les 15 s, rien quand la fenêtre est cachée). */
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => !document.hidden && setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** Mini-courbe (activité des 14 derniers jours) dans une tuile de chiffres. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const w = 100;
  const h = 28;
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * w, h - 3 - (v / max) * (h - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg className="dz-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <path className="dz-spark-area" d={`${line} L${w},${h} L0,${h} Z`} />
      <path className="dz-spark-line" d={line} />
    </svg>
  );
}

/** Halo qui suit la souris sur les cartes (variables CSS, aucun re-rendu React). */
let glowFrame = 0;
let glowEvent: { el: HTMLElement; x: number; y: number } | null = null;
function spotlight(e: RPointerEvent<HTMLElement>) {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".dz-glow");
  if (!el) return;
  // Une seule mesure par image (sinon le navigateur recalcule la page à chaque mouvement)
  glowEvent = { el, x: e.clientX, y: e.clientY };
  if (glowFrame) return;
  glowFrame = requestAnimationFrame(() => {
    glowFrame = 0;
    if (!glowEvent) return;
    const { el: t, x, y } = glowEvent;
    const r = t.getBoundingClientRect();
    t.style.setProperty("--mx", `${x - r.left}px`);
    t.style.setProperty("--my", `${y - r.top}px`);
  });
}

/** Section du dashboard : titre discret + contenu, sans cadre lourd. */
function Section({ id, children, action, delay }: { id: WidgetId; children: ReactNode; action?: ReactNode; delay: number }) {
  const w = WIDGETS[id];
  return (
    <section className={`dz-sec dz-w-${id} ${w.side ? "dz-glow" : ""} fx-rise`} style={{ animationDelay: `${delay}ms` }}>
      <header className="dz-sec-head">
        <LineIcon name={w.icon} size={14} />
        <h2>{w.title}</h2>
        {action && <span className="dz-sec-action">{action}</span>}
      </header>
      {children}
    </section>
  );
}

interface Stats {
  cpu: number;
  cores: number;
  mem_used: number;
  mem_total: number;
  disk_used: number;
  disk_total: number;
  disk_name: string;
}

/** Moniteur : mesure toutes les 2,5 s, seulement quand l'accueil est visible. */
function SystemMonitor({ vault }: { vault?: string }) {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    const poll = () => {
      if (document.hidden) return;
      invoke<Stats>("system_stats", { vault: vault ?? null })
        .then((r) => {
          if (!alive) return;
          setS(r);
          setErr(false);
        })
        .catch(() => alive && setErr(true));
    };
    poll();
    const id = window.setInterval(poll, 2500);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [vault]);

  if (err && !s) return <p className="dz-empty">Mesure indisponible.</p>;
  if (!s) return <p className="dz-empty">Mesure en cours…</p>;
  const rows: { label: string; pct: number; detail: string }[] = [
    { label: "Processeur", pct: s.cpu, detail: `${Math.round(s.cpu)} %` },
    { label: "Mémoire", pct: (s.mem_used / Math.max(1, s.mem_total)) * 100, detail: `${gb(s.mem_used)} / ${gb(s.mem_total)} Go` },
    {
      label: `Disque ${s.disk_name.replace(/\\$/, "")}`,
      pct: (s.disk_used / Math.max(1, s.disk_total)) * 100,
      detail: `${gb(s.disk_total - s.disk_used)} Go libres`,
    },
  ];
  return (
    <div className="dz-sys">
      {rows.map((r) => (
        <div key={r.label} className="dz-sys-row">
          <span className="dz-sys-label">{r.label}</span>
          <span className="dz-sys-detail">{r.detail}</span>
          <span className="dz-meter">
            <span className={`dz-meter-fill ${r.pct > 85 ? "is-hot" : ""}`} style={{ width: `${Math.min(100, Math.max(1, r.pct))}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function WelcomeScreen(p: WelcomeScreenProps) {
  const prefs = useUiPrefs();
  const [customizing, setCustomizing] = useState(false);
  // Échap quitte le mode personnalisation
  useEffect(() => {
    if (!customizing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCustomizing(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [customizing]);

  const byPath = useMemo(() => new Map(p.notes.map((n) => [n.path.toLowerCase(), n])), [p.notes]);
  const pick = (paths: string[], max: number) =>
    paths.map((x) => byPath.get(x.toLowerCase())).filter((n): n is NoteEntry => !!n).slice(0, max);
  const pinned = pick(p.pinned, 6);
  const recentRaw = pick(p.recent, 12);
  const latest = useMemo(() => [...p.notes].filter((n) => n.mtime).sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0)).slice(0, 6), [p.notes]);
  const recent = recentRaw.length ? recentRaw.slice(0, 6) : latest;
  const [recentTab, setRecentTab] = useState<"recent" | "pinned">("recent");

  const words = useMemo(() => p.notes.reduce((s, n) => s + (n.content.match(/\S+/g)?.length ?? 0), 0), [p.notes]);

  /* ----- tâches ----- */
  const today = isoDay();
  const tasks = useMemo(() => {
    const by: Record<TaskBucket, VaultTask[]> = { overdue: [], today: [], upcoming: [], nodate: [] };
    const fresh: VaultTask[] = [];
    for (const n of p.notes) {
      if (!n.content.includes("[ ]") || /(^|\/)_templates\//i.test(n.relPath)) continue;
      const recentNote = n.mtime !== null && Date.now() - n.mtime < 14 * DAY;
      for (const t of extractTasks(n.path, n.content)) {
        if (t.done) continue;
        const b = bucketOf(t, today);
        by[b].push(t);
        if (b === "nodate" && recentNote) fresh.push(t);
      }
    }
    by.overdue.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    by.upcoming.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
    return { ...by, fresh };
  }, [p.notes, today]);
  const dated = [...tasks.overdue, ...tasks.today, ...tasks.upcoming];
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const check = (t: VaultTask) => {
    const id = `${t.path}:${t.line}`;
    setChecking((s) => new Set(s).add(id));
    window.setTimeout(() => {
      p.onToggleTask(t);
      setChecking((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }, 420);
  };

  /* ----- activité ----- */
  const activity = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 84 }, (_, i) => ({ t: start.getTime() - (83 - i) * DAY, count: 0 }));
    const first = days[0].t;
    for (const n of p.notes) {
      if (!n.mtime || n.mtime < first) continue;
      const i = Math.floor((n.mtime - first) / DAY);
      if (days[i]) days[i].count++;
    }
    return days;
  }, [p.notes]);
  const week = activity.slice(-7);
  const maxWeek = Math.max(1, ...week.map((d) => d.count));
  const weekCount = week.reduce((s, d) => s + d.count, 0);
  const maxHeat = Math.max(1, ...activity.map((d) => d.count));
  const streak = useMemo(() => {
    let i = activity.length - 1;
    if (activity[i].count === 0) i--;
    let s = 0;
    for (; i >= 0 && activity[i].count > 0; i--) s++;
    return s;
  }, [activity]);

  /* ----- à redécouvrir ----- */
  const forgotten = useMemo(() => {
    const real = p.notes.filter((n) => n.mtime && n.content.length > 400 && !/(^|\/)_/.test(n.relPath));
    const old = real.filter((n) => Date.now() - (n.mtime ?? 0) > 14 * DAY);
    if (old.length) return old;
    return [...real].sort((a, b) => (a.mtime ?? 0) - (b.mtime ?? 0)).slice(0, Math.max(1, Math.floor(real.length / 4)));
  }, [p.notes]);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const rediscover = forgotten.length ? forgotten[seed % forgotten.length] : null;

  /* ----- inbox + capture éclair ----- */
  const inbox = p.notes.find((n) => n.relPath.toLowerCase() === INBOX.toLowerCase());
  const inboxLines = inbox ? inbox.content.split("\n").filter((l) => /^- /.test(l)) : [];
  const [idea, setIdea] = useState("");
  const [ideaState, setIdeaState] = useState<"idle" | "saving" | "ok" | "error">("idle");
  const ideaRef = useRef<HTMLInputElement>(null);
  const saveIdea = async (asTask: boolean) => {
    if (!idea.trim() || ideaState === "saving") return;
    setIdeaState("saving");
    try {
      await appendToInbox(idea, asTask);
      setIdea("");
      setIdeaState("ok");
      window.setTimeout(() => setIdeaState("idle"), 1600);
    } catch {
      setIdeaState("error");
    }
  };

  const nameOf = (path: string) => byPath.get(path.toLowerCase())?.name ?? path.split("/").pop();

  /* ----- disposition ----- */
  const order = useMemo(() => {
    const list = prefs.dashOrder.filter((id): id is WidgetId => id in WIDGETS);
    // Bloc ajouté dans une nouvelle version : inséré à sa place par défaut
    HOME_WIDGETS.forEach((id, i) => {
      if (list.includes(id)) return;
      const next = HOME_WIDGETS.slice(i + 1).find((x) => list.includes(x));
      if (next) list.splice(list.indexOf(next), 0, id);
      else list.push(id);
    });
    return list;
  }, [prefs.dashOrder]);
  const off = new Set(prefs.dashOff);
  const shown = order.filter((id) => !off.has(id));
  /* Disposition libre : celle enregistrée, complétée pour les blocs jamais placés
     (colonne principale à gauche, colonne étroite à droite, comme avant). */
  const gridIds = shown.filter((id) => id !== "stats" && id !== "dock");
  const layout = useMemo(() => {
    const out: Layout = {};
    for (const id of gridIds) if (prefs.dashLayout[id]) out[id] = prefs.dashLayout[id];
    let yMain = 0;
    let ySide = 0;
    for (const id of Object.keys(out)) {
      const b = out[id];
      if (b.x < 16) yMain = Math.max(yMain, b.y + b.h);
      if (b.x + b.w > 16) ySide = Math.max(ySide, b.y + b.h);
    }
    for (const id of gridIds) {
      if (out[id]) continue;
      const h = DEFAULT_H[id] ?? 22;
      if (WIDGETS[id].side) {
        out[id] = { x: 16, y: ySide, w: 8, h };
        ySide += h;
      } else {
        out[id] = { x: 0, y: yMain, w: 16, h };
        yMain += h;
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.dashLayout, gridIds.join()]);
  const toggle = (id: WidgetId) => setUiPref("dashOff", off.has(id) ? prefs.dashOff.filter((x) => x !== id) : [...prefs.dashOff, id]);

  const taskRow = (t: VaultTask) => {
    const id = `${t.path}:${t.line}`;
    return (
      <li key={id} className={`fx-task ${checking.has(id) ? "is-checking" : ""}`}>
        <button className="fx-task-box" title="Cocher (modifie la fiche)" onClick={() => check(t)}>
          <span>✓</span>
        </button>
        <button className="fx-task-text" onClick={() => p.onOpenAt(t.path, t.line)} title="Ouvrir la fiche à cette ligne">
          <span className="truncate">{t.text || "(tâche vide)"}</span>
          <span className="fx-task-meta">
            {t.due && (
              <span className={t.due < today ? "text-red-300" : ""}>
                {new Date(t.due + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} ·{" "}
              </span>
            )}
            {nameOf(t.path)}
          </span>
        </button>
      </li>
    );
  };

  const card = (n: NoteEntry, i: number) => (
    <button key={n.path} onClick={() => p.onOpen(n.path)} className="dz-card dz-glow fx-rise" style={{ animationDelay: `${140 + i * 45}ms` }} title={n.relPath}>
      <span className="dz-card-folder">{n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.lastIndexOf("/")) : "racine"}</span>
      <span className="dz-card-title">{n.name}</span>
      <span className="dz-card-excerpt">{excerpt(n.content) || <i className="opacity-60">Fiche vide</i>}</span>
      <span className="dz-card-time">{ago(n.mtime)}</span>
    </button>
  );

  const tools: { icon: LineIconName; label: string; run?: () => void }[] = [
    { icon: "calendar", label: "Note du jour", run: p.onDailyNote },
    { icon: "filePlus", label: "Nouvelle fiche", run: p.onNewNote },
    { icon: "search", label: "Chercher partout", run: p.onSearchVault ?? p.onSearch },
    { icon: "table", label: "Tableau / Kanban", run: p.onDatabase },
    { icon: "code", label: "Snippets", run: p.onSnippets },
    { icon: "graph", label: "3D View", run: p.onBrain },
    { icon: "command", label: "Toutes les actions", run: p.onCommands },
  ];

  const render = (id: WidgetId, i: number): ReactNode => {
    const delay = 80 + i * 50;
    switch (id) {
      case "stats":
      case "dock":
        return null; // affichés au-dessus de la grille
      case "capture":
        return (
          <div key={id} className={`dz-capture fx-rise is-${ideaState}`} style={{ animationDelay: `${delay}ms` }} onClick={() => ideaRef.current?.focus()}>
            <LineIcon name="lightbulb" size={17} className="dz-capture-icon" />
            <input
              ref={ideaRef}
              value={idea}
              onChange={(e) => {
                setIdea(e.target.value);
                if (ideaState === "error") setIdeaState("idle");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveIdea(e.ctrlKey || e.metaKey);
              }}
              placeholder="Une idée ? Écris-la, Entrée pour l'envoyer dans l'Inbox"
            />
            {ideaState === "ok" ? (
              <span className="fx-idea-ok">Ajoutée ✓</span>
            ) : ideaState === "error" ? (
              <span className="text-xs text-red-300">Écriture impossible</span>
            ) : idea.trim() ? (
              <>
                <button className="fx-idea-btn" onClick={() => void saveIdea(true)} title="Ajouter comme tâche à faire">
                  Tâche
                </button>
                <button className="fx-idea-btn is-main" onClick={() => void saveIdea(false)}>
                  Ajouter
                </button>
              </>
            ) : (
              inbox && (
                <button className="dz-link" onClick={() => p.onOpen(inbox.path)}>
                  Inbox · {inboxLines.length}
                </button>
              )
            )}
          </div>
        );
      case "recent":
        return (
          <Section
            key={id}
            id={id}
            delay={delay}
            action={
              <span className="dz-tabs">
                <button className={recentTab === "recent" ? "is-on" : ""} onClick={() => setRecentTab("recent")}>
                  Récentes
                </button>
                <button className={recentTab === "pinned" ? "is-on" : ""} onClick={() => setRecentTab("pinned")}>
                  Favoris
                </button>
              </span>
            }
          >
            {recentTab === "pinned" && pinned.length === 0 ? (
              <p className="dz-empty">Aucun favori pour l'instant : clic droit sur une fiche → Épingler.</p>
            ) : (
              <div className="dz-cards">{(recentTab === "recent" ? recent : pinned).map(card)}</div>
            )}
          </Section>
        );
      case "tasks":
        return (
          <Section key={id} id={id} delay={delay} action={<span className="dz-count">{dated.length + tasks.fresh.length}</span>}>
            {dated.length === 0 && tasks.fresh.length === 0 ? (
              <p className="dz-empty">Rien en cours. Ajoute « 📅 2026-11-25 » à une case - [ ] pour la dater.</p>
            ) : (
              <ul className="dz-tasks">{[...dated, ...tasks.fresh].slice(0, 8).map(taskRow)}</ul>
            )}
          </Section>
        );
      case "tools":
        return (
          <Section key={id} id={id} delay={delay}>
            <div className="dz-tools">
              {tools
                .filter((t) => t.run)
                .map((t) => (
                  <button key={t.label} className="dz-tool" onClick={t.run}>
                    <LineIcon name={t.icon} size={16} />
                    <span>{t.label}</span>
                  </button>
                ))}
            </div>
          </Section>
        );
      case "week":
        return (
          <Section key={id} id={id} delay={delay} action={<span className="dz-count">{weekCount} fiche{weekCount > 1 ? "s" : ""}</span>}>
            <div className="fx-week dz-week">
              {week.map((d, k) => {
                const date = new Date(d.t);
                return (
                  <div key={d.t} className="fx-week-col" title={`${d.count} fiche(s) le ${date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" })}`}>
                    <span
                      className={`fx-week-bar ${k === 6 ? "is-today" : ""}`}
                      style={{ "--h": `${Math.max(6, (d.count / maxWeek) * 100)}%`, animationDelay: `${delay + 120 + k * 60}ms`, opacity: d.count ? 1 : 0.28 } as CSSProperties}
                    />
                    <span className="fx-week-day">{date.toLocaleDateString("fr-FR", { weekday: "narrow" })}</span>
                  </div>
                );
              })}
            </div>
            <div className="fx-heat dz-heat">
              {activity.map((d, k) => (
                <span
                  key={d.t}
                  className="fx-heat-cell"
                  title={`${d.count} fiche(s) · ${new Date(d.t).toLocaleDateString("fr-FR")}`}
                  style={{ "--a": d.count ? 0.3 + 0.7 * (d.count / maxHeat) : 0.05, animationDelay: `${delay + 200 + k * 4}ms` } as CSSProperties}
                />
              ))}
            </div>
          </Section>
        );
      case "inbox":
        return (
          <Section key={id} id={id} delay={delay} action={<span className="dz-inbox-count">{inboxLines.length}</span>}>
            {inboxLines.length === 0 ? (
              <p className="dz-empty">Vide. Note une idée avec la barre « Une idée ? », le bouton Idée du ruban, ou Ctrl+Alt+N partout dans Windows.</p>
            ) : (
              <ul className="dz-inbox">
                {inboxLines
                  .slice(-4)
                  .reverse()
                  .map((l, k) => (
                    <li key={k} className={/^- \[ \]/.test(l) ? "is-task" : ""}>
                      {l.replace(/^- (\[.\] )?/, "").replace(/\s*_\([^)]*\)_\s*$/, "")}
                    </li>
                  ))}
              </ul>
            )}
            {inbox && (
              <div className="dz-inbox-btns">
                {inboxLines.length > 0 && p.onTriage && (
                  <button className="dz-inbox-open is-main" onClick={p.onTriage} title="Une idée à la fois : fiche, tâche, journal ou archive">
                    <LineIcon name="zap" size={14} /> Trier
                  </button>
                )}
                <button className="dz-inbox-open" onClick={() => p.onOpen(inbox.path)}>
                  <LineIcon name="inbox" size={14} /> Ouvrir
                </button>
              </div>
            )}
          </Section>
        );
      case "mail":
        return (
          <Section key={id} id={id} delay={delay}>
            <HomeMail onOpen={() => p.onMail?.()} />
          </Section>
        );
      case "music":
        return (
          <Section key={id} id={id} delay={delay}>
            <MusicCard />
          </Section>
        );
      case "system":
        return (
          <Section key={id} id={id} delay={delay}>
            <SystemMonitor vault={p.vault} />
          </Section>
        );
      case "rediscover":
        return (
          <Section key={id} id={id} delay={delay} action={rediscover && <button className="dz-link" onClick={() => setSeed((s) => s + 7919)}>Une autre</button>}>
            {rediscover ? (
              <button key={rediscover.path} className="dz-rediscover" onClick={() => p.onOpen(rediscover.path)}>
                <span className="dz-card-title">{rediscover.name}</span>
                <span className="dz-card-excerpt">{excerpt(rediscover.content)}</span>
                <span className="dz-card-time">{ago(rediscover.mtime)}</span>
              </button>
            ) : (
              <p className="dz-empty">Pas encore de fiche à redécouvrir.</p>
            )}
          </Section>
        );
    }
  };


  /* ----- en-tête ----- */
  const now = useClock();
  const last14 = activity.slice(-14).map((d) => d.count);
  const todayCount = activity[activity.length - 1].count;

  /* ----- prénom / pseudo ----- */
  const [winName, setWinName] = useState("");
  const [editingName, setEditingName] = useState(false);
  useEffect(() => {
    void invoke<string>("user_name")
      .then((n) => setWinName(n.trim()))
      .catch(() => undefined);
  }, []);
  const displayName = prefs.displayName.trim() || winName;
  const saveName = (v: string) => {
    setEditingName(false);
    setUiPref("displayName", v.trim().slice(0, 40));
  };

  /* ----- phrase du jour : ce qui compte maintenant, sinon un mot selon l'heure ----- */
  const daySentence = useMemo(() => {
    const parts: string[] = [];
    const plural = (n: number, s: string, pl = `${s}s`) => `${n} ${n > 1 ? pl : s}`;
    if (tasks.overdue.length) parts.push(`${plural(tasks.overdue.length, "tâche")} en retard`);
    if (tasks.today.length) parts.push(`${plural(tasks.today.length, "tâche")} pour aujourd'hui`);
    if (inboxLines.length) parts.push(`${plural(inboxLines.length, "idée")} à trier dans l'Inbox`);
    const last = recent[0];
    const lastLine =
      last && last.mtime && Date.now() - last.mtime < 3 * 86400000 ? `Tu travaillais sur « ${last.name} » ${ago(last.mtime)}.` : "";
    if (parts.length) {
      const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}` : parts[0];
      return `${list.charAt(0).toUpperCase()}${list.slice(1)}.${lastLine ? ` ${lastLine}` : ""}`;
    }
    if (lastLine) return `${lastLine} On reprend ?`;
    if (streak >= 3) return `${streak} jours d'affilée : belle série, continue comme ça.`;
    const h = new Date().getHours();
    const day = new Date().getDate();
    const pick = (l: string[]) => l[day % l.length];
    if (h < 5) return pick(["Il se fait tard : une dernière idée avant de dormir ?", "Nuit calme, idées claires."]);
    if (h < 12) return pick(["Rien d'urgent : la matinée est à toi.", "Nouvelle journée, page blanche.", "Un café et c'est parti ?"]);
    if (h < 18) return pick(["Rien d'urgent cet après-midi.", "Tout est à jour : place aux idées.", "Bon moment pour ranger tes notes ?"]);
    return pick(["Rien d'urgent ce soir : bonne soirée.", "Journée bouclée, tout est à jour.", "Un moment calme pour écrire ?"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, inboxLines.length, recent, streak]);
  const statTiles: { icon: LineIconName; label: string; value: number; sub: string; spark?: number[] }[] = [
    { icon: "folders", label: "Fiches", value: p.notes.length, sub: weekCount ? `+${weekCount} modifiée${weekCount > 1 ? "s" : ""} cette semaine` : "rien de modifié cette semaine", spark: last14 },
    { icon: "graph", label: "Liens", value: p.linkCount, sub: `${(p.linkCount / Math.max(1, p.notes.length)).toFixed(1).replace(".", ",")} par fiche en moyenne` },
    { icon: "filePlus", label: "Mots", value: words, sub: `≈ ${Math.max(1, Math.round(words / 300)).toLocaleString("fr-FR")} pages écrites` },
    { icon: "zap", label: "Série", value: streak, sub: streak ? `jour${streak > 1 ? "s" : ""} d'affilée · ${todayCount} aujourd'hui` : "écris une fiche pour la lancer" },
  ];
  const quick: { icon: LineIconName; label: string; run?: () => void; kbd?: string }[] = [
    { icon: "calendar", label: "Note du jour", run: p.onDailyNote, kbd: "Ctrl Alt D" },
    { icon: "filePlus", label: "Nouvelle fiche", run: p.onNewNote },
    { icon: "search", label: "Chercher", run: p.onSearch, kbd: "Ctrl P" },
    { icon: "graph", label: "3D View", run: p.onBrain, kbd: "Ctrl G" },
  ];

  return (
    <div
      className={`fx-welcome ${prefs.dashAlpha !== null ? "has-fill" : ""} ${customizing ? "is-customizing" : ""}`}
      style={prefs.dashAlpha !== null ? ({ "--dz-fill": `color-mix(in srgb, var(--dz-base) ${100 - prefs.dashAlpha}%, transparent)`, "--dz-solid": `${100 - prefs.dashAlpha}%` } as CSSProperties) : undefined}
    >
      <div className="dz" onPointerMove={spotlight}>
        <header className="dz-hero fx-rise">
          <div className="dz-aurora" aria-hidden />
          <div className="dz-hero-top">
            <div className="min-w-0">
              <p className="dz-date">
                <span className="dz-live" aria-hidden />
                {p.vaultName} · {longDate()}
              </p>
              <h1 className="dz-title fx-welcome-title">
                {greeting()}
                {editingName ? (
                  <input
                    className="dz-name-edit"
                    autoFocus
                    defaultValue={displayName}
                    placeholder={winName || "Ton pseudo"}
                    onBlur={(e) => saveName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setEditingName(false);
                    }}
                  />
                ) : displayName ? (
                  <button className="dz-name" onClick={() => setEditingName(true)} title="Changer de pseudo">
                    , {displayName}
                  </button>
                ) : (
                  <button className="dz-name is-empty" onClick={() => setEditingName(true)} title="Choisir un pseudo">
                    ✎
                  </button>
                )}
              </h1>
              <p className="dz-hero-sub">{p.hasError ? "Le dossier du vault est introuvable : choisis-en un autre dans la barre des fichiers." : daySentence}</p>
            </div>
            <div className="dz-hero-right">
              <div className="dz-hero-now">
                <HomeWeather />
                <span className="dz-clock" title={now.toLocaleTimeString("fr-FR")}>
                {now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <button className={`dz-customize ${customizing ? "is-on" : ""}`} onClick={() => setCustomizing((c) => !c)}>
                <LineIcon name="sliders" size={14} /> Personnaliser
              </button>
            </div>
          </div>
          <div className="dz-quick">
            {quick
              .filter((q) => q.run)
              .map((q) => (
                <button key={q.label} className="dz-quick-btn" onClick={q.run}>
                  <LineIcon name={q.icon} size={15} />
                  <span>{q.label}</span>
                  {q.kbd && <kbd>{q.kbd}</kbd>}
                </button>
              ))}
          </div>
        </header>

        {!off.has("stats") && !p.hasError && (
          <div className="dz-statgrid">
            {statTiles.map((s, i) => (
              <div key={s.label} className="dz-stat dz-glow fx-rise" style={{ animationDelay: `${60 + i * 50}ms` }}>
                <span className="dz-stat-head">
                  <LineIcon name={s.icon} size={14} />
                  {s.label}
                </span>
                <b className="dz-stat-value">
                  <Count value={s.value} />
                </b>
                <span className="dz-stat-sub">{s.sub}</span>
                {s.spark && <Spark values={s.spark} />}
              </div>
            ))}
          </div>
        )}

        {customizing && (
          <div className="dz-edit" role="region" aria-label="Mode personnalisation">
            <div className="dz-edit-head">
              <span className="dz-edit-badge">
                <LineIcon name="sliders" size={15} />
              </span>
              <div className="dz-edit-title">
                <b>Mode personnalisation</b>
                <span>Déplace un bloc par sa barre, redimensionne-le par ses bords ou ses coins, comme une fenêtre.</span>
              </div>
              <button
                className="dz-edit-ghost"
                onClick={() => {
                  setUiPref("dashOrder", [...HOME_WIDGETS]);
                  setUiPref("dashOff", ["tools"]);
                  setUiPref("dashSize", {});
                  setUiPref("dashColor", {});
                  setUiPref("dashLayout", {});
                  setUiPref("dashAlpha", null);
                }}
                title="Remettre la disposition, les couleurs et la transparence d'origine"
              >
                Par défaut
              </button>
              <button className="dz-edit-done" onClick={() => setCustomizing(false)} title="Terminer (Échap)">
                ✓ Terminé
              </button>
            </div>
            <div className="dz-edit-body">
              <div className="dz-edit-section">
                <p>Blocs affichés</p>
                <div className="dz-edit-chips">
                  {order.map((id) => (
                    <button key={id} className={`dz-chip ${off.has(id) ? "" : "is-on"}`} onClick={() => toggle(id)} title={WIDGETS[id].hint}>
                      <LineIcon name={WIDGETS[id].icon} size={13} />
                      {WIDGETS[id].title}
                      <i>{off.has(id) ? "+" : "✓"}</i>
                    </button>
                  ))}
                </div>
              </div>
              <div className="dz-edit-section is-alpha">
                <p>Transparence des blocs</p>
                <div className="dz-edit-alpha">
                  <input
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={prefs.dashAlpha ?? 50}
                    onChange={(e) => setUiPref("dashAlpha", Number(e.target.value))}
                    style={{ "--v": `${((prefs.dashAlpha ?? 50) / 95) * 100}%` } as CSSProperties}
                  />
                  <b>{prefs.dashAlpha === null ? "Thème" : `${prefs.dashAlpha} %`}</b>
                </div>
                {prefs.dashAlpha !== null && (
                  <button className="dz-edit-link" onClick={() => setUiPref("dashAlpha", null)}>
                    Revenir au rendu du thème
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {!off.has("dock") && (
          <section className="dz-dock-wrap fx-rise" style={{ animationDelay: "120ms" }}>
            <HomeDock />
          </section>
        )}

        <WidgetGrid
          editing={customizing}
          layout={layout}
          items={gridIds.map((id, i) => ({ id, title: WIDGETS[id].title, tint: prefs.dashColor[id] ?? "", node: render(id, i), minW: MIN_SIZE[id]?.[0], minH: MIN_SIZE[id]?.[1] }))}
          onLayout={(l) => setUiPref("dashLayout", { ...prefs.dashLayout, ...l })}
          onTint={(id, tint) => {
            const next = { ...prefs.dashColor };
            if (tint) next[id] = tint;
            else delete next[id];
            setUiPref("dashColor", next);
          }}
          onHide={(id) => toggle(id as WidgetId)}
        />

        {p.notes.length === 0 && !p.indexing && !p.hasError && (
          <div className="fx-empty-big">
            <p className="text-zinc-200">Ton vault est vide.</p>
            <p>Crée ta première fiche pour commencer à relier tes idées.</p>
            <button onClick={p.onNewNote} className="ui-accent-btn mt-3 rounded-lg px-4 py-2 text-sm font-medium">
              Créer une fiche
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
