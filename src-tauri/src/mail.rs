//! Client mail intégré (Gmail) : boîte unifiée de plusieurs comptes.
//!
//! - Connexion IMAP (imap.gmail.com:993, TLS) avec un « mot de passe d'application » Google.
//! - Les mots de passe sont rangés dans le Gestionnaire d'identification de Windows (keyring),
//!   jamais dans les réglages ni dans le vault. Seuls l'adresse, le nom et la couleur de chaque
//!   compte sont écrits dans `mail.json` (dossier de l'app).
//! - Une connexion ouverte par compte est gardée en mémoire et rouverte si elle a expiré.

use std::collections::HashMap;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine;
use mailparse::{MailHeaderMap, ParsedMail};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

type Imap = imap::Session<native_tls::TlsStream<TcpStream>>;
type Slot = Arc<Mutex<Option<Imap>>>;

#[derive(Default)]
pub struct MailState(Arc<Mutex<HashMap<String, Slot>>>);

const SERVICE: &str = "SecondBrain.Mail";
const HOST: &str = "imap.gmail.com";

#[derive(Serialize, Deserialize, Clone)]
pub struct Account {
    id: String,
    email: String,
    name: String,
    color: String,
    /// Signature ajoutée aux nouveaux mails et aux réponses.
    #[serde(default)]
    signature: String,
}

#[derive(Serialize)]
pub struct Summary {
    account: String,
    uid: u32,
    from_name: String,
    from_addr: String,
    /// Destinataire (affiché dans « Envoyés »).
    to_name: String,
    subject: String,
    /// Début du texte du mail.
    snippet: String,
    /// Contient au moins une pièce jointe.
    attachment: bool,
    /// Horodatage (secondes).
    date: i64,
    seen: bool,
    flagged: bool,
}

#[derive(Serialize)]
pub struct Attachment {
    name: String,
    size: usize,
    mime: String,
}

#[derive(Serialize)]
pub struct Message {
    account: String,
    uid: u32,
    from_name: String,
    from_addr: String,
    to: String,
    cc: String,
    subject: String,
    date: i64,
    html: Option<String>,
    text: Option<String>,
    attachments: Vec<Attachment>,
    /// En-têtes utiles pour répondre dans la même conversation.
    message_id: String,
    references: String,
    reply_to: String,
}

/* ---------- comptes (fichier sans secrets) ---------- */

fn accounts_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("mail.json"))
}

