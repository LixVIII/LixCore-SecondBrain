//! Tableaux blancs (cahier libre façon OneNote) : fichiers joints et images collées, rangés dans
//! `<vault>/Tableaux/_fichiers/`. Seuls les vaults autorisés sont acceptés, et un fichier n'est
//! ouvert que s'il se trouve bien dans le vault.

use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine;
use tauri::AppHandle;

const FILES_DIR: &str = "Tableaux/_fichiers";
const MAX_SIZE: u64 = 300 * 1024 * 1024;

fn safe_stem(s: &str) -> String {
    let t: String = s.chars().map(|c| if r#"\/:*?"<>|[]#^"#.contains(c) || c.is_control() { '-' } else { c }).collect();
    let t = t.trim().trim_matches('.').to_string();
    if t.is_empty() { "fichier".into() } else { t }
}

/// Nom libre dans le dossier des fichiers de tableaux (« photo.png », « photo-2.png »…).
fn unique(dir: &Path, stem: &str, ext: &str) -> String {
    let dot = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    let mut name = format!("{stem}{dot}");
    let mut i = 2;
    while dir.join(&name).exists() {
        name = format!("{stem}-{i}{dot}");
        i += 1;
    }
    name
}

fn files_dir(vault: &str) -> Result<PathBuf, String> {
    let dir = Path::new(vault).join(FILES_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Copie un fichier du PC (glissé ou choisi) ; renvoie son chemin relatif au vault.
#[tauri::command]
pub async fn board_import_file(app: AppHandle, vault: String, src: String) -> Result<String, String> {
    if !crate::is_allowed_vault(&app, &vault) {
        return Err("vault non autorisé".into());
    }
    let src = PathBuf::from(&src);
    let meta = fs::metadata(&src).map_err(|e| format!("Fichier illisible : {e}"))?;
    if !meta.is_file() {
        return Err("Seuls les fichiers peuvent être ajoutés (pas les dossiers).".into());
    }
    if meta.len() > MAX_SIZE {
        return Err("Fichier trop lourd (300 Mo maximum).".into());
    }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let stem = safe_stem(src.file_stem().and_then(|s| s.to_str()).unwrap_or("fichier"));
    let dir = files_dir(&vault)?;
    let name = unique(&dir, &stem, &ext);
    fs::copy(&src, dir.join(&name)).map_err(|e| e.to_string())?;
    Ok(format!("{FILES_DIR}/{name}"))
}

/// Enregistre une image collée (presse-papiers) ; renvoie son chemin relatif au vault.
#[tauri::command]
pub async fn board_save_image(app: AppHandle, vault: String, name: String, data: String) -> Result<String, String> {
    if !crate::is_allowed_vault(&app, &vault) {
        return Err("vault non autorisé".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_SIZE {
        return Err("Image trop lourde.".into());
    }
    let p = Path::new(&name);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("png").to_lowercase();
    let stem = safe_stem(p.file_stem().and_then(|s| s.to_str()).unwrap_or("image"));
    let dir = files_dir(&vault)?;
    let file = unique(&dir, &stem, &ext);
    fs::write(dir.join(&file), bytes).map_err(|e| e.to_string())?;
    Ok(format!("{FILES_DIR}/{file}"))
}

/// Ouvre un fichier joint avec l'application de Windows (seulement s'il est dans le vault).
#[tauri::command]
pub async fn board_open_file(app: AppHandle, vault: String, rel: String) -> Result<(), String> {
    if !crate::is_allowed_vault(&app, &vault) {
        return Err("vault non autorisé".into());
    }
    let root = fs::canonicalize(&vault).map_err(|e| e.to_string())?;
    let path = fs::canonicalize(Path::new(&vault).join(&rel)).map_err(|_| "Fichier introuvable".to_string())?;
    if !path.starts_with(&root) || !path.is_file() {
        return Err("Fichier hors du vault".into());
    }
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())
}
