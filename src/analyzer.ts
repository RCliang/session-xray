import path from 'node:path';
import type {
  ContextOffender,
  HealthGradeCode,
  IgnoreSuggestion,
  McpAudit,
  McpServerInfo,
  RecommendationCode,
  ReportLang,
  SessionRecord,
  SkillAudit,
  SkillCategory,
  SkillInfo,
  XrayReport,
} from './types.js';

const BLOATED_PROMPT_TOKEN_THRESHOLD = 140;

export interface AnalyzeInput {
  days: number;
  lang?: ReportLang;
  workspacePath: string;
  isDemo: boolean;
  agentsDetected: string[];
  skills: SkillInfo[];
  mcps: McpServerInfo[];
  sessions: SessionRecord[];
}

export function analyzeXray(input: AnalyzeInput): XrayReport {
  const { days, workspacePath, isDemo, agentsDetected, skills, mcps, sessions } = input;
  const defaultLang: ReportLang = input.lang === 'zh' ? 'zh' : 'en';

  const totalSessions = sessions.length;
  const totalTurns = sessions.reduce((acc, s) => acc + s.turns, 0);
  // If user has 0 sessions detected, use a realistic baseline (e.g. 200 turns/month) for projection?
  // Better: keep actual turns for exact stats, and note 0 if no sessions found.
  const effectiveTurnsForWaste = totalTurns;

  const totalInputTokens = sessions.reduce((acc, s) => acc + s.inputTokens, 0);
  const totalOutputTokens = sessions.reduce((acc, s) => acc + s.outputTokens, 0);

  // Aggregate skill hits
  const skillHits = new Map<string, { count: number; lastUsedAt: string }>();
  const mcpHits = new Map<string, { count: number; lastUsedAt: string }>();

  for (const session of sessions) {
    for (const rawSkill of session.skillsTriggered) {
      const key = rawSkill.toLowerCase();
      const prev = skillHits.get(key);
      if (!prev) {
        skillHits.set(key, { count: 1, lastUsedAt: session.endedAt });
      } else {
        prev.count += 1;
        if (Date.parse(session.endedAt) > Date.parse(prev.lastUsedAt)) {
          prev.lastUsedAt = session.endedAt;
        }
      }
    }

    for (const rawMcp of session.mcpsTriggered) {
      const key = rawMcp.toLowerCase();
      const prev = mcpHits.get(key);
      if (!prev) {
        mcpHits.set(key, { count: 1, lastUsedAt: session.endedAt });
      } else {
        prev.count += 1;
        if (Date.parse(session.endedAt) > Date.parse(prev.lastUsedAt)) {
          prev.lastUsedAt = session.endedAt;
        }
      }
    }
  }

  // Audit each installed skill
  const auditedSkills: SkillAudit[] = skills.map((skill) => {
    const nameKey = skill.name.toLowerCase();
    const dirKey = path.basename(skill.dirPath).toLowerCase();
    const hitByName = skillHits.get(nameKey);
    const hitByDir = dirKey !== nameKey ? skillHits.get(dirKey) : undefined;

    const hitCount = (hitByName?.count || 0) + (hitByDir?.count || 0);
    const lastUsedAt = pickLatest(hitByName?.lastUsedAt, hitByDir?.lastUsedAt);
    const isBloatedDescription = skill.promptTokens >= BLOATED_PROMPT_TOKEN_THRESHOLD;

    let category: SkillCategory;
    let recommendationCode: RecommendationCode;
    let recommendation: string;

    if (hitCount === 0) {
      category = 'zombie';
      if (isBloatedDescription) {
        recommendationCode = 'zombie_bloated';
        recommendation = '0 calls & bloated description: archive immediately to reclaim prompt tokens';
      } else {
        recommendationCode = 'zombie';
        recommendation = `0 calls in ${days}d: move to _disabled_skills/ to free up context`;
      }
    } else if (hitCount >= 3) {
      category = isBloatedDescription ? 'bloated' : 'hot';
      if (isBloatedDescription) {
        recommendationCode = 'hot_bloated';
        recommendation = 'Frequently used, but description is bloated: trim frontmatter under 60 tokens';
      } else {
        recommendationCode = 'hot';
        recommendation = 'Core high-frequency skill: keep enabled';
      }
    } else {
      category = isBloatedDescription ? 'bloated' : 'warm';
      if (isBloatedDescription) {
        recommendationCode = 'warm_bloated';
        recommendation = 'Rarely used & bloated description: trim description or move to workspace-only';
      } else {
        recommendationCode = 'warm';
        recommendation = 'Low-frequency skill: keep or scope to specific workspaces';
      }
    }

    const wastedTokens = hitCount === 0 ? skill.promptTokens * effectiveTurnsForWaste : 0;

    return {
      ...skill,
      hitCount,
      lastUsedAt,
      category,
      isBloatedDescription,
      wastedTokens,
      recommendationCode,
      recommendation,
    };
  });

  // Sort skills: zombies (highest promptTokens first), then bloated, then warm, then hot
  const catOrder: Record<SkillCategory, number> = {
    zombie: 0,
    bloated: 1,
    warm: 2,
    hot: 3,
  };
  auditedSkills.sort((a, b) => {
    if (catOrder[a.category] !== catOrder[b.category]) {
      return catOrder[a.category] - catOrder[b.category];
    }
    return b.promptTokens - a.promptTokens;
  });

  // Audit MCP servers
  const auditedMcps: McpAudit[] = mcps.map((mcp) => {
    const key = mcp.name.toLowerCase();
    const hit = mcpHits.get(key);
    const hitCount = hit?.count || 0;
    const isZombie = hitCount === 0;
    const wastedTokens = isZombie ? mcp.estimatedSchemaTokens * effectiveTurnsForWaste : 0;
    return {
      ...mcp,
      hitCount,
      lastUsedAt: hit?.lastUsedAt || null,
      isZombie,
      wastedTokens,
    };
  });
  auditedMcps.sort((a, b) => Number(b.isZombie) - Number(a.isZombie) || b.wastedTokens - a.wastedTokens);

  // Collect Top Context Bloat Offenders across all sessions
  const allOffenders: ContextOffender[] = [];
  for (const session of sessions) {
    for (const tc of session.toolCalls) {
      if (tc.outputTokens >= 400) {
        allOffenders.push({
          sessionId: session.id,
          agent: session.agent,
          project: session.project,
          toolName: tc.toolName,
          inputPreview: tc.inputPreview,
          outputTokens: tc.outputTokens,
          remainingTurns: tc.remainingTurns,
          compoundTokens: tc.compoundTokens,
          timestamp: tc.timestamp,
        });
      }
    }
  }
  allOffenders.sort((a, b) => b.compoundTokens - a.compoundTokens);
  const topOffenders = allOffenders.slice(0, 15);
  const ignoreSuggestions = buildIgnoreSuggestions(topOffenders, workspacePath);

  // Summary metrics
  const hotSkills = auditedSkills.filter((s) => s.category === 'hot').length;
  const warmSkills = auditedSkills.filter((s) => s.category === 'warm').length;
  const zombieSkills = auditedSkills.filter((s) => s.category === 'zombie').length;
  const bloatedSkills = auditedSkills.filter((s) => s.isBloatedDescription).length;
  const unhobbleFlaggedSkills = auditedSkills.filter((s) => (s.unhobbleWarnings?.length || 0) > 0).length;

  const skillPromptTokensPerTurn = auditedSkills.reduce((acc, s) => acc + s.promptTokens, 0);
  const zombiePromptTokensPerTurn = auditedSkills
    .filter((s) => s.category === 'zombie')
    .reduce((acc, s) => acc + s.promptTokens, 0);
  const zombieMonthlyWastedTokens = auditedSkills.reduce((acc, s) => acc + s.wastedTokens, 0);

  const zombieMcps = auditedMcps.filter((m) => m.isZombie).length;
  const mcpWastedTokens = auditedMcps.reduce((acc, m) => acc + m.wastedTokens, 0);
  const topOffenderCompoundTokens = topOffenders.reduce((acc, o) => acc + o.compoundTokens, 0);

  // Compute Health Score (0 - 100)
  let score = 100;
  if (auditedSkills.length > 0) {
    const zombieRatio = zombieSkills / auditedSkills.length;
    score -= Math.round(zombieRatio * 40);
    score -= Math.min(12, bloatedSkills * 3);
    score -= Math.min(10, unhobbleFlaggedSkills * 2);
  }
  if (auditedMcps.length > 0) {
    const zombieMcpRatio = zombieMcps / auditedMcps.length;
    score -= Math.round(zombieMcpRatio * 18);
  }
  if (topOffenders.length > 0) {
    const worst = topOffenders[0].compoundTokens;
    if (worst > 200_000) score -= 22;
    else if (worst > 80_000) score -= 14;
    else if (worst > 30_000) score -= 7;
  }
  const healthScore = Math.max(8, Math.min(100, score));
  const healthGradeCode = getHealthGradeCode(healthScore);
  const healthGrade = getHealthGradeLabel(healthGradeCode, defaultLang);

  return {
    generatedAt: new Date().toISOString(),
    daysAnalyzed: days,
    defaultLang,
    workspacePath,
    isDemo,
    agentsDetected,
    summary: {
      healthScore,
      healthGradeCode,
      healthGrade,
      totalSessions,
      totalTurns,
      totalInputTokens,
      totalOutputTokens,
      totalSkills: auditedSkills.length,
      hotSkills,
      warmSkills,
      zombieSkills,
      bloatedSkills,
      unhobbleFlaggedSkills,
      skillPromptTokensPerTurn,
      zombiePromptTokensPerTurn,
      zombieMonthlyWastedTokens,
      totalMcps: auditedMcps.length,
      zombieMcps,
      mcpWastedTokens,
      topOffenderCompoundTokens,
    },
    skills: auditedSkills,
    mcps: auditedMcps,
    topOffenders,
    ignoreSuggestions,
    sessions: sessions.slice(0, 30).map((s) => ({
      id: s.id,
      agent: s.agent,
      project: s.project,
      startedAt: s.startedAt,
      turns: s.turns,
      inputTokens: s.inputTokens,
      outputTokens: s.outputTokens,
      toolCallCount: s.toolCalls.length,
      skillsTriggered: s.skillsTriggered,
    })),
  };
}

