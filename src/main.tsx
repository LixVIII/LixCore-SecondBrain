import React from "react";
import ReactDOM from "react-dom/client";
import { restoreSettings } from "./lib/persist";
import { ensureVaultAccess } from "./lib/vaultAccess";
import { DEFAULT_VAULT, initDefaultVault } from "./lib/vault";

/**
 * Les réglages (vault choisi, thème, réglages 3D…) sont d'abord rechargés depuis le fichier
 * de l'app, PUIS l'interface est chargée : certains modules lisent leurs réglages dès l'import.
 */
/** Mini-fenêtre de capture rapide : interface légère, sans charger l'app. */
async function startCapture() {
  await initDefaultVault();
  const [{ CaptureApp }, { applyUiTheme, getUiTheme }] = await Promise.all([
    import("./capture/CaptureApp"),
    import("./lib/uiTheme"),
  ]);
  applyUiTheme(getUiTheme());
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<CaptureApp />);
}

async function start() {
  if (location.hash === "#capture") return startCapture();
  await restoreSettings();
  await initDefaultVault();
  // Vault du dernier lancement : accès vérifié avant que l'app ne le lise
  await ensureVaultAccess(localStorage.getItem("secondBrain.vaultPath") ?? DEFAULT_VAULT);
  const [{ default: App }, { applyUiTheme, getUiTheme }, { installIdleFx }] = await Promise.all([
    import("./App"),
    import("./lib/uiTheme"),
    import("./lib/idleFx"),
  ]);
  applyUiTheme(getUiTheme()); // thème d'interface avant le premier rendu (pas de flash)
  installIdleFx(); // animations en pause quand l'app n'est pas au premier plan

  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
