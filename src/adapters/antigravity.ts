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

    const skillsSet = new Set<string>();
    const mcpsSet = new Set<string>();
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

      const rawLine = line;
      const skillHit = extractSkillFromPath(rawLine);
      if (skillHit) skillsSet.add(skillHit);

      const role = String(obj.role || obj.type || '').toLowerCase();
      if (role === 'assistant' || role === 'model') {
        turns++;
        outputTokens += estimateTokens(JSON.stringify(obj.content ?? obj.text ?? ''));
      } else if (role === 'user') {
        const text = typeof obj.content === 'string' ? obj.content : JSON.stringify(obj.content ?? '');
        inputTokens += estimateTokens(text);
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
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
        inputTokens += outTok;

        toolCalls.push({
          toolName,
          mcpServer,
          skillTriggered: extractSkillFromPath(inputStr),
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
      cacheReadTokens: 0,
      toolCalls,
      skillsTriggered: [...skillsSet],
      mcpsTriggered: [...mcpsSet],
      sourceFile: filePath,
    };
  }
}
