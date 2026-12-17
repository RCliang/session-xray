#!/usr/bin/env node
import { exec } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_AGENT_IDS,
  DEFAULT_AGENT_IDS,
  collectAllSessions,
} from './adapters/index.js';
import { analyzeXray } from './analyzer.js';
import { buildDemoInput } from './demo.js';
import { generateHtmlReport } from './report/html-generator.js';
import { scanConfiguredMcps } from './scanners/mcp-scanner.js';
import { scanInstalledSkills } from './scanners/skill-scanner.js';
import { startLiveReportServer } from './server.js';
import type { ReportLang } from './types.js';
import {
  archiveSkillDir,
  restoreSkillByNameOrPath,
  restoreSkillEntry,
  scanDisabledSkills,
} from './utils/skill-vault.js';
import { formatTokens } from './utils/tokens.js';

type Subcommand = 'audit' | 'disabled' | 'restore' | 'archive';

interface CliOptions {
  command: Subcommand;
  targets: string[];
  all: boolean;
  days: number;
  lang: ReportLang;
  out: string;
  agents: string[];
  projectPaths: string[];
  projectsDir?: string;
  includeBuiltin: boolean;
  demo: boolean;
  json: boolean;
  open: boolean;
  noOpen: boolean;
  serve: boolean;
  port?: number;
  help: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    command: 'audit',
    targets: [],
    all: false,
    days: 30,
    lang: 'en',
    out: path.resolve(process.cwd(), 'session-xray-report.html'),
    agents: [],
    projectPaths: [],
    includeBuiltin: false,
    demo: false,
    json: false,
    open: false,
    noOpen: false,
    serve: false,
    help: false,
  };

  let startIdx = 0;
  const first = argv[0];
  if (first === 'disabled' || first === 'list-disabled') {
    opts.command = 'disabled';
    startIdx = 1;
  } else if (first === 'restore') {
    opts.command = 'restore';
    startIdx = 1;
  } else if (first === 'archive' || first === 'hide') {
    opts.command = 'archive';
    startIdx = 1;
  }

  for (let i = startIdx; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--days' || arg === '-d') {
      const val = Number(argv[++i]);
      if (!Number.isNaN(val) && val > 0) opts.days = val;
    } else if (arg === '--lang' || arg === '-l') {
      const val = (argv[++i] || '').toLowerCase();
      if (val === 'zh' || val === 'en') opts.lang = val;
    } else if (arg === '--out' || arg === '-o') {
      const val = argv[++i];
      if (val) opts.out = path.resolve(process.cwd(), val);
    } else if (arg === '--agents' || arg === '-a') {
      const val = argv[++i];
      if (val) opts.agents.push(val);
    } else if (arg === '--project' || arg === '-p' || arg === '--cwd') {
      const val = argv[++i];
      if (val) opts.projectPaths.push(path.resolve(val));
    } else if (arg === '--projects-dir') {
      const val = argv[++i];
      if (val) opts.projectsDir = path.resolve(val);
    } else if (arg === '--include-builtin') {
      opts.includeBuiltin = true;
    } else if (arg === '--demo') {
      opts.demo = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--open') {
      opts.open = true;
    } else if (arg === '--no-open') {
      opts.noOpen = true;
    } else if (arg === '--serve' || arg === '-s') {
      opts.serve = true;
    } else if (arg === '--port') {
      const val = Number(argv[++i]);
      if (!Number.isNaN(val) && val >= 0) opts.port = val;
    } else if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (!arg.startsWith('-')) {
      if (opts.command === 'audit') {
        opts.projectPaths.push(path.resolve(arg));
      } else {
        opts.targets.push(arg);
      }
    }
  }

  if (opts.projectPaths.length === 0) {
    opts.projectPaths.push(process.cwd());
  }

  return opts;
}

