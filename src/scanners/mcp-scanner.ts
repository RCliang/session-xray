import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServerInfo } from '../types.js';
import { collectAncestorProjectDirs } from './skill-scanner.js';

interface McpConfigTarget {
  filePath: string;
  source: string;
  format: 'json' | 'toml';
}

// Conservative average schema tokens injected into system prompt per MCP server (~6 tools x ~180 tokens)
const DEFAULT_MCP_SCHEMA_TOKENS = 1100;

export function scanConfiguredMcps(workspacePath: string): McpServerInfo[] {
  const home = os.homedir();
  const targets: McpConfigTarget[] = [
    { filePath: path.join(home, '.claude.json'), source: 'Claude Code (~/.claude.json)', format: 'json' },
    { filePath: path.join(home, '.claude', 'settings.json'), source: 'Claude Code (~/.claude/settings.json)', format: 'json' },
    { filePath: path.join(home, '.cursor', 'mcp.json'), source: 'Cursor (~/.cursor/mcp.json)', format: 'json' },
    { filePath: path.join(home, '.codex', 'config.toml'), source: 'Codex (~/.codex/config.toml)', format: 'toml' },
    { filePath: path.join(home, '.gemini', 'antigravity', 'mcp_config.json'), source: 'Antigravity', format: 'json' },
  ];

  // Also walk up from workspacePath to git root to find project-level .mcp.json
  for (const dir of collectAncestorProjectDirs(workspacePath)) {
    const projectName = path.basename(dir) || dir;
    targets.push({
      filePath: path.join(dir, '.mcp.json'),
      source: `Project: ${projectName} (.mcp.json)`,
      format: 'json',
    });
  }

  const seen = new Set<string>();
  const servers: McpServerInfo[] = [];

  for (const target of targets) {
    if (!safeExists(target.filePath)) continue;

    try {
      const raw = fs.readFileSync(target.filePath, 'utf-8');
      if (target.format === 'json') {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const mcpServers = parsed.mcpServers as Record<string, Record<string, unknown>> | undefined;
        if (!mcpServers || typeof mcpServers !== 'object') continue;

        for (const [name, cfg] of Object.entries(mcpServers)) {
          const key = `${name.toLowerCase()}@${target.source}`;
          if (seen.has(key)) continue;
          seen.add(key);

          servers.push({
            name,
            source: target.source,
            configPath: target.filePath,
            command: typeof cfg?.command === 'string' ? cfg.command : undefined,
            estimatedSchemaTokens: DEFAULT_MCP_SCHEMA_TOKENS,
          });
        }
      } else if (target.format === 'toml') {
        const matches = raw.matchAll(/^\s*\[mcp_servers\.([^\]]+)\]/gm);
        for (const match of matches) {
          const name = match[1].trim().replace(/^["']|["']$/g, '');
          const key = `${name.toLowerCase()}@${target.source}`;
          if (seen.has(key)) continue;
          seen.add(key);

          servers.push({
            name,
            source: target.source,
            configPath: target.filePath,
            estimatedSchemaTokens: DEFAULT_MCP_SCHEMA_TOKENS,
          });
        }
      }
    } catch {
      // Ignore malformed or restricted config files
    }
  }

  return servers;
}

function safeExists(target: string): boolean {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}
