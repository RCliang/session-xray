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
 * Adapter for ZCode (zai-org/ZCode) local session & execution logs under ~/.zcode/
 */
export class ZCodeAdapter implements SessionAdapter {
  readonly name = 'ZCode';

  collect(sinceMs: number): SessionRecord[] {
    const zcodeHome = process.env.ZCODE_HOME || path.join(os.homedir(), '.zcode');
    const files = walkFiles(
      zcodeHome,
      (f) => f.endsWith('.jsonl') || (f.endsWith('.json') && f.includes('session')),
      sinceMs,
      5,
    );

    const sessions: SessionRecord[] = [];
    for (const file of files) {
      const rec = this.parseFile(file, sinceMs);
      if (rec) sessions.push(rec);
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

    const lines = filePath.endsWith('.jsonl')
      ? raw.split('\n').filter((l) => l.trim().length > 0)
      : [raw];
    if (lines.length === 0) return null;

    let sessionId = path.basename(filePath).replace(/\.(jsonl|json)$/i, '');
    let project: string | undefined;
    let startedAt = '';
    let endedAt = '';
    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;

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

      const items = Array.isArray(obj.messages)
        ? (obj.messages as Record<string, unknown>[])
        : [obj];

      if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
      if (typeof obj.cwd === 'string') project = path.basename(obj.cwd);

      for (const item of items) {
        const serialized = JSON.stringify(item);
        const skillHit = extractSkillFromPath(serialized);
        if (skillHit) skillsSet.add(skillHit);

        const ts = typeof item.timestamp === 'string' ? item.timestamp : '';
        if (ts) {
          if (!startedAt) startedAt = ts;
          endedAt = ts;
        }

        const role = String(item.role || item.type || '').toLowerCase();
        if (role === 'assistant') {
          turns++;
          const usage = item.usage as Record<string, number> | undefined;
          if (usage) {
            inputTokens += usage.input_tokens || usage.prompt_tokens || 0;
            outputTokens += usage.output_tokens || usage.completion_tokens || 0;
          } else {
            outputTokens += estimateTokens(JSON.stringify(item.content ?? ''));
          }

          const calls = (item.tool_calls || item.toolCalls) as
            | Record<string, unknown>[]
            | undefined;
          if (Array.isArray(calls)) {
            for (const c of calls) {
              const fn = (c.function || c) as Record<string, unknown>;
              const toolName = String(fn.name || 'tool');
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
            typeof item.content === 'string' ? item.content : JSON.stringify(item.content ?? '');
          inputTokens += estimateTokens(text);
          const slash = extractSlashSkill(text);
          if (slash) skillsSet.add(slash);
        } else if (role === 'tool' || role === 'tool_result') {
          const callId = String(item.tool_call_id || item.tool_use_id || '');
          const outStr =
            typeof item.content === 'string'
              ? item.content
              : JSON.stringify(item.output ?? item.result ?? item.content ?? '');
          const matched = callId ? pendingTools.get(callId) : undefined;
          if (matched) {
            matched.outputChars = outStr.length;
            matched.outputTokens = estimateTokens(outStr);
          }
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
      project,
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || startedAt || new Date().toISOString(),
      turns: effectiveTurns,
      inputTokens,
      outputTokens,
      cacheReadTokens: 0,
      toolCalls,
      skillsTriggered: [...skillsSet],
      mcpsTriggered: [...mcpsSet],
      sourceFile: filePath,
    };
  }
}
