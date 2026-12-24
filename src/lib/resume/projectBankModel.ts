import type {
  BankProject,
  Bullet,
  MasterResume,
  Project,
  ProjectBankStoreData,
  ProjectCase,
  ProjectPreset,
  ProjectSelectionEntry,
} from "./types";
import { uid } from "./utils";

export function emptyProjectBank(): ProjectBankStoreData {
  return {
    projects: [],
    presets: [],
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeProjectNameKey(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function normalizeBullet(raw: unknown): Bullet | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Partial<Bullet>;
  const text = typeof b.text === "string" ? b.text : "";
  return {
    id: typeof b.id === "string" && b.id.trim() ? b.id : uid("b"),
    text,
    tools: Array.isArray(b.tools) ? b.tools.filter((x): x is string => typeof x === "string") : [],
    metrics: Array.isArray(b.metrics)
      ? b.metrics.filter((x): x is string => typeof x === "string")
      : [],
    optional: Boolean(b.optional),
  };
}

function normalizeProjectCase(raw: unknown, idx: number): ProjectCase | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<ProjectCase>;
  const bullets = Array.isArray(c.bullets)
    ? c.bullets.map(normalizeBullet).filter((b): b is Bullet => Boolean(b))
    : [];
  return {
    id: typeof c.id === "string" && c.id.trim() ? c.id : uid("case"),
    name: typeof c.name === "string" && c.name.trim() ? c.name.trim() : `Case ${idx + 1}`,
    techStack: Array.isArray(c.techStack)
      ? c.techStack.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [],
    bullets,
    ...(typeof c.note === "string" && c.note.trim() ? { note: c.note.trim() } : {}),
  };
}

function normalizeBankProject(raw: unknown): BankProject | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<BankProject> & { techStack?: string[]; bullets?: Bullet[] };
  const now = new Date().toISOString();

  let cases: ProjectCase[] = Array.isArray(p.cases)
    ? p.cases
        .map((c, idx) => normalizeProjectCase(c, idx))
        .filter((c): c is ProjectCase => Boolean(c))
    : [];

  if (cases.length === 0) {
    const fallbackCaseId = uid("case");
    cases = [
      {
        id: fallbackCaseId,
        name: "Case 1",
        techStack: Array.isArray(p.techStack)
          ? p.techStack.filter((x): x is string => typeof x === "string")
          : [],
        bullets: Array.isArray(p.bullets)
          ? p.bullets.map(normalizeBullet).filter((b): b is Bullet => Boolean(b))
          : [],
      },
    ];
  }

  const defaultCaseId =
    typeof p.defaultCaseId === "string" && cases.some((c) => c.id === p.defaultCaseId)
      ? p.defaultCaseId
      : cases[0].id;

  return {
    id: typeof p.id === "string" && p.id.trim() ? p.id : uid("bp"),
    name: typeof p.name === "string" && p.name.trim() ? p.name.trim() : "Untitled Project",
    url: typeof p.url === "string" ? p.url : "",
    ...(typeof p.linkIcon === "string" ? { linkIcon: p.linkIcon } : {}),
    ...(Array.isArray(p.links) && p.links.length > 0 ? { links: p.links } : {}),
    meta: typeof p.meta === "string" ? p.meta : "",
    ...(Array.isArray(p.tags) && p.tags.length > 0 ? { tags: p.tags } : {}),
    cases,
    defaultCaseId,
    createdAt: typeof p.createdAt === "string" ? p.createdAt : now,
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : now,
  };
}

function normalizeSelectionEntry(
  raw: unknown,
  projectById: Map<string, BankProject>
): ProjectSelectionEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Partial<ProjectSelectionEntry>;
  if (typeof e.projectId !== "string" || !e.projectId.trim()) return null;
  const proj = projectById.get(e.projectId);
  if (!proj) return null;

  const caseObj = proj.cases.find((c) => c.id === e.caseId) ?? proj.cases[0];
  if (!caseObj) return null;

  const optionalIds = new Set(caseObj.bullets.filter((b) => b.optional).map((b) => b.id));
  const excludedOptionalBulletIds = Array.isArray(e.excludedOptionalBulletIds)
    ? e.excludedOptionalBulletIds.filter(
        (id): id is string => typeof id === "string" && optionalIds.has(id)
      )
    : [];

  return {
    projectId: proj.id,
    caseId: caseObj.id,
    excludedOptionalBulletIds,
  };
}

