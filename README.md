<div align="center">

# 🩻 Session X-Ray

**X-ray your AI coding agent sessions: expose zombie skills silently burning your system prompt every turn, catch compound context bloat, and generate safe reversible cleanup commands.**

[![Zero Runtime Dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)](#)
[![100% Local & Offline](https://img.shields.io/badge/privacy-100%25%20local%20%26%20offline-38bdf8?style=flat-square)](#)
[![Node.js >=18](https://img.shields.io/badge/node-%3E%3D18-6366f1?style=flat-square)](#)
[![Bilingual UI](https://img.shields.io/badge/UI-EN%20%2F%20%E4%B8%AD%E6%96%87-a78bfa?style=flat-square)](#)
[![License: MIT](https://img.shields.io/badge/license-MIT-fbbf24?style=flat-square)](LICENSE)

<br />

```bash
# Run directly via npx
npx agents-xray --open

# Or install directly as an Agent Skill (Claude Code / Codex / Cursor / Antigravity)
npx skills add RCliang/session-xray
```

<br />

<img src="./docs/assets/report-hero.png" alt="Session X-Ray Interactive Report Preview" width="100%" />

</div>

---

## 💡 Why Session X-Ray?

Heavy **Claude Code**, **Codex CLI**, **Cursor**, and **Antigravity** users suffer from **Skill Hoarding Syndrome**:

1. **🧟 The Zombie Skill Tax**: You install 40+ skills from GitHub, actually use 5 of them, and the other 35 *"zombie skills"* keep injecting their `name + description` into your system prompt on **every single turn** — silently burning hundreds of thousands of input tokens and degrading skill routing.
2. **💥 Compound Context Bloat**: One giant `npm test --verbose` log or `package-lock.json` read on Turn 3 doesn't just cost 10k tokens once — it gets **re-billed across the next 25 turns** (`10k × 25 = 250k tokens`).
3. **🔌 Unused MCP Schema Bloat**: Configured MCP servers you never call still inject thousands of tokens of tool JSON schemas into every conversation.

**Session X-Ray** audits your local skills, MCP configs, and agent session logs **100% offline** (zero data leaves your machine), then generates a **single-file interactive HTML report** where you can check off zombie skills and copy a **reversible** archive command.

---

## ✨ Key Features

| Feature | What it does |
| :--- | :--- |
| **🧟 Zombie Skill Hunter** | Cross-references all installed `SKILL.md` files against real session logs to separate **🔥 Hot**, **💤 Warm**, **🐘 Bloated**, and **🧟 Zombie (0 calls)** skills. |
| **⚠️ Unhobble Lint (Outdated Constraint Scanner)** | Inspired by Anthropic's *Unhobbling agent harnesses* — statically flags `SKILL.md` files packed with excessive `MUST/CRITICAL` shouting, legacy `<thinking>` tags, redundant self-check slogans, or oversized bodies (>3.5k tok). |
| **🌐 Global vs 📁 Project Scopes** | Walks upward from your current subdirectory to the Git root (`.git`) so nested monorepos work seamlessly. Clearly tags Global vs Project skills and archives them to separate `_disabled_skills/` folders. |
| **🧹 Safe Reversible Cleanup** | Check boxes in the HTML report to see **live per-turn & monthly token savings**, then copy a one-click **PowerShell** or **Bash/Zsh** `mv` archive script (never `rm -rf`). |
| **💥 Compound Bloat Waterfall** | Ranks oversized tool outputs by true compound cost (`outputTokens × remainingTurns`) so you immediately see what blew up your context window. |
| **🛡️ Auto `.claudeignore` / `.agentsignore`** | Detects giant lockfiles & build artifacts that triggered real bloat and generates a ready-to-paste ignore file. |
| **📸 One-Click Share Card PNG** | Exports a 1200×630 dark-mode summary card directly from your browser (zero server needed) for sharing on X / Reddit / team chat. |
| **🔌 MCP Overhead Audit** | Detects configured MCP servers with 0 calls that still inject tool schemas every turn. |
| **🌍 Instant EN / 中文 Toggle** | Defaults to English (`--lang en`) with a live **EN / 中文** switcher right in the report header. |

---

## 🏗️ How It Works

```mermaid
flowchart LR
    A["📂 Installed Skills<br/>~/.agents, ~/.claude, ~/.codex<br/>+ Git-root upward scan"] --> D["⚙️ Session X-Ray Analyzer<br/>100% Local · Zero Deps"]
    B["🔌 MCP Configs<br/>claude.json, cursor/mcp.json<br/>codex/config.toml, .mcp.json"] --> D
    C["📜 Agent Session Logs<br/>Claude Code · Codex · Cursor<br/>OpenCode · DSH · ZCode · Antigravity"] --> D
    D --> E["📊 Single-File HTML Report<br/>Health Score · Zombie Cleanup<br/>Compound Bloat Waterfall"]
    D --> F["💻 Terminal Summary / JSON<br/>CI & Agent Skill Friendly"]
```

---

## 🚀 Quick Start

### 1. Run via `npx` (No installation required)

```bash
# Audit default agents (codex, cursor, claude-code) + open localhost 1-Click Hide/Restore UI
npx agents-xray --serve

# Audit ALL supported agents with 1-Click Hide/Restore buttons in browser
npx agents-xray --agents all --serve --lang zh

# Generate a static offline HTML report without starting a local server
npx agents-xray --open

# List or restore hidden skills anytime from CLI
npx agents-xray disabled
npx agents-xray restore <skill-name>
npx agents-xray restore --all

# Audit a custom subset of agents
npx agents-xray --agents codex,cursor,claude-code,zcode,qoder,dsh,antigravity,pi --open

# Audit global skills + a specific project directory
npx agents-xray /path/to/your-repo --open

# Audit global skills + ALL project repos under a parent workspace directory
npx agents-xray --projects-dir /path/to/projects --open

# Preview immediately with realistic demo data
npx agents-xray --demo --open

# Customize lookback window, default language (en | zh), or output path
npx agents-xray --days 14 --lang zh -p /path/to/repo --out ./my-xray.html

# Output structured JSON to stdout (great for scripting / CI)
npx agents-xray --json
```

> Built-in / default skills shipped by agent runtimes (e.g. Codex `.system` or Antigravity `builtin` skills) are **automatically excluded** so only your own installed skills are audited. Pass `--include-builtin` if you want to inspect them too.

#### Terminal Output Preview

```text
=== Session X-Ray Summary ===
Health Score   : 28/100 (D · Context Black Hole)
Sessions/Turns : 18 sessions · 342 turns (last 30d)
Skills Audited : 13 total | 🔥 2 hot | 💤 2 warm | 🧟 8 zombie
Zombie Tax     : 875 tok/turn (~299.3k tok wasted over 30d)
MCP Servers    : 3 configured | 🧟 2 unused
HTML Report    : ./session-xray-report.html
```

<details>
<summary><b>📸 Click to view the full interactive report screenshot (Cleanup Drawer + Bloat Waterfall + MCP Audit)</b></summary>
<br />
<img src="./docs/assets/report-full.png" alt="Session X-Ray Full Report Screenshot" width="100%" />
</details>

---

### 2. Install as an Agent Skill

This repository ships with a standard [`SKILL.md`](./SKILL.md) at the repo root, so users can install it directly as a Skill in one command:

```bash
# Option A: Install via the skills CLI (recommended, cross-agent)
npx skills add RCliang/session-xray

# Option B: Clone manually into your global skills folder
git clone https://github.com/RCliang/session-xray.git ~/.agents/skills/session-xray

# Option C: Clone directly for Claude Code
git clone https://github.com/RCliang/session-xray.git ~/.claude/skills/session-xray
```

Once installed, simply trigger it with natural language inside your coding agent:

- **Audit (EN)**: *"Run a session x-ray on my last 30 days and tell me which skills I should clean up."*
- **Audit (中文)**: *“帮我做一次 session 体检，看看哪些 skill 该清理了。”*
- **Restore (EN)**: *"Show my hidden skills and restore `html-ppt`."*
- **Restore (中文)**: *“看看我之前隐藏了哪些 skill，把 `html-ppt` 恢复出来。”*

Your agent will ask which agents to scan (default: `codex, cursor, claude-code`, plus optional `zcode, qoder, dsh, antigravity, pi, opencode` or `all`), run `npx -y agents-xray@latest`, summarize your Health Score, zombie skills, Unhobble Lint warnings, and context bloat offenders, and hand you the clickable HTML report.

---

## ↩️ Restoring Hidden Skills

**Session X-Ray never deletes any skill.** Hiding a skill safely moves it into a reversible vault and writes its exact original path into `manifest.json`:
- **Global skills** → `~/.agents/_disabled_skills/`
- **Project-scoped skills** → `<repo>/.agents/_disabled_skills/`

You can restore any hidden skill back to its original location (`~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`, etc.) in **4 ways**:

1. **⚡ 1-Click in the Browser (`--serve`)**
   ```bash
   npx -y agents-xray@latest --serve --lang zh
   ```
   Open the **📦 Hidden Skills Vault** section (or look at any row you just hid) and click **↩️ Restore** next to a skill, or **↩️ Restore All**.

2. **💻 One Command via CLI**
   ```bash
   # List all hidden skills and their original paths
   npx -y agents-xray@latest disabled

   # Restore a specific skill back to its original directory
   npx -y agents-xray@latest restore <skill-name>

   # Restore all hidden skills at once
   npx -y agents-xray@latest restore --all
   ```

3. **💬 Natural Language via Agent Skill**
   Simply tell your agent: *"Restore my hidden `html-ppt` skill"* or *“把我之前隐藏的 `html-ppt` 恢复出来”*.

4. **📄 Offline HTML / Manual Fallback**
   In a static `file://` report, click **↩️ Restore** next to an archived skill to copy its single-skill restore command, or toggle the Cleanup Drawer to **↩️ Restore Cmd** to copy the batch reverse `Move-Item` / `mv` script. You can also manually move the folder out of `_disabled_skills/` back into its original `skills/` directory.

---

## 🧩 Supported Agents & Adapters

| Agent | Session Log Path | Status |
| :--- | :--- | :--- |
| **Claude Code** | `~/.claude/projects/**/*.jsonl` | ✅ Built-in (default) |
| **Codex CLI** | `~/.codex/sessions/**/*.jsonl` | ✅ Built-in (default) |
| **Cursor** | `~/.cursor/projects/*/agent-transcripts/*.jsonl` | ✅ Built-in (default) |
| **ZCode** | `~/.zcode/cli/db/db.sqlite` (and JSONL fallback) | ✅ Built-in (`--agents zcode`) |
| **Qoder / Qoder-CN** | `~/.qoder/projects/**/*.jsonl`, `~/.qoder-cn/projects/**/*.jsonl` | ✅ Built-in (`--agents qoder`) |
| **DSH (DeepSeek Harness)** | `$DSH_HOME/sessions/**/session*.jsonl(.zstd)` (multi-frame zstd) | ✅ Built-in (`--agents dsh`) |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` | ✅ Built-in (`--agents antigravity`) |
| **Pi** | `~/.pi/agent/sessions/**/*.jsonl` | ✅ Built-in (`--agents pi`) |
| **OpenCode** | `~/.local/share/opencode/storage/` (`~/Library/Application Support/opencode/storage` / `%LOCALAPPDATA%/opencode/storage`) | ✅ Built-in (`--agents opencode`) |
| **Gemini CLI / Windsurf / More** | PRs welcome! | 🚧 Roadmap |

> **Cross-platform & Node.js note**: Works on **macOS, Windows, and Linux** (cleanup commands in the HTML report automatically switch between Bash/Zsh and PowerShell). Reading ZCode's `db.sqlite` (`node:sqlite`) and DSH's `.jsonl.zstd` (`zlib.zstdDecompressSync`) uses built-in APIs available in **Node.js >= 22.15** (older Node 18/20 versions run fine and safely skip those formats).

Want to add support for your favorite agent? Implement the lightweight `SessionAdapter` interface in [`src/adapters/base.ts`](./src/adapters/base.ts) and register it in [`src/adapters/index.ts`](./src/adapters/index.ts).

---

## 🛠️ Local Development

```bash
git clone https://github.com/RCliang/session-xray.git
cd session-xray
npm install
npm run build
npm run demo
```

## 📄 License

MIT
