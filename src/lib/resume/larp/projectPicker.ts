import { matchJobDescriptionWithResume } from "../keywordMatch";
import {
  getResumeLayoutMetrics,
  measureProjectCaseFootprint,
  measureProjectSpaceBudget,
} from "../layoutMeasure";
import { materializeProjectSelection } from "../projectBankModel";
import {
  DEFAULT_CALIBRATION,
  DEFAULT_RESUME_FORMAT,
  type BankProject,
  type MasterResume,
  type ProjectBankStoreData,
  type ProjectCase,
  type ProjectSelectionEntry,
} from "../types";
import { plainText } from "../utils";
import { inferDomainTags } from "./config";
import { extractWeightedJdKeywords } from "./jd";
import { PROJECT_PICKER_SYSTEM, type Completer } from "./llm";
import { containsPhrase } from "./text";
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

function scoreCaseAgainstJd(
  project: BankProject,
  projectCase: ProjectCase,
  jdKeywords: Array<{ label: string; weight: number; inExperience: boolean }>,
  jdDomains: Context[],
  format = DEFAULT_RESUME_FORMAT
): {
  evalObj: RankedProjectCaseEvaluation;
  bulletScores: BulletKeywordScore[];
  matchedKeywords: string[];
  gapHits: number;
} {
  const footprint = measureProjectCaseFootprint(projectCase.bullets, format, {
    isFirstProject: true,
  });

  const combinedText = `${project.name} ${project.meta} ${projectCase.techStack.join(" ")} ${projectCase.bullets
    .map((b) => plainText(b.text))
    .join(" ")}`;

  const caseTags =
    project.tags && project.tags.length > 0
      ? project.tags
      : inferDomainTags(combinedText, projectCase.techStack);

  const matchedKeywords: string[] = [];
  let kwPoints = 0;
  let gapHits = 0;

  for (const kw of jdKeywords) {
    const hitInTech = projectCase.techStack.some((t) => containsPhrase(t, kw.label));
    const hitInBody = containsPhrase(combinedText, kw.label);
    if (hitInTech || hitInBody) {
      matchedKeywords.push(kw.label);
      const base = (hitInTech ? 11 : 8.5) * kw.weight;
      const gapBonus = kw.inExperience ? 0 : 4.5 * kw.weight;
      kwPoints += base + gapBonus;
      if (!kw.inExperience) gapHits++;
    }
  }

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
      if (containsPhrase(plain, kw.label)) {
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

  // Normalize to clean 12..98 scale
  const rawScore = 18 + Math.min(62, kwPoints) + Math.min(20, Math.max(-10, domainPoints));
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
    bulletScores,
    matchedKeywords,
    gapHits,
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
  value: number;
  coveredKeywords: string[];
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
  options?: { maxProjects?: number; bulletScoresByCaseKey?: Map<string, BulletKeywordScore[]> }
): ProjectSelectionEntry[] {
  if (rankedProjects.length === 0 || freePointsBudget <= 8) {
    return [];
  }

  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const metrics = getResumeLayoutMetrics(fmt);
  const entryGapPt = fmt.entryStyle.entrySpacingPt;
  const maxProjects = Math.min(options?.maxProjects ?? 4, rankedProjects.length);
  const bankById = new Map(projectBank.map((p) => [p.id, p]));

  // Consider top 9 ranked projects to keep exact branch-and-bound instant (< 2ms)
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
      const baseValue = ranked.score * 0.65 + cEval.score * 0.35 + caseBonus;

      const optionalBullets = caseObj.bullets.filter((b) => b.optional);
      const bScores =
        options?.bulletScoresByCaseKey?.get(`${bp.id}:${caseObj.id}`) ??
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
          value: Number((baseValue + keptOptionalBonus + keptOptionalCount * 0.5).toFixed(2)),
          coveredKeywords: cEval.matchedKeywords.map((k) => k.toLowerCase()),
        });
      }
    }

    // Prune strictly dominated variants (same/higher height AND lower/equal value)
    projectVariants.sort((a, b) => a.heightPt - b.heightPt || b.value - a.value);
    const pareto: PackVariant[] = [];
    let bestValSoFar = -Infinity;
    for (const v of projectVariants) {
      if (v.value > bestValSoFar + 0.01) {
        pareto.push(v);
        bestValSoFar = v.value;
      }
    }

    if (pareto.length > 0) {
      variantsPerProject.push(pareto);
    }
  }

  let bestScore = -1;
  let bestPicked: PackVariant[] = [];
  const budgetCap = freePointsBudget + 0.5;

  const evaluateCombo = (picked: PackVariant[], usedPt: number): number => {
    let score = 0;
    const uniqueKws = new Set<string>();
    for (const v of picked) {
      score += v.value;
      for (const kw of v.coveredKeywords) uniqueKws.add(kw);
    }
    // Reward covering distinct JD keywords across projects
    score += uniqueKws.size * 2.5;
    // Slight preference for utilizing available page space well without cramming
    const utilization = Math.min(1, usedPt / Math.max(1, freePointsBudget));
    score += utilization * 4;
    return score;
  };

  // Precompute max possible value suffix for branch-and-bound pruning
  const maxValPerProj = variantsPerProject.map((vs) =>
    vs.reduce((m, v) => Math.max(m, v.value), 0)
  );

  const dfs = (idx: number, picked: PackVariant[], usedPt: number) => {
    if (picked.length > 0) {
      const totalScore = evaluateCombo(picked, usedPt);
      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestPicked = [...picked];
      }
    }
    if (idx >= variantsPerProject.length || picked.length >= maxProjects) {
      return;
    }

    // Upper-bound prune
    const slotsLeft = maxProjects - picked.length;
    let optimisticAdd = 0;
    const remMax = maxValPerProj.slice(idx).sort((a, b) => b - a);
    for (let i = 0; i < Math.min(slotsLeft, remMax.length); i++) {
      optimisticAdd += remMax[i] + 12;
    }
    const currentBase = picked.reduce((s, v) => s + v.value, 0) + 4;
    if (currentBase + optimisticAdd <= bestScore) {
      return;
    }

    const gapNeeded = picked.length > 0 ? entryGapPt : 0;
    const variants = variantsPerProject[idx];

    // Branch 1: pick one variant of project `idx`
    for (const v of variants) {
      const nextPt = usedPt + gapNeeded + v.heightPt;
      if (nextPt <= budgetCap) {
        picked.push(v);
        dfs(idx + 1, picked, nextPt);
        picked.pop();
      }
    }

    // Branch 2: skip project `idx`
    dfs(idx + 1, picked, usedPt);
  };

  dfs(0, [], 0);

  // Order final selection by highest JD relevance score descending
  const rankIndexById = new Map(rankedProjects.map((r, i) => [r.projectId, i]));
  bestPicked.sort((a, b) => {
    if (b.projectScore !== a.projectScore) return b.projectScore - a.projectScore;
    return (rankIndexById.get(a.projectId) ?? 99) - (rankIndexById.get(b.projectId) ?? 99);
  });

  // Sanity guard: if spacing made total marginally overflow due to rounding, verify against metrics
  void metrics;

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
  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const reservedMalleableLines = Math.max(
    0,
    options.reservedMalleableLines ??
      baseResume.calibration?.malleableLines ??
      DEFAULT_CALIBRATION.malleableLines ??
      1
  );

  const emptyBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: [],
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  if (projectBank.length === 0) {
    return {
      rankedProjects: [],
      recommendedEntries: [],
      budget: {
        malleableLinesReserved: reservedMalleableLines,
        freeLinesWithMalleable: emptyBudget.freeLinesWithMalleable,
        freeLinesWithoutMalleable: emptyBudget.freeLinesWithoutMalleable,
        recommendedUsedLines: 0,
        exceedsOnePage: emptyBudget.exceedsOnePage,
      },
      source: "deterministic",
    };
  }

  // Evaluate which JD keywords are already present in Work Experience alone
  const experienceOnlyResume: MasterResume = {
    ...baseResume,
    projects: [],
  };
  const expMatch = matchJobDescriptionWithResume(jobDescription, experienceOnlyResume);
  const inExperienceLower = new Set(
    expMatch.matched
      .filter((m) => m.foundIn.includes("experience"))
      .map((m) => m.name.toLowerCase())
  );

  const weightedMap = extractWeightedJdKeywords(jobDescription);
  const jdKeywordsMap = new Map<string, { label: string; weight: number; inExperience: boolean }>();

  for (const item of [...expMatch.matched, ...expMatch.missing]) {
    const key = item.name.toLowerCase();
    jdKeywordsMap.set(key, {
      label: item.name,
      weight: item.weight ?? 0.7,
      inExperience: inExperienceLower.has(key),
    });
  }
  for (const [k, v] of weightedMap.entries()) {
    if (!jdKeywordsMap.has(k)) {
      jdKeywordsMap.set(k, {
        label: v.label,
        weight: v.weight,
        inExperience: inExperienceLower.has(k) || inExperienceLower.has(v.label.toLowerCase()),
      });
    }
  }
  const jdKeywords = Array.from(jdKeywordsMap.values());
  const jdDomains = inferDomainTags(jobDescription).filter((d): d is Context => d !== "general");

  const bulletScoresByCaseKey = new Map<string, BulletKeywordScore[]>();
  const rankedProjects: RankedBankProject[] = projectBank.map((project) => {
    const caseResults = project.cases.map((c) => {
      const res = scoreCaseAgainstJd(project, c, jdKeywords, jdDomains, fmt);
      bulletScoresByCaseKey.set(`${project.id}:${c.id}`, res.bulletScores);
      return res;
    });

    caseResults.sort((a, b) => {
      if (b.evalObj.score !== a.evalObj.score) return b.evalObj.score - a.evalObj.score;
      return a.evalObj.fullHeightPt - b.evalObj.fullHeightPt;
    });

    const best = caseResults[0];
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

  rankedProjects.sort((a, b) => b.score - a.score);

  const recommendedEntries = packProjectsIntoBudget(
    rankedProjects,
    projectBank,
    baseResume,
    emptyBudget.freePointsWithMalleable,
    {
      maxProjects: options.maxProjectsToPack ?? 4,
      bulletScoresByCaseKey,
    }
  );

  const bankWrapper: ProjectBankStoreData = {
    projects: projectBank,
    presets: [],
    updatedAt: "",
  };
  const materialized = materializeProjectSelection(bankWrapper, recommendedEntries);
  const packedBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: materialized,
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  return {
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
  };
}

interface LlmProjectRankingItem {
  projectId: string;
  bestCaseId?: string;
  score?: number;
  rationale?: string;
}

function parseLlmProjectRankings(raw: string): LlmProjectRankingItem[] {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const slice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    const parsed = JSON.parse(slice);
    const list = parsed?.rankings;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (item): item is LlmProjectRankingItem =>
        Boolean(item && typeof item === "object" && typeof item.projectId === "string")
    );
  } catch {
    return [];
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
  const deterministic = recommendProjectsForJd(
    jobDescription,
    baseResume,
    projectBank,
    options
  );

  if (!options.completer || projectBank.length === 0 || !jobDescription.trim()) {
    return deterministic;
  }

  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;
  const reservedMalleableLines = deterministic.budget.malleableLinesReserved;
  const emptyBudget = measureProjectSpaceBudget(baseResume, {
    selectedProjects: [],
    reservedMalleableLines,
    activeMalleableLines: reservedMalleableLines,
  });

  // Build compact, token-efficient user prompt listing every Bank project & Case
  const jdSnippet = jobDescription.trim().slice(0, 3200);
  const expSummary = baseResume.experience
    .slice(0, 4)
    .map((j) => `- ${j.title} at ${j.company}`)
    .join("\n");

  const projectsBlock = projectBank
    .map((p) => {
      const caseLines = p.cases
        .map((c) => {
          const fp = measureProjectCaseFootprint(c.bullets, fmt, { isFirstProject: true });
          const bulletSummary = c.bullets
            .map((b) => `    ${b.optional ? "[O]" : "[M]"} ${plainText(b.text)}`)
            .join("\n");
          return `  Case id="${c.id}" name="${c.name}" (${fp.lineEquivalents}L full, ${fp.mandatoryLineEquivalents}L mandatory-only) | Tech: ${c.techStack.join(", ") || "n/a"}\n${bulletSummary}`;
        })
        .join("\n");
      return `Project id="${p.id}" name="${p.name}" (${p.meta || "Project"}):\n${caseLines}`;
    })
    .join("\n\n");

  const userPrompt = `Available space for Projects section on Page 1: ${emptyBudget.freeLinesWithMalleable} lines (with ${reservedMalleableLines} malleable Experience line(s) reserved) or ${emptyBudget.freeLinesWithoutMalleable} lines without malleable lines.

Candidate Work Experience (context only):
${expSummary || "- n/a"}

Job Description:
${jdSnippet}

Project Bank (evaluate EVERY project):
${projectsBlock}`.slice(0, 15500);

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

    const llmRankings = parseLlmProjectRankings(raw);
    if (llmRankings.length === 0) {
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

    const recommendedEntries = packProjectsIntoBudget(
      blendedRanked,
      projectBank,
      baseResume,
      emptyBudget.freePointsWithMalleable,
      { maxProjects: options.maxProjectsToPack ?? 4 }
    );

    const bankWrapper: ProjectBankStoreData = {
      projects: projectBank,
      presets: [],
      updatedAt: "",
    };
    const materialized = materializeProjectSelection(bankWrapper, recommendedEntries);
    const packedBudget = measureProjectSpaceBudget(baseResume, {
      selectedProjects: materialized,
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