fn load_accounts(app: &AppHandle) -> Vec<Account> {
    accounts_file(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_accounts(app: &AppHandle, list: &[Account]) -> Result<(), String> {
    let p = accounts_file(app)?;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, serde_json::to_string_pretty(list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn secret(email: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, email).map_err(|e| e.to_string())
}

/* ---------- connexion ---------- */

fn connect(email: &str, password: &str) -> Result<Imap, String> {
    let tls = native_tls::TlsConnector::builder().build().map_err(|e| e.to_string())?;
    let client = imap::connect((HOST, 993), HOST, &tls).map_err(|e| format!("Connexion à Gmail impossible ({e}). Vérifie ta connexion internet."))?;
    client.login(email, password).map_err(|(e, _)| {
        let m = e.to_string();
        if m.contains("AUTHENTICATIONFAILED") || m.to_lowercase().contains("invalid credentials") {
            "Gmail refuse la connexion : vérifie l'adresse et le mot de passe d'application (16 lettres, sans espaces).".to_string()
        } else {
            format!("Connexion refusée : {m}")
        }
    })
}

fn slot_for(state: &MailState, id: &str) -> Slot {
    state.0.lock().unwrap().entry(id.to_string()).or_default().clone()
}

/// Exécute `f` avec la connexion du compte (rouverte une fois si elle a expiré).
fn with_session<T>(app: &AppHandle, state: &MailState, id: &str, f: impl FnMut(&mut Imap) -> imap::Result<T>) -> Result<T, String> {
    with_lane(app, state, id, "", f)
}

/// Comme `with_session`, sur une « voie » : "" = connexion principale (clics de l'utilisateur),
/// "#bg" = connexion séparée pour le préchargement (ne bloque jamais la principale).
fn with_lane<T>(app: &AppHandle, state: &MailState, id: &str, lane: &str, mut f: impl FnMut(&mut Imap) -> imap::Result<T>) -> Result<T, String> {
    let acc = load_accounts(app).into_iter().find(|a| a.id == id).ok_or("Compte introuvable")?;
    let key = format!("{id}{lane}");
    let slot = slot_for(state, &key);
    let mut guard = slot.lock().unwrap();
    if let Some(s) = guard.as_mut() {
        if let Ok(v) = f(s) {
            return Ok(v);
        }
        *guard = None; // connexion expirée : on en rouvre une
    }
    forget_selected(&key);
    let pass = secret(&acc.email)?.get_password().map_err(|_| "Mot de passe introuvable dans Windows : supprime puis rajoute ce compte.".to_string())?;
    let mut s = connect(&acc.email, &pass)?;
    let v = f(&mut s).map_err(|e| e.to_string())?;
    *guard = Some(s);
    Ok(v)
}

/// Dossier actuellement ouvert sur chaque connexion : évite un aller-retour réseau (SELECT)
/// quand on lit plusieurs mails du même dossier.
static SELECTED: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

fn forget_selected(key: &str) {
    if let Some(m) = SELECTED.lock().unwrap().as_mut() {
        m.remove(key);
    }
}
fn remember_selected(key: &str, name: &str) {
    SELECTED.lock().unwrap().get_or_insert_with(HashMap::new).insert(key.to_string(), name.to_string());
}
fn select_cached(s: &mut Imap, key: &str, name: &str) -> imap::Result<()> {
    if SELECTED.lock().unwrap().as_ref().and_then(|m| m.get(key)).is_some_and(|n| n == name) {
        return Ok(());
    }
    s.select(name)?;
    remember_selected(key, name);
    Ok(())
}

/* ---------- décodage ---------- */

fn person(raw: &str) -> (String, String) {
    match mailparse::addrparse(raw).ok().and_then(|l| l.into_inner().into_iter().next()) {
        Some(mailparse::MailAddr::Single(s)) => (s.display_name.unwrap_or_default(), s.addr),
        Some(mailparse::MailAddr::Group(g)) => (g.group_name, String::new()),
        None => (raw.to_string(), String::new()),
    }
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Texte brut d'un HTML (aperçu) : balises, styles et entités courantes retirés.
fn strip_html(h: &str) -> String {
    let mut out = String::with_capacity(h.len() / 2);
    // minuscules ASCII seulement : mêmes positions d'octets que le texte d'origine
    let lower = h.to_ascii_lowercase();
    let mut i = 0;
    let b = h.as_bytes();
    while i < b.len() {
        if b[i] == b'<' {
            // sauter <style>…</style> et <script>…</script>
            for tag in ["style", "script", "head"] {
                if lower[i..].starts_with(&format!("<{tag}")) {
                    if let Some(end) = lower[i..].find(&format!("</{tag}>")) {
                        i += end + tag.len() + 3;
                    }
                }
            }
            match h[i..].find('>') {
                Some(e) => {
                    out.push(' ');
                    i += e + 1;
                }
                None => break,
            }
        } else {
            let ch = h[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&zwnj;", "")
}

/// Aperçu (≈ 160 caractères) à partir du début du mail ; tolérant aux mails tronqués.
fn snippet(p: &ParsedMail) -> String {
    fn find<'a>(p: &'a ParsedMail<'a>, mime: &str) -> Option<&'a ParsedMail<'a>> {
        if p.subparts.is_empty() {
            return (p.ctype.mimetype.eq_ignore_ascii_case(mime)).then_some(p);
        }
        p.subparts.iter().find_map(|s| find(s, mime))
    }
    let text = find(p, "text/plain")
        .and_then(|t| t.get_body().ok())
        .filter(|t| !t.trim().is_empty())
        .or_else(|| find(p, "text/html").and_then(|h| h.get_body().ok()).map(|h| strip_html(&h)))
        .unwrap_or_default();
    // retire les lignes de citation et les liens nus pour un aperçu lisible
    let cleaned: String = text.lines().filter(|l| !l.trim_start().starts_with('>')).collect::<Vec<_>>().join(" ");
    collapse(&cleaned).chars().take(170).collect()
}

/// Parcourt les parties du mail : texte, HTML, images intégrées (cid:), pièces jointes.
/// `bytes` reçoit le contenu de chaque pièce jointe (pour le téléchargement).
fn walk(p: &ParsedMail, html: &mut Option<String>, text: &mut Option<String>, cids: &mut Vec<(String, String)>, att: &mut Vec<Attachment>, bytes: &mut Vec<Vec<u8>>) {
    if !p.subparts.is_empty() {
        for sp in &p.subparts {
            walk(sp, html, text, cids, att, bytes);
        }
        return;
    }
    let mime = p.ctype.mimetype.to_lowercase();
    let disp = p.get_content_disposition();
    let filename = disp.params.get("filename").cloned().or_else(|| p.ctype.params.get("name").cloned());
    let is_attachment = matches!(disp.disposition, mailparse::DispositionType::Attachment);
    if let Some(cid) = p.headers.get_first_value("Content-ID") {
        if mime.starts_with("image/") {
            if let Ok(raw) = p.get_body_raw() {
                let cid = cid.trim().trim_start_matches('<').trim_end_matches('>').to_string();
                cids.push((cid, format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&raw))));
                if !is_attachment {
                    return;
                }
            }
        }
    }
    if is_attachment || (filename.is_some() && !mime.starts_with("text/")) {
        let raw = p.get_body_raw().unwrap_or_default();
        att.push(Attachment { name: filename.unwrap_or_else(|| "piece-jointe".into()), size: raw.len(), mime });
        bytes.push(raw);
        return;
    }
    if mime == "text/html" && html.is_none() {
        *html = p.get_body().ok();
    } else if mime == "text/plain" && text.is_none() {
        *text = p.get_body().ok();
    }
}

/* ---------- dossiers ---------- */

/// Nom réel des dossiers spéciaux de Gmail (traduits selon la langue du compte), mis en cache.
static FOLDERS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// Dossier IMAP à ouvrir : inbox, unread, starred, sent, all, spam, trash.
fn folder_name(s: &mut Imap, account: &str, folder: &str) -> imap::Result<String> {
    let attr = match folder {
        "sent" => "\\Sent",
        "all" => "\\All",
        "trash" => "\\Trash",
        "spam" => "\\Junk",
        "starred" => "\\Flagged",
        _ => return Ok("INBOX".into()),
    };
    let key = format!("{account}|{attr}");
    if let Some(n) = FOLDERS.lock().unwrap().as_ref().and_then(|m| m.get(&key).cloned()) {
        return Ok(n);
    }
    let names = s.list(Some(""), Some("*"))?;
    let mut map = FOLDERS.lock().unwrap();
    let m = map.get_or_insert_with(HashMap::new);
    for n in names.iter() {
        for a in n.attributes() {
            if let imap::types::NameAttribute::Custom(c) = a {
                m.insert(format!("{account}|{}", c), n.name().to_string());
            }
        }
    }
    Ok(m.get(&key).cloned().unwrap_or_else(|| "INBOX".into()))
}

/* ---------- commandes ---------- */


#[tauri::command]
pub async fn mail_accounts(app: AppHandle) -> Vec<Account> {
    load_accounts(&app)
}

/// Ajoute un compte Gmail : la connexion est testée avant d'enregistrer quoi que ce soit.
#[tauri::command]
pub async fn mail_add_account(app: AppHandle, email: String, password: String, name: String, color: String) -> Result<Account, String> {
    let email = email.trim().to_lowercase();
    let password: String = password.chars().filter(|c| !c.is_whitespace()).collect();
    if !email.contains('@') {
        return Err("Adresse mail invalide".into());
    }
    if load_accounts(&app).iter().any(|a| a.email == email) {
        return Err("Ce compte est déjà ajouté".into());
    }
    let (e2, p2) = (email.clone(), password.clone());
    tauri::async_runtime::spawn_blocking(move || connect(&e2, &p2).map(|mut s| s.logout().ok()))
        .await
        .map_err(|e| e.to_string())??;
    secret(&email)?.set_password(&password).map_err(|e| format!("Enregistrement dans Windows impossible : {e}"))?;
    let acc = Account {
        id: format!("{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)),
        name: if name.trim().is_empty() { email.split('@').next().unwrap_or("Gmail").to_string() } else { name.trim().to_string() },
        email,
        color: if color.is_empty() { "#60a5fa".into() } else { color },
        signature: String::new(),
    };
    let mut list = load_accounts(&app);
    list.push(acc.clone());
    save_accounts(&app, &list)?;
    Ok(acc)
}

/// Modifie le nom ou la couleur d'un compte.
#[tauri::command]
pub async fn mail_update_account(app: AppHandle, id: String, name: String, color: String, signature: Option<String>) -> Result<(), String> {
    let mut list = load_accounts(&app);
    if let Some(a) = list.iter_mut().find(|a| a.id == id) {
        if let Some(sig) = signature {
            a.signature = sig;
        }
        if !name.trim().is_empty() {
            a.name = name.trim().to_string();
        }
        if !color.is_empty() {
            a.color = color;
        }
    }
    save_accounts(&app, &list)
}

/// Retire un compte : supprime aussi son mot de passe du Gestionnaire d'identification.
#[tauri::command]
pub async fn mail_remove_account(app: AppHandle, state: State<'_, MailState>, id: String) -> Result<(), String> {
    let mut list = load_accounts(&app);
    if let Some(acc) = list.iter().find(|a| a.id == id) {
        if let Ok(e) = secret(&acc.email) {
            let _ = e.delete_credential();
        }
    }
    list.retain(|a| a.id != id);
    save_accounts(&app, &list)?;
    for key in [id.clone(), format!("{id}#bg")] {
        forget_selected(&key);
        if let Some(slot) = state.0.lock().unwrap().remove(&key) {
            if let Some(mut s) = slot.lock().unwrap().take() {
                let _ = s.logout();
            }
        }
    }
    Ok(())
}

/// Mails d'un dossier (ou résultat d'une recherche Gmail), avec aperçu du texte.
#[tauri::command]
pub async fn mail_list(app: AppHandle, state: State<'_, MailState>, id: String, folder: Option<String>, query: Option<String>, limit: Option<u32>) -> Result<Vec<Summary>, String> {
    let st = MailState(state.0.clone());
    let limit = limit.unwrap_or(60).clamp(1, 300);
    let folder = folder.unwrap_or_else(|| "inbox".into());
    tauri::async_runtime::spawn_blocking(move || {
        with_session(&app, &st, &id, |s| {
            let name = folder_name(s, &id, &folder)?;
            let mbox = s.select(&name)?;
            remember_selected(&id, &name);
            let mut q = query.as_deref().map(str::trim).filter(|q| !q.is_empty()).map(str::to_string);
            if folder == "unread" {
                q = Some(format!("is:unread {}", q.unwrap_or_default()));
            }
            // Début de chaque mail (en-têtes + premiers Ko du texte) : de quoi faire l'aperçu
            const PART: &str = "(UID FLAGS INTERNALDATE BODY.PEEK[]<0.24000>)";
            let fetches = if let Some(q) = q {
                // Recherche avec la syntaxe de Gmail (from:, has:attachment, is:unread…)
                let mut uids: Vec<u32> = s.uid_search(format!("X-GM-RAW \"{}\"", q.trim().replace('\\', "").replace('"', "")))?.into_iter().collect();
                uids.sort_unstable_by(|a, b| b.cmp(a));
                uids.truncate(limit as usize);
                if uids.is_empty() {
                    return Ok(Vec::new());
                }
                s.uid_fetch(uids.iter().map(u32::to_string).collect::<Vec<_>>().join(","), PART)?
            } else {
                if mbox.exists == 0 {
                    return Ok(Vec::new());
                }
                let start = mbox.exists.saturating_sub(limit - 1).max(1);
                s.fetch(format!("{start}:{}", mbox.exists), PART)?
            };
            let mut out: Vec<Summary> = fetches
                .iter()
                .filter_map(|m| {
                    let uid = m.uid?;
                    let raw = m.body().unwrap_or_default();
                    let date = m.internal_date().map(|d| d.timestamp()).unwrap_or(0);
                    let flags = m.flags();
                    let parsed = mailparse::parse_mail(raw).ok();
                    let headers = mailparse::parse_headers(raw).map(|(h, _)| h).unwrap_or_default();
                    let (from_name, from_addr) = person(&headers.get_first_value("From").unwrap_or_default());
                    let (to_name, to_addr) = person(&headers.get_first_value("To").unwrap_or_default());
                    let ctype = headers.get_first_value("Content-Type").unwrap_or_default().to_lowercase();
                    Some(Summary {
                        account: id.clone(),
                        uid,
                        from_name,
                        from_addr,
                        to_name: if to_name.is_empty() { to_addr } else { to_name },
                        subject: headers.get_first_value("Subject").unwrap_or_default(),
                        snippet: parsed.as_ref().map(snippet).unwrap_or_default(),
                        attachment: ctype.contains("multipart/mixed"),
                        date,
                        seen: flags.iter().any(|f| matches!(f, imap::types::Flag::Seen)),
                        flagged: flags.iter().any(|f| matches!(f, imap::types::Flag::Flagged)),
                    })
                })
                .collect();
            out.sort_by(|a, b| b.date.cmp(&a.date));
            Ok(out)
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Télécharge le mail complet (non marqué lu).
fn fetch_full(app: &AppHandle, st: &MailState, id: &str, folder: &str, uid: u32, lane: &str) -> Result<(Vec<u8>, i64), String> {
    let key = format!("{id}{lane}");
    let raw = with_lane(app, st, id, lane, |s| {
        let name = folder_name(s, id, folder)?;
        select_cached(s, &key, &name)?;
        let f = s.uid_fetch(uid.to_string(), "(UID INTERNALDATE BODY.PEEK[])")?;
        Ok(f.iter().next().map(|m| (m.body().map(<[u8]>::to_vec).unwrap_or_default(), m.internal_date().map(|d| d.timestamp()).unwrap_or(0))))
    })?;
    raw.ok_or_else(|| "Mail introuvable (déplacé ou supprimé ?)".into())
}

/// Contenu complet d'un mail (sans le marquer lu : voir `mail_flag`).
#[tauri::command]
pub async fn mail_get(app: AppHandle, state: State<'_, MailState>, id: String, folder: Option<String>, uid: u32, background: Option<bool>) -> Result<Message, String> {
    let st = MailState(state.0.clone());
    let folder = folder.unwrap_or_else(|| "inbox".into());
    let lane = if background.unwrap_or(false) { "#bg" } else { "" };
    tauri::async_runtime::spawn_blocking(move || {
        let (body, date) = fetch_full(&app, &st, &id, &folder, uid, lane)?;
        let mail = mailparse::parse_mail(&body).map_err(|e| e.to_string())?;
        let (from_name, from_addr) = person(&mail.headers.get_first_value("From").unwrap_or_default());
        let (mut html, mut text, mut cids, mut attachments, mut bytes) = (None, None, Vec::new(), Vec::new(), Vec::new());
        walk(&mail, &mut html, &mut text, &mut cids, &mut attachments, &mut bytes);
        // Images intégrées : cid:xxx → data:…
        if let Some(h) = html.as_mut() {
            for (cid, data) in &cids {
                *h = h.replace(&format!("cid:{cid}"), data);
            }
        }
        Ok(Message {
            account: id,
            uid,
            from_name,
            from_addr,
            to: mail.headers.get_first_value("To").unwrap_or_default(),
            cc: mail.headers.get_first_value("Cc").unwrap_or_default(),
            subject: mail.headers.get_first_value("Subject").unwrap_or_default(),
            date,
            html,
            text,
            attachments,
            message_id: mail.headers.get_first_value("Message-ID").unwrap_or_default(),
            references: mail.headers.get_first_value("References").unwrap_or_default(),
            reply_to: mail.headers.get_first_value("Reply-To").unwrap_or_default(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Enregistre une pièce jointe dans le dossier Téléchargements et l'affiche dans l'Explorateur.
#[tauri::command]
pub async fn mail_attachment(app: AppHandle, state: State<'_, MailState>, id: String, folder: Option<String>, uid: u32, index: usize) -> Result<String, String> {
    let st = MailState(state.0.clone());
    let folder = folder.unwrap_or_else(|| "inbox".into());
    let downloads = app.path().download_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let (body, _) = fetch_full(&app, &st, &id, &folder, uid, "")?;
        let mail = mailparse::parse_mail(&body).map_err(|e| e.to_string())?;
        let (mut h, mut t, mut c, mut att, mut bytes) = (None, None, Vec::new(), Vec::new(), Vec::new());
        walk(&mail, &mut h, &mut t, &mut c, &mut att, &mut bytes);
        let a = att.get(index).ok_or("Pièce jointe introuvable")?;
        // Nom de fichier sûr (pas de dossier, pas de caractères interdits)
        let clean: String = a.name.chars().map(|ch| if r#"\/:*?"<>|"#.contains(ch) || ch.is_control() { '_' } else { ch }).collect();
        let clean = clean.trim().trim_start_matches('.').to_string();
        let clean = if clean.is_empty() { "piece-jointe".to_string() } else { clean };
        let (stem, ext) = match clean.rfind('.') {
            Some(i) if i > 0 => (clean[..i].to_string(), clean[i..].to_string()),
            _ => (clean.clone(), String::new()),
        };
        let mut path = downloads.join(&clean);
        let mut n = 2;
        while path.exists() {
            path = downloads.join(format!("{stem} ({n}){ext}"));
            n += 1;
        }
        std::fs::write(&path, &bytes[index]).map_err(|e| format!("Écriture impossible : {e}"))?;
        let _ = tauri_plugin_opener::reveal_item_in_dir(&path);
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lu / non lu (`seen`) ou étoile (`flagged`).
#[tauri::command]
pub async fn mail_flag(app: AppHandle, state: State<'_, MailState>, id: String, folder: Option<String>, uid: u32, flag: String, on: bool) -> Result<(), String> {
    let st = MailState(state.0.clone());
    let folder = folder.unwrap_or_else(|| "inbox".into());
    let name = match flag.as_str() {
        "seen" => "\\Seen",
        "flagged" => "\\Flagged",
        _ => return Err("Drapeau inconnu".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        with_session(&app, &st, &id, |s| {
            let f = folder_name(s, &id, &folder)?;
            select_cached(s, &id, &f)?;
            s.uid_store(uid.to_string(), format!("{}FLAGS ({name})", if on { "+" } else { "-" }))?;
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Archiver (retire de la boîte de réception, reste dans « Tous les messages »), corbeille,
/// ou remettre dans la boîte de réception.
#[tauri::command]
pub async fn mail_move(app: AppHandle, state: State<'_, MailState>, id: String, folder: Option<String>, uid: u32, to: String) -> Result<(), String> {
    let st = MailState(state.0.clone());
    let folder = folder.unwrap_or_else(|| "inbox".into());
    tauri::async_runtime::spawn_blocking(move || {
        with_session(&app, &st, &id, |s| {
            let target = match to.as_str() {
                "trash" => folder_name(s, &id, "trash")?,
                "inbox" => "INBOX".to_string(),
                _ => folder_name(s, &id, "all")?,
            };
            let from = folder_name(s, &id, &folder)?;
            select_cached(s, &id, &from)?;
            s.uid_mv(uid.to_string(), &target)
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------- envoi (SMTP Gmail) ---------- */

#[derive(Deserialize)]
pub struct OutAttachment {
    /// Fichier choisi sur le PC.
    path: Option<String>,
    /// Pièce jointe d'un mail transféré : (dossier, uid, index).
    forward: Option<(String, u32, usize)>,
}

#[derive(Deserialize)]
pub struct Outgoing {
    account: String,
    to: String,
    cc: String,
    bcc: String,
    subject: String,
    text: String,
    /// Mail d'origine (réponse) : garde la conversation groupée dans Gmail.
    in_reply_to: Option<String>,
    references: Option<String>,
    attachments: Vec<OutAttachment>,
}

fn mime_of(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "zip" => "application/zip",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

/// Liste d'adresses « a@b.c, Nom <d@e.f>; … » → boîtes valides (erreur lisible sinon).
fn mailboxes(raw: &str) -> Result<Vec<lettre::message::Mailbox>, String> {
    raw.split([',', ';', '\n'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.parse::<lettre::message::Mailbox>().map_err(|_| format!("Adresse invalide : {s}")))
        .collect()
}

fn html_of(text: &str) -> String {
    let esc = text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let mut out = String::from("<div style=\"font-family:system-ui,'Segoe UI',sans-serif;font-size:14px;line-height:1.55\">");
    let mut quote = false;
    for line in esc.lines() {
        let q = line.starts_with("&gt;");
        if q && !quote {
            out.push_str("<blockquote style=\"margin:0 0 0 6px;padding-left:10px;border-left:3px solid #d0d7de;color:#57606a\">");
        } else if !q && quote {
            out.push_str("</blockquote>");
        }
        quote = q;
        let l = if q { line.trim_start_matches("&gt;").trim_start() } else { line };
        out.push_str(if l.is_empty() { "<br>" } else { l });
        if !l.is_empty() {
            out.push_str("<br>");
        }
    }
    if quote {
        out.push_str("</blockquote>");
    }
    out.push_str("</div>");
    out
}

/// Envoie un mail depuis un compte Gmail (smtp.gmail.com, TLS, même mot de passe d'application).
/// Gmail range automatiquement une copie dans « Envoyés ».
#[tauri::command]
pub async fn mail_send(app: AppHandle, state: State<'_, MailState>, mail: Outgoing) -> Result<(), String> {
    use lettre::message::{header::ContentType, Attachment as LAttachment, Mailbox, MultiPart, SinglePart};
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{SmtpTransport, Transport};

    let st = MailState(state.0.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let acc = load_accounts(&app).into_iter().find(|a| a.id == mail.account).ok_or("Compte introuvable")?;
        let pass = secret(&acc.email)?.get_password().map_err(|_| "Mot de passe introuvable dans Windows : supprime puis rajoute ce compte.".to_string())?;
        let to = mailboxes(&mail.to)?;
        let cc = mailboxes(&mail.cc)?;
        let bcc = mailboxes(&mail.bcc)?;
        if to.is_empty() && cc.is_empty() && bcc.is_empty() {
            return Err("Ajoute au moins un destinataire.".into());
        }
        let from: Mailbox = format!("{} <{}>", acc.name.replace(['<', '>', '"'], ""), acc.email).parse().map_err(|_| "Adresse d'expéditeur invalide".to_string())?;
        let mut b = lettre::Message::builder().from(from).subject(mail.subject.clone());
        for m in to {
            b = b.to(m);
        }
        for m in cc {
            b = b.cc(m);
        }
        for m in bcc {
            b = b.bcc(m);
        }
        if let Some(id) = mail.in_reply_to.filter(|s| !s.trim().is_empty()) {
            b = b.in_reply_to(id.clone());
            b = b.references(match mail.references.filter(|s| !s.trim().is_empty()) {
                Some(r) => format!("{r} {id}"),
                None => id,
            });
        }

        // Corps : texte + HTML (les lignes « > » deviennent une citation)
        let body = MultiPart::alternative().singlepart(SinglePart::plain(mail.text.clone())).singlepart(SinglePart::html(html_of(&mail.text)));
        let mut parts = MultiPart::mixed().multipart(body);
        let mut total = 0usize;
        for a in &mail.attachments {
            let (name, bytes) = if let Some(p) = &a.path {
                let path = std::path::Path::new(p);
                let bytes = std::fs::read(path).map_err(|e| format!("Pièce jointe illisible ({p}) : {e}"))?;
                (path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "fichier".into()), bytes)
            } else if let Some((folder, uid, index)) = &a.forward {
                let (raw, _) = fetch_full(&app, &st, &acc.id, folder, *uid, "")?;
                let parsed = mailparse::parse_mail(&raw).map_err(|e| e.to_string())?;
                let (mut h, mut t, mut c, mut att, mut bytes) = (None, None, Vec::new(), Vec::new(), Vec::new());
                walk(&parsed, &mut h, &mut t, &mut c, &mut att, &mut bytes);
                let meta = att.get(*index).ok_or("Pièce jointe d'origine introuvable")?;
                (meta.name.clone(), bytes.swap_remove(*index))
            } else {
                continue;
            };
            total += bytes.len();
            if total > 24 * 1024 * 1024 {
                return Err("Pièces jointes trop lourdes : Gmail accepte 25 Mo au total.".into());
            }
            let ctype = ContentType::parse(mime_of(&name)).unwrap_or(ContentType::parse("application/octet-stream").unwrap());
            parts = parts.singlepart(LAttachment::new(name).body(bytes, ctype));
        }
        let email = b.multipart(parts).map_err(|e| format!("Mail invalide : {e}"))?;

        let mailer = SmtpTransport::relay("smtp.gmail.com")
            .map_err(|e| e.to_string())?
            .credentials(Credentials::new(acc.email.clone(), pass))
            .timeout(Some(std::time::Duration::from_secs(60)))
            .build();
        mailer.send(&email).map_err(|e| {
            let m = e.to_string();
            if m.contains("535") || m.to_lowercase().contains("credentials") {
                "Gmail refuse l'envoi : mot de passe d'application invalide (supprime puis rajoute le compte).".to_string()
            } else {
                format!("Envoi impossible : {m}")
            }
        })?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
