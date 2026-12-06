//! App « Jeux » : réunit les jeux installés de tous les launchers (Steam, Epic Games, GOG,
//! Ubisoft Connect, EA, Battle.net, Riot) en lisant leurs fichiers et le registre Windows.
//! Aucun compte, aucun mot de passe, rien n'est envoyé sur Internet. Le lancement passe par le
//! launcher du jeu (sauvegardes, succès, anti-triche) ou, à défaut, par l'exécutable du jeu.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone)]
pub struct Game {
    /// Identifiant stable : "<launcher>:<id du launcher>".
    id: String,
    name: String,
    /// steam | epic | gog | ubisoft | ea | battlenet | riot
    launcher: String,
    /// Ce qu'on ouvre pour jouer : une adresse du launcher (steam://…) ou un .exe.
    launch: String,
    /// Arguments pour un .exe (Riot), sinon vide.
    args: Vec<String>,
    /// Jaquette connue (Steam : CDN officiel), sinon vide.
    cover: String,
    /// Bannière horizontale (Steam, Epic), sinon vide.
    banner: String,
    /// Icône du jeu (data URL), quand le launcher en garde une (Riot), sinon vide.
    icon: String,
    install_dir: String,
}

/* ---------------- petits outils ---------------- */

/// Lecteur de fichiers VDF de Steam (clés / valeurs entre guillemets, blocs { }) : on aplatit
/// en paires (chemin, valeur), par exemple ("libraryfolders/0/path", "D:\\SteamLibrary").
fn vdf_pairs(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut stack: Vec<String> = Vec::new();
    let mut pending: Option<String> = None;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                let mut s = String::new();
                while let Some(d) = chars.next() {
                    if d == '\\' {
                        if let Some(e) = chars.next() {
                            s.push(e);
                        }
                    } else if d == '"' {
                        break;
                    } else {
                        s.push(d);
                    }
                }
                match pending.take() {
                    None => pending = Some(s),
                    Some(k) => {
                        let path = if stack.is_empty() { k } else { format!("{}/{}", stack.join("/"), k) };
                        out.push((path.to_lowercase(), s));
                    }
                }
            }
            '{' => {
                if let Some(k) = pending.take() {
                    stack.push(k.to_lowercase());
                }
            }
            '}' => {
                stack.pop();
                pending = None;
            }
            '/' if chars.peek() == Some(&'/') => {
                for d in chars.by_ref() {
                    if d == '\n' {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

fn exists(p: &str) -> bool {
    !p.is_empty() && Path::new(p).exists()
}

/* ---------------- registre Windows ---------------- */

#[cfg(windows)]
mod reg {
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE,
    };

    pub struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe {
                let _ = RegCloseKey(self.0);
            }
        }
    }

    pub fn open(machine: bool, path: &str) -> Option<Key> {
        let root = if machine { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER };
        let mut h = HKEY::default();
        let p = HSTRING::from(path);
        let r = unsafe { RegOpenKeyExW(root, PCWSTR(p.as_ptr()), Some(0), KEY_READ | KEY_WOW64_64KEY, &mut h) };
        (r == ERROR_SUCCESS).then_some(Key(h))
    }

    impl Key {
        pub fn sub(&self, name: &str) -> Option<Key> {
            let mut h = HKEY::default();
            let p = HSTRING::from(name);
            let r = unsafe { RegOpenKeyExW(self.0, PCWSTR(p.as_ptr()), Some(0), KEY_READ | KEY_WOW64_64KEY, &mut h) };
            (r == ERROR_SUCCESS).then_some(Key(h))
        }
        pub fn subkeys(&self) -> Vec<String> {
            let mut out = Vec::new();
            for i in 0..4096u32 {
                let mut buf = [0u16; 512];
                let mut len = buf.len() as u32;
                let r = unsafe { RegEnumKeyExW(self.0, i, Some(PWSTR(buf.as_mut_ptr())), &mut len, None, None, None, None) };
                if r != ERROR_SUCCESS {
                    break;
                }
                out.push(String::from_utf16_lossy(&buf[..len as usize]));
            }
            out
        }
        pub fn string(&self, name: &str) -> Option<String> {
            let n = HSTRING::from(name);
            let mut kind = REG_VALUE_TYPE::default();
            let mut size = 0u32;
            unsafe {
                if RegQueryValueExW(self.0, PCWSTR(n.as_ptr()), None, Some(&mut kind), None, Some(&mut size)) != ERROR_SUCCESS || size == 0 {
                    return None;
                }
                if kind != REG_SZ && kind != REG_EXPAND_SZ {
                    return None;
                }
                let mut buf = vec![0u8; size as usize + 2];
                if RegQueryValueExW(self.0, PCWSTR(n.as_ptr()), None, None, Some(buf.as_mut_ptr()), Some(&mut size)) != ERROR_SUCCESS {
                    return None;
                }
                let wide: Vec<u16> = buf.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).collect();
                Some(String::from_utf16_lossy(&wide))
            }
        }
    }
}

