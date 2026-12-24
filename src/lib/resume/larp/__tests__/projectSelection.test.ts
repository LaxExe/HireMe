import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  packProjectsIntoBudget,
  recommendProjectsForJd,
  recommendProjectsForJdAsync,
} from "../../larpEngine";
import { measureProjectCaseFootprint } from "../../layoutMeasure";
import type { BankProject, Bullet, MasterResume } from "../../types";

const masterResume = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), "src/lib/resume/larp/__fixtures__/masterResume.json"),
    "utf8"
  )
) as MasterResume;

const bullet = (id: string, text: string, optional = false): Bullet => ({
  id,
  text,
  tools: [],
  metrics: [],
  optional,
});

const project = (id: string, techStack: string[], bullets: Bullet[]): BankProject => ({
  id,
  name: id,
  url: "",
  meta: "",
  cases: [{ id: `${id}-case`, name: "Case 1", techStack, bullets }],
  defaultCaseId: `${id}-case`,
  createdAt: "",
  updatedAt: "",
});

const rank = (jd: string, bank: BankProject[]) =>
  recommendProjectsForJd(jd, masterResume, bank).rankedProjects;

describe("Project selection relevance", () => {
  it("scores a project the same whichever spelling of a technology it uses", () => {
    const jd = "Backend Engineer\nRequirements:\n- PostgreSQL, Kubernetes, Go, Node.js";
    const [a, b] = rank(jd, [
      project("short", ["Postgres", "k8s", "Golang", "NodeJS"], [bullet("s1", "Built a service.")]),
      project("canonical", ["PostgreSQL", "Kubernetes", "Go", "Node.js"], [
        bullet("c1", "Built a service."),
      ]),
    ]);
    assert.equal(a.score, b.score);
    assert.deepEqual(a.matchedKeywords, b.matchedKeywords);
    assert.equal(new Set(a.matchedKeywords).size, 4);
  });

  it("does not treat a related tool as the one the JD named", () => {
    const ranked = rank("Engineer\nRequirements:\n- pytest", [
      project("jest", ["Jest"], [bullet("j1", "Built a tool.")]),
      project("pytest", ["pytest"], [bullet("p1", "Built a tool.")]),
    ]);
    assert.equal(ranked[0].projectId, "pytest");
    assert.deepEqual(ranked[0].matchedKeywords, ["pytest"]);
    assert.deepEqual(ranked[1].matchedKeywords, []);
  });

  it("counts REST APIs once and ignores ordinary uses of ambiguous words", () => {
    const [match] = rank("Engineer\nRequirements:\n- REST APIs", [
      project("api", ["REST APIs"], [bullet("a1", "Built a service.")]),
    ]);
    assert.deepEqual(match.matchedKeywords, ["REST APIs"]);

    const [prose] = rank("Engineer\nRequirements:\n- Experience with Go", [
      project("prose", [], [bullet("x1", "Helped new users go from signup to first use.")]),
    ]);
    assert.deepEqual(prose.matchedKeywords, []);
  });

  it("recognizes a niche tool that only the project tech stack knows about", () => {
    const [top] = rank("Engineer\nRequirements:\n- Experience with Qdrant", [
      project("other", ["Zustand"], [bullet("o1", "Built a tool.")]),
      project("vector", ["Qdrant"], [bullet("v1", "Built a tool.")]),
    ]);
    assert.equal(top.projectId, "vector");
    assert.deepEqual(top.matchedKeywords, ["Qdrant"]);
  });

  it("ranks a full match above a partial match instead of tying at the ceiling", () => {
    const all = [
      "TypeScript", "React", "Next.js", "PostgreSQL", "Redis",
      "GraphQL", "Docker", "AWS", "Kafka", "Terraform",
    ];
    const ranked = rank(`Engineer\nRequirements:\n- ${all.join(", ")}`, [
      project("partial", all.slice(5), [bullet("p1", "Built it.")]),
      project("full", all, [bullet("f1", "Built it.")]),
    ]);
    assert.equal(ranked[0].projectId, "full");
    assert.ok(ranked[0].score > ranked[1].score);
  });
});

