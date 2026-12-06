//! « Mes applications » : n'importe quel site (Gmail, Notion, Agenda…) ouvert dans une fenêtre
//! de Second Brain. Ces fenêtres sont isolées : elles n'ont AUCUNE permission Tauri (elles ne
//! figurent pas dans les capabilities), donc aucun accès aux fiches ni au disque.
//! La connexion au site est retenue (profil WebView de l'app).

use tauri::{webview::NewWindowResponse, AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

/// Étiquette de fenêtre sûre à partir de l'identifiant de l'app.
fn label_of(id: &str) -> String {
    let clean: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').take(40).collect();
    format!("webapp-{clean}")
}

/// Ouvre l'app (ou ramène sa fenêtre au premier plan si elle est déjà ouverte).
#[tauri::command]
// Commande asynchrone : sous Windows, créer une fenêtre depuis une commande synchrone la bloque (page blanche).
pub async fn open_web_app(app: AppHandle, id: String, name: String, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "adresse invalide".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("seules les adresses web (https://) sont acceptées".into());
    }
    let label = label_of(&id);
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let title = format!("{} — Second Brain", name.chars().take(60).collect::<String>());
    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(parsed))
        .title(title)
        .inner_size(1240.0, 840.0)
        .min_inner_size(480.0, 360.0)
        .center()
        // Fenêtres secondaires du site (connexion, nouveau message…) : ouvertes normalement
        .on_new_window(|_url, _features| NewWindowResponse::Allow)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Ferme la fenêtre d'une app (quand on la retire de la liste).
#[tauri::command]
pub fn close_web_app(app: AppHandle, id: String) {
    if let Some(w) = app.get_webview_window(&label_of(&id)) {
        let _ = w.close();
    }
}