function printHelp() {
  console.log(`
agents-xray — X-ray your AI coding agent sessions & expose zombie skills

Usage:
  npx agents-xray [project-dir] [options]
  npx agents-xray disabled [--json]
  npx agents-xray restore <skill-name...> | --all
  npx agents-xray archive <skill-name...>

Options:
  -a, --agents <list>    Comma-separated agents to scan (default: ${DEFAULT_AGENT_IDS.join(',')})
                         Supported: ${ALL_AGENT_IDS.join(', ')}, or "all"
  -s, --serve            Start localhost interactive server for 1-click Hide/Restore in browser
      --port <n>         Port for --serve (default: auto free port on 127.0.0.1)
      --no-open          Do not auto-open browser when using --serve
  -p, --project <dir>    Project directory to scan alongside global skills (repeatable)
      --projects-dir <d> Scan all child project folders inside a workspace directory
      --include-builtin  Include built-in/default agent skills (excluded by default)
  -d, --days <n>         Number of past days to analyze (default: 30)
  -l, --lang <en|zh>     Default report language: en or zh (default: en; switchable in UI)
  -o, --out <path>       Output HTML report path (default: ./session-xray-report.html)
      --demo             Generate a realistic demo report without reading local logs
      --json             Print JSON summary to stdout instead of writing HTML
      --open             Open the generated HTML report in your default browser
  -h, --help             Show this help message

Examples:
  npx agents-xray --serve --lang zh
  npx agents-xray --agents all --serve
  npx agents-xray disabled
  npx agents-xray restore html-ppt
  npx agents-xray restore --all
`);
}

function openInBrowser(target: string) {
  const cmd =
    process.platform === 'win32'
      ? `start "" "${target}"`
      : process.platform === 'darwin'
        ? `open "${target}"`
        : `xdg-open "${target}"`;
  exec(cmd);
}

function handleDisabledCommand(opts: CliOptions): void {
  const disabled = scanDisabledSkills(opts.projectPaths);
  if (opts.json) {
    console.log(JSON.stringify(disabled, null, 2));
    return;
  }

  console.log('');
  console.log(`=== Hidden Skills Vault (${disabled.length}) ===`);
  if (disabled.length === 0) {
    console.log('No archived skills found in _disabled_skills/.');
    console.log('');
    return;
  }

  for (const d of disabled) {
    const scopeTag = d.scope === 'global' ? '[global]' : `[project:${d.projectName || 'workspace'}]`;
    const tokTag = d.promptTokens > 0 ? `(-${d.promptTokens} tok/turn)` : '';
    console.log(`  - ${d.name} ${scopeTag} ${tokTag}`);
    console.log(`      original : ${d.originalDir}`);
    console.log(`      archived : ${d.archivedDir}`);
  }
  console.log('');
  console.log('Restore one : npx agents-xray restore <skill-name>');
  console.log('Restore all : npx agents-xray restore --all');
  console.log('');
}

