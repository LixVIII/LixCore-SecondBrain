# LixCore · Second Brain

Application de bureau Windows qui réunit tes notes, tes mails, tes jeux et tes applications favorites au même endroit.

- **Vault** : notes Markdown synchronisées avec un vault Obsidian, aperçu en direct, liens `[[…]]`, tâches, tableaux / Kanban,
  tableau blanc libre, et une vue 3D de tout le vault (« 3D View »).
- **Mails** : boîtes Gmail réunies (lecture, envoi, pièces jointes), mot de passe gardé dans le Gestionnaire d'identification Windows.
- **Jeux** : les jeux installés de Steam, Epic Games, GOG, Ubisoft, EA, Battle.net et Riot dans une seule bibliothèque.
- **Accueil** : tes apps en orbite 3D, apps web perso, musique en cours (toutes les apps compatibles Windows), thèmes animés.
- **Serveur MCP** : relie ton vault à Claude Desktop (lecture seule par défaut).

Aucun compte, aucune télémétrie : tout reste sur ton PC.

## Installer

Télécharge le dernier `second-brain-app_x.y.z_x64-setup.exe` dans les [Releases](../../releases).
L'app se met ensuite à jour toute seule.

## Développer

```powershell
npm install
npm run tauri dev      # app complète
npm test               # tests
```

Stack : Tauri v2 (Rust) · React 19 · TypeScript · Tailwind v4 · three.js · CodeMirror 6.
