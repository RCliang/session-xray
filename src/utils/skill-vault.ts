import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DisabledSkillEntry } from '../types.js';
import { collectAncestorProjectDirs } from '../scanners/skill-scanner.js';
import { parseFrontmatter } from './frontmatter.js';
import { estimateTokens } from './tokens.js';

interface ManifestRecord {
  name: string;
  originalDir: string;
  archivedDir: string;
  scope: 'global' | 'workspace';
  projectRoot?: string;
  projectName?: string;
  archivedAt: string;
}

interface ArchiveManifest {
  version: 1;
  entries: Record<string, ManifestRecord>;
}

const MANIFEST_FILENAME = 'manifest.json';

function safeExists(target: string): boolean {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}

function readManifest(archiveRoot: string): ArchiveManifest {
  const manifestPath = path.join(archiveRoot, MANIFEST_FILENAME);
  if (!safeExists(manifestPath)) {
    return { version: 1, entries: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Partial<ArchiveManifest>;
    if (parsed && typeof parsed.entries === 'object' && parsed.entries) {
      return { version: 1, entries: parsed.entries };
    }
  } catch {
    // Ignore malformed manifest
  }
  return { version: 1, entries: {} };
}

function writeManifest(archiveRoot: string, manifest: ArchiveManifest): void {
  fs.mkdirSync(archiveRoot, { recursive: true });
  const manifestPath = path.join(archiveRoot, MANIFEST_FILENAME);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
}

/**
 * Safely moves a directory, falling back to recursive copy + remove across volumes (EXDEV).
 */
function moveDirSync(src: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV' || code === 'EPERM') {
      fs.cpSync(src, dest, { recursive: true, force: false, errorOnExist: true });
      fs.rmSync(src, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

function readSkillSummary(skillDir: string, fallbackName: string): {
  name: string;
  description: string;
  promptTokens: number;
} {
  const skillFile = path.join(skillDir, 'SKILL.md');
  if (!safeExists(skillFile)) {
    return { name: fallbackName, description: '', promptTokens: 0 };
  }
  try {
    const content = fs.readFileSync(skillFile, 'utf-8');
    const parsed = parseFrontmatter(content);
    const name = (parsed.name || fallbackName).trim();
    const description = (parsed.description || '').trim();
    const promptTokens = estimateTokens(`- ${name} (${skillFile}): ${description}`);
    return { name, description, promptTokens };
  } catch {
    return { name: fallbackName, description: '', promptTokens: 0 };
  }
}

export function getArchiveRoot(scope: 'global' | 'workspace', projectRoot?: string): string {
  if (scope === 'workspace' && projectRoot) {
    return path.join(projectRoot, '.agents', '_disabled_skills');
  }
  return path.join(os.homedir(), '.agents', '_disabled_skills');
}

export function getCandidateArchiveRoots(projectPaths: string[] = []): Array<{
  dir: string;
  scope: 'global' | 'workspace';
  projectRoot?: string;
  projectName?: string;
}> {
  const home = os.homedir();
  const roots: Array<{
    dir: string;
    scope: 'global' | 'workspace';
    projectRoot?: string;
    projectName?: string;
  }> = [
    { dir: path.join(home, '.agents', '_disabled_skills'), scope: 'global' },
    { dir: path.join(home, '.claude', '_disabled_skills'), scope: 'global' },
    { dir: path.join(home, '.codex', '_disabled_skills'), scope: 'global' },
    { dir: path.join(home, '.cursor', '_disabled_skills'), scope: 'global' },
  ];

  const seen = new Set(roots.map((r) => path.resolve(r.dir).toLowerCase()));
  for (const p of projectPaths) {
    if (!p) continue;
    for (const anc of collectAncestorProjectDirs(p)) {
      const projectName = path.basename(anc) || anc;
      for (const dotDir of ['.agents', '.claude', '.codex', '.cursor']) {
        const candidate = path.join(anc, dotDir, '_disabled_skills');
        const key = path.resolve(candidate).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        roots.push({ dir: candidate, scope: 'workspace', projectRoot: anc, projectName });
      }
    }
  }

  return roots;
}

/**
 * Scans all global & project `_disabled_skills/` folders for archived skills.
 */
export function scanDisabledSkills(projectPaths: string[] = []): DisabledSkillEntry[] {
  const roots = getCandidateArchiveRoots(projectPaths);
  const results: DisabledSkillEntry[] = [];
  const seenArchived = new Set<string>();

  for (const root of roots) {
    if (!safeExists(root.dir)) continue;

    const manifest = readManifest(root.dir);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const archivedDir = path.join(root.dir, entry.name);
      const key = path.resolve(archivedDir).toLowerCase();
      if (seenArchived.has(key)) continue;

      const manifestRec =
        manifest.entries[entry.name] ||
        Object.values(manifest.entries).find(
          (r) => path.resolve(r.archivedDir).toLowerCase() === key,
        );

      const hasSkillMd = safeExists(path.join(archivedDir, 'SKILL.md'));
      if (!manifestRec && !hasSkillMd) continue;

      seenArchived.add(key);

      const summary = readSkillSummary(archivedDir, manifestRec?.name || entry.name);
      const fallbackOriginal = path.join(path.dirname(root.dir), 'skills', entry.name);
      let archivedAt = manifestRec?.archivedAt || '';
      if (!archivedAt) {
        try {
          archivedAt = fs.statSync(archivedDir).mtime.toISOString();
        } catch {
          archivedAt = new Date().toISOString();
        }
      }

      results.push({
        name: summary.name,
        description: summary.description,
        originalDir: manifestRec?.originalDir || fallbackOriginal,
        archivedDir,
        archiveRoot: root.dir,
        scope: manifestRec?.scope || root.scope,
        projectRoot: manifestRec?.projectRoot || root.projectRoot,
        projectName: manifestRec?.projectName || root.projectName,
        archivedAt,
        promptTokens: summary.promptTokens,
      });
    }
  }

  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

export interface ArchiveSkillInput {
  dirPath: string;
  name?: string;
  scope?: 'global' | 'workspace';
  projectRoot?: string;
  projectName?: string;
}

/**
 * Moves a skill directory into `_disabled_skills/` and records its original path in `manifest.json`.
 */
export function archiveSkillDir(input: ArchiveSkillInput): DisabledSkillEntry {
  const srcDir = path.resolve(input.dirPath);
  if (!safeExists(srcDir)) {
    throw new Error(`Skill directory not found: ${srcDir}`);
  }

  const scope = input.scope || 'global';
  const archiveRoot = getArchiveRoot(scope, input.projectRoot);
  fs.mkdirSync(archiveRoot, { recursive: true });

  const folderName = path.basename(srcDir);
  let targetFolderName = folderName;
  let destDir = path.join(archiveRoot, targetFolderName);
  if (safeExists(destDir)) {
    targetFolderName = `${folderName}-${Date.now()}`;
    destDir = path.join(archiveRoot, targetFolderName);
  }

  const summary = readSkillSummary(srcDir, input.name || folderName);
  moveDirSync(srcDir, destDir);

  const archivedAt = new Date().toISOString();
  const manifest = readManifest(archiveRoot);
  manifest.entries[targetFolderName] = {
    name: summary.name,
    originalDir: srcDir,
    archivedDir: destDir,
    scope,
    projectRoot: input.projectRoot,
    projectName: input.projectName,
    archivedAt,
  };
  writeManifest(archiveRoot, manifest);

  return {
    name: summary.name,
    description: summary.description,
    originalDir: srcDir,
    archivedDir: destDir,
    archiveRoot,
    scope,
    projectRoot: input.projectRoot,
    projectName: input.projectName,
    archivedAt,
    promptTokens: summary.promptTokens,
  };
}

/**
 * Restores an archived skill back to its original directory and updates `manifest.json`.
 */
export function restoreSkillEntry(entry: DisabledSkillEntry): {
  name: string;
  restoredDir: string;
} {
  const archivedDir = path.resolve(entry.archivedDir);
  if (!safeExists(archivedDir)) {
    throw new Error(`Archived skill directory not found: ${archivedDir}`);
  }

  const originalDir = path.resolve(entry.originalDir);
  if (safeExists(originalDir)) {
    throw new Error(`Target directory already exists: ${originalDir}`);
  }

  moveDirSync(archivedDir, originalDir);

  const manifest = readManifest(entry.archiveRoot);
  const folderKey = path.basename(archivedDir);
  delete manifest.entries[folderKey];
  for (const [k, rec] of Object.entries(manifest.entries)) {
    if (path.resolve(rec.archivedDir).toLowerCase() === archivedDir.toLowerCase()) {
      delete manifest.entries[k];
    }
  }
  writeManifest(entry.archiveRoot, manifest);

  return {
    name: entry.name,
    restoredDir: originalDir,
  };
}

/**
 * Restores a skill by name or archivedDir path.
 */
export function restoreSkillByNameOrPath(
  nameOrPath: string,
  projectPaths: string[] = [],
): { name: string; restoredDir: string } {
  const disabled = scanDisabledSkills(projectPaths);
  const needle = nameOrPath.trim().toLowerCase();
  const resolvedNeedle = path.resolve(nameOrPath).toLowerCase();

  const match = disabled.find(
    (e) =>
      e.name.toLowerCase() === needle ||
      path.basename(e.archivedDir).toLowerCase() === needle ||
      path.resolve(e.archivedDir).toLowerCase() === resolvedNeedle,
  );

  if (!match) {
    throw new Error(`No archived skill matching "${nameOrPath}" was found in _disabled_skills/.`);
  }

  return restoreSkillEntry(match);
}