function handleRestoreCommand(opts: CliOptions): void {
  if (!opts.all && opts.targets.length === 0) {
    console.error('Specify at least one skill name to restore, or pass --all.');
    console.error('Tip: run `npx agents-xray disabled` to list archived skills.');
    process.exit(1);
  }

  const results: Array<{ name: string; restoredDir: string }> = [];
  const errors: Array<{ target: string; error: string }> = [];

  if (opts.all) {
    const disabled = scanDisabledSkills(opts.projectPaths);
    for (const entry of disabled) {
      try {
        results.push(restoreSkillEntry(entry));
      } catch (err) {
        errors.push({ target: entry.name, error: err instanceof Error ? err.message : String(err) });
      }
    }
  } else {
    for (const name of opts.targets) {
      try {
        results.push(restoreSkillByNameOrPath(name, opts.projectPaths));
      } catch (err) {
        errors.push({ target: name, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  if (opts.json) {
    console.log(JSON.stringify({ restored: results, errors }, null, 2));
  } else {
    for (const r of results) {
      console.log(`✓ Restored "${r.name}" -> ${r.restoredDir}`);
    }
    for (const e of errors) {
      console.error(`✗ Failed to restore "${e.target}": ${e.error}`);
    }
    if (results.length === 0 && errors.length === 0) {
      console.log('No archived skills to restore.');
    }
  }

  if (errors.length > 0 && results.length === 0) {
    process.exit(1);
  }
}

function handleArchiveCommand(opts: CliOptions): void {
  if (opts.targets.length === 0) {
    console.error('Specify at least one skill name to archive.');
    process.exit(1);
  }

  const skills = scanInstalledSkills({
    projectPaths: opts.projectPaths,
    projectsDir: opts.projectsDir,
    includeBuiltin: opts.includeBuiltin,
  });

  const archived = [];
  const errors: Array<{ target: string; error: string }> = [];

  for (const target of opts.targets) {
    const needle = target.trim().toLowerCase();
    const match = skills.find(
      (s) =>
        s.name.toLowerCase() === needle ||
        path.basename(s.dirPath).toLowerCase() === needle,
    );
    if (!match) {
      errors.push({ target, error: 'Installed skill not found' });
      continue;
    }
    try {
      const entry = archiveSkillDir({
        dirPath: match.dirPath,
        name: match.name,
        scope: match.scope,
        projectRoot: match.projectRoot,
        projectName: match.projectName,
      });
      archived.push(entry);
    } catch (err) {
      errors.push({ target, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (opts.json) {
    console.log(JSON.stringify({ archived, errors }, null, 2));
  } else {
    for (const a of archived) {
      console.log(`✓ Hidden "${a.name}" -> ${a.archivedDir}`);
      console.log(`  Restore anytime: npx agents-xray restore ${a.name}`);
    }
    for (const e of errors) {
      console.error(`✗ Failed to hide "${e.target}": ${e.error}`);
    }
  }

  if (errors.length > 0 && archived.length === 0) {
    process.exit(1);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.command === 'disabled') {
    handleDisabledCommand(opts);
    return;
  }
  if (opts.command === 'restore') {
    handleRestoreCommand(opts);
    return;
  }
  if (opts.command === 'archive') {
    handleArchiveCommand(opts);
    return;
  }

  const primaryWorkspace = opts.projectPaths[0];

  const analyzeInput = opts.demo
    ? { ...buildDemoInput(opts.days, primaryWorkspace), lang: opts.lang }
    : (() => {
        const skills = scanInstalledSkills({
          projectPaths: opts.projectPaths,
          projectsDir: opts.projectsDir,
          includeBuiltin: opts.includeBuiltin,
        });
        const mcps = scanConfiguredMcps(opts.projectPaths);
        const { sessions, agentsDetected } = collectAllSessions(opts.days, opts.agents);
        return {
          days: opts.days,
          lang: opts.lang,
          workspacePath: primaryWorkspace,
          isDemo: false,
          agentsDetected,
          skills,
          mcps,
          sessions,
        };
      })();

  const report = analyzeXray(analyzeInput);
  report.disabledSkills = opts.demo ? [] : scanDisabledSkills(opts.projectPaths);

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const html = generateHtmlReport(report);
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, html, 'utf-8');

  const s = report.summary;
  const globalCount = report.skills.filter((sk) => sk.scope === 'global').length;
  const projectCount = report.skills.filter((sk) => sk.scope === 'workspace').length;

  console.log('');
  console.log('=== Session X-Ray Summary ===');
  console.log(`Health Score   : ${s.healthScore}/100 (${s.healthGrade})`);
  console.log(`Agents Detected: ${report.agentsDetected.length > 0 ? report.agentsDetected.join(', ') : '(none)'}`);
  console.log(`Sessions/Turns : ${s.totalSessions} sessions · ${s.totalTurns} turns (last ${report.daysAnalyzed}d)`);
  console.log(
    `Skills Audited : ${s.totalSkills} total (${globalCount} global · ${projectCount} project) | 🔥 ${s.hotSkills} hot | 💤 ${s.warmSkills} warm | 🧟 ${s.zombieSkills} zombie`,
  );
  if ((report.disabledSkills?.length || 0) > 0) {
    console.log(
      `Hidden Vault   : 📦 ${report.disabledSkills!.length} archived in _disabled_skills/ (run \`agents-xray restore <name>\` to restore)`,
    );
  }
  if (s.unhobbleFlaggedSkills > 0) {
    console.log(
      `Unhobble Lint  : ⚠️ ${s.unhobbleFlaggedSkills} skills contain outdated prompt constraints (shouting/legacy tags/oversized)`,
    );
  }
  console.log(
    `Zombie Tax     : ${formatTokens(s.zombiePromptTokensPerTurn)} tok/turn (~${formatTokens(s.zombieMonthlyWastedTokens)} tok wasted over ${report.daysAnalyzed}d)`,
  );
  if (s.totalMcps > 0) {
    console.log(`MCP Servers    : ${s.totalMcps} configured | 🧟 ${s.zombieMcps} unused`);
  }
  if (!opts.includeBuiltin && !opts.demo) {
    console.log('Scope Note     : Built-in/default agent skills excluded (pass --include-builtin to show)');
  }
  console.log(`HTML Report    : ${opts.out}`);

  if (opts.serve) {
    const live = await startLiveReportServer({
      report,
      projectPaths: opts.projectPaths,
      port: opts.port,
    });
    console.log(`Live 1-Click UI: ${live.url}  (127.0.0.1 only · Press Ctrl+C to stop)`);
    console.log('');
    if (!opts.noOpen) {
      openInBrowser(live.url);
    }
    return;
  }

  console.log('');
  if (opts.open) {
    openInBrowser(opts.out);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
