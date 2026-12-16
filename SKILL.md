---
name: session-xray
description: Audit local AI coding agent sessions (Claude Code, Codex, Cursor, OpenCode, DSH, ZCode, Antigravity) to detect unused "zombie" skills eating system-prompt tokens, find context-bloat tool calls, suggest .claudeignore/.agentsignore rules, and generate an interactive single-file HTML cleanup report. Use when the user asks to audit/clean up skills, inspect token waste, or run a session health check.
---

# Session X-Ray

Run a local, 100% offline health check on the user's AI coding agent sessions, installed skills, and configured MCP servers.

## Workflow

1. Run the CLI from the current workspace:
   ```bash
   npx session-xray --days 30 --out ./session-xray-report.html
   ```
   (If developing locally inside the `session-xray` repository, run `node dist/cli.js --days 30 --out ./session-xray-report.html`.)
2. Read the stdout summary (or re-run with `--json` if you need exact structured fields).
3. Present a concise 4-line summary to the user:
   - Overall Health Score & Grade
   - How many **Zombie Skills** (0 calls) and **Bloated Descriptions** were found, plus estimated wasted tokens
   - Top 1–2 **Context Bloat Offenders** (large tool outputs billed repeatedly across turns)
   - Clickable path to `./session-xray-report.html` so the user can check boxes and copy the reversible `_disabled_skills/` archive command.
4. **Never delete skill directories automatically** — always let the user review and run the generated archive (`mv` / `Move-Item`) command themselves.
