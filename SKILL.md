---
name: session-xray
description: Audit local AI coding agent sessions (Claude Code, Codex, Cursor, ZCode, Qoder, DSH, Antigravity, Pi, OpenCode) to detect unused "zombie" skills eating system-prompt tokens, find context-bloat tool calls, suggest .claudeignore/.agentsignore rules, generate an interactive single-file HTML cleanup report, and list or restore previously hidden/archived skills. Use when the user asks to audit/clean up skills, inspect token waste, run a session health check, or view/restore hidden skills.
---

# Session X-Ray

Run a local, 100% offline health check on the user's AI coding agent sessions, installed skills, and configured MCP servers — and safely hide or restore skills anytime without deleting anything.

## Audit Workflow

1. **Ask which agents to scan first** (unless the user already specified exact agents or asked to scan all):
   - Default agents: `codex`, `cursor`, `claude-code`
   - Optional additional agents: `zcode`, `qoder`, `dsh`, `antigravity`, `pi`, `opencode` (or `all` to scan every supported agent)
   - Ask briefly in the user's language (e.g., default `codex, cursor, claude-code`, or add any of `zcode, qoder, dsh, antigravity, pi, opencode` / `all`).
2. Run the CLI from the current workspace with the selected `--agents` (always pass `-y` so `npx` never blocks on an interactive prompt):
   ```bash
   npx -y agents-xray@latest --agents codex,cursor,claude-code --days 30 --out ./session-xray-report.html
   ```
   - Use `--agents all` if the user wants every supported agent scanned, or a comma-separated list like `--agents codex,cursor,claude-code,zcode,qoder,dsh,antigravity,pi`.
   - If the user asks in Chinese, append `--lang zh`.
   - If the user wants true **1-click Hide / Restore** buttons directly inside the HTML page, tell them to run `npx -y agents-xray@latest --serve --lang zh` (starts a localhost-only `127.0.0.1` UI with per-skill Hide/Restore buttons and a Hidden Skills Vault).
   - If the user specifies another project path, pass it as a positional arg (`npx -y agents-xray@latest /path/to/repo --out ./session-xray-report.html`), or use `--projects-dir /path/to/workspace` to scan all repos in a parent folder.
   - If running locally inside the `session-xray` repository before publish, run `node dist/cli.js` instead of `npx -y agents-xray@latest`.
3. Read the stdout summary (or re-run with `--json` if you need exact structured fields).
4. Present a concise 4-line summary to the user:
   - Overall Health Score, Grade, and which agents were scanned/detected
   - How many **Zombie Skills** (0 calls), **Bloated Descriptions**, and **Unhobble Lint** outdated-constraint warnings were found, plus estimated wasted tokens
   - Top 1–2 **Context Bloat Offenders** (large tool outputs billed repeatedly across turns) & suggested `.claudeignore` rules
   - Clickable path to `./session-xray-report.html` (and remind them that hidden skills are safely archived in `_disabled_skills/` and can be restored anytime via CLI, `--serve`, or by asking in chat).
5. **Never delete skill directories automatically** — always use reversible archiving (`_disabled_skills/`) or let the user run the generated archive command themselves.

## Restoring Hidden Skills

Hidden skills are **never deleted**. They are moved into `~/.agents/_disabled_skills/` (global) or `<repo>/.agents/_disabled_skills/` (project-scoped) alongside a `manifest.json` that records each skill's exact original path.

When the user asks to view or restore hidden skills (e.g. *"list hidden skills"*, *"restore my `html-ppt` skill"*, *“看看我隐藏了哪些 skill”*, *“把我之前隐藏的 `html-ppt` 恢复出来”*, *“全部恢复”*):

```bash
# 1. List all archived skills and their original paths
npx -y agents-xray@latest disabled

# 2. Restore one or more skills back to their original directories
npx -y agents-xray@latest restore <skill-name>

# 3. Restore all hidden skills at once
npx -y agents-xray@latest restore --all
```

*(Use `node dist/cli.js` instead of `npx -y agents-xray@latest` when running locally inside the `session-xray` repo before publish.)*

Other restore options to mention if helpful:
- **1-Click in Browser**: run `npx -y agents-xray@latest --serve` and click **↩️ Restore** (or **Restore All**) inside the **Hidden Skills Vault** section.
- **Static Offline Report**: switch the Cleanup Drawer from **Archive Cmd** to **↩️ Restore Cmd** and copy the reverse `mv` / `Move-Item` command, or click **↩️ Restore** next to an item to copy its single-skill restore command.
