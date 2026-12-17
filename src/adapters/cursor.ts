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
 * Adapter for Cursor Agent transcripts stored under:
 *   ~/.cursor/projects/<path-encoded-slug>/agent-transcripts/*.jsonl
 */
export class CursorAdapter implements SessionAdapter {
  readonly id = 'cursor';
  readonly name = 'Cursor';

  collect(sinceMs: number): SessionRecord[] {
    const projectsDir = path.join(os.homedir(), '.cursor', 'projects');
    const files = walkFiles(projectsDir, (f) => f.endsWith('.jsonl'), sinceMs, 5);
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

    const sessionId = path.basename(filePath, '.jsonl');
    const parentDir = path.dirname(filePath);
    const projectSlug =
      path.basename(parentDir) === 'agent-transcripts'
        ? path.basename(path.dirname(parentDir))
        : path.basename(parentDir);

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

      const ts = typeof obj.timestamp === 'string' ? obj.timestamp : '';
      if (ts) {
        if (!startedAt) startedAt = ts;
        endedAt = ts;
      }

      const skillInLine = extractSkillFromPath(line);
      if (skillInLine) skillsSet.add(skillInLine);

      const msg = (obj.message && typeof obj.message === 'object'
        ? obj.message
        : obj) as Record<string, unknown>;
      const role = String(msg.role || obj.role || obj.type || '').toLowerCase();
      const content = msg.content ?? obj.content ?? obj.text;

      if (role === 'assistant') {
        turns++;
        const usage = (msg.usage || obj.usage) as Record<string, number> | undefined;
        if (usage) {
          inputTokens += usage.input_tokens || usage.prompt_tokens || 0;
          outputTokens += usage.output_tokens || usage.completion_tokens || 0;
        } else if (typeof content === 'string') {
          outputTokens += estimateTokens(content);
        }

        if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'tool_use' || b.type === 'tool_call') {
              const toolName = String(b.name || b.toolName || 'unknown');
              const callId = String(b.id || b.callId || `${turns}-${toolCalls.length}`);
              const inputStr = JSON.stringify(b.input ?? b.args ?? b.arguments ?? {});
              const mcpServer = extractMcpServer(toolName);
              if (mcpServer) mcpsSet.add(mcpServer);

              const tc: ToolCallRecord = {
                toolName,
                mcpServer,
                skillTriggered: extractSkillFromPath(inputStr),
                inputPreview: inputStr.slice(0, 140),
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
          inputTokens += estimateTokens(content);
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
              const callId = String(b.tool_use_id || b.callId || '');
              const outText =
                typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '');
              const matched = pendingTools.get(callId);
              if (matched) {
                matched.outputChars = outText.length;
                matched.outputTokens = estimateTokens(outText);
              }
            }
          }
        }
      } else if (role === 'tool' || role === 'tool_result') {
        const toolName = String(obj.toolName || obj.name || 'tool');
        const outText =
          typeof content === 'string' ? content : JSON.stringify(obj.output ?? obj.result ?? content ?? '');
        const outTok = estimateTokens(outText);
        const callId = String(obj.tool_use_id || obj.callId || '');
        const matched = callId ? pendingTools.get(callId) : undefined;
        if (matched) {
          matched.outputChars = outText.length;
          matched.outputTokens = outTok;
        } else {
          const mcpServer = extractMcpServer(toolName);
          if (mcpServer) mcpsSet.add(mcpServer);
          toolCalls.push({
            toolName,
            mcpServer,
            inputPreview: JSON.stringify(obj.input ?? obj.args ?? {}).slice(0, 140),
            outputChars: outText.length,
            outputTokens: outTok,
            turnIndex: Math.max(1, turns),
            timestamp: ts || endedAt,
            remainingTurns: 1,
            compoundTokens: 0,
          });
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
      project: projectSlug,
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
