import {
  containsToken,
  matchJobDescriptionWithResume,
  segmentJobDescription,
  TECH_DICTIONARY,
} from "../keywordMatch";
import {
  measureProjectCaseFootprint,
  measureProjectSpaceBudget,
} from "../layoutMeasure";
import {
  materializeProjectSelection,
  normalizeProjectNameKey,
} from "../projectBankModel";
import {
  DEFAULT_CALIBRATION,
  DEFAULT_RESUME_FORMAT,
  getPinnedProjectsForResume,
  isProjectSelectableForResume,
  type BankProject,
  type MasterResume,
  type ProjectBankStoreData,
  type ProjectCase,
  type ProjectSelectionEntry,
} from "../types";
import { escapeRegExp, plainText } from "../utils";
import { findCatalogEntry } from "./catalog";
import { inferDomainTags } from "./config";
import { extractWeightedJdKeywords } from "./jd";
import { PROJECT_PICKER_SYSTEM, type Completer } from "./llm";
import type {
  Context,
  ProjectRecommendationRun,
  RankedBankProject,
  RankedProjectCaseEvaluation,
} from "./types";

export interface ProjectPickerOptions {
  reservedMalleableLines?: number;
  maxProjectsToPack?: number;
}

interface BulletKeywordScore {
  bulletId: string;
  optional: boolean;
  score: number;
  matchedKeywords: string[];
}

interface JdKeyword {
  label: string;
  weight: number;
  inExperience: boolean;
  /** Spellings that count as this exact technology. */
  terms: string[];
}

/** What a Case shows a reader, split by whether trimming optional bullets can remove it. */
interface CaseSignals {
  bulletScores: BulletKeywordScore[];
  /** Keywords visible in the project name, meta, or tech stack, whichever bullets are kept. */
  headerKeywords: string[];
}

export interface PackProjectsOptions {
  maxProjects?: number;
  signalsByCaseKey?: Map<string, CaseSignals>;
  /** JD weight by keyword label. Unlisted keywords count as 1. */
  keywordWeights?: Map<string, number>;
  /** Normalized names of pinned projects already on the resume so AI Pick never duplicates them. */
  pinnedNameKeys?: Set<string>;
  /** When set, pack strictly by total wrapped bullet lines rather than estimated PDF points. */
  bulletLinesBudget?: number;
}

/**
 * Different spellings of the SAME technology. `TECH_DICTIONARY` aliases also group related but
 * distinct tools (Jest/pytest, Kafka/RabbitMQ), which must not count as a match for each other.
 */
const SAME_TECH_SPELLINGS: string[][] = [
  ["go", "golang"],
  ["c++", "cpp", "c++17", "c++20", "c++23"],
  ["c#", "csharp"],
  ["python", "python3"],
  ["typescript", "ts"],
  ["javascript", "js", "es6", "ecmascript"],
  ["rust", "rustlang"],
  ["html", "html5"],
  ["css", "css3"],
  ["bash", "shell", "shell scripting"],
  ["react", "react.js", "reactjs"],
  ["next.js", "nextjs"],
  ["node.js", "nodejs", "node"],
  ["vue.js", "vue", "vuejs"],
  ["express", "express.js", "expressjs"],
  ["angular", "angularjs"],
  ["tailwind css", "tailwind", "tailwindcss"],
  [".net", "asp.net", ".net core", "dotnet"],
  ["ruby on rails", "rails"],
  ["spring boot", "spring", "spring framework"],
  ["pytorch", "torch"],
  ["scikit-learn", "sklearn"],
  ["hugging face", "huggingface"],
  ["ros 2", "ros2", "ros"],
  ["qt", "qt5", "qt6"],
  ["spark", "apache spark", "pyspark"],
  ["postgresql", "postgres"],
  ["mongodb", "mongo"],
  ["sqlite", "sqlite3"],
  ["firebase", "firestore", "firebase cloud functions"],
  ["aws", "amazon web services", "s3", "ec2", "ecs", "eks", "rds", "sqs", "sns"],
  ["gcp", "google cloud", "google cloud platform"],
  ["azure", "microsoft azure"],
  ["docker", "docker compose", "dockerfile"],
  ["kubernetes", "k8s"],
  ["kafka", "apache kafka"],
  ["airflow", "apache airflow"],
  ["ci/cd", "ci cd", "continuous integration", "continuous deployment"],
  ["rest apis", "rest api", "rest", "restful", "restful api", "restful apis", "apis"],
  ["websockets", "websocket"],
  ["microservices", "microservice"],
  ["distributed systems", "distributed system"],
  ["llm", "llms", "large language model", "large language models", "genai", "generative ai"],
  ["machine learning", "ml", "deep learning", "neural networks"],
  ["computer vision", "cv"],
  ["oauth", "oauth2", "oauth 2.0"],
  ["foxglove", "foxglove studio"],
  ["unit testing", "unit test", "unit tests"],
];

const spellingsByTerm = new Map<string, string[]>(
  SAME_TECH_SPELLINGS.flatMap((group) =>
    group.map((term): [string, string[]] => [term, group])
  )
);

function spellingsOf(term: string): string[] {
  const lower = term.toLowerCase();
  return spellingsByTerm.get(lower) ?? [lower];
}

/**
 * Collects each technology the JD names exactly once, with every spelling that should count as a
 * match. When the JD names a specific tool that the dictionary files under a different one
 * (e.g. pytest under Jest), the keyword is the tool the JD actually asked for.
 */
