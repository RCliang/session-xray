import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import type { DisabledSkillEntry, SkillAudit, XrayReport } from './types.js';
import { generateHtmlReport } from './report/html-generator.js';
import {
  archiveSkillDir,
  restoreSkillEntry,
  scanDisabledSkills,
} from './utils/skill-vault.js';

export interface LiveServerOptions {
  report: XrayReport;
  projectPaths: string[];
  port?: number;
}

export interface StartedLiveServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Starts a localhost-only (127.0.0.1) interactive server so users can click Hide / Restore
 * directly in the HTML report without manually copying shell commands.
 */
export function startLiveReportServer(opts: LiveServerOptions): Promise<StartedLiveServer> {
  const token = crypto.randomBytes(16).toString('hex');
  const { report, projectPaths } = opts;

  // Track allowed active skill directories by normalized path -> SkillAudit metadata
  const allowedActive = new Map<string, SkillAudit>();
  for (const sk of report.skills) {
    allowedActive.set(path.resolve(sk.dirPath).toLowerCase(), sk);
  }

  // Track current disabled entries by normalized archivedDir -> DisabledSkillEntry
  const disabledMap = new Map<string, DisabledSkillEntry>();
  const refreshDisabled = () => {
    disabledMap.clear();
    const scanned = scanDisabledSkills(projectPaths);
    for (const d of scanned) {
      disabledMap.set(path.resolve(d.archivedDir).toLowerCase(), d);
    }
    report.disabledSkills = scanned;
    return scanned;
  };
  refreshDisabled();

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const urlPath = (req.url || '/').split('?')[0];

    if (method === 'GET' && (urlPath === '/' || urlPath === '/index.html')) {
      refreshDisabled();
      const html = generateHtmlReport(report, { liveMode: true, apiToken: token });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    if (method === 'POST' && urlPath.startsWith('/api/skills/')) {
      const headerToken = req.headers['x-xray-token'];
      if (headerToken !== token) {
        sendJson(res, 403, { ok: false, error: 'Invalid session token' });
        return;
      }

      if (report.isDemo) {
        sendJson(res, 400, { ok: false, error: 'Actions are disabled in demo mode' });
        return;
      }

      try {
        const body = await readJsonBody(req);

        if (urlPath === '/api/skills/archive') {
          const dirPath = typeof body.dirPath === 'string' ? body.dirPath : '';
          const key = path.resolve(dirPath).toLowerCase();
          const meta = allowedActive.get(key);
          if (!meta) {
            sendJson(res, 400, { ok: false, error: 'Skill directory not in scanned allowlist' });
            return;
          }

          const entry = archiveSkillDir({
            dirPath: meta.dirPath,
            name: meta.name,
            scope: meta.scope,
            projectRoot: meta.projectRoot,
            projectName: meta.projectName,
          });
          disabledMap.set(path.resolve(entry.archivedDir).toLowerCase(), entry);
          sendJson(res, 200, { ok: true, entry });
          return;
        }

        if (urlPath === '/api/skills/archive-batch') {
          const dirPaths = Array.isArray(body.dirPaths)
            ? body.dirPaths.filter((d): d is string => typeof d === 'string')
            : [];
          const archived: DisabledSkillEntry[] = [];
          const errors: Array<{ dirPath: string; error: string }> = [];

          for (const dirPath of dirPaths) {
            const key = path.resolve(dirPath).toLowerCase();
            const meta = allowedActive.get(key);
            if (!meta) {
              errors.push({ dirPath, error: 'Not in scanned allowlist' });
              continue;
            }
            try {
              const entry = archiveSkillDir({
                dirPath: meta.dirPath,
                name: meta.name,
                scope: meta.scope,
                projectRoot: meta.projectRoot,
                projectName: meta.projectName,
              });
              disabledMap.set(path.resolve(entry.archivedDir).toLowerCase(), entry);
              archived.push(entry);
            } catch (e) {
              errors.push({ dirPath, error: e instanceof Error ? e.message : String(e) });
            }
          }
          sendJson(res, 200, { ok: true, archived, errors });
          return;
        }

        if (urlPath === '/api/skills/restore') {
          const archivedDir = typeof body.archivedDir === 'string' ? body.archivedDir : '';
          const key = path.resolve(archivedDir).toLowerCase();
          let entry = disabledMap.get(key);
          if (!entry) {
            refreshDisabled();
            entry = disabledMap.get(key);
          }
          if (!entry) {
            sendJson(res, 404, { ok: false, error: 'Archived skill not found in _disabled_skills/' });
            return;
          }

          const restored = restoreSkillEntry(entry);
          disabledMap.delete(key);

          // Ensure restored skill is in allowlist so user can toggle Hide again seamlessly
          const restoredKey = path.resolve(restored.restoredDir).toLowerCase();
          if (!allowedActive.has(restoredKey)) {
            allowedActive.set(restoredKey, {
              id: `${entry.scope}:${entry.projectName || 'global'}:${entry.name.toLowerCase()}`,
              name: entry.name,
              description: entry.description,
              path: path.join(restored.restoredDir, 'SKILL.md'),
              dirPath: restored.restoredDir,
              source: entry.scope === 'global' ? '~/.agents/skills' : `${entry.projectName || 'project'}/.agents/skills`,
              scope: entry.scope,
              projectRoot: entry.projectRoot,
              projectName: entry.projectName,
              promptTokens: entry.promptTokens,
              fullTokens: entry.promptTokens,
              unhobbleWarnings: [],
              installedAt: new Date().toISOString(),
              hitCount: 0,
              lastUsedAt: null,
              category: 'zombie',
              isBloatedDescription: false,
              wastedTokens: 0,
              recommendationCode: 'zombie',
              recommendation: '',
            });
          }

          sendJson(res, 200, { ok: true, ...restored });
          return;
        }

        if (urlPath === '/api/skills/restore-all') {
          const current = refreshDisabled();
          const restored: Array<{ name: string; restoredDir: string }> = [];
          const errors: Array<{ name: string; error: string }> = [];
          for (const entry of current) {
            try {
              const r = restoreSkillEntry(entry);
              restored.push(r);
            } catch (e) {
              errors.push({ name: entry.name, error: e instanceof Error ? e.message : String(e) });
            }
          }
          refreshDisabled();
          sendJson(res, 200, { ok: true, restored, errors });
          return;
        }

        sendJson(res, 404, { ok: false, error: 'Unknown endpoint' });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port || 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        port,
        close: () =>
          new Promise<void>((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
  });
}
