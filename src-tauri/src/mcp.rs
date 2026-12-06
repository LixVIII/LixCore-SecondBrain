//! Serveur MCP « Second Brain » : `second-brain-app.exe --mcp`.
//! Claude (Desktop, Code…) le lance et lui parle en JSON-RPC sur stdin / stdout.
//!
//! Il expose le vault (et les dossiers ajoutés, ex. « G:\Mon Drive ») en LECTURE :
//! chercher, lire, lister, fiches récentes. Écriture (ajout à l'Inbox) seulement si
//! l'utilisateur l'a autorisée dans l'app. Aucun accès en dehors de ces dossiers.
//!
//! Réglages lus à chaque requête :
//! - vault : `--vault <chemin>` ou `secondBrain.vaultPath` de `%APPDATA%\com.lix.secondbrain\reglages.json`
//! - dossiers en plus + écriture : `%APPDATA%\com.lix.secondbrain\mcp.json`
//!   (`{ "extraFolders": ["G:\\Mon Drive"], "allowWrite": false }`)

use std::{
    fs,
    io::{self, BufRead, Write},
    path::{Path, PathBuf},
    time::SystemTime,
};

use serde_json::{json, Value};

const SKIP_DIRS: &[&str] = &[".trash", ".git", ".obsidian", "node_modules", ".cache"];
const TEXT_EXT: &[&str] = &["md", "markdown", "txt", "csv", "json", "yaml", "yml", "lua", "luau", "py", "js", "ts"];
const MAX_READ: usize = 200_000;

struct Root {
    /// Nom court affiché (« vault », « Mon Drive »…).
    name: String,
    path: PathBuf,
}

struct Config {
    roots: Vec<Root>,
    allow_write: bool,
    vault: Option<PathBuf>,
}

fn config_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("com.lix.secondbrain"))
}

fn load_config(cli_vault: &Option<String>) -> Config {
    let dir = config_dir();
    let vault = cli_vault.clone().or_else(|| {
        let raw = fs::read_to_string(dir.as_ref()?.join("reglages.json")).ok()?;
        let v: Value = serde_json::from_str(&raw).ok()?;
        v.get("secondBrain.vaultPath")?.as_str().map(String::from)
    });
    let mcp: Value = dir
        .as_ref()
        .and_then(|d| fs::read_to_string(d.join("mcp.json")).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(json!({}));
    let mut roots = Vec::new();
    let vault_path = vault.map(PathBuf::from).filter(|p| p.is_dir());
    if let Some(v) = &vault_path {
        roots.push(Root { name: "vault".into(), path: v.clone() });
    }
    if let Some(extra) = mcp.get("extraFolders").and_then(|x| x.as_array()) {
        for e in extra.iter().filter_map(|x| x.as_str()) {
            let p = PathBuf::from(e);
            if p.is_dir() {
                let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| e.to_string());
                roots.push(Root { name, path: p });
            }
        }
    }
    Config { roots, allow_write: mcp.get("allowWrite").and_then(|x| x.as_bool()).unwrap_or(false), vault: vault_path }
}

/// Fichiers texte d'un dossier (récursif), sans les dossiers techniques.
fn walk(dir: &Path, out: &mut Vec<PathBuf>, limit: usize) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        if out.len() >= limit {
            return;
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if ft.is_dir() {
            if !SKIP_DIRS.contains(&name.as_str()) && !name.starts_with('.') {
                walk(&p, out, limit);
            }
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| TEXT_EXT.contains(&x.to_lowercase().as_str())) {
            out.push(p);
        }
    }
}

fn display(cfg: &Config, p: &Path) -> String {
    for r in &cfg.roots {
        let canon = fs::canonicalize(&r.path).ok();
        let rel = p.strip_prefix(&r.path).ok().or_else(|| canon.as_deref().and_then(|c| p.strip_prefix(c).ok()));
        if let Some(rel) = rel {
            let rel = rel.to_string_lossy().replace('\\', "/");
            return if r.name == "vault" { rel } else { format!("[{}]/{}", r.name, rel) };
        }
    }
    p.to_string_lossy().to_string()
}

