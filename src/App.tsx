import { lazy, startTransition, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { isoDay, type VaultTask } from "./lib/tasks";
import { toggleTaskAtLine } from "./lib/markdown";
import { updateProperty, type PropValue } from "./lib/properties";
const SnippetsView = lazy(() => import("./components/SnippetsView").then((m) => ({ default: m.SnippetsView })));
const SearchPanel = lazy(() => import("./components/SearchPanel").then((m) => ({ default: m.SearchPanel })));
import { replaceInContent, type SearchOpts } from "./lib/vaultSearch";
const BoardView = lazy(() => import("./components/BoardView").then((m) => ({ default: m.BoardView })));
const MailView = lazy(() => import("./components/MailView").then((m) => ({ default: m.MailView })));
const GamesView = lazy(() => import("./components/GamesView").then((m) => ({ default: m.GamesView })));
const DatabaseView = lazy(() => import("./components/DatabaseView").then((m) => ({ default: m.DatabaseView })));
import { ask } from "@tauri-apps/plugin-dialog";
import { chooseVaultFolder, ensureVaultAccess, explainFsError } from "./lib/vaultAccess";
import "./App.css";

import { Sidebar } from "./components/Sidebar";
import { TabBar, type TabItem } from "./components/TabBar";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isProtectedPath } from "./lib/protect";
/** L'éditeur (CodeMirror) n'est chargé qu'à l'ouverture de la première fiche. */
const Editor = lazy(() => import("./components/Editor").then((m) => ({ default: m.Editor })));
const editorFallback = <div className="grid h-full place-items-center text-sm text-zinc-500">Chargement de l'éditeur…</div>;
import { ConflictBanner } from "./components/ConflictBanner";
import { CommandPalette } from "./components/CommandPalette";
import { NameModal } from "./components/NameModal";
import type { VaultActivity } from "./components/brain/BrainView";
/** La Brain View (three.js, ~la moitié du code) n'est chargée qu'à sa première ouverture. */
const BrainView = lazy(() => import("./components/brain/BrainView").then((m) => ({ default: m.BrainView })));
import { buildBrainData } from "./lib/brainGraph";
import { parseQuery, searchNotes } from "./lib/search";
import { useVaultWatcher, type VaultChange } from "./hooks/useVaultWatcher";
import { useVaultIndex } from "./hooks/useVaultIndex";
import { useWorkspace } from "./hooks/useWorkspace";
import {
  DEFAULT_VAULT,
  dirname,
  fileTitle,
  flattenTree,
  joinPath,
  normalize,
  readTree,
  relativeTo,
  samePath,
  toWindowsPath,
  validateName,
  type TreeNode,
} from "./lib/vault";
import { buildResumePrompt } from "./lib/prompt";
import { TEMPLATES, VAULT_TEMPLATE, fillTemplate, isTemplatePath, renderTemplate, type TemplateId } from "./lib/templates";
import { isDirty } from "./types";
import { useVaultPrefs } from "./hooks/useVaultPrefs";
import { listTrash, moveToTrash, purgeExpired, restoreFromTrash, RETENTION_DAYS } from "./lib/trash";
import { rewriteLinks, type MovedNote } from "./lib/linkRewrite";
import { TrashModal } from "./components/TrashModal";
import { ThemePickerButton } from "./components/ThemePicker";
import { estimateTokens } from "./lib/tokens";
import { Freeze, useStableHandlers } from "./lib/perf";
import { onBeforeClose, runCloseTasks, setHideOnClose } from "./lib/closeGuard";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { checkForUpdates } from "./lib/updater";
import "./fiches.css";
import "./home.css";
import "./bento.css";
import "./themes-fx.css";
import "./webapps.css";
import "./music.css";
import "./games.css";
import { WebAppsModal } from "./components/WebAppsModal";
import { ClaudeConnectModal } from "./components/ClaudeConnectModal";
import { closeWebApp, openWebApp, type WebApp } from "./lib/webApps";
import type { EditorView } from "@codemirror/view";
import { Intro } from "./components/Intro";
import { Toaster, useToasts } from "./components/Toaster";
import { MusicFloat } from "./components/MusicPlayer";
import { NotesEmpty } from "./components/NotesEmpty";
import { InboxTriage } from "./components/InboxTriage";
import { useDiscordPresence } from "./lib/discordPresence";
import { ThemeFx } from "./components/ThemeFx";
import { CustomThemeEditorHost } from "./components/CustomThemeEditor";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { AppsLauncher } from "./components/HomeApps";
import { DockIcon, openDockItem } from "./components/HomeDock";
import { TitleBar } from "./components/TitleBar";
import { AppIcon, ToolRail } from "./components/ToolRail";
import { ShortcutsModal } from "./components/ShortcutsModal";
import type { PaletteCommand, PaletteMode } from "./components/CommandPalette";
import { getUiPrefs, READING_WIDTHS, setUiPref, useUiPrefs } from "./lib/uiPrefs";
import { cycleUiTheme, setUiTheme, UI_THEMES } from "./lib/uiTheme";
import { parseHeadings } from "./lib/noteStats";
import { jumpToLine } from "./editor/jump";

const STORAGE_KEY = "secondBrain.vaultPath";
const VIEW_KEY = "secondBrain.view";

/** Vue de l'onglet Notes : fiches ou 3D View. */
/** Vues de l'app Vault : son accueil (tableau de bord), les fiches, la 3D View, le tableau blanc. */
type AppView = "dashboard" | "brain" | "editor" | "canvas";
/** Onglets du haut de la « super app » : Accueil, Notes (fiches + 3D View), Mails. */
type Section = "home" | "notes" | "mail" | "games";
const SECTION_KEY = "secondBrain.section";

const loadView = (): AppView => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "brain" || v === "canvas" || v === "dashboard" ? v : "editor";
  } catch {
    return "editor";
  }
};
const loadSection = (): Section => {
  try {
    const v = localStorage.getItem(SECTION_KEY);
    return v === "notes" || v === "mail" || v === "games" ? v : "home";
  } catch {
    return "home";
  }
};

type ModalState =
  | { kind: "newFile" }
  | { kind: "newFolder" }
  | { kind: "rename"; path: string }
  | { kind: "renameFolder"; path: string }
  | null;


