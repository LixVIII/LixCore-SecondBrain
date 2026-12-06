import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { LineIcon } from "./LineIcons";
import { customToGame, findMissingCovers, LAUNCHERS, launchGame, scanGames, setGames, toCover, toggleIn, useGamesState, type Game, type Launcher } from "../lib/games";

/**
 * App « Jeux » : une seule bibliothèque pour les jeux de tous les launchers.
 * Recherche, filtres (favoris, par launcher), tri, « Joués récemment », jaquettes (Steam
 * automatiques, sinon carte aux couleurs du launcher ou image choisie), bouton Jouer,
 * clic droit : favori, renommer, jaquette, cacher. Jeux ajoutés à la main depuis un .exe.
 */
type Filter = "all" | "fav" | Launcher;

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function Cover({ game, custom, auto, name, wide }: { game: Game; custom?: string; auto?: { cover: string; banner: string }; name: string; wide?: boolean }) {
  // jaquette perso → jaquette du launcher (Steam, Epic) → jaquette trouvée automatiquement → carte aux couleurs du launcher
  const cover = game.cover || auto?.cover || "";
  const banner = game.banner || auto?.banner || "";
  const sources = (wide ? [custom, banner, cover] : [custom, cover, banner]).filter(Boolean) as string[];
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [custom, cover]);
  const L = LAUNCHERS[game.launcher];
  if (i < sources.length)
    return <img className={`gm-img ${sources[i] === banner ? "is-banner" : ""}`} src={sources[i]} alt="" loading="lazy" draggable={false} onError={() => setI((x) => x + 1)} />;
  return (
    <span className="gm-fallback" style={{ "--lc": L.color } as CSSProperties}>
      {game.icon ? <img className="gm-fallback-icon" src={game.icon} alt="" draggable={false} /> : <b>{initials(name) || "?"}</b>}
      <span>{name}</span>
    </span>
  );
}