/// Résout un chemin donné par l'IA (« dossier/fiche.md » ou « [Mon Drive]/x.txt ») À L'INTÉRIEUR des racines.
fn resolve(cfg: &Config, given: &str) -> Result<PathBuf, String> {
    let given = given.trim().trim_start_matches(['/', '\\']);
    let (root, rel) = if let Some(rest) = given.strip_prefix('[') {
        let (name, rel) = rest.split_once(']').ok_or("chemin invalide")?;
        let root = cfg.roots.iter().find(|r| r.name.eq_ignore_ascii_case(name)).ok_or("dossier inconnu")?;
        (root, rel.trim_start_matches(['/', '\\']))
    } else {
        (cfg.roots.first().ok_or("aucun vault configuré")?, given)
    };
    let mut candidate = root.path.join(rel);
    if candidate.extension().is_none() && root.path.join(format!("{rel}.md")).is_file() {
        candidate = root.path.join(format!("{rel}.md"));
    }
    let real = fs::canonicalize(&candidate).map_err(|_| format!("introuvable : {given}"))?;
    let base = fs::canonicalize(&root.path).map_err(|e| e.to_string())?;
    if !real.starts_with(&base) {
        return Err("accès refusé : en dehors des dossiers autorisés".into());
    }
    Ok(real)
}

fn fold(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

fn tool_search(cfg: &Config, args: &Value) -> Result<String, String> {
    let query = args.get("query").and_then(|x| x.as_str()).unwrap_or("").trim();
    if query.is_empty() {
        return Err("query est vide".into());
    }
    let limit = args.get("limit").and_then(|x| x.as_u64()).unwrap_or(10).clamp(1, 50) as usize;
    let terms: Vec<String> = fold(query).split_whitespace().filter(|t| t.len() >= 2).map(String::from).collect();
    let mut files = Vec::new();
    for r in &cfg.roots {
        walk(&r.path, &mut files, 20_000);
    }
    let mut hits: Vec<(usize, PathBuf, String)> = Vec::new();
    for f in files {
        let Ok(text) = fs::read_to_string(&f) else { continue };
        let name = fold(&f.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
        let body = fold(&text);
        let mut score = 0;
        for t in &terms {
            if name.contains(t.as_str()) {
                score += 5;
            }
            score += body.matches(t.as_str()).count().min(20);
        }
        if score == 0 {
            continue;
        }
        let line = text
            .lines()
            .find(|l| terms.iter().any(|t| fold(l).contains(t.as_str())))
            .unwrap_or("")
            .trim()
            .chars()
            .take(220)
            .collect::<String>();
        hits.push((score, f, line));
    }
    hits.sort_by(|a, b| b.0.cmp(&a.0));
    if hits.is_empty() {
        return Ok(format!("Aucun résultat pour « {query} »."));
    }
    let mut out = format!("{} résultat(s) pour « {query} » (lis une fiche avec read_note) :\n", hits.len().min(limit));
    for (score, f, line) in hits.into_iter().take(limit) {
        out.push_str(&format!("\n- {} (pertinence {score})\n  {line}", display(cfg, &f)));
    }
    Ok(out)
}

fn tool_read(cfg: &Config, args: &Value) -> Result<String, String> {
    let path = args.get("path").and_then(|x| x.as_str()).ok_or("path manquant")?;
    let real = resolve(cfg, path)?;
    if real.is_dir() {
        return Err("c'est un dossier : utilise list_notes".into());
    }
    let ext = real.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
    if !TEXT_EXT.contains(&ext.as_str()) {
        return Err(format!("format non lisible (.{ext}) : seuls les fichiers texte sont lus"));
    }
    let mut text = fs::read_to_string(&real).map_err(|e| e.to_string())?;
    if text.len() > MAX_READ {
        let cut = text.char_indices().nth(MAX_READ).map(|(i, _)| i).unwrap_or(text.len());
        text.truncate(cut);
        text.push_str("\n\n[… fichier tronqué : trop long]");
    }
    Ok(format!("# {}\n\n{text}", display(cfg, &real)))
}

fn tool_list(cfg: &Config, args: &Value) -> Result<String, String> {
    let folder = args.get("folder").and_then(|x| x.as_str()).unwrap_or("");
    let dirs: Vec<PathBuf> = if folder.trim().is_empty() {
        cfg.roots.iter().map(|r| r.path.clone()).collect()
    } else {
        vec![resolve(cfg, folder)?]
    };
    let mut out = String::new();
    for d in dirs {
        out.push_str(&format!("{}/\n", display(cfg, &d).trim_end_matches('/')));
        let Ok(entries) = fs::read_dir(&d) else { continue };
        let mut items: Vec<(bool, String)> = entries
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                let is_dir = e.file_type().ok()?.is_dir();
                if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
                    return None;
                }
                Some((is_dir, name))
            })
            .collect();
        items.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.to_lowercase().cmp(&b.1.to_lowercase())));
        for (is_dir, name) in items.into_iter().take(500) {
            out.push_str(&format!("  {}{}\n", name, if is_dir { "/" } else { "" }));
        }
    }
    Ok(out)
}

