import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  applyLarpMutationsToResume,
  packProjectsIntoBudget,
  recommendProjectsForJd,
  recommendProjectsForJdAsync,
  runLarpAlignmentPipeline,
} from "../../larpEngine";
import { countCompiledPdfPages, generateResumePdfBytes } from "../../exportPdf";
import { reconstructLatexResume } from "../../latex";
import {
  measureProjectCaseFootprint,
  measureProjectSpaceBudget,
} from "../../layoutMeasure";
import {
  applyProjectSelectionToResume,
  buildCombinedProjectBankFromResumes,
  emptyProjectBank,
  materializeProjectFromBank,
  materializeProjectSelection,
  mergeResumeProjectsIntoBank,
  normalizeProjectBankData,
  normalizeProjectNameKey,
  seedProjectBankFromResumes,
} from "../../projectBankModel";
import type { BankProject, MasterResume, ProjectBankStoreData } from "../../types";

const fixturesDir = path.join(process.cwd(), "src/lib/resume/larp/__fixtures__");
const masterResume = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, "masterResume.json"), "utf8")
) as MasterResume;

function makeSampleBank(): BankProject[] {
  const now = "2026-12-02T00:00:00.000Z";
  return [
    {
      id: "bp-fullstack",
      name: "HireMe Platform",
      url: "https://github.com/example/hireme",
      meta: "Full-Stack Web App",
      cases: [
        {
          id: "case-fs-full",
          name: "Full-Stack 3B",
          techStack: ["TypeScript", "Next.js", "React", "PostgreSQL", "Redis"],
          bullets: [
            {
              id: "b-fs-1",
              text: "Built a **TypeScript** and **Next.js** web platform with **PostgreSQL** and **Redis** caching for real-time workflows.",
              tools: ["TypeScript", "Next.js", "PostgreSQL", "Redis"],
              metrics: [],
              optional: false,
            },
            {
              id: "b-fs-2",
              text: "Designed responsive **React** dashboards and **REST APIs** supporting live multi-tab synchronization across clients.",
              tools: ["React", "REST APIs"],
              metrics: [],
              optional: false,
            },
            {
              id: "b-fs-3",
              text: "Configured **GitHub Actions** CI/CD pipelines and automated **Jest** regression tests prior to every release.",
              tools: ["GitHub Actions", "Jest"],
              metrics: [],
              optional: true,
            },
          ],
        },
        {
          id: "case-fs-compact",
          name: "Compact 1B",
          techStack: ["TypeScript", "React", "PostgreSQL"],
          bullets: [
            {
              id: "b-fs-c1",
              text: "Engineered a **TypeScript**, **React**, and **PostgreSQL** recruitment app with live sync.",
              tools: ["TypeScript", "React", "PostgreSQL"],
              metrics: [],
              optional: false,
            },
          ],
        },
      ],
      defaultCaseId: "case-fs-full",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "bp-systems",
      name: "Rover Autonomy Stack",
      url: "https://github.com/example/rover",
      meta: "Robotics · Systems",
      cases: [
        {
          id: "case-sys-cpp",
          name: "C++ / ROS 2",
          techStack: ["C++", "ROS 2", "Linux", "CMake", "Docker"],
          bullets: [
            {
              id: "b-sys-1",
              text: "Implemented real-time **C++** and **ROS 2** path planning nodes running on **Linux** with **CMake** builds.",
              tools: ["C++", "ROS 2", "Linux", "CMake"],
              metrics: [],
              optional: false,
            },
            {
              id: "b-sys-2",
              text: "Containerized hardware-in-the-loop simulation tests in **Docker** for repeatable regression checks.",
              tools: ["Docker"],
              metrics: [],
              optional: true,
            },
          ],
        },
      ],
      defaultCaseId: "case-sys-cpp",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "bp-ml",
      name: "Vision Pipeline",
      url: "https://github.com/example/vision",
      meta: "ML / Computer Vision",
      cases: [
        {
          id: "case-ml-py",
          name: "PyTorch / FastAPI",
          techStack: ["Python", "PyTorch", "FastAPI", "Docker", "AWS"],
          bullets: [
            {
              id: "b-ml-1",
              text: "Trained **PyTorch** object detectors in **Python** and served inference over **FastAPI** on **AWS**.",
              tools: ["PyTorch", "Python", "FastAPI", "AWS"],
              metrics: [],
              optional: false,
            },
            {
              id: "b-ml-2",
              text: "Packaged reproducible evaluation benchmarks in **Docker** with automated precision-recall reporting.",
              tools: ["Docker"],
              metrics: [],
              optional: true,
            },
          ],
        },
        {
          id: "case-ml-web",
          name: "Full-Stack ML",
          techStack: ["Python", "TypeScript", "Next.js", "FastAPI", "PostgreSQL"],
          bullets: [
            {
              id: "b-ml-w1",
              text: "Built a **Next.js** and **TypeScript** labeling portal backed by **FastAPI** and **PostgreSQL**.",
              tools: ["Next.js", "TypeScript", "FastAPI", "PostgreSQL"],
              metrics: [],
              optional: false,
            },
          ],
        },
      ],
      defaultCaseId: "case-ml-py",
      createdAt: now,
      updatedAt: now,
    },
  ];
}

