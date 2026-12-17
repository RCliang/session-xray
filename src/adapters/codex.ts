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

export class CodexAdapter implements SessionAdapter {
  readonly id = 'codex';
  readonly name = 'Codex CLI';

  collect(sinceMs: number): SessionRecord[] {
    const sessionsDir = path.join(os.homedir(), '.codex', 'sessions');
    const files = walkFiles(sessionsDir, (f) => f.endsWith('.jsonl'), sinceMs, 5);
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
    let project: string | undefined;
    let startedAt = '';
    let endedAt = '';
    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;

    const skillsSet = new Set<string>();
    const mcpsSet = new Set<string>();
    const pendingCalls = new Map<string, ToolCallRecord>();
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

      const type = String(obj.type || '');
      const payload = (obj.payload || obj) as Record<string, unknown>;

      if (type === 'session_meta') {
        if (typeof payload.id === 'string') sessionId = payload.id;
        if (typeof payload.cwd === 'string') project = path.basename(payload.cwd);
      } else if (type === 'event_msg' && payload.type === 'token_count') {
        const info = payload.info as Record<string, Record<string, number>> | undefined;
        const last = info?.last_token_usage;
        if (last) {
          inputTokens += last.input_tokens || 0;
          outputTokens += last.output_tokens || 0;
          cacheReadTokens += last.cached_input_tokens || 0;
        }
      } else if (type === 'response_item') {
        const itemType = String(payload.type || '');
        if (itemType === 'message' && payload.role === 'assistant') {
          turns++;
        } else if (itemType === 'message' && payload.role === 'user') {
          const text = JSON.stringify(payload.content ?? '');
          const slash = extractSlashSkill(text);
          if (slash) skillsSet.add(slash);
        } else if (itemType === 'function_call') {
          const toolName = String(payload.name || 'unknown');
          const callId = String(payload.call_id || `${turns}-${toolCalls.length}`);
          const args = String(payload.arguments || '');

          const mcpServer = extractMcpServer(toolName);
          if (mcpServer) mcpsSet.add(mcpServer);

          const skill = extractSkillFromPath(args);
          if (skill) skillsSet.add(skill);

          const tc: ToolCallRecord = {
            toolName,
            mcpServer,
            skillTriggered: skill,
            inputPreview: args.slice(0, 140),
            outputChars: 0,
            outputTokens: 0,
            turnIndex: Math.max(1, turns),
            timestamp: ts || endedAt,
            remainingTurns: 1,
            compoundTokens: 0,
          };
          pendingCalls.set(callId, tc);
          toolCalls.push(tc);
        } else if (itemType === 'function_call_output') {
          const callId = String(payload.call_id || '');
          const outText =
            typeof payload.output === 'string'
              ? payload.output
              : JSON.stringify(payload.output ?? '');
          const matched = pendingCalls.get(callId);
          if (matched) {
            matched.outputChars = outText.length;
            matched.outputTokens = estimateTokens(outText);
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
      id: sessionId,
      agent: this.name,
      project,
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
