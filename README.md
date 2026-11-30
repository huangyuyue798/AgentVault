# AgentVault

**Your AI agents' work, kept in one place you can actually see.**

[简体中文](README.zh-CN.md) · [English](README.md)

AgentVault is a friendly desktop app that collects the files and long-term memories your AI coding agents produce into a visual bookshelf — no knowledge-base setup, no command line, no cloud account, no registration.

![AgentVault overview](docs/screenshot-overview.png)

> Full Chinese guide: [README.zh-CN.md](README.zh-CN.md) · [使用说明.md](使用说明.md)

---

## Screenshots

| Overview — archive at a glance, daily output wave chart | My library — projects and memories as books on a shelf |
|---|---|
| ![Overview](docs/screenshot-overview.png) | ![Library](docs/screenshot-library.png) |

| Full-text search — search inside every document | Timeline — mind map of daily output, click to open files |
|---|---|
| ![Search](docs/screenshot-search.png) | ![Timeline](docs/screenshot-timeline.png) |

| Skill injection — one click installs a trigger skill into 9 agent platforms | Settings — interface language and 5 themes |
|---|---|
| ![Skill injection](docs/screenshot-skill-injection.png) | ![Settings](docs/screenshot-settings.png) |

---

## Who is this for?

- You use **more than one AI agent** (Claude Code, Cursor, WorkBuddy, Codex, Pi, DSH, Qoder, OpenCode, ZCode) and want their outputs in one place.
- You **don't want to learn Obsidian, Git, or a CLI** just to keep track of what your agents did.
- You want your files **on your own machine or USB drive**, not in someone's cloud.
- You prefer **clicking** over typing commands.

If you live in the terminal, a built-in CLI and an MCP server are included too — but the graphical interface is the main experience.

## How it works

1. **Download** a build for Windows / macOS / Linux. Portable — unzip and run, no installation.
2. Open **Skill Injection** → **Find agents**. AgentVault scans your computer, finds installed agents, and installs an `agent-vault` **trigger skill** into each one with one click.
3. **Keep working as usual.** When you say *"archive this to the local library"*, your agent loads the skill automatically, knows the exact library path, and saves your deliverables there.
4. Open **My Library** to see everything as books on shelves. Click a book to open it; click a project to look inside.

The app follows your **system language** automatically (Chinese / English), switchable any time in Settings.

### Trigger phrases

The installed skill fires when you say things like:

- "archive this to the local library" / "archive the deliverables"
- "save this to the library" / "save to AgentVault"
- "remember this: …" (long-term preferences, conventions, facts)

The skill file contains the absolute library path and a step-by-step workflow, so the agent never has to guess where the library lives. The lightweight marker block written into `CLAUDE.md` / `AGENTS.md` only points the agent to the skill — it does not stuff instructions into memory.

> After moving the app to a different folder, re-inject once to refresh the absolute path inside the skill.

## Features

- **Visual library** — projects and memories as books on shelves; click to open, drill into projects.
- **Trigger-based skill injection** — one click installs a real, auto-triggering Skill into 9 agent platforms (not just a memory rule).
- **Full-text search** — search *inside* documents, not just filenames; jump straight to the matching line.
- **Built-in Markdown editor** — live preview, no external editor needed.
- **Import memories** — pull memories from other agent platforms; existing content is never overwritten.
- **Timeline & mind map** — browse output history by date, with an editable file-mapping view.
- **Daily output chart** — a smooth wave chart of daily deliverables on the home page.
- **Procedural covers** — every book gets a cover automatically, offline.
- **Portable** — the library lives next to the app; copy the folder to a USB drive and everything moves with it.
- **Power tools** — built-in CLI and MCP server, Git sync, 5 themes, Ctrl+K command palette, desktop shortcut.

## Privacy

Plain local text files. Core features need no account, no telemetry, no network. Covers are generated locally; the optional AI cover mode only runs if you configure it yourself.

## Downloads & builds

| Platform | Package |
|---|---|
| Windows | [AgentVault-Setup.exe](https://github.com/huangyuyue798/AgentVault/releases/download/v1.0.0/AgentVault-Setup.exe) (installer) or [AgentVault-win32-portable.zip](https://github.com/huangyuyue798/AgentVault/releases/download/v1.0.0/AgentVault-win32-portable.zip) (portable) |
| macOS | `dist/AgentVault-darwin/AgentVault.app` (rebuild on a Mac with `build/build-mac.sh` for full framework links) |
| Linux | `dist/AgentVault-linux/AgentVault` |

Published builds: [v1.0.0 Releases](https://github.com/huangyuyue798/AgentVault/releases/tag/v1.0.0). To build from source:

```bash
npm install          # requires Node.js + npm
npm run build:win    # or build:mac / build:linux / build:all
```

The GUI bundles its runtime and built-in CLI — click the `>_ CLI` button in the title bar to run `av` commands inside the app. Node.js is only needed to build from source or to run `av` / MCP as standalone tools from an external terminal.

## Project layout

```
AgentVault/
  src/core/     core logic (paths, config, platform adapters, injection, archive, search)
  src/ui/       Electron renderer (GUI)
  src/cli/      av command-line tool
  src/mcp/      MCP server
  build/        build scripts for the three platforms
  assets/       application icons
dist/           built portable packages (not committed)
```

## License

[MIT](LICENSE). Third-party components: marked (MIT); optional DreamLite covers use model weights under CC BY-NC 4.0 — you supply them yourself.
