import type {
  BankProject,
  Bullet,
  CalibrationConfig,
  DomainContext,
  MasterResume,
  ProjectSelectionEntry,
  SkillCategory,
} from "../types";
import type { BulletFitResult } from "../utils";
import type { LarpRunMetadata, LedgerEntry } from "./ledger";

export type Context = DomainContext;

export interface TextSegment {
  text: string;
  isBold: boolean;
}

export interface LineBudgetCheck {
  valid: boolean;
  origWidth: number;
  candWidth: number;
  origLines: number;
  candLines: number;
  maxAllowedWidth: number;
  minAllowedWidth: number;
  slackNcu: number;
  delta: number;
  origChars: number;
  candChars: number;
  origFit: BulletFitResult;
  candFit: BulletFitResult;
}

export interface WordDiffToken {
  word: string;
  changed: boolean;
}

export interface WordReframeStats {
  reframedWords: number;
  withinCap: boolean;
  tokens: WordDiffToken[];
}

export type Tier =
  | "tier_0_workflow"
  | "tier_1_framing"
  | "tier_1_5_skills_only"
  | "tier_2_banned";

export type PolicyMode = "framing" | "evidence";

export interface LarpTierClassification {
  matched: string[];
  tier_0_workflow: string[];
  tier_1_framing: string[];
  tier_1_5_skills_only: string[];
  tier_2_banned: string[];
}

export type BulletDomainContext =
  | "backend-api-db"
  | "cloud-deploy-infra"
  | "frontend-ui"
  | "systems-cpp-robotics";

export interface RewriteRuleSpec {
  find: RegExp;
  /** Supports `{kw}` expanding to `**Label**` and `{label}` expanding to `Label`, plus regex capture groups `$1`, `$2`... */
  replace: string;
  score: number;
  reason?: string;
  contexts?: Context[];
}

export interface SuffixRuleSpec {
  /** e.g. ` using {kw}` or `, tracked in {kw}` */
  suffix: string;
  score: number;
  reason?: string;
  contexts?: Context[];
  requiresVerb?: RegExp;
}

export type SkillsCategoryBucket =
  | "Languages"
  | "Frameworks & Libraries"
  | "Databases & Cloud"
  | "Developer Tools & DevOps";

export interface CatalogEntry {
  id: string;
  label: string;
  /** Compatibility alias for `label` */
  name: string;
  aliases: string[];
  weakAliases?: string[];
  tier: Tier;
  /** Compatibility alias for `tier` */
  defaultTierIfMissing: Tier;
  caseSensitive?: boolean;
  skillsCategory?: SkillsCategoryBucket;
  /** Compatibility alias for `skillsCategory` */
  targetSkillCategory?: SkillsCategoryBucket;
  alsoSkills?: boolean;
  /** Compatibility alias for `alsoSkills` */
  alsoSkillsOnly?: boolean;
  adjacentTo?: string[];
  pairsWith?: string[];
  contexts?: Context[];
  compatibleBulletContexts?: BulletDomainContext[];
  rules?: RewriteRuleSpec[];
  suffixes?: SuffixRuleSpec[];
}

export type CatalogItem = CatalogEntry;

export interface SkillSwapChange {
  categoryId: string;
  categoryName: string;
  added: string[];
  swappedOut: string[];
  origNcu: number;
  newNcu: number;
}

export interface SkillCandidateOption {
  name: string;
  tier: "tier_1_5_skills_only" | "tier_1_framing" | "custom";
  defaultSelected: boolean;
  recommendedSwap: boolean;
  targetCategoryId: string;
  targetCategoryName: string;
}

export type ViolationCode =
  | "banned_term"
  | "new_tech"
  | "missing_keyword"
  | "no_change"
  | "too_many_changes"
  | "metric_changed"
  | "overflow"
  | "line_growth";

export interface GuardrailViolation {
  code: ViolationCode;
  message: string;
}

export interface ScoreFeatures {
  rewriteNaturalness: number;
  jdImportance: number;
  minimalEdit: number;
  lineFit: number;
  domainFit: number;
  pairsWithBonus: number;
  harderToVerifyBonus: number;
  llmNaturalnessBonus?: number;
  llmNaturalnessNote?: string;
  total: number;
}

export interface BulletMutationProposal {
  bulletId: string;
  containerId: string;
  containerTitle: string;
  containerKind: "experience" | "project";
  contextCategory: BulletDomainContext;
  originalMarkup: string;
  mutatedMarkup: string;
  originalLatex: string;
  mutatedLatex: string;
  budget: LineBudgetCheck;
  wordStats: WordReframeStats;
  injectedKeywords: string[];
  reason: string;
  accepted: boolean;
  source?: "rule" | "generic" | "llm";
  violations?: GuardrailViolation[];
  scoreFeatures?: ScoreFeatures;
  totalScore?: number;
}

export interface MalleableBulletOption {
  id: string;
  styleLabel:
    | "JD Match"
    | "Default Pick"
    | "Casual & Direct"
    | "Simple Integration"
    | "Workflow & Ops"
    | "Testing & Quality"
    | string;
  markup: string;
  latex: string;
  chars: number;
  maxChars: number;
  widthNcu: number;
  fit: BulletFitResult;
  easyExplanation: string;
  isNewClaim?: boolean;
  isDefaultPick?: boolean;
  source?: "template" | "llm" | "default";
}