describe("Project Bank Mode, Multi-Case Store & Automatic Layout Measurement", () => {
  it("normalizes empty project bank cleanly with zero projects or presets", () => {
    const empty = emptyProjectBank();
    assert.deepEqual(empty.projects, []);
    assert.deepEqual(empty.presets, []);
  });

  it("seeds Project Bank from Master Resumes and preserves existing Bank Cases on .tex merge", () => {
    const empty = emptyProjectBank();
    const { bank: seededBank, seeded } = seedProjectBankFromResumes(
      empty,
      [masterResume],
      masterResume.id
    );
    assert.equal(seeded, true);
    assert.equal(seededBank.projects.length, masterResume.projects.length);
    assert.equal(seededBank.presets.length, 1);
    assert.equal(seededBank.presets[0].name, "Default Set");

    // Add a second Case to the first bank project, then merge a new imported project
    const withExtraCase: ProjectBankStoreData = structuredClone(seededBank);
    withExtraCase.projects[0].cases.push({
      id: "case-custom-2",
      name: "Compact Case",
      techStack: ["Go", "Docker"],
      bullets: [],
    });

    const merged = mergeResumeProjectsIntoBank(withExtraCase, [
      masterResume.projects[0],
      {
        id: "new-imported-proj",
        name: "Brand New Imported Project",
        url: "",
        techStack: ["Rust"],
        meta: "2026",
        bullets: [
          {
            id: "b-imp-1",
            text: "Built an async **Rust** TCP proxy with low-overhead framing.",
            tools: ["Rust"],
            metrics: [],
          },
        ],
      },
    ]);

    assert.equal(merged.addedCount, 1);
    assert.equal(merged.bank.projects.length, seededBank.projects.length + 1);
    // Custom Case 2 on existing project must remain intact
    assert.equal(merged.bank.projects[0].cases.length, 2);
  });

  it("materializes chosen Case while always keeping mandatory bullets and excluding only optional ones", () => {
    const bank = makeSampleBank();
    const fullStack = bank[0];

    // Attempt to exclude both a mandatory bullet (b-fs-1) and an optional bullet (b-fs-3)
    const mat = materializeProjectFromBank(fullStack, "case-fs-full", [
      "b-fs-1",
      "b-fs-3",
    ]);

    assert.deepEqual(mat.techStack, ["TypeScript", "Next.js", "React", "PostgreSQL", "Redis"]);
    // b-fs-1 is mandatory so it MUST stay; b-fs-3 is optional so it MUST be excluded
    assert.deepEqual(
      mat.bullets.map((b) => b.id),
      ["b-fs-1", "b-fs-2"]
    );

    // Switching to Compact Case swaps techStack and bullets completely
    const matCompact = materializeProjectFromBank(fullStack, "case-fs-compact", []);
    assert.deepEqual(matCompact.techStack, ["TypeScript", "React", "PostgreSQL"]);
    assert.equal(matCompact.bullets.length, 1);
  });

  it("computes automatic space WITH and WITHOUT malleable lines and detects 1-page spillover", () => {
    const baseWithoutProjects: MasterResume = {
      ...structuredClone(masterResume),
      calibration: { oneLineMax: 108, twoLineMax: 216, malleableLines: 2 },
      projects: [],
    };

    const budgetEmpty = measureProjectSpaceBudget(baseWithoutProjects, {
      selectedProjects: [],
      reservedMalleableLines: 2,
      activeMalleableLines: 2,
    });

    assert.ok(budgetEmpty.freeLinesWithoutMalleable >= budgetEmpty.freeLinesWithMalleable);
    assert.ok(
      Math.abs(
        budgetEmpty.freeLinesWithoutMalleable - budgetEmpty.freeLinesWithMalleable - 2
      ) <= 0.25,
      `Expected ~2L delta between with/without malleable, got ${budgetEmpty.freeLinesWithoutMalleable} vs ${budgetEmpty.freeLinesWithMalleable}`
    );

    // Create an intentionally oversized projects list that spills onto page 2
    const hugeProjects = Array.from({ length: 8 }, (_, idx) => ({
      id: `huge-${idx}`,
      name: `Oversized Project #${idx + 1}`,
      url: "",
      meta: "2026",
      techStack: ["TypeScript", "React", "Node.js"],
      bullets: [
        {
          id: `hb-${idx}-1`,
          text: "Engineered a comprehensive distributed data processing platform handling high-throughput telemetry streams across multiple availability zones with full fault recovery.",
          tools: ["TypeScript"],
          metrics: [],
        },
        {
          id: `hb-${idx}-2`,
          text: "Implemented end-to-end observability dashboards, automated alerting, schema migrations, and zero-downtime deployment pipelines across staging and production clusters.",
          tools: ["React"],
          metrics: [],
        },
      ],
    }));

    const overflowBudget = measureProjectSpaceBudget(baseWithoutProjects, {
      selectedProjects: hugeProjects,
      reservedMalleableLines: 2,
      activeMalleableLines: 2,
    });
    assert.equal(overflowBudget.exceedsOnePage, true);
    assert.ok(overflowBudget.overflowLinesCurrent > 0);
    assert.ok(overflowBudget.estimatedPageCount >= 2);

    // Verify compiled PDF page counter agrees on 2+ pages
    const oversizedResume: MasterResume = {
      ...baseWithoutProjects,
      projects: hugeProjects,
    };
    const pdfBytes = generateResumePdfBytes(oversizedResume);
    assert.ok(countCompiledPdfPages(pdfBytes) >= 2);
  });

  it("ranks projects & Cases for a JD, trims optional bullets to fit budget, and keeps mandatory bullets", () => {
    const bank = makeSampleBank();
    const fullStackJd = `
      Senior Full-Stack Software Engineer
      Requirements:
      - Strong TypeScript, React, Next.js, PostgreSQL, Redis, REST APIs, and GraphQL experience.
      - FastAPI or Node.js backend service development.
    `;

    const rec = recommendProjectsForJd(fullStackJd, masterResume, bank, {
      reservedMalleableLines: 1,
    });

    assert.equal(rec.rankedProjects.length, 3);
    assert.equal(rec.rankedProjects[0].projectId, "bp-fullstack");
    // Vision Pipeline's Full-Stack ML case should outscore its pure PyTorch case for a Full-Stack JD
    const mlRank = rec.rankedProjects.find((r) => r.projectId === "bp-ml");
    assert.ok(mlRank);
    assert.equal(mlRank.recommendedCaseId, "case-ml-web");
    assert.equal(rec.budget.exceedsOnePage, false);

    // Tighten budget to exactly fit bp-fullstack mandatory-only (not full 3 bullets)
    const fullFp = measureProjectCaseFootprint(bank[0].cases[0].bullets, masterResume.format, {
      isFirstProject: true,
    });
    const tightBudgetPt = (fullFp.mandatoryHeightPt + fullFp.totalHeightPt) / 2;
    const packedTight = packProjectsIntoBudget(
      rec.rankedProjects,
      bank,
      masterResume,
      tightBudgetPt
    );
    assert.ok(packedTight.length >= 1);
    const fsPick = packedTight.find((e) => e.projectId === "bp-fullstack");
    if (fsPick && fsPick.caseId === "case-fs-full") {
      // Optional bullet b-fs-3 must be trimmed to fit tight budget; mandatory bullets never excluded
      assert.ok(fsPick.excludedOptionalBulletIds.includes("b-fs-3"));
      assert.ok(!fsPick.excludedOptionalBulletIds.includes("b-fs-1"));
      assert.ok(!fsPick.excludedOptionalBulletIds.includes("b-fs-2"));
    }
  });

  it("supports hybrid LLM project ranking with strict ID validation and fail-soft fallback", async () => {
    const bank = makeSampleBank();
    const systemsJd = `
      Robotics Systems Engineer (C++ / Linux / ROS 2)
      Build real-time autonomous navigation nodes in C++, ROS 2, Linux, CMake, and Docker.
    `;

    const mockCompleter = async () =>
      JSON.stringify({
        rankings: [
          {
            projectId: "bp-systems",
            bestCaseId: "case-sys-cpp",
            score: 96,
            rationale: "Direct match for C++, ROS 2, Linux, and CMake autonomy stack.",
          },
          {
            projectId: "bp-ml",
            bestCaseId: "case-ml-py",
            score: 74,
            rationale: "Complementary computer vision and Docker evaluation experience.",
          },
          {
            projectId: "hallucinated-id",
            bestCaseId: "fake",
            score: 100,
            rationale: "Should be ignored safely.",
          },
        ],
      });

    const asyncRec = await recommendProjectsForJdAsync(systemsJd, masterResume, bank, {
      completer: mockCompleter,
      reservedMalleableLines: 1,
    });

    assert.equal(asyncRec.source, "llm");
    assert.equal(asyncRec.rankedProjects[0].projectId, "bp-systems");
    assert.equal(
      asyncRec.rankedProjects.some((r) => r.projectId === "hallucinated-id"),
      false
    );
    assert.match(asyncRec.rankedProjects[0].rationale, /ROS 2/);

    // Broken LLM response fails soft cleanly to deterministic
    const fallbackRec = await recommendProjectsForJdAsync(systemsJd, masterResume, bank, {
      completer: async () => "not-json-at-all",
      reservedMalleableLines: 1,
    });
    assert.equal(fallbackRec.source, "deterministic");
    assert.equal(fallbackRec.rankedProjects[0].projectId, "bp-systems");
  });

  it("restricts malleable bullets to Work Experience and skips project bullet rewrites in Project Bank mode, while leaving Stable mode untouched", () => {
    const bank = makeSampleBank();
    const jd = `
      Full-Stack Engineer
      Required: TypeScript, React, Next.js, PostgreSQL, Redis, Docker, Agile, Jira, CI/CD.
    `;

    // 1. Project Bank Mode ON
    const bankRun = runLarpAlignmentPipeline(jd, masterResume, {
      mode: "framing",
      focusedRecommendations: true,
      projectBankMode: true,
      projectBank: bank,
    });

    assert.ok(bankRun.projectRecommendation, "projectRecommendation should be populated");
    for (const mb of bankRun.malleableBullets) {
      assert.equal(
        mb.targetContainerKind,
        "experience",
        `Malleable bullet must target experience only, got ${mb.targetContainerKind}`
      );
    }
    for (const bp of bankRun.bulletProposals) {
      assert.equal(
        bp.containerKind,
        "experience",
        `Step 3 bullet rewrite must skip projects in Project Bank mode, got ${bp.containerKind}`
      );
    }

    // 2. Apply materialized projects cleanly into tailored resume & verify LaTeX reconstruction
    const bankStore: ProjectBankStoreData = { projects: bank, presets: [], updatedAt: "" };
    const materialized = materializeProjectSelection(
      bankStore,
      bankRun.projectRecommendation.recommendedEntries
    );
    const tailored = applyLarpMutationsToResume(
      masterResume,
      bankRun,
      new Set(bankRun.bulletProposals.map((b) => b.bulletId)),
      true,
      new Set(bankRun.malleableBullets.slice(0, 1).map((m) => m.id)),
      undefined,
      undefined,
      undefined,
      materialized
    );
    assert.equal(tailored.projects.length, materialized.length);
    const tex = reconstructLatexResume(tailored);
    assert.ok(tex.includes("\\begin{document}"));

    // Selecting zero projects cleanly omits PROJECTS section
    const noProjResume = applyProjectSelectionToResume(masterResume, bankStore, []);
    assert.equal(noProjResume.projects.length, 0);

    // 3. Stable Mode (default) does NOT emit projectRecommendation
    const stableRun = runLarpAlignmentPipeline(jd, masterResume, {
      mode: "framing",
      focusedRecommendations: true,
    });
    assert.equal(stableRun.projectRecommendation, undefined);
  });

  it("keeps Sets completely independent and preserves Custom (undefined activePresetId) and newly added Cases", () => {
    const bankProjects = makeSampleBank();
    const now = "2026-12-02T00:00:00.000Z";
    const bank: ProjectBankStoreData = {
      projects: bankProjects,
      presets: [
        {
          id: "set-1",
          name: "Set 1",
          isDefault: true,
          entries: [
            { projectId: "bp-fullstack", caseId: "case-fs-full", excludedOptionalBulletIds: [] },
            { projectId: "bp-systems", caseId: "case-sys-cpp", excludedOptionalBulletIds: [] },
          ],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "set-2",
          name: "Set 2",
          entries: [
            { projectId: "bp-fullstack", caseId: "case-fs-compact", excludedOptionalBulletIds: [] },
            { projectId: "bp-systems", caseId: "case-sys-cpp", excludedOptionalBulletIds: [] },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ],
      activePresetId: undefined,
      updatedAt: now,
    };

    // Normalizing with activePresetId: undefined must NOT snap back to isDefault preset
    const normalizedCustom = normalizeProjectBankData(bank);
    assert.equal(normalizedCustom.activePresetId, undefined);

    // Removing bp-systems from Set 1 leaves Set 2 completely untouched
    const afterRemoveFromSet1: ProjectBankStoreData = normalizeProjectBankData({
      ...bank,
      activePresetId: "set-1",
      presets: bank.presets.map((pr) =>
        pr.id === "set-1"
          ? { ...pr, entries: pr.entries.filter((e) => e.projectId !== "bp-systems") }
          : pr
      ),
    });
    assert.equal(afterRemoveFromSet1.presets[0].entries.length, 1);
    assert.equal(afterRemoveFromSet1.presets[1].entries.length, 2);
    assert.equal(afterRemoveFromSet1.presets[1].entries[0].caseId, "case-fs-compact");

    // Adding a new Case to bp-fullstack keeps existing Cases and Set 2's chosen Case intact
    const withCase3: ProjectBankStoreData = normalizeProjectBankData({
      ...afterRemoveFromSet1,
      projects: afterRemoveFromSet1.projects.map((p) =>
        p.id === "bp-fullstack"
          ? {
              ...p,
              cases: [
                ...p.cases,
                { id: "case-fs-3", name: "Case 3", techStack: ["Go"], bullets: [] },
              ],
              defaultCaseId: "case-fs-3",
            }
          : p
      ),
    });
    const fsProj = withCase3.projects.find((p) => p.id === "bp-fullstack");
    assert.equal(fsProj?.cases.length, 3);
    assert.equal(withCase3.presets[1].entries[0].caseId, "case-fs-compact");
  });

  it("pools projects across all master resumes without data loss and never packs duplicate versions of the same project", () => {
    const baseBank: ProjectBankStoreData = {
      projects: makeSampleBank(),
      presets: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const mlResume: MasterResume = {
      ...structuredClone(masterResume),
      id: "master-ml",
      name: "ML Resume",
      projects: [
        {
          id: "p-repolens-ml",
          name: "RepoLens",
          url: "https://github.com/LaxExe/repolens",
          meta: "ML RAG Tool",
          techStack: ["Python", "PyTorch", "PostgreSQL", "pgvector"],
          bullets: [
            {
              id: "b-rl-ml-1",
              text: "Built a codebase **RAG** engine in **Python** and **PyTorch** using **pgvector** embeddings.",
              tools: ["Python", "PyTorch", "pgvector"],
              metrics: [],
            },
          ],
        },
        {
          id: "p-ml-extra",
          name: "Distributed Feature Store",
          url: "",
          meta: "Infra Project",
          techStack: ["Python", "Redis", "PostgreSQL", "Docker"],
          bullets: [
            {
              id: "b-fs-1",
              text: "Engineered a low-latency **Redis** and **PostgreSQL** feature store deployed via **Docker**.",
              tools: ["Redis", "PostgreSQL", "Docker"],
              metrics: [],
            },
          ],
        },
      ],
    };

    const sweResume: MasterResume = {
      ...structuredClone(masterResume),
      id: "master-swe",
      name: "General SWE",
      projects: [
        {
          id: "p-repolens-swe",
          name: "RepoLens",
          url: "https://github.com/LaxExe/repolens",
          meta: "Developer Tool",
          techStack: ["TypeScript", "Next.js", "FastAPI", "PostgreSQL"],
          bullets: [
            {
              id: "b-rl-swe-1",
              text: "Built a **TypeScript** and **Next.js** codebase explorer backed by **FastAPI** and **PostgreSQL**.",
              tools: ["TypeScript", "Next.js", "FastAPI", "PostgreSQL"],
              metrics: [],
            },
          ],
        },
      ],
    };

    const combined = buildCombinedProjectBankFromResumes(baseBank, [mlResume, sweResume]);

    // Original bank projects remain untouched
    assert.ok(combined.projects.some((p) => p.id === "bp-fullstack"));
    assert.ok(combined.projects.some((p) => p.id === "bp-systems"));
    assert.ok(combined.projects.some((p) => p.id === "bp-ml"));
    // Both distinct RepoLens versions + Distributed Feature Store are pooled
    const repoLensVersions = combined.projects.filter(
      (p) => normalizeProjectNameKey(p.name) === "repolens"
    );
    assert.equal(repoLensVersions.length, 2);
    assert.ok(combined.projects.some((p) => p.name === "Distributed Feature Store"));

    // Combination packer must never select both RepoLens versions together
    const jd = `
      Backend & ML Engineer
      Build Python, FastAPI, PostgreSQL, pgvector, Redis, Docker, and Next.js systems.
    `;
    const rec = recommendProjectsForJd(jd, masterResume, combined.projects, {
      reservedMalleableLines: 0,
    });
    const pickedNames = rec.recommendedEntries
      .map((e) => combined.projects.find((p) => p.id === e.projectId)?.name ?? "")
      .map(normalizeProjectNameKey);
    assert.equal(
      new Set(pickedNames).size,
      pickedNames.length,
      "Recommended combination must not contain duplicate versions of the same project"
    );
    assert.equal(rec.budget.exceedsOnePage, false);
  });
});
