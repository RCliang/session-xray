import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SkillInfo, UnhobbleWarning } from '../types.js';
import { parseFrontmatter } from '../utils/frontmatter.js';
import { estimateTokens } from '../utils/tokens.js';

interface SkillRoot {
  dir: string;
  source: string;
  scope: 'global' | 'workspace';
  projectRoot?: string;
  projectName?: string;
}

export interface SkillScanOptions {
  /** One or more project directories to scan (each walks up to its Git root) */
  projectPaths: string[];
  /** Optional parent directory containing multiple project folders (1-level scan) */
  projectsDir?: string;
  /** Include agent built-in / bundled system skills (default: false) */
  includeBuiltin?: boolean;
}

const WORKSPACE_SKILL_SUBDIRS = [
  ['.agents', 'skills'],
  ['.claude', 'skills'],
  ['.codex', 'skills'],
  ['.cursor', 'skills'],
  ['.dsh', 'skills'],
  ['.zcode', 'skills'],
  ['.qoder', 'skills'],
  ['.pi', 'skills'],
];

/**
 * Path segments indicating built-in / bundled skills shipped with an agent runtime
 * rather than user-installed skills.
 */
const BUILTIN_PATH_MARKERS = [
  '/builtin/',
  '/.system/',
  '/system-skills/',
  '/bundled/',
  '/default-skills/',
  '/config/plugins/',
];

/**
 * Well-known default system skill folder names bundled inside agent home directories
 * (only excluded when found under global scope, never when explicitly placed in a project).
 */
const BUILTIN_GLOBAL_SKILL_NAMES = new Set([
  'skill-creator',
  'skill-installer',
  'agy-customizations',
  'antigravity-guide',
  'automation',
  'conversations',
  'generative_ui',
  'mcp-app-development',
  'migrate-agent-settings',
  'migrate-workflows',
  'plugin',
  'run-workflow',
  'swarm_monitor',
  'swarm_pane',
  'ui-plugin-navigation',
]);

/**
 * Walks up from startDir to the nearest Git root (.git) — stopping before the user's home directory
 * so global skills (~/.claude/skills etc.) are never misclassified as workspace skills.
 */
