export type SkillCategory = 'hot' | 'warm' | 'zombie' | 'bloated';
export type ReportLang = 'en' | 'zh';
export type UnhobbleWarningCode =
  | 'shouting_directives'
  | 'legacy_thinking_tags'
  | 'forced_recheck'
  | 'oversized_body';

export interface UnhobbleWarning {
  code: UnhobbleWarningCode;
  count?: number;
}
export type RecommendationCode =
  | 'zombie_bloated'
  | 'zombie'
  | 'hot_bloated'
  | 'hot'
  | 'warm_bloated'
  | 'warm';
export type HealthGradeCode = 'S' | 'A' | 'B' | 'C' | 'D';

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  path: string;
  dirPath: string;
  source: string;
  scope: 'global' | 'workspace';
  /** Project root directory for workspace-scoped skills (undefined for global skills) */
  projectRoot?: string;
  /** Project folder name for workspace-scoped skills */
  projectName?: string;
  /** Estimated tokens injected into the system prompt every turn (name + description + path overhead) */
  promptTokens: number;
  /** Total tokens of the full SKILL.md body when loaded */
  fullTokens: number;
  /** Outdated prompt anti-patterns detected in SKILL.md (Anthropic "Unhobbling" heuristics) */
  unhobbleWarnings: UnhobbleWarning[];
  /** File modification time (ISO string) */
  installedAt: string;
}

export interface SkillAudit extends SkillInfo {
  hitCount: number;
  lastUsedAt: string | null;
  category: SkillCategory;
  isBloatedDescription: boolean;
  /** Estimated wasted input tokens across analyzed turns (for zombie/unused skills) */
  wastedTokens: number;
  recommendationCode: RecommendationCode;
  recommendation: string;
}

export interface McpServerInfo {
  name: string;
  source: string;
  configPath: string;
  command?: string;
  /** Estimated schema tokens per turn (conservative heuristic if live tool count unknown) */
  estimatedSchemaTokens: number;
  toolCount?: number;
}

export interface McpAudit extends McpServerInfo {
  hitCount: number;
  lastUsedAt: string | null;
  isZombie: boolean;
  wastedTokens: number;
}

export interface ToolCallRecord {
  toolName: string;
  mcpServer?: string;
  skillTriggered?: string;
  inputPreview: string;
  outputChars: number;
  outputTokens: number;
  turnIndex: number;
  timestamp: string;
  /** Remaining turns in the session where this output stayed in context */
  remainingTurns: number;
  /** Compound input tokens billed because this output lingered in context */
  compoundTokens: number;
}

export interface SessionRecord {
  id: string;
  agent: string;
  project?: string;
  startedAt: string;
  endedAt: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  toolCalls: ToolCallRecord[];
  skillsTriggered: string[];
  mcpsTriggered: string[];
  sourceFile: string;
}

export interface ContextOffender {
  sessionId: string;
  agent: string;
  project?: string;
  toolName: string;
  inputPreview: string;
  outputTokens: number;
  remainingTurns: number;
  compoundTokens: number;
  timestamp: string;
}

export interface IgnoreSuggestion {
  pattern: string;
  reasonCode: 'observed_bloat' | 'standard_lockfile' | 'build_artifact' | 'verbose_logs';
  observedTokens?: number;
  sourceTool?: string;
}

export interface XraySummary {
  healthScore: number;
  healthGradeCode: HealthGradeCode;
  healthGrade: string;
  totalSessions: number;
  totalTurns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalSkills: number;
  hotSkills: number;
  warmSkills: number;
  zombieSkills: number;
  bloatedSkills: number;
  unhobbleFlaggedSkills: number;
  /** Total tokens injected into system prompt on EVERY turn by all installed skills */
  skillPromptTokensPerTurn: number;
  /** Tokens injected every turn by zombie (0-use) skills alone */
  zombiePromptTokensPerTurn: number;
  /** Estimated total wasted tokens from zombie skills over the analyzed period */
  zombieMonthlyWastedTokens: number;
  totalMcps: number;
  zombieMcps: number;
  mcpWastedTokens: number;
  topOffenderCompoundTokens: number;
}

export interface DisabledSkillEntry {
  name: string;
  description: string;
  originalDir: string;
  archivedDir: string;
  archiveRoot: string;
  scope: 'global' | 'workspace';
  projectRoot?: string;
  projectName?: string;
  archivedAt: string;
  promptTokens: number;
}

export interface XrayReport {
  generatedAt: string;
  daysAnalyzed: number;
  defaultLang: ReportLang;
  workspacePath: string;
  isDemo: boolean;
  agentsDetected: string[];
  summary: XraySummary;
  skills: SkillAudit[];
  disabledSkills?: DisabledSkillEntry[];
  mcps: McpAudit[];
  topOffenders: ContextOffender[];
  ignoreSuggestions: IgnoreSuggestion[];
  sessions: Array<{
    id: string;
    agent: string;
    project?: string;
    startedAt: string;
    turns: number;
    inputTokens: number;
    outputTokens: number;
    toolCallCount: number;
    skillsTriggered: string[];
  }>;
}
