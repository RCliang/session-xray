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
import type { ReportLang } from './types.js';
import { formatTokens } from './utils/tokens.js';

interface CliOptions {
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
  help: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    days: 30,
    lang: 'en',
    out: path.resolve(process.cwd(), 'session-xray-report.html'),
    agents: [],
    projectPaths: [],
    includeBuiltin: false,
    demo: false,
    json: false,
    open: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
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
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (!arg.startsWith('-')) {
      // Positional argument treated as a target project directory
      opts.projectPaths.push(path.resolve(arg));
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

Options:
  -a, --agents <list>    Comma-separated agents to scan (default: ${DEFAULT_AGENT_IDS.join(',')})
                         Supported: ${ALL_AGENT_IDS.join(', ')}, or "all"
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
  npx agents-xray --open
  npx agents-xray E:\\project\\my-app --open
  npx agents-xray -p ./repo-a -p ./repo-b --open
  npx agents-xray --projects-dir E:\\project --open
`);
}

function openInBrowser(filePath: string) {
  const cmd =
    process.platform === 'win32'
      ? `start "" "${filePath}"`
      : process.platform === 'darwin'
        ? `open "${filePath}"`
        : `xdg-open "${filePath}"`;
  exec(cmd);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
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
  console.log('');

  if (opts.open) {
    openInBrowser(opts.out);
  }
}

main();
