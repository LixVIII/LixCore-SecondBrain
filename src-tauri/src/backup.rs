//! Sauvegarde de sécurité quotidienne du vault : une archive zip par jour, gardée 7 jours,
//! rangée hors du vault (`%LOCALAPPDATA%\com.lix.secondbrain\sauvegardes\<vault>\AAAA-MM-JJ.zip`).

use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

const KEEP: usize = 7;
/// Dossiers jamais sauvegardés (corbeille, dépôts git, dépendances, caches).
const SKIP: &[&str] = &[".trash", ".git", "node_modules", ".cache"];

fn backups_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|d| d.join("sauvegardes")).map_err(|e| e.to_string())
}

fn safe_name(vault: &str) -> String {
    let name = Path::new(vault).file_name().and_then(|n| n.to_str()).unwrap_or("vault");
    name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' }).collect()
}

fn add_dir(zip: &mut ZipWriter<File>, root: &Path, dir: &Path, opts: SimpleFileOptions) -> Result<u64, String> {
    let mut count = 0;
    let entries = fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            continue; // jamais de lien : pas de sortie du vault
        }
        let rel = path.strip_prefix(root).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
        if ft.is_dir() {
            if SKIP.contains(&name.as_str()) {
                continue;
            }
            zip.add_directory(format!("{rel}/"), opts).map_err(|e| e.to_string())?;
            count += add_dir(zip, root, &path, opts)?;
        } else if ft.is_file() {
            let mut buf = Vec::new();
            if File::open(&path).and_then(|mut f| f.read_to_end(&mut buf)).is_err() {
                continue; // fichier verrouillé : on passe
            }
            zip.start_file(rel, opts).map_err(|e| e.to_string())?;
            zip.write_all(&buf).map_err(|e| e.to_string())?;
            count += 1;
        }
    }
    Ok(count)
}

/// Crée la sauvegarde du jour (`day` = AAAA-MM-JJ) si elle n'existe pas encore.
/// Renvoie le chemin de l'archive, ou une chaîne vide si celle du jour existait déjà.
#[tauri::command]
pub async fn backup_vault(app: AppHandle, vault: String, day: String, force: bool) -> Result<String, String> {
    if !crate::is_allowed_vault(&app, &vault) {
        return Err("vault non autorisé".into());
    }
    let valid_day = day.len() == 10 && day.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
    if !valid_day {
        return Err("date invalide".into());
    }
    let dir = backups_root(&app)?.join(safe_name(&vault));
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let target = dir.join(format!("{day}.zip"));
        if target.exists() && !force {
            return Ok(String::new());
        }
        // Écrit dans un fichier temporaire, puis renomme : jamais d'archive à moitié écrite
        let tmp = dir.join(format!("{day}.zip.tmp"));
        let file = File::create(&tmp).map_err(|e| e.to_string())?;
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let root = PathBuf::from(&vault);
        add_dir(&mut zip, &root, &root, opts)?;
        zip.finish().map_err(|e| e.to_string())?;
        if target.exists() {
            let _ = fs::remove_file(&target);
        }
        fs::rename(&tmp, &target).map_err(|e| e.to_string())?;

        // On garde les 7 plus récentes
        let mut all: Vec<PathBuf> = fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("zip"))
            .collect();
        all.sort();
        if all.len() > KEEP {
            for old in &all[..all.len() - KEEP] {
                let _ = fs::remove_file(old);
            }
        }
        Ok(target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Ouvre le dossier des sauvegardes dans l'Explorateur.
#[tauri::command]
pub fn open_backups(app: AppHandle, vault: String) -> Result<(), String> {
    let dir = backups_root(&app)?.join(safe_name(&vault));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
