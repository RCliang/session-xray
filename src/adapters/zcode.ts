import fs from 'node:fs';
import { createRequire } from 'node:module';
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

interface SqliteStatement {
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface SqliteModule {
  DatabaseSync?: new (path: string, opts?: { readOnly?: boolean }) => SqliteDatabase;
}

/**
 * Adapter for ZCode (zai-org/ZCode) local sessions under ~/.zcode/:
 *  1. Primary: ~/.zcode/cli/db/db.sqlite (via Node >=22.5 built-in node:sqlite, zero external deps)
 *  2. Fallback: legacy JSONL / session JSON files under ~/.zcode/ (excluding runtime cli/log/)
 */
export class ZCodeAdapter implements SessionAdapter {
  readonly id = 'zcode';
  readonly name = 'ZCode';

  collect(sinceMs: number): SessionRecord[] {
    const zcodeHome = process.env.ZCODE_HOME || path.join(os.homedir(), '.zcode');
    const sqliteSessions = this.collectFromSqlite(zcodeHome, sinceMs);
    if (sqliteSessions.length > 0) {
      return sqliteSessions;
    }

    const files = walkFiles(
      zcodeHome,
      (f) => {
        const norm = f.replace(/\\/g, '/').toLowerCase();
        if (norm.includes('/cli/log/') || norm.includes('/backup/')) return false;
        return norm.endsWith('.jsonl') || (norm.endsWith('.json') && norm.includes('session'));
      },
      sinceMs,
      5,
    );

    const sessions: SessionRecord[] = [];
    for (const file of files) {
      const rec = this.parseJsonFile(file, sinceMs);
      if (rec) sessions.push(rec);
    }
    return sessions;
  }

  private collectFromSqlite(zcodeHome: string, sinceMs: number): SessionRecord[] {
    const dbPath = path.join(zcodeHome, 'cli', 'db', 'db.sqlite');
    if (!fs.existsSync(dbPath)) return [];

    let DatabaseSync: SqliteModule['DatabaseSync'];
    try {
      const req = createRequire(import.meta.url);
      const sqliteMod = req('node:sqlite') as SqliteModule;
      DatabaseSync = sqliteMod.DatabaseSync;
    } catch {
      return [];
    }
    if (!DatabaseSync) return [];

    let db: SqliteDatabase | undefined;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });

      const sessionRows = db
        .prepare(
          `SELECT id, directory, path, time_created, time_updated
           FROM session
           WHERE COALESCE(time_updated, time_created, 0) >= ?
           ORDER BY COALESCE(time_updated, time_created, 0) DESC`,
        )
        .all(sinceMs);

      if (sessionRows.length === 0) return [];

      const turnStmt = db.prepare(
        `SELECT COUNT(*) AS turns,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                COALESCE(SUM(cache_read_input_tokens), 0) AS cache_read_tokens,
                COALESCE(SUM(cache_creation_input_tokens), 0) AS cache_creation_tokens,
                MIN(started_at) AS first_turn_at,
                MAX(COALESCE(completed_at, started_at)) AS last_turn_at
         FROM turn_usage
         WHERE session_id = ?`,
      );

      const toolStmt = db.prepare(
        `SELECT tool_name, started_at, output_bytes, stdout_bytes, stderr_bytes
         FROM tool_usage
         WHERE session_id = ?
         ORDER BY started_at ASC`,
      );

      const skillPartStmt = db.prepare(
        `SELECT data FROM part
         WHERE session_id = ? AND data LIKE '%SKILL.md%'
         LIMIT 50`,
      );

      const sessions: SessionRecord[] = [];

      for (const row of sessionRows) {
        const sid = String(row.id || '');
        if (!sid) continue;

        const turnAgg = turnStmt.all(sid)[0] || {};
        const turns = Number(turnAgg.turns || 0);
        const toolRows = toolStmt.all(sid);
        if (turns === 0 && toolRows.length === 0) continue;

        const inputTokens =
          Number(turnAgg.input_tokens || 0) + Number(turnAgg.cache_creation_tokens || 0);
        const outputTokens = Number(turnAgg.output_tokens || 0);
        const cacheReadTokens = Number(turnAgg.cache_read_tokens || 0);

        const startedMs = Number(row.time_created || turnAgg.first_turn_at || Date.now());
        const endedMs = Number(row.time_updated || turnAgg.last_turn_at || startedMs);
        const startedAt = new Date(startedMs).toISOString();
        const endedAt = new Date(endedMs).toISOString();

        const rawDir = String(row.directory || row.path || '');
        const project = rawDir ? path.basename(rawDir) : undefined;

        const skillsSet = new Set<string>();
        const mcpsSet = new Set<string>();
        const toolCalls: ToolCallRecord[] = [];
        const effectiveTurns = Math.max(1, turns);

        for (let i = 0; i < toolRows.length; i++) {
          const t = toolRows[i];
          const toolName = String(t.tool_name || 'tool');
          const mcpServer = extractMcpServer(toolName);
          if (mcpServer) mcpsSet.add(mcpServer);

          const outBytes =
            Number(t.output_bytes || 0) ||
            Number(t.stdout_bytes || 0) + Number(t.stderr_bytes || 0);
          const outTokens = Math.ceil(outBytes / 3.5);
          const turnIndex = Math.min(
            effectiveTurns,
            Math.max(1, Math.ceil(((i + 1) / Math.max(1, toolRows.length)) * effectiveTurns)),
          );
          const toolTs = Number(t.started_at || startedMs);

          toolCalls.push({
            toolName,
            mcpServer,
            inputPreview: '',
            outputChars: outBytes,
            outputTokens: outTokens,
            turnIndex,
            timestamp: new Date(toolTs).toISOString(),
            remainingTurns: 1,
            compoundTokens: 0,
          });
        }

        try {
          const skillParts = skillPartStmt.all(sid);
          for (const sp of skillParts) {
            const dataStr = typeof sp.data === 'string' ? sp.data : '';
            const hit = extractSkillFromPath(dataStr);
            if (hit) skillsSet.add(hit);
          }
        } catch {
          // Ignore if part table query fails
        }

        finalizeToolCalls(toolCalls, effectiveTurns);

        sessions.push({
          id: sid.slice(0, 14),
          agent: this.name,
          project,
          startedAt,
          endedAt,
          turns: effectiveTurns,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          toolCalls,
          skillsTriggered: [...skillsSet],
          mcpsTriggered: [...mcpsSet],
          sourceFile: dbPath,
        });
      }

      return sessions;
    } catch {
      return [];
    } finally {
      try {
        db?.close();
      } catch {
        // Ignore close error
      }
    }
  }

  private parseJsonFile(filePath: string, sinceMs: number): SessionRecord | null {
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
