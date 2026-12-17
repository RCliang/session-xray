import type { SessionRecord } from '../types.js';
import { AntigravityAdapter } from './antigravity.js';
import type { SessionAdapter } from './base.js';
import { ClaudeCodeAdapter } from './claude-code.js';
import { CodexAdapter } from './codex.js';
import { CursorAdapter } from './cursor.js';
import { DshAdapter } from './dsh.js';
import { OpenCodeAdapter } from './opencode.js';
import { PiAdapter } from './pi.js';
import { QoderAdapter } from './qoder.js';
import { ZCodeAdapter } from './zcode.js';

export const BUILTIN_ADAPTERS: SessionAdapter[] = [
  new ClaudeCodeAdapter(),
  new CodexAdapter(),
  new CursorAdapter(),
  new ZCodeAdapter(),
  new QoderAdapter(),
  new DshAdapter(),
  new AntigravityAdapter(),
  new PiAdapter(),
  new OpenCodeAdapter(),
];

export const DEFAULT_AGENT_IDS: readonly string[] = ['codex', 'cursor', 'claude-code'];

export const ALL_AGENT_IDS: readonly string[] = BUILTIN_ADAPTERS.map((a) => a.id);

const AGENT_ALIASES: Record<string, string> = {
  claude: 'claude-code',
  claudecode: 'claude-code',
  'claude_code': 'claude-code',
  'codex-cli': 'codex',
  qodor: 'qoder',
  'qoder-cn': 'qoder',
  'qoder-cli': 'qoder',
  agy: 'antigravity',
  'pi-agent': 'pi',
  deepseek: 'dsh',
};

export function normalizeAgentId(raw: string): string {
  const key = raw.trim().toLowerCase();
  return AGENT_ALIASES[key] || key;
}

export function resolveSelectedAdapters(agentIds?: string[]): SessionAdapter[] {
  const requested = agentIds && agentIds.length > 0 ? agentIds : [...DEFAULT_AGENT_IDS];
  const normalized = requested
    .flatMap((item) => item.split(','))
    .map(normalizeAgentId)
    .filter(Boolean);

  if (normalized.includes('all')) {
    return BUILTIN_ADAPTERS;
  }

  const wanted = new Set(normalized);
  return BUILTIN_ADAPTERS.filter((a) => wanted.has(a.id));
}

export function collectAllSessions(
  days: number,
  agentIds?: string[],
): {
  sessions: SessionRecord[];
  agentsDetected: string[];
} {
  const sinceMs = Date.now() - days * 24 * 60 * 60 * 1000;
  const sessions: SessionRecord[] = [];
  const agentsSet = new Set<string>();
  const adapters = resolveSelectedAdapters(agentIds);

  for (const adapter of adapters) {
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