export function collectAncestorProjectDirs(startDir: string): string[] {
  const home = path.resolve(os.homedir()).toLowerCase();
  const dirs: string[] = [];
  let current = path.resolve(startDir);

  for (let i = 0; i < 12; i++) {
    const lower = current.toLowerCase();
    if (lower === home) break;

    dirs.push(current);

    if (safeExists(path.join(current, '.git'))) {
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return dirs;
}

function expandProjectDirs(projectPaths: string[], projectsDir?: string): string[] {
  const dirs = new Set<string>();

  for (const p of projectPaths) {
    if (!p) continue;
    for (const anc of collectAncestorProjectDirs(p)) {
      dirs.add(anc);
    }
  }

  if (projectsDir && safeExists(projectsDir)) {
    try {
      const entries = fs.readdirSync(projectsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') {
          continue;
        }
        dirs.add(path.join(projectsDir, entry.name));
      }
    } catch {
      // Ignore unreadable parent directory
    }
  }

  return [...dirs];
}

export function getSkillSearchRoots(
  workspaceOrOptions: string | SkillScanOptions,
): SkillRoot[] {
  const opts: SkillScanOptions =
    typeof workspaceOrOptions === 'string'
      ? { projectPaths: [workspaceOrOptions] }
      : workspaceOrOptions;

  const home = os.homedir();
  const roots: SkillRoot[] = [
    { dir: path.join(home, '.agents', 'skills'), source: '~/.agents/skills', scope: 'global' },
    { dir: path.join(home, '.claude', 'skills'), source: '~/.claude/skills', scope: 'global' },
    { dir: path.join(home, '.codex', 'skills'), source: '~/.codex/skills', scope: 'global' },
    { dir: path.join(home, '.cursor', 'skills'), source: '~/.cursor/skills', scope: 'global' },
    { dir: path.join(home, '.dsh', 'skills'), source: '~/.dsh/skills', scope: 'global' },
    { dir: path.join(home, '.zcode', 'skills'), source: '~/.zcode/skills', scope: 'global' },
    { dir: path.join(home, '.qoder', 'skills'), source: '~/.qoder/skills', scope: 'global' },
    { dir: path.join(home, '.qoder-cn', 'skills'), source: '~/.qoder-cn/skills', scope: 'global' },
    { dir: path.join(home, '.pi', 'agent', 'skills'), source: '~/.pi/agent/skills', scope: 'global' },
    { dir: path.join(home, '.config', 'opencode', 'skills'), source: '~/.config/opencode/skills', scope: 'global' },
    { dir: path.join(home, '.gemini', 'antigravity', 'skills'), source: '~/.gemini/antigravity/skills', scope: 'global' },
  ];

  const projectDirs = expandProjectDirs(opts.projectPaths, opts.projectsDir);
  const seenRoots = new Set<string>();

  for (const dir of projectDirs) {
    const projectName = path.basename(dir) || dir;
    for (const [dotDir, sub] of WORKSPACE_SKILL_SUBDIRS) {
      const candidate = path.join(dir, dotDir, sub);
      const key = candidate.toLowerCase();
      if (seenRoots.has(key)) continue;
      seenRoots.add(key);

      roots.push({
        dir: candidate,
        source: `${projectName}/${dotDir}/${sub}`,
        scope: 'workspace',
        projectRoot: dir,
        projectName,
      });
    }
  }

  return roots;
}

export function isBuiltinSkill(realPath: string, name: string, scope: 'global' | 'workspace'): boolean {
  const normalized = realPath.replace(/\\/g, '/').toLowerCase();
  if (BUILTIN_PATH_MARKERS.some((marker) => normalized.includes(marker))) {
    return true;
  }
  if (scope === 'global' && BUILTIN_GLOBAL_SKILL_NAMES.has(name.toLowerCase())) {
    return true;
  }
  return false;
}

export function scanInstalledSkills(
  workspaceOrOptions: string | SkillScanOptions,
): SkillInfo[] {
  const opts: SkillScanOptions =
    typeof workspaceOrOptions === 'string'
      ? { projectPaths: [workspaceOrOptions] }
      : workspaceOrOptions;

  const roots = getSkillSearchRoots(opts);
  const seenPaths = new Set<string>();
  const skills: SkillInfo[] = [];

  for (const root of roots) {
    if (!safeExists(root.dir)) continue;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_disabled')) {
        continue;
      }

      const skillDir = path.join(root.dir, entry.name);
      const skillFile = path.join(skillDir, 'SKILL.md');
      if (!safeExists(skillFile)) continue;

      let realPath: string;
      try {
        realPath = fs.realpathSync(skillFile);
      } catch {
        realPath = path.resolve(skillFile);
      }

      if (seenPaths.has(realPath.toLowerCase())) continue;

      try {
        const content = fs.readFileSync(skillFile, 'utf-8');
        const stat = fs.statSync(skillFile);
        const parsed = parseFrontmatter(content);

        const name = (parsed.name || entry.name).trim();
        if (!opts.includeBuiltin && isBuiltinSkill(realPath, name, root.scope)) {
          continue;
        }

        seenPaths.add(realPath.toLowerCase());
        const description = (parsed.description || extractFirstParagraph(parsed.body)).trim();

        const injectedLine = `- ${name} (${skillFile}): ${description}`;
        const promptTokens = estimateTokens(injectedLine);
        const fullTokens = estimateTokens(content);
        const unhobbleWarnings = lintSkillUnhobble(content, fullTokens);

        skills.push({
          id: `${root.scope}:${root.projectName || 'global'}:${name.toLowerCase()}`,
          name,
          description,
          path: skillFile,
          dirPath: skillDir,
          source: root.source,
          scope: root.scope,
          projectRoot: root.projectRoot,
          projectName: root.projectName,
          promptTokens,
          fullTokens,
          unhobbleWarnings,
          installedAt: stat.mtime.toISOString(),
        });
      } catch {
        // Ignore unreadable SKILL.md
      }
    }
  }

  return skills.sort((a, b) => b.promptTokens - a.promptTokens);
}

function safeExists(target: string): boolean {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}

function extractFirstParagraph(markdown: string): string {
  const lines = markdown
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  return (lines[0] || '').slice(0, 240);
}

/**
 * Lightweight static linter inspired by Anthropic's "Unhobbling agent harnesses":
 * Flags outdated prompt patterns that restrict or slow down frontier reasoning models.
 */
export function lintSkillUnhobble(content: string, fullTokens: number): UnhobbleWarning[] {
  const warnings: UnhobbleWarning[] = [];

  const shoutingMatches = content.match(
    /\b(?:IMPORTANT|MUST|CRITICAL|ALWAYS|NEVER|MANDATORY)\b|绝对不要|必须严格|务必注意|严禁/g,
  );
  const shoutingCount = shoutingMatches ? shoutingMatches.length : 0;
  if (shoutingCount >= 6) {
    warnings.push({ code: 'shouting_directives', count: shoutingCount });
  }

  const thinkingMatches = content.match(
    /<(?:brainstorm|thinking|scratchpad|reflection)>|\buse the think tool\b/gi,
  );
  if (thinkingMatches && thinkingMatches.length > 0) {
    warnings.push({ code: 'legacy_thinking_tags', count: thinkingMatches.length });
  }

  const recheckMatches = content.match(
    /\b(?:double[- ]check before|verify every step|check your work again|review every tool call)\b|每一步都检查|提交前请再核对一遍|每步审查/gi,
  );
  if (recheckMatches && recheckMatches.length > 0) {
    warnings.push({ code: 'forced_recheck', count: recheckMatches.length });
  }

  if (fullTokens >= 3500) {
    warnings.push({ code: 'oversized_body', count: fullTokens });
  }

  return warnings;
}
