//! Intégration au bureau Windows : icône près de l'horloge, capture rapide (Ctrl+Alt+N),
//! instance unique (relancer l'app réaffiche la fenêtre existante).

use std::{thread, time::Duration};

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub const CAPTURE: &str = "capture";

/// Réaffiche la fenêtre principale (depuis l'icône, une 2e instance…).
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Crée la mini-fenêtre de capture. Elle n'existe que le temps de s'en servir : une fenêtre
/// cachée garde tout un moteur web en mémoire (~250 Mo).
fn build_capture(app: &AppHandle) {
    let handle = app.clone();
    // Création hors du fil principal (sinon blocage sous Windows depuis une commande)
    tauri::async_runtime::spawn(async move {
        if handle.get_webview_window(CAPTURE).is_some() {
            return;
        }
        let built = WebviewWindowBuilder::new(&handle, CAPTURE, WebviewUrl::App("index.html#capture".into()))
            .title("Capture rapide")
            .inner_size(560.0, 168.0)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .center()
            .focused(true)
            .build();
        if let Err(e) = built {
            eprintln!("[capture] fenêtre impossible à créer : {e}");
        }
    });
}

/// Ouvre / ferme la mini-fenêtre de capture.
pub fn toggle_capture(app: &AppHandle) {
    let Some(w) = app.get_webview_window(CAPTURE) else {
        build_capture(app);
        return;
    };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        let _ = w.destroy();
    } else {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("capture-open", ());
    }
}

/// Quitter vraiment : la fenêtre principale enregistre d'abord (fiches, réglages), puis
/// appelle `quit_app`. Filet de sécurité : sortie forcée au bout de 4 s.
fn request_quit(app: &AppHandle) {
    if app.emit_to("main", "tray-quit", ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        handle.exit(0);
    });
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub async fn open_capture(app: AppHandle) {
    toggle_capture(&app);
}

/// Range la capture : la fenêtre est détruite pour libérer sa mémoire (recréée au prochain appel).
#[tauri::command]
pub async fn hide_capture(app: AppHandle) {
    if let Some(w) = app.get_webview_window(CAPTURE) {
        let _ = w.destroy();
    }
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    let handle = app.handle().clone();

    // Mini-fenêtre de capture : créée seulement à l'appel (raccourci global, icône, commande)

    // Raccourci global Ctrl+Alt+N (pris en compte même quand l'app est en arrière-plan)
    // Ctrl+Alt+N, ou Ctrl+Maj+Alt+N si une autre application l'a déjà pris
    let candidates = [
        Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyN),
        Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT | Modifiers::ALT), Code::KeyN),
    ];
    handle.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, shortcut, event| {
                if event.state() == ShortcutState::Pressed && candidates.contains(shortcut) {
                    toggle_capture(app);
                }
            })
            .build(),
    )?;
    if !candidates.iter().any(|k| handle.global_shortcut().register(*k).is_ok()) {
        eprintln!("[capture] aucun raccourci global disponible (Ctrl+Alt+N déjà pris)");
    }

    // Icône près de l'horloge
    let open = MenuItem::with_id(app, "open", "Ouvrir Second Brain", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", "Capture rapide\tCtrl+Alt+N", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &capture, &sep, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Second Brain")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "capture" => toggle_capture(app),
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
