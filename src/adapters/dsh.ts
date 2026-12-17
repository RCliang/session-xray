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

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/**
 * Adapter for DeepSeek Harness (DSH) session logs:
 *   $DSH_HOME/sessions/--<normalized-cwd>--/<session-id>/session*.jsonl(.zstd)
 * Supports multi-frame concatenated zstd streams using Node.js >=22.15 built-in zlib.zstdDecompressSync.
 */
export class DshAdapter implements SessionAdapter {
  readonly id = 'dsh';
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
        return decompressMultiFrameZstd(compressed, zstdFn);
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
    let sessionId = path.basename(sessionDir);
    let projectSlug = path.basename(path.dirname(sessionDir)).replace(/^--|--$/g, '');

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

      const rawTs = obj.timestamp ?? obj.time ?? obj.createdAt;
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

      const eventType = String(obj.type || obj.event || '').toLowerCase();

      if (eventType === 'session') {
        if (typeof obj.id === 'string') sessionId = obj.id;
        if (typeof obj.cwd === 'string' && obj.cwd.trim()) {
          projectSlug = path.basename(obj.cwd);
        }
        continue;
      }

      // Skip system prompt & request header so available-skill listings aren't counted as triggered
      if (
        eventType === 'system/message' ||
        eventType === 'request/header' ||
        eventType === 'request/context' ||
        eventType === 'session/title-llm-request'
      ) {
        continue;
      }

      const data = (obj.data || obj.payload || obj) as Record<string, unknown>;
      const msg = (data.message || obj.message || data) as Record<string, unknown>;
      const role = String(msg.role || data.role || obj.role || '').toLowerCase();

      // DSH v4 explicit tool/call event
      if (eventType === 'tool/call') {
        const toolName = String(data.name || 'unknown');
        const callId = String(data.callId || data.id || `${turns}-${toolCalls.length}`);
        const argsStr =
          typeof data.arguments === 'string'
            ? data.arguments
            : JSON.stringify(data.arguments ?? data.input ?? {});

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
          turnIndex: Math.max(1, typeof data.turn === 'number' ? data.turn : turns),
          timestamp: ts || endedAt,
          remainingTurns: 1,
          compoundTokens: 0,
        };
        pendingTools.set(callId, tc);
        toolCalls.push(tc);
        continue;
      }

      // DSH v4 explicit tool/result event
      if (eventType === 'tool/result' || role === 'tool' || eventType.includes('tool_result')) {
        const callId = String(
          msg.toolCallId ||
            msg.tool_call_id ||
            data.callId ||
            data.toolCallId ||
            data.tool_call_id ||
            '',
        );
        const outStr = extractTextContent(msg.content ?? data.output ?? data.result ?? data.content);
        const outTok = estimateTokens(outStr);
        inputTokens += outTok;
        const matched = callId ? pendingTools.get(callId) : undefined;
        if (matched) {
          matched.outputChars = outStr.length;
          matched.outputTokens = outTok;
        }
        continue;
      }

      if (eventType === 'assistant/message' || role === 'assistant' || eventType.includes('assistant')) {
        turns++;
        const usage = (msg.usage || data.usage || obj.usage) as Record<string, number> | undefined;
        if (usage) {
          inputTokens += usage.input_tokens || usage.prompt_tokens || usage.input || 0;
          outputTokens += usage.output_tokens || usage.completion_tokens || usage.output || 0;
          cacheReadTokens +=
            usage.cache_read_input_tokens || usage.prompt_cache_hit_tokens || usage.cacheRead || 0;
        } else {
          outputTokens += estimateTokens(extractTextContent(msg.content));
        }

        // Legacy tool_calls array (v4 emits separate tool/call events, avoid double counting)
        const calls = (msg.tool_calls || msg.toolCalls) as Record<string, unknown>[] | undefined;
        if (Array.isArray(calls)) {
          for (const c of calls) {
            const fn = (c.function || c) as Record<string, unknown>;
            const toolName = String(fn.name || 'unknown');
            const callId = String(c.id || `${turns}-${toolCalls.length}`);
            if (pendingTools.has(callId)) continue;
            const argsStr =
              typeof fn.arguments === 'string'
                ? fn.arguments
                : JSON.stringify(fn.arguments ?? fn.input ?? {});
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
      } else if (eventType === 'user/message' || role === 'user') {
        const text = extractTextContent(msg.content ?? data.content);
        inputTokens += estimateTokens(text);
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
        const pathSkill = extractSkillFromPath(text);
        if (pathSkill) skillsSet.add(pathSkill);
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

function decompressMultiFrameZstd(
  buf: Buffer,
  decompress: (chunk: Buffer) => Buffer,
): string | null {
  const offsets: number[] = [];
  let idx = 0;
  while ((idx = buf.indexOf(ZSTD_MAGIC, idx)) !== -1) {
    offsets.push(idx);
    idx += 4;
  }
  if (offsets.length === 0) return null;
  if (offsets.length === 1) {
    return decompress(buf).toString('utf-8');
  }

  const parts: string[] = [];
  for (let i = 0; i < offsets.length; i++) {
    const start = offsets[i];
    const end = i + 1 < offsets.length ? offsets[i + 1] : buf.length;
    try {
      parts.push(decompress(buf.subarray(start, end)).toString('utf-8'));
    } catch {
      // Skip malformed trailing frame
    }
  }
  return parts.length > 0 ? parts.join('') : null;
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
  return content ? JSON.stringify(content) : '';
}