/* ---------------- Steam ---------------- */

#[cfg(windows)]
fn steam_root() -> Option<PathBuf> {
    let from_reg = reg::open(false, r"Software\Valve\Steam").and_then(|k| k.string("SteamPath"));
    let from_reg2 = reg::open(true, r"SOFTWARE\WOW6432Node\Valve\Steam").and_then(|k| k.string("InstallPath"));
    [from_reg, from_reg2, Some(r"C:\Program Files (x86)\Steam".to_string())]
        .into_iter()
        .flatten()
        .map(|p| PathBuf::from(p.replace('/', "\\")))
        .find(|p| p.join("steamapps").is_dir())
}

#[cfg(windows)]
fn scan_steam(out: &mut Vec<Game>) {
    let Some(root) = steam_root() else { return };
    let mut libs = vec![root.clone()];
    if let Ok(t) = fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")) {
        for (k, v) in vdf_pairs(&t) {
            if k.ends_with("/path") {
                let p = PathBuf::from(v.replace("\\\\", "\\"));
                if !libs.contains(&p) {
                    libs.push(p);
                }
            }
        }
    }
    // Outils de Steam (pilotes, Proton, redistribuables…) : pas des jeux
    let tool = |name: &str, id: &str| {
        let n = name.to_lowercase();
        id == "228980" || n.contains("redistributable") || n.starts_with("proton") || n.contains("steam linux runtime") || n.contains("steamworks") || n.contains("steamvr")
    };
    for lib in libs {
        let Ok(rd) = fs::read_dir(lib.join("steamapps")) else { continue };
        for e in rd.flatten() {
            let f = e.file_name().to_string_lossy().to_string();
            if !(f.starts_with("appmanifest_") && f.ends_with(".acf")) {
                continue;
            }
            let Ok(t) = fs::read_to_string(e.path()) else { continue };
            let kv = vdf_pairs(&t);
            let get = |k: &str| kv.iter().find(|(a, _)| a == k).map(|(_, b)| b.clone()).unwrap_or_default();
            let id = get("appstate/appid");
            let name = get("appstate/name");
            if id.is_empty() || name.is_empty() || tool(&name, &id) {
                continue;
            }
            let dir = lib.join("steamapps").join("common").join(get("appstate/installdir"));
            out.push(Game {
                id: format!("steam:{id}"),
                name,
                launcher: "steam".into(),
                launch: format!("steam://rungameid/{id}"),
                args: vec![],
                cover: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900.jpg"),
                banner: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/header.jpg"),
                icon: String::new(),
                install_dir: dir.to_string_lossy().to_string(),
            });
        }
    }
}

/* ---------------- Epic Games ---------------- */

