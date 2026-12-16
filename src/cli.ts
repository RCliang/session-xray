#!/usr/bin/env node
import { exec } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { collectAllSessions } from './adapters/index.js';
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
  cwd: string;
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
    cwd: process.cwd(),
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
    } else if (arg === '--cwd') {
      const val = argv[++i];
      if (val) opts.cwd = path.resolve(val);
    } else if (arg === '--demo') {
      opts.demo = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--open') {
      opts.open = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    }
  }

  return opts;
}

function printHelp() {
  console.log(`
session-xray — X-ray your AI coding agent sessions & expose zombie skills

Usage:
  npx session-xray [options]

Options:
  -d, --days <n>     Number of past days to analyze (default: 30)
  -l, --lang <en|zh> Default report language: en or zh (default: en; switchable in UI)
  -o, --out <path>   Output HTML report path (default: ./session-xray-report.html)
      --cwd <dir>    Workspace directory to scan for local skills/MCPs
      --demo         Generate a realistic demo report without reading local logs
      --json         Print JSON summary to stdout instead of writing HTML
      --open         Open the generated HTML report in your default browser
  -h, --help         Show this help message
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

  const analyzeInput = opts.demo
    ? { ...buildDemoInput(opts.days, opts.cwd), lang: opts.lang }
    : (() => {
        const skills = scanInstalledSkills(opts.cwd);
        const mcps = scanConfiguredMcps(opts.cwd);
        const { sessions, agentsDetected } = collectAllSessions(opts.days);
        return {
          days: opts.days,
          lang: opts.lang,
          workspacePath: opts.cwd,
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
  console.log('');
  console.log('=== Session X-Ray Summary ===');
  console.log(`Health Score   : ${s.healthScore}/100 (${s.healthGrade})`);
  console.log(`Sessions/Turns : ${s.totalSessions} sessions · ${s.totalTurns} turns (last ${report.daysAnalyzed}d)`);
  console.log(`Skills Audited : ${s.totalSkills} total | 🔥 ${s.hotSkills} hot | 💤 ${s.warmSkills} warm | 🧟 ${s.zombieSkills} zombie`);
  if (s.unhobbleFlaggedSkills > 0) {
    console.log(`Unhobble Lint  : ⚠️ ${s.unhobbleFlaggedSkills} skills contain outdated prompt constraints (shouting/legacy tags/oversized)`);
  }
  console.log(
    `Zombie Tax     : ${formatTokens(s.zombiePromptTokensPerTurn)} tok/turn (~${formatTokens(s.zombieMonthlyWastedTokens)} tok wasted over ${report.daysAnalyzed}d)`,
  );
  if (s.totalMcps > 0) {
    console.log(`MCP Servers    : ${s.totalMcps} configured | 🧟 ${s.zombieMcps} unused`);
  }
  console.log(`HTML Report    : ${opts.out}`);
  console.log('');

  if (opts.open) {
    openInBrowser(opts.out);
  }
}

main();
