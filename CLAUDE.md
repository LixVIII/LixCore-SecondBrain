# Second Brain — contexte du projet

App de bureau de prise de notes Markdown, synchronisée avec un vault Obsidian, avec une vue 3D du vault (« Brain View »).
Stack : **Tauri v2** (Rust) + **React 19** + **TypeScript** + **Tailwind v4** + **three.js** + **CodeMirror 6**.

## Préférences de l'utilisateur

- **Toujours répondre et faire les récaps en français.**
- Ne jamais casser l'existant : changements modulaires, demander avant de toucher à ce qui n'est pas demandé.
- Le dossier racine du vault (`MAIN`) est **protégé** : jamais supprimé, renommé ni déplacé.
- Les suppressions passent par la corbeille `.trash/` du vault (restaurable 30 jours), avec confirmation.

## Lancer / vérifier

```powershell
npm install
npm run tauri dev      # app complète (Vite sur http://localhost:1420)
npx tsc --noEmit -p .  # types
npx vite build         # build front
npm run tauri build    # installateur (src-tauri/target/release/bundle)
```

L'app lit le vault via `@tauri-apps/plugin-fs` : dans un simple navigateur, les appels disque échouent.
Pour tester un composant visuel sans Tauri : page temporaire `brain-preview.html` + `src/brainPreview.tsx`
qui monte le composant avec de fausses données (servie par Vite sur :1420), puis **la supprimer**.
Un accès debug `window.__brain = scene` peut être ajouté dans `BrainCanvas.tsx` le temps du test : **le retirer** ensuite.
Quand l'onglet est masqué, `requestAnimationFrame` ne tourne pas : appeler `scene.tick()` à la main.

## Architecture

- `src/App.tsx` — coquille : barre du haut (bascule Brain View / Fiches, thème, immersif), fichiers (créer, renommer,
  déplacer + réécriture des `[[liens]]`, corbeille), historique Alt+←/→, éditeur côte à côte, Context Pack.
- `src/hooks/` — `useWorkspace` (onglets, sauvegarde, conflits disque), `useVaultIndex` (index + liens),
  `useVaultWatcher` (watcher fs → activité en direct), `useVaultPrefs` (épinglées, récentes, dossiers ouverts, styles de dossiers ; localStorage par vault).