/// Jaquettes Epic : le launcher garde en cache (base64 + JSON) le catalogue de tes jeux, avec
/// les liens de leurs images officielles. id du catalogue → (affiche, bannière).
fn epic_images() -> std::collections::HashMap<String, (String, String)> {
    use base64::Engine;
    let mut map = std::collections::HashMap::new();
    let Ok(raw) = fs::read(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Catalog\catcache.bin") else { return map };
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(raw.trim_ascii()) else { return map };
    let Ok(items) = serde_json::from_slice::<Vec<serde_json::Value>>(&bytes) else { return map };
    for it in items {
        let Some(id) = it.get("id").and_then(|x| x.as_str()) else { continue };
        let imgs = it.get("keyImages").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let pick = |kind: &str| imgs.iter().find(|k| k.get("type").and_then(|t| t.as_str()) == Some(kind)).and_then(|k| k.get("url")).and_then(|u| u.as_str()).unwrap_or("").to_string();
        let tall = pick("DieselGameBoxTall");
        let wide = pick("DieselGameBox");
        if !tall.is_empty() || !wide.is_empty() {
            map.insert(id.to_string(), (tall, wide));
        }
    }
    map
}

fn scan_epic(out: &mut Vec<Game>) {
    let images = epic_images();
    let dir = Path::new(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests");
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if e.path().extension().and_then(|x| x.to_str()) != Some("item") {
            continue;
        }
        let Ok(t) = fs::read_to_string(e.path()) else { continue };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) else { continue };
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        if v.get("bIsIncompleteInstall").and_then(|x| x.as_bool()) == Some(true) {
            continue;
        }
        // Les manifestes « non jeux » (plugins Unreal, moteurs…) n'ont pas la catégorie games
        let cats = v.get("AppCategories").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|c| c.as_str()).collect::<Vec<_>>()).unwrap_or_default();
        if !cats.is_empty() && !cats.contains(&"games") {
            continue;
        }
        let name = s("DisplayName");
        let (ns, item, app) = (s("CatalogNamespace"), s("CatalogItemId"), s("AppName"));
        if name.is_empty() || app.is_empty() {
            continue;
        }
        out.push(Game {
            id: format!("epic:{app}"),
            name,
            launcher: "epic".into(),
            launch: format!("com.epicgames.launcher://apps/{ns}%3A{item}%3A{app}?action=launch&silent=true"),
            args: vec![],
            // images officielles en taille raisonnable (le CDN Epic redimensionne à la volée)
            cover: images.get(&item).map(|(t, _)| t.clone()).filter(|u| !u.is_empty()).map(|u| format!("{u}?h=600&resize=1&w=400")).unwrap_or_default(),
            banner: images.get(&item).map(|(_, w)| w.clone()).filter(|u| !u.is_empty()).map(|u| format!("{u}?h=360&resize=1&w=640")).unwrap_or_default(),
            icon: String::new(),
            install_dir: s("InstallLocation"),
        });
    }
}

/* ---------------- GOG, Ubisoft, EA, Battle.net (registre) ---------------- */

#[cfg(windows)]
fn scan_gog(out: &mut Vec<Game>) {
    let Some(k) = reg::open(true, r"SOFTWARE\WOW6432Node\GOG.com\Games") else { return };
    for id in k.subkeys() {
        let Some(g) = k.sub(&id) else { continue };
        let name = g.string("gameName").unwrap_or_default();
        let exe = g.string("exe").unwrap_or_default();
        if name.is_empty() || !exists(&exe) {
            continue;
        }
        out.push(Game {
            id: format!("gog:{id}"),
            name,
            launcher: "gog".into(),
            launch: exe,
            args: vec![],
            cover: String::new(),
            banner: String::new(),
            icon: String::new(),
            install_dir: g.string("path").unwrap_or_default(),
        });
    }
}

