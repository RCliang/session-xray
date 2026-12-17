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

export class AntigravityAdapter implements SessionAdapter {
  readonly id = 'antigravity';
  readonly name = 'Antigravity';

  collect(sinceMs: number): SessionRecord[] {
    const brainDir = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
    const files = walkFiles(
      brainDir,
      (f) => path.basename(f) === 'transcript.jsonl',
      sinceMs,
      4,
    );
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

    // Path shape: .../brain/<conversation-id>/.system_generated/logs/transcript.jsonl
    const convId = path.basename(path.resolve(path.dirname(filePath), '..', '..'));
    let startedAt = '';
    let endedAt = '';
    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;

    const skillsSet = new Set<string>();
    const mcpsSet = new Set<string>();
    const toolCalls: ToolCallRecord[] = [];
    const pendingGenericQueue: ToolCallRecord[] = [];

    for (const line of lines) {
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const ts =
        typeof obj.created_at === 'string'
          ? obj.created_at
          : typeof obj.timestamp === 'string'
            ? obj.timestamp
            : '';
      if (ts) {
        if (!startedAt) startedAt = ts;
        endedAt = ts;
      }

      const stepType = String(obj.type || '').toUpperCase();

      // Current Antigravity transcript.jsonl format: USER_INPUT / PLANNER_RESPONSE / GENERIC
      if (stepType === 'USER_INPUT') {
        const text = typeof obj.content === 'string' ? obj.content : JSON.stringify(obj.content ?? '');
        const userReqMatch = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
        const cleanUserText = userReqMatch ? userReqMatch[1] : text;
        const slash = extractSlashSkill(cleanUserText);
        if (slash) skillsSet.add(slash);
        const pathSkill = extractSkillFromPath(cleanUserText);
        if (pathSkill) skillsSet.add(pathSkill);
        continue;
      }

      if (stepType === 'PLANNER_RESPONSE') {
        turns++;
        const inTok = typeof obj.input_tokens === 'number' ? obj.input_tokens : 0;
        const outTok = typeof obj.output_tokens === 'number' ? obj.output_tokens : 0;
        const cacheTok = typeof obj.cache_read_tokens === 'number' ? obj.cache_read_tokens : 0;
        inputTokens += inTok;
        outputTokens += outTok;
        cacheReadTokens += cacheTok;

        if (Array.isArray(obj.tool_calls)) {
          for (const rawCall of obj.tool_calls) {
            if (!rawCall || typeof rawCall !== 'object') continue;
            const call = rawCall as Record<string, unknown>;
            const toolName = String(call.name || 'unknown');
            const argsStr =
              typeof call.args === 'string' ? call.args : JSON.stringify(call.args ?? {});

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
            toolCalls.push(tc);
            pendingGenericQueue.push(tc);
          }
        }
        continue;
      }

      if (stepType === 'GENERIC') {
        const outStr =
          typeof obj.content === 'string' ? obj.content : JSON.stringify(obj.content ?? '');
        const outTok = estimateTokens(outStr);
        const pending = pendingGenericQueue.shift();
        if (pending) {
          pending.outputChars = outStr.length;
          pending.outputTokens = outTok;
        }
        continue;
      }

      // Legacy fallback format (role: assistant / user / tool)
      const role = String(obj.role || obj.type || '').toLowerCase();
      if (role === 'assistant' || role === 'model') {
        turns++;
        outputTokens += estimateTokens(JSON.stringify(obj.content ?? obj.text ?? ''));
      } else if (role === 'user') {
        const text = typeof obj.content === 'string' ? obj.content : JSON.stringify(obj.content ?? '');
        inputTokens += estimateTokens(text);
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
        const pathSkill = extractSkillFromPath(text);
        if (pathSkill) skillsSet.add(pathSkill);
      }

      const toolName =
        typeof obj.tool === 'string'
          ? obj.tool
          : typeof obj.name === 'string'
            ? obj.name
            : undefined;

      if (toolName && (role.includes('tool') || obj.args || obj.result || obj.output)) {
        const mcpServer = extractMcpServer(toolName);
        if (mcpServer) mcpsSet.add(mcpServer);

        const inputStr = JSON.stringify(obj.args ?? obj.input ?? {});
        const outputStr = JSON.stringify(obj.result ?? obj.output ?? '');
        const outTok = estimateTokens(outputStr);
        const skillTriggered = extractSkillFromPath(inputStr);
        if (skillTriggered) skillsSet.add(skillTriggered);
        inputTokens += outTok;

        toolCalls.push({
          toolName,
          mcpServer,
          skillTriggered,
          inputPreview: inputStr.slice(0, 140),
          outputChars: outputStr.length,
          outputTokens: outTok,
          turnIndex: Math.max(1, turns),
          timestamp: ts || endedAt,
          remainingTurns: 1,
          compoundTokens: 0,
        });
      }
    }

    if (turns === 0 && toolCalls.length === 0) return null;
    const endedMs = endedAt ? Date.parse(endedAt) : Date.now();
    if (!Number.isNaN(endedMs) && endedMs < sinceMs) return null;

    const effectiveTurns = Math.max(1, turns);
    finalizeToolCalls(toolCalls, effectiveTurns);

    return {
      id: convId.slice(0, 12),
      agent: this.name,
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
