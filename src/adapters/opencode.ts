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
 * Adapter for OpenCode sessions.
 * Supports:
 *  - Legacy flat JSON storage: ~/.local/share/opencode/storage/ (and Windows %LOCALAPPDATA%/opencode/storage)
 *  - JSONL transcripts if present under ~/.opencode/ or XDG data dir
 */
export class OpenCodeAdapter implements SessionAdapter {
  readonly id = 'opencode';
  readonly name = 'OpenCode';

  collect(sinceMs: number): SessionRecord[] {
    const home = os.homedir();
    const candidateDirs = [
      path.join(home, '.local', 'share', 'opencode', 'storage'),
      path.join(home, 'Library', 'Application Support', 'opencode', 'storage'),
      path.join(home, '.opencode', 'sessions'),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'opencode', 'storage') : '',
      process.env.APPDATA ? path.join(process.env.APPDATA, 'opencode', 'storage') : '',
    ].filter(Boolean);

    const sessions: SessionRecord[] = [];
    const seenFiles = new Set<string>();

    for (const dir of candidateDirs) {
      const files = walkFiles(
        dir,
        (f) => f.endsWith('.json') || f.endsWith('.jsonl'),
        sinceMs,
        5,
      );

      for (const file of files) {
        const key = file.toLowerCase();
        if (seenFiles.has(key)) continue;
        seenFiles.add(key);

        const rec = file.endsWith('.jsonl')
          ? this.parseJsonl(file, sinceMs)
          : this.parseJson(file, sinceMs);
        if (rec) sessions.push(rec);
      }
    }

    return sessions;
  }

  private parseJson(filePath: string, sinceMs: number): SessionRecord | null {
    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch {
      return null;
    }

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }

    const messages = Array.isArray(obj.messages)
      ? (obj.messages as Record<string, unknown>[])
      : Array.isArray(obj.parts)
        ? (obj.parts as Record<string, unknown>[])
        : null;
    if (!messages || messages.length === 0) return null;

    const sessionId = String(obj.id || obj.sessionID || path.basename(filePath, '.json'));
    const project =
      typeof obj.directory === 'string'
        ? path.basename(obj.directory)
        : typeof obj.projectID === 'string'
          ? obj.projectID
          : undefined;

    const timeObj = obj.time as Record<string, number> | undefined;
    const createdMs = timeObj?.created || Date.now();
    const updatedMs = timeObj?.updated || createdMs;
    if (updatedMs < sinceMs) return null;

    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    const skillsSet = new Set<string>();
    const mcpsSet = new Set<string>();
    const toolCalls: ToolCallRecord[] = [];

    for (const msg of messages) {
      const serialized = JSON.stringify(msg);
      const skillHit = extractSkillFromPath(serialized);
      if (skillHit) skillsSet.add(skillHit);

      const role = String(msg.role || msg.type || '').toLowerCase();
      if (role === 'assistant') {
        turns++;
        const tokens = msg.tokens as Record<string, number> | undefined;
        if (tokens) {
          inputTokens += tokens.input || 0;
          outputTokens += tokens.output || 0;
        }
      } else if (role === 'user') {
        const text = typeof msg.content === 'string' ? msg.content : String(msg.text || '');
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
      }

      if (msg.type === 'tool' || msg.tool) {
        const toolName = String(msg.tool || msg.name || 'tool');
        const mcpServer = extractMcpServer(toolName);
        if (mcpServer) mcpsSet.add(mcpServer);

        const stateObj = (msg.state || {}) as Record<string, unknown>;
        const inputStr = JSON.stringify(stateObj.input ?? msg.input ?? {});
        const outStr =
          typeof stateObj.output === 'string'
            ? stateObj.output
            : JSON.stringify(stateObj.output ?? msg.output ?? '');

        toolCalls.push({
          toolName,
          mcpServer,
          skillTriggered: extractSkillFromPath(inputStr),
          inputPreview: inputStr.slice(0, 140),
          outputChars: outStr.length,
          outputTokens: estimateTokens(outStr),
          turnIndex: Math.max(1, turns),
          timestamp: new Date(updatedMs).toISOString(),
          remainingTurns: 1,
          compoundTokens: 0,
        });
      }
    }

    if (turns === 0 && toolCalls.length === 0) return null;
    const effectiveTurns = Math.max(1, turns);
    finalizeToolCalls(toolCalls, effectiveTurns);

    return {
      id: sessionId.slice(0, 14),
      agent: this.name,
      project,
      startedAt: new Date(createdMs).toISOString(),
      endedAt: new Date(updatedMs).toISOString(),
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

  private parseJsonl(filePath: string, sinceMs: number): SessionRecord | null {
    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf-8');
    } catch {
      return null;
    }

    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length === 0) return null;

    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let startedAt = '';
    let endedAt = '';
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

      const skillHit = extractSkillFromPath(line);
      if (skillHit) skillsSet.add(skillHit);

      const role = String(obj.role || obj.type || '').toLowerCase();
      if (role === 'assistant') {
        turns++;
        outputTokens += estimateTokens(JSON.stringify(obj.content ?? ''));
      } else if (role === 'user') {
        const text = typeof obj.content === 'string' ? obj.content : '';
        const slash = extractSlashSkill(text);
        if (slash) skillsSet.add(slash);
        inputTokens += estimateTokens(text);
      } else if (obj.tool || role.includes('tool')) {
        const toolName = String(obj.tool || obj.name || 'tool');
        const mcpServer = extractMcpServer(toolName);
        if (mcpServer) mcpsSet.add(mcpServer);
        const outStr = JSON.stringify(obj.output ?? obj.result ?? '');
        toolCalls.push({
          toolName,
          mcpServer,
          inputPreview: JSON.stringify(obj.input ?? obj.args ?? {}).slice(0, 140),
          outputChars: outStr.length,
          outputTokens: estimateTokens(outStr),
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
      id: path.basename(filePath, '.jsonl').slice(0, 14),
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