#[cfg(windows)]
fn scan_ubisoft(out: &mut Vec<Game>) {
    let Some(k) = reg::open(true, r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") else { return };
    for id in k.subkeys() {
        let Some(g) = k.sub(&id) else { continue };
        let dir = g.string("InstallDir").unwrap_or_default();
        if !exists(&dir) {
            continue;
        }
        let name = Path::new(dir.trim_end_matches(['/', '\\'])).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        out.push(Game {
            id: format!("ubisoft:{id}"),
            name,
            launcher: "ubisoft".into(),
            launch: format!("uplay://launch/{id}/0"),
            args: vec![],
            cover: String::new(),
            banner: String::new(),
            icon: String::new(),
            install_dir: dir,
        });
    }
}

/// Jeux EA et Blizzard : entrées « Programmes installés » de l'éditeur (le launcher se lance seul
/// quand on démarre le jeu).
#[cfg(windows)]
fn scan_uninstall(out: &mut Vec<Game>) {
    for path in [r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall", r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"] {
        let Some(k) = reg::open(true, path) else { continue };
        for sub in k.subkeys() {
            let Some(g) = k.sub(&sub) else { continue };
            let publisher = g.string("Publisher").unwrap_or_default().to_lowercase();
            let launcher = if publisher.contains("electronic arts") {
                "ea"
            } else if publisher.contains("blizzard") {
                "battlenet"
            } else {
                continue;
            };
            let name = g.string("DisplayName").unwrap_or_default();
            let lname = name.to_lowercase();
            // les launchers eux-mêmes ne sont pas des jeux
            if name.is_empty() || lname == "ea app" || lname.contains("battle.net") || lname.contains("origin") {
                continue;
            }
            let icon = g.string("DisplayIcon").unwrap_or_default();
            let exe = icon.split(',').next().unwrap_or("").trim().trim_matches('"').to_string();
            if !exe.to_lowercase().ends_with(".exe") || !exists(&exe) {
                continue;
            }
            let id = format!("{launcher}:{sub}");
            if out.iter().any(|x| x.id == id) {
                continue;
            }
            out.push(Game {
                id,
                name,
                launcher: launcher.into(),
                launch: exe,
                args: vec![],
                cover: String::new(),
                banner: String::new(),
                icon: String::new(),
                install_dir: g.string("InstallLocation").unwrap_or_default(),
            });
        }
    }
}

/* ---------------- Riot (League of Legends, Valorant…) ---------------- */

fn scan_riot(out: &mut Vec<Game>) {
    let base = Path::new(r"C:\ProgramData\Riot Games");
    let Ok(t) = fs::read_to_string(base.join("RiotClientInstalls.json")) else { return };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) else { return };
    let client = ["rc_default", "rc_live"].iter().find_map(|k| v.get(*k).and_then(|x| x.as_str())).unwrap_or("").to_string();
    if !exists(&client) {
        return;
    }
    let Ok(rd) = fs::read_dir(base.join("Metadata")) else { return };
    for e in rd.flatten() {
        let folder = e.file_name().to_string_lossy().to_string(); // ex. « valorant.live »
        let Some((product, patchline)) = folder.split_once('.') else { continue };
        // version publique seulement (pas les serveurs de test « pbe » ni les dossiers de patch)
        if patchline != "live" {
            continue;
        }
        // installé ? le fichier de réglages du produit donne son dossier d'installation
        let installed = fs::read_dir(e.path()).ok().and_then(|files| {
            files.flatten().find(|f| f.file_name().to_string_lossy().ends_with(".product_settings.yaml")).and_then(|f| fs::read_to_string(f.path()).ok())
        });
        let dir = installed
            .as_deref()
            .and_then(|y| y.lines().find_map(|l| l.trim().strip_prefix("product_install_full_path:")))
            .map(|v| v.trim().trim_matches('"').replace('/', "\\"))
            .unwrap_or_default();
        if !exists(&dir) {
            continue;
        }
        let name = match product {
            "league_of_legends" => "League of Legends".to_string(),
            "valorant" => "VALORANT".to_string(),
            "bacon" => "Legends of Runeterra".to_string(),
            "lion" => "2XKO".to_string(),
            "teamfighttactics" => "Teamfight Tactics".to_string(),
            other => other.replace('_', " "),
        };
        out.push(Game {
            id: format!("riot:{product}"),
            name,
            launcher: "riot".into(),
            launch: client.clone(),
            args: vec![format!("--launch-product={product}"), format!("--launch-patchline={patchline}")],
            cover: String::new(),
            banner: String::new(),
            // le client Riot garde l'icône du jeu dans son dossier de métadonnées
            icon: fs::read(e.path().join(format!("{folder}.ico")))
                .ok()
                .map(|b| {
                    use base64::Engine;
                    format!("data:image/x-icon;base64,{}", base64::engine::general_purpose::STANDARD.encode(b))
                })
                .unwrap_or_default(),
            install_dir: dir,
        });
    }
}

