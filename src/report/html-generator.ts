import type { XrayReport } from '../types.js';

export interface HtmlReportOptions {
  liveMode?: boolean;
  apiToken?: string;
}

export function generateHtmlReport(report: XrayReport, options: HtmlReportOptions = {}): string {
  const safeJson = JSON.stringify(report).replace(/</g, '\\u003c');
  const liveCfgJson = JSON.stringify({
    enabled: Boolean(options.liveMode),
    token: options.apiToken || '',
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="${report.defaultLang === 'zh' ? 'zh-CN' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Session X-Ray — Agent Context &amp; Skill Hygiene Report</title>
  <style>
    :root {
      --bg: #0b0e14;
      --surface: #121722;
      --surface-2: #181f2e;
      --border: #253047;
      --text: #e6edf7;
      --muted: #8b9bb4;
      --accent: #38bdf8;
      --green: #34d399;
      --yellow: #fbbf24;
      --red: #f87171;
      --purple: #a78bfa;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      line-height: 1.55;
      padding: 28px 20px 80px;
    }

    .container {
      max-width: 1180px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }

    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 1px solid var(--border);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .logo {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: linear-gradient(135deg, #0ea5e9, #6366f1);
      display: grid;
      place-items: center;
      font-weight: 800;
      font-family: var(--mono);
      font-size: 16px;
      color: #fff;
      box-shadow: 0 0 24px rgba(56, 189, 248, 0.25);
    }

    h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
    .subtitle { font-size: 13px; color: var(--muted); }

    .meta-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }

    .pill {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
      font-family: var(--mono);
    }

    .pill.demo {
      background: rgba(251, 191, 36, 0.14);
      border-color: rgba(251, 191, 36, 0.45);
      color: var(--yellow);
    }

    .lang-switch {
      display: inline-flex;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
    }

    .lang-btn {
      background: transparent;
      border: none;
      color: var(--muted);
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    .lang-btn.active {
      background: var(--accent);
      color: #04131c;
    }

    .share-btn {
      background: linear-gradient(135deg, #0ea5e9, #6366f1);
      color: #fff;
      border: none;
      padding: 6px 13px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 2px 12px rgba(99, 102, 241, 0.35);
      transition: transform 0.12s ease, filter 0.12s ease;
    }
    .share-btn:hover { filter: brightness(1.1); transform: translateY(-1px); }

    .ignore-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 820px) {
      .ignore-grid { grid-template-columns: 1fr; }
    }
    .ignore-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ignore-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 12px;
    }

    /* Hero Score + KPI Grid */
    .hero-grid {
      display: grid;
      grid-template-columns: 280px 1fr;
      gap: 18px;
    }

    @media (max-width: 860px) {
      .hero-grid { grid-template-columns: 1fr; }
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px;
    }

    .score-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 10px;
    }

    .gauge {
      position: relative;
      width: 136px;
      height: 136px;
    }

    .gauge svg { transform: rotate(-90deg); width: 136px; height: 136px; }
    .gauge-val {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    .gauge-num { font-size: 36px; font-weight: 800; font-family: var(--mono); line-height: 1; }
    .gauge-sub { font-size: 11px; color: var(--muted); margin-top: 4px; }
    .grade-label {
      font-size: 14px;
      font-weight: 600;
      padding: 4px 12px;
      border-radius: 8px;
      background: var(--surface-2);
      border: 1px solid var(--border);
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
    }

    @media (max-width: 560px) {
      .kpi-grid { grid-template-columns: 1fr; }
    }

    .kpi {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .kpi-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-value { font-size: 26px; font-weight: 700; font-family: var(--mono); }
    .kpi-hint { font-size: 12px; color: var(--muted); }
    .c-red { color: var(--red); }
    .c-yellow { color: var(--yellow); }
    .c-green { color: var(--green); }
    .c-accent { color: var(--accent); }
    .c-purple { color: var(--purple); }

    /* Section headers */
    .section-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }

    .section-title {
      font-size: 17px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }

    .filter-btn {
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .filter-btn:hover { border-color: var(--accent); color: var(--text); }
    .filter-btn.active {
      background: rgba(56, 189, 248, 0.16);
      border-color: var(--accent);
      color: #fff;
      font-weight: 600;
    }

    .search-input {
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      width: 210px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }

    /* Tables */
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th {
      text-align: left;
      padding: 10px 12px;
      color: var(--muted);
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    td {
      padding: 11px 12px;
      border-bottom: 1px solid rgba(37, 48, 71, 0.55);
      vertical-align: top;
    }
    tr:hover td { background: rgba(255, 255, 255, 0.02); }

    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .b-zombie { background: rgba(248, 113, 113, 0.15); color: var(--red); border: 1px solid rgba(248, 113, 113, 0.35); }
    .b-bloated { background: rgba(251, 191, 36, 0.15); color: var(--yellow); border: 1px solid rgba(251, 191, 36, 0.35); }
    .b-hot { background: rgba(52, 211, 153, 0.15); color: var(--green); border: 1px solid rgba(52, 211, 153, 0.35); }
    .b-warm { background: rgba(56, 189, 248, 0.14); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.3); }
    .b-global { background: rgba(99, 102, 241, 0.16); color: #a5b4fc; border: 1px solid rgba(99, 102, 241, 0.4); }
    .b-project { background: rgba(20, 184, 166, 0.16); color: #5eead4; border: 1px solid rgba(20, 184, 166, 0.4); }
    .b-lint { background: rgba(245, 158, 11, 0.14); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.35); font-size: 10px; padding: 1px 6px; }
    .lint-row { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }

    .skill-name { font-family: var(--mono); font-weight: 600; color: #fff; }
    .skill-path { font-family: var(--mono); font-size: 11px; color: var(--muted); word-break: break-word; margin-top: 2px; }
    .nowrap { white-space: nowrap; }
    .skill-desc { font-size: 12px; color: var(--muted); max-width: 380px; margin-top: 4px; }
    .mono { font-family: var(--mono); }

    .bar-track {
      width: 110px;
      height: 6px;
      background: var(--bg);
      border-radius: 99px;
      overflow: hidden;
      margin-top: 5px;
    }
    .bar-fill { height: 100%; border-radius: 99px; }

    /* Cleanup Drawer */
    .cleanup-box {
      margin-top: 18px;
      background: #0d131f;
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-radius: 12px;
      padding: 16px;
    }

    .cleanup-top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
    }

    .cleanup-stats {
      font-size: 13px;
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      align-items: center;
    }

    .shell-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .cmd-pre {
      background: #070a10;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      font-family: var(--mono);
      font-size: 12px;
      color: #a5f3fc;
      overflow-x: auto;
      white-space: pre;
      max-height: 200px;
    }

    .copy-btn {
      background: var(--accent);
      color: #04131c;
      border: none;
      padding: 6px 14px;
      border-radius: 8px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .copy-btn:hover { filter: brightness(1.08); }

    /* Offender waterfall */
    .offender-item {
      display: grid;
      grid-template-columns: 180px 1fr 150px;
      gap: 12px;
      align-items: center;
      padding: 10px 0;
      border-bottom: 1px solid rgba(37, 48, 71, 0.5);
    }
    @media (max-width: 720px) {
      .offender-item { grid-template-columns: 1fr; }
    }
    .offender-bar-wrap {
      width: 100%;
      height: 10px;
      background: var(--bg);
      border-radius: 99px;
      overflow: hidden;
      margin-top: 6px;
    }
    .offender-bar {
      height: 100%;
      background: linear-gradient(90deg, #f59e0b, #ef4444);
      border-radius: 99px;
    }

    .empty {
      padding: 28px;
      text-align: center;
      color: var(--muted);
      font-size: 13px;
    }

    .pill.live {
      background: rgba(52, 211, 153, 0.14);
      border-color: rgba(52, 211, 153, 0.45);
      color: var(--green);
      font-weight: 600;
    }

    .row-actions {
      display: flex;
      flex-direction: column;
      gap: 6px;
      align-items: flex-start;
    }
    .row-btn {
      padding: 4px 10px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      white-space: nowrap;
      transition: all 0.15s;
    }
    .row-btn:disabled { opacity: 0.5; cursor: wait; }
    .row-btn-hide {
      border-color: rgba(251, 191, 36, 0.4);
      color: var(--yellow);
      background: rgba(251, 191, 36, 0.08);
    }
    .row-btn-hide:hover:not(:disabled) {
      background: rgba(251, 191, 36, 0.18);
      border-color: var(--yellow);
    }
    .row-btn-restore {
      border-color: rgba(52, 211, 153, 0.45);
      color: var(--green);
      background: rgba(52, 211, 153, 0.1);
    }
    .row-btn-restore:hover:not(:disabled) {
      background: rgba(52, 211, 153, 0.22);
      border-color: var(--green);
    }
    .row-archived td { opacity: 0.58; }
    .b-archived {
      background: rgba(148, 163, 184, 0.16);
      color: #cbd5e1;
      border: 1px solid rgba(148, 163, 184, 0.35);
    }
    .exec-btn {
      background: linear-gradient(135deg, #10b981, #059669);
      color: #fff;
      border: none;
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .exec-btn:hover:not(:disabled) { opacity: 0.92; }
    .exec-btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .toast {
      position: fixed;
      right: 24px;
      bottom: 24px;
      z-index: 9999;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid rgba(56, 189, 248, 0.5);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 13px;
      max-width: 440px;
      opacity: 0;
      transform: translateY(10px);
      pointer-events: none;
      transition: opacity 0.2s, transform 0.2s;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    .toast.err { border-color: rgba(248, 113, 113, 0.65); color: #fecaca; }

    footer {
      text-align: center;
      color: var(--muted);
      font-size: 12px;
      margin-top: 12px;
    }
  </style>
</head>
<body>
  <div class="container" id="app"></div>
  <div class="toast" id="xray-toast"></div>

  <script id="xray-data" type="application/json">${safeJson}</script>
  <script id="xray-live" type="application/json">${liveCfgJson}</script>
  <script>
    const report = JSON.parse(document.getElementById('xray-data').textContent);
    const LIVE = JSON.parse(document.getElementById('xray-live').textContent);

    const I18N = {
      en: {
        subtitle: 'AI Coding Agent Context Audit & Zombie Skill Cleanup Report',
        lastDays: (d) => 'Last ' + d + 'd',
        kpiZombieTitle: '🧟 Zombie Skills (0 calls)',
        kpiZombieHint: (z, total) => 'Burning <b class="c-red">' + z + '</b> tok/turn · Total skill tax: ' + total + ' / turn',
        kpiWasteTitle: '💸 Zombie Skill Token Waste',
        kpiWasteHint: (d) => 'Wasted system-prompt input tokens over the last ' + d + ' days',
        kpiHotTitle: '🔥 High-Frequency Skills',
        kpiHotUnit: 'active',
        kpiHotHint: (w, b) => w + ' warm · ' + b + ' bloated descriptions (&ge;140 tok)',
        kpiBloatTitle: '💥 Compound Context Bloat',
        kpiBloatHint: (n) => 'Top ' + n + ' oversized tool outputs re-billed across subsequent turns',
        skillSectionTitle: '🧹 Skill Hygiene & Cleanup Workbench',
        filterAll: 'All',
        filterZombie: '🧟 Zombie',
        filterBloated: '🐘 Bloated',
        filterUnhobble: '⚠️ Unhobble Lint',
        filterHot: '🔥 Hot',
        filterWarm: '💤 Warm',
        unhobbleLabels: {
          shouting_directives: (c) => '⚠️ ' + c + '× MUST/CRITICAL',
          legacy_thinking_tags: () => '⚠️ Legacy <thinking> tag',
          forced_recheck: () => '⚠️ Redundant re-check',
          oversized_body: (c) => '⚠️ Oversized ' + fmtTok(c) + ' tok',
        },
        scopeAll: 'All Scopes',
        scopeGlobal: '🌐 Global',
        scopeProject: '📁 Project',
        badgeGlobal: '🌐 Global',
        badgeProject: (p) => '📁 Project' + (p ? ': ' + p : ''),
        searchPlaceholder: 'Filter by skill name or path...',
        emptySkills: 'No skills match the current filter.',
        thSkill: 'Skill & Source',
        thScope: 'Scope',
        thStatus: 'Status',
        thCalls: (d) => 'Calls (' + d + 'd)',
        thPerTurn: 'Prompt Tax / Turn',
        thWasted: 'Est. Wasted',
        thAction: 'Recommendation',
        badgeZombie: '🧟 Zombie',
        badgeBloated: '🐘 Bloated',
        badgeBloatedTag: 'Bloated Desc',
        badgeHot: '🔥 Hot',
        badgeWarm: '💤 Warm',
        callsUnit: (n) => n + (n === 1 ? ' call' : ' calls'),
        neverUsed: 'Never triggered',
        selectedCount: (n) => 'Selected <b class="c-accent mono">' + n + '</b> skills',
        savePerTurn: (t) => 'Saves <b class="c-green mono">-' + t + ' tok/turn</b>',
        savePeriod: (t) => 'Period savings <b class="c-green mono">-' + t + ' tok</b>',
        copyBtn: 'Copy Safe Archive Command',
        copyRestoreBtn: 'Copy Restore Command',
        copiedBtn: 'Copied ✓',
        copyFallback: 'Select & copy manually',
        noSelectionCmd: '# Check zombie skills in the table above to generate a safe archive command',
        psComment: '# Safe & reversible archive (Global -> ~/.agents/_disabled_skills, Project -> <repo>/.agents/_disabled_skills)',
        bashComment: '# Safe & reversible archive (Global -> ~/.agents/_disabled_skills, Project -> <repo>/.agents/_disabled_skills)',
        psRestoreComment: '# One-click reversible restore (moves archived skills back to their original paths)',
        bashRestoreComment: '# One-click reversible restore (moves archived skills back to their original paths)',
        cmdModeArchive: '📦 Archive Cmd',
        cmdModeRestore: '↩️ Restore Cmd',
        liveBadge: '⚡ 1-Click Live Mode',
        btnHide: '🙈 Hide',
        btnRestore: '↩️ Restore',
        btnWorking: 'Working...',
        badgeArchived: '📦 Hidden',
        execArchiveBtn: (n) => '⚡ Hide Selected Now (' + n + ')',
        execRestoreAllBtn: (n) => '↩️ Restore All (' + n + ')',
        vaultTitle: '📦 Hidden Skills Vault (_disabled_skills/)',
        vaultSub: 'Safely archived skills — 0 prompt tokens burned, restore in 1 click anytime',
        vaultEmpty: 'No archived skills in _disabled_skills/.',
        vaultOriginalPath: 'Original Path',
        vaultSavedTok: 'Saved / Turn',
        toastArchived: (name) => 'Hidden "' + name + '" → _disabled_skills/ (click Restore anytime)',
        toastRestored: (name) => 'Restored "' + name + '" back to original folder ✓',
        toastBatchArchived: (n) => 'Hidden ' + n + ' skills → _disabled_skills/ ✓',
        toastBatchRestored: (n) => 'Restored ' + n + ' skills ✓',
        toastCopiedHide: (name) => 'Copied archive cmd for "' + name + '" (use --serve for 1-click)',
        toastCopiedRestore: (name) => 'Copied restore cmd for "' + name + '" (or run: npx agents-xray restore ' + name + ')',
        toastError: (msg) => 'Action failed: ' + msg,
        offenderTitle: '💥 Top Context Bloat Offenders (Compound Cost)',
        offenderSub: 'Single tool output × remaining session turns = true compound token cost',
        emptyOffenders: 'No oversized tool outputs (>= 400 tokens) detected.',
        turnsSuffix: (n) => '× ' + n + ' turns',
        mcpTitle: '🔌 MCP Server Prompt Overhead Audit',
        mcpSub: 'Unused MCP servers still inject full tool JSON schemas on every turn',
        emptyMcps: 'No external MCP servers detected in standard config paths.',
        thMcp: 'MCP Server',
        thSource: 'Config Source',
        thSchema: 'Est. Schema / Turn',
        badgeZombieMcp: '🧟 Unused MCP',
        badgeActiveMcp: '✅ Active',
        shareBtn: '📸 Export Share Card',
        shareDone: 'Downloaded PNG ✓',
        ignoreTitle: '🛡️ Suggested .claudeignore / .agentsignore Rules',
        ignoreSub: 'Prevent coding agents from re-reading oversized lockfiles & build artifacts',
        ignoreObserved: (tok) => 'Observed bloat: ' + tok + ' tok',
        ignoreStandard: 'Recommended baseline',
        ignoreCopyBtn: 'Copy Ignore Rules',
        ignoreHeader: (file) => '# Auto-generated by session-xray — save as ' + file + ' in repo root',
        cardSubtitle: 'AI Coding Agent Context & Skill Hygiene Audit',
        cardZombie: 'ZOMBIE SKILLS',
        cardWaste: 'WASTED INPUT TOKENS',
        cardBloat: 'COMPOUND BLOAT',
        cardCta: 'Run yours locally: npx agents-xray --open',
        footer: 'Generated locally by <b>agents-xray</b> · 100% offline · Zero data leaves your machine',
        grades: {
          S: 'S · Context Minimalist',
          A: 'A · Tidy Workspace',
          B: 'B · Mild Skill Hoarder',
          C: 'C · Zombie Collector',
          D: 'D · Context Black Hole',
        },
        recs: {
          zombie_bloated: () => '0 calls & bloated description: archive immediately to reclaim prompt tokens',
          zombie: (d) => '0 calls in ' + d + 'd: move to _disabled_skills/ to free up context',
          hot_bloated: () => 'High-frequency, but description is bloated: trim frontmatter under 60 tokens',
          hot: () => 'Core high-frequency skill: keep enabled',
          warm_bloated: () => 'Low-frequency & bloated description: trim or move to workspace-only',
          warm: () => 'Low-frequency backup: keep or scope to specific workspaces',
        },
      },
      zh: {
        subtitle: 'AI Coding Agent 上下文体检 & 僵尸 Skill 清理报告',
        lastDays: (d) => '近 ' + d + ' 天',
        kpiZombieTitle: '🧟 僵尸 Skill（0 次调用）',
        kpiZombieHint: (z, total) => '每轮白烧 <b class="c-red">' + z + '</b> tokens · 全部 Skill 常驻 ' + total + ' / turn',
        kpiWasteTitle: '💸 僵尸 Skill 累计空烧',
        kpiWasteHint: (d) => '近 ' + d + ' 天因未用 Skill 注入 System Prompt 产生的无效输入',
        kpiHotTitle: '🔥 高频主力 Skill',
        kpiHotUnit: '个常用',
        kpiHotHint: (w, b) => '另有 ' + w + ' 个低频备用 · ' + b + ' 个 Skill 描述偏胖 (&ge;140 tok)',
        kpiBloatTitle: '💥 上下文膨胀复利消耗',
        kpiBloatHint: (n) => 'Top ' + n + ' 大体积工具输出在后续轮次被反复计费的总量',
        skillSectionTitle: '🧹 Skill 体检与清理建议',
        filterAll: '全部',
        filterZombie: '🧟 僵尸',
        filterBloated: '🐘 描述偏胖',
        filterUnhobble: '⚠️ 过时约束',
        filterHot: '🔥 高频',
        filterWarm: '💤 低频',
        unhobbleLabels: {
          shouting_directives: (c) => '⚠️ 堆砌强硬词 (' + c + '处)',
          legacy_thinking_tags: () => '⚠️ 过时思考标签',
          forced_recheck: () => '⚠️ 冗余自查口号',
          oversized_body: (c) => '⚠️ 正文过大 ' + fmtTok(c) + ' tok',
        },
        scopeAll: '全部范围',
        scopeGlobal: '🌐 全局',
        scopeProject: '📁 项目级',
        badgeGlobal: '🌐 全局',
        badgeProject: (p) => '📁 项目' + (p ? ': ' + p : ''),
        searchPlaceholder: '搜索 Skill 名称或路径...',
        emptySkills: '当前筛选条件下没有 Skill。',
        thSkill: 'Skill & 路径',
        thScope: '作用域',
        thStatus: '状态',
        thCalls: (d) => '近 ' + d + ' 天调用',
        thPerTurn: '每轮常驻开销',
        thWasted: '累计无效消耗',
        thAction: '清理建议',
        badgeZombie: '🧟 僵尸',
        badgeBloated: '🐘 偏胖',
        badgeBloatedTag: '描述偏胖',
        badgeHot: '🔥 高频',
        badgeWarm: '💤 低频',
        callsUnit: (n) => n + ' 次',
        neverUsed: '从未触发',
        selectedCount: (n) => '已勾选 <b class="c-accent mono">' + n + '</b> 个 Skill',
        savePerTurn: (t) => '每轮立省 <b class="c-green mono">-' + t + ' tok</b>',
        savePeriod: (t) => '按统计周期可省 <b class="c-green mono">-' + t + ' tok</b>',
        copyBtn: '复制安全归档命令',
        copyRestoreBtn: '复制一键恢复命令',
        copiedBtn: '已复制 ✓',
        copyFallback: '请手动选中复制',
        noSelectionCmd: '# 请在上方表格勾选需要归档的僵尸 Skill',
        psComment: '# 安全可逆归档（全局 -> ~/.agents/_disabled_skills，项目级 -> 各自项目/.agents/_disabled_skills）',
        bashComment: '# 安全可逆归档（全局 -> ~/.agents/_disabled_skills，项目级 -> 各自项目/.agents/_disabled_skills）',
        psRestoreComment: '# 一键可逆恢复（将已归档的 Skill 移回原目录）',
        bashRestoreComment: '# 一键可逆恢复（将已归档的 Skill 移回原目录）',
        cmdModeArchive: '📦 归档命令',
        cmdModeRestore: '↩️ 恢复命令',
        liveBadge: '⚡ 本地一键模式',
        btnHide: '🙈 隐藏',
        btnRestore: '↩️ 恢复',
        btnWorking: '处理中...',
        badgeArchived: '📦 已隐藏',
        execArchiveBtn: (n) => '⚡ 一键隐藏所选 (' + n + ')',
        execRestoreAllBtn: (n) => '↩️ 一键全部恢复 (' + n + ')',
        vaultTitle: '📦 已隐藏 Skill 冷库（_disabled_skills/）',
        vaultSub: '已安全归档的 Skill：每轮 0 token 消耗，随时一键恢复回原目录',
        vaultEmpty: '当前 _disabled_skills/ 中没有已隐藏的 Skill。',
        vaultOriginalPath: '原始路径',
        vaultSavedTok: '每轮已省',
        toastArchived: (name) => '已隐藏 "' + name + '" → _disabled_skills/（随时可一键恢复）',
        toastRestored: (name) => '已恢复 "' + name + '" 到原目录 ✓',
        toastBatchArchived: (n) => '已一键隐藏 ' + n + ' 个 Skill → _disabled_skills/ ✓',
        toastBatchRestored: (n) => '已恢复 ' + n + ' 个 Skill ✓',
        toastCopiedHide: (name) => '已复制 "' + name + '" 的隐藏命令（加 --serve 可直接在页面一键生效）',
        toastCopiedRestore: (name) => '已复制恢复命令（或终端执行: npx agents-xray restore ' + name + '）',
        toastError: (msg) => '操作失败: ' + msg,
        offenderTitle: '💥 上下文膨胀 Top 罪魁祸首（复利计费视角）',
        offenderSub: '单次大输出 × 后续剩余轮次 = 真实复利消耗',
        emptyOffenders: '未检测到显著的大体积工具输出（>= 400 tokens）。',
        turnsSuffix: (n) => '× ' + n + ' 轮',
        mcpTitle: '🔌 MCP Server 常驻上下文体检',
        mcpSub: '未调用的 MCP Server 仍会在每轮注入完整 Tool Schema',
        emptyMcps: '未在常见配置文件中检测到外部 MCP Server。',
        thMcp: 'MCP Server',
        thSource: '配置来源',
        thSchema: '估算每轮 Schema 开销',
        badgeZombieMcp: '🧟 僵尸 MCP',
        badgeActiveMcp: '✅ 活跃',
        shareBtn: '📸 导出分享卡片 PNG',
        shareDone: '已下载 PNG ✓',
        ignoreTitle: '🛡️ 推荐的 .claudeignore / .agentsignore 规则',
        ignoreSub: '阻止 Coding Agent 反复读取超大锁文件与构建产物，直接避免上下文爆炸',
        ignoreObserved: (tok) => '实测触发膨胀: ' + tok + ' tok',
        ignoreStandard: '推荐基础规则',
        ignoreCopyBtn: '复制 Ignore 规则',
        ignoreHeader: (file) => '# 由 session-xray 自动生成 — 保存为仓库根目录的 ' + file,
        cardSubtitle: 'AI Coding Agent 上下文体检 & 僵尸 Skill 清理报告',
        cardZombie: '僵尸 SKILL',
        cardWaste: '累计空烧 TOKEN',
        cardBloat: '上下文膨胀复利',
        cardCta: '一行命令体验: npx agents-xray --open',
        footer: '由 <b>agents-xray</b> 在本地生成 · 100% 离线运行 · 数据绝不上传',
        grades: {
          S: 'S · 极简狙击手',
          A: 'A · 整洁工程师',
          B: 'B · 轻度松鼠症',
          C: 'C · 重度松鼠症',
          D: 'D · 上下文黑洞',
        },
        recs: {
          zombie_bloated: () => '0 次调用且描述过长：强烈建议归档移除，立即释放大量常驻上下文',
          zombie: (d) => '近 ' + d + ' 天 0 次调用：建议移入 _disabled_skills/ 归档',
          hot_bloated: () => '高频主力但 description 偏胖：保留并精简 frontmatter 描述至 60 tokens 以内',
          hot: () => '高频核心 Skill：保持启用',
          warm_bloated: () => '低频使用且描述偏胖：建议精简描述或移入项目级目录按需加载',
          warm: () => '低频备用：可保留或按项目按需启用',
        },
      },
    };

    const state = {
      lang: report.defaultLang === 'zh' ? 'zh' : 'en',
      filter: 'all',
      scopeFilter: 'all',
      ignoreTarget: '.claudeignore',
      search: '',
      shell: navigator.platform.toLowerCase().includes('win') ? 'powershell' : 'bash',
      cmdMode: 'archive',
      busyKey: null,
      archivedByOrigDir: new Map(),
      disabledSkills: Array.isArray(report.disabledSkills) ? [...report.disabledSkills] : [],
      selectedDirs: new Set(
        report.skills.filter(s => s.category === 'zombie').map(s => s.dirPath)
      ),
      selectedIgnores: new Set(
        (report.ignoreSuggestions || []).map(i => i.pattern)
      ),
    };

    let toastTimer = null;
    function showToast(msg, isErr = false) {
      const el = document.getElementById('xray-toast');
      if (!el) return;
      el.textContent = msg;
      el.className = 'toast show' + (isErr ? ' err' : '');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.className = 'toast'; }, 3400);
    }

    function getBaseName(p) {
      return String(p || '').replace(/[\\\\/]+$/, '').split(/[\\\\/]/).pop() || '';
    }

    function getParentDir(p) {
      const clean = String(p || '').replace(/[\\\\/]+$/, '');
      const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\\\'));
      return idx > 0 ? clean.slice(0, idx) : '.';
    }

    function buildSingleArchiveCommand(sk) {
      const isGlobal = sk.scope === 'global';
      if (state.shell === 'powershell') {
        const dest = isGlobal
          ? '(Join-Path $HOME ".agents\\\\_disabled_skills")'
          : '"' + (sk.projectRoot || '.').replace(/[\\\\/]+$/, '').replace(/"/g, '\\"') + '\\\\.agents\\\\_disabled_skills"';
        return 'New-Item -ItemType Directory -Force -Path ' + dest + ' | Out-Null; Move-Item -Path "' + sk.dirPath.replace(/"/g, '\\"') + '" -Destination ' + dest + ' -Force';
      }
      const dest = isGlobal
        ? '~/.agents/_disabled_skills'
        : '"' + (sk.projectRoot || '.').replace(/[\\\\/]+$/, '').replace(/"/g, '\\"') + '/.agents/_disabled_skills"';
      return 'mkdir -p ' + dest + ' && mv "' + sk.dirPath.replace(/"/g, '\\"') + '" ' + dest + '/';
    }

    function buildSingleRestoreCommand(entry) {
      const origParent = getParentDir(entry.originalDir);
      if (state.shell === 'powershell') {
        return 'New-Item -ItemType Directory -Force -Path "' + origParent.replace(/"/g, '\\"') + '" | Out-Null; Move-Item -Path "' + entry.archivedDir.replace(/"/g, '\\"') + '" -Destination "' + entry.originalDir.replace(/"/g, '\\"') + '"';
      }
      return 'mkdir -p "' + origParent.replace(/"/g, '\\"') + '" && mv "' + entry.archivedDir.replace(/"/g, '\\"') + '" "' + entry.originalDir.replace(/"/g, '\\"') + '"';
    }

    function fmtTok(n) {
      if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
      if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
      return String(Math.round(n));
    }

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function scoreColor(score) {
      if (score >= 80) return '#34d399';
      if (score >= 55) return '#fbbf24';
      return '#f87171';
    }

    function buildCleanupCommand(t) {
      const chosen = report.skills.filter(s => state.selectedDirs.has(s.dirPath));
      if (chosen.length === 0) {
        return t.noSelectionCmd;
      }

      if (state.cmdMode === 'restore') {
        if (state.shell === 'powershell') {
          const lines = [t.psRestoreComment];
          for (const s of chosen) {
            const folder = getBaseName(s.dirPath);
            const src = s.scope === 'global'
              ? '(Join-Path $HOME ".agents\\\\_disabled_skills\\\\' + folder.replace(/"/g, '\\"') + '")'
              : '"' + (s.projectRoot || '.').replace(/[\\\\/]+$/, '').replace(/"/g, '\\"') + '\\\\.agents\\\\_disabled_skills\\\\' + folder.replace(/"/g, '\\"') + '"';
            const parent = getParentDir(s.dirPath);
            lines.push('New-Item -ItemType Directory -Force -Path "' + parent.replace(/"/g, '\\"') + '" | Out-Null');
            lines.push('Move-Item -Path ' + src + ' -Destination "' + s.dirPath.replace(/"/g, '\\"') + '"');
          }
          return lines.join('\\n');
        } else {
          const lines = [t.bashRestoreComment];
          for (const s of chosen) {
            const folder = getBaseName(s.dirPath);
            const src = s.scope === 'global'
              ? '~/.agents/_disabled_skills/"' + folder.replace(/"/g, '\\"') + '"'
              : '"' + (s.projectRoot || '.').replace(/[\\\\/]+$/, '').replace(/"/g, '\\"') + '/.agents/_disabled_skills/' + folder.replace(/"/g, '\\"') + '"';
            const parent = getParentDir(s.dirPath);
            lines.push('mkdir -p "' + parent.replace(/"/g, '\\"') + '" && mv ' + src + ' "' + s.dirPath.replace(/"/g, '\\"') + '"');
          }
          return lines.join('\\n');
        }
      }

      const globalSkills = chosen.filter(s => s.scope === 'global');
      const projectGroups = new Map();
      for (const s of chosen.filter(s => s.scope === 'workspace')) {
        const root = s.projectRoot || '.';
        if (!projectGroups.has(root)) projectGroups.set(root, []);
        projectGroups.get(root).push(s);
      }

      if (state.shell === 'powershell') {
        const lines = [t.psComment];
        if (globalSkills.length > 0) {
          lines.push('$globalArchive = Join-Path $HOME ".agents\\\\_disabled_skills"');
          lines.push('New-Item -ItemType Directory -Force -Path $globalArchive | Out-Null');
          for (const s of globalSkills) {
            lines.push('Move-Item -Path "' + s.dirPath.replace(/"/g, '\\"') + '" -Destination $globalArchive -Force');
          }
        }
        for (const [root, items] of projectGroups.entries()) {
          const dest = root.replace(/[\\\\/]+$/, '') + '\\\\.agents\\\\_disabled_skills';
          lines.push('New-Item -ItemType Directory -Force -Path "' + dest.replace(/"/g, '\\"') + '" | Out-Null');
          for (const s of items) {
            lines.push('Move-Item -Path "' + s.dirPath.replace(/"/g, '\\"') + '" -Destination "' + dest.replace(/"/g, '\\"') + '" -Force');
          }
        }
        return lines.join('\\n');
      } else {
        const lines = [t.bashComment];
        if (globalSkills.length > 0) {
          lines.push('mkdir -p ~/.agents/_disabled_skills');
          for (const s of globalSkills) {
            lines.push('mv "' + s.dirPath.replace(/"/g, '\\"') + '" ~/.agents/_disabled_skills/');
          }
        }
        for (const [root, items] of projectGroups.entries()) {
          const dest = root.replace(/[\\\\/]+$/, '') + '/.agents/_disabled_skills';
          lines.push('mkdir -p "' + dest.replace(/"/g, '\\"') + '"');
          for (const s of items) {
            lines.push('mv "' + s.dirPath.replace(/"/g, '\\"') + '" "' + dest.replace(/"/g, '\\"') + '/"');
          }
        }
        return lines.join('\\n');
      }
    }

    function buildIgnoreContent(t) {
      const list = (report.ignoreSuggestions || []).filter(i => state.selectedIgnores.has(i.pattern));
      const lines = [t.ignoreHeader(state.ignoreTarget), ''];
      for (const item of list) {
        const note = item.observedTokens
          ? '  # ' + fmtTok(item.observedTokens) + ' compound tok observed'
          : '';
        lines.push(item.pattern + note);
      }
      return lines.join('\\n');
    }

    function exportShareCard(t) {
      const s = report.summary;
      const w = 1200, h = 630;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      // Dark gradient background
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#090d16');
      bg.addColorStop(0.55, '#101828');
      bg.addColorStop(1, '#0b1120');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle glow circles
      const glow = ctx.createRadialGradient(210, 315, 20, 210, 315, 280);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Outer rounded border
      ctx.strokeStyle = '#253047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(28, 28, w - 56, h - 56, 24);
      ctx.stroke();

      // Brand header
      const logoGrad = ctx.createLinearGradient(64, 62, 118, 116);
      logoGrad.addColorStop(0, '#0ea5e9');
      logoGrad.addColorStop(1, '#6366f1');
      ctx.fillStyle = logoGrad;
      ctx.beginPath();
      ctx.roundRect(64, 62, 54, 54, 14);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 22px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('XR', 91, 97);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('Session X-Ray', 136, 90);
      ctx.fillStyle = '#8b9bb4';
      ctx.font = '400 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(t.cardSubtitle, 136, 118);

      // Right-top pill
      ctx.fillStyle = '#181f2e';
      ctx.strokeStyle = '#253047';
      ctx.beginPath();
      ctx.roundRect(w - 310, 68, 246, 38, 19);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 15px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(s.totalSessions + ' Sessions · ' + s.totalTurns + ' Turns', w - 187, 92);

      // Health Gauge (left)
      const cx = 220, cy = 335, r = 104;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 20;
      ctx.stroke();

      const sCol = scoreColor(s.healthScore);
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2) * (s.healthScore / 100));
      ctx.strokeStyle = sCol;
      ctx.lineWidth = 20;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.fillStyle = sCol;
      ctx.font = '800 66px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(s.healthScore), cx, cy + 14);
      ctx.fillStyle = '#8b9bb4';
      ctx.font = '600 14px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText('HEALTH SCORE', cx, cy + 44);

      const gradeText = t.grades[s.healthGradeCode] || s.healthGrade;
      ctx.fillStyle = '#181f2e';
      ctx.strokeStyle = '#253047';
      ctx.beginPath();
      ctx.roundRect(cx - 135, 474, 270, 42, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e6edf7';
      ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(gradeText, cx, 501);

      // 3 Stat Cards on the right
      const cards = [
        {
          label: t.cardZombie,
          val: s.zombieSkills + ' / ' + s.totalSkills,
          sub: fmtTok(s.zombiePromptTokensPerTurn) + ' tok/turn burned silently',
          color: '#f87171',
        },
        {
          label: t.cardWaste,
          val: fmtTok(s.zombieMonthlyWastedTokens),
          sub: 'Last ' + report.daysAnalyzed + ' days from unused skills',
          color: '#fbbf24',
        },
        {
          label: t.cardBloat,
          val: fmtTok(s.topOffenderCompoundTokens),
          sub: 'Oversized tool outputs re-billed across turns',
          color: '#a78bfa',
        },
      ];

      cards.forEach((c, idx) => {
        const y = 175 + idx * 116;
        ctx.fillStyle = '#121722';
        ctx.strokeStyle = '#253047';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(410, y, 726, 98, 14);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#8b9bb4';
        ctx.font = '700 14px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(c.label, 440, y + 34);

        ctx.fillStyle = '#64748b';
        ctx.font = '400 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillText(c.sub, 440, y + 70);

        ctx.textAlign = 'right';
        ctx.fillStyle = c.color;
        ctx.font = '800 38px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(c.val, 1106, y + 62);
      });

      // Footer CTA
      ctx.textAlign = 'left';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 18px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(t.cardCta, 410, 566);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748b';
      ctx.font = '500 15px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText('100% Local · Zero Telemetry', 1136, 566);

      const link = document.createElement('a');
      link.download = 'session-xray-card.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    }

    function render() {
      const t = I18N[state.lang];
      const s = report.summary;
      document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';

      const radius = 56;
      const circumference = 2 * Math.PI * radius;
      const offset = circumference * (1 - s.healthScore / 100);
      const sColor = scoreColor(s.healthScore);
      const gradeText = t.grades[s.healthGradeCode] || s.healthGrade;

      const globalCount = report.skills.filter(sk => sk.scope === 'global').length;
      const projectCount = report.skills.filter(sk => sk.scope === 'workspace').length;

      const filteredSkills = report.skills.filter(sk => {
        if (state.scopeFilter === 'global' && sk.scope !== 'global') return false;
        if (state.scopeFilter === 'workspace' && sk.scope !== 'workspace') return false;
        if (state.filter === 'zombie' && sk.category !== 'zombie') return false;
        if (state.filter === 'bloated' && !sk.isBloatedDescription) return false;
        if (state.filter === 'unhobble' && (!sk.unhobbleWarnings || sk.unhobbleWarnings.length === 0)) return false;
        if (state.filter === 'hot' && sk.category !== 'hot') return false;
        if (state.filter === 'warm' && sk.category !== 'warm') return false;
        if (state.search) {
          const q = state.search.toLowerCase();
          return sk.name.toLowerCase().includes(q) || sk.description.toLowerCase().includes(q) || sk.source.toLowerCase().includes(q);
        }
        return true;
      });

      const selectedSkills = report.skills.filter(sk => state.selectedDirs.has(sk.dirPath));
      const savedPerTurn = selectedSkills.reduce((a, b) => a + b.promptTokens, 0);
      const savedPeriod = savedPerTurn * s.totalTurns;
      const maxPromptTok = Math.max(100, ...report.skills.map(sk => sk.promptTokens));
      const maxCompound = Math.max(1, ...report.topOffenders.map(o => o.compoundTokens));

      const app = document.getElementById('app');
      app.innerHTML = \`
        <header>
          <div class="brand">
            <div class="logo">XR</div>
            <div>
              <h1>Session X-Ray</h1>
              <div class="subtitle">\${esc(t.subtitle)}</div>
            </div>
          </div>
          <div class="meta-badges">
            \${report.isDemo ? '<span class="pill demo">DEMO DATA</span>' : ''}
            \${LIVE.enabled && !report.isDemo ? '<span class="pill live">' + esc(t.liveBadge) + '</span>' : ''}
            <span class="pill">\${esc(t.lastDays(report.daysAnalyzed))}</span>
            <span class="pill">Agents: \${esc(report.agentsDetected.join(', ') || 'None')}</span>
            <div class="lang-switch" role="group" aria-label="Language switch">
              <button class="lang-btn \${state.lang === 'en' ? 'active' : ''}" data-lang="en">EN</button>
              <button class="lang-btn \${state.lang === 'zh' ? 'active' : ''}" data-lang="zh">中文</button>
            </div>
            <button class="share-btn" id="share-card-btn">\${esc(t.shareBtn)}</button>
          </div>
        </header>

        <section class="hero-grid">
          <div class="card score-card">
            <div class="gauge">
              <svg viewBox="0 0 136 136">
                <circle cx="68" cy="68" r="\${radius}" fill="none" stroke="#1e293b" stroke-width="11" />
                <circle cx="68" cy="68" r="\${radius}" fill="none" stroke="\${sColor}" stroke-width="11"
                  stroke-linecap="round" stroke-dasharray="\${circumference}" stroke-dashoffset="\${offset}" />
              </svg>
              <div class="gauge-val">
                <span class="gauge-num" style="color:\${sColor}">\${s.healthScore}</span>
                <span class="gauge-sub">HEALTH SCORE</span>
              </div>
            </div>
            <div class="grade-label">\${esc(gradeText)}</div>
            <div class="subtitle">\${s.totalSessions} Sessions · \${s.totalTurns} Turns</div>
          </div>

          <div class="kpi-grid">
            <div class="kpi">
              <div class="kpi-label">\${t.kpiZombieTitle}</div>
              <div class="kpi-value c-red">\${s.zombieSkills} <span style="font-size:15px;color:var(--muted)">/ \${s.totalSkills}</span></div>
              <div class="kpi-hint">\${t.kpiZombieHint(fmtTok(s.zombiePromptTokensPerTurn), fmtTok(s.skillPromptTokensPerTurn))}</div>
            </div>

            <div class="kpi">
              <div class="kpi-label">\${t.kpiWasteTitle}</div>
              <div class="kpi-value c-yellow">\${fmtTok(s.zombieMonthlyWastedTokens)}</div>
              <div class="kpi-hint">\${esc(t.kpiWasteHint(report.daysAnalyzed))}</div>
            </div>

            <div class="kpi">
              <div class="kpi-label">\${t.kpiHotTitle}</div>
              <div class="kpi-value c-green">\${s.hotSkills} <span style="font-size:15px;color:var(--muted)">\${esc(t.kpiHotUnit)}</span></div>
              <div class="kpi-hint">\${t.kpiHotHint(s.warmSkills, s.bloatedSkills)}</div>
            </div>

            <div class="kpi">
              <div class="kpi-label">\${t.kpiBloatTitle}</div>
              <div class="kpi-value c-purple">\${fmtTok(s.topOffenderCompoundTokens)}</div>
              <div class="kpi-hint">\${esc(t.kpiBloatHint(report.topOffenders.length))}</div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <div class="section-title">\${t.skillSectionTitle}</div>
            <div class="controls">
              <button class="filter-btn \${state.filter === 'all' ? 'active' : ''}" data-filter="all">\${t.filterAll} (\${report.skills.length})</button>
              <button class="filter-btn \${state.filter === 'zombie' ? 'active' : ''}" data-filter="zombie">\${t.filterZombie} (\${s.zombieSkills})</button>
              <button class="filter-btn \${state.filter === 'bloated' ? 'active' : ''}" data-filter="bloated">\${t.filterBloated} (\${s.bloatedSkills})</button>
              <button class="filter-btn \${state.filter === 'unhobble' ? 'active' : ''}" data-filter="unhobble">\${t.filterUnhobble} (\${s.unhobbleFlaggedSkills || 0})</button>
              <button class="filter-btn \${state.filter === 'hot' ? 'active' : ''}" data-filter="hot">\${t.filterHot} (\${s.hotSkills})</button>
              <button class="filter-btn \${state.filter === 'warm' ? 'active' : ''}" data-filter="warm">\${t.filterWarm} (\${s.warmSkills})</button>
              <span style="width:1px;height:18px;background:var(--border);margin:0 2px"></span>
              <button class="filter-btn \${state.scopeFilter === 'all' ? 'active' : ''}" data-scope="all">\${t.scopeAll}</button>
              <button class="filter-btn \${state.scopeFilter === 'global' ? 'active' : ''}" data-scope="global">\${t.scopeGlobal} (\${globalCount})</button>
              <button class="filter-btn \${state.scopeFilter === 'workspace' ? 'active' : ''}" data-scope="workspace">\${t.scopeProject} (\${projectCount})</button>
              <input class="search-input" id="skill-search" placeholder="\${esc(t.searchPlaceholder)}" value="\${esc(state.search)}" />
            </div>
          </div>

          \${filteredSkills.length === 0 ? '<div class="empty">' + esc(t.emptySkills) + '</div>' : \`
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style="width:36px"><input type="checkbox" id="toggle-all-zombies" /></th>
                  <th>\${esc(t.thSkill)}</th>
                  <th>\${esc(t.thScope)}</th>
                  <th>\${esc(t.thStatus)}</th>
                  <th>\${esc(t.thCalls(report.daysAnalyzed))}</th>
                  <th>\${esc(t.thPerTurn)}</th>
                  <th>\${esc(t.thWasted)}</th>
                  <th>\${esc(t.thAction)}</th>
                </tr>
              </thead>
              <tbody>
                \${filteredSkills.map(sk => {
                  const checked = state.selectedDirs.has(sk.dirPath) ? 'checked' : '';
                  const pct = Math.min(100, Math.round((sk.promptTokens / maxPromptTok) * 100));
                  const barColor = sk.category === 'zombie' ? 'var(--red)' : sk.isBloatedDescription ? 'var(--yellow)' : 'var(--green)';
                  const badgeHtml = sk.category === 'zombie'
                    ? '<span class="badge b-zombie">' + t.badgeZombie + '</span>'
                    : sk.category === 'hot'
                      ? '<span class="badge b-hot">' + t.badgeHot + '</span>'
                      : sk.category === 'bloated'
                        ? '<span class="badge b-bloated">' + t.badgeBloated + '</span>'
                        : '<span class="badge b-warm">' + t.badgeWarm + '</span>';
                  const recFn = t.recs[sk.recommendationCode];
                  const recText = recFn ? recFn(report.daysAnalyzed) : sk.recommendation;
                  const archivedEntry = state.archivedByOrigDir.get(sk.dirPath);
                  const isArchived = Boolean(archivedEntry);
                  const isBusy = state.busyKey === sk.dirPath || (archivedEntry && state.busyKey === archivedEntry.archivedDir);
                  return \`
                    <tr class="\${isArchived ? 'row-archived' : ''}">
                      <td><input type="checkbox" class="skill-cb" data-dir="\${esc(sk.dirPath)}" \${checked} \${isArchived ? 'disabled' : ''} /></td>
                      <td>
                        <div class="skill-name">\${esc(sk.name)} \${isArchived ? '<span class="badge b-archived" style="margin-left:6px">' + esc(t.badgeArchived) + '</span>' : (sk.isBloatedDescription && sk.category === 'zombie' ? '<span class="badge b-bloated" style="margin-left:6px">' + esc(t.badgeBloatedTag) + '</span>' : '')}</div>
                        <div class="skill-path">\${esc(sk.source)}</div>
                        <div class="skill-desc">\${esc(sk.description.slice(0, 120))}\${sk.description.length > 120 ? '...' : ''}</div>
                        \${sk.unhobbleWarnings && sk.unhobbleWarnings.length > 0 ? '<div class="lint-row">' + sk.unhobbleWarnings.map(w => '<span class="badge b-lint">' + esc((t.unhobbleLabels[w.code] || (() => w.code))(w.count)) + '</span>').join('') + '</div>' : ''}
                      </td>
                      <td>\${sk.scope === 'global' ? '<span class="badge b-global">' + esc(t.badgeGlobal) + '</span>' : '<span class="badge b-project">' + esc(t.badgeProject(sk.projectName)) + '</span>'}</td>
                      <td>\${isArchived ? '<span class="badge b-archived">' + esc(t.badgeArchived) + '</span>' : badgeHtml}</td>
                      <td class="mono nowrap">\${esc(t.callsUnit(sk.hitCount))}<div class="skill-path nowrap">\${sk.lastUsedAt ? new Date(sk.lastUsedAt).toLocaleDateString() : esc(t.neverUsed)}</div></td>
                      <td class="mono">
                        \${sk.promptTokens} tok
                        <div class="bar-track"><div class="bar-fill" style="width:\${pct}%;background:\${barColor}"></div></div>
                      </td>
                      <td class="mono \${sk.wastedTokens > 0 ? 'c-red' : ''}">\${sk.wastedTokens > 0 ? fmtTok(sk.wastedTokens) : '-'}</td>
                      <td style="font-size:12px;color:var(--muted);max-width:260px">
                        <div class="row-actions">
                          \${!report.isDemo ? (isArchived
                            ? '<button class="row-btn row-btn-restore" data-restore-dir="' + esc(archivedEntry.archivedDir) + '" data-skill-name="' + esc(sk.name) + '"' + (isBusy ? ' disabled' : '') + '>' + esc(isBusy ? t.btnWorking : t.btnRestore) + '</button>'
                            : '<button class="row-btn row-btn-hide" data-hide-dir="' + esc(sk.dirPath) + '" data-skill-name="' + esc(sk.name) + '"' + (isBusy ? ' disabled' : '') + '>' + esc(isBusy ? t.btnWorking : t.btnHide) + '</button>') : ''}
                          <span>\${esc(recText)}</span>
                        </div>
                      </td>
                    </tr>
                  \`;
                }).join('')}
              </tbody>
            </table>
          </div>\`}

          <div class="cleanup-box">
            <div class="cleanup-top">
              <div class="cleanup-stats">
                <span>\${t.selectedCount(selectedSkills.length)}</span>
                <span>\${t.savePerTurn(fmtTok(savedPerTurn))}</span>
                <span>\${t.savePeriod(fmtTok(savedPeriod))}</span>
              </div>
              <div class="shell-tabs">
                <button class="filter-btn \${state.cmdMode === 'archive' ? 'active' : ''}" data-cmd-mode="archive">\${esc(t.cmdModeArchive)}</button>
                <button class="filter-btn \${state.cmdMode === 'restore' ? 'active' : ''}" data-cmd-mode="restore">\${esc(t.cmdModeRestore)}</button>
                <span style="width:1px;height:18px;background:var(--border);margin:0 2px"></span>
                <button class="filter-btn \${state.shell === 'powershell' ? 'active' : ''}" data-shell="powershell">PowerShell (Windows)</button>
                <button class="filter-btn \${state.shell === 'bash' ? 'active' : ''}" data-shell="bash">Bash / Zsh (macOS/Linux)</button>
                \${LIVE.enabled && !report.isDemo && selectedSkills.length > 0 ? '<button class="exec-btn" id="exec-archive-btn"' + (state.busyKey === '__batch__' ? ' disabled' : '') + '>' + esc(state.busyKey === '__batch__' ? t.btnWorking : t.execArchiveBtn(selectedSkills.length)) + '</button>' : ''}
                <button class="copy-btn" id="copy-cmd-btn">\${esc(state.cmdMode === 'restore' ? t.copyRestoreBtn : t.copyBtn)}</button>
              </div>
            </div>
            <pre class="cmd-pre" id="cleanup-cmd">\${esc(buildCleanupCommand(t))}</pre>
          </div>
        </section>

        \${state.disabledSkills.length > 0 ? \`
        <section class="card">
          <div class="section-head">
            <div>
              <div class="section-title">\${esc(t.vaultTitle)} (\${state.disabledSkills.length})</div>
              <div class="subtitle">\${esc(t.vaultSub)}</div>
            </div>
            \${LIVE.enabled && !report.isDemo ? '<button class="row-btn row-btn-restore" id="restore-all-btn"' + (state.busyKey === '__restore_all__' ? ' disabled' : '') + '>' + esc(state.busyKey === '__restore_all__' ? t.btnWorking : t.execRestoreAllBtn(state.disabledSkills.length)) + '</button>' : ''}
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>\${esc(t.thSkill)}</th>
                  <th>\${esc(t.thScope)}</th>
                  <th>\${esc(t.vaultOriginalPath)}</th>
                  <th>\${esc(t.vaultSavedTok)}</th>
                  <th>\${esc(t.thAction)}</th>
                </tr>
              </thead>
              <tbody>
                \${state.disabledSkills.map(d => {
                  const busy = state.busyKey === d.archivedDir;
                  return \`
                    <tr>
                      <td>
                        <div class="skill-name">\${esc(d.name)}</div>
                        <div class="skill-desc">\${esc((d.description || '').slice(0, 100))}\${(d.description || '').length > 100 ? '...' : ''}</div>
                      </td>
                      <td>\${d.scope === 'global' ? '<span class="badge b-global">' + esc(t.badgeGlobal) + '</span>' : '<span class="badge b-project">' + esc(t.badgeProject(d.projectName)) + '</span>'}</td>
                      <td class="mono" style="font-size:11px;color:var(--muted);word-break:break-all">\${esc(d.originalDir)}</td>
                      <td class="mono c-green">\${d.promptTokens > 0 ? '-' + d.promptTokens + ' tok' : '-'}</td>
                      <td>
                        <button class="row-btn row-btn-restore" data-restore-dir="\${esc(d.archivedDir)}" data-skill-name="\${esc(d.name)}" \${busy ? 'disabled' : ''}>\${esc(busy ? t.btnWorking : t.btnRestore)}</button>
                      </td>
                    </tr>
                  \`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>\` : ''}

        <section class="card">
          <div class="section-head">
            <div class="section-title">\${t.offenderTitle}</div>
            <span class="subtitle">\${esc(t.offenderSub)}</span>
          </div>
          \${report.topOffenders.length === 0 ? '<div class="empty">' + esc(t.emptyOffenders) + '</div>' :
            report.topOffenders.map(o => {
              const pct = Math.max(4, Math.round((o.compoundTokens / maxCompound) * 100));
              return \`
                <div class="offender-item">
                  <div>
                    <div class="skill-name">\${esc(o.toolName)}</div>
                    <div class="skill-path">\${esc(o.agent)}\${o.project ? ' · ' + esc(o.project) : ''}</div>
                  </div>
                  <div>
                    <div class="mono" style="font-size:12px;color:var(--muted);word-break:break-all">\${esc(o.inputPreview)}</div>
                    <div class="offender-bar-wrap"><div class="offender-bar" style="width:\${pct}%"></div></div>
                  </div>
                  <div style="text-align:right" class="mono">
                    <div class="c-red" style="font-weight:700">\${fmtTok(o.compoundTokens)} tok</div>
                    <div class="skill-path">\${fmtTok(o.outputTokens)} \${esc(t.turnsSuffix(o.remainingTurns))}</div>
                  </div>
                </div>
              \`;
            }).join('')
          }
        </section>

        <section class="card">
          <div class="section-head">
            <div class="section-title">\${t.ignoreTitle}</div>
            <div class="controls">
              <button class="filter-btn \${state.ignoreTarget === '.claudeignore' ? 'active' : ''}" data-ignore-target=".claudeignore">.claudeignore</button>
              <button class="filter-btn \${state.ignoreTarget === '.agentsignore' ? 'active' : ''}" data-ignore-target=".agentsignore">.agentsignore</button>
              <button class="copy-btn" id="copy-ignore-btn">\${esc(t.ignoreCopyBtn)}</button>
            </div>
          </div>
          <div class="subtitle" style="margin-bottom:14px">\${esc(t.ignoreSub)}</div>
          <div class="ignore-grid">
            <div class="ignore-list">
              \${(report.ignoreSuggestions || []).map(item => {
                const checked = state.selectedIgnores.has(item.pattern) ? 'checked' : '';
                const tag = item.observedTokens
                  ? '<span class="badge b-zombie">' + esc(t.ignoreObserved(fmtTok(item.observedTokens))) + '</span>'
                  : '<span class="badge b-warm">' + esc(t.ignoreStandard) + '</span>';
                return \`
                  <label class="ignore-row" style="cursor:pointer">
                    <span style="display:flex;align-items:center;gap:8px">
                      <input type="checkbox" class="ignore-cb" data-pattern="\${esc(item.pattern)}" \${checked} />
                      <span class="mono" style="color:#fff;font-weight:600">\${esc(item.pattern)}</span>
                    </span>
                    \${tag}
                  </label>
                \`;
              }).join('')}
            </div>
            <pre class="cmd-pre" id="ignore-preview" style="max-height:320px">\${esc(buildIgnoreContent(t))}</pre>
          </div>
        </section>

        <section class="card">
          <div class="section-head">
            <div class="section-title">\${t.mcpTitle}</div>
            <span class="subtitle">\${esc(t.mcpSub)}</span>
          </div>
          \${report.mcps.length === 0 ? '<div class="empty">' + esc(t.emptyMcps) + '</div>' : \`
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>\${esc(t.thMcp)}</th>
                  <th>\${esc(t.thSource)}</th>
                  <th>\${esc(t.thStatus)}</th>
                  <th>\${esc(t.thCalls(report.daysAnalyzed))}</th>
                  <th>\${esc(t.thSchema)}</th>
                  <th>\${esc(t.thWasted)}</th>
                </tr>
              </thead>
              <tbody>
                \${report.mcps.map(m => \`
                  <tr>
                    <td class="skill-name">\${esc(m.name)}</td>
                    <td class="skill-path">\${esc(m.source)}</td>
                    <td>\${m.isZombie ? '<span class="badge b-zombie">' + t.badgeZombieMcp + '</span>' : '<span class="badge b-hot">' + t.badgeActiveMcp + '</span>'}</td>
                    <td class="mono">\${esc(t.callsUnit(m.hitCount))}</td>
                    <td class="mono">~\${fmtTok(m.estimatedSchemaTokens)} tok</td>
                    <td class="mono \${m.wastedTokens > 0 ? 'c-red' : ''}">\${m.wastedTokens > 0 ? fmtTok(m.wastedTokens) : '-'}</td>
                  </tr>
                \`).join('')}
              </tbody>
            </table>
          </div>\`}
        </section>

        <footer>\${t.footer}</footer>
      \`;

      // Bind interactive handlers
      document.querySelectorAll('[data-lang]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.lang = btn.dataset.lang;
          render();
        });
      });

      document.querySelectorAll('[data-filter]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.filter = btn.dataset.filter;
          render();
        });
      });

      document.querySelectorAll('[data-scope]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.scopeFilter = btn.dataset.scope;
          render();
        });
      });

      document.querySelectorAll('[data-shell]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.shell = btn.dataset.shell;
          render();
        });
      });

      document.querySelectorAll('[data-cmd-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.cmdMode = btn.dataset.cmdMode;
          render();
        });
      });

      async function apiPost(endpoint, payload) {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Xray-Token': LIVE.token,
          },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || ('HTTP ' + res.status));
        }
        return data;
      }

      document.querySelectorAll('[data-hide-dir]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const dirPath = btn.dataset.hideDir;
          const skillName = btn.dataset.skillName || getBaseName(dirPath);
          const sk = report.skills.find(s => s.dirPath === dirPath);
          if (!sk) return;

          if (!LIVE.enabled) {
            const cmd = buildSingleArchiveCommand(sk);
            try { await navigator.clipboard.writeText(cmd); } catch {}
            showToast(t.toastCopiedHide(skillName));
            return;
          }

          state.busyKey = dirPath;
          render();
          try {
            const data = await apiPost('/api/skills/archive', { dirPath });
            state.archivedByOrigDir.set(dirPath, data.entry);
            state.disabledSkills = [
              data.entry,
              ...state.disabledSkills.filter(d => d.archivedDir !== data.entry.archivedDir),
            ];
            state.selectedDirs.delete(dirPath);
            showToast(t.toastArchived(skillName));
          } catch (err) {
            showToast(t.toastError(err.message || String(err)), true);
          } finally {
            state.busyKey = null;
            render();
          }
        });
      });

      document.querySelectorAll('[data-restore-dir]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const archivedDir = btn.dataset.restoreDir;
          const skillName = btn.dataset.skillName || getBaseName(archivedDir);
          const entry = state.disabledSkills.find(d => d.archivedDir === archivedDir);

          if (!LIVE.enabled) {
            const cmd = entry ? buildSingleRestoreCommand(entry) : ('npx -y agents-xray restore "' + skillName + '"');
            try { await navigator.clipboard.writeText(cmd); } catch {}
            showToast(t.toastCopiedRestore(skillName));
            return;
          }

          state.busyKey = archivedDir;
          render();
          try {
            const data = await apiPost('/api/skills/restore', { archivedDir });
            state.disabledSkills = state.disabledSkills.filter(d => d.archivedDir !== archivedDir);
            for (const [origDir, rec] of state.archivedByOrigDir.entries()) {
              if (rec.archivedDir === archivedDir || origDir === data.restoredDir) {
                state.archivedByOrigDir.delete(origDir);
              }
            }
            showToast(t.toastRestored(skillName));
          } catch (err) {
            showToast(t.toastError(err.message || String(err)), true);
          } finally {
            state.busyKey = null;
            render();
          }
        });
      });

      const execArchiveBtn = document.getElementById('exec-archive-btn');
      if (execArchiveBtn) {
        execArchiveBtn.addEventListener('click', async () => {
          const targets = report.skills
            .filter(sk => state.selectedDirs.has(sk.dirPath) && !state.archivedByOrigDir.has(sk.dirPath))
            .map(sk => sk.dirPath);
          if (targets.length === 0) return;
          state.busyKey = '__batch__';
          render();
          try {
            const data = await apiPost('/api/skills/archive-batch', { dirPaths: targets });
            for (const entry of data.archived || []) {
              state.archivedByOrigDir.set(entry.originalDir, entry);
              state.disabledSkills = [
                entry,
                ...state.disabledSkills.filter(d => d.archivedDir !== entry.archivedDir),
              ];
              state.selectedDirs.delete(entry.originalDir);
            }
            showToast(t.toastBatchArchived((data.archived || []).length));
          } catch (err) {
            showToast(t.toastError(err.message || String(err)), true);
          } finally {
            state.busyKey = null;
            render();
          }
        });
      }

      const restoreAllBtn = document.getElementById('restore-all-btn');
      if (restoreAllBtn) {
        restoreAllBtn.addEventListener('click', async () => {
          if (state.disabledSkills.length === 0) return;
          state.busyKey = '__restore_all__';
          render();
          try {
            const data = await apiPost('/api/skills/restore-all', {});
            state.disabledSkills = [];
            state.archivedByOrigDir.clear();
            showToast(t.toastBatchRestored((data.restored || []).length));
          } catch (err) {
            showToast(t.toastError(err.message || String(err)), true);
          } finally {
            state.busyKey = null;
            render();
          }
        });
      }

      const searchEl = document.getElementById('skill-search');
      if (searchEl) {
        searchEl.addEventListener('input', (e) => {
          state.search = e.target.value;
          render();
          const refreshed = document.getElementById('skill-search');
          if (refreshed) {
            refreshed.focus();
            refreshed.setSelectionRange(state.search.length, state.search.length);
          }
        });
      }

      document.querySelectorAll('.skill-cb').forEach(cb => {
        cb.addEventListener('change', (e) => {
          const dir = e.target.dataset.dir;
          if (e.target.checked) state.selectedDirs.add(dir);
          else state.selectedDirs.delete(dir);
          render();
        });
      });

      const toggleAll = document.getElementById('toggle-all-zombies');
      if (toggleAll) {
        const zombies = report.skills.filter(sk => sk.category === 'zombie');
        const allChecked = zombies.length > 0 && zombies.every(z => state.selectedDirs.has(z.dirPath));
        toggleAll.checked = allChecked;
        toggleAll.addEventListener('change', (e) => {
          for (const z of zombies) {
            if (e.target.checked) state.selectedDirs.add(z.dirPath);
            else state.selectedDirs.delete(z.dirPath);
          }
          render();
        });
      }

      const copyBtn = document.getElementById('copy-cmd-btn');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          const text = document.getElementById('cleanup-cmd').textContent;
          try {
            await navigator.clipboard.writeText(text);
            copyBtn.textContent = t.copiedBtn;
            setTimeout(() => { copyBtn.textContent = t.copyBtn; }, 1800);
          } catch {
            copyBtn.textContent = t.copyFallback;
          }
        });
      }

      const shareBtn = document.getElementById('share-card-btn');
      if (shareBtn) {
        shareBtn.addEventListener('click', () => {
          exportShareCard(t);
          shareBtn.textContent = t.shareDone;
          setTimeout(() => { shareBtn.textContent = t.shareBtn; }, 1800);
        });
      }

      document.querySelectorAll('[data-ignore-target]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.ignoreTarget = btn.dataset.ignoreTarget;
          render();
        });
      });

      document.querySelectorAll('.ignore-cb').forEach(cb => {
        cb.addEventListener('change', (e) => {
          const pat = e.target.dataset.pattern;
          if (e.target.checked) state.selectedIgnores.add(pat);
          else state.selectedIgnores.delete(pat);
          render();
        });
      });

      const copyIgnoreBtn = document.getElementById('copy-ignore-btn');
      if (copyIgnoreBtn) {
        copyIgnoreBtn.addEventListener('click', async () => {
          const text = document.getElementById('ignore-preview').textContent;
          try {
            await navigator.clipboard.writeText(text);
            copyIgnoreBtn.textContent = t.copiedBtn;
            setTimeout(() => { copyIgnoreBtn.textContent = t.ignoreCopyBtn; }, 1800);
          } catch {
            copyIgnoreBtn.textContent = t.copyFallback;
          }
        });
      }
    }

    render();
  </script>
</body>
</html>`;
}
