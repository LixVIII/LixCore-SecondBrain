import { useEffect, useState, type CSSProperties, type MouseEvent as RMouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { mailApi, type MailSummary } from "../lib/mail";
import { setUiPref, useUiPrefs } from "../lib/uiPrefs";
import type { WebApp } from "../lib/webApps";
import { LineIcon } from "./LineIcons";
import { AppIcon } from "./ToolRail";
import { DockIcon, openDockItem } from "./HomeDock";
import { AppsOrbit, type OrbitApp } from "./AppsOrbit";

/**
 * Accueil de Second Brain : un lanceur d'apps en bento. Une case rectangulaire par app
 * (Vault, Mails, puis les raccourcis ajoutés par l'utilisateur) ; un clic entre dans l'app,
 * sur son propre accueil.
 */

/* ----- non lus des mails : partagé, relu au plus toutes les 3 min ----- */
interface MailPeek {
  accounts: number;
  unread: MailSummary[];
}
let peekCache: { at: number; data: Promise<MailPeek> } | null = null;
function loadPeek(force = false): Promise<MailPeek> {
  if (!force && peekCache && Date.now() - peekCache.at < 60_000) return peekCache.data;
  const data = (async () => {
    const accs = await mailApi.accounts();
    const lists = await Promise.all(accs.map((a) => mailApi.list(a.id, "inbox", "is:unread", 20).catch(() => [] as MailSummary[])));
    return { accounts: accs.length, unread: lists.flat().sort((a, b) => b.date - a.date) };
  })();
  peekCache = { at: Date.now(), data };
  data.catch(() => (peekCache = null));
  return data;
}

function useMailPeek() {
  const [peek, setPeek] = useState<MailPeek | null>(null);
  useEffect(() => {
    let alive = true;
    const run = (force: boolean) => {
      if (document.hidden) return;
      loadPeek(force)
        .then((d) => alive && setPeek(d))
        .catch(() => undefined);
    };
    run(false);
    const id = window.setInterval(() => run(true), 3 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  return peek;
}

interface Props {
  vaultName: string;
  noteCount: number;
  linkCount: number;
  /** Entrer dans le Vault (sur son accueil). */
  onVault: () => void;
  onMail: () => void;
  /** Entrer dans l'app Jeux. */
  onGames: () => void;
  onOpenApp: (app: WebApp) => void;
  onManageApps: (focusId?: string) => void;
}

/** Épingle : l'app apparaît (ou non) dans la barre du haut, après « Accueil ». */
function Pin({ id, pinned }: { id: string; pinned: string[] }) {
  const on = pinned.includes(id);
  return (
    <span
      role="button"
      tabIndex={0}
      className={`al-pin ${on ? "is-on" : ""}`}
      title={on ? "Retirer de la barre du haut" : "Épingler dans la barre du haut"}
      onClick={(e) => {
        e.stopPropagation();
        setUiPref("pinnedApps", on ? pinned.filter((x) => x !== id) : [...pinned, id]);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        setUiPref("pinnedApps", on ? pinned.filter((x) => x !== id) : [...pinned, id]);
      }}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
        <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5z" />
        <path d="M12 14v6" />
      </svg>
    </span>
  );
}

/** Couleurs proposées pour une case (en plus de « transparente » et d'une couleur libre). */
const SWATCHES = ["accent", "#ef4444", "#f97316", "#f59e0b", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#64748b"];

/** Bouton « couleur de la case » (à côté de l'épingle). */
function ColorBtn({ id, color, onOpen }: { id: string; color?: string; onOpen: (id: string, e: RMouseEvent<HTMLElement>) => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      className={`al-pin al-color ${color ? "is-on" : ""}`}
      title="Couleur de la case"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(id, e);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        onOpen(id, e as unknown as RMouseEvent<HTMLElement>);
      }}
    >
      <span className="al-color-dot" style={color ? { background: color === "accent" ? "var(--accent)" : color } : undefined} />
    </span>
  );
}

/* ----- Phrase d'accueil : « Bonsoir, Lix » + une phrase ; chaque partie se modifie d'un clic ----- */
const autoGreeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
};
function autoSentence(unread: number): string {
  const h = new Date().getHours();
  const day = new Date().getDate();
  const pick = (l: string[]) => l[day % l.length];
  const mail = unread > 0 ? ` ${unread >= 20 ? "Plus de 20" : unread} mail${unread > 1 ? "s" : ""} t'attend${unread > 1 ? "ent" : ""}.` : "";
  if (h < 5) return pick(["Il se fait tard : une dernière idée avant de dormir ?", "Nuit calme, idées claires."]) + mail;
  if (h < 12) return pick(["Nouvelle journée, page blanche.", "Un café et c'est parti ?", "La matinée est à toi."]) + mail;
  if (h < 18) return pick(["Bon moment pour avancer.", "Tout est prêt, à toi de jouer.", "Une pause, puis on reprend ?"]) + mail;
  return pick(["Un moment calme pour écrire ?", "Belle soirée à toi.", "Journée bouclée, on range ?"]) + mail;
}

/** Texte modifiable d'un clic : Entrée valide, Échap annule ; vide = automatique. */
function Editable({ value, auto, placeholder, className, onSave, title }: { value: string; auto: string; placeholder: string; className: string; onSave: (v: string) => void; title: string }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <input
        className={`${className} al-edit`}
        autoFocus
        defaultValue={value}
        placeholder={placeholder}
        style={{ width: `${Math.max(4, (value || auto || placeholder).length + 1)}ch` }}
        onBlur={(e) => {
          setEditing(false);
          onSave(e.target.value.trim().slice(0, 80));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  return (
    <button className={`${className} al-editable`} onClick={() => setEditing(true)} title={title}>
      {value || auto}
    </button>
  );
}

function LauncherGreeting({ unread }: { unread: number }) {
  const { displayName, greetingText, greetingSub } = useUiPrefs();
  const [winName, setWinName] = useState("");
  const [, setTick] = useState(0);
  useEffect(() => {
    void invoke<string>("user_name")
      .then((n) => setWinName(n.trim()))
      .catch(() => undefined);
    // l'accueil change avec l'heure (bonjour → bon après-midi → bonsoir)
    const id = window.setInterval(() => setTick((t) => t + 1), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);
  const date = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return (
    <header className="al-hello">
      <p className="al-date">{date}</p>
      <h1>
        <Editable
          className="al-hi"
          value={greetingText}
          auto={autoGreeting()}
          placeholder={autoGreeting()}
          onSave={(v) => setUiPref("greetingText", v)}
          title="Changer le texte d'accueil (vide = selon l'heure)"
        />
        <span className="al-comma">, </span>
        <Editable
          className="al-who"
          value={displayName}
          auto={winName || "toi"}
          placeholder={winName || "Ton pseudo"}
          onSave={(v) => setUiPref("displayName", v)}
          title="Changer de pseudo (vide = nom de la session Windows)"
        />
      </h1>
      <Editable
        className="al-sub-line"
        value={greetingSub}
        auto={autoSentence(unread)}
        placeholder="Ta phrase (vide = automatique)"
        onSave={(v) => setUiPref("greetingSub", v)}
        title="Changer la phrase (vide = phrase automatique)"
      />
    </header>
  );
}

/** Icône de manette (traits fins, comme les autres icônes de l'app). */
function GamepadIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 7h10a5 5 0 0 1 4.8 6.4l-.9 3.1a2.4 2.4 0 0 1-4.1.9L14.6 15H9.4l-2.2 2.4a2.4 2.4 0 0 1-4.1-.9l-.9-3.1A5 5 0 0 1 7 7z" />
      <path d="M7.5 10v3M6 11.5h3M15.5 11h.01M17.5 13h.01" />
    </svg>
  );
}

export function AppsLauncher(p: Props) {
  const { webApps, dock, pinnedApps, appColors, homeLayout } = useUiPrefs();
  /* Menu du clic droit (orbite) : épingler, couleur, gérer */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && (e.target as Element | null)?.closest?.(".al-menu")) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);
  /* Choix de couleur : case visée + position du panneau (fixe, sous le bouton) */
  const [picker, setPicker] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!picker) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && (e.target as Element | null)?.closest?.(".al-picker")) return;
      setPicker(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("resize", close);
    };
  }, [picker]);
  const openPicker = (id: string, e: RMouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPicker((cur) => (cur?.id === id ? null : { id, x: Math.max(8, Math.min(window.innerWidth - 248, r.right - 240)), y: r.bottom + 8 }));
  };
  const setColor = (id: string, color: string | null) => {
    const next = { ...appColors };
    if (color) next[id] = color;
    else delete next[id];
    setUiPref("appColors", next);
  };
  /** Classe + variable CSS d'une case selon sa couleur choisie. */
  const tint = (id: string): { cls: string; style?: CSSProperties } => {
    const c = appColors[id];
    return c ? { cls: "has-color", style: { "--tile": c === "accent" ? "var(--accent)" : c } as CSSProperties } : { cls: "" };
  };
  const tools = (id: string) => (
    <span className="al-tools">
      <ColorBtn id={id} color={appColors[id]} onOpen={openPicker} />
      <Pin id={id} pinned={pinnedApps} />
    </span>
  );
  const peek = useMailPeek();
  const unread = peek?.unread ?? [];
  const nf = (n: number) => n.toLocaleString("fr-FR");
  const unreadLabel = unread.length >= 20 ? "20+" : String(unread.length);

  const openDock = (it: (typeof dock)[number]) => void openDockItem(it).catch(() => undefined);
  function pickerPanel() {
    return (
      <>
      {picker && (
        <div className="al-picker" style={{ left: picker.x, top: picker.y }} role="dialog" aria-label="Couleur de la case">
          <p>Couleur de la case</p>
          <div className="al-swatches">
            <button className={`al-sw is-none ${!appColors[picker.id] ? "is-on" : ""}`} onClick={() => setColor(picker.id, null)} title="Transparente (par défaut)" />
            {SWATCHES.map((c) => (
              <button
                key={c}
                className={`al-sw ${appColors[picker.id] === c ? "is-on" : ""}`}
                style={{ background: c === "accent" ? "var(--accent)" : c }}
                onClick={() => setColor(picker.id, c)}
                title={c === "accent" ? "Couleur du thème" : c}
              />
            ))}
            <label className="al-sw is-custom" title="Autre couleur…">
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(appColors[picker.id] ?? "") ? appColors[picker.id] : "#7c3aed"}
                onChange={(e) => setColor(picker.id, e.target.value)}
              />
            </label>
          </div>
        </div>
      )}
      </>
    );
  }
  const colorOf = (id: string) => {
    const c = appColors[id];
    return c ? (c === "accent" ? "var(--accent)" : c) : undefined;
  };

  /* Apps de l'orbite (mêmes apps que le bento) */
  const orbitApps: OrbitApp[] = [
    { id: "vault", name: "Vault", sub: `${nf(p.noteCount)} fiches · ${nf(p.linkCount)} liens`, icon: (px) => <LineIcon name="folders" size={px} />, color: colorOf("vault"), main: true, open: p.onVault },
    {
      id: "mail",
      name: "Mails",
      sub: !peek ? "Ta boîte de réception" : peek.accounts === 0 ? "Connecte ta boîte Gmail" : unread.length ? `${unreadLabel} non lu${unread.length > 1 ? "s" : ""}` : "Tout est lu",
      icon: (px) => <LineIcon name="mail" size={px} />,
      color: colorOf("mail"),
      badge: unread.length ? unreadLabel : undefined,
      open: p.onMail,
    },
    { id: "games", name: "Jeux", sub: "Tous tes launchers réunis", icon: (px) => <GamepadIcon size={px} />, color: colorOf("games"), open: p.onGames },
    ...webApps.map((a) => ({ id: `web:${a.id}`, name: a.name, sub: a.url.replace(/^https?:\/\//, "").replace(/\/$/, ""), icon: (px: number) => <AppIcon app={a} size={px} />, color: colorOf(`web:${a.id}`), open: () => p.onOpenApp(a) })),
    ...dock.map((it) => ({ id: `dock:${it.id}`, name: it.name, sub: it.kind === "folder" ? "Dossier" : it.target.replace(/^https?:\/\//, ""), icon: () => <DockIcon it={it} />, color: colorOf(`dock:${it.id}`), open: () => openDock(it) })),
  ];
  const menuApp = menu ? orbitApps.find((a) => a.id === menu.id) : null;

  const layoutSwitch = (
    <div className="al-layout" role="group" aria-label="Disposition de l'accueil">
      <button className={homeLayout === "orbit" ? "is-on" : ""} onClick={() => setUiPref("homeLayout", "orbit")} title="Orbite 3D">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <circle cx="12" cy="12" r="3.2" />
          <ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-18 12 12)" />
        </svg>
      </button>
      <button className={homeLayout === "bento" ? "is-on" : ""} onClick={() => setUiPref("homeLayout", "bento")} title="Cases (bento)">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <rect x="3" y="3" width="10" height="18" rx="2.5" />
          <rect x="15" y="3" width="6" height="8" rx="2" />
          <rect x="15" y="13" width="6" height="8" rx="2" />
        </svg>
      </button>
    </div>
  );

  const extras = (
    <>
      {menu && menuApp && (
        <div className="al-menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 170) }} role="menu">
          <b>{menuApp.name}</b>
          <button
            role="menuitem"
            onClick={() => {
              setUiPref("pinnedApps", pinnedApps.includes(menu.id) ? pinnedApps.filter((x) => x !== menu.id) : [...pinnedApps, menu.id]);
              setMenu(null);
            }}
          >
            {pinnedApps.includes(menu.id) ? "Retirer de la barre du haut" : "Épingler dans la barre du haut"}
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setPicker({ id: menu.id, x: Math.max(8, Math.min(window.innerWidth - 248, menu.x)), y: Math.min(menu.y, window.innerHeight - 140) });
              setMenu(null);
            }}
          >
            Couleur…
          </button>
          {menu.id.startsWith("web:") && (
            <button
              role="menuitem"
              onClick={() => {
                p.onManageApps(menu.id.slice(4));
                setMenu(null);
              }}
            >
              Renommer, retirer…
            </button>
          )}
        </div>
      )}
    </>
  );

  if (homeLayout === "orbit") {
    return (
      <div className="al al-orbit">
        {layoutSwitch}
        <LauncherGreeting unread={unread.length} />
        <AppsOrbit apps={orbitApps} onMenu={(id, x, y) => setMenu({ id, x, y })} />
        <button className="ao-add" onClick={() => p.onManageApps()} title="Ajouter une application (n'importe quel site)">
          + Ajouter une app
        </button>
        {extras}
        {pickerPanel()}
      </div>
    );
  }

  return (
    <div className="al al-bento">
      {layoutSwitch}
      <div className="al-grid">
        <div className="al-grid-hello">
          <LauncherGreeting unread={unread.length} />
        </div>
        <button className={`al-tile al-vault fx-rise ${tint("vault").cls}`} style={tint("vault").style} onClick={p.onVault} title="Entrer dans le Vault">
          {tools("vault")}
          <span className="al-icon">
            <LineIcon name="folders" size={30} />
          </span>
          <span className="al-body">
            <b>Vault</b>
            <span className="al-sub">{p.vaultName}</span>
          </span>
          <span className="al-meta">
            {nf(p.noteCount)} fiches · {nf(p.linkCount)} liens
          </span>
          <span className="al-go" aria-hidden>
            →
          </span>
        </button>

        <button className={`al-tile al-mail fx-rise ${tint("mail").cls}`} style={{ animationDelay: "60ms", ...tint("mail").style }} onClick={p.onMail} title="Entrer dans les Mails">
          {tools("mail")}
          <span className="al-icon">
            <LineIcon name="mail" size={26} />
          </span>
          <span className="al-body">
            <b>Mails</b>
            <span className="al-sub">
              {!peek
                ? "Ta boîte de réception"
                : peek.accounts === 0
                  ? "Connecte ta boîte Gmail"
                  : unread.length
                    ? unread[0].subject || "(sans objet)"
                    : "Tout est lu"}
            </span>
          </span>
          {unread.length > 0 && <span className="al-badge">{unreadLabel}</span>}
          <span className="al-go" aria-hidden>
            →
          </span>
        </button>

        <button className={`al-tile al-app fx-rise ${tint("games").cls}`} style={{ animationDelay: "90ms", ...tint("games").style }} onClick={p.onGames} title="Entrer dans les Jeux">
          {tools("games")}
          <span className="al-icon">
            <GamepadIcon size={26} />
          </span>
          <b className="al-name">Jeux</b>
        </button>

        {webApps.map((a, i) => (
          <button
            key={a.id}
            className={`al-tile al-app fx-rise ${tint(`web:${a.id}`).cls}`}
            style={{ animationDelay: `${120 + i * 40}ms`, ...tint(`web:${a.id}`).style }}
            onClick={() => p.onOpenApp(a)}
            onContextMenu={(e) => {
              e.preventDefault();
              p.onManageApps(a.id);
            }}
            title={`${a.name} — ${a.url}\nClic droit : renommer, retirer, ranger`}
          >
            {tools(`web:${a.id}`)}
            <span className="al-icon is-app">
              <AppIcon app={a} size={28} />
            </span>
            <b className="al-name">{a.name}</b>
          </button>
        ))}

        {dock.map((it, i) => (
          <button
            key={it.id}
            className={`al-tile al-app fx-rise ${tint(`dock:${it.id}`).cls}`}
            style={{ animationDelay: `${120 + (webApps.length + i) * 40}ms`, ...tint(`dock:${it.id}`).style }}
            onClick={() => openDock(it)}
            title={it.kind === "folder" ? `Dossier : ${it.target}` : it.target}
          >
            {tools(`dock:${it.id}`)}
            <span className="al-icon is-app">
              <DockIcon it={it} />
            </span>
            <b className="al-name">{it.name}</b>
          </button>
        ))}

        <button className="al-tile al-add" onClick={() => p.onManageApps()} title="Ajouter une application (n'importe quel site)">
          <span className="al-icon">+</span>
          <b className="al-name">Ajouter une app</b>
        </button>
      </div>

      {pickerPanel()}
    </div>
  );
}
