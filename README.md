<div align="center">

# 🪐 LixCore - SecondBrain

**Your notes, mail, games and favorite apps, orbiting in one desktop app.**

A fast, local-first Windows app built with Tauri: an Obsidian-compatible notes vault with a living 3D view,
a Gmail client, a unified game library for every launcher, and a home screen where your apps float around a black hole.

[![Release](https://img.shields.io/github/v/release/LixVIII/LixCore-SecondBrain?style=for-the-badge&color=7c5cff&label=download)](https://github.com/LixVIII/LixCore-SecondBrain/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?style=for-the-badge&logo=windows&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-v2-24c8db?style=for-the-badge&logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black)
![Rust](https://img.shields.io/badge/Rust-backend-dea584?style=for-the-badge&logo=rust&logoColor=black)

<img src="docs/readme/orbit.gif" alt="Home screen: apps orbiting around a black hole" width="760">

[**Download**](https://github.com/LixVIII/LixCore-SecondBrain/releases/latest) ·
[Features](#-features) ·
[Privacy](#-privacy) ·
[Build from source](#-build-from-source)

</div>

---

## ✨ Features

### 🏠 Home: your apps in orbit

Everything starts here. Your apps float on a ring around a black hole that you can **spin freely in 3D with the mouse**,
like grabbing an object. Hover an app to see it at the center, click to enter it.

- **Apps, not menus**: Vault, Mail, Games and any website you add (YouTube, Notion, GitHub…) each get their own tile.
- **Pin what you use** to the top bar, give each tile its own color, or switch to a classic **bento** layout.
- **Never cluttered**: apps never overlap, whatever the angle or the number of apps.
- **Custom greeting** ("Good evening, Alex") that adapts to the time of day.

<p align="center"><img src="docs/readme/home-orbit.jpg" alt="Home screen" width="760"></p>

### 🗂️ Vault: notes that think with you

A Markdown notes app that works directly on your **Obsidian vault**, with nothing to import.

<table>
<tr>
<td width="50%"><img src="docs/readme/vault-home.jpg" alt="Vault dashboard"></td>
<td width="50%"><img src="docs/readme/editor.jpg" alt="Live preview editor"></td>
</tr>
<tr>
<td><b>Vault home</b>: today's note, tasks, inbox, recent notes and stats, all on customizable widgets you can move and resize like windows.</td>
<td><b>Editor</b>: live preview, <code>[[links]]</code> with hover previews, outline and backlinks, floating format bar, draggable blocks, reading mode.</td>
</tr>
</table>

- **Tasks** from every note (`- [ ] … 📅 2026-12-08`), with overdue and today views.
- **Quick capture from anywhere in Windows** (`Ctrl+Alt+N`) straight into your Inbox, then **triage one idea at a time**.
- **Properties** (frontmatter), **table / Kanban views**, **snippets library**, **vault-wide search & replace**, templates.
- **Free-form whiteboard** (OneNote-style): rich text, pen, highlighter, shapes, images and files.
- **Safe by design**: deletions go to a recoverable trash, plus a daily zipped backup of your vault.

### 🧠 3D View: see your knowledge

Every note becomes a star, every link a beam of light. Watch your vault as a **brain**, a **galaxy**, a **black hole**,
a **solar system** and more, and fly to any note, folder or search result.

<p align="center"><img src="docs/readme/view-3d.gif" alt="3D View morphing between shapes" width="760"></p>

Guided tour, time replay (watch your vault grow), activity heatmap, focus on a folder, and shock waves when a note changes on disk.

### ✉️ Mail

Your Gmail inboxes, together, without leaving the app.

<p align="center"><img src="docs/readme/mails.jpg" alt="Mail app" width="760"></p>

Read, reply, reply all, forward with attachments, signatures and a **5-second undo send**. Smart folders, Gmail search syntax,
keyboard shortcuts, and **"Save as note"** to turn any email into a note of your vault.

### 🎮 Games: every launcher, one library

All your installed games from **Steam, Epic Games, GOG, Ubisoft Connect, EA, Battle.net and Riot**, found automatically,
with no account or login.

<p align="center"><img src="docs/readme/games.jpg" alt="Unified game library" width="760"></p>

- **Covers fetched automatically** (official Steam and Epic artwork, or matched by title), or pick your own.
- **One click to play**: games start through their own launcher, so saves, achievements and anti-cheat keep working.
- Favorites, "recently played", search, filters per launcher, rename or hide games, and add any `.exe` yourself.

### 🎵 Music, everywhere

Whatever is playing on your PC (Spotify, YouTube Music, a browser tab…) shows up in a floating player with **three sizes**.
The large one controls shuffle, repeat, seeking and **the volume of that app only**, never your whole PC.

<p align="center"><img src="docs/readme/music.jpg" alt="Expanded music player" width="760"></p>

### 🎨 Themes that move

Classic, glass and **animated themes**: Deep Space with shooting stars, a real-time WebGL Aurora, Synthwave, Abyss,
damask OLED… or build your own with any image, GIF or video as a background.

<p align="center"><img src="docs/readme/themes.gif" alt="Animated themes" width="760"></p>

<table>
<tr>
<td width="50%"><img src="docs/readme/theme-aurora.jpg" alt="Aurora theme"></td>
<td width="50%"><img src="docs/readme/theme-synthwave.jpg" alt="Synthwave theme"></td>
</tr>
</table>

### 🧩 And more

| | |
|---|---|
| 🤖 **Claude & AI via MCP** | A built-in MCP server lets Claude Desktop read your vault (read-only by default). |
| 🌐 **My apps** | Any website in its own isolated window, with a custom icon (image, GIF or emoji). |
| 💬 **Discord status** | Optional Rich Presence: "Watching Second Brain · Writing a note". |
| 🔄 **Auto-updates** | Signed updates, installed in one click from inside the app. |
| ⚡ **Light on resources** | Animations pause when the app is in the background, plus an eco mode. |

---

## 🔒 Privacy

- **Local-first**: your notes stay as plain Markdown files in your own folder. No cloud, no account, no telemetry.
- **Mail passwords** are stored in the Windows Credential Manager, never in a file.
- **Websites you add** run in isolated windows with no access to your files.
- The only things the app fetches online are what you ask for: your mail, update checks, weather if enabled, and game covers.

## 📦 Install

1. Download the latest `second-brain-app_x.y.z_x64-setup.exe` from [**Releases**](https://github.com/LixVIII/LixCore-SecondBrain/releases/latest).
2. Run it. On first launch, Second Brain creates a `Documents\Second Brain` vault, or open your existing Obsidian vault.
3. Updates are offered automatically from then on.

> The interface is currently in **French**.

## 🛠️ Build from source

Requirements: [Node.js](https://nodejs.org) 22+, [Rust](https://rustup.rs) (stable) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for Windows.

```powershell
git clone https://github.com/LixVIII/LixCore-SecondBrain.git
cd LixCore-SecondBrain
npm install
npm run tauri dev      # run the app
npm test               # unit tests (Vitest)
npm run tauri build    # build the installer
```

## 🧱 Tech stack

| Layer | Tools |
|---|---|
| Desktop shell | **Tauri v2** (Rust): file access, IMAP/SMTP mail, Windows media & audio APIs, game launcher detection, MCP server |
| Interface | **React 19**, **TypeScript**, **Tailwind CSS v4** |
| Editor | **CodeMirror 6** with an Obsidian-style live preview |
| 3D & effects | **three.js** (3D View), WebGL shaders and canvas animations |

<div align="center">

---

Made with ☕ by **LixVIII** · part of the **LixCore** collection

</div>