function App() {
  const [vault, setVault] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY) ?? DEFAULT_VAULT,
  );
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Écran d'accueil animé : posé par-dessus l'app, il ne retarde jamais le chargement du vault. */
  const [introVisible, setIntroVisible] = useState(() => getUiPrefs().intro);
  const uiPrefs = useUiPrefs();
  /** Mode focus (zen) de l'écran Fiches. */
  const [zen, setZen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<PaletteMode>("notes");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** Vue CodeMirror du volet gauche (aller à un titre depuis la palette). */
  const leftViewRef = useRef<EditorView | null>(null);
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();

  const [selectedDir, setSelectedDir] = useState<string>(vault);
  const [modal, setModal] = useState<ModalState>(null);
  /** Modèle choisi : intégré ("brief", "blank") ou fiche du vault ("vault:<chemin>"). */
  const [template, setTemplate] = useState<string>("brief");
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [notesView, setNotesView] = useState<AppView>(loadView);
  const [section, setSection] = useState<Section>(loadSection);
  /** Changer de vue (Fiches / 3D View, Ctrl+G…) : c'est toujours une action de l'utilisateur → onglet Notes. */
  const setView = useCallback((v: AppView | ((cur: AppView) => AppView)) => {
    setNotesView(v);
    setSection("notes");
  }, []);
  /**
   * Ce qui est affiché : « apps » = l'Accueil (lanceur d'apps) ; dans le Vault, « home » = son accueil
   * (tableau de bord), puis fiches / 3D View / tableau ; « mail » = l'app Mails.
   */
  const view: Exclude<AppView, "dashboard"> | "home" | "mail" | "games" | "apps" =
    section === "notes" ? (notesView === "dashboard" ? "home" : notesView) : section === "home" ? "apps" : section;
  /** Accueil (lanceur) ou accueil du Vault : ni arborescence ni onglets de fiches. */
  const shellHome = view === "home" || view === "apps";
  const [brainMounted, setBrainMounted] = useState(view === "brain");
  // Onglet Mails : monté à la 1re visite puis gardé (la liste et la lecture restent en place)
  const [mailMounted, setMailMounted] = useState(view === "mail");
  // App Jeux : montée à la 1re visite puis gardée (la liste reste prête)
  const [gamesMounted, setGamesMounted] = useState(view === "games");
  // Tableau blanc : monté à la 1re visite puis gardé
  const [canvasMounted, setCanvasMounted] = useState(view === "canvas");
  const [mailUnread, setMailUnread] = useState(0);
  const [triageOpen, setTriageOpen] = useState(false);
  const [brainQuery, setBrainQuery] = useState("");
  const [viewPanelOpen, setViewPanelOpen] = useState(true);
  /** Mode immersif : la Brain View seule, sans barre ni panneaux. */
  const [immersive, setImmersive] = useState(false);

  // F : entrer / sortir du mode immersif · Échap : en sortir (avant que la 3D ne réinitialise la vue)
  useEffect(() => {
    if (view !== "brain") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable;
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && immersive) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setImmersive(false);
      } else if (e.key.toLowerCase() === "f" && !e.shiftKey) {
        e.preventDefault();
        setImmersive((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [view, immersive]);

  const editorWrapRef = useRef<HTMLDivElement>(null);
  const brainWrapRef = useRef<HTMLDivElement>(null);
  const firstViewRef = useRef(true);

  // Fondu enchaîné entre les deux vues (sans démonter l'éditeur : l'historique d'annulation est conservé)
  useEffect(() => {
    if (firstViewRef.current) {
      firstViewRef.current = false;
      return;
    }
    const el = view === "editor" || view === "home" || view === "apps" ? editorWrapRef.current : view === "brain" ? brainWrapRef.current : null;
    el?.animate(
      [
        { opacity: 0, transform: "scale(0.985)", filter: "blur(6px)" },
        { opacity: 1, transform: "scale(1)", filter: "blur(0)" },
      ],
      { duration: 380, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [view]);

  useEffect(() => {
    if (view === "brain") setBrainMounted(true); // la scène 3D n'est créée qu'à la 1re visite
    if (view === "mail") setMailMounted(true);
    if (view === "games") setGamesMounted(true);
    if (view === "canvas") setCanvasMounted(true);
    try {
      localStorage.setItem(VIEW_KEY, notesView);
      localStorage.setItem(SECTION_KEY, section);
    } catch {
      /* stockage indisponible */
    }
  }, [view, notesView, section]);


  const treeRequestRef = useRef(0);

  /** Message bref de confirmation (toast en bas à droite). */
  const flash = useCallback((message: string) => void pushToast(message), [pushToast]);

  const prefs = useVaultPrefs(vault);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashCount, setTrashCount] = useState(0);

  // Toast « … mise à la corbeille · Annuler »
  const showUndo = useCallback(
    (message: string, run: () => void) => void pushToast(message, { kind: "info", action: { label: "Annuler", run } }),
    [pushToast],
  );

  // Purge des éléments de plus de 30 jours à l'ouverture du vault
  useEffect(() => {
    purgeExpired(vault)
      .then((n) => n > 0 && flash(`${n} élément(s) de plus de ${RETENTION_DAYS} jours retirés de la corbeille`))
      .catch(() => undefined);
  }, [vault, flash]);

  const {
    tabs,
    activePath,
    activeTab,
    openFile: openFileRaw,
    activate,
    moveTab,
    closeTab,
    dropTab,
    confirmDiscardAll,
    resetAll,
    setContent,
    setContentOf,
    setMode,
    save,
    saveOf,
    autoSaveAll,
    dirtyCount,
    reopenClosed,
    renamePath,
    syncWithDisk,
    loadDisk,
    keepMine,
    recreate,
  } = useWorkspace({ onError: setError, onNotify: flash });
  const openFile = useCallback(
    (...args: Parameters<typeof openFileRaw>) => {
      if (args[1]?.activate !== false) {
        setSection("notes");
        // depuis l'accueil du Vault : on passe aux fiches pour voir la fiche ouverte
        setNotesView((v) => (v === "dashboard" ? "editor" : v));
      }
      return openFileRaw(...args);
    },
    [openFileRaw],
  );

  /* ---------- sauvegarde automatique + fermeture de la fenêtre ---------- */

  // Les fiches modifiées sont écrites 1,2 s après la dernière frappe (option « Sauvegarde automatique »)
  useEffect(() => {
    if (!uiPrefs.autoSave || !tabs.some((t) => isDirty(t) && !t.conflict)) return;
    const timer = window.setTimeout(() => void autoSaveAll(), 1200);
    return () => window.clearTimeout(timer);
  }, [tabs, uiPrefs.autoSave, autoSaveAll]);

  // Croix de la fenêtre : ranger près de l'horloge (option) · « Quitter » de l'icône : tout enregistrer puis quitter
  useEffect(() => {
    setHideOnClose(() => getUiPrefs().closeToTray);
    const un = listen("tray-quit", async () => {
      if (await runCloseTasks()) await invoke("quit_app");
    }).catch(() => null);
    return () => void un.then((f) => f?.());
  }, []);

  // Sauvegarde de sécurité : une archive du vault par jour (gardée 7 jours), faite en silence
  useEffect(() => {
    const timer = window.setTimeout(() => {
      invoke<string>("backup_vault", { vault, day: isoDay(), force: false }).catch((e) =>
        console.warn("[sauvegarde]", e),
      );
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [vault]);

  const backupNow = () => {
    flash("Sauvegarde du vault en cours…");
    invoke<string>("backup_vault", { vault, day: isoDay(), force: true })
      .then(() => flash("Vault sauvegardé ✓ (7 derniers jours gardés)"))
      .catch((e) => setError(`Sauvegarde impossible : ${String(e)}`));
  };

  // Mises à jour : vérification discrète quelques secondes après le lancement
  useEffect(() => {
    const timer = window.setTimeout(() => void checkForUpdates(false), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  // Fermeture : on enregistre ce qui peut l'être, puis on demande pour le reste (conflits, sauvegarde auto coupée)
  useEffect(
    () =>
      onBeforeClose(async () => {
        if (getUiPrefs().autoSave) await autoSaveAll();
        const left = dirtyCount();
        if (left === 0) return true;
        return ask(
          left === 1
            ? "Une fiche contient des modifications non enregistrées. Fermer quand même ?"
            : `${left} fiches contiennent des modifications non enregistrées. Fermer quand même ?`,
          { title: "Modifications non enregistrées", kind: "warning", okLabel: "Fermer sans enregistrer", cancelLabel: "Annuler" },
        );
      }),
    [autoSaveAll, dirtyCount],
  );

  /* ---------- arborescence + index ---------- */

  const reloadTree = useCallback(async () => {
    const requestId = ++treeRequestRef.current;
    try {
      const nodes = await readTree(vault);
      if (requestId !== treeRequestRef.current) return; // réponse périmée
      setTree(nodes);
      setError(null);
    } catch (e) {
      if (requestId !== treeRequestRef.current) return;
      setTree([]);
      setError(explainFsError(e));
    }
  }, [vault]);

  useEffect(() => {
    void reloadTree();
  }, [reloadTree]);

  // Compteur de la corbeille (rafraîchi à chaque changement d'arborescence)
  useEffect(() => {
    listTrash(vault)
      .then((l) => setTrashCount(l.length))
      .catch(() => setTrashCount(0));
  }, [tree, vault]);

  // Fiches récentes
  useEffect(() => {
    if (activePath) prefs.touchRecent(activePath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);



  const { notes, resolveLink, indexing, refresh: refreshIndex } = useVaultIndex(vault, tree);

  /* ---------- clic dans la 3D → montrer l'élément dans l'arborescence ---------- */

  const [revealPath, setRevealPath] = useState<string | null>(null);
  const revealTimer = useRef<number | null>(null);
  const revealInTree = useCallback(
    (path: string, isDir: boolean) => {
      prefs.revealParents(path);
      if (isDir) setSelectedDir(path);
      setRevealPath(path);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
      revealTimer.current = window.setTimeout(() => setRevealPath(null), 6000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.revealParents],
  );

  /** Tous les dossiers de l'arborescence (pour « Tout replier »). */
  const allDirs = useMemo(() => {
    const out: string[] = [];
    const walk = (nodes: TreeNode[]) => {
      for (const n of nodes) {
        if (!n.isDir) continue;
        out.push(n.path);
        if (n.children) walk(n.children);
      }
    };
    walk(tree);
    return out;
  }, [tree]);

  /* ---------- historique de navigation (Alt+← / Alt+→) ---------- */

  const nav = useRef<{ stack: string[]; index: number; moving: boolean }>({ stack: [], index: -1, moving: false });
  const [, setNavTick] = useState(0);
  useEffect(() => {
    if (!activePath) return;
    const h = nav.current;
    if (h.moving) {
      h.moving = false;
      return;
    }
    if (h.stack[h.index] && samePath(h.stack[h.index], activePath)) return;
    h.stack = [...h.stack.slice(0, h.index + 1), activePath].slice(-60);
    h.index = h.stack.length - 1;
    setNavTick((t) => t + 1);
  }, [activePath]);

  const goHistory = useCallback(
    (delta: number) => {
      const h = nav.current;
      const next = h.index + delta;
      if (next < 0 || next >= h.stack.length) return;
      h.index = next;
      h.moving = true;
      setNavTick((t) => t + 1);
      void openFile(h.stack[next]);
    },
    [openFile],
  );
  const canBack = nav.current.index > 0;
  const canForward = nav.current.index < nav.current.stack.length - 1;

  /* ---------- éditeur côte à côte ---------- */

  const [splitPath, setSplitPath] = useState<string | null>(null);
  const splitPathRef = useRef<string | null>(null);
  splitPathRef.current = splitPath;
  /** Le curseur est-il dans le volet droit ? (pour Ctrl+S) */
  const rightFocused = useRef(false);
  // La fiche du volet droit a été fermée ou supprimée : on ferme le volet
  useEffect(() => {
    if (splitPath && !tabs.some((t) => samePath(t.path, splitPath))) setSplitPath(null);
  }, [tabs, splitPath]);

  const openRight = useCallback(
    async (path: string) => {
      await openFile(path, { activate: false });
      setSplitPath(path);
      setView("editor");
    },
    [openFile],
  );

  const toggleSplit = useCallback(() => {
    if (splitPath) {
      setSplitPath(null);
      return;
    }
    // Par défaut : la fiche consultée juste avant (sinon une autre fiche ouverte, sinon la même)
    const h = nav.current;
    const prev = [...h.stack.slice(0, h.index)].reverse().find((p) => !samePath(p, activePath ?? ""));
    const other = prev ?? tabs.find((t) => !samePath(t.path, activePath ?? ""))?.path ?? activePath;
    if (other) void openRight(other);
  }, [splitPath, tabs, activePath, openRight]);

  /* ---------- aperçu au survol des [[liens]] ---------- */

  const previewOf = useCallback(
    (target: string) => {
      const path = resolveLink(target);
      if (!path) return null;
      const note = notes.find((n) => samePath(n.path, path));
      const tab = tabs.find((t) => samePath(t.path, path));
      if (!note && !tab) return null;
      return {
        name: note?.name ?? fileTitle(path),
        relPath: note?.relPath ?? relativeTo(vault, path),
        content: tab?.content ?? note?.content ?? "",
      };
    },
    [resolveLink, notes, tabs, vault],
  );

  /* ---------- Context Pack : plusieurs fiches copiées en un bloc ---------- */

  const [packMode, setPackMode] = useState(false);
  const [packed, setPacked] = useState<Map<string, string>>(() => new Map());
  const setPackedPaths = useCallback((paths: string[], on: boolean) => {
    setPacked((prev) => {
      const next = new Map(prev);
      for (const p of paths) {
        if (on) next.set(p.toLowerCase(), p);
        else next.delete(p.toLowerCase());
      }
      return next;
    });
  }, []);
  useEffect(() => setPacked(new Map()), [vault]);

  const packItems = useMemo(() => {
    return [...packed.values()]
      .map((p) => {
        const tab = tabs.find((t) => samePath(t.path, p));
        const note = notes.find((n) => samePath(n.path, p));
        return { path: p, rel: relativeTo(vault, p), name: fileTitle(p), content: tab?.content ?? note?.content ?? "" };
      })
      .sort((a, b) => a.rel.localeCompare(b.rel, "fr"));
  }, [packed, tabs, notes, vault]);

  const packText = useMemo(() => {
    if (packItems.length === 0) return "";
    const body = packItems
      .map((it, i) => `## ${i + 1}. ${it.name}\n\n\`${it.rel}\`\n\n${it.content.trim()}\n`)
      .join("\n---\n\n");
    const head = (tokens: number) =>
      `# Context Pack — ${packItems.length} fiche${packItems.length > 1 ? "s" : ""} (~${tokens.toLocaleString("fr-FR")} tokens)\n\n` +
      `Fiches incluses :\n${packItems.map((it) => `- ${it.rel}`).join("\n")}\n\n---\n\n`;
    const draft = head(0) + body;
    return head(estimateTokens(draft)) + body;
  }, [packItems]);
  const packTokens = useMemo(() => (packText ? estimateTokens(packText) : 0), [packText]);

  const copyPack = useCallback(async () => {
    if (!packText) return;
    try {
      await navigator.clipboard.writeText(packText);
      flash(`Context Pack copié ✓ (${packItems.length} fiches, ~${packTokens.toLocaleString("fr-FR")} tokens)`);
    } catch (e) {
      setError(`Copie impossible : ${String(e)}`);
    }
  }, [packText, packItems.length, packTokens, flash]);

  /* ---------- Brain View ---------- */

  const vaultName = useMemo(() => normalize(vault).split("/").pop() || "Vault", [vault]);
  const brainData = useMemo(
    () => buildBrainData(notes, resolveLink, vaultName, prefs.folderStyles),
    [notes, resolveLink, vaultName, prefs.folderStyles],
  );

  // Pour l'autocomplétion [[ : nom + chemin, sans le contenu
  const noteRefs = useMemo(() => notes.map((n) => ({ name: n.name, relPath: n.relPath })), [notes]);

  // La saisie reste fluide : la recherche (et l'allumage 3D) suit avec une priorité basse
  const deferredBrainQuery = useDeferredValue(brainQuery);
  const brainHits = useMemo(() => {
    const terms = parseQuery(deferredBrainQuery);
    // pas d'extrait de ligne : la 3D n'a besoin que des fiches trouvées
    return terms.length ? searchNotes(notes, terms, 5000, { lines: false }) : null;
  }, [notes, deferredBrainQuery]);

  const noteIndexByPath = useMemo(() => new Map(notes.map((n, i) => [n.path, i])), [notes]);
  const brainMatches = useMemo(() => {
    if (!brainHits) return null;
    const out = new Set<number>();
    for (const h of brainHits) {
      const i = noteIndexByPath.get(h.note.path);
      if (i !== undefined) out.add(i);
    }
    return out;
  }, [brainHits, noteIndexByPath]);

  const openFromBrain = useCallback(
    (path: string) => {
      setView("editor");
      void openFile(path, { mode: "preview" });
    },
    [openFile],
  );

  /* ---------- synchronisation temps réel ---------- */

  const [brainActivity, setBrainActivity] = useState<VaultActivity | null>(null);

  const handleVaultChange = useCallback(
    ({ paths, contentOnly }: VaultChange) => {
      setBrainActivity((prev) => ({ id: (prev?.id ?? 0) + 1, paths }));
      if (!contentOnly) void reloadTree();
      void refreshIndex(paths);
      syncWithDisk(paths, contentOnly);
    },
    [reloadTree, refreshIndex, syncWithDisk],
  );

  useVaultWatcher(vault, handleVaultChange);

  // Le dossier "Créer dans" suit la fiche active
  useEffect(() => {
    if (activePath) setSelectedDir(dirname(activePath));
  }, [activePath]);

  /* ---------- raccourcis clavier ---------- */

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();

      const busy = paletteOpen || modal !== null;
      if (key === "k" || key === "p") {
        e.preventDefault(); // Ctrl+P ouvrirait sinon la boîte d'impression
        const wanted: PaletteMode = key === "p" ? "commands" : "notes";
        if (paletteOpen && paletteMode === wanted) setPaletteOpen(false);
        else {
          setPaletteMode(wanted); // la palette est remontée (key) dans le bon mode
          setPaletteOpen(true);
        }
      } else if (key === "n" && !e.shiftKey && !busy) {
        e.preventDefault();
        setModal({ kind: "newFile" });
      } else if (!e.shiftKey && key === "e" && view === "editor" && activeTab && !busy) {
        // Ctrl+E : Lecture ⇄ Aperçu (comme Obsidian)
        e.preventDefault();
        setMode(activeTab.path, activeTab.mode === "read" ? "preview" : "read");
      } else if (e.shiftKey && key === "h" && !busy) {
        e.preventDefault();
        setSearchOpen((o) => !o);
      } else if (e.shiftKey && key === "t" && view === "editor" && !busy) {
        e.preventDefault();
        void reopenClosed().then((ok) => !ok && flash("Aucun onglet fermé à rouvrir"));
      } else if (e.shiftKey && key === "e" && view === "editor" && !busy) {
        e.preventDefault();
        setUiPref("sidebarOpen", !getUiPrefs().sidebarOpen);
      } else if (e.shiftKey && key === "f" && view === "editor" && !busy) {
        e.preventDefault();
        setZen((z) => !z);
      } else if (e.shiftKey && (key === "o" || key === "l") && view === "editor" && !busy) {
        e.preventDefault();
        const panel = key === "o" ? "outline" : "links";
        setUiPref("sidePanel", getUiPrefs().sidePanel === panel ? "none" : panel);
      } else if (e.shiftKey && key === "m" && view === "editor" && activeTab && !busy) {
        e.preventDefault();
        setMode(activeTab.path, activeTab.mode === "preview" ? "edit" : "preview");
      } else if (key === "\\" && view === "editor" && !busy) {
        e.preventDefault();
        toggleSplit();
      } else if (key === "tab" && view === "editor" && tabs.length > 1 && !busy) {
        e.preventDefault();
        const i = tabs.findIndex((t) => samePath(t.path, activePath ?? ""));
        const next = tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length];
        activate(next.path);
      } else if (key === "g" && !paletteOpen && !modal) {
        e.preventDefault();
        setView((v) => (v === "brain" ? "editor" : "brain"));
      } else if ((key === "s" || key === "w") && !paletteOpen && !modal) {
        e.preventDefault();
        if (key === "s") {
          // Ctrl+S enregistre le volet où l'on écrit (gauche ou droite)
          if (rightFocused.current && splitPathRef.current) void saveOf(splitPathRef.current);
          else void save();
        }
        else if (activePath && view === "editor") void closeTab(activePath); // onglet invisible en Brain View
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [save, closeTab, activePath, paletteOpen, paletteMode, modal, view, activeTab, setMode, toggleSplit, tabs, activate, reopenClosed, flash]);

  // Ctrl+Alt+D : note du jour
  const dailyRef = useRef<() => void>(() => undefined);
  dailyRef.current = () => void openDailyNote();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "d") {
        e.preventDefault();
        dailyRef.current();
      } else if (k === "b") {
        e.preventDefault();
        setDbOpen((o) => !o);
      } else if (k === "s") {
        e.preventDefault();
        setSnippetsOpen((o) => !o);
      } else if (k === "m") {
        e.preventDefault();
        setSection((s) => (s === "mail" ? "notes" : "mail"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // F1 : aide des raccourcis · Échap : quitter le mode focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if (e.key === "Escape" && zen && !paletteOpen && !modal && !e.defaultPrevented) {
        // l'autocomplétion ou la recherche CodeMirror ont priorité (elles marquent l'évènement)
        setZen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zen, paletteOpen, modal]);

  // Le mode focus ne concerne que l'écran Fiches
  useEffect(() => {
    if (view !== "editor") setZen(false);
  }, [view]);

  // Alt+← / Alt+→ : fiche précédente / suivante (capturé avant l'éditeur)
  useEffect(() => {
    if (view !== "editor") return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      goHistory(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [view, goHistory]);

  /* ---------- vault ---------- */

  const switchVault = useCallback(
    (path: string) => {
      resetAll();
      setSelectedDir(path);
      setVault(path);
    },
    [resetAll],
  );

  const chooseVault = useCallback(async () => {
    let path: string | null;
    try {
      path = await chooseVaultFolder(); // choisi côté Rust : le dossier devient accessible
    } catch (e) {
      setError(`Choix du dossier impossible : ${String(e)}`);
      return;
    }
    if (!path) return;
    if (!(await confirmDiscardAll())) return;

    localStorage.setItem(STORAGE_KEY, path);
    switchVault(path);
  }, [confirmDiscardAll, switchVault]);

  const resetVault = useCallback(async () => {
    if (!(await confirmDiscardAll())) return;
    localStorage.removeItem(STORAGE_KEY);
    await ensureVaultAccess(DEFAULT_VAULT);
    switchVault(DEFAULT_VAULT);
  }, [confirmDiscardAll, switchVault]);

  /* ---------- création / renommage / suppression ---------- */

  const createFile = async (raw: string): Promise<string | null> => {
    const base = raw.trim().replace(/\.md$/i, "");
    const invalid = validateName(base);
    if (invalid) return invalid;

    const path = joinPath(selectedDir, `${base}.md`);
    try {
      if (await exists(path)) return "Une fiche porte déjà ce nom dans ce dossier.";
      const vaultTpl = template.startsWith(VAULT_TEMPLATE) ? notes.find((n) => n.path === template.slice(VAULT_TEMPLATE.length)) : undefined;
      await writeTextFile(path, vaultTpl ? fillTemplate(vaultTpl.content, base) : renderTemplate(template.startsWith(VAULT_TEMPLATE) ? "blank" : (template as TemplateId), base));
    } catch (e) {
      return String(e);
    }

    setModal(null);
    await reloadTree();
    await openFile(path);
    return null;
  };

  const createFolder = async (raw: string): Promise<string | null> => {
    const name = raw.trim();
    const invalid = validateName(name);
    if (invalid) return invalid;

    const path = joinPath(selectedDir, name);
    try {
      if (await exists(path)) return "Ce dossier existe déjà.";
      await mkdir(path, { recursive: true });
    } catch (e) {
      return String(e);
    }

    setSelectedDir(path);
    await reloadTree();
    return null;
  };

  const renameFile = async (oldPath: string, raw: string): Promise<string | null> => {
    const base = raw.trim().replace(/\.md$/i, "");
    const invalid = validateName(base);
    if (invalid) return invalid;

    const newPath = joinPath(dirname(oldPath), `${base}.md`);
    if (newPath === oldPath) return null;

    try {
      if (!samePath(newPath, oldPath) && (await exists(newPath))) {
        return "Une fiche porte déjà ce nom.";
      }
      await rename(oldPath, newPath);
    } catch (e) {
      return String(e);
    }

    renamePath(oldPath, newPath);
    prefs.remap(oldPath, newPath);
    await updateLinksAfterMove([{ oldPath, newPath }]);
    await reloadTree();
    return null;
  };

  /* ---------- corbeille ---------- */

  const sendToTrash = async (path: string, isDir: boolean) => {
    const prefix = normalize(path).toLowerCase() + "/";
    try {
      await moveToTrash(vault, path, isDir);
    } catch (e) {
      setError(`Mise à la corbeille impossible : ${String(e)}`);
      return false;
    }
    for (const t of tabs) {
      if (samePath(t.path, path) || normalize(t.path).toLowerCase().startsWith(prefix)) dropTab(t.path);
    }
    if (samePath(selectedDir, path) || normalize(selectedDir).toLowerCase().startsWith(prefix)) {
      setSelectedDir(dirname(path));
    }
    prefs.forget(path);
    await reloadTree();
    return true;
  };

  /** Restaure le dernier élément mis à la corbeille (bouton « Annuler » du toast). */
  const undoLastTrash = async (originalRel: string) => {
    const entry = (await listTrash(vault)).find((e) => e.originalRel === originalRel);
    if (!entry) return;
    try {
      await restoreFromTrash(vault, entry);
      flash("Restauré ✓");
      await reloadTree();
    } catch (e) {
      setError(`Restauration impossible : ${String(e)}`);
    }
  };

  const deleteFile = async (path: string) => {
    const tab = tabs.find((t) => samePath(t.path, path));
    if (tab && isDirty(tab)) {
      const ok = await ask(`« ${fileTitle(path)} » a des modifications non enregistrées.\nLa mettre quand même à la corbeille ?`, {
        title: "Mettre à la corbeille",
        kind: "warning",
        okLabel: "Mettre à la corbeille",
        cancelLabel: "Annuler",
      });
      if (!ok) return;
    }
    if (await sendToTrash(path, false)) {
      const rel = relativeTo(vault, path);
      showUndo(`« ${fileTitle(path)} » mise à la corbeille`, () => void undoLastTrash(rel));
    }
  };

  /* ---------- glisser-déposer : déplacer une fiche ou un dossier ---------- */

  /**
   * Réécrit les [[liens]] qui visaient des fiches déplacées ou renommées.
   * `moves` : anciens → nouveaux chemins (fichiers .md ou dossiers).
   */
  const updateLinksAfterMove = async (moves: { oldPath: string; newPath: string }[]) => {
    const movedNotes: MovedNote[] = [];
    for (const { oldPath, newPath } of moves) {
      const oldKey = normalize(oldPath).toLowerCase();
      for (const n of notes) {
        const k = normalize(n.path).toLowerCase();
        let target: string | null = null;
        if (k === oldKey) target = normalize(newPath);
        else if (k.startsWith(oldKey + "/")) target = normalize(newPath) + normalize(n.path).slice(oldKey.length);
        if (!target) continue;
        movedNotes.push({
          oldPath: n.path,
          newRel: relativeTo(vault, target).replace(/\.md$/i, ""),
          oldName: n.name,
          newName: fileTitle(target),
        });
      }
    }
    if (movedNotes.length === 0) return;

    // Noms en double après l'opération → liens par chemin complet pour rester sans ambiguïté
    const movedKeys = new Set(movedNotes.map((m) => normalize(m.oldPath).toLowerCase()));
    const counts = new Map<string, number>();
    for (const n of notes) {
      if (movedKeys.has(normalize(n.path).toLowerCase())) continue;
      counts.set(n.name.toLowerCase(), (counts.get(n.name.toLowerCase()) ?? 0) + 1);
    }
    for (const m of movedNotes) counts.set(m.newName.toLowerCase(), (counts.get(m.newName.toLowerCase()) ?? 0) + 1);
    const ambiguous = new Set([...counts].filter(([, c]) => c > 1).map(([name]) => name));

    const sources = notes.map((n) => {
      const tab = tabs.find((t) => samePath(t.path, n.path));
      return { path: n.path, content: tab && !isDirty(tab) ? tab.content : n.content };
    });
    const rewrites = rewriteLinks(sources, movedNotes, resolveLink, ambiguous);

    let files = 0;
    let links = 0;
    for (const r of rewrites) {
      // Une fiche déplacée a changé de chemin : on écrit au nouvel emplacement
      const moved = movedNotes.find((m) => samePath(m.oldPath, r.path));
      const target = moved ? joinPath(vault, `${moved.newRel}.md`) : r.path;
      const tab = tabs.find((t) => samePath(t.path, target) || samePath(t.path, r.path));
      if (tab && isDirty(tab)) continue; // ne jamais écraser une saisie en cours
      try {
        await writeTextFile(target, r.content);
        files++;
        links += r.count;
      } catch (e) {
        setError(`Mise à jour des liens impossible dans « ${fileTitle(target)} » : ${String(e)}`);
      }
    }
    if (links > 0) flash(`${links} lien${links > 1 ? "s" : ""} mis à jour dans ${files} fiche${files > 1 ? "s" : ""}`);
  };

  const moveEntry = async (srcPath: string, destDir: string) => {
    const src = normalize(srcPath);
    const dest = normalize(destDir);
    const name = src.split("/").pop()!;
    const newPath = joinPath(dest, name);
    if (samePath(dirname(src), dest)) return; // déjà là
    if (samePath(src, dest) || dest.toLowerCase().startsWith(src.toLowerCase() + "/")) {
      setError("Impossible de déplacer un dossier dans lui-même.");
      return;
    }
    if (isProtectedDir(src)) {
      setError("Le dossier racine est protégé : il ne peut pas être déplacé.");
      return;
    }
    try {
      if (await exists(newPath)) {
        setError(`« ${name} » existe déjà dans « ${fileTitle(dest)} ».`);
        return;
      }
      await rename(src, newPath);
    } catch (e) {
      setError(`Déplacement impossible : ${String(e)}`);
      return;
    }

    const prefix = src.toLowerCase() + "/";
    for (const t of tabs) {
      const tp = normalize(t.path);
      if (tp.toLowerCase() === src.toLowerCase()) renamePath(t.path, newPath);
      else if (tp.toLowerCase().startsWith(prefix)) renamePath(t.path, newPath + tp.slice(src.length));
    }
    prefs.remap(src, newPath);
    prefs.setExpanded(dest, true);
    await updateLinksAfterMove([{ oldPath: src, newPath }]);
    await reloadTree();
    flash(`Déplacé dans « ${fileTitle(dest)} »`);
  };

  /* ---------- dossiers : renommer / supprimer (MAIN protégé) ---------- */

  const isProtectedDir = useCallback(
    (path: string) => isProtectedPath(vault, path, brainData.root.folder),
    [vault, brainData.root.folder],
  );

  /** Fiches .md contenues dans un dossier (d'après l'arborescence chargée). */
  const notesInDir = useCallback(
    (dir: string) => {
      const prefix = normalize(dir).toLowerCase() + "/";
      return flattenTree(tree).filter((n) => normalize(n.path).toLowerCase().startsWith(prefix));
    },
    [tree],
  );

  const deleteFolder = async (path: string) => {
    if (isProtectedDir(path)) {
      setError(`« ${fileTitle(path)} » est le dossier racine du vault : il est protégé.`);
      return;
    }
    const inside = notesInDir(path);
    const dirty = tabs.filter((t) => isDirty(t) && inside.some((n) => samePath(n.path, t.path))).length;
    const ok = await ask(
      `Mettre le dossier « ${fileTitle(path)} » à la corbeille ?\n\n` +
        `${inside.length} fiche${inside.length > 1 ? "s" : ""} et tous les sous-dossiers iront dans la corbeille (restaurables pendant ${RETENTION_DAYS} jours).` +
        (dirty ? `\n${dirty} fiche(s) ouverte(s) ont des modifications non enregistrées qui seront perdues.` : ""),
      { title: "Supprimer le dossier", kind: "warning", okLabel: "Mettre à la corbeille", cancelLabel: "Annuler" },
    );
    if (!ok) return;

    if (await sendToTrash(path, true)) {
      const rel = relativeTo(vault, path);
      showUndo(`Dossier « ${fileTitle(path)} » mis à la corbeille`, () => void undoLastTrash(rel));
    }
  };

  const renameFolder = async (oldPath: string, raw: string): Promise<string | null> => {
    if (isProtectedDir(oldPath)) return "Le dossier racine est protégé.";
    const name = raw.trim();
    const invalid = validateName(name);
    if (invalid) return invalid;

    const newPath = joinPath(dirname(oldPath), name);
    if (newPath === normalize(oldPath)) return null;
    try {
      if (!samePath(newPath, oldPath) && (await exists(newPath))) return "Un dossier porte déjà ce nom.";
      await rename(oldPath, newPath);
    } catch (e) {
      return String(e);
    }

    // Les onglets ouverts dans ce dossier suivent le nouveau chemin
    const oldNorm = normalize(oldPath);
    const prefix = oldNorm.toLowerCase() + "/";
    for (const t of tabs) {
      if (normalize(t.path).toLowerCase().startsWith(prefix)) {
        renamePath(t.path, newPath + normalize(t.path).slice(oldNorm.length));
      }
    }
    if (normalize(selectedDir).toLowerCase() === oldNorm.toLowerCase()) setSelectedDir(newPath);
    prefs.remap(oldPath, newPath);
    await updateLinksAfterMove([{ oldPath, newPath }]);
    await reloadTree();
    return null;
  };

  const requestNewFile = (dir: string) => {
    setSelectedDir(dir);
    setModal({ kind: "newFile" });
  };
  const requestNewFolder = (dir: string) => {
    setSelectedDir(dir);
    setModal({ kind: "newFolder" });
  };

  /* ---------- liens internes [[...]] ---------- */

  /** Crée la fiche visée par un lien ("Note" -> racine du vault, "dossier/Note" -> ce dossier). */
  const createNoteFromLink = async (target: string): Promise<string | null> => {
    const segments = target
      .trim()
      .replace(/\\/g, "/")
      .replace(/\.md$/i, "")
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) return "Nom de fiche invalide.";

    for (const s of segments) {
      const invalid = validateName(s);
      if (invalid) return `« ${s} » : ${invalid}`;
    }

    const name = segments[segments.length - 1];
    const dir = segments.length > 1 ? joinPath(vault, segments.slice(0, -1).join("/")) : vault;
    const path = joinPath(dir, `${name}.md`);

    try {
      if (!(await exists(dir))) await mkdir(dir, { recursive: true });
      if (!(await exists(path))) await writeTextFile(path, renderTemplate("blank", name));
    } catch (e) {
      return String(e);
    }

    await reloadTree();
    await openFile(path, { mode: "edit" });
    return null;
  };

  const openLink = useCallback(
    async (target: string) => {
      const path = resolveLink(target);
      if (path) {
        await openFile(path, { mode: "preview" });
        return;
      }

      const ok = await ask(`La fiche « ${target} » n'existe pas encore.\nVoulez-vous la créer ?`, {
        title: "Lien vers une fiche inexistante",
        kind: "info",
        okLabel: "Créer",
        cancelLabel: "Annuler",
      });
      if (!ok) return;

      const err = await createNoteFromLink(target);
      if (err) setError(err);
    },
    // createNoteFromLink est recréée à chaque rendu : on suit ses vraies dépendances
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolveLink, openFile, vault, reloadTree],
  );

  /* ---------- prompt IA ---------- */

  const copyAiPrompt = useCallback(async () => {
    if (!activePath) return;
    try {
      await navigator.clipboard.writeText(buildResumePrompt(toWindowsPath(activePath)));
      flash("Prompt copié ✓");
    } catch (e) {
      setError(`Copie impossible : ${String(e)}`);
    }
  }, [activePath, flash]);

  /* ---------- palette de commandes ---------- */

  const openPalette = (mode: PaletteMode) => {
    setPaletteMode(mode);
    setPaletteOpen(true);
  };

  /* ---------- Aujourd'hui : note du jour, tâches ---------- */

  /** Note du jour : Journal/AAAA-MM-JJ.md, créée avec un petit modèle si besoin. */
  const openDailyNote = async () => {
    const day = isoDay();
    const dir = joinPath(vault, "Journal");
    const path = joinPath(dir, `${day}.md`);
    try {
      if (!(await exists(path))) {
        if (!(await exists(dir))) await mkdir(dir, { recursive: true });
        const title = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        await writeTextFile(path, `---
type: journal
date: ${day}
---
# ${title}

`);
      }
      setView("editor");
      await openFile(path, { mode: "preview" });
    } catch (e) {
      setError(`Note du jour impossible : ${String(e)}`);
    }
  };

  /* ---------- vues base de données ---------- */

  const [dbOpen, setDbOpen] = useState(false);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** « Mes applications » : fenêtre de gestion (focusId = app mise en avant). */
  const [appsModal, setAppsModal] = useState<{ focusId?: string } | null>(null);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const launchApp = (a: WebApp) => void openWebApp(a).catch((e) => setError(`Impossible d'ouvrir « ${a.name} » : ${String(e)}`));

  /** Remplacement dans tout le vault : onglets ouverts modifiés en place, les autres sur le disque. */
  const replaceInVault = async (paths: string[], query: string, replacement: string, opts: SearchOpts) => {
    let total = 0;
    const written: string[] = [];
    for (const path of paths) {
      try {
        const tab = tabs.find((tb) => samePath(tb.path, path));
        const before = tab ? tab.content : await readTextFile(path);
        const { content, count } = replaceInContent(before, query, replacement, opts);
        if (!count) continue;
        if (tab) setContentOf(tab.path, content);
        else {
          await writeTextFile(path, content);
          written.push(path);
        }
        total += count;
      } catch (e) {
        setError(`Remplacement interrompu sur ${fileTitle(path)} : ${String(e)}`);
        break;
      }
    }
    if (written.length) refreshIndex(written);
    flash(`${total} remplacement${total > 1 ? "s" : ""} effectué${total > 1 ? "s" : ""} ✓`);
    return total;
  };

  /** Modifie une propriété : dans l'onglet si la fiche est ouverte (sauvegarde auto), sinon sur le disque. */
  const updateNoteProperty = async (path: string, key: string, value: PropValue | null) => {
    const tab = tabs.find((tb) => samePath(tb.path, path));
    try {
      if (tab) {
        setContentOf(tab.path, updateProperty(tab.content, key, value));
      } else {
        await writeTextFile(path, updateProperty(await readTextFile(path), key, value));
        refreshIndex([path]);
      }
    } catch (e) {
      setError(`Propriété non modifiée : ${String(e)}`);
    }
  };

  /** Ouvre une fiche et place le curseur sur une ligne. */
  const openAt = async (path: string, line: number) => {
    setView("editor");
    setZen(false);
    await openFile(path);
    window.setTimeout(() => leftViewRef.current && jumpToLine(leftViewRef.current, line), 250);
  };

  /** Coche une tâche depuis l'écran Aujourd'hui (fiche ouverte : on l'ouvre plutôt, pour ne rien écraser). */
  const toggleVaultTask = async (task: VaultTask) => {
    if (tabs.some((tb) => samePath(tb.path, task.path))) {
      void openAt(task.path, task.line);
      return;
    }
    try {
      const next = toggleTaskAtLine(await readTextFile(task.path), task.line);
      if (next === null) return flash("Tâche introuvable : la fiche a changé");
      await writeTextFile(task.path, next);
      refreshIndex([task.path]);
      flash("Tâche cochée ✓");
    } catch (e) {
      setError(`Impossible de cocher la tâche : ${String(e)}`);
    }
  };

  const jumpToHeading = (line: number) => {
    setView("editor");
    setZen(false);
    window.setTimeout(() => leftViewRef.current && jumpToLine(leftViewRef.current, line), 30);
  };

  const revealFolder = (rel: string) => {
    setZen(false);
    revealInTree(rel ? joinPath(vault, rel) : vault, true);
  };

  const closeOtherTabs = async (keep: string) => {
    for (const t of tabs) if (!samePath(t.path, keep)) await closeTab(t.path);
  };
  const closeAllTabs = async () => {
    for (const t of tabs) await closeTab(t.path);
  };

  const buildCommands = (): PaletteCommand[] => {
    const cur = activeTab?.path ?? null;
    const noNote = !cur;
    const pinnedNow = cur ? prefs.pinned.some((x) => samePath(x, cur)) : false;
    const packedNow = cur ? packed.has(cur.toLowerCase()) : false;
    const edit = (run: () => void) => () => {
      setView("editor");
      run();
    };
    const cmds: PaletteCommand[] = [
      // Fiche
      { id: "new", group: "Fiche", icon: "✚", label: "Nouvelle fiche", shortcut: "Ctrl N", keywords: "créer note", run: () => setModal({ kind: "newFile" }) },
      { id: "newdir", group: "Fiche", icon: "🗀", label: "Nouveau dossier", keywords: "créer", run: () => setModal({ kind: "newFolder" }) },
      { id: "save", group: "Fiche", icon: "💾", label: "Enregistrer", shortcut: "Ctrl S", disabled: !activeTab || !isDirty(activeTab), run: () => void save() },
      { id: "rename", group: "Fiche", icon: "✎", label: "Renommer la fiche", disabled: noNote, run: () => cur && setModal({ kind: "rename", path: cur }) },
      { id: "pin", group: "Fiche", icon: "📌", label: pinnedNow ? "Désépingler la fiche" : "Épingler la fiche", disabled: noNote, run: () => cur && prefs.togglePin(cur) },
      {
        id: "mode",
        group: "Fiche",
        icon: "⇄",
        label: "Basculer Aperçu / Markdown",
        shortcut: "Ctrl Maj M",
        disabled: noNote,
        run: () => activeTab && setMode(activeTab.path, activeTab.mode === "preview" ? "edit" : "preview"),
      },
      {
        id: "copylink",
        group: "Fiche",
        icon: "⧉",
        label: "Copier le [[lien]] de la fiche",
        disabled: noNote,
        run: () =>
          cur &&
          void navigator.clipboard
            .writeText(`[[${fileTitle(cur)}]]`)
            .then(() => flash("Lien copié ✓"))
            .catch((e) => setError(`Copie impossible : ${String(e)}`)),
      },
      { id: "ai", group: "Fiche", icon: "✨", label: "Copier le prompt « Nouvelle session IA »", disabled: noNote, run: () => void copyAiPrompt() },
      {
        id: "pack",
        group: "Fiche",
        icon: "📦",
        label: packedNow ? "Retirer la fiche du Context Pack" : "Ajouter la fiche au Context Pack",
        disabled: noNote,
        run: () => cur && setPackedPaths([cur], !packedNow),
      },
      { id: "trash", group: "Fiche", icon: "🗑", label: "Mettre la fiche à la corbeille", disabled: noNote, run: () => cur && void deleteFile(cur) },
      // Navigation
      { id: "search", group: "Navigation", icon: "⌕", label: "Rechercher une fiche", shortcut: "Ctrl K", run: () => window.setTimeout(() => openPalette("notes"), 0) },
      { id: "heading", group: "Navigation", icon: "§", label: "Aller à un titre de la fiche", shortcut: "@", disabled: noNote, run: () => window.setTimeout(() => openPalette("headings"), 0) },
      { id: "back", group: "Navigation", icon: "‹", label: "Fiche précédente", shortcut: "Alt ←", disabled: !canBack, run: edit(() => goHistory(-1)) },
      { id: "fwd", group: "Navigation", icon: "›", label: "Fiche suivante", shortcut: "Alt →", disabled: !canForward, run: edit(() => goHistory(1)) },
      { id: "close", group: "Navigation", icon: "✕", label: "Fermer l'onglet", shortcut: "Ctrl W", disabled: noNote, run: () => cur && void closeTab(cur) },
      { id: "closeothers", group: "Navigation", icon: "⊟", label: "Fermer les autres onglets", disabled: tabs.length < 2 || noNote, run: () => cur && void closeOtherTabs(cur) },
      { id: "split", group: "Navigation", icon: "◫", label: splitPath ? "Fermer le volet droit" : "Éditeur côte à côte", shortcut: "Ctrl \\", run: edit(toggleSplit) },
      { id: "reveal", group: "Navigation", icon: "⌖", label: "Montrer la fiche dans l'arborescence", disabled: noNote, run: edit(() => cur && revealInTree(cur, false)) },
      { id: "brain", group: "Navigation", icon: "🧠", label: view === "brain" ? "Aller aux Fiches" : "Ouvrir la 3D View", shortcut: "Ctrl G", run: () => setView((v) => (v === "brain" ? "editor" : "brain")) },
      // Affichage
      { id: "zen", group: "Affichage", icon: "◎", label: zen ? "Quitter le mode focus" : "Mode focus (zen)", shortcut: "Ctrl Maj F", keywords: "zen concentration", run: edit(() => setZen((z) => !z)) },
      {
        id: "outline",
        group: "Affichage",
        icon: "☰",
        label: uiPrefs.sidePanel === "outline" ? "Masquer le plan" : "Afficher le plan de la fiche",
        shortcut: "Ctrl Maj O",
        keywords: "table des matières sommaire",
        run: edit(() => setUiPref("sidePanel", uiPrefs.sidePanel === "outline" ? "none" : "outline")),
      },
      {
        id: "links",
        group: "Affichage",
        icon: "🔗",
        label: uiPrefs.sidePanel === "links" ? "Masquer les liens" : "Afficher les liens et le mini-graphe",
        shortcut: "Ctrl Maj L",
        keywords: "backlinks rétroliens",
        run: edit(() => setUiPref("sidePanel", uiPrefs.sidePanel === "links" ? "none" : "links")),
      },
      { id: "update", group: "App", icon: "⬆", label: "Rechercher les mises à jour", keywords: "update version installer", run: () => void checkForUpdates(true) },
      { id: "tray", group: "App", icon: "◔", label: uiPrefs.closeToTray ? "Fermer la fenêtre quitte l'app (au lieu de la ranger)" : "Fermer la fenêtre range l'app près de l'horloge", keywords: "tray notification arrière-plan quitter", run: () => setUiPref("closeToTray", !uiPrefs.closeToTray) },
      { id: "capture", group: "App", icon: "✎", label: "Capture rapide (Ctrl+Alt+N, partout)", keywords: "inbox idée", run: () => void invoke("open_capture").catch(() => undefined) },
      { id: "backup", group: "Vault", icon: "🗄", label: "Sauvegarder le vault maintenant", keywords: "backup zip copie sécurité", run: backupNow },
      { id: "backups", group: "Vault", icon: "📂", label: "Ouvrir le dossier des sauvegardes", keywords: "backup zip", run: () => void invoke("open_backups", { vault }).catch((e) => setError(String(e))) },
      { id: "integrations", group: "App", icon: "⚡", label: "Intégrations : connecter Claude à mon vault (MCP)", keywords: "mcp claude drive integration", run: () => setIntegrationsOpen(true) },
      { id: "webapps", group: "App", icon: "▣", label: "Mes applications (Gmail, Notion, Agenda… n'importe quel site)", keywords: "integration apps site web gmail", run: () => setAppsModal({}) },
      ...uiPrefs.webApps.map((a) => ({ id: `webapp-${a.id}`, group: "App", icon: "↗", label: `Ouvrir ${a.name}`, keywords: a.url, run: () => launchApp(a) })),
      { id: "search-all", group: "Vault", icon: "⌕", label: "Rechercher / remplacer dans tout le vault", shortcut: "Ctrl Maj H", keywords: "plein texte grep remplacer", run: () => setSearchOpen(true) },
      { id: "snippets", group: "Vault", icon: "⌗", label: "Bibliothèque de snippets (blocs de code)", shortcut: "Ctrl Alt S", keywords: "code luau copier", run: () => setSnippetsOpen(true) },
      { id: "triage", group: "Vault", icon: "⚡", label: "Trier l'Inbox (une idée à la fois)", keywords: "inbox idées ranger trier capture", run: () => setTriageOpen(true) },
      { id: "mails", group: "Vault", icon: "✉", label: "Mails : boîte de réception Gmail", shortcut: "Ctrl Alt M", keywords: "gmail mail email courrier inbox messagerie", run: () => setSection("mail") },
      { id: "database", group: "Vault", icon: "▦", label: "Vue tableau / Kanban du dossier", shortcut: "Ctrl Alt B", keywords: "base de données notion propriétés status table", run: () => setDbOpen(true) },
      { id: "daily", group: "Fiche", icon: "📅", label: "Note du jour", shortcut: "Ctrl Alt D", keywords: "journal aujourd'hui daily", run: () => void openDailyNote() },
      { id: "reopen", group: "Fiche", icon: "↺", label: "Rouvrir le dernier onglet fermé", shortcut: "Ctrl Maj T", run: () => void reopenClosed() },
      { id: "sidebar", group: "Affichage", icon: "◧", label: uiPrefs.sidebarOpen ? "Masquer la barre des fichiers" : "Afficher la barre des fichiers", shortcut: "Ctrl Maj E", keywords: "sidebar explorateur arbre", run: () => setUiPref("sidebarOpen", !uiPrefs.sidebarOpen) },
      { id: "eco", group: "App", icon: "🔋", label: uiPrefs.ecoFx ? "Quitter le mode économie (réactiver animations et flous)" : "Mode économie : couper animations et flous", keywords: "batterie énergie consommation performance lent processeur gpu", run: () => setUiPref("ecoFx", !uiPrefs.ecoFx) },
      { id: "autosave", group: "Fiche", icon: "💾", label: uiPrefs.autoSave ? "Désactiver la sauvegarde automatique" : "Activer la sauvegarde automatique", keywords: "enregistrer auto", run: () => setUiPref("autoSave", !uiPrefs.autoSave) },
      { id: "toolbar", group: "Affichage", icon: "B", label: uiPrefs.toolbar ? "Masquer la barre de mise en forme" : "Afficher la barre de mise en forme", run: () => setUiPref("toolbar", !uiPrefs.toolbar) },
      ...READING_WIDTHS.map((w) => ({
        id: `width-${w.id}`,
        group: "Affichage",
        icon: "↔",
        label: `Largeur de lecture : ${w.label}${uiPrefs.readingWidth === w.id ? " ✓" : ""}`,
        run: () => setUiPref("readingWidth", w.id),
      })),
      { id: "intro", group: "Affichage", icon: "✦", label: uiPrefs.intro ? "Désactiver l'animation d'ouverture" : "Activer l'animation d'ouverture", keywords: "intro accueil splash", run: () => setUiPref("intro", !uiPrefs.intro) },
      { id: "help", group: "Affichage", icon: "?", label: "Raccourcis clavier", shortcut: "F1", keywords: "aide", run: () => setShortcutsOpen(true) },
      // Thèmes
      { id: "theme-next", group: "Thèmes", icon: "🎨", label: "Thème suivant", run: () => flash(`Thème ${cycleUiTheme().name}`) },
      ...UI_THEMES.map((t) => ({ id: `theme-${t.id}`, group: "Thèmes", icon: "◐", label: `Thème : ${t.name}`, keywords: t.style ?? "classique", run: () => setUiTheme(t.id) })),
      // Vault
      { id: "vault", group: "Vault", icon: "🗁", label: "Changer de dossier de vault", run: () => void chooseVault() },
      { id: "trashopen", group: "Vault", icon: "♻", label: "Ouvrir la corbeille", run: () => setTrashOpen(true) },
      { id: "collapse", group: "Vault", icon: "⇤", label: "Replier tous les dossiers", run: () => prefs.collapseAll(allDirs) },
      { id: "packmode", group: "Vault", icon: "📦", label: packMode ? "Quitter le mode Context Pack" : "Mode Context Pack (cocher des fiches)", run: edit(() => setPackMode((m) => !m)) },
      { id: "packcopy", group: "Vault", icon: "⧉", label: "Copier le Context Pack", disabled: packItems.length === 0, run: () => void copyPack() },
    ];
    return cmds;
  };

  const paletteHeadings = useMemo(
    () => (paletteOpen && activeTab ? parseHeadings(activeTab.content) : []),
    [paletteOpen, activeTab],
  );

  /* ---------- barre latérale : handlers stables (elle n'est re-rendue que si ses données changent) ---------- */

  const sidebarFns = useStableHandlers({
    openNote: (p: string) => void openFile(p),
    selectDir: (p: string) => setSelectedDir(p),
    rename: (p: string) => setModal({ kind: "rename", path: p }),
    remove: (p: string) => void deleteFile(p),
    newFileIn: (dir: string) => requestNewFile(dir),
    newFolderIn: (dir: string) => requestNewFolder(dir),
    renameDir: (p: string) => setModal({ kind: "renameFolder", path: p }),
    removeDir: (p: string) => void deleteFolder(p),
    move: (src: string, dest: string) => void moveEntry(src, dest),
    openRight: (p: string) => void openRight(p),
    collapseAll: () => prefs.collapseAll(allDirs),
    togglePackMode: () => setPackMode((m) => !m),
    copyPack: () => void copyPack(),
    clearPack: () => setPacked(new Map()),
    openTrash: () => setTrashOpen(true),
    selectRoot: () => setSelectedDir(vault),
    chooseVault: () => void chooseVault(),
    resetVault: () => void resetVault(),
    newFile: () => setModal({ kind: "newFile" }),
    newFolder: () => setModal({ kind: "newFolder" }),
    openSearch: () => openPalette("notes"),
  });

  const folderStyleOf = useCallback((p: string) => prefs.folderStyles[relativeTo(vault, p)], [prefs.folderStyles, vault]);
  const isPinnedPath = useCallback((p: string) => prefs.pinned.some((x) => samePath(x, p)), [prefs.pinned]);
  const isPackedPath = useCallback((p: string) => packed.has(p.toLowerCase()), [packed]);

  const treeHandlers = useMemo(
    () => ({
      selected: activePath,
      selectedDir,
      onSelect: sidebarFns.openNote,
      onSelectDir: sidebarFns.selectDir,
      onRename: sidebarFns.rename,
      onDelete: sidebarFns.remove,
      onNewFileIn: sidebarFns.newFileIn,
      onNewFolderIn: sidebarFns.newFolderIn,
      onRenameDir: sidebarFns.renameDir,
      onDeleteDir: sidebarFns.removeDir,
      isProtected: isProtectedDir,
      isExpanded: prefs.isExpanded,
      setExpanded: prefs.setExpanded,
      folderStyle: folderStyleOf,
      setFolderStyle: prefs.setFolderStyle,
      onMove: sidebarFns.move,
      isPinned: isPinnedPath,
      onTogglePin: prefs.togglePin,
      highlighted: revealPath,
      onOpenRight: sidebarFns.openRight,
      packMode,
      isPacked: isPackedPath,
      setPacked: setPackedPaths,
    }),
    [
      activePath,
      selectedDir,
      sidebarFns,
      isProtectedDir,
      prefs.isExpanded,
      prefs.setExpanded,
      folderStyleOf,
      prefs.setFolderStyle,
      isPinnedPath,
      prefs.togglePin,
      revealPath,
      packMode,
      isPackedPath,
      setPackedPaths,
    ],
  );

  /* ---------- affichage ---------- */

  const tabItems = useMemo<TabItem[]>(
    () =>
      tabs.map((t) => ({
        path: t.path,
        title: fileTitle(t.path),
        subtitle: relativeTo(vault, t.path),
        dirty: isDirty(t),
        conflict: t.conflict !== null,
      })),
    [tabs, vault],
  );

  const openPaths = useMemo(() => tabs.map((t) => t.path), [tabs]);
  const splitTab = splitPath ? tabs.find((t) => samePath(t.path, splitPath)) : undefined;
  // Statut Discord : ce que l'on fait en ce moment (si activé dans Intégrations)
  useDiscordPresence(view, view === "editor" && activeTab ? fileTitle(activeTab.path) : null);

  const selectedDirLabel =
    selectedDir === vault || !selectedDir.startsWith(vault + "/")
      ? "racine"
      : selectedDir.slice(vault.length + 1);

  const renameTarget = modal?.kind === "rename" ? modal.path : null;
  const renameFolderTarget = modal?.kind === "renameFolder" ? modal.path : null;

  const sectionButton = (target: Section, label: ReactNode) => (
    <button
      onClick={() => {
        setSection(target);
        // L'onglet Notes montre toujours l'arborescence
        if (target === "notes") {
          setView("editor");
          if (!uiPrefs.sidebarOpen) setUiPref("sidebarOpen", true);
        }
      }}
      className={`relative z-10 w-28 rounded-md py-1 text-xs transition-colors duration-200 ${
        section === target ? "text-white" : "text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {label}
    </button>
  );

  /* Barre du haut : Accueil + apps épinglées (Vault, Mails, apps ajoutées, raccourcis du dock).
     L'app ouverte garde son onglet le temps d'y être, même si elle n'est pas épinglée. */
  type TopTab = { key: string; label: ReactNode; section?: Section; run?: () => void; title?: string };
  const sectionTab = (target: Section): TopTab =>
    target === "home"
      ? { key: "home", label: "🏠 Accueil", section: "home" }
      : target === "notes"
        ? { key: "vault", label: "🗂 Vault", section: "notes" }
        : target === "games"
          ? { key: "games", label: "🎮 Jeux", section: "games" }
          : { key: "mail", label: mailUnread > 0 ? `✉ Mails · ${mailUnread > 99 ? "99+" : mailUnread}` : "✉ Mails", section: "mail" };
  const topTabs: TopTab[] = [sectionTab("home")];
  for (const id of uiPrefs.pinnedApps) {
    if (id === "vault") topTabs.push(sectionTab("notes"));
    else if (id === "mail") topTabs.push(sectionTab("mail"));
    else if (id === "games") topTabs.push(sectionTab("games"));
    else if (id.startsWith("web:")) {
      const a = uiPrefs.webApps.find((w) => `web:${w.id}` === id);
      if (a) topTabs.push({ key: id, label: <><AppIcon app={a} size={14} /> <span className="truncate">{a.name}</span></>, run: () => launchApp(a), title: `Ouvrir ${a.name}` });
    } else if (id.startsWith("dock:")) {
      const d = uiPrefs.dock.find((x) => `dock:${x.id}` === id);
      if (d) topTabs.push({ key: id, label: <><DockIcon it={d} /> <span className="truncate">{d.name}</span></>, run: () => void openDockItem(d).catch(() => undefined), title: `Ouvrir ${d.name}` });
    }
  }
  if (!topTabs.some((t) => t.section === section)) topTabs.push(sectionTab(section));
  const pillIndex = topTabs.findIndex((t) => t.section === section);

  return (
    <div className="ui-app relative flex h-screen flex-col text-zinc-200">
      <TitleBar
        context={view === "editor" && activeTab ? fileTitle(activeTab.path) : (vault.split("/").filter(Boolean).pop() ?? "")}
        autoHide={(immersive && view === "brain") || (zen && view === "editor")}
      />
      {!(immersive && view === "brain") && !(zen && view === "editor") && (
      <header className="ui-panel fx-topbar flex h-11 shrink-0 items-center gap-4 border-b border-zinc-800 px-3">
        <div className="relative flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
          {/* pastille qui glisse sous l'onglet actif */}
          {pillIndex >= 0 && (
            <span
              className="absolute top-0.5 bottom-0.5 left-0.5 w-28 rounded-md bg-gradient-to-r from-[var(--accent)]/70 to-[var(--accent2)]/60 shadow-[0_0_14px_var(--accent)] transition-transform duration-300 ease-out"
              style={{ transform: `translateX(${pillIndex * 7}rem)` }}
            />
          )}
          {topTabs.map((t) =>
            t.section ? (
              <span key={t.key} className="contents">
                {sectionButton(t.section, t.label)}
              </span>
            ) : (
              <button
                key={t.key}
                onClick={t.run}
                title={t.title}
                className="fx-toptab-app relative z-10 flex w-28 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors duration-200 hover:text-zinc-200"
              >
                {t.label}
              </button>
            ),
          )}
        </div>

        {section === "notes" && (
          <div className="fx-subswitch" title="Ctrl+G">
            <button className={notesView === "dashboard" ? "is-on" : ""} onClick={() => setView("dashboard")} title="Accueil du vault : récentes, tâches, Inbox, activité">
              Accueil
            </button>
            <button className={notesView === "editor" ? "is-on" : ""} onClick={() => setView("editor")}>
              Fiches
            </button>
            <button className={notesView === "brain" ? "is-on" : ""} onClick={() => setView("brain")}>
              3D View
            </button>
            <button className={notesView === "canvas" ? "is-on" : ""} onClick={() => setView("canvas")} title="Tableau blanc">
              Tableau
            </button>
          </div>
        )}

        {view === "brain" && (
          <>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-zinc-100">3D View</p>
              <p className="text-[10px] text-zinc-500">
                {brainData.notes.length} notes · {brainData.wikiLinks.length} liens
                {indexing && " · indexation…"}
              </p>
            </div>
            <BrainSearchBox
              onQuery={setBrainQuery}
              count={brainHits ? brainHits.length : null}
              onEnter={() => brainHits?.[0] && openFromBrain(brainHits[0].note.path)}
            />
          </>
        )}

        {view === "editor" && (
          <button onClick={() => openPalette("notes")} className="fx-top-search" title="Rechercher une fiche (Ctrl+K) · commandes (Ctrl+P)">
            <span className="opacity-70">⌕</span>
            <span className="flex-1 text-left">Rechercher une fiche… (Ctrl+P pour les actions)</span>
            <kbd className="fx-kbd">Ctrl K</kbd>
          </button>
        )}

        <div className="flex-1" />

        <ThemePickerButton />

        {view === "brain" && (
          <button
            onClick={() => setImmersive(true)}
            title="Mode immersif : uniquement la 3D, sans aucun menu (touche F · Échap pour quitter)"
            className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 transition hover:bg-zinc-800"
          >
            ⛶ Immersif
          </button>
        )}

        {view === "brain" && (
          <button
            onClick={() => setViewPanelOpen((o) => !o)}
            className={`rounded-full border px-3 py-1 text-xs transition ${
              viewPanelOpen
                ? "border-[var(--accent)]/60 bg-[var(--accent)]/15 text-white"
                : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            ⚙ View
          </button>
        )}
      </header>
      )}

      {canvasMounted && (
        <div className={view === "canvas" ? "flex min-h-0 flex-1" : "hidden"}>
          <ErrorBoundary label="le tableau blanc">
            <Suspense fallback={null}>
              <BoardView vault={vault} notes={notes} active={view === "canvas"} onOpenNote={(p) => void openFile(p)} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {gamesMounted && (
        <div className={view === "games" ? "flex min-h-0 flex-1" : "hidden"}>
          <ErrorBoundary label="les jeux">
            <Suspense fallback={null}>
              <GamesView active={view === "games"} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {mailMounted && (
        <div className={view === "mail" ? "flex min-h-0 flex-1" : "hidden"}>
          <ErrorBoundary label="les mails">
            <Suspense fallback={null}>
              <MailView
                vault={vault}
                active={view === "mail"}
                onUnread={setMailUnread}
                onOpenNote={(p) => {
                  setSection("notes");
                  setView("editor");
                  void openFile(p);
                }}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {brainMounted && (
        <div ref={brainWrapRef} className={view === "brain" ? "min-h-0 flex-1" : "hidden"}>
          <Freeze active={view === "brain"}>
          <ErrorBoundary label="la 3D View">
          <Suspense fallback={<div className="grid h-full place-items-center text-sm text-zinc-500">Chargement de la 3D View…</div>}>
          <BrainView
            data={brainData}
            matches={brainMatches}
            running={view === "brain"}
            viewPanelOpen={viewPanelOpen}
            immersive={immersive}
            onExitImmersive={() => setImmersive(false)}
            onCloseViewPanel={() => setViewPanelOpen(false)}
            onOpenNote={openFromBrain}
            activity={brainActivity}
            vault={vault}
            onCreateFile={requestNewFile}
            onCreateFolder={requestNewFolder}
            onRenameNote={(path) => setModal({ kind: "rename", path })}
            onDeleteNote={(path) => void deleteFile(path)}
            onRenameFolder={(path) =>
              isProtectedDir(path)
                ? setError("Le dossier racine est protégé : il ne peut pas être renommé.")
                : setModal({ kind: "renameFolder", path })
            }
            onDeleteFolder={(path) => void deleteFolder(path)}
            folderStyles={prefs.folderStyles}
            onSetFolderStyle={prefs.setFolderStyle}
            onReveal={revealInTree}
            pinned={prefs.pinned}
            searchTop={brainHits?.[0]?.note.path ?? null}
          />
          </Suspense>
          </ErrorBoundary>
          </Freeze>
        </div>
      )}

      <div ref={editorWrapRef} className={view === "editor" || view === "home" || view === "apps" ? `fx-shell relative flex min-h-0 flex-1 ${zen ? "is-zen" : ""}` : "hidden"}>
      <Freeze active={view === "editor" || view === "home" || view === "apps"}>
      {/* fond des thèmes Glass / Liquid / Color (invisible avec les thèmes classiques) */}
      <div className="ui-backdrop" aria-hidden>
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
        <span className="ui-backdrop-grain" />
        <span className="ui-fx ui-fx-a" />
        <span className="ui-fx ui-fx-b" />
        <ThemeFx />
      </div>
      {!zen && (
        <ToolRail
          apps={uiPrefs.webApps}
          onOpenApp={launchApp}
          onManageApps={(focusId) => setAppsModal({ focusId })}
          top={view === "apps" ? [
            /* Accueil : seulement ce qui concerne les apps (les outils du Vault restent dans le Vault) */
            { id: "home", icon: "home", label: "Accueil", hint: "Accueil : tes apps", active: true, run: () => setSection("home") },
            { id: "vault", icon: "folders", label: "Vault", hint: "Entrer dans le Vault", run: () => setView("dashboard") },
            { id: "mail", icon: "mail", label: "Mails", hint: "Tes boîtes Gmail réunies (Ctrl+Alt+M)", run: () => setSection("mail") },
          ] : [
            { id: "home", icon: "home", label: "Accueil", hint: "Accueil : tes apps", run: () => setSection("home") },
            { id: "new", icon: "filePlus", label: "Nouvelle", hint: "Nouvelle fiche (Ctrl+N)", run: () => setModal({ kind: "newFile" }) },
            { id: "daily", icon: "calendar", label: "Journal", hint: "Note du jour (Ctrl+Alt+D)", run: () => {
              setSection("notes");
              void openDailyNote();
            } },
            { id: "capture", icon: "lightbulb", label: "Idée", hint: "Capture rapide vers l'Inbox — aussi partout dans Windows avec Ctrl+Alt+N", run: () => void invoke("open_capture").catch(() => undefined) },
            { id: "search", icon: "search", label: "Chercher", hint: "Rechercher / remplacer dans tout le vault (Ctrl+Maj+H)", active: searchOpen, run: () => setSearchOpen(true) },
            { id: "db", icon: "table", label: "Tableau", hint: "Vue tableau / Kanban du dossier (Ctrl+Alt+B)", active: dbOpen, run: () => setDbOpen(true) },
            { id: "snippets", icon: "code", label: "Code", hint: "Bibliothèque de snippets (Ctrl+Alt+S)", active: snippetsOpen, run: () => setSnippetsOpen(true) },
          ]}
          bottom={[
            { id: "integrations", icon: "plug", label: "Intégrations", hint: "Intégrations : connecter Claude à ton vault (MCP), Mes applications", active: integrationsOpen, run: () => setIntegrationsOpen(true) },
            { id: "update", icon: "download", label: "Mise à jour", hint: "Rechercher une nouvelle version de Second Brain", run: () => void checkForUpdates(true) },
            ...(view === "apps" ? [] : [{ id: "backup", icon: "archive" as const, label: "Sauver", hint: "Sauvegarder le vault maintenant (une archive par jour, 7 jours)", run: backupNow }]),
            { id: "help", icon: "help", label: "Aide", hint: "Tous les raccourcis clavier (F1)", run: () => setShortcutsOpen(true) },
          ]}
        />
      )}
      {!zen && uiPrefs.sidebarOpen && !shellHome && (
      <Sidebar
        vault={vault}
        isDefaultVault={!DEFAULT_VAULT || samePath(vault, DEFAULT_VAULT)}
        tree={tree}
        hasError={error !== null}
        selectedDirLabel={selectedDirLabel}
        treeHandlers={treeHandlers}
        onCollapseAll={sidebarFns.collapseAll}
        revealPath={revealPath}
        visible={view === "editor"}
        packMode={packMode}
        onTogglePackMode={sidebarFns.togglePackMode}
        packCount={packItems.length}
        packTokens={packTokens}
        onCopyPack={sidebarFns.copyPack}
        onClearPack={sidebarFns.clearPack}
        pinned={prefs.pinned}
        recent={prefs.recent}
        onOpenNote={sidebarFns.openNote}
        trashCount={trashCount}
        onOpenTrash={sidebarFns.openTrash}
        onSelectRoot={sidebarFns.selectRoot}
        onChooseVault={sidebarFns.chooseVault}
        onResetVault={sidebarFns.resetVault}
        onNewFile={sidebarFns.newFile}
        onNewFolder={sidebarFns.newFolder}
        onOpenSearch={sidebarFns.openSearch}
      />
      )}

      <main className="relative z-[1] flex min-w-0 flex-1 flex-col">
        {error && (
          <div className="flex shrink-0 items-start justify-between gap-4 bg-red-900/90 px-4 py-2 text-sm text-red-100">
            <span className="break-all">{error}</span>
            <button onClick={() => setError(null)} className="shrink-0 underline">
              Fermer
            </button>
          </div>
        )}

        {tabs.length > 0 && !zen && !shellHome && (
          <TabBar
            tabs={tabItems}
            activePath={activePath}
            onSelect={activate}
            onClose={(p) => void closeTab(p)}
            onMove={moveTab}
            onCloseOthers={(p) => void closeOtherTabs(p)}
            onCloseAll={() => void closeAllTabs()}
            onOpenRight={(p) => void openRight(p)}
            onReveal={(p) => revealInTree(p, false)}
            isPinned={(p) => prefs.pinned.some((x) => samePath(x, p))}
            onTogglePin={prefs.togglePin}
            onNew={() => setModal({ kind: "newFile" })}
          />
        )}

        {activeTab && !shellHome && (
          <ConflictBanner
            conflict={activeTab.conflict}
            onLoadDisk={() => loadDisk(activeTab.path)}
            onKeepMine={() => keepMine(activeTab.path)}
            onRecreate={() => void recreate(activeTab.path)}
            onDiscard={() => dropTab(activeTab.path)}
          />
        )}

        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1" onFocusCapture={() => (rightFocused.current = false)}>
          {activeTab && !shellHome ? (
            <ErrorBoundary label="l'éditeur" resetKey={activeTab.path}>
            <Suspense fallback={editorFallback}>
            <Editor
              key={activeTab.path}
              path={activeTab.path}
              relativePath={relativeTo(vault, activeTab.path)}
              content={activeTab.content}
              dirty={isDirty(activeTab)}
              mode={activeTab.mode}
              zen={zen}
              onToggleZen={() => setZen((z) => !z)}
              onViewReady={(v) => (leftViewRef.current = v)}
              onRevealFolder={revealFolder}
              vaultName={vaultName}
              onModeChange={(m) => setMode(activeTab.path, m)}
              onChange={setContent}
              onSave={() => void save()}
              onNewAiSession={() => void copyAiPrompt()}
              resolveLink={resolveLink}
              onOpenLink={(t, mods) => {
                // Ctrl+clic : volet de droite · Ctrl+Maj+clic : onglet en arrière-plan
                const p = mods?.ctrl ? resolveLink(t) : null;
                if (p && mods?.shift) void openFile(p, { mode: "preview", activate: false }).then(() => flash(`« ${t} » ouverte en arrière-plan`));
                else if (p) void openRight(p);
                else void openLink(t);
              }}
              notes={noteRefs}
              brainData={brainData}
              onOpenPath={(p) => void openFile(p, { mode: "preview" })}
              previewOf={previewOf}
              canBack={canBack}
              canForward={canForward}
              onBack={() => goHistory(-1)}
              onForward={() => goHistory(1)}
              splitActive={splitPath !== null}
              onToggleSplit={toggleSplit}
            />
            </Suspense>
            </ErrorBoundary>
          ) : !shellHome ? (
            <NotesEmpty
              recent={prefs.recent
                .map((p) => notes.find((n) => samePath(n.path, p)))
                .filter((n): n is NonNullable<typeof n> => !!n)
                .slice(0, 8)}
              onOpen={(p) => void openFile(p)}
              onNew={() => setModal({ kind: "newFile" })}
              onDaily={() => void openDailyNote()}
              onSearch={() => openPalette("notes")}
            />
          ) : view === "apps" ? (
            <AppsLauncher
              vaultName={vaultName}
              noteCount={notes.length}
              linkCount={brainData.wikiLinks.length}
              onVault={() => setView("dashboard")}
              onMail={() => setSection("mail")}
              onGames={() => setSection("games")}
              onOpenApp={launchApp}
              onManageApps={(focusId) => setAppsModal({ focusId })}
            />
          ) : (
            <WelcomeScreen
              vaultName={vaultName}
              vault={vault}
              notes={notes}
              pinned={prefs.pinned}
              recent={prefs.recent}
              linkCount={brainData.wikiLinks.length}
              indexing={indexing}
              hasError={error !== null}
              onOpen={(p) => {
                setSection("notes");
                void openFile(p);
              }}
              onNewNote={() => {
                setSection("notes");
                setModal({ kind: "newFile" });
              }}
              onSearch={() => openPalette("notes")}
              onCommands={() => openPalette("commands")}
              onBrain={() => setView("brain")}
              onShortcuts={() => setShortcutsOpen(true)}
              onDailyNote={() => {
                setSection("notes");
                void openDailyNote();
              }}
              onToggleTask={(tk) => void toggleVaultTask(tk)}
              onMail={() => setSection("mail")}
              onTriage={() => setTriageOpen(true)}
              onOpenAt={(path, line) => {
                setSection("notes");
                void openAt(path, line);
              }}
              onSearchVault={() => setSearchOpen(true)}
              onDatabase={() => setDbOpen(true)}
              onSnippets={() => setSnippetsOpen(true)}
            />
          )}
          </div>
          {splitTab && !zen && !shellHome && (
            <div
              className="anim-panel-right min-w-0 flex-1 border-l border-zinc-800"
              onFocusCapture={() => (rightFocused.current = true)}
            >
              <ErrorBoundary label="le volet de droite" resetKey={splitTab.path}>
              <Suspense fallback={editorFallback}>
              <Editor
                key={`right:${splitTab.path}`}
                path={splitTab.path}
                relativePath={relativeTo(vault, splitTab.path)}
                content={splitTab.content}
                dirty={isDirty(splitTab)}
                mode={splitTab.mode}
                onRevealFolder={revealFolder}
                vaultName={vaultName}
                onModeChange={(m) => setMode(splitTab.path, m)}
                onChange={(text) => setContentOf(splitTab.path, text)}
                onSave={() => void saveOf(splitTab.path)}
                onNewAiSession={() => undefined}
                resolveLink={resolveLink}
                onOpenLink={(t) => {
                  const p = resolveLink(t);
                  if (p) void openRight(p);
                  else void openLink(t);
                }}
                notes={noteRefs}
                brainData={brainData}
                onOpenPath={(p) => void openRight(p)}
                previewOf={previewOf}
                onClosePane={() => setSplitPath(null)}
                paneTabs={tabItems.map((t) => ({ path: t.path, title: t.title }))}
                onPaneSwitch={(p) => setSplitPath(p)}
              />
              </Suspense>
              </ErrorBoundary>
            </div>
          )}
        </div>
      </main>
      </Freeze>
      </div>

      {integrationsOpen && (
        <ClaudeConnectModal
          onClose={() => setIntegrationsOpen(false)}
          onOpenApps={() => {
            setIntegrationsOpen(false);
            setAppsModal({});
          }}
        />
      )}

      {appsModal && (
        <WebAppsModal
          apps={uiPrefs.webApps}
          focusId={appsModal.focusId}
          onChange={(list) => setUiPref("webApps", list)}
          onOpen={launchApp}
          onRemoved={(id) => void closeWebApp(id)}
          onClose={() => setAppsModal(null)}
        />
      )}

      {snippetsOpen && (
        <Suspense fallback={null}>
          <SnippetsView
            notes={notes}
            onOpenAt={(p, line) => {
              setSnippetsOpen(false);
              void openAt(p, line);
            }}
            onClose={() => setSnippetsOpen(false)}
          />
        </Suspense>
      )}

      {searchOpen && (
        <Suspense fallback={null}>
          <SearchPanel
            notes={notes}
            onOpenAt={(p, line) => {
              setSearchOpen(false);
              void openAt(p, line);
            }}
            onReplaceAll={replaceInVault}
            onClose={() => setSearchOpen(false)}
          />
        </Suspense>
      )}



      {dbOpen && (
        <Suspense fallback={null}>
          <DatabaseView
            notes={notes}
            initialFolder={relativeTo(vault, selectedDir)}
            onOpen={(p) => {
              setDbOpen(false);
              setView("editor");
              void openFile(p);
            }}
            onUpdate={updateNoteProperty}
            onClose={() => setDbOpen(false)}
          />
        </Suspense>
      )}

      {paletteOpen && (
        <CommandPalette
          key={paletteMode}
          notes={notes}
          openPaths={openPaths}
          recent={prefs.recent}
          pinned={prefs.pinned}
          indexing={indexing}
          commands={buildCommands()}
          headings={paletteHeadings}
          initialMode={paletteMode}
          onOpen={(path) => {
            setPaletteOpen(false);
            setView("editor");
            void openFile(path);
          }}
          onJumpHeading={jumpToHeading}
          onCreate={(name) =>
            void createFile(name).then((err) => {
              if (err) setError(err);
              else setView("editor");
            })
          }
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {modal?.kind === "newFile" && (
        <NameModal
          title="Nouvelle fiche"
          label={`Nom de la fiche (dans : ${selectedDirLabel})`}
          suffix=".md"
          confirmLabel="Créer"
          onSubmit={createFile}
          onClose={() => setModal(null)}
          extra={
            <fieldset className="max-h-60 space-y-2 overflow-y-auto pr-1">
              <legend className="mb-1 text-xs text-zinc-400">Modèle</legend>
              {[
                ...TEMPLATES,
                ...notes
                  .filter((n) => isTemplatePath(n.relPath))
                  .map((n) => ({ id: VAULT_TEMPLATE + n.path, label: n.name, description: "Modèle du vault (_templates)" })),
              ].map((t) => (
                <label key={t.id} className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="template"
                    checked={template === t.id}
                    onChange={() => setTemplate(t.id)}
                    className="mt-1 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="text-zinc-200">{t.label}</span>
                    <span className="block text-xs text-zinc-500">{t.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          }
        />
      )}

      {modal?.kind === "newFolder" && (
        <NameModal
          title="Nouveau dossier"
          label={`Nom du dossier (dans : ${selectedDirLabel})`}
          confirmLabel="Créer"
          onSubmit={createFolder}
          onClose={() => setModal(null)}
        />
      )}

      {renameTarget && (
        <NameModal
          title="Renommer la fiche"
          label="Nouveau nom"
          suffix=".md"
          initialValue={fileTitle(renameTarget)}
          confirmLabel="Renommer"
          onSubmit={(v) => renameFile(renameTarget, v)}
          onClose={() => setModal(null)}
        />
      )}

      {trashOpen && (
        <TrashModal
          vault={vault}
          onClose={() => setTrashOpen(false)}
          onRestored={(p) => {
            flash(`« ${fileTitle(p)} » restauré ✓`);
            void reloadTree();
          }}
          onError={setError}
        />
      )}

      {/* Mini-lecteur : caché sur le dashboard s'il affiche déjà le bloc Musique, et en mode zen / immersif */}
      {/* Caché seulement sur l'Accueil quand il affiche déjà le bloc Musique */}
      {!(view === "home" && !uiPrefs.dashOff.includes("music")) &&
        !(immersive && view === "brain") &&
        !(zen && view === "editor") && (
          <Suspense fallback={null}>
            <MusicFloat />
          </Suspense>
        )}

      <CustomThemeEditorHost />
      {triageOpen && <InboxTriage vault={vault} onClose={() => setTriageOpen(false)} onOpenNote={(p) => void openFile(p)} />}
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}

      {zen && view === "editor" && (
        <button onClick={() => setZen(false)} className="fx-zen-exit" title="Quitter le mode focus (Échap)">
          ⤡ Quitter le focus
        </button>
      )}

      {introVisible && <Intro onDone={() => setIntroVisible(false)} />}

      {renameFolderTarget && (
        <NameModal
          title="Renommer le dossier"
          label="Nouveau nom du dossier"
          initialValue={fileTitle(renameFolderTarget)}
          confirmLabel="Renommer"
          onSubmit={(v) => renameFolder(renameFolderTarget, v)}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

/**
 * Champ « Search your brain » : la saisie vit dans ce petit composant (affichage immédiat),
 * la requête remonte à l'app en transition basse priorité → la frappe ne rame jamais,
 * même avec un gros vault à re-rendre derrière.
 */
function BrainSearchBox({
  onQuery,
  count,
  onEnter,
}: {
  onQuery: (q: string) => void;
  count: number | null;
  onEnter: () => void;
}) {
  const [text, setText] = useState("");
  const update = (v: string) => {
    setText(v);
    startTransition(() => onQuery(v));
  };
  return (
    <div className="relative w-72">
      <input
        value={text}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") update("");
          else if (e.key === "Enter") onEnter();
        }}
        placeholder="Search your brain..."
        className="w-full rounded-full border border-zinc-800 bg-zinc-900 px-4 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
      />
      {count !== null && text.trim() && (
        <span className="absolute top-1/2 right-3 -translate-y-1/2 text-[10px] text-zinc-500">
          {count} résultat{count > 1 ? "s" : ""}
        </span>
      )}
    </div>
  );
}

export default App;