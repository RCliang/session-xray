import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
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
 * Adapter for DeepSeek Harness (DSH) session logs:
 *   $DSH_HOME/sessions/--<normalized-cwd>--/<session-id>/session*.jsonl(.zstd)
 * Uses Node.js >=22.15 built-in zlib.zstdDecompressSync when available (zero external deps).
 */
export class DshAdapter implements SessionAdapter {
  readonly name = 'DSH';

  collect(sinceMs: number): SessionRecord[] {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
    const sessionsDir = path.join(dshHome, 'sessions');
    const files = walkFiles(
      sessionsDir,
      (f) => f.endsWith('.jsonl') || f.endsWith('.jsonl.zstd'),
      sinceMs,
      5,
    );

    const sessions: SessionRecord[] = [];
    for (const file of files) {
      const record = this.parseFile(file, sinceMs);
      if (record) sessions.push(record);
    }
    return sessions;
  }

  private readContent(filePath: string): string | null {
    try {
      if (filePath.endsWith('.zstd')) {
        const zstdFn = (zlib as unknown as { zstdDecompressSync?: (buf: Buffer) => Buffer })
          .zstdDecompressSync;
        if (typeof zstdFn !== 'function') return null;
        const compressed = fs.readFileSync(filePath);
        return zstdFn(compressed).toString('utf-8');
      }
      return fs.readFileSync(filePath, 'utf-8');
    } catch {
      return null;
    }
  }

  private parseFile(filePath: string, sinceMs: number): SessionRecord | null {
    const raw = this.readContent(filePath);
    if (!raw) return null;

    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length === 0) return null;

    const sessionDir = path.dirname(filePath);
    const sessionId = path.basename(sessionDir);
    const projectSlug = path.basename(path.dirname(sessionDir)).replace(/^--|--$/g, '');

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

      const ts = typeof obj.timestamp === 'string' ? obj.timestamp : '';
      if (ts) {
        if (!startedAt) startedAt = ts;
        endedAt = ts;
      }

      const skillHit = extractSkillFromPath(line);
      if (skillHit) skillsSet.add(skillHit);

      const eventType = String(obj.type || obj.event || '').toLowerCase();
      const payload = (obj.data || obj.payload || obj.message || obj) as Record<string, unknown>;
      const role = String(payload.role || obj.role || '').toLowerCase();

      if (role === 'assistant' || eventType.includes('assistant')) {
        turns++;
        const usage = (payload.usage || obj.usage) as Record<string, number> | undefined;
        if (usage) {
          inputTokens += usage.input_tokens || usage.prompt_tokens || 0;
          outputTokens += usage.output_tokens || usage.completion_tokens || 0;
          cacheReadTokens += usage.cache_read_input_tokens || usage.prompt_cache_hit_tokens || 0;
        }
        const calls = (payload.tool_calls || payload.toolCalls) as
          | Record<string, unknown>[]
          | undefined;
        if (Array.isArray(calls)) {
          for (const c of calls) {
            const fn = (c.function || c) as Record<string, unknown>;
            const toolName = String(fn.name || 'unknown');
            const callId = String(c.id || `${turns}-${toolCalls.length}`);
            const argsStr =
              typeof fn.arguments === 'string'
                ? fn.arguments
                : JSON.stringify(fn.arguments ?? fn.input ?? {});
            const mcpServer = extractMcpServer(toolName);
            if (mcpServer) mcpsSet.add(mcpServer);

            const tc: ToolCallRecord = {
              toolName,
              mcpServer,
              skillTriggered: extractSkillFromPath(argsStr),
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
      } else if (role === 'user') {
        const text =
          typeof payload.content === 'string'
            ? payload.content
            : JSON.stringify(payload.content ?? '');
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
      } else if (role === 'tool' || eventType.includes('tool_result')) {
        const callId = String(payload.tool_call_id || payload.call_id || '');
        const outStr =
          typeof payload.content === 'string'
            ? payload.content
            : JSON.stringify(payload.output ?? payload.result ?? payload.content ?? '');
        const matched = callId ? pendingTools.get(callId) : undefined;
        if (matched) {
          matched.outputChars = outStr.length;
          matched.outputTokens = estimateTokens(outStr);
        }
      }
    }

    if (turns === 0 && toolCalls.length === 0) return null;
    const endedMs = endedAt ? Date.parse(endedAt) : Date.now();
    if (!Number.isNaN(endedMs) && endedMs < sinceMs) return null;

    const effectiveTurns = Math.max(1, turns);
    finalizeToolCalls(toolCalls, effectiveTurns);

    return {
      id: sessionId.slice(0, 14),
      agent: this.name,
      project: projectSlug || undefined,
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
