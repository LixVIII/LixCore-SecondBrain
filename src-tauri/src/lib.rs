mod backup;
mod games;
mod board;
mod discord;
mod mail;
mod sysmon;
mod webapps;
mod music;
pub mod mcp;
#[cfg(desktop)]
mod desktop;

use std::{
    fs,
    path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

/*
 * Accès au disque limité aux vaults choisis.
 *
 * L'interface ne peut lire et écrire que dans les dossiers que l'utilisateur a choisis
 * lui-même avec « Changer de dossier » (fenêtre de choix ouverte ici, côté Rust), plus le
 * dossier de config de l'app (réglages). La liste des vaults autorisés est gardée dans
 * le dossier local de l'app, hors de portée de l'interface, et rechargée au démarrage.
 */

const VAULTS_FILE: &str = "vaults-autorises.json";

fn store_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join(VAULTS_FILE))
}

fn load_vaults(app: &AppHandle) -> Vec<String> {
    store_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_vaults(app: &AppHandle, list: &[String]) -> Result<(), String> {
    let path = store_path(app).ok_or("dossier de l'app introuvable")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn same_path(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.replace('\\', "/").trim_end_matches('/').to_lowercase();
    norm(a) == norm(b)
}

/// Autorise un dossier, sous son chemin habituel ET sous son chemin réel (liens, dossiers
/// redirigés par Windows) : l'accès est vérifié sur le chemin réel.
fn allow_dir(app: &AppHandle, path: &Path) -> Result<(), String> {
    let scope = app.fs_scope();
    scope.allow_directory(path, true).map_err(|e| e.to_string())?;
    if let Ok(real) = fs::canonicalize(path) {
        let real = PathBuf::from(real.to_string_lossy().trim_start_matches(r"\\?\"));
        if real != path {
            scope.allow_directory(&real, true).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn allow(app: &AppHandle, path: &str) -> Result<(), String> {
    allow_dir(app, Path::new(path))
}

/// Autorise un vault et le retient pour les prochains démarrages.
fn remember(app: &AppHandle, path: &str) -> Result<(), String> {
    allow(app, path)?;
    let mut list = load_vaults(app);
    if !list.iter().any(|v| same_path(v, path)) {
        list.push(path.to_string());
        save_vaults(app, &list)?;
    }
    Ok(())
}

/// « Changer de dossier » : l'utilisateur choisit le vault, qui devient accessible.
#[tauri::command]
async fn choose_vault(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choisir le dossier du vault")
        .blocking_pick_folder();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let path = path.to_string_lossy().to_string();
    remember(&app, &path)?;
    Ok(Some(path))
}

/// Vault par défaut de CET utilisateur : le premier vault déjà retenu sur ce PC, sinon le dossier
/// « Documents\Second Brain », créé au besoin. Aucun chemin propre au développeur dans l'app.
#[tauri::command]
fn default_vault(app: AppHandle) -> Result<String, String> {
    if let Some(first) = load_vaults(&app).into_iter().find(|v| Path::new(v).is_dir()) {
        allow(&app, &first)?;
        return Ok(first);
    }
    let docs = app.path().document_dir().map_err(|e| e.to_string())?;
    let dir = docs.join("Second Brain");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.to_string_lossy().to_string();
    remember(&app, &path)?;
    Ok(path)
}

/// Nom de la session Windows (affiché dans « Bonsoir, … » tant qu'aucun pseudo n'est choisi).
#[tauri::command]
fn user_name() -> String {
    std::env::var("USERNAME").or_else(|_| std::env::var("USER")).unwrap_or_default()
}

/// Dock de l'accueil : ouvre un dossier local dans l'Explorateur. Refuse tout ce qui n'est pas
/// un dossier existant (jamais de programme lancé par ce biais).
#[tauri::command]
async fn open_folder(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.is_dir() {
        return Err("Dossier introuvable".into());
    }
    tauri_plugin_opener::open_path(p, None::<&str>).map_err(|e| e.to_string())
}

/// Le vault est-il accessible ? Au tout premier lancement de cette version (aucun vault
/// encore retenu), le vault déjà utilisé avant la mise à jour est repris automatiquement.
#[tauri::command]
fn vault_access(app: AppHandle, path: String) -> Result<bool, String> {
    let list = load_vaults(&app);
    if list.iter().any(|v| same_path(v, &path)) {
        return Ok(true);
    }
    if list.is_empty() && Path::new(&path).is_dir() {
        remember(&app, &path)?;
        return Ok(true);
    }
    Ok(false)
}

/// Ce vault a-t-il été choisi (et donc autorisé) par l'utilisateur ?
pub(crate) fn is_allowed_vault(app: &AppHandle, vault: &str) -> bool {
    load_vaults(app).iter().any(|v| same_path(v, vault))
}

/// Types de fichiers qu'on peut glisser dans une fiche (copiés dans _assets).
const ASSET_EXT: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "pdf", "mp4", "webm", "mov", "mp3", "wav", "ogg"];

/// Fichier glissé depuis Windows dans une fiche : copié dans `<vault>/_assets` (nom unique),
/// renvoie le nom donné. Seulement vers un vault autorisé, et seulement des médias.
#[tauri::command]
fn import_asset(app: AppHandle, src: String, vault: String) -> Result<String, String> {
    if !is_allowed_vault(&app, &vault) {
        return Err("vault non autorisé".into());
    }
    let src = PathBuf::from(&src);
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if !ASSET_EXT.contains(&ext.as_str()) {
        return Err(format!("type de fichier non pris en charge (.{ext})"));
    }
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("fichier").replace(['[', ']', '|', '#', '^'], "-");
    let dir = Path::new(&vault).join("_assets");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut name = format!("{stem}.{ext}");
    let mut i = 1;
    while dir.join(&name).exists() {
        name = format!("{stem}-{i}.{ext}");
        i += 1;
    }
    fs::copy(&src, dir.join(&name)).map_err(|e| e.to_string())?;
    Ok(name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Instance unique : relancer l'app réaffiche la fenêtre déjà ouverte (même cachée près de l'horloge).
    // Pas en dev : la version de test doit pouvoir tourner à côté de l'app installée.
    #[cfg(all(desktop, not(debug_assertions)))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| desktop::show_main(app)));
    builder
        .manage(sysmon::SysMon::default())
        .manage(mail::MailState::default())
        .manage(discord::DiscordState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Mises à jour automatiques (publiées sur le dépôt public second-brain-releases)
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
                desktop::setup(app)?;
            }
            let handle = app.handle().clone();
            // Dossier des réglages (reglages.json) : autorisé aussi sous son chemin réel, qui peut
            // différer quand Windows redirige AppData (app lancée depuis une app du Store)
            if let Ok(dir) = handle.path().app_config_dir() {
                let _ = fs::create_dir_all(&dir);
                if let Err(e) = allow_dir(&handle, &dir) {
                    eprintln!("[réglages] {} : {e}", dir.display());
                }
                // Windows peut aussi rediriger le FICHIER seul (copie propre à l'app qui l'a lancée)
                if let Some(real_dir) = fs::canonicalize(dir.join("reglages.json")).ok().and_then(|f| f.parent().map(Path::to_path_buf)) {
                    let _ = allow_dir(&handle, &real_dir);
                }
            }
            for vault in load_vaults(&handle) {
                if let Err(e) = allow(&handle, &vault) {
                    eprintln!("[vault] {vault} : {e}");
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            choose_vault,
            default_vault,
            vault_access,
            open_folder,
            user_name,
            import_asset,
            backup::backup_vault,
            backup::open_backups,
            sysmon::system_stats,
            webapps::open_web_app,
            webapps::close_web_app,
            board::board_import_file,
            discord::discord_set,
            discord::discord_clear,
            discord::discord_connected,
            board::board_save_image,
            board::board_open_file,
            mail::mail_accounts,
            mail::mail_add_account,
            mail::mail_update_account,
            mail::mail_remove_account,
            mail::mail_list,
            mail::mail_get,
            mail::mail_attachment,
            mail::mail_flag,
            mail::mail_move,
            mail::mail_send,
            music::media_now,
            music::media_control,
            music::media_seek,
            music::media_volume,
            music::media_set_volume,
            music::media_app_volume,
            music::media_set_app_volume,
            games::games_scan,
            games::games_launch,
            games::games_find_covers,
            mcp::mcp_info,
            #[cfg(desktop)]
            desktop::quit_app,
            #[cfg(desktop)]
            desktop::hide_capture,
            #[cfg(desktop)]
            desktop::open_capture
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
