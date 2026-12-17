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

export class ClaudeCodeAdapter implements SessionAdapter {
  readonly id = 'claude-code';
  readonly name = 'Claude Code';

  collect(sinceMs: number): SessionRecord[] {
    const projectsDir = path.join(os.homedir(), '.claude', 'projects');
    const files = walkFiles(projectsDir, (f) => f.endsWith('.jsonl'), sinceMs, 4);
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
    let project = path.basename(path.dirname(filePath));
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
      if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
      if (typeof obj.cwd === 'string') project = path.basename(obj.cwd);

      const message = obj.message as Record<string, unknown> | undefined;
      if (!message) continue;

      const role = message.role;
      const content = message.content;

      if (role === 'assistant') {
        turns++;
        const usage = message.usage as Record<string, number> | undefined;
        if (usage) {
          inputTokens += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
          cacheReadTokens += usage.cache_read_input_tokens || 0;
          outputTokens += usage.output_tokens || 0;
        }

        if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'tool_use') {
              const toolName = String(b.name || 'unknown');
              const toolUseId = String(b.id || `${turns}-${toolCalls.length}`);
              const inputStr = JSON.stringify(b.input ?? {});

              const mcpServer = extractMcpServer(toolName);
              if (mcpServer) mcpsSet.add(mcpServer);

              let skillTriggered = extractSkillFromPath(inputStr);
              if (!skillTriggered && toolName.toLowerCase() === 'skill') {
                const inp = b.input as Record<string, unknown> | undefined;
                if (typeof inp?.skill === 'string') {
                  skillTriggered = inp.skill.toLowerCase();
                }
              }
              if (skillTriggered) skillsSet.add(skillTriggered);

              const tc: ToolCallRecord = {
                toolName,
                mcpServer,
                skillTriggered,
                inputPreview: inputStr.slice(0, 140),
                outputChars: 0,
                outputTokens: 0,
                turnIndex: turns,
                timestamp: ts || endedAt,
                remainingTurns: 1,
                compoundTokens: 0,
              };
              pendingTools.set(toolUseId, tc);
              toolCalls.push(tc);
            }
          }
        }
      } else if (role === 'user') {
        if (typeof content === 'string') {
          const slash = extractSlashSkill(content);
          if (slash) skillsSet.add(slash);
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string') {
              const slash = extractSlashSkill(b.text);
              if (slash) skillsSet.add(slash);
            } else if (b.type === 'tool_result') {
              const toolUseId = String(b.tool_use_id || '');
              const resultText =
                typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '');
              const matched = pendingTools.get(toolUseId);
              if (matched) {
                matched.outputChars = resultText.length;
                matched.outputTokens = estimateTokens(resultText);
              }
              const skillInOut = extractSkillFromPath(resultText);
              if (skillInOut) skillsSet.add(skillInOut);
            }
          }
        }
      }
    }

    if (turns === 0) return null;
    const endedMs = endedAt ? Date.parse(endedAt) : Date.now();
    if (!Number.isNaN(endedMs) && endedMs < sinceMs) return null;

    finalizeToolCalls(toolCalls, turns);

    return {
      id: sessionId,
      agent: this.name,
      project,
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || startedAt || new Date().toISOString(),
      turns,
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