export function GamesView({ active }: { active: boolean }) {
  const st = useGamesState();
  const [games, setList] = useState<Game[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<"name" | "recent">("name");
  const [showHidden, setShowHidden] = useState(false);
  const [menu, setMenu] = useState<{ game: Game; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const coverFor = useRef<string | null>(null);

  const refresh = (force: boolean) => {
    setError("");
    scanGames(force)
      .then((list) => {
        setList(list);
        // jaquettes manquantes : recherche en arrière-plan (résultats gardés)
        void findMissingCovers([...list, ...st.custom.map(customToGame)], force);
      })
      .catch((e) => {
        setError(String(e));
        setList([]);
      });
  };
  useEffect(() => {
    if (active && !games) refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && (e.target as Element | null)?.closest?.(".gm-menu")) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);

  const all = useMemo(() => [...(games ?? []), ...st.custom.map(customToGame)], [games, st.custom]);
  const nameOf = (g: Game) => st.names[g.id] || g.name;
  const counts = useMemo(() => {
    const c: Partial<Record<Launcher, number>> = {};
    for (const g of all) if (!st.hidden.includes(g.id)) c[g.launcher] = (c[g.launcher] ?? 0) + 1;
    return c;
  }, [all, st.hidden]);

  const q = query.trim().toLowerCase();
  const shown = all
    .filter((g) => (showHidden ? st.hidden.includes(g.id) : !st.hidden.includes(g.id)))
    .filter((g) => (filter === "all" ? true : filter === "fav" ? st.fav.includes(g.id) : g.launcher === filter))
    .filter((g) => !q || nameOf(g).toLowerCase().includes(q))
    .sort((a, b) => (sort === "recent" ? (st.played[b.id] ?? 0) - (st.played[a.id] ?? 0) : 0) || nameOf(a).localeCompare(nameOf(b), "fr"));
  const recent = all
    .filter((g) => st.played[g.id] && !st.hidden.includes(g.id))
    .sort((a, b) => st.played[b.id] - st.played[a.id])
    .slice(0, 6);

  const play = async (g: Game) => {
    setMenu(null);
    setToast(`Lancement de ${nameOf(g)}…`);
    try {
      await launchGame(g);
      window.setTimeout(() => setToast(""), 3500);
    } catch (e) {
      setToast(String(e));
      window.setTimeout(() => setToast(""), 5000);
    }
  };

  const addCustom = async () => {
    const file = await openDialog({ multiple: false, title: "Choisir le jeu (.exe)", filters: [{ name: "Jeu", extensions: ["exe", "lnk", "url"] }] }).catch(() => null);
    if (typeof file !== "string") return;
    const base = file.split(/[\\/]/).pop()!.replace(/\.(exe|lnk|url)$/i, "");
    setGames((s) => ({ custom: [...s.custom, { id: Date.now().toString(36), name: base, exe: file }] }));
  };

  const filters: { id: Filter; label: string; count?: number; color?: string }[] = [
    { id: "all", label: "Tous", count: all.filter((g) => !st.hidden.includes(g.id)).length },
    { id: "fav", label: "★ Favoris", count: st.fav.filter((id) => all.some((g) => g.id === id)).length },
    ...(Object.keys(LAUNCHERS) as Launcher[]).filter((l) => counts[l]).map((l) => ({ id: l, label: LAUNCHERS[l].label, count: counts[l], color: LAUNCHERS[l].color })),
  ];

  const card = (g: Game, big = false) => {
    const L = LAUNCHERS[g.launcher];
    const fav = st.fav.includes(g.id);
    return (
      <div
        key={g.id}
        className={`gm-card ${big ? "is-recent" : ""}`}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ game: g, x: e.clientX, y: e.clientY });
        }}
        onDoubleClick={() => void play(g)}
        title={`${nameOf(g)} · ${L.label}\nDouble-clic : jouer · clic droit : options`}
      >
        <div className="gm-cover">
          <Cover game={g} custom={st.covers[g.id]} auto={st.found[g.id] || undefined} name={nameOf(g)} wide={big} />
          <span className="gm-badge" style={{ "--lc": L.color } as CSSProperties} title={L.label}>
            {L.short}
          </span>
          <button className={`gm-star ${fav ? "is-on" : ""}`} onClick={() => setGames((s) => ({ fav: toggleIn(s.fav, g.id) }))} title={fav ? "Retirer des favoris" : "Ajouter aux favoris"}>
            ★
          </button>
          <button className="gm-play" onClick={() => void play(g)} title="Jouer">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden>
              <path d="M8 5.5v13l10-6.5z" />
            </svg>
            Jouer
          </button>
        </div>
        {renaming === g.id ? (
          <input
            className="gm-rename"
            autoFocus
            defaultValue={nameOf(g)}
            onBlur={(e) => {
              const v = e.target.value.trim();
              setGames((s) => {
                const names = { ...s.names };
                if (v && v !== g.name) names[g.id] = v;
                else delete names[g.id];
                return { names };
              });
              setRenaming(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(null);
            }}
          />
        ) : (
          <span className="gm-name">{nameOf(g)}</span>
        )}
      </div>
    );
  };

  return (
    <div className="gm">
      <header className="gm-head">
        <div className="gm-title">
          <b>Jeux</b>
          <span>{games ? `${all.length} jeux · tous tes launchers réunis` : "Recherche de tes jeux…"}</span>
        </div>
        <label className="gm-search">
          <LineIcon name="search" size={15} />
          <input placeholder="Rechercher un jeu" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select className="gm-sort" value={sort} onChange={(e) => setSort(e.target.value as "name" | "recent")} title="Trier">
          <option value="name">Nom</option>
          <option value="recent">Joués récemment</option>
        </select>
        <button className="gm-btn" onClick={() => refresh(true)} title="Rechercher de nouveau les jeux installés">
          ↻ Actualiser
        </button>
        <button className="gm-btn is-main" onClick={() => void addCustom()} title="Ajouter un jeu depuis son .exe">
          + Ajouter un jeu
        </button>
      </header>

      <nav className="gm-filters">
        {filters.map((f) => (
          <button key={f.id} className={`gm-chip ${filter === f.id ? "is-on" : ""}`} onClick={() => setFilter(f.id)} style={f.color ? ({ "--lc": f.color } as CSSProperties) : undefined}>
            {f.color && <i />}
            {f.label}
            {f.count !== undefined && <em>{f.count}</em>}
          </button>
        ))}
        {st.hidden.length > 0 && (
          <button className={`gm-chip is-ghost ${showHidden ? "is-on" : ""}`} onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? "← Retour" : `Cachés · ${st.hidden.length}`}
          </button>
        )}
      </nav>

      <div className="gm-scroll">
        {error && <p className="gm-empty">Impossible de lire tes jeux : {error}</p>}
        {!games && !error && <p className="gm-empty">Recherche des jeux de Steam, Epic, GOG, Ubisoft, EA, Battle.net et Riot…</p>}
        {games && !q && filter === "all" && !showHidden && sort === "name" && recent.length > 0 && (
          <section>
            <p className="gm-label">Joués récemment</p>
            <div className="gm-recent">{recent.map((g) => card(g, true))}</div>
          </section>
        )}
        {games && (
          <section>
            {!q && filter === "all" && !showHidden && recent.length > 0 && sort === "name" && <p className="gm-label">Tous les jeux</p>}
            {shown.length === 0 ? (
              <p className="gm-empty">{q ? "Aucun jeu ne correspond." : filter === "fav" ? "Pas encore de favori : clique sur l'étoile d'un jeu." : "Aucun jeu ici."}</p>
            ) : (
              <div className="gm-grid">{shown.map((g) => card(g))}</div>
            )}
          </section>
        )}
      </div>

      {menu && (
        <div className="gm-menu" style={{ left: Math.min(menu.x, window.innerWidth - 230), top: Math.min(menu.y, window.innerHeight - 280) }} role="menu">
          <b>{nameOf(menu.game)}</b>
          <button onClick={() => void play(menu.game)}>▶ Jouer</button>
          <button
            onClick={() => {
              setGames((s) => ({ fav: toggleIn(s.fav, menu.game.id) }));
              setMenu(null);
            }}
          >
            {st.fav.includes(menu.game.id) ? "☆ Retirer des favoris" : "★ Ajouter aux favoris"}
          </button>
          <button
            onClick={() => {
              setRenaming(menu.game.id);
              setMenu(null);
            }}
          >
            ✎ Renommer
          </button>
          <button
            onClick={() => {
              coverFor.current = menu.game.id;
              coverInput.current?.click();
              setMenu(null);
            }}
          >
            🖼 Choisir une jaquette…
          </button>
          {st.covers[menu.game.id] && (
            <button
              onClick={() => {
                const id = menu.game.id;
                setGames((s) => {
                  const covers = { ...s.covers };
                  delete covers[id];
                  return { covers };
                });
                setMenu(null);
              }}
            >
              ↺ Jaquette d'origine
            </button>
          )}
          <button
            onClick={() => {
              setGames((s) => ({ hidden: toggleIn(s.hidden, menu.game.id) }));
              setMenu(null);
            }}
          >
            {st.hidden.includes(menu.game.id) ? "👁 Ne plus cacher" : "🙈 Cacher ce jeu"}
          </button>
          {menu.game.launcher === "custom" && (
            <button
              className="is-danger"
              onClick={() => {
                const id = menu.game.id.slice("custom:".length);
                setGames((s) => ({ custom: s.custom.filter((c) => c.id !== id) }));
                setMenu(null);
              }}
            >
              ✕ Retirer de la bibliothèque
            </button>
          )}
        </div>
      )}

      <input
        ref={coverInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          const id = coverFor.current;
          if (!f || !id) return;
          try {
            const url = await toCover(f);
            setGames((s) => ({ covers: { ...s.covers, [id]: url } }));
          } catch (x) {
            setToast(String((x as Error).message ?? x));
            window.setTimeout(() => setToast(""), 4000);
          }
        }}
      />

      {toast && <div className="gm-toast">{toast}</div>}
    </div>
  );
}
