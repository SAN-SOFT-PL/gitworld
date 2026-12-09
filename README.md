<div align="center">

<img src="gitworld-desktop/build/icon.png" alt="GitWorld Logo" width="96" height="96" />

# GitWorld

**A fast, AI-native desktop Git client built with Java 21, Spring Boot, Angular 19, and Electron.**

![Java](https://img.shields.io/badge/Java-21-ED8B00?style=for-the-badge&logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.4-6DB33F?style=for-the-badge&logo=springboot&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-19-DD0031?style=for-the-badge&logo=angular&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-33-47848F?style=for-the-badge&logo=electron&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-AI%20Code%20Review-f59e0b?style=for-the-badge)
![Platforms](https://img.shields.io/badge/Platforms-Linux%20%7C%20macOS%20%7C%20Windows-1f6feb?style=for-the-badge)

</div>

> ⚡ **Note:** This is a heavily vibecoded app and is provided **"as is"**, with **no warranty** of any kind.

---

## AI-Native Code Review & Smart Sessions (MCP)

GitWorld lets you connect AI coding agents like **Codex**, **Antigravity**, or **Claude Code** directly to your repository view via a **Smart Session** and the bundled **Model Context Protocol (MCP)** server — turning your diffs and repository files into a live, threaded code review conversation.

<div align="center">
  <img src="docs/screenshots/inline-ai-review.png" alt="Inline AI Code Review Thread in GitWorld" width="760" />
</div>

### How It Works

1. **Launch or Attach an AI Agent in One Click**
   - Click the glowing **AI** button in the top toolbar to open your configured agent CLI (`codex`, `agy`, or `claude`) inside the integrated terminal — `GITWORLD_SESSION_ID` and `{session}` are automatically injected.
   - Or click the glowing **MCP** split button in the bottom status bar to copy your **Session ID**, **SmartView Link**, **Short Agent Prompt**, or **Full MCP Config + Prompt**.

<div align="center">
  <img src="docs/screenshots/ai-toolbar.png" alt="Top Toolbar with AI Launch Button" width="320" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/mcp-status-bar.png" alt="Status Bar with MCP Split Button and Compact Graph" width="360" />
</div>

2. **Comment Anywhere — Diffs or Unchanged Files**
   - Leave inline comments on any diff line, multi-line range (right-click or `Shift+Click`), or file.
   - Open any unchanged file in the repository (`Ctrl + P` / **Open File**) to ask questions or suggest follow-up edits there too.
   - Press `Enter` to submit (`Ctrl + Enter` for a newline) and manage threads in the **Review Drawer** (`Clear Closed`, `Clear All`).

3. **Live Back-and-Forth Discussion via MCP**
   - The connected agent listens for your comments in real time (`wait_for_review`), reads thread history (`get_review_thread`), replies inline (`reply_to_review`), resolves or reopens discussions (`resolve_review` / `reopen_review`), adds its own observations (`add_review_comment`), inspects what you are currently viewing (`get_active_context`), and can jump your UI directly to a file or line (`focus_file_in_ui`).
   - Open **SmartView** (`?smartview=1&session=...`) in a browser or side pane for a clean, focused review session.

<details>
<summary><strong>Bundled MCP Server & Available Tools</strong></summary>

GitWorld includes `gitworld-mcp/index.mjs` (packaged in Linux `.deb` builds at `/opt/GitWorld/resources/mcp/index.mjs`), which automatically discovers the running GitWorld backend via `~/.gitworld/instances/<port>.json`.

| MCP Tool | Purpose |
| :--- | :--- |
| `list_sessions` | List active GitWorld Smart Sessions |
| `list_reviews` | List open/resolved review threads for a session |
| `wait_for_review` | Wait for the next user comment or reply in real time |
| `get_review_thread` | Read full message history and code context of a thread |
| `reply_to_review` | Post an agent reply inline on the code |
| `resolve_review` / `reopen_review` | Mark a thread resolved or reopen it |
| `add_review_comment` | Start a new inline review comment from the agent |
| `get_active_context` | Inspect the active repository, commit, and file in the UI |
| `focus_file_in_ui` | Navigate the GitWorld UI to a specific file and line |

</details>

---

## Screenshots

### Visual Commit Graph
![GitWorld Commit Graph](docs/screenshots/commit-graph.jpg)

### 3-Pane Merge Conflict Resolver
![GitWorld Merge Conflict Resolver](docs/screenshots/conflict-resolver.jpg)

### Sidebar, Branch Counters & Quick Links
<img src="docs/screenshots/sidebar-quick-links.png" alt="Sidebar with Quick Links and Ahead/Behind Branch Counters" width="320" />

---

## Features

- **AI Smart Sessions & MCP Review** — Inline threaded discussions with Codex, Antigravity, or Claude Code directly on diffs and unchanged files, plus one-click AI terminal presets and SmartView links.
- **Visual Commit Graph** — Interactive branch lanes, merge topology, ref badges (`HEAD`, local & remote branches, tags, stashes), compact Date/SHA columns, and **Compact / Full** graph layout options in Settings.
- **Smart Code Navigation** — `Ctrl + Click` symbol jump across the repository (with a wide, right-aligned scrollable picker for long file paths) and **Mouse Back / Forward** history navigation across clicked code locations and files.
- **Full Staging & Diff Viewer** — Stage/unstage files or individual hunks, expand context gaps (`+N more lines`, `↓ +10`, `↑ +10`), sort files (`Path`, `A-Z`, `Z-A`), open unchanged files (`Ctrl + P`), amend commits, and manage stashes.
- **Sidebar & Quick Links** — Filter branches, remotes, and tags, track ahead/behind counts (`↑1 ↓0`), and pin **Quick Links** (Jira, Miro, PRs, docs) with favicons right in the sidebar.
- **Multi-Account & SSH Profiles** — Connect multiple GitHub accounts via OAuth Device Flow, auto-detect `~/.ssh` keys, rename profiles inline, and switch active profiles with one click.
- **Multi-Repo Tabbed Workspace** — Keep multiple repositories open in tabs and jump to the Home screen (`+` or `Ctrl + O` / `Cmd + O`) to open, clone, or pick from recent repositories.
- **Integrated PTY Terminal** — Built-in terminal (`xterm.js` + `pty4j`) synced to the active repository directory.
- **Cross-Platform Desktop Packaging** — Packaged into native installers for **Linux** (`AppImage`, `deb`), **macOS** (`dmg`, `zip`), and **Windows** (`nsis`, `portable`).

---

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + O` / `Cmd + O` | Open Home view (Open, Clone, Recent Repositories) |
| `Ctrl + P` | Open any repository file (view & comment even on unchanged files) |
| `Ctrl + Click` | Jump to symbol definition / matching files |
| `Mouse Back / Forward` | Navigate backward/forward through clicked code locations |
| `Enter` / `Ctrl + Enter` | Submit inline review comment / insert newline |
| `Esc` | Close active diff / modal |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Shell** | Electron 33, `electron-builder` |
| **Frontend** | Angular 19 (Standalone Components, Signals), `lucide-angular`, `xterm.js` |
| **Backend** | Java 21, Spring Boot 3.4.3, Eclipse JGit, `pty4j`, WebSockets |
| **AI Integration** | Node.js MCP Server (`gitworld-mcp`), Smart Sessions |
| **Build** | Apache Maven 3.9+, npm |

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
- Backend executable JAR: `gitworld-backend/target/gitworld-backend-1.1.2.jar`
- Desktop bundle: `gitworld-desktop/dist/`

```bash
./gitworld-desktop/dist/GitWorld-1.1.2.AppImage
```

### macOS First Launch

Because the macOS build is unsigned, macOS Gatekeeper may block it on first launch. Run this one-liner in Terminal after moving `GitWorld.app` to `/Applications`:

```bash
sudo xattr -cr /Applications/GitWorld.app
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