describe("Project selection packing", () => {
  const jd = "Engineer\nRequirements:\n- Redis, Kafka";
  const bank = [
    project("cache", ["Redis"], [
      bullet("core", "Built a cache."),
      bullet("relevant", "Tuned **Redis** eviction and **Kafka** consumers for ingest.", true),
      bullet("irrelevant", "Wrote a short onboarding guide for new contributors.", true),
    ]),
  ];

  it("drops the least relevant optional bullet first on both the instant and LLM paths", async () => {
    const completer = async () =>
      JSON.stringify({
        rankings: [
          { projectId: "cache", bestCaseId: "cache-case", score: 90, rationale: "Relevant caching work." },
        ],
      });

    let sawPartialTrim = false;
    for (let reservedMalleableLines = 0; reservedMalleableLines <= 20; reservedMalleableLines++) {
      const options = { reservedMalleableLines };
      const instant = recommendProjectsForJd(jd, masterResume, bank, options);
      const llm = await recommendProjectsForJdAsync(jd, masterResume, bank, { ...options, completer });
      assert.equal(llm.source, "llm");
      for (const run of [instant, llm]) {
        const excluded = run.recommendedEntries[0]?.excludedOptionalBulletIds ?? [];
        if (excluded.length === 1) {
          sawPartialTrim = true;
          assert.deepEqual(excluded, ["irrelevant"]);
        }
      }
    }
    assert.ok(sawPartialTrim, "expected at least one budget that trims exactly one bullet");
  });

  it("prefers one strong project over two weak ones when only one option fits", () => {
    const strong = project("strong", ["Redis"], [
      bullet("s1", "Built one part of it."),
      bullet("s2", "Built another part of it."),
      bullet("s3", "Built a third part of it."),
      bullet("s4", "Built a fourth part of it."),
    ]);
    const weak = ["weak1", "weak2"].map((id) => project(id, [], [bullet(`${id}-b`, "Built it.")]));
    const toRanked = (p: BankProject, score: number) => {
      const fp = measureProjectCaseFootprint(p.cases[0].bullets, masterResume.format, {
        isFirstProject: true,
      });
      return {
        projectId: p.id,
        projectName: p.name,
        score,
        recommendedCaseId: p.cases[0].id,
        rationale: "",
        matchedKeywords: [],
        source: "deterministic" as const,
        cases: [
          {
            caseId: p.cases[0].id,
            caseName: "Case 1",
            techStack: [],
            score,
            matchedKeywords: [],
            fullBulletLines: fp.bulletLines,
            mandatoryBulletLines: fp.mandatoryBulletLines,
            fullLineEquivalents: fp.lineEquivalents,
            mandatoryLineEquivalents: fp.mandatoryLineEquivalents,
            fullHeightPt: fp.totalHeightPt,
            mandatoryHeightPt: fp.mandatoryHeightPt,
            optionalBulletCount: 0,
          },
        ],
      };
    };
    const ranked = [toRanked(strong, 90), ...weak.map((p) => toRanked(p, 45))];
    const picks = packProjectsIntoBudget(
      ranked,
      [strong, ...weak],
      masterResume,
      ranked[0].cases[0].fullHeightPt + 1
    );
    assert.deepEqual(picks.map((p) => p.projectId), ["strong"]);
  });

  it("keeps a long JD's requirements and the strongest projects in the LLM prompt", async () => {
    const longJd = `Engineer\n${"We are a friendly company. ".repeat(200)}\nRequirements:\n- Redis, Kafka`;
    const filler = Array.from({ length: 30 }, (_, i) =>
      project(`filler${i}`, [], [bullet(`f${i}`, "Worked on something unrelated. ".repeat(25))])
    );
    let prompt = "";
    await recommendProjectsForJdAsync(longJd, masterResume, [...filler, ...bank], {
      completer: async (p) => {
        prompt = p.user;
        return "{}";
      },
    });
    assert.match(prompt, /- Redis, Kafka/);
    assert.match(prompt, /Project id="cache"/);
    assert.ok(prompt.length <= 15500);
  });
});