function normalizePreset(
  raw: unknown,
  projectById: Map<string, BankProject>
): ProjectPreset | null {
  if (!raw || typeof raw !== "object") return null;
  const pr = raw as Partial<ProjectPreset>;
  const now = new Date().toISOString();
  const entries = Array.isArray(pr.entries)
    ? pr.entries
        .map((entry) => normalizeSelectionEntry(entry, projectById))
        .filter((e): e is ProjectSelectionEntry => Boolean(e))
    : [];
  return {
    id: typeof pr.id === "string" && pr.id.trim() ? pr.id : uid("pset"),
    name: typeof pr.name === "string" && pr.name.trim() ? pr.name.trim() : "Saved Set",
    entries,
    ...(pr.isDefault ? { isDefault: true } : {}),
    createdAt: typeof pr.createdAt === "string" ? pr.createdAt : now,
    updatedAt: typeof pr.updatedAt === "string" ? pr.updatedAt : now,
  };
}

export function normalizeProjectBankData(raw: unknown): ProjectBankStoreData {
  if (!raw || typeof raw !== "object") return emptyProjectBank();
  const obj = raw as Partial<ProjectBankStoreData>;
  const projects = Array.isArray(obj.projects)
    ? obj.projects
        .map(normalizeBankProject)
        .filter((p): p is BankProject => Boolean(p))
    : [];
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const presets = Array.isArray(obj.presets)
    ? obj.presets
        .map((pr) => normalizePreset(pr, projectById))
        .filter((pr): pr is ProjectPreset => Boolean(pr))
    : [];
  const activePresetId =
    typeof obj.activePresetId === "string" && presets.some((p) => p.id === obj.activePresetId)
      ? obj.activePresetId
      : undefined;

  return {
    projects,
    presets,
    ...(activePresetId ? { activePresetId } : {}),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
  };
}

/**
 * Converts a standard MasterResume `Project` into a `BankProject` with `Case 1`.
 */
export function convertResumeProjectToBankProject(proj: Project): BankProject {
  const now = new Date().toISOString();
  const caseId = proj.bankCaseId || uid("case");
  const bullets: Bullet[] = (proj.bullets || []).map((b) => ({
    ...structuredClone(b),
    optional: Boolean(b.optional),
  }));
  return {
    id: proj.bankProjectId || proj.id || uid("bp"),
    name: proj.name || "Untitled Project",
    url: proj.url || "",
    ...(proj.linkIcon ? { linkIcon: proj.linkIcon } : {}),
    ...(proj.links && proj.links.length > 0 ? { links: structuredClone(proj.links) } : {}),
    meta: proj.meta || "",
    ...(proj.tags && proj.tags.length > 0 ? { tags: [...proj.tags] } : {}),
    cases: [
      {
        id: caseId,
        name: "Case 1",
        techStack: [...(proj.techStack || [])],
        bullets,
      },
    ],
    defaultCaseId: caseId,
    createdAt: now,
    updatedAt: now,
  };
}

export function findMatchingBankProject(
  bank: ProjectBankStoreData,
  resumeProj: Pick<Project, "id" | "name" | "bankProjectId">
): BankProject | undefined {
  if (resumeProj.bankProjectId) {
    const byLink = bank.projects.find((p) => p.id === resumeProj.bankProjectId);
    if (byLink) return byLink;
  }
  const byId = bank.projects.find((p) => p.id === resumeProj.id);
  if (byId) return byId;

  const key = normalizeProjectNameKey(resumeProj.name);
  if (!key) return undefined;
  return bank.projects.find((p) => normalizeProjectNameKey(p.name) === key);
}

/**
 * Merges projects from a Master Resume (or newly imported `.tex`) into the Shared Project Bank
 * without deleting or overwriting existing Bank projects or their custom Cases.
 */
export function mergeResumeProjectsIntoBank(
  bank: ProjectBankStoreData,
  resumeProjects: Project[]
): { bank: ProjectBankStoreData; addedCount: number; linkedProjects: Project[] } {
  const nextProjects = structuredClone(bank.projects);
  const workingBank: ProjectBankStoreData = {
    ...structuredClone(bank),
    projects: nextProjects,
  };
  let addedCount = 0;
  const linkedProjects: Project[] = [];

  for (const proj of resumeProjects) {
    const existing = findMatchingBankProject(workingBank, proj);
    if (existing) {
      linkedProjects.push({
        ...proj,
        bankProjectId: existing.id,
        bankCaseId:
          proj.bankCaseId && existing.cases.some((c) => c.id === proj.bankCaseId)
            ? proj.bankCaseId
            : existing.defaultCaseId,
      });
    } else {
      const created = convertResumeProjectToBankProject(proj);
      nextProjects.push(created);
      addedCount++;
      linkedProjects.push({
        ...proj,
        bankProjectId: created.id,
        bankCaseId: created.defaultCaseId,
      });
    }
  }

  return {
    bank: {
      ...workingBank,
      projects: nextProjects,
      updatedAt: addedCount > 0 ? new Date().toISOString() : bank.updatedAt,
    },
    addedCount,
    linkedProjects,
  };
}

