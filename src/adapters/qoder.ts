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
 * Adapter for Qoder / Qoder-CN local session transcripts:
 *   ~/.qoder/projects/<project-slug>/<session-id>.jsonl
 *   ~/.qoder-cn/projects/<project-slug>/<session-id>.jsonl
 */
export class QoderAdapter implements SessionAdapter {
  readonly id = 'qoder';
  readonly name = 'Qoder';

  collect(sinceMs: number): SessionRecord[] {
    const home = os.homedir();
    const roots = [
      path.join(home, '.qoder', 'projects'),
      path.join(home, '.qoder-cn', 'projects'),
    ];

    const sessions: SessionRecord[] = [];
    for (const projectsDir of roots) {
      const files = walkFiles(projectsDir, (f) => f.endsWith('.jsonl'), sinceMs, 4);
      for (const file of files) {
        const record = this.parseFile(file, sinceMs);
        if (record) sessions.push(record);
      }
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

      if (typeof obj.sessionId === 'string') sessionId = obj.sessionId;
      if (obj.type === 'workspace-directories' && Array.isArray(obj.directories) && obj.directories.length > 0) {
        const firstDir = obj.directories[0];
        if (typeof firstDir === 'string' && firstDir.trim()) {
          project = path.basename(firstDir);
        }
      }
      if (typeof obj.cwd === 'string') project = path.basename(obj.cwd);

      const message = obj.message as Record<string, unknown> | undefined;
      if (!message) continue;

      const role = message.role;
      const content = message.content;

      if (role === 'assistant') {
        turns++;
        const usage = message.usage as Record<string, number> | undefined;
        if (usage && ((usage.input_tokens || 0) > 0 || (usage.output_tokens || 0) > 0 || (usage.cache_read_input_tokens || 0) > 0)) {
          inputTokens += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
          cacheReadTokens += usage.cache_read_input_tokens || 0;
          outputTokens += usage.output_tokens || 0;
        } else if (content) {
          outputTokens += estimateTokens(typeof content === 'string' ? content : JSON.stringify(content));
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
          inputTokens += estimateTokens(content);
          const slash = extractSlashSkill(content);
          if (slash) skillsSet.add(slash);
          const pathSkill = extractSkillFromPath(content);
          if (pathSkill) skillsSet.add(pathSkill);
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string') {
              inputTokens += estimateTokens(b.text);
              const slash = extractSlashSkill(b.text);
              if (slash) skillsSet.add(slash);
              const pathSkill = extractSkillFromPath(b.text);
              if (pathSkill) skillsSet.add(pathSkill);
            } else if (b.type === 'tool_result') {
              const toolUseId = String(b.tool_use_id || '');
              const resultStr =
                typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '');
              const outTok = estimateTokens(resultStr);
              inputTokens += outTok;
              const matched = pendingTools.get(toolUseId);
              if (matched) {
                matched.outputChars = resultStr.length;
                matched.outputTokens = outTok;
              }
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
      id: sessionId.slice(0, 12),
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
