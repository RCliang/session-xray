import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SessionRecord, ToolCallRecord } from '../types.js';
import { estimateTokens } from '../utils/tokens.js';
import {
  type SessionAdapter,
  extractMcpServer,
  extractSkillFromPath,
  extractSlashSkill,
  finalizeToolCalls,
  walkFiles,
} from './base.js';

/**
 * Adapter for Pi coding agent local session logs:
 *   ~/.pi/agent/sessions/<project-slug>/<timestamp>_<session-id>.jsonl
 */
export class PiAdapter implements SessionAdapter {
  readonly id = 'pi';
  readonly name = 'Pi';

  collect(sinceMs: number): SessionRecord[] {
    const piHome = process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), '.pi', 'agent');
    const sessionsDir = path.join(piHome, 'sessions');
    const files = walkFiles(sessionsDir, (f) => f.endsWith('.jsonl'), sinceMs, 4);

    const sessions: SessionRecord[] = [];
    for (const file of files) {
      const record = this.parseFile(file, sinceMs);
      if (record) sessions.push(record);
    }
    return sessions;
  }

  private parseFile(filePath: string, sinceMs: number): SessionRecord | null {
    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch {
      return null;
    }

    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length === 0) return null;

    let sessionId = path.basename(filePath, '.jsonl');
    let project = path.basename(path.dirname(filePath)).replace(/^--|--$/g, '');
    let startedAt = '';
    let endedAt = '';
    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;

    const skillsSet = new Set<string>();
    const mcpsSet = new Set<string>();
    const pendingTools = new Map<string, ToolCallRecord>();
    const toolCalls: ToolCallRecord[] = [];

    for (const line of lines) {
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const rawTs = obj.timestamp;
      const ts =
        typeof rawTs === 'string'
          ? rawTs
          : typeof rawTs === 'number' && rawTs > 0
            ? new Date(rawTs).toISOString()
            : '';
      if (ts) {
        if (!startedAt) startedAt = ts;
        endedAt = ts;
      }

      const eventType = String(obj.type || '');
      if (eventType === 'session') {
        if (typeof obj.id === 'string') sessionId = obj.id;
        if (typeof obj.cwd === 'string' && obj.cwd.trim()) {
          project = path.basename(obj.cwd);
        }
        continue;
      }

      if (eventType !== 'message') continue;
      const msg = obj.message as Record<string, unknown> | undefined;
      if (!msg) continue;

      const role = String(msg.role || '');
      const content = msg.content;

      if (role === 'assistant') {
        turns++;
        const usage = msg.usage as Record<string, number> | undefined;
        if (usage) {
          inputTokens += (usage.input || usage.input_tokens || 0) + (usage.cacheWrite || 0);
          outputTokens += usage.output || usage.output_tokens || 0;
          cacheReadTokens += usage.cacheRead || usage.cache_read_input_tokens || 0;
        } else if (content) {
          outputTokens += estimateTokens(typeof content === 'string' ? content : JSON.stringify(content));
        }

        if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'toolCall' || b.type === 'tool_use') {
              const toolName = String(b.name || 'unknown');
              const callId = String(b.id || `${turns}-${toolCalls.length}`);
              const argsStr =
                typeof b.arguments === 'string'
                  ? b.arguments
                  : JSON.stringify(b.arguments ?? b.input ?? {});

              const mcpServer = extractMcpServer(toolName);
              if (mcpServer) mcpsSet.add(mcpServer);

              const skillTriggered = extractSkillFromPath(argsStr);
              if (skillTriggered) skillsSet.add(skillTriggered);

              const tc: ToolCallRecord = {
                toolName,
                mcpServer,
                skillTriggered,
                inputPreview: argsStr.slice(0, 140),
                outputChars: 0,
                outputTokens: 0,
                turnIndex: turns,
                timestamp: ts || endedAt,
                remainingTurns: 1,
                compoundTokens: 0,
              };
              pendingTools.set(callId, tc);
              toolCalls.push(tc);
            }
          }
        }
      } else if (role === 'user') {
        if (typeof content === 'string') {
          const slash = extractSlashSkill(content);
          if (slash) skillsSet.add(slash);
          const pathSkill = extractSkillFromPath(content);
          if (pathSkill) skillsSet.add(pathSkill);
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string') {
              const slash = extractSlashSkill(b.text);
              if (slash) skillsSet.add(slash);
              const pathSkill = extractSkillFromPath(b.text);
              if (pathSkill) skillsSet.add(pathSkill);
            }
          }
        }
      } else if (role === 'toolResult' || role === 'tool') {
        const callId = String(msg.toolCallId || msg.tool_call_id || '');
        const outStr = extractTextContent(content);
        const outTok = estimateTokens(outStr);
        const matched = callId ? pendingTools.get(callId) : undefined;
        if (matched) {
          matched.outputChars = outStr.length;
          matched.outputTokens = outTok;
        }
      }
    }

    if (turns === 0 && toolCalls.length === 0) return null;
    const endedMs = endedAt ? Date.parse(endedAt) : Date.now();
    if (!Number.isNaN(endedMs) && endedMs < sinceMs) return null;

    const effectiveTurns = Math.max(1, turns);
    finalizeToolCalls(toolCalls, effectiveTurns);

    return {
      id: sessionId.slice(0, 12),
      agent: this.name,
      project: project || undefined,
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || startedAt || new Date().toISOString(),
      turns: effectiveTurns,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      toolCalls,
      skillsTriggered: [...skillsSet],
      mcpsTriggered: [...mcpsSet],
      sourceFile: filePath,
    };
  }
}

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string') {
          return (item as Record<string, unknown>).text as string;
        }
        return JSON.stringify(item ?? '');
      })
      .join('\n');
  }
  return JSON.stringify(content ?? '');
}