/**
 * Seeds an empty Project Bank from all unique projects across the user's Master Resumes
 * and creates an initial default Pre-Configured Set matching the active resume's projects.
 */
export function seedProjectBankFromResumes(
  currentBank: ProjectBankStoreData,
  resumes: MasterResume[],
  activeResumeId?: string
): { bank: ProjectBankStoreData; seeded: boolean } {
  if (currentBank.projects.length > 0) {
    return { bank: currentBank, seeded: false };
  }

  let bank = emptyProjectBank();
  const activeResume =
    resumes.find((r) => r.id === activeResumeId) || resumes[0] || null;

  const orderedResumes = activeResume
    ? [activeResume, ...resumes.filter((r) => r.id !== activeResume.id)]
    : resumes;

  for (const r of orderedResumes) {
    if (!r.projects || r.projects.length === 0) continue;
    const merged = mergeResumeProjectsIntoBank(bank, r.projects);
    bank = merged.bank;
  }

  if (bank.projects.length === 0) {
    return { bank: currentBank, seeded: false };
  }

  if (activeResume && activeResume.projects.length > 0) {
    const entries: ProjectSelectionEntry[] = [];
    for (const p of activeResume.projects) {
      const match = findMatchingBankProject(bank, p);
      if (match && !entries.some((e) => e.projectId === match.id)) {
        entries.push({
          projectId: match.id,
          caseId: match.defaultCaseId,
          excludedOptionalBulletIds: [],
        });
      }
    }
    if (entries.length > 0) {
      const now = new Date().toISOString();
      const presetId = uid("pset");
      bank.presets = [
        {
          id: presetId,
          name: "Default Set",
          entries,
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        },
      ];
      bank.activePresetId = presetId;
    }
  }

  bank.updatedAt = new Date().toISOString();
  return { bank, seeded: true };
}

function projectContentSignature(
  name: string,
  techStack: string[],
  bullets: Bullet[]
): string {
  const nameKey = normalizeProjectNameKey(name);
  const stackKey = techStack
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");
  const bulletsKey = bullets
    .map((b) => b.text.trim().toLowerCase())
    .filter(Boolean)
    .join("||");
  return `${nameKey}::${stackKey}::${bulletsKey}`;
}

/**
 * Builds a combined Project Bank candidate pool merging the user's Shared Project Bank
 * with every project across ALL of their Master Resumes (without modifying or losing
 * any existing Bank projects or Cases).
 *
 * If two resumes contain different versions of the same project (different bullets or
 * tech stack), both versions are included in the pool with distinct IDs so the AI scan
 * can choose the best-fitting version and combination within the free line budget.
 */
export function buildCombinedProjectBankFromResumes(
  bank: ProjectBankStoreData,
  resumes: MasterResume[]
): ProjectBankStoreData {
  const nextProjects = structuredClone(bank.projects);
  const existingIds = new Set(nextProjects.map((p) => p.id));
  const existingSignatures = new Set<string>();

  for (const bp of nextProjects) {
    for (const c of bp.cases) {
      existingSignatures.add(projectContentSignature(bp.name, c.techStack, c.bullets));
    }
  }

  for (let rIdx = 0; rIdx < resumes.length; rIdx++) {
    const resume = resumes[rIdx];
    const resumeTag = resume.name?.trim() || `Resume ${rIdx + 1}`;
    for (let pIdx = 0; pIdx < (resume.projects || []).length; pIdx++) {
      const proj = resume.projects[pIdx];
      if (!proj || !proj.name?.trim()) continue;
      const sig = projectContentSignature(proj.name, proj.techStack || [], proj.bullets || []);
      if (existingSignatures.has(sig)) continue;

      const converted = convertResumeProjectToBankProject(proj);
      let candidateId = converted.id;
      if (existingIds.has(candidateId)) {
        const suffix = (resume.id || `r${rIdx}`).replace(/[^a-zA-Z0-9_-]/g, "");
        candidateId = `${converted.id}__${suffix}_${pIdx}`;
      }
      const sameNameExists = nextProjects.some(
        (existing) =>
          normalizeProjectNameKey(existing.name) === normalizeProjectNameKey(converted.name)
      );
      const decoratedMeta =
        sameNameExists && resumeTag
          ? converted.meta
            ? `${converted.meta} · ${resumeTag}`
            : resumeTag
          : converted.meta;

      nextProjects.push({
        ...converted,
        id: candidateId,
        meta: decoratedMeta,
      });
      existingIds.add(candidateId);
      existingSignatures.add(sig);
    }
  }

  return {
    ...bank,
    projects: nextProjects,
  };
}