function getHealthGradeCode(score: number): HealthGradeCode {
  if (score >= 90) return 'S';
  if (score >= 75) return 'A';
  if (score >= 55) return 'B';
  if (score >= 35) return 'C';
  return 'D';
}

function getHealthGradeLabel(code: HealthGradeCode, lang: ReportLang): string {
  const map: Record<HealthGradeCode, { en: string; zh: string }> = {
    S: { en: 'S · Context Minimalist', zh: 'S · 极简狙击手' },
    A: { en: 'A · Tidy Workspace', zh: 'A · 整洁工程师' },
    B: { en: 'B · Mild Skill Hoarder', zh: 'B · 轻度松鼠症' },
    C: { en: 'C · Zombie Collector', zh: 'C · 重度松鼠症' },
    D: { en: 'D · Context Black Hole', zh: 'D · 上下文黑洞' },
  };
  return map[code][lang];
}

function pickLatest(a?: string, b?: string): string | null {
  if (!a && !b) return null;
  if (a && !b) return a;
  if (!a && b) return b;
  return Date.parse(a!) >= Date.parse(b!) ? a! : b!;
}

const KNOWN_BLOAT_PATTERNS: Array<{
  regex: RegExp;
  pattern: string;
  reasonCode: IgnoreSuggestion['reasonCode'];
}> = [
  { regex: /package-lock\.json/i, pattern: 'package-lock.json', reasonCode: 'observed_bloat' },
  { regex: /pnpm-lock\.yaml/i, pattern: 'pnpm-lock.yaml', reasonCode: 'observed_bloat' },
  { regex: /yarn\.lock/i, pattern: 'yarn.lock', reasonCode: 'observed_bloat' },
  { regex: /Cargo\.lock/i, pattern: 'Cargo.lock', reasonCode: 'observed_bloat' },
  { regex: /poetry\.lock/i, pattern: 'poetry.lock', reasonCode: 'observed_bloat' },
  { regex: /(?:^|["'/\s\\])dist(?:["'/\s\\]|$)/i, pattern: 'dist/', reasonCode: 'observed_bloat' },
  { regex: /(?:^|["'/\s\\])build(?:["'/\s\\]|$)/i, pattern: 'build/', reasonCode: 'observed_bloat' },
  { regex: /(?:^|["'/\s\\])\.next(?:["'/\s\\]|$)/i, pattern: '.next/', reasonCode: 'observed_bloat' },
  { regex: /(?:^|["'/\s\\])coverage(?:["'/\s\\]|$)/i, pattern: 'coverage/', reasonCode: 'observed_bloat' },
  { regex: /\.min\.(?:js|css)/i, pattern: '*.min.js', reasonCode: 'observed_bloat' },
  { regex: /\.map\b/i, pattern: '*.map', reasonCode: 'observed_bloat' },
  { regex: /\.log\b/i, pattern: '*.log', reasonCode: 'observed_bloat' },
];

/**
 * File extensions that are safe to suggest for `.claudeignore` / `.agentsignore` when observed
 * causing huge context bloat. Normal source code (.py, .ts, .go, .rs, .java, .md, etc.) is
 * intentionally excluded so we never hide real application scripts from the agent.
 */
const IGNORABLE_BLOAT_EXT_RE =
  /\.(?:lock|log|map|jsonl|ndjson|csv|tsv|parquet|sqlite|sqlite3|db|dump|sql\.gz|bak|har|snap|pdf|zip|tar|gz|7z|wasm|pb|bin|dat|min\.js|min\.css|bundle\.js|chunk\.js)$/i;

const GENERATED_FILENAME_RE =
  /(?:\.generated\.|\.g\.dart$|\.pb\.go$|_pb2\.py$|-lock\.|lock\.json$|lock\.yaml$)/i;

function normalizeObservedIgnorePath(rawPath: string, workspacePath: string): string | null {
  // Collapse JSON-escaped double backslashes and repeated slashes
  let cleaned = rawPath.replace(/\\\\/g, '/').replace(/\\/g, '/').replace(/\/+/g, '/').trim();
  cleaned = cleaned.replace(/^\.\//, '');
  if (!cleaned) return null;

  const isAbsolute = /^[a-zA-Z]:\//.test(cleaned) || cleaned.startsWith('/');
  if (isAbsolute) {
    const wsNorm = workspacePath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
    if (wsNorm && cleaned.toLowerCase().startsWith((wsNorm + '/').toLowerCase())) {
      cleaned = cleaned.slice(wsNorm.length + 1);
    } else {
      // Cross-project absolute path cannot be used directly in another repo's .claudeignore
      return null;
    }
  }

  return cleaned;
}

function buildIgnoreSuggestions(
  topOffenders: ContextOffender[],
  workspacePath: string,
): IgnoreSuggestion[] {
  const map = new Map<string, IgnoreSuggestion>();

  for (const offender of topOffenders) {
    let matchedKnown = false;
    for (const rule of KNOWN_BLOAT_PATTERNS) {
      if (rule.regex.test(offender.inputPreview)) {
        matchedKnown = true;
        const existing = map.get(rule.pattern);
        if (!existing || (existing.observedTokens || 0) < offender.compoundTokens) {
          map.set(rule.pattern, {
            pattern: rule.pattern,
            reasonCode: 'observed_bloat',
            observedTokens: offender.compoundTokens,
            sourceTool: offender.toolName,
          });
        }
      }
    }

    // Extract explicit file paths from huge Read calls ONLY for safe non-source bloat artifacts
    // inside the current workspace (never suggest real source scripts like .py / .ts / .go)
    if (!matchedKnown && /read|cat|view/i.test(offender.toolName)) {
      const pathMatch = offender.inputPreview.match(
        /"(?:file_path|path|Path)"\s*:\s*"([^"]{3,160})"/,
      );
      if (pathMatch) {
        const cleaned = normalizeObservedIgnorePath(pathMatch[1], workspacePath);
        if (cleaned && (IGNORABLE_BLOAT_EXT_RE.test(cleaned) || GENERATED_FILENAME_RE.test(cleaned))) {
          if (!map.has(cleaned)) {
            map.set(cleaned, {
              pattern: cleaned,
              reasonCode: 'observed_bloat',
              observedTokens: offender.compoundTokens,
              sourceTool: offender.toolName,
            });
          }
        }
      }
    }
  }

  // Baseline high-ROI ignore rules that prevent common context blowups
  const defaults: IgnoreSuggestion[] = [
    { pattern: 'package-lock.json', reasonCode: 'standard_lockfile' },
    { pattern: 'pnpm-lock.yaml', reasonCode: 'standard_lockfile' },
    { pattern: 'yarn.lock', reasonCode: 'standard_lockfile' },
    { pattern: 'dist/', reasonCode: 'build_artifact' },
    { pattern: 'build/', reasonCode: 'build_artifact' },
    { pattern: 'coverage/', reasonCode: 'build_artifact' },
    { pattern: '*.min.js', reasonCode: 'build_artifact' },
    { pattern: '*.log', reasonCode: 'verbose_logs' },
  ];

  for (const def of defaults) {
    if (!map.has(def.pattern)) {
      map.set(def.pattern, def);
    }
  }

  return [...map.values()].sort(
    (a, b) => (b.observedTokens || 0) - (a.observedTokens || 0),
  );
}
