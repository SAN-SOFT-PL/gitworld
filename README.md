<div align="center">

<img src="gitworld-desktop/build/icon.png" alt="GitWorld Logo" width="96" height="96" />

# GitWorld

**A fast, modern desktop Git client built with Java 21, Spring Boot, Angular 19, and Electron.**

![Java](https://img.shields.io/badge/Java-21-ED8B00?style=for-the-badge&logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.4-6DB33F?style=for-the-badge&logo=springboot&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-19-DD0031?style=for-the-badge&logo=angular&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-33-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Platforms](https://img.shields.io/badge/Platforms-Linux%20%7C%20macOS%20%7C%20Windows-1f6feb?style=for-the-badge)

</div>

> ⚡ **Note:** This is a heavily vibecoded app and is provided **"as is"**, with **no warranty** of any kind.

### macOS First Launch

Because the macOS build is unsigned, macOS Gatekeeper may block it on first launch. Run this one-liner in Terminal after moving `GitWorld.app` to `/Applications`:

```bash
sudo xattr -cr /Applications/GitWorld.app
```

---

## Screenshots

### Visual Commit Graph
![GitWorld Commit Graph](docs/screenshots/commit-graph.jpg)

### 3-Pane Merge Conflict Resolver
![GitWorld Merge Conflict Resolver](docs/screenshots/conflict-resolver.jpg)

---

## Features

- **Visual Commit Graph** — Interactive branch lanes, merge topology, ref badges (`HEAD`, local & remote branches, tags, stashes), and instant commit inspection.
- **Multi-Account & SSH Profiles** — Connect multiple GitHub accounts via OAuth Device Flow, auto-detect `~/.ssh` keys, rename profiles inline, and switch active profiles with one click from the toolbar.
- **Full Staging & Diff Viewer** — Stage/unstage files or individual hunks, inspect syntax-highlighted diffs, amend commits, and manage stashes cleanly.
- **Multi-Repo Tabbed Workspace** — Keep multiple repositories open in tabs, jump to the Home screen (`+` or `Ctrl+O` / `Cmd+O`) to open, clone, or pick from recent repositories.
- **Integrated Terminal** — Built-in PTY terminal (`xterm.js` + `pty4j`) synced to the active repository directory.
- **Cross-Platform Desktop Packaging** — Packaged into native installers for **Linux** (`AppImage`, `deb`), **macOS** (`dmg`, `zip`), and **Windows** (`nsis`, `portable`).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Shell** | Electron 33, `electron-builder` |
| **Frontend** | Angular 19 (Standalone Components, Signals), `lucide-angular`, `xterm.js` |
| **Backend** | Java 21, Spring Boot 3.4.3, Eclipse JGit, `pty4j`, WebSockets |
| **Build** | Apache Maven 3.9+, npm |

---

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + O` / `Cmd + O` | Open Home view (Open, Clone, Recent Repositories) |
| `Esc` | Close active diff / modal |

---

## Building from Source

### Prerequisites

- **Java 21+**
- **Apache Maven 3.9+**
- **Node.js 20+** and **npm**
- Native `git` CLI available on `PATH`

### Single-Command Desktop Build (Linux)

```bash
mvn clean package
```

Build outputs:
- Backend executable JAR: `gitworld-backend/target/gitworld-backend-1.0.5.jar`
- Desktop bundle: `gitworld-desktop/dist/`

```bash
./gitworld-desktop/dist/GitWorld-1.0.5.AppImage
```

### Development Mode

Run backend, Angular dev server, and Electron in separate terminals:

```bash
# 1. Start Spring Boot backend
mvn -pl gitworld-backend spring-boot:run

# 2. Start Angular dev server
npm --prefix gitworld-frontend start

# 3. Launch Electron against the dev server
GITWORLD_DEV_URL=http://localhost:4200 GITWORLD_DEV_API=http://127.0.0.1:8080 npm --prefix gitworld-desktop start
```

---

## CI/CD & Automated Releases

This repository includes a cross-platform GitHub Actions workflow at [`.github/workflows/build.yml`](.github/workflows/build.yml):

- **Every push / PR** builds and tests the backend, compiles the Angular frontend, packages Electron installers for **Linux**, **macOS**, and **Windows**, and uploads them as workflow artifacts.
- **Pushing a version tag** (e.g. `git tag v1.0.0 && git push origin v1.0.0`) automatically creates a **GitHub Release** with all platform binaries attached.
