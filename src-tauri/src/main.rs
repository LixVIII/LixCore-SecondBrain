// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `second-brain-app.exe --mcp` : serveur MCP pour Claude (aucune fenêtre)
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--mcp") {
        second_brain_app_lib::mcp::run_stdio(&args);
        return;
    }
    second_brain_app_lib::run()
}
