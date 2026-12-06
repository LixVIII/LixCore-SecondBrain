//! Moniteur système local (widget du dashboard) : processeur, mémoire, disque du vault.
//! Lecture seule, rien n'est envoyé ailleurs.

use std::{path::Path, sync::Mutex};

use serde::Serialize;
use sysinfo::{Disks, System};
use tauri::State;

#[derive(Default)]
pub struct SysMon(Mutex<Option<System>>);

#[derive(Serialize)]
pub struct Stats {
    /// Utilisation du processeur (0..100). La première mesure peut valoir 0.
    cpu: f32,
    cores: usize,
    mem_used: u64,
    mem_total: u64,
    disk_used: u64,
    disk_total: u64,
    /// Lecteur mesuré (celui du vault), ex. « D:\ ».
    disk_name: String,
}

#[tauri::command]
pub fn system_stats(state: State<SysMon>, vault: Option<String>) -> Result<Stats, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(System::new().map_err(|e| e.to_string())?);
    }
    let sys = guard.as_mut().unwrap();
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    // Disque qui contient le vault (point de montage le plus long qui le préfixe), sinon le premier
    let disks = Disks::new_with_refreshed_list().map_err(|e| e.to_string())?;
    let target = vault.as_deref().map(|v| v.replace('/', "\\").to_lowercase());
    let disk = disks
        .iter()
        .filter(|d| {
            let m = d.mount_point().to_string_lossy().to_lowercase();
            target.as_ref().is_some_and(|t| t.starts_with(&m))
        })
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .or_else(|| disks.iter().find(|d| d.mount_point() == Path::new("C:\\")))
        .or_else(|| disks.iter().next());

    let (disk_used, disk_total, disk_name) = match disk {
        Some(d) => (
            d.total_space().saturating_sub(d.available_space()),
            d.total_space(),
            d.mount_point().to_string_lossy().to_string(),
        ),
        None => (0, 0, String::new()),
    };

    Ok(Stats {
        cpu: sys.global_cpu_usage(),
        cores: sys.cpus().len(),
        mem_used: sys.used_memory(),
        mem_total: sys.total_memory(),
        disk_used,
        disk_total,
        disk_name,
    })
}
