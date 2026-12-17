---
name: session-xray
description: Audit local AI coding agent sessions (Claude Code, Codex, Cursor, ZCode, Qoder, DSH, Antigravity, Pi, OpenCode) to detect unused "zombie" skills eating system-prompt tokens, find context-bloat tool calls, suggest .claudeignore/.agentsignore rules, and generate an interactive single-file HTML cleanup report. Use when the user asks to audit/clean up skills, inspect token waste, or run a session health check.
---

# Session X-Ray

Run a local, 100% offline health check on the user's AI coding agent sessions, installed skills, and configured MCP servers.

## Workflow

1. **Ask which agents to scan first** (unless the user already specified exact agents or asked to scan all):
   - Default agents: `codex`, `cursor`, `claude-code`
   - Optional additional agents: `zcode`, `qoder`, `dsh`, `antigravity`, `pi`, `opencode` (or `all` to scan every supported agent)
   - Ask briefly in the user's language (e.g., default `codex, cursor, claude-code`, or add any of `zcode, qoder, dsh, antigravity, pi, opencode` / `all`).
2. Run the CLI from the current workspace with the selected `--agents` (always pass `-y` so `npx` never blocks on an interactive prompt):
   ```bash
   npx -y agents-xray --agents codex,cursor,claude-code --days 30 --out ./session-xray-report.html
   ```
   - Use `--agents all` if the user wants every supported agent scanned, or a comma-separated list like `--agents codex,cursor,claude-code,zcode,qoder,dsh,antigravity,pi`.
   - If the user asks in Chinese, append `--lang zh`.
   - If the user specifies another project path, pass it as a positional arg (`npx -y agents-xray /path/to/repo --out ./session-xray-report.html`), or use `--projects-dir /path/to/workspace` to scan all repos in a parent folder.
   - If running locally inside the `session-xray` repository before publish, run `node dist/cli.js` instead of `npx -y agents-xray`.
3. Read the stdout summary (or re-run with `--json` if you need exact structured fields).
4. Present a concise 4-line summary to the user:
   - Overall Health Score, Grade, and which agents were scanned/detected
   - How many **Zombie Skills** (0 calls), **Bloated Descriptions**, and **Unhobble Lint** outdated-constraint warnings were found, plus estimated wasted tokens
   - Top 1–2 **Context Bloat Offenders** (large tool outputs billed repeatedly across turns) & suggested `.claudeignore` rules
   - Clickable path to `./session-xray-report.html` so the user can check boxes and copy the reversible `_disabled_skills/` archive command.
5. **Never delete skill directories automatically** — always let the user review and run the generated archive (`mv` / `Move-Item`) command themselves.