function buildJdKeywords(
  jobDescription: string,
  baseResume: MasterResume,
  projectBank: BankProject[]
): JdKeyword[] {
  // Bank tech stacks are included so niche tools outside the dictionary are still recognized
  const match = matchJobDescriptionWithResume(jobDescription, {
    ...baseResume,
    projects: [
      {
        id: "bank-stacks",
        name: "",
        url: "",
        meta: "",
        techStack: projectBank.flatMap((p) => p.cases.flatMap((c) => c.techStack)),
        bullets: [],
      },
    ],
  });

  const keywords: JdKeyword[] = [];
  const claimedTerms = new Set<string>();

  const add = (label: string, weight: number, inExperience: boolean, rawTerms: string[]) => {
    const terms = Array.from(new Set(rawTerms.flatMap(spellingsOf)));
    if (terms.some((t) => claimedTerms.has(t))) return;
    for (const t of terms) claimedTerms.add(t);
    keywords.push({ label, weight, inExperience, terms });
  };

  for (const item of [...match.matched, ...match.missing]) {
    const entry = TECH_DICTIONARY.find((e) => e.name === item.name);
    const weight = item.weight ?? 0.7;
    const inExperience = item.foundIn.includes("experience");
    if (!entry) {
      add(item.name, weight, inExperience, [item.name]);
      continue;
    }

    const own = new Set(spellingsOf(entry.name));
    const named = entry.aliases.filter((a) => containsToken(jobDescription, a));
    // Skip longer forms of the parent itself ("embedded C", "Redux Toolkit")
    const namedOther = named.filter(
      (a) => !own.has(a) && ![...own].some((term) => containsToken(a, term, true))
    );
    // A weak alias alone ("containers") still points at the parent technology
    if (named.length === 0 || named.some((a) => own.has(a))) {
      add(entry.name, weight, inExperience, [entry.name]);
    }
    for (const alias of namedOther) {
      const asWritten =
        jobDescription.match(
          new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(alias)}(?![A-Za-z0-9])`, "i")
        )?.[0] ?? alias;
      const usedInExperience = baseResume.experience.some((j) =>
        j.bullets.some((b) => mentionsKeyword(plainText(b.text), spellingsOf(alias)))
      );
      add(asWritten, weight, usedInExperience, [alias]);
    }
  }

  // Catalog-only terms the dictionary does not know
  for (const kw of extractWeightedJdKeywords(jobDescription).values()) {
    const named = (findCatalogEntry(kw.label)?.aliases ?? [kw.label]).filter((a) =>
      containsToken(jobDescription, a)
    );
    if (named.length === 0) continue;
    const usedInExperience = baseResume.experience.some((j) =>
      j.bullets.some((b) => mentionsKeyword(plainText(b.text), named.flatMap(spellingsOf)))
    );
    add(kw.label, kw.weight, usedInExperience, named);
  }

  return keywords.sort((a, b) => b.weight - a.weight);
}

/** Prose check: short ambiguous names ("go", "rest") need tech-like casing and context. */
function mentionsKeyword(text: string, terms: string[]): boolean {
  return terms.some((t) => containsToken(text, t));
}

/** Tech stack check: entries are already known to be technologies, so casing is ignored. */
function stackHasKeyword(techStack: string[], terms: string[]): boolean {
  return techStack.some((item) => terms.some((t) => containsToken(item, t, true)));
}

/** Keyword points at which a project reaches ~63% of the keyword score (about 3 strong matches). */
const KEYWORD_SCORE_SCALE = 45;

function scoreCaseAgainstJd(
  project: BankProject,
  projectCase: ProjectCase,
  jdKeywords: JdKeyword[],
  jdDomains: Context[],
  format = DEFAULT_RESUME_FORMAT
): {
  evalObj: RankedProjectCaseEvaluation;
  signals: CaseSignals;
  matchedKeywords: string[];
  gapHits: number;
  /** Unrounded score, used to break ties between equal displayed scores. */
  rawScore: number;
} {
  const footprint = measureProjectCaseFootprint(projectCase.bullets, format, {
    isFirstProject: true,
  });

  const headerText = `${project.name} ${project.meta}`;
  const bodyText = projectCase.bullets.map((b) => plainText(b.text)).join(" \n ");
  const combinedText = `${headerText} ${projectCase.techStack.join(" ")} ${bodyText}`;

  const matchedKeywords: string[] = [];
  const headerKeywords: string[] = [];
  let kwPoints = 0;
  let gapHits = 0;

  for (const kw of jdKeywords) {
    const hitInTech = stackHasKeyword(projectCase.techStack, kw.terms);
    const hitInHeader = hitInTech || mentionsKeyword(headerText, kw.terms);
    if (hitInHeader) headerKeywords.push(kw.label);
    if (hitInHeader || mentionsKeyword(bodyText, kw.terms)) {
      matchedKeywords.push(kw.label);
      const base = (hitInTech ? 11 : 8.5) * kw.weight;
      const gapBonus = kw.inExperience ? 0 : 4.5 * kw.weight;
      kwPoints += base + gapBonus;
      if (!kw.inExperience) gapHits++;
    }
  }

  // Canonical labels are included so "k8s" signals the same domain as "Kubernetes"
  const caseTags =
    project.tags && project.tags.length > 0
      ? project.tags
      : inferDomainTags(`${combinedText} ${matchedKeywords.join(" ")}`, projectCase.techStack);

  // Domain alignment bonus
  const overlapDomains = caseTags.filter(
    (t) => t !== "general" && jdDomains.includes(t)
  );
  let domainPoints = overlapDomains.length * 14;
  if (
    caseTags.includes("systems") &&
    !jdDomains.includes("systems") &&
    overlapDomains.length === 0
  ) {
    domainPoints -= 10;
  }

  // Score each individual bullet (used to decide which optional bullets to keep vs drop)
  const bulletScores: BulletKeywordScore[] = projectCase.bullets.map((b) => {
    const plain = plainText(b.text);
    const bMatched: string[] = [];
    let bScore = 0;
    for (const kw of jdKeywords) {
      if (mentionsKeyword(plain, kw.terms)) {
        bMatched.push(kw.label);
        bScore += (kw.inExperience ? 6 : 9) * kw.weight;
      }
    }
    return {
      bulletId: b.id,
      optional: Boolean(b.optional),
      score: Number(bScore.toFixed(1)),
      matchedKeywords: bMatched,
    };
  });

  // Diminishing returns instead of a hard cap, so a broader match always outranks a partial one
  const keywordScore = 62 * (1 - Math.exp(-kwPoints / KEYWORD_SCORE_SCALE));
  const rawScore = 18 + keywordScore + Math.min(20, Math.max(-10, domainPoints));
  const score = Math.max(10, Math.min(98, Math.round(rawScore)));

  const optionalBulletCount = projectCase.bullets.filter((b) => b.optional).length;

  return {
    evalObj: {
      caseId: projectCase.id,
      caseName: projectCase.name,
      techStack: [...projectCase.techStack],
      score,
      matchedKeywords: matchedKeywords.slice(0, 8),
      fullBulletLines: footprint.bulletLines,
      mandatoryBulletLines: footprint.mandatoryBulletLines,
      fullLineEquivalents: footprint.lineEquivalents,
      mandatoryLineEquivalents: footprint.mandatoryLineEquivalents,
      fullHeightPt: footprint.totalHeightPt,
      mandatoryHeightPt: footprint.mandatoryHeightPt,
      optionalBulletCount,
    },
    signals: { bulletScores, headerKeywords },
    matchedKeywords,
    gapHits,
    rawScore,
  };
}

function buildDeterministicRationale(
  matchedKeywords: string[],
  gapHits: number,
  caseName: string,
  domainOverlap: Context[]
): string {
  if (matchedKeywords.length > 0) {
    const topKws = matchedKeywords.slice(0, 4).join(", ");
    if (gapHits > 0) {
      return `Matches ${topKws} (${caseName}, covers ${gapHits} gap ${gapHits === 1 ? "skill" : "skills"} not in experience).`;
    }
    return `Matches ${topKws} (${caseName}).`;
  }
  if (domainOverlap.length > 0) {
    return `Strong ${domainOverlap.join("/")} domain alignment (${caseName}).`;
  }
  return `General engineering showcase (${caseName}).`;
}

interface PackVariant {
  projectId: string;
  projectScore: number;
  caseId: string;
  excludedOptionalBulletIds: string[];
  heightPt: number;
  bulletLines: number;
  value: number;
  coveredKeywords: Set<string>;
}

/** Packing value of covering one full-weight JD keyword not covered by another picked project. */
const COVERAGE_POINTS = 3;
const MAX_UTILIZATION_POINTS = 4;

/** Discounts weak projects so several loose matches cannot crowd out one strong match. */
function relevanceValue(score: number): number {
  return score * (0.35 + 0.65 * (score / 100));
}

/**
 * Packs the highest-value subset of Bank Projects, Cases, and Optional Bullets into the available
 * vertical space (`freePointsWithMalleable`), never dropping mandatory bullets and ordering output
 * by highest JD match score first.
 */
export function packProjectsIntoBudget(
  rankedProjects: RankedBankProject[],
  projectBank: BankProject[],
  baseResume: MasterResume,
  freePointsBudget: number,
  options?: PackProjectsOptions
): ProjectSelectionEntry[] {
  const useBulletLineBudget =
    typeof options?.bulletLinesBudget === "number" && Number.isFinite(options.bulletLinesBudget);
  const bulletLineCap = useBulletLineBudget ? Math.max(0, options!.bulletLinesBudget!) : 0;

  if (
    rankedProjects.length === 0 ||
    (useBulletLineBudget ? bulletLineCap <= 0 : freePointsBudget <= 8) ||
    (options?.maxProjects !== undefined && options.maxProjects <= 0)
  ) {
    return [];
  }

  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const entryGapPt = fmt.entryStyle.entrySpacingPt;
  const maxProjects = Math.min(options?.maxProjects ?? 4, rankedProjects.length);
  const bankById = new Map(projectBank.map((p) => [p.id, p]));

  // Consider top 9 ranked projects to keep exact branch-and-bound fast
  const pool = rankedProjects.slice(0, 9);
  const variantsPerProject: PackVariant[][] = [];

  for (const ranked of pool) {
    const bp = bankById.get(ranked.projectId);
    if (!bp) continue;

    const projectVariants: PackVariant[] = [];
    const seenSignature = new Set<string>();

    for (const cEval of ranked.cases) {
      const caseObj = bp.cases.find((c) => c.id === cEval.caseId);
      if (!caseObj) continue;

      const isRecommendedCase = cEval.caseId === ranked.recommendedCaseId;
      const caseBonus = isRecommendedCase ? 6 : 0;
      const baseValue = relevanceValue(ranked.score * 0.65 + cEval.score * 0.35) + caseBonus;

      const optionalBullets = caseObj.bullets.filter((b) => b.optional);
      const signals = options?.signalsByCaseKey?.get(`${bp.id}:${caseObj.id}`);
      const bScores =
        signals?.bulletScores ??
        caseObj.bullets.map((b) => ({
          bulletId: b.id,
          optional: Boolean(b.optional),
          score: 0,
          matchedKeywords: [],
        }));
      const scoreByBulletId = new Map(bScores.map((bs) => [bs.bulletId, bs.score]));

      // Sort optional bullets lowest-value first so trimming drops least relevant optional bullets first
      const optionalAsc = [...optionalBullets].sort(
        (a, b) => (scoreByBulletId.get(a.id) ?? 0) - (scoreByBulletId.get(b.id) ?? 0)
      );

      // Build candidate exclusion lists: keep all, drop 1 weakest, drop 2 weakest, ..., drop all optional
      const exclusionSets: string[][] = [[]];
      for (let dropCount = 1; dropCount <= optionalAsc.length; dropCount++) {
        exclusionSets.push(optionalAsc.slice(0, dropCount).map((b) => b.id));
      }

      for (const excluded of exclusionSets) {
        const fp = measureProjectCaseFootprint(caseObj.bullets, fmt, {
          isFirstProject: true,
          excludedOptionalBulletIds: excluded,
        });
        if (fp.totalHeightPt <= 0) continue;

        const keptOptionalCount = optionalBullets.length - excluded.length;
        const keptOptionalBonus = optionalBullets
          .filter((b) => !excluded.includes(b.id))
          .reduce((sum, b) => sum + 2.2 + Math.min(4, (scoreByBulletId.get(b.id) ?? 0) * 0.35), 0);

        const sig = `${caseObj.id}|${excluded.join(",")}`;
        if (seenSignature.has(sig)) continue;
        seenSignature.add(sig);

        projectVariants.push({
          projectId: bp.id,
          projectScore: ranked.score,
          caseId: caseObj.id,
          excludedOptionalBulletIds: excluded,
          heightPt: fp.totalHeightPt,
          bulletLines: fp.bulletLines,
          value: Number((baseValue + keptOptionalBonus + keptOptionalCount * 0.5).toFixed(2)),
          // Only credit keywords a reader still sees once the excluded bullets are gone
          coveredKeywords: new Set(
            signals
              ? [
                  ...signals.headerKeywords,
                  ...signals.bulletScores
                    .filter((b) => !excluded.includes(b.bulletId))
                    .flatMap((b) => b.matchedKeywords),
                ]
              : cEval.matchedKeywords
          ),
        });
      }
    }

    // Drop variants that another variant beats on cost and value without losing coverage
    projectVariants.sort((a, b) => {
      const costDiff = useBulletLineBudget
        ? a.bulletLines - b.bulletLines
        : a.heightPt - b.heightPt;
      return costDiff || b.value - a.value;
    });
    const pareto: PackVariant[] = [];
    for (const v of projectVariants) {
      const dominated = pareto.some(
        (u) => u.value >= v.value && [...v.coveredKeywords].every((k) => u.coveredKeywords.has(k))
      );
      if (!dominated) pareto.push(v);
    }

    if (pareto.length > 0) {
      variantsPerProject.push(pareto);
    }
  }

  let bestScore = -1;
  let bestPicked: PackVariant[] = [];
  const budgetCap = useBulletLineBudget ? bulletLineCap : freePointsBudget + 0.5;
  const utilizationDenom = useBulletLineBudget
    ? Math.max(1, bulletLineCap)
    : Math.max(1, freePointsBudget);

  const coverageValue = (kw: string): number =>
    (options?.keywordWeights?.get(kw) ?? 1) * COVERAGE_POINTS;

  // Most each project could add on its own, then the best total from any `slots` projects at or
  // after `idx`, for branch-and-bound pruning
  const maxGainPerProj = variantsPerProject.map((vs) =>
    vs.reduce((max, v) => {
      let gain = v.value;
      for (const kw of v.coveredKeywords) gain += coverageValue(kw);
      return Math.max(max, gain);
    }, 0)
  );
  const optimisticGain = maxGainPerProj.map((_, idx) => {
    const totals = [0];
    for (const gain of maxGainPerProj.slice(idx).sort((x, y) => y - x)) {
      totals.push(totals[totals.length - 1] + gain);
    }
    return totals;
  });

  // Track normalized project name per slot so two versions of the same project (e.g. from different resumes)
  // are never packed together in the same combination.
  const nameKeyPerSlot = variantsPerProject.map((vs) => {
    const bp = bankById.get(vs[0]?.projectId ?? "");
    return normalizeProjectNameKey(bp?.name ?? "");
  });

  // `content` is project value plus a reward for each distinct JD keyword in `covered`
  const dfs = (
    idx: number,
    picked: PackVariant[],
    usedPt: number,
    content: number,
    covered: Set<string>,
    usedNameKeys: Set<string>
  ) => {
    if (picked.length > 0) {
      // Slight preference for using the available page space well
      const utilization = Math.min(1, usedPt / utilizationDenom);
      const totalScore = content + utilization * MAX_UTILIZATION_POINTS;
      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestPicked = [...picked];
      }
    }
    if (idx >= variantsPerProject.length || picked.length >= maxProjects) {
      return;
    }

    const totals = optimisticGain[idx];
    const optimisticAdd = totals[Math.min(maxProjects - picked.length, totals.length - 1)];
    if (content + optimisticAdd + MAX_UTILIZATION_POINTS <= bestScore) {
      return;
    }

    // Branch 1: pick one variant of project `idx` (skip if another version of the same project is already picked)
    const slotNameKey = nameKeyPerSlot[idx];
    if (!slotNameKey || !usedNameKeys.has(slotNameKey)) {
      const gapNeeded = !useBulletLineBudget && picked.length > 0 ? entryGapPt : 0;
      for (const v of variantsPerProject[idx]) {
        const nextPt = usedPt + gapNeeded + (useBulletLineBudget ? v.bulletLines : v.heightPt);
        if (nextPt > budgetCap) continue;
        const nextCovered = new Set(covered);
        let nextContent = content + v.value;
        for (const kw of v.coveredKeywords) {
          if (nextCovered.has(kw)) continue;
          nextCovered.add(kw);
          nextContent += coverageValue(kw);
        }
        const nextNameKeys = new Set(usedNameKeys);
        if (slotNameKey) nextNameKeys.add(slotNameKey);
        picked.push(v);
        dfs(idx + 1, picked, nextPt, nextContent, nextCovered, nextNameKeys);
        picked.pop();
      }
    }

    // Branch 2: skip project `idx`
    dfs(idx + 1, picked, usedPt, content, covered, usedNameKeys);
  };

  dfs(0, [], 0, 0, new Set(), new Set(options?.pinnedNameKeys ?? []));

  // Order final selection by highest JD relevance score descending
  const rankIndexById = new Map(rankedProjects.map((r, i) => [r.projectId, i]));
  bestPicked.sort((a, b) => {
    if (b.projectScore !== a.projectScore) return b.projectScore - a.projectScore;
    return (rankIndexById.get(a.projectId) ?? 99) - (rankIndexById.get(b.projectId) ?? 99);
  });

  return bestPicked.map((v) => ({
    projectId: v.projectId,
    caseId: v.caseId,
    excludedOptionalBulletIds: [...v.excludedOptionalBulletIds],
  }));
}

/**
 * Deterministic project + Case scoring and budget packing (instant, zero API calls).
 */
export function recommendProjectsForJd(
  jobDescription: string,
  baseResume: MasterResume,
  projectBank: BankProject[],
  options: ProjectPickerOptions = {}
): ProjectRecommendationRun {
  return scoreAndPackProjects(jobDescription, baseResume, projectBank, options).run;
}

function buildPinnedEntriesFromBank(
  pinnedProjects: MasterResume["projects"],
  projectBank: BankProject[]
): ProjectSelectionEntry[] {
  const entries: ProjectSelectionEntry[] = [];
  const seen = new Set<string>();
  for (const proj of pinnedProjects) {
    const bp =
      projectBank.find((b) => b.id === proj.bankProjectId || b.id === proj.id) ||
      projectBank.find(
        (b) => normalizeProjectNameKey(b.name) === normalizeProjectNameKey(proj.name)
      );
    if (!bp || seen.has(bp.id)) continue;
    seen.add(bp.id);
    const chosenCase =
      (proj.bankCaseId ? bp.cases.find((c) => c.id === proj.bankCaseId) : undefined) ??
      bp.cases.find((c) => c.id === bp.defaultCaseId) ??
      bp.cases[0];
    if (!chosenCase) continue;
    const activeTexts = new Set(proj.bullets.map((b) => b.text.trim()));
    const excludedOptionalBulletIds = chosenCase.bullets
      .filter((b) => b.optional && !activeTexts.has(b.text.trim()))
      .map((b) => b.id);
    entries.push({
      projectId: bp.id,
      caseId: chosenCase.id,
      excludedOptionalBulletIds,
    });
  }
  return entries;
}

function orderRecommendedEntries(
  entries: ProjectSelectionEntry[],
  scoreById: Map<string, number>,
  preferredOrder?: string[]
): ProjectSelectionEntry[] {
  const orderIndex = new Map<string, number>();
  if (Array.isArray(preferredOrder)) {
    preferredOrder.forEach((id, idx) => {
      if (typeof id === "string" && !orderIndex.has(id)) {
        orderIndex.set(id, idx);
      }
    });
  }
  const originalIdx = new Map(entries.map((e, i) => [e.projectId, i]));
  return [...entries].sort((a, b) => {
    const posA = orderIndex.get(a.projectId);
    const posB = orderIndex.get(b.projectId);
    if (posA !== undefined && posB !== undefined && posA !== posB) return posA - posB;
    if (posA !== undefined && posB === undefined) return -1;
    if (posA === undefined && posB !== undefined) return 1;
    const scoreA = scoreById.get(a.projectId) ?? 0;
    const scoreB = scoreById.get(b.projectId) ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (originalIdx.get(a.projectId) ?? 99) - (originalIdx.get(b.projectId) ?? 99);
  });
}

/** Also returns the packing inputs so the LLM path trims bullets by the same relevance scores. */
function scoreAndPackProjects(
  jobDescription: string,
  baseResume: MasterResume,
  projectBank: BankProject[],
  options: ProjectPickerOptions
): {
  run: ProjectRecommendationRun;
  packOptions: PackProjectsOptions;
  selectableBank: BankProject[];
  pinnedEntries: ProjectSelectionEntry[];
  pinnedProjects: MasterResume["projects"];
  pinnedScoreById: Map<string, number>;
} {
  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const reservedMalleableLines = Math.max(
    0,
    options.reservedMalleableLines ??
      baseResume.calibration?.malleableLines ??
      DEFAULT_CALIBRATION.malleableLines ??
      1
  );

  const pinnedProjects = getPinnedProjectsForResume(baseResume);
  const pinnedEntries = buildPinnedEntriesFromBank(pinnedProjects, projectBank);
  const pinnedBankIds = new Set(pinnedEntries.map((e) => e.projectId));
  const pinnedNameKeys = new Set(
    pinnedProjects.map((p) => normalizeProjectNameKey(p.name)).filter(Boolean)
  );

  // Only selectable projects are eligible for AI Pick
  const selectableBank = projectBank.filter(
    (bp) =>
      !pinnedBankIds.has(bp.id) &&
      isProjectSelectableForResume(baseResume, bp.id)
  );

  const emptyBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: pinnedProjects,
    pinnedProjects,
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  const pinnedScoreById = new Map<string, number>();
  const pinnedBankList = projectBank.filter((bp) => pinnedBankIds.has(bp.id));

  if (selectableBank.length === 0) {
    if (pinnedBankList.length > 1) {
      const pinnedKeywords = buildJdKeywords(jobDescription, baseResume, pinnedBankList);
      const pinnedDomains = inferDomainTags(jobDescription).filter(
        (d): d is Context => d !== "general"
      );
      for (const bp of pinnedBankList) {
        const best = bp.cases
          .map((c) => scoreCaseAgainstJd(bp, c, pinnedKeywords, pinnedDomains, fmt))
          .sort((a, b) => b.rawScore - a.rawScore)[0];
        if (best) pinnedScoreById.set(bp.id, best.evalObj.score);
      }
    }
    const orderedPinned = orderRecommendedEntries(pinnedEntries, pinnedScoreById);
    return {
      run: {
        rankedProjects: [],
        recommendedEntries: orderedPinned,
        budget: {
          malleableLinesReserved: reservedMalleableLines,
          freeLinesWithMalleable: emptyBudget.freeLinesWithMalleable,
          freeLinesWithoutMalleable: emptyBudget.freeLinesWithoutMalleable,
          recommendedUsedLines: emptyBudget.projectsUsedLines,
          exceedsOnePage: emptyBudget.exceedsOnePage,
        },
        source: "deterministic",
      },
      packOptions: {},
      selectableBank,
      pinnedEntries: orderedPinned,
      pinnedProjects,
      pinnedScoreById,
    };
  }

  const jdKeywords = buildJdKeywords(jobDescription, baseResume, [...selectableBank, ...pinnedBankList]);
  const jdDomains = inferDomainTags(jobDescription).filter((d): d is Context => d !== "general");

  for (const bp of pinnedBankList) {
    const best = bp.cases
      .map((c) => scoreCaseAgainstJd(bp, c, jdKeywords, jdDomains, fmt))
      .sort((a, b) => b.rawScore - a.rawScore)[0];
    if (best) pinnedScoreById.set(bp.id, best.evalObj.score);
  }

  const signalsByCaseKey = new Map<string, CaseSignals>();
  const rawScoreByProjectId = new Map<string, number>();
  const rankedProjects: RankedBankProject[] = selectableBank.map((project) => {
    const caseResults = project.cases.map((c) => {
      const res = scoreCaseAgainstJd(project, c, jdKeywords, jdDomains, fmt);
      signalsByCaseKey.set(`${project.id}:${c.id}`, res.signals);
      return res;
    });

    caseResults.sort((a, b) => {
      if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
      return a.evalObj.fullHeightPt - b.evalObj.fullHeightPt;
    });

    const best = caseResults[0];
    rawScoreByProjectId.set(project.id, best.rawScore);
    const projectTags =
      project.tags && project.tags.length > 0
        ? project.tags
        : inferDomainTags(
            `${project.name} ${best.evalObj.techStack.join(" ")}`,
            best.evalObj.techStack
          );
    const domainOverlap = projectTags.filter((t) => t !== "general" && jdDomains.includes(t));

    return {
      projectId: project.id,
      projectName: project.name,
      score: best.evalObj.score,
      recommendedCaseId: best.evalObj.caseId,
      rationale: buildDeterministicRationale(
        best.matchedKeywords,
        best.gapHits,
        best.evalObj.caseName,
        domainOverlap
      ),
      matchedKeywords: best.matchedKeywords.slice(0, 6),
      source: "deterministic" as const,
      cases: caseResults.map((r) => r.evalObj),
    };
  });

  rankedProjects.sort(
    (a, b) =>
      (rawScoreByProjectId.get(b.projectId) ?? b.score) -
      (rawScoreByProjectId.get(a.projectId) ?? a.score)
  );

  const configuredMaxProjects =
    options.maxProjectsToPack ?? baseResume.calibration?.maxProjects ?? 4;
  const remainingProjectSlots = Math.max(0, configuredMaxProjects - pinnedEntries.length);

  const packOptions: PackProjectsOptions = {
    maxProjects: remainingProjectSlots,
    signalsByCaseKey,
    keywordWeights: new Map(jdKeywords.map((kw) => [kw.label, kw.weight])),
    pinnedNameKeys,
    ...(emptyBudget.isManualBudget
      ? { bulletLinesBudget: emptyBudget.freeLinesWithMalleable }
      : {}),
  };
  const pickedSelectableEntries = packProjectsIntoBudget(
    rankedProjects,
    selectableBank,
    baseResume,
    emptyBudget.freePointsWithMalleable,
    packOptions
  );
  const combinedScoreById = new Map<string, number>(pinnedScoreById);
  for (const r of rankedProjects) {
    combinedScoreById.set(r.projectId, rawScoreByProjectId.get(r.projectId) ?? r.score);
  }
  const recommendedEntries = orderRecommendedEntries(
    [...pinnedEntries, ...pickedSelectableEntries],
    combinedScoreById
  );

  const bankWrapper: ProjectBankStoreData = {
    projects: projectBank,
    presets: [],
    updatedAt: "",
  };
  const materialized = materializeProjectSelection(bankWrapper, recommendedEntries);
  const packedBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: materialized,
    pinnedProjects,
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  return {
    run: {
      rankedProjects,
      recommendedEntries,
      budget: {
        malleableLinesReserved: reservedMalleableLines,
        freeLinesWithMalleable: emptyBudget.freeLinesWithMalleable,
        freeLinesWithoutMalleable: emptyBudget.freeLinesWithoutMalleable,
        recommendedUsedLines: packedBudget.projectsUsedLines,
        exceedsOnePage: packedBudget.exceedsOnePage,
      },
      source: "deterministic",
    },
    packOptions,
    selectableBank,
    pinnedEntries,
    pinnedProjects,
    pinnedScoreById,
  };
}

const MAX_PICKER_PROMPT_CHARS = 15500;

/** Shortens a long JD while keeping its requirements, which often sit below the company intro. */
function condenseJobDescription(jobDescription: string, maxChars: number): string {
  const jd = jobDescription.trim();
  if (jd.length <= maxChars) return jd;
  const { generalSection, requiredSection, preferredSection } = segmentJobDescription(jd);
  if (!requiredSection && !preferredSection) return jd.slice(0, maxChars);

  const required = requiredSection.trim().slice(0, Math.floor(maxChars * 0.55));
  const preferred = preferredSection.trim().slice(0, Math.floor(maxChars * 0.2));
  const intro = generalSection
    .trim()
    .slice(0, Math.max(0, maxChars - required.length - preferred.length - 4));
  return [intro, required, preferred].filter(Boolean).join("\n\n");
}

interface LlmProjectRankingItem {
  projectId: string;
  bestCaseId?: string;
  score?: number;
  rationale?: string;
}

function parseLlmProjectResponse(raw: string): {
  rankings: LlmProjectRankingItem[];
  recommendedOrder?: string[];
} {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const slice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    const parsed = JSON.parse(slice);
    const list = parsed?.rankings;
    const rankings = Array.isArray(list)
      ? list.filter(
          (item): item is LlmProjectRankingItem =>
            Boolean(item && typeof item === "object" && typeof item.projectId === "string")
        )
      : [];
    const recommendedOrder = Array.isArray(parsed?.recommendedOrder)
      ? parsed.recommendedOrder.filter((x: unknown): x is string => typeof x === "string")
      : undefined;
    return { rankings, recommendedOrder };
  } catch {
    return { rankings: [] };
  }
}

/**
 * Hybrid LLM + deterministic project & Case recommendation:
 * 1. Computes deterministic keyword/domain scores & exact PDF point footprints.
 * 2. Sends ONE batched prompt to the LLM (`PROJECT_PICKER_SYSTEM`) to rank all Bank projects,
 *    pick the best Case per project, and write concise 1-sentence rationales.
 * 3. Validates IDs, blends LLM + deterministic scores, and runs exact 1-page budget packing
 *    (dropping optional bullets where needed, never dropping mandatory bullets).
 * Fails soft cleanly to deterministic recommendation on timeout or API unavailability.
 */
export async function recommendProjectsForJdAsync(
  jobDescription: string,
  baseResume: MasterResume,
  projectBank: BankProject[],
  options: ProjectPickerOptions & { completer?: Completer; timeoutMs?: number } = {}
): Promise<ProjectRecommendationRun> {
  const {
    run: deterministic,
    packOptions,
    selectableBank,
    pinnedEntries,
    pinnedProjects,
    pinnedScoreById,
  } = scoreAndPackProjects(jobDescription, baseResume, projectBank, options);

  if (
    !options.completer ||
    (selectableBank.length === 0 && pinnedEntries.length <= 1) ||
    !jobDescription.trim()
  ) {
    return deterministic;
  }

  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const reservedMalleableLines = deterministic.budget.malleableLinesReserved;
  const emptyBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: pinnedProjects,
    pinnedProjects,
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  // Build compact, token-efficient user prompt listing every selectable project + any pinned projects for ordering
  const jdSnippet = condenseJobDescription(jobDescription, 3200);
  const expSummary = baseResume.experience
    .slice(0, 4)
    .map((j) => `- ${j.title} at ${j.company}`)
    .join("\n");

  // Strongest first, so an oversized bank loses its weakest projects rather than its newest
  const rankById = new Map(deterministic.rankedProjects.map((r, i) => [r.projectId, i]));
  const pinnedBankIds = new Set(pinnedEntries.map((e) => e.projectId));
  const pinnedBankProjects = projectBank.filter((p) => pinnedBankIds.has(p.id));
  const formatProjectBlock = (p: BankProject, isPinned: boolean) => {
    const pinnedTag = isPinned ? " [PINNED]" : "";
    if (p.cases.length === 1) {
      const c = p.cases[0];
      const fp = measureProjectCaseFootprint(c.bullets, fmt, { isFirstProject: true });
      const bulletSummary = c.bullets
        .map((b) => `  ${b.optional ? "[O]" : "[M]"} ${plainText(b.text)}`)
        .join("\n");
      return `Project id="${p.id}" name="${p.name}"${pinnedTag} (${p.meta || "Project"}, ${fp.lineEquivalents}L full, ${fp.mandatoryLineEquivalents}L mandatory-only) | Tech: ${c.techStack.join(", ") || "n/a"}\n${bulletSummary}`;
    }
    const caseLines = p.cases
      .map((c) => {
        const fp = measureProjectCaseFootprint(c.bullets, fmt, { isFirstProject: true });
        const bulletSummary = c.bullets
          .map((b) => `    ${b.optional ? "[O]" : "[M]"} ${plainText(b.text)}`)
          .join("\n");
        return `  Case id="${c.id}" name="${c.name}" (${fp.lineEquivalents}L full, ${fp.mandatoryLineEquivalents}L mandatory-only) | Tech: ${c.techStack.join(", ") || "n/a"}\n${bulletSummary}`;
      })
      .join("\n");
    return `Project id="${p.id}" name="${p.name}"${pinnedTag} (${p.meta || "Project"}):\n${caseLines}`;
  };

  const projectBlocks = [
    ...pinnedBankProjects.map((p) => formatProjectBlock(p, true)),
    ...[...selectableBank]
      .sort((a, b) => (rankById.get(a.id) ?? 0) - (rankById.get(b.id) ?? 0))
      .map((p) => formatProjectBlock(p, false)),
  ];

  const promptHeader = `Available space for Projects section on Page 1: ${
    reservedMalleableLines > 0
      ? `${emptyBudget.freeLinesWithMalleable} lines (with ${reservedMalleableLines} malleable Experience line(s) reserved) or ${emptyBudget.freeLinesWithoutMalleable} lines without malleable lines`
      : `${emptyBudget.freeLinesWithoutMalleable} lines`
  }.

Candidate Work Experience (context only):
${expSummary || "- n/a"}

Job Description:
${jdSnippet}

Candidate Projects (evaluate EVERY project to pick the best combination that fits):`;

  let userPrompt = promptHeader;
  for (const block of projectBlocks) {
    if (userPrompt.length + block.length + 2 > MAX_PICKER_PROMPT_CHARS) break;
    userPrompt += `\n\n${block}`;
  }

  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const raw = await Promise.race([
      options.completer({
        system: PROJECT_PICKER_SYSTEM,
        user: userPrompt,
        temperature: 0.2,
      }),
      new Promise<string>((_, rej) => {
        timer = setTimeout(() => rej(new Error("project picker timeout")), options.timeoutMs ?? 9000);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    const { rankings: llmRankings, recommendedOrder: llmRecommendedOrder } =
      parseLlmProjectResponse(raw);
    if (llmRankings.length === 0 && (!llmRecommendedOrder || llmRecommendedOrder.length === 0)) {
      return deterministic;
    }

    const llmByProjectId = new Map(llmRankings.map((r) => [r.projectId, r]));
    const blendedRanked: RankedBankProject[] = deterministic.rankedProjects.map((det) => {
      const llm = llmByProjectId.get(det.projectId);
      if (!llm) return det;

      const llmScore =
        typeof llm.score === "number" && Number.isFinite(llm.score)
          ? Math.max(0, Math.min(100, Math.round(llm.score)))
          : det.score;

      const validBestCaseId =
        llm.bestCaseId && det.cases.some((c) => c.caseId === llm.bestCaseId)
          ? llm.bestCaseId
          : det.recommendedCaseId;

      const blendedScore = Math.max(10, Math.min(99, Math.round(llmScore * 0.72 + det.score * 0.28)));
      const cleanRationale =
        typeof llm.rationale === "string" && llm.rationale.trim().length > 6
          ? llm.rationale.trim().slice(0, 140)
          : det.rationale;

      // Boost LLM's preferred Case slightly while keeping exact deterministic case metrics
      const updatedCases = det.cases.map((c) =>
        c.caseId === validBestCaseId
          ? { ...c, score: Math.max(c.score, Math.min(99, Math.round(blendedScore))) }
          : c
      );

      return {
        ...det,
        score: blendedScore,
        recommendedCaseId: validBestCaseId,
        rationale: cleanRationale,
        source: "llm" as const,
        cases: updatedCases,
      };
    });

    blendedRanked.sort((a, b) => b.score - a.score);

    const pickedSelectableEntries = packProjectsIntoBudget(
      blendedRanked,
      selectableBank,
      baseResume,
      emptyBudget.freePointsWithMalleable,
      packOptions
    );
    const blendedScoreById = new Map<string, number>();
    for (const [pid, detScore] of pinnedScoreById.entries()) {
      const llm = llmByProjectId.get(pid);
      const llmScore =
        llm && typeof llm.score === "number" && Number.isFinite(llm.score)
          ? Math.max(0, Math.min(100, Math.round(llm.score)))
          : detScore;
      blendedScoreById.set(
        pid,
        llm ? Math.max(10, Math.min(99, Math.round(llmScore * 0.72 + detScore * 0.28))) : detScore
      );
    }
    for (const r of blendedRanked) {
      blendedScoreById.set(r.projectId, r.score);
    }
    const recommendedEntries = orderRecommendedEntries(
      [...pinnedEntries, ...pickedSelectableEntries],
      blendedScoreById,
      llmRecommendedOrder
    );

    const bankWrapper: ProjectBankStoreData = {
      projects: projectBank,
      presets: [],
      updatedAt: "",
    };
    const materialized = materializeProjectSelection(bankWrapper, recommendedEntries);
    const packedBudget = measureProjectSpaceBudget(baseResume, {
      selectedProjects: materialized,
      pinnedProjects,
      reservedMalleableLines,
      activeMalleableLines: reservedMalleableLines,
    });

    return {
      rankedProjects: blendedRanked,
      recommendedEntries,
      budget: {
        malleableLinesReserved: reservedMalleableLines,
        freeLinesWithMalleable: emptyBudget.freeLinesWithMalleable,
        freeLinesWithoutMalleable: emptyBudget.freeLinesWithoutMalleable,
        recommendedUsedLines: packedBudget.projectsUsedLines,
        exceedsOnePage: packedBudget.exceedsOnePage,
      },
      source: "llm",
    };
  } catch {
    return deterministic;
  }
}