fn tool_recent(cfg: &Config, args: &Value) -> Result<String, String> {
    let limit = args.get("limit").and_then(|x| x.as_u64()).unwrap_or(15).clamp(1, 100) as usize;
    let mut files = Vec::new();
    for r in &cfg.roots {
        walk(&r.path, &mut files, 20_000);
    }
    let mut with_time: Vec<(SystemTime, PathBuf)> = files
        .into_iter()
        .filter_map(|f| Some((fs::metadata(&f).ok()?.modified().ok()?, f)))
        .collect();
    with_time.sort_by(|a, b| b.0.cmp(&a.0));
    let mut out = String::from("Fiches modifiées le plus récemment :\n");
    for (_, f) in with_time.into_iter().take(limit) {
        out.push_str(&format!("- {}\n", display(cfg, &f)));
    }
    Ok(out)
}

fn tool_inbox(cfg: &Config, args: &Value) -> Result<String, String> {
    if !cfg.allow_write {
        return Err("écriture désactivée : à autoriser dans Second Brain (Intégrations → Claude)".into());
    }
    let text = args.get("text").and_then(|x| x.as_str()).unwrap_or("").trim();
    if text.is_empty() {
        return Err("text est vide".into());
    }
    let vault = cfg.vault.as_ref().ok_or("aucun vault configuré")?;
    let path = vault.join("Inbox.md");
    let before = fs::read_to_string(&path).unwrap_or_else(|_| "# Inbox\n".into());
    let entry = format!("- {} _(ajouté par Claude)_", text.replace('\n', " "));
    fs::write(&path, format!("{}\n{entry}\n", before.trim_end())).map_err(|e| e.to_string())?;
    Ok("Ajouté à Inbox.md".into())
}