/* ---------------- commandes ---------------- */

/// Liste des jeux installés, tous launchers confondus (triés par nom).
#[tauri::command]
pub async fn games_scan() -> Result<Vec<Game>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut out = Vec::new();
        #[cfg(windows)]
        {
            scan_steam(&mut out);
            scan_gog(&mut out);
            scan_ubisoft(&mut out);
            scan_uninstall(&mut out);
        }
        scan_epic(&mut out);
        scan_riot(&mut out);
        out.sort_by_key(|g| g.name.to_lowercase());
        out.dedup_by(|a, b| a.id == b.id);
        out
    })
    .await
    .map_err(|e| e.to_string())
}

/* ---------------- jaquettes manquantes : recherche par nom dans la boutique Steam ---------------- */

/// Titre réduit à ses lettres et chiffres (« Battlefield™ V » → « battlefieldv »).
pub(crate) fn norm_title(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

#[derive(serde::Deserialize)]
pub struct CoverQuery {
    id: String,
    name: String,
}

#[derive(Serialize)]
pub struct FoundCover {
    id: String,
    /// Jeu Steam correspondant (même titre), sinon 0.
    steam_id: u64,
    cover: String,
    banner: String,
}

/// Pour les jeux sans jaquette (Ubisoft, EA, GOG, Battle.net, ajoutés à la main…) : cherche le même
/// titre dans la boutique Steam (recherche publique, sans compte ni clé) et renvoie ses images.
/// Seul le nom du jeu est envoyé. Un titre différent n'est jamais accepté (pas de fausse jaquette).
#[tauri::command]
pub async fn games_find_covers(items: Vec<CoverQuery>) -> Result<Vec<FoundCover>, String> {
    let _ = rustls::crypto::ring::default_provider().install_default(); // déjà installé : sans effet
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(8)).build().map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for q in items.into_iter().take(80) {
        let want = norm_title(&q.name);
        let mut found = FoundCover { id: q.id.clone(), steam_id: 0, cover: String::new(), banner: String::new() };
        if want.len() >= 2 {
            // recherche du titre complet, puis sans son dernier mot (« … Siege X » → « … Siege »)
            let words: Vec<&str> = q.name.split_whitespace().collect();
            let mut terms = vec![q.name.clone()];
            if words.len() >= 3 {
                terms.push(words[..words.len() - 1].join(" "));
            }
            for term in terms {
                if found.steam_id != 0 {
                    break;
                }
                let Ok(url) = reqwest::Url::parse_with_params("https://store.steampowered.com/api/storesearch/", &[("term", term.as_str()), ("l", "english"), ("cc", "US")]) else { continue };
                let Ok(r) = client.get(url).send().await else { continue };
                let Ok(v) = r.json::<serde_json::Value>().await else { continue };
                let list = v.get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                let name_of = |it: &serde_json::Value| it.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
                // 1) même titre exact ; 2) à défaut, titre presque identique (une ou deux lettres de plus ou
                // de moins à la fin, ex. « Siege X » / « Siege »), jamais un DLC, pack ou bande-son
                let extra = ["pack", "soundtrack", "dlc", "season pass", "year pass", "texture", "bundle", "upgrade", "access"];
                let hit = list.iter().find(|it| norm_title(&name_of(it)) == want).or_else(|| {
                    list.iter().find(|it| {
                        let n = name_of(it);
                        let ln = n.to_lowercase();
                        let t = norm_title(&n);
                        !extra.iter().any(|w| ln.contains(w)) && t.len() >= 6 && (want.starts_with(&t) || t.starts_with(&want)) && want.len().abs_diff(t.len()) <= 2
                    })
                });
                if let Some(id) = hit.and_then(|h| h.get("id")).and_then(|i| i.as_u64()) {
                    found.steam_id = id;
                    found.cover = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900.jpg");
                    found.banner = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/header.jpg");
                }
            }
        }
        out.push(found);
    }
    Ok(out)
}

