//! Statut Discord (Rich Presence) : affiche sur le profil Discord ce que l'on fait dans
//! Second Brain (« Écrit une fiche », « Explore le 3D View »…). Mécanisme officiel de Discord :
//! dialogue local avec l'application Discord ouverte sur le PC (tube nommé), sans compte ni
//! mot de passe, rien n'est envoyé sur Internet par Second Brain.
//!
//! Un fil dédié garde la connexion : si Discord est fermé, il réessaie toutes les 15 s.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use tauri::State;

#[derive(Clone)]
struct Presence {
    app_id: String,
    details: String,
    state: String,
    start_ms: i64,
}

enum Msg {
    Set(Presence),
    Clear,
}

#[derive(Default)]
pub struct DiscordState {
    tx: Mutex<Option<Sender<Msg>>>,
    connected: Arc<AtomicBool>,
}

/// Application Discord intégrée et l'adresse de son logo sur le CDN de Discord : utiliser l'adresse
/// directe évite le cache des noms d'images (« logo » peut rester un « ? » pendant longtemps).
const BUILTIN_APP_ID: &str = "1574869839674343465";
const BUILTIN_LOGO: &str = "https://cdn.discordapp.com/app-assets/1574869839674343465/1574871465810067486.png";

fn apply(client: &mut DiscordIpcClient, p: &Presence) -> bool {
    // Application perso de l'utilisateur : image nommée « logo » dans ses Art Assets
    let image = if p.app_id == BUILTIN_APP_ID { BUILTIN_LOGO } else { "logo" };
    // « Regarde Second Brain » plutôt que « Joue à » ; le nom de l'app reste affiché dans le statut
    let mut act = activity::Activity::new()
        .activity_type(activity::ActivityType::Watching)
        .status_display_type(activity::StatusDisplayType::Name)
        .details(p.details.clone())
        .timestamps(activity::Timestamps::new().start(p.start_ms))
        .assets(activity::Assets::new().large_image(image).large_text("Second Brain"));
    if !p.state.is_empty() {
        act = act.state(p.state.clone());
    }
    client.set_activity(act).is_ok()
}

/// Boucle du fil Discord : applique le dernier statut demandé, se reconnecte au besoin.
fn run(rx: std::sync::mpsc::Receiver<Msg>, connected: Arc<AtomicBool>) {
    let mut client: Option<(String, DiscordIpcClient)> = None;
    let mut wanted: Option<Presence> = None;
    let mut dirty = false;
    loop {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(Msg::Set(p)) => {
                wanted = Some(p);
                dirty = true;
            }
            Ok(Msg::Clear) => {
                wanted = None;
                if let Some((_, c)) = client.as_mut() {
                    let _ = c.clear_activity();
                    let _ = c.close();
                }
                client = None;
                connected.store(false, Ordering::Relaxed);
                continue;
            }
            Err(RecvTimeoutError::Timeout) => {
                // Discord était fermé : on retente
                if wanted.is_some() && !connected.load(Ordering::Relaxed) {
                    dirty = true;
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
        // Plusieurs changements rapprochés : seul le dernier compte (Discord limite le rythme)
        while let Ok(m) = rx.try_recv() {
            match m {
                Msg::Set(p) => wanted = Some(p),
                Msg::Clear => wanted = None,
            }
        }
        let Some(p) = wanted.clone() else { continue };
        if !dirty {
            continue;
        }
        dirty = false;
        // Nouvel identifiant d'application : nouvelle connexion
        if client.as_ref().is_some_and(|(id, _)| *id != p.app_id) {
            if let Some((_, mut c)) = client.take() {
                let _ = c.close();
            }
        }
        if client.is_none() {
            let mut c = DiscordIpcClient::new(&p.app_id);
            if c.connect().is_ok() {
                client = Some((p.app_id.clone(), c));
            } else {
                connected.store(false, Ordering::Relaxed);
                continue;
            }
        }
        let ok = client.as_mut().map(|(_, c)| apply(c, &p)).unwrap_or(false);
        if !ok {
            // Discord a été fermé entre-temps : on réessaiera
            client = None;
        }
        connected.store(ok, Ordering::Relaxed);
        // Discord accepte au plus ~5 mises à jour / 20 s
        std::thread::sleep(Duration::from_secs(4));
    }
}

fn sender(state: &DiscordState) -> Sender<Msg> {
    let mut tx = state.tx.lock().unwrap();
    if let Some(s) = tx.as_ref() {
        return s.clone();
    }
    let (s, r) = channel();
    let connected = state.connected.clone();
    std::thread::Builder::new()
        .name("discord-presence".into())
        .spawn(move || run(r, connected))
        .expect("fil Discord");
    *tx = Some(s.clone());
    s
}

/// Met à jour le statut affiché sur Discord.
#[tauri::command]
pub fn discord_set(state: State<'_, DiscordState>, app_id: String, details: String, status: String, start_ms: i64) -> Result<(), String> {
    let app_id: String = app_id.chars().filter(|c| c.is_ascii_digit()).collect();
    if app_id.len() < 10 {
        return Err("Identifiant d'application Discord invalide (une longue suite de chiffres).".into());
    }
    let cut = |s: String| s.chars().take(120).collect::<String>();
    sender(&state)
        .send(Msg::Set(Presence { app_id, details: cut(details), state: cut(status), start_ms }))
        .map_err(|e| e.to_string())
}

/// Retire le statut (option désactivée, app quittée).
#[tauri::command]
pub fn discord_clear(state: State<'_, DiscordState>) {
    if let Some(s) = state.tx.lock().unwrap().as_ref() {
        let _ = s.send(Msg::Clear);
    }
}

/// Discord est-il joint en ce moment ?
#[tauri::command]
pub fn discord_connected(state: State<'_, DiscordState>) -> bool {
    state.connected.load(Ordering::Relaxed)
}