export interface MalleableSynthesizedBullet {
  id: string;
  targetContainerId: string;
  targetContainerTitle: string;
  targetContainerKind: "experience" | "project";
  targetTechContext: string[];
  tags?: Context[];
  markup: string;
  latex: string;
  chars: number;
  maxChars: number;
  widthNcu: number;
  fit: BulletFitResult;
  injectedKeywords: string[];
  roleContextSummary: string;
  believabilityScore: number;
  believabilityCritique: string;
  scoreFeatures?: ScoreFeatures;
  recommended: boolean;
  options: MalleableBulletOption[];
}

export interface AiVerificationPass {
  passNumber: number;
  name: string;
  status: "passed" | "refined" | "failed";
  detail: string;
}

export interface AiBelievabilityRecommendation {
  topPickId: string;
  topPickKind: "malleable-new-line" | "bullet-mutation";
  topPickTitle: string;
  believabilityScore: number;
  verdictSummary: string;
  whyMostBelievable: string;
  interviewTalkingPoint: string;
  iterationsRun: number;
  verified: boolean;
  verificationPasses: AiVerificationPass[];
  rankings: {
    id: string;
    label: string;
    containerTitle: string;
    score: number;
    scoreFeatures?: ScoreFeatures;
    verdict: "Top Pick · Most Believable" | "Highly Defensible" | "Safe & Subtle";
    rationale: string;
  }[];
}

export interface ContainerCandidate {
  id: string;
  title: string;
  kind: "experience" | "project";
  companyOrProjectName: string;
  roleOrProjectType: string;
  existingBullets: string[];
  techSignals: string[];
  roleSummary: string;
  tags: Context[];
  domain: Context;
  score: number;
}

export interface CandidateBulletSlot {
  bullet: Bullet;
  containerId: string;
  containerTitle: string;
  containerKind: "experience" | "project";
  containerStack?: string[];
  context: BulletDomainContext;
  tags: Context[];
  defensibilityBonus: number;
  origPlainLen: number;
  maxAllowedChars: number;
  charSlack: number;
}

export type KeywordDiagnosticStatus =
  | "applied"
  | "already_covered"
  | "skills_only"
  | "blocked"
  | "no_candidate"
  | "all_rejected"
  | "outcompeted"
  | "needs_confirmation";

export interface KeywordDiagnostic {
  keyword: string;
  tier: Tier | "matched";
  status: KeywordDiagnosticStatus;
  reason: string;
  weight?: number;
  rejectionCounts?: Partial<Record<ViolationCode, number>>;
  implausibleSlotsCount?: number;
}

export interface RankedProjectCaseEvaluation {
  caseId: string;
  caseName: string;
  techStack: string[];
  score: number;
  matchedKeywords: string[];
  /** Total bullet lines when all bullets in this Case are enabled. */
  fullBulletLines: number;
  /** Mandatory-only bullet lines in this Case. */
  mandatoryBulletLines: number;
  /** Total vertical line equivalents (including header + spacing) when full. */
  fullLineEquivalents: number;
  /** Mandatory-only vertical line equivalents (including header + spacing). */
  mandatoryLineEquivalents: number;
  /** Vertical points when full (excluding inter-project gap). */
  fullHeightPt: number;
  /** Vertical points when mandatory-only (excluding inter-project gap). */
  mandatoryHeightPt: number;
  /** Optional bullet count inside this Case. */
  optionalBulletCount: number;
}

export interface RankedBankProject {
  projectId: string;
  projectName: string;
  score: number;
  recommendedCaseId: string;
  rationale: string;
  matchedKeywords: string[];
  source: "llm" | "deterministic";
  cases: RankedProjectCaseEvaluation[];
}

export interface ProjectRecommendationRun {
  rankedProjects: RankedBankProject[];
  recommendedEntries: ProjectSelectionEntry[];
  budget: {
    malleableLinesReserved: number;
    freeLinesWithMalleable: number;
    freeLinesWithoutMalleable: number;
    recommendedUsedLines: number;
    exceedsOnePage: boolean;
  };
  source: "llm" | "deterministic";
}

export interface LarpAlignmentRun {
  tiers: LarpTierClassification;
  skillSwaps: SkillSwapChange[];
  updatedSkills: SkillCategory[];
  bulletProposals: BulletMutationProposal[];
  malleableBullets: MalleableSynthesizedBullet[];
  aiRecommendation: AiBelievabilityRecommendation | null;
  projectRecommendation?: ProjectRecommendationRun;
  guardrailVerifiedZeroBanned: boolean;
  diagnostics: KeywordDiagnostic[];
  ledger: LedgerEntry[];
  runMetadata: LarpRunMetadata;
  coverage?: {
    beforePercent: number;
    afterPercent: number;
    weightedBeforePercent: number;
    weightedAfterPercent: number;
    unknownTerms: string[];
  };
}

export type {
  BankProject,
  Bullet,
  CalibrationConfig,
  MasterResume,
  ProjectSelectionEntry,
  SkillCategory,
  BulletFitResult,
};