/// Lance un jeu : adresse d'un launcher connu, ou exécutable existant (jeu ajouté à la main).
/// Tout le reste est refusé.
#[tauri::command]
pub async fn games_launch(target: String, args: Vec<String>) -> Result<(), String> {
    const SCHEMES: [&str; 3] = ["steam://", "com.epicgames.launcher://", "uplay://"];
    if SCHEMES.iter().any(|s| target.starts_with(s)) {
        return tauri_plugin_opener::open_url(&target, None::<&str>).map_err(|e| e.to_string());
    }
    let p = Path::new(&target);
    let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
    if !p.is_file() || !matches!(ext.as_str(), "exe" | "lnk" | "url" | "bat") {
        return Err("Ce jeu est introuvable (désinstallé ou déplacé ?)".into());
    }
    if ext == "exe" {
        let dir = p.parent().map(Path::to_path_buf).unwrap_or_default();
        std::process::Command::new(p).args(&args).current_dir(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
    } else {
        tauri_plugin_opener::open_path(p, None::<&str>).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lit_les_fichiers_vdf_de_steam() {
        // dans les fichiers de Steam, les antislashs sont doublés
        let t = r#""libraryfolders" { "0" { "path" "C:\\Program Files (x86)\\Steam" } "1" { "path" "D:\\SteamLibrary" } }"#;
        let kv = vdf_pairs(t);
        assert!(kv.contains(&("libraryfolders/0/path".into(), r"C:\Program Files (x86)\Steam".into())));
        assert!(kv.contains(&("libraryfolders/1/path".into(), r"D:\SteamLibrary".into())));
    }

    #[test]
    fn compare_les_titres_sans_symboles() {
        assert_eq!(norm_title("Battlefield™ V"), norm_title("Battlefield V"));
        assert_eq!(norm_title("Tom Clancy's Rainbow Six® Siege X"), norm_title("Tom Clancy's Rainbow Six Siege X"));
        assert_ne!(norm_title("Battlefield 1"), norm_title("Battlefield V"));
    }

    /// Détection réelle sur ce PC (à lancer à la main : cargo test -- --ignored --nocapture)
    #[test]
    #[ignore]
    fn detecte_les_jeux_de_ce_pc() {
        let games = tauri::async_runtime::block_on(games_scan()).unwrap();
        for g in &games {
            println!("{:10} {}", g.launcher, g.name);
        }
        println!("{} jeux", games.len());
    }
}

#[cfg(test)]
mod covers_live {
    /// Essai réel (réseau) : cargo test -- --ignored --nocapture covers_live
    #[test]
    #[ignore]
    fn trouve_les_jaquettes() {
        let games = tauri::async_runtime::block_on(super::games_scan()).unwrap();
        for g in games.iter().filter(|g| g.launcher != "steam") {
            println!("{:8} {:40} cover={} icon={}", g.launcher, g.name, !g.cover.is_empty(), !g.icon.is_empty());
        }
        let q: Vec<super::CoverQuery> = games
            .iter()
            .filter(|g| g.cover.is_empty())
            .map(|g| super::CoverQuery { id: g.id.clone(), name: g.name.clone() })
            .collect();
        for f in tauri::async_runtime::block_on(super::games_find_covers(q)).unwrap() {
            println!("steam ? {:30} -> {}", f.id, f.steam_id);
        }
    }
}
