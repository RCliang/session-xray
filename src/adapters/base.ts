import fs from 'node:fs';
import path from 'node:path';
import type { SessionRecord, ToolCallRecord } from '../types.js';

export interface SessionAdapter {
  readonly id: string;
  readonly name: string;
  collect(sinceMs: number): SessionRecord[];
}

/**
 * Recursively collects files matching a predicate with safe error handling and mtime filtering.
 */
export function walkFiles(
  rootDir: string,
  predicate: (filePath: string) => boolean,
  sinceMs: number,
  maxDepth = 5,
): string[] {
  const results: string[] = [];

  function visit(dir: string, depth: number) {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath, depth + 1);
      } else if (entry.isFile() && predicate(fullPath)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.mtimeMs >= sinceMs) {
            results.push(fullPath);
          }
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  visit(rootDir, 0);
  return results;
}

/**
 * Extracts skill name from a file path pointing to .../skills/<name>/SKILL.md
 */
export function extractSkillFromPath(rawText: string): string | undefined {
  const normalized = rawText.replace(/\\/g, '/');
  const match = normalized.match(/\/skills\/([^/\s"']+)\/SKILL\.md/i);
  return match ? match[1].toLowerCase() : undefined;
}

/**
 * Extracts slash command skill invocations like `/skill-name` at the start of a prompt
 */
export function extractSlashSkill(promptText: string): string | undefined {
  const trimmed = promptText.trim();
  const match = trimmed.match(/^\/([a-zA-Z0-9][a-zA-Z0-9_-]{1,50})(?:\s|$)/);
  return match ? match[1].toLowerCase() : undefined;
}

/**
 * Extracts MCP server name from common tool naming conventions:
 * - Claude Code: mcp__<server>__<tool>
 * - Antigravity / Codex: mcp_<server>_<tool>
 */
export function extractMcpServer(toolName: string): string | undefined {
  const doubleUnderscore = toolName.match(/^mcp__([^_]+(?:-[^_]+)*)__/i);
  if (doubleUnderscore) return doubleUnderscore[1].toLowerCase();

  const singleUnderscore = toolName.match(/^mcp_([^_]+(?:-[^_]+)*)_/i);
  if (singleUnderscore) return singleUnderscore[1].toLowerCase();

  return undefined;
}

/**
 * Finalizes remainingTurns and compoundTokens for all tool calls in a session.
 */
export function finalizeToolCalls(toolCalls: ToolCallRecord[], totalTurns: number): void {
  const safeTotal = Math.max(1, totalTurns);
  for (const tc of toolCalls) {
    tc.remainingTurns = Math.max(1, safeTotal - tc.turnIndex);
    tc.compoundTokens = tc.outputTokens * tc.remainingTurns;
  }
}
