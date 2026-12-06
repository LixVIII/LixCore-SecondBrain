import { useEffect, useState } from "react";
import { DiscordSettings } from "./DiscordSettings";
import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { LineIcon } from "./LineIcons";

/**
 * « Connecter à Claude » : Second Brain devient un serveur MCP (`second-brain-app.exe --mcp`)
 * que Claude Desktop ou Claude Code peut interroger. Ici : la config à copier, les dossiers
 * en plus (ex. Google Drive synchronisé) et l'autorisation d'écrire dans l'Inbox.
 * Réglages enregistrés dans %APPDATA%\com.lix.secondbrain\mcp.json (lu par le serveur).
 */
interface McpConfig {
  extraFolders: string[];
  allowWrite: boolean;
}

async function configPath() {
  return join(await appConfigDir(), "mcp.json");
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="cc-copy"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        window.setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? "Copié ✓" : "Copier"}
    </button>
  );
}

export function ClaudeConnectModal({ onClose, onOpenApps }: { onClose: () => void; onOpenApps: () => void }) {
  const [exe, setExe] = useState("");
  const [cfg, setCfg] = useState<McpConfig>({ extraFolders: [], allowWrite: false });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void invoke<string>("mcp_info").then(setExe).catch(() => setExe("C:\\...\\second-brain-app.exe"));
    void (async () => {
      try {
        const p = await configPath();
        if (await exists(p)) setCfg({ extraFolders: [], allowWrite: false, ...JSON.parse(await readTextFile(p)) });
      } catch {
        /* première fois */
      }
    })();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const save = async (next: McpConfig) => {
    setCfg(next);
    try {
      await writeTextFile(await configPath(), JSON.stringify(next, null, 2));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1400);
    } catch {
      /* réglages en lecture seule */
    }
  };

  const addFolder = async () => {
    const picked = await openDialog({ directory: true, title: "Dossier à rendre lisible par Claude (ex. G:\\Mon Drive)" });
    if (typeof picked !== "string" || cfg.extraFolders.includes(picked)) return;
    void save({ ...cfg, extraFolders: [...cfg.extraFolders, picked] });
  };

  const desktopJson = JSON.stringify({ mcpServers: { "second-brain": { command: exe, args: ["--mcp"] } } }, null, 2);
  const codeCmd = `claude mcp add second-brain -- "${exe}" --mcp`;

  return (
    <div className="fx-db-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wa anim-fade-up">
        <header className="wa-head">
          <span className="text-sm font-semibold text-zinc-100">Intégrations</span>
          {saved && <span className="text-xs text-emerald-400">Enregistré ✓</span>}
          <button className="fx-icon-btn ml-auto" onClick={onClose} title="Fermer (Échap)">
            ✕
          </button>
        </header>
        <div className="wa-body">
          <button className="cc-app-link" onClick={onOpenApps}>
            <LineIcon name="folders" size={16} />
            <span>
              <b>Mes applications</b>
              <span>Gmail, Notion, Agenda… n'importe quel site dans le ruban</span>
            </span>
            <LineIcon name="arrowUp" size={13} className="rotate-90 opacity-50" />
          </button>

          <p className="wa-label">Discord · statut</p>
          <DiscordSettings />

          <p className="wa-label">Claude · serveur MCP</p>
          <p className="cc-text">
            Claude peut <b>chercher et lire tes fiches</b> directement (« regarde mes notes sur… »), sans copier-coller. Second Brain n'a pas besoin d'être
            ouvert : Claude le lance tout seul en arrière-plan.
          </p>

          <p className="cc-step">
            <span>1</span> Claude Desktop : Paramètres → Développeur → Modifier la configuration, colle ceci (ou ajoute « second-brain » à tes serveurs), puis
            redémarre Claude.
          </p>
          <div className="cc-code">
            <pre>{desktopJson}</pre>
            <Copy text={desktopJson} />
          </div>
          <p className="cc-step">
            <span>2</span> Claude Code (terminal) : une seule commande.
          </p>
          <div className="cc-code">
            <pre>{codeCmd}</pre>
            <Copy text={codeCmd} />
          </div>

          <p className="wa-label">Ce que Claude peut lire</p>
          <ul className="wa-list">
            <li className="wa-row">
              <LineIcon name="folders" size={16} className="opacity-60" />
              <span className="cc-folder">Ton vault (celui ouvert dans Second Brain)</span>
            </li>
            {cfg.extraFolders.map((f) => (
              <li key={f} className="wa-row">
                <LineIcon name="drive" size={16} className="opacity-60" />
                <span className="cc-folder" title={f}>
                  {f}
                </span>
                <button className="dz-icon-btn wa-del ml-auto" title="Retirer" onClick={() => void save({ ...cfg, extraFolders: cfg.extraFolders.filter((x) => x !== f) })}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <button className="wa-chip mt-2" onClick={() => void addFolder()}>
            + Ajouter un dossier (ex. Google Drive : G:\Mon Drive)
          </button>
          <p className="cc-hint">
            Pour Google Drive : installe « Google Drive pour ordinateur », ton Drive apparaît comme un lecteur (G:), ajoute-le ici. Seuls les fichiers texte (.md,
            .txt, .csv, .json…) sont lus, pas les Google Docs ni les PDF.
          </p>

          <label className="cc-toggle">
            <input type="checkbox" checked={cfg.allowWrite} onChange={(e) => void save({ ...cfg, allowWrite: e.target.checked })} />
            <span>
              <b>Autoriser Claude à ajouter des idées dans l'Inbox</b>
              <span>Claude ne pourra jamais modifier ni supprimer tes fiches, seulement ajouter une ligne à Inbox.md.</span>
            </span>
          </label>
        </div>
      </div>
    </div>
  );
}
