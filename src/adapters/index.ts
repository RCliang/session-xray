import type { SessionRecord } from '../types.js';
import { AntigravityAdapter } from './antigravity.js';
import type { SessionAdapter } from './base.js';
import { ClaudeCodeAdapter } from './claude-code.js';
import { CodexAdapter } from './codex.js';
import { CursorAdapter } from './cursor.js';
import { DshAdapter } from './dsh.js';
import { OpenCodeAdapter } from './opencode.js';
import { ZCodeAdapter } from './zcode.js';

export const BUILTIN_ADAPTERS: SessionAdapter[] = [
  new ClaudeCodeAdapter(),
  new CodexAdapter(),
  new CursorAdapter(),
  new OpenCodeAdapter(),
  new DshAdapter(),
  new ZCodeAdapter(),
  new AntigravityAdapter(),
];

export function collectAllSessions(days: number): {
  sessions: SessionRecord[];
  agentsDetected: string[];
} {
  const sinceMs = Date.now() - days * 24 * 60 * 60 * 1000;
  const sessions: SessionRecord[] = [];
  const agentsSet = new Set<string>();

  for (const adapter of BUILTIN_ADAPTERS) {
    const found = adapter.collect(sinceMs);
    if (found.length > 0) {
      agentsSet.add(adapter.name);
      sessions.push(...found);
    }
  }

  sessions.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

  return {
    sessions,
    agentsDetected: [...agentsSet],
  };
}