export function getCaseForBankProject(
  project: BankProject,
  caseId?: string | null
): ProjectCase {
  if (caseId) {
    const found = project.cases.find((c) => c.id === caseId);
    if (found) return found;
  }
  const def = project.cases.find((c) => c.id === project.defaultCaseId);
  return def || project.cases[0];
}

/**
 * Materializes a BankProject + chosen Case + optional-bullet exclusions into a standard
 * `Project` compatible with `latex.ts`, `exportPdf.ts`, and `agentsQueue.ts`.
 * Mandatory bullets (`!b.optional`) are ALWAYS included.
 */
export function materializeProjectFromBank(
  bankProject: BankProject,
  caseId?: string | null,
  excludedOptionalBulletIds: string[] = []
): Project {
  const chosenCase = getCaseForBankProject(bankProject, caseId);
  const excludedSet = new Set(excludedOptionalBulletIds);

  const activeBullets = chosenCase.bullets
    .filter((b) => !b.optional || !excludedSet.has(b.id))
    .map((b) => structuredClone(b));

  return {
    id: bankProject.id,
    bankProjectId: bankProject.id,
    bankCaseId: chosenCase.id,
    name: bankProject.name,
    url: bankProject.url,
    ...(bankProject.linkIcon ? { linkIcon: bankProject.linkIcon } : {}),
    ...(bankProject.links && bankProject.links.length > 0
      ? { links: structuredClone(bankProject.links) }
      : {}),
    techStack: [...chosenCase.techStack],
    meta: bankProject.meta,
    ...(bankProject.tags && bankProject.tags.length > 0
      ? { tags: [...bankProject.tags] }
      : {}),
    bullets: activeBullets,
  };
}

export function materializeProjectSelection(
  bank: ProjectBankStoreData,
  entries: ProjectSelectionEntry[]
): Project[] {
  const byId = new Map(bank.projects.map((p) => [p.id, p]));
  const out: Project[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (seen.has(entry.projectId)) continue;
    const bp = byId.get(entry.projectId);
    if (!bp) continue;
    seen.add(entry.projectId);
    out.push(
      materializeProjectFromBank(bp, entry.caseId, entry.excludedOptionalBulletIds)
    );
  }
  return out;
}

export function applyProjectSelectionToResume(
  resume: MasterResume,
  bank: ProjectBankStoreData,
  entries: ProjectSelectionEntry[]
): MasterResume {
  const next = structuredClone(resume);
  const materialized = materializeProjectSelection(bank, entries);
  next.projects = materialized;
  if (materialized.length > 0) {
    if (next.sections && !next.sections.includes("projects")) {
      next.sections = [...next.sections, "projects"];
    }
  } else if (next.sections) {
    next.sections = next.sections.filter((s) => s !== "projects");
  }
  return next;
}

/**
 * Extracts `ProjectSelectionEntry[]` representing which Bank projects are currently ON a MasterResume.
 */
export function getSelectionEntriesFromMasterResume(
  resume: MasterResume,
  bank: ProjectBankStoreData
): ProjectSelectionEntry[] {
  const entries: ProjectSelectionEntry[] = [];
  const seen = new Set<string>();

  for (const proj of resume.projects || []) {
    const bp = findMatchingBankProject(bank, proj);
    if (!bp || seen.has(bp.id)) continue;
    seen.add(bp.id);

    const caseObj = getCaseForBankProject(bp, proj.bankCaseId);
    const activeBulletTexts = new Set(proj.bullets.map((b) => b.text.trim()));
    const excludedOptionalBulletIds = caseObj.bullets
      .filter((b) => b.optional && !activeBulletTexts.has(b.text.trim()))
      .map((b) => b.id);

    entries.push({
      projectId: bp.id,
      caseId: caseObj.id,
      excludedOptionalBulletIds,
    });
  }

  return entries;
}
