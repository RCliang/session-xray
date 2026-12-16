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

const WORKSPACE_SKILL_SUBDIRS = [
  ['.agents', 'skills'],
  ['.claude', 'skills'],
  ['.codex', 'skills'],
  ['.cursor', 'skills'],
];

/**
 * Walks up from startDir to the nearest Git root (.git) — stopping before the user's home directory
 * so global skills (~/.claude/skills etc.) are never misclassified as workspace skills.
 * Returns directories from closest (startDir) up to project root (supports monorepos & nested subdirs).
 */
export function collectAncestorProjectDirs(startDir: string): string[] {
  const home = path.resolve(os.homedir()).toLowerCase();
  const dirs: string[] = [];
  let current = path.resolve(startDir);

  for (let i = 0; i < 12; i++) {
    const lower = current.toLowerCase();
    if (lower === home) break;

    dirs.push(current);

    // Stop after including the Git repository root
    if (safeExists(path.join(current, '.git'))) {
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return dirs;
}

export function getSkillSearchRoots(workspacePath: string): SkillRoot[] {
  const home = os.homedir();
  const roots: SkillRoot[] = [
    { dir: path.join(home, '.agents', 'skills'), source: '~/.agents/skills', scope: 'global' },
    { dir: path.join(home, '.claude', 'skills'), source: '~/.claude/skills', scope: 'global' },
    { dir: path.join(home, '.codex', 'skills'), source: '~/.codex/skills', scope: 'global' },
    { dir: path.join(home, '.cursor', 'skills'), source: '~/.cursor/skills', scope: 'global' },
    { dir: path.join(home, '.dsh', 'skills'), source: '~/.dsh/skills', scope: 'global' },
    { dir: path.join(home, '.zcode', 'skills'), source: '~/.zcode/skills', scope: 'global' },
    { dir: path.join(home, '.config', 'opencode', 'skills'), source: '~/.config/opencode/skills', scope: 'global' },
    { dir: path.join(home, '.gemini', 'antigravity', 'skills'), source: '~/.gemini/antigravity/skills', scope: 'global' },
  ];

  const ancestorDirs = collectAncestorProjectDirs(workspacePath);
  const topProjectRoot = ancestorDirs[ancestorDirs.length - 1];

  for (const dir of ancestorDirs) {
    const projectName = path.basename(dir) || dir;
    const isSubdir = topProjectRoot && dir !== topProjectRoot;
    const relPrefix = isSubdir
      ? path.relative(topProjectRoot, dir).replace(/\\/g, '/')
      : projectName;

    for (const [dotDir, sub] of WORKSPACE_SKILL_SUBDIRS) {
      roots.push({
        dir: path.join(dir, dotDir, sub),
        source: `${relPrefix}/${dotDir}/${sub}`,
        scope: 'workspace',
        projectRoot: dir,
        projectName,
      });
    }
  }

  return roots;
}

export function scanInstalledSkills(workspacePath: string): SkillInfo[] {
  const roots = getSkillSearchRoots(workspacePath);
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
      // Skip hidden/archived/backup folders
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
      seenPaths.add(realPath.toLowerCase());

      try {
        const content = fs.readFileSync(skillFile, 'utf-8');
        const stat = fs.statSync(skillFile);
        const parsed = parseFrontmatter(content);

        const name = (parsed.name || entry.name).trim();
        const description = (parsed.description || extractFirstParagraph(parsed.body)).trim();

        // System prompt injects `- <name> (<path>): <description>` on every single turn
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

  // 1. Excessive shouting directives (IMPORTANT / MUST / CRITICAL / NEVER / ALWAYS / MANDATORY)
  const shoutingMatches = content.match(
    /\b(?:IMPORTANT|MUST|CRITICAL|ALWAYS|NEVER|MANDATORY)\b|绝对不要|必须严格|务必注意|严禁/g,
  );
  const shoutingCount = shoutingMatches ? shoutingMatches.length : 0;
  if (shoutingCount >= 6) {
    warnings.push({ code: 'shouting_directives', count: shoutingCount });
  }

  // 2. Legacy hand-written thinking tags / dedicated think tool instructions
  const thinkingMatches = content.match(
    /<(?:brainstorm|thinking|scratchpad|reflection)>|\buse the think tool\b/gi,
  );
  if (thinkingMatches && thinkingMatches.length > 0) {
    warnings.push({ code: 'legacy_thinking_tags', count: thinkingMatches.length });
  }

  // 3. Redundant self-check / every-step reviewer slogans
  const recheckMatches = content.match(
    /\b(?:double[- ]check before|verify every step|check your work again|review every tool call)\b|每一步都检查|提交前请再核对一遍|每步审查/gi,
  );
  if (recheckMatches && recheckMatches.length > 0) {
    warnings.push({ code: 'forced_recheck', count: recheckMatches.length });
  }

  // 4. Oversized monolithic SKILL.md body (>= 3,500 tokens)
  if (fullTokens >= 3500) {
    warnings.push({ code: 'oversized_body', count: fullTokens });
  }

  return warnings;
}