- `src/lib/` — `brainGraph.ts` (données du graphe : zones, dossiers, liens, #tags, racine MAIN),
  `brainLayout.ts` (positions de chaque forme, déterministe, échelle selon le nombre de fiches),
  `brainSettings.ts` (réglages 3D + migration), `uiTheme.ts` (thèmes d'INTERFACE, indépendants de la 3D),
  `trash.ts`, `linkRewrite.ts`, `vault.ts`, `search.ts`.
- `src/components/brain/` — `BrainScene.ts` (moteur three.js impératif), `BrainCanvas.tsx`, `BrainView.tsx`,
  `ViewPanel.tsx` (panneau « Affichage »), `AreasPanel.tsx` (arbre de gauche), `GuidedTour`, `ReplayBar`, `RootMap`.
- `src/editor/` — CodeMirror : `livePreview.ts` (aperçu façon Obsidian, badges de code + Copier), `commands.ts`, `completions.ts`.
- `src/components/` — `Editor`, `MarkdownEditor` (aperçu au survol des `[[liens]]`), `Sidebar`/`FileTree`
  (menus clic droit, glisser-déposer, Context Pack), `ThemePicker`, `LinkPreview`, `LinksPanel`.

## Moteur 3D (BrainScene) — points clés

- Chaque couche garde des positions « from » / « to » mélangées dans le shader (`uMorph`) ; changer de forme
  = « photographier » l'affichage courant dans from puis viser la nouvelle forme.
- Transformation propre de forme (rotation képlérienne, inclinaison, échelle) : `shapeTransform` côté CPU
  = miroir exact de `shapeT` dans le GLSL. Toute modification doit être faite **des deux côtés**.
- Points « lens » (arches du Black Hole) : tournés face à la caméra (`uCamAz`) au lieu de tourner avec le disque.
- Caméra : pas de pan ; le pivot est le centre de la forme, ou le centre du dossier / de la fiche mis en avant.
- Couches : notes, brain (matière), spine, body, links, nerves, folders, hierarchy, cross (arcs #tags), + flux au survol,
  ondes de choc (écriture détectée), halo de MAIN.
- Mode économie : la boucle de rendu s'arrête dans l'éditeur ou quand la fenêtre n'est pas active.

## Fonctions « super app » (0.4.0)

- La Brain View s'affiche « 3D View » dans l'interface (le code garde les noms Brain*).
- Onglets du haut (`section` dans App.tsx, clé `secondBrain.section`) : Accueil = lanceur d'apps en bento (`AppsLauncher`,
  `components/HomeApps.tsx` : cases Vault, Mails, apps ajoutées `webApps` + `dock`), Vault (= `notesView` : « Accueil » du
  vault = WelcomeScreen, fiches, 3D View, tableau ; sélecteur `.fx-subswitch`), Mails. `view` = vue affichée dérivée
  (`"apps"` = lanceur, `"home"` = accueil du Vault, `"mail" | "editor" | "brain" | "canvas"`) ; `shellHome` = sans arborescence.
  Barre du haut = Accueil + apps épinglées (pref `pinnedApps` : "vault", "mail", "web:<id>", "dock:<id>"), épingle sur
  chaque case du lanceur ; l'app ouverte garde son onglet même non épinglée. Cases transparentes par défaut, couleur au
  choix par app (pref `appColors`, "accent" ou "#rrggbb") ; styles `.al-*` / `.ao-*` dans `bento.css`.
  Barre de gauche (`ToolRail`) propre à chaque partie : sur l'Accueil seulement Accueil / Vault / Mails + apps (pas les
  outils du Vault ni « Sauver ») ; dans le Vault ses outils ; Mails n'a pas de barre (colonne de dossiers à elle).
  `html.is-idle .fx-rise { animation: none }` : sinon les cases restent invisibles si l'app démarre sans le focus.
  Accueil « Orbite 3D » (pref `homeLayout` : "orbit" par défaut | "bento", bascule en haut à droite) : `AppsOrbit.tsx`,
  apps sur un anneau autour de la sphère centrale ; `orbitSize` choisit rayon / échelle des icônes.
  Rotation LIBRE de la vue (trackball, matrice `Mat3` de `lib/orbitLayout.ts`, élan, double-clic = vue de départ) ;
  `resolveOverlaps` écarte les apps à l'écran quand la vue les superposerait (anneau de profil) et hors de la sphère
  (testé sur des centaines d'orientations, `__tests__/orbit.test.ts`).
  Survol = logo de l'app au centre ; clic droit = épingler / couleur / gérer.
  Au centre : trou noir DESSINÉ dans le style du logo (`LogoBlackHole.tsx`, canvas 2D, pas de rendu réaliste — l'utilisateur
  l'a refusé) : boule noire cerclée de blanc, disque de fins anneaux argentés qui passe derrière / devant, particules,
  étoiles, halo --accent ; l'orientation du disque suit la vue (normale = colonne 1 de la matrice) ; vue de départ 18°,
  anneau des apps +16° (`APPS_TILT`), taille = 1.15 × rayon de l'anneau, zone interdite aux apps `core` = 0.22 × taille ; ~30 i/s, figé si is-idle / data-eco.
  Phrase d'accueil du lanceur (`LauncherGreeting`) : prefs `greetingText` / `greetingSub` (vide = auto) + `displayName`.
  Lecteur agrandi : volume de l'APP qui joue (`media_app_volume` / `media_set_app_volume`, mélangeur Windows via
  IAudioSessionManager2, `music.rs`), jamais celui du PC.
  Bascule vers Notes uniquement par action explicite (`openFile` et `setView` d'App.tsx enveloppent les originaux), jamais par un effet. La coquille est
  `<Freeze active>` pour "editor" ET "home" (sinon l'Accueil reste figé sur l'ancien contenu).
- Performance : pas de `filter: blur()` sur les fonds animés (dégradés radiaux à la place), pas de `backdrop-filter` dans
  le contenu qui défile (`.fx-welcome`), flou allégé (12 px) sur les panneaux fixes : bloc « PERFORMANCE » de `themes-fx.css`.
- Économie : `lib/idleFx.ts` met les animations CSS en pause hors premier plan (`html.is-idle`) ; option « Mode économie »
  (`ecoFx` → `html[data-eco]`, sans animations ni backdrop-filter).
- Capture rapide : fenêtre `capture` créée à la demande et détruite en se rangeant (~250 Mo libérés) (même front, `index.html#capture` → `src/capture/CaptureApp.tsx`), raccourci global
  Ctrl+Alt+N (secours Ctrl+Maj+Alt+N) et icône près de l'horloge dans `src-tauri/src/desktop.rs`. Écrit dans `Inbox.md`.
  La croix range l'app près de l'horloge (option `closeToTray`) ; « Quitter » de l'icône enregistre tout puis quitte.
- Écran « Aujourd'hui » (`WelcomeScreen`) : note du jour `Journal/AAAA-MM-JJ.md` (Ctrl+Alt+D), tâches (`lib/tasks.ts`), activité.
- Propriétés (frontmatter) : `lib/properties.ts` + `PropertiesPanel` ; YAML replié en pastille dans l'aperçu (`editor/hideFrontmatter.ts`).
- Vues tableau / Kanban (`DatabaseView`, Ctrl+Alt+B), snippets (`SnippetsView`, Ctrl+Alt+S), recherche/remplacement vault
  (`SearchPanel` + `lib/vaultSearch.ts`, Ctrl+Maj+H), modèles `_templates` (`lib/templates.ts`).
- Écriture : barre flottante (`FloatingToolbar`), blocs déplaçables (`editor/blockDrag.ts`), mode Lecture (Ctrl+E),
  Ctrl+clic lien = volet droit, images `![[x.png]]` + fichiers glissés depuis Windows → `_assets` (`lib/assets.ts`, commande Rust `import_asset`).
- Mails (`MailView`, `lib/mail.ts`, Ctrl+Alt+M) : Gmail en IMAP via `src-tauri/src/mail.rs` (crates imap + native-tls,
  mailparse) ; mot de passe d'application dans le Gestionnaire d'identification Windows (crate keyring, service
  « SecondBrain.Mail ») ; `mail.json` (dossier de l'app) = adresses / noms / couleurs seulement. HTML affiché dans une
  iframe sandbox sans scripts, images affichées (réglage pour les bloquer). « Enregistrer en fiche » → `Mails/` du vault.
  Envoi : `mail_send` (crate lettre, smtp.gmail.com, même mot de passe), `MailCompose` (nouveau / répondre / à tous /
  transférer avec PJ d'origine), envoi différé 5 s annulable (minuteur dans un ref : jamais d'envoi dans un setState),
  signature par compte (`signature` dans mail.json), brouillon `secondBrain.mailDraft`. Préchargement des mails sur une
  2e connexion IMAP (voie « #bg »), cache mémoire dans `lib/mail.ts`.
- Tableau blanc libre façon OneNote (Notes › Tableau, `notesView = "canvas"`) : `BoardView` + `lib/board.ts` ; un fichier
  `.tableau` (JSON) par tableau dans `Tableaux/` du vault, fichiers joints / images collées dans `Tableaux/_fichiers/`
  (commandes Rust `board_import_file`, `board_save_image`, `board_open_file` dans `src-tauri/src/board.rs`).
  Texte riche (contentEditable + execCommand, HTML nettoyé), stylo / surligneur / gomme, formes, images, fichiers,
  fiches ; annuler / rétablir ; fond blanc / quadrillé / lignes / points / sombre. Supprimer = corbeille du vault.
- Tri de l'Inbox (`InboxTriage`, bouton « Trier » du bloc Inbox, palette) : une idée à la fois → fiche (`Idées/`), tâche
  ou ligne de la note du jour, archive (`Inbox - archives.md`) ; jamais d'effacement. `parseInbox` testé.
- Statut Discord (Rich Presence) : `src-tauri/src/discord.rs` (crate discord-rich-presence, fil dédié + reconnexion),
  `lib/discordPresence.ts` (statut selon la vue, titre de fiche seulement si `showTitle`), réglages `DiscordSettings` dans
  Intégrations (pref `discord` : enabled, appId de l'application créée sur le portail Discord, showTitle). Pas de partage.
- Accueil : « Bonsoir, pseudo » (pref `displayName`, sinon commande Rust `user_name`), phrase du jour adaptée.
- Pas d'assistant IA intégré (retiré) : l'IA passe par le serveur MCP ci-dessous (Claude Desktop, etc.).
- Sauvegarde quotidienne du vault en zip (7 jours) : `src-tauri/src/backup.rs`.
- « Mes applications » (`lib/webApps.ts`, `WebAppsModal`, apps dans `ToolRail`) : aucune app proposée d'office ; icône
  personnalisée par app (`icon` = data URL 96 px via `toIcon` de HomeDock, ou emoji ; vide = favicon du site, `AppIcon`).
  N'importe quel site ouvert dans une
  fenêtre `webapp-<id>` créée par `src-tauri/src/webapps.rs`. Ces fenêtres ne sont PAS dans les capabilities → aucun
  accès IPC / disque. La commande doit rester `async` (sinon page blanche sous Windows).
- Dashboard (`WelcomeScreen`, styles `bento.css`) : blocs `HOME_WIDGETS`, prefs `dashOrder` / `dashOff` / `dashSize` (colonnes sur 12)
  / `dashColor` / `dashLayout`. Surface libre `WidgetGrid.tsx` : blocs déplaçables et redimensionnables comme des fenêtres
  (24 colonnes × rangées de 10 px, les blocs touchés sont poussés vers le bas ; une colonne sous 700 px).
  Volume général Windows : commandes `media_volume` / `media_set_volume` (music.rs, Core Audio).
  Météo `HomeWeather` (Open-Meteo, sans clé, pref `weather`), dock `HomeDock` (pref `dock`, dossiers via commande Rust `open_folder`).
  Décors animés des thèmes Deep Space / Obsidian / OLED (damas) / Aurore / Synthwave / Abysses : `components/ThemeFx.tsx`
  + `themes-fx.css` (`.tfx-*`). Aurore = shader WebGL `AuroraGL.tsx` (demi-résolution, 30 i/s, monté seulement si actif). Thème « Personnalisé » (id `custom`, clé `secondBrain.customTheme`) : `CustomThemeEditor`,
  fond image / GIF / vidéo copié dans `$APPCONFIG/theme` (`lib/customBg.ts`, permission `fs:allow-write-file` limitée à $APPCONFIG).
  Dock : icône perso (`icon` = data URL 96 px ou emoji).
- App « Jeux » (section `games`, case dans le lanceur, onglet épinglable « games ») : `src-tauri/src/games.rs` détecte les jeux
  INSTALLÉS sans compte (Steam : libraryfolders.vdf + appmanifest ; Epic : manifestes .item de ProgramData ; GOG / Ubisoft :
  registre ; EA / Battle.net : entrées « Programmes installés » de l'éditeur ; Riot : Metadata/*.live + product_settings) ;
  `games_launch` n'ouvre que steam:// / com.epicgames.launcher:// / uplay:// ou un .exe/.lnk/.url existant.
  Front : `lib/games.ts` (clé `secondBrain.games` : favoris, cachés, noms, jaquettes perso 300×450, dernière partie,
  jeux ajoutés à la main) + `GamesView.tsx` / `games.css`. Jaquettes : Steam (CDN Steam), Epic (cache local
  `Catalog/catcache.bin`, base64 + JSON, `keyImages` DieselGameBoxTall / DieselGameBox), icône Riot (`<produit>.live.ico`) ;
  les autres via `games_find_covers` (recherche boutique Steam par titre, côté Rust avec `reqwest` 0.13 sans fournisseur
  TLS + `rustls` ring, comme le module de mise à jour ; titre exact ou presque identique, jamais un DLC) ; résultats gardés
  dans `found` (refaits pour les jeux sans image avec « Actualiser »). Sinon carte aux couleurs du launcher.
- Musique universelle (`src-tauri/src/music.rs`, `lib/nowPlaying.ts`, `MusicPlayer`) : commandes multimédia Windows (SMTC),
  marche avec toute app qui s'y déclare (Spotify, navigateurs…). Le vieux « Lecteur Windows Media hérité » ne s'y déclare pas.
- Serveur MCP : `second-brain-app.exe --mcp` (`src-tauri/src/mcp.rs`, aiguillage dans `main.rs` avant Tauri) ; lecture seule
  sur le vault + `extraFolders` de `%APPDATA%\com.lix.secondbrain\mcp.json` (écrit par `ClaudeConnectModal`), `add_to_inbox` si `allowWrite`.
  Tester : envoyer des lignes JSON-RPC sur stdin (initialize, tools/list, tools/call).
- Qualité : `ErrorBoundary`, éditeur et 3D chargés à la demande, tests `npm test` (Vitest, `src/lib/__tests__`), CI `.github/workflows/ci.yml`.
- Scripts node en heredoc : les antislashs (`\n`, `\\d`…) y sont mangés → utiliser l'outil d'édition pour ces lignes.

## Réglages, fermeture, mises à jour

- Réglages : toutes les clés `secondBrain.*` du localStorage sont recopiées dans `%APPDATA%\com.lix.secondbrain\reglages.json`
  (`src/lib/persist.ts`), rechargées dans `main.tsx` AVANT d'importer l'App.
- Fermeture : un seul écouteur Tauri (`src/lib/closeGuard.ts`, `onBeforeClose`) ; sauvegarde auto des fiches (option palette).
- Dépôt unique et PUBLIC : `LixVIII/LixCore-SecondBrain` (code + versions publiées). Convention de nom : « LixCore-<Nom> ».
  Ne jamais y mettre de secret ni de donnée perso ; commits signés avec l'adresse masquée
  `195803392+LixVIII@users.noreply.github.com` (réglée dans la config git du dépôt). L'ancien dépôt privé
  `second-brain-app` n'est plus utilisé (remote `prive`).
- Mises à jour : plugin updater, endpoint = `LixCore-SecondBrain/releases/latest/download/latest.json` (l'ancien nom
  `second-brain-releases` redirige : les apps déjà installées continuent de se mettre à jour).
  Publier : monter la version (package.json, tauri.conf.json, Cargo.toml), commit, `git tag vX.Y.Z`, `git push origin vX.Y.Z`
  → `.github/workflows/release.yml` construit, signe et publie dans le même dépôt (jeton automatique `GITHUB_TOKEN`).
  Patch notes : `notes-de-version/vX.Y.Z.md` (texte de la release et de la mise à jour), à écrire avant de pousser le tag.
  Clé privée : `%USERPROFILE%\.tauri\second-brain-app.key` (jamais dans le dépôt ; secret GitHub `TAURI_SIGNING_PRIVATE_KEY`).
- Installateur : **NSIS seulement** (`bundle.targets: ["nsis"]`). Avec le MSI en plus, la mise à jour d'une app
  installée par le .exe téléchargeait le .msi (entrée `windows-x86_64` de latest.json) et installait une 2e copie.
- Tester l'updater : mettre temporairement une version plus basse dans tauri.conf.json en dev (penser à la remettre).
  L'instance unique est désactivée en dev (`not(debug_assertions)`) pour tourner à côté de l'app installée.

## Permissions Tauri

Le disque n'est accessible que dans `$APPCONFIG` et dans les vaults choisis avec « Changer de dossier » : le choix passe par la
commande Rust `choose_vault` (`src-tauri/src/lib.rs`), qui autorise le dossier et le retient dans `%LOCALAPPDATA%\com.lix.secondbrain\vaults-autorises.json`.
Vault par défaut : commande Rust `default_vault` (premier vault retenu sur ce PC, sinon `Documents\Second Brain` créé),
lue au démarrage par `initDefaultVault` (`lib/vault.ts`). App partagée avec des proches : aucun chemin ni donnée perso dans le code.
Ne pas remettre de chemins larges (`**`, `C:/**`) dans `src-tauri/capabilities/default.json`.
Le dossier des réglages est aussi autorisé côté Rust, sous son chemin réel : lancée depuis Claude (app du Store),
l'app voit `AppData` redirigé vers `%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming` (même fichier par fichier),
et le scope fs compare le chemin réel. Les messages `console.*` du front s'affichent dans le terminal de `tauri dev`.
Toute nouvelle API fs utilisée côté front doit y être ajoutée, puis `tauri dev` relancé.