fn tools_list(cfg: &Config) -> Value {
    let mut tools = vec![
        json!({
            "name": "search_notes",
            "description": "Cherche dans les fiches du vault Second Brain (et les dossiers ajoutés, ex. Google Drive). Renvoie les chemins des fiches les plus pertinentes avec une ligne d'extrait.",
            "inputSchema": { "type": "object", "properties": {
                "query": { "type": "string", "description": "Mots à chercher" },
                "limit": { "type": "integer", "description": "Nombre max de résultats (10 par défaut)" }
            }, "required": ["query"] }
        }),
        json!({
            "name": "read_note",
            "description": "Lit le contenu complet d'une fiche (Markdown) ou d'un fichier texte, à partir du chemin renvoyé par search_notes, list_notes ou recent_notes.",
            "inputSchema": { "type": "object", "properties": {
                "path": { "type": "string", "description": "Chemin relatif, ex. « Projets/Idée.md » ou « [Mon Drive]/notes.txt »" }
            }, "required": ["path"] }
        }),
        json!({
            "name": "list_notes",
            "description": "Liste le contenu d'un dossier du vault (ou de la racine de chaque dossier autorisé si folder est vide).",
            "inputSchema": { "type": "object", "properties": {
                "folder": { "type": "string", "description": "Dossier relatif (vide = racines)" }
            } }
        }),
        json!({
            "name": "recent_notes",
            "description": "Fiches modifiées le plus récemment.",
            "inputSchema": { "type": "object", "properties": {
                "limit": { "type": "integer", "description": "Nombre de fiches (15 par défaut)" }
            } }
        }),
    ];
    if cfg.allow_write {
        tools.push(json!({
            "name": "add_to_inbox",
            "description": "Ajoute une idée ou une tâche à la fin de Inbox.md dans le vault de l'utilisateur.",
            "inputSchema": { "type": "object", "properties": {
                "text": { "type": "string", "description": "Texte à ajouter (une ligne)" }
            }, "required": ["text"] }
        }));
    }
    json!({ "tools": tools })
}

fn handle(cfg_vault: &Option<String>, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let id = id?; // notification : pas de réponse
    let cfg = load_config(cfg_vault);
    let result = match method {
        "initialize" => {
            let version = msg.pointer("/params/protocolVersion").and_then(|v| v.as_str()).unwrap_or("2025-06-18");
            Ok(json!({
                "protocolVersion": version,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": "second-brain", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "Accès en lecture au vault de notes Second Brain de l'utilisateur (Markdown). Utilise search_notes pour trouver, puis read_note pour lire. Cite les fiches par leur nom."
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(tools_list(&cfg)),
        "tools/call" => {
            let name = msg.pointer("/params/name").and_then(|v| v.as_str()).unwrap_or("");
            let args = msg.pointer("/params/arguments").cloned().unwrap_or(json!({}));
            let r = if cfg.roots.is_empty() {
                Err("aucun vault trouvé : ouvre Second Brain une fois et choisis ton vault".into())
            } else {
                match name {
                    "search_notes" => tool_search(&cfg, &args),
                    "read_note" => tool_read(&cfg, &args),
                    "list_notes" => tool_list(&cfg, &args),
                    "recent_notes" => tool_recent(&cfg, &args),
                    "add_to_inbox" => tool_inbox(&cfg, &args),
                    _ => Err(format!("outil inconnu : {name}")),
                }
            };
            Ok(match r {
                Ok(text) => json!({ "content": [{ "type": "text", "text": text }] }),
                Err(e) => json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
            })
        }
        _ => Err(json!({ "code": -32601, "message": format!("méthode inconnue : {method}") })),
    };
    Some(match result {
        Ok(r) => json!({ "jsonrpc": "2.0", "id": id, "result": r }),
        Err(e) => json!({ "jsonrpc": "2.0", "id": id, "error": e }),
    })
}

/// Boucle du serveur (bloquante) : une requête JSON par ligne sur stdin, une réponse par ligne sur stdout.
pub fn run_stdio(args: &[String]) {
    let vault = args.iter().position(|a| a == "--vault").and_then(|i| args.get(i + 1)).cloned();
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(&vault, &msg),
            Err(_) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "JSON invalide" } })),
        };
        if let Some(r) = reply {
            if writeln!(stdout, "{r}").and_then(|_| stdout.flush()).is_err() {
                break;
            }
        }
    }
}

/// Infos pour la page « Connecter à Claude » : chemin de l'exécutable.
#[tauri::command]
pub fn mcp_info() -> Result<String, String> {
    std::env::current_exe().map(|p| p.to_string_lossy().to_string()).map_err(|e| e.to_string())
}
