export type DomainContext =
  | "backend"
  | "frontend"
  | "infra"
  | "systems"
  | "ml"
  | "general";

export interface Bullet {
  id: string;
  /** Text with `**bold**` markers preserved from the source resume. */
  text: string;
  tools: string[];
  metrics: string[];
  /** When true, this bullet is optional/removable during Project Bank auto-packing or Preview catering. Defaults to false (mandatory). */
  optional?: boolean;
}

export interface Job {
  id: string;
  title: string;
  company: string;
  companyUrl: string;
  /** Preserved FontAwesome icon macro from LaTeX, e.g. `\faLink` or `\faExternalLink*`. */
  companyIcon?: string;
  location: string;
  dates: string;
  bullets: Bullet[];
  /** True if parsed from a separate Leadership & Extracurriculars section. */
  isLeadership?: boolean;
  /** Optional domain tags (auto-inferred via DOMAIN_HINTS and user-editable). */
  tags?: DomainContext[];
  /** Persistent default 1-line malleable bullet shared across all job applications for this role. */
  defaultMalleableBullet?: string;
}

export interface ProjectLink {
  id: string;
  label: string;
  url: string;
  /** Optional FontAwesome icon macro from LaTeX, e.g. `\faGithub` or `\faLink`. */
  icon?: string;
}

export interface Project {
  id: string;
  name: string;
  url: string;
  /** Preserved FontAwesome icon macro from LaTeX, e.g. `\faGithub` or `\faLink`. */
  linkIcon?: string;
  /** Additional links for the project (e.g. GitHub, Write-up, Demo). */
  links?: ProjectLink[];
  techStack: string[];
  meta: string;
  bullets: Bullet[];
  /** Optional domain tags (auto-inferred via DOMAIN_HINTS and user-editable). */
  tags?: DomainContext[];
  /** Persistent default 1-line malleable bullet shared across all job applications for this role. */
  defaultMalleableBullet?: string;
  /** Optional linkage to a Shared Project Bank project and Case. */
  bankProjectId?: string;
  bankCaseId?: string;
  /** When false, this project is pinned on the resume (not swappable by AI Pick). Defaults to true. */
  selectable?: boolean;
}

export interface ProjectCase {
  id: string;
  name: string;
  techStack: string[];
  bullets: Bullet[];
  note?: string;
}

export interface BankProject {
  id: string;
  name: string;
  url: string;
  linkIcon?: string;
  links?: ProjectLink[];
  meta: string;
  tags?: DomainContext[];
  cases: ProjectCase[];
  defaultCaseId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSelectionEntry {
  projectId: string;
  caseId: string;
  /** Optional bullet IDs inside the chosen Case that are toggled OFF. Mandatory bullets are always included. */
  excludedOptionalBulletIds: string[];
}

export interface ProjectPreset {
  id: string;
  name: string;
  entries: ProjectSelectionEntry[];
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBankStoreData {
  projects: BankProject[];
  presets: ProjectPreset[];
  activePresetId?: string;
  updatedAt: string;
}

export interface Education {
  id: string;
  institution: string;
  /** Optional link for the institution website. */
  url?: string;
  location: string;
  degree: string;
  dates: string;
  /** Optional relevant coursework text. */
  relevantCoursework?: string;
  /** Optional other info (awards, scholarships, honors attached to education). */
  other?: string;
  bullets?: Bullet[];
}

export interface Skill {
  id: string;
  name: string;
}

export interface SkillCategory {
  id: string;
  name: string;
  skills: Skill[];
}

export interface ContactLink {
  id: string;
  kind: "linkedin" | "github" | "website" | "other";
  label: string;
  url: string;
  /** Preserved FontAwesome icon macro from LaTeX, e.g. `\faLinkedin`, `\faGlobe`, `\faGithub`. */
  icon?: string;
}

export interface Contact {
  name: string;
  location: string;
  phone: string;
  email: string;
  links: ContactLink[];
}

export interface Award {
  id: string;
  title: string;
  date: string;
  description: string;
}

export interface CalibrationConfig {
  /** Maximum character length of a single full line in LaTeX. */
  oneLineMax: number;
  /** Maximum character length of a full two-line bullet in LaTeX. */
  twoLineMax: number;
  /** Number of new 1-line LARP bullet points allowed to be synthesized into the single best-fitting role or project. */
  malleableLines?: number;
  /** Optional manual override for available free bullet lines in the Projects section (disables automatic height estimation). */
  freeProjectBulletLines?: number;
  /** Optional maximum number of projects to fit into the Projects section. */
  maxProjects?: number;
}

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  oneLineMax: 108,
  twoLineMax: 216,
  malleableLines: 1,
};

export type ResumeSectionKey =
  | "contact"
  | "education"
  | "skills"
  | "experience"
  | "projects"
  | "awards";

export type OrderableResumeSectionKey = Exclude<ResumeSectionKey, "contact">;

export const ORDERABLE_RESUME_SECTIONS: readonly OrderableResumeSectionKey[] = [
  "education",
  "skills",
  "experience",
  "projects",
  "awards",
] as const;

export function getOrderedResumeSections(
  resume?: MasterResume | null
): OrderableResumeSectionKey[] {
  const rawOrder =
    resume?.format?.sectionStyle?.order ?? DEFAULT_RESUME_FORMAT.sectionStyle.order;
  const seen = new Set<OrderableResumeSectionKey>();
  const result: OrderableResumeSectionKey[] = [];

  for (const key of rawOrder) {
    if (
      key !== "contact" &&
      (ORDERABLE_RESUME_SECTIONS as readonly string[]).includes(key) &&
      !seen.has(key)
    ) {
      seen.add(key);
      result.push(key);
    }
  }

  for (const fallback of ORDERABLE_RESUME_SECTIONS) {
    if (!seen.has(fallback)) {
      seen.add(fallback);
      result.push(fallback);
    }
  }

  return result;
}

export function reorderResumeSections(
  resume: MasterResume,
  fromKey: OrderableResumeSectionKey,
  toKey: OrderableResumeSectionKey
): ResumeFormat {
  const baseFormat: ResumeFormat = resume.format
    ? structuredClone(resume.format)
    : structuredClone(DEFAULT_RESUME_FORMAT);
  const current = getOrderedResumeSections(resume);
  const srcIdx = current.indexOf(fromKey);
  const dstIdx = current.indexOf(toKey);
  if (srcIdx >= 0 && dstIdx >= 0 && srcIdx !== dstIdx) {
    const next = [...current];
    const [moved] = next.splice(srcIdx, 1);
    next.splice(dstIdx, 0, moved);
    baseFormat.sectionStyle = {
      ...baseFormat.sectionStyle,
      order: next,
    };
  }
  return baseFormat;
}

export interface ResumeFormat {
  paperSize: "letter" | "a4";
  baseFontSizePt: 10 | 11 | 12;
  fontFamily: "helvetica" | "noto-sans" | "sans" | "serif";
  fontScale: number;
  margins: {
    topIn: number;
    bottomIn: number;
    leftIn: number;
    rightIn: number;
  };
  lineSpread: number;
  mutedGray: number;
  headerStyle: {
    alignment: "center" | "left";
    nameSize: "Huge" | "LARGE" | "Large";
    nameBold: boolean;
    showIcons: boolean;
    underlineLinks: boolean;
    separator: "cdot" | "bar" | "bullet";
    useResumeLinkMacro?: boolean;
  };
  sectionStyle: {
    macroName?: string;
    uppercase: boolean;
    bold: boolean;
    size: "large" | "Large" | "normalsize";
    hasRule: boolean;
    ruleHeightPt: number;
    spaceAbovePt: number;
    spaceBelowPt: number;
    titles: Partial<Record<ResumeSectionKey, string>>;
    leadershipTitle?: string;
    order: ResumeSectionKey[];
  };
  entryStyle: {
    layout: "subheading-macro" | "hfill-italic";
    companyFirst: boolean;
    line2Bold: boolean;
    rightItalic: boolean;
    rightMuted: boolean;
    showLinkIcons: boolean;
    projectTechStyle: "muted" | "italic" | "plain";
    entrySpacingPt: number;
  };
  skillStyle: {
    layout: "compact-lines" | "itemize-bullets";
    colonInsideBold: boolean;
    smallText: boolean;
  };
  bulletStyle: {
    leftMarginIn: number;
    itemSepPt: number;
    topSepPt: number;
    smallText: boolean;
  };
}

export const DEFAULT_RESUME_FORMAT: ResumeFormat = {
  paperSize: "letter",
  baseFontSizePt: 11,
  fontFamily: "helvetica",
  fontScale: 0.95,
  margins: {
    topIn: 0.5,
    bottomIn: 0.5,
    leftIn: 0.5,
    rightIn: 0.5,
  },
  lineSpread: 1.05,
  mutedGray: 0.35,
  headerStyle: {
    alignment: "center",
    nameSize: "Huge",
    nameBold: true,
    showIcons: true,
    underlineLinks: true,
    separator: "cdot",
  },
  sectionStyle: {
    macroName: "section",
    uppercase: false,
    bold: true,
    size: "large",
    hasRule: true,
    ruleHeightPt: 0.5,
    spaceAbovePt: 6,
    spaceBelowPt: 3,
    titles: {
      education: "EDUCATION",
      skills: "TECHNICAL SKILLS",
      experience: "EXPERIENCE",
      projects: "PROJECTS",
      awards: "SCHOLARSHIPS & AWARDS",
    },
    order: ["education", "skills", "experience", "projects", "awards"],
  },
  entryStyle: {
    layout: "subheading-macro",
    companyFirst: false,
    line2Bold: false,
    rightItalic: false,
    rightMuted: true,
    showLinkIcons: true,
    projectTechStyle: "muted",
    entrySpacingPt: 4,
  },
  skillStyle: {
    layout: "compact-lines",
    colonInsideBold: false,
    smallText: true,
  },
  bulletStyle: {
    leftMarginIn: 0.15,
    itemSepPt: 2,
    topSepPt: 3,
    smallText: true,
  },
};

export interface MasterResume {
  /** Unique identifier for this master resume slot in a multi-resume collection. */
  id?: string;
  /** User-facing display name for this master resume (e.g. "Master Resume", "Systems / C++"). */
  name?: string;
  version: 1;
  updatedAt: string;
  calibration?: CalibrationConfig;
  /** Sections detected in the imported resume template. */
  sections?: ResumeSectionKey[];
  /** Extracted formatting and layout style from the uploaded LaTeX file. */
  format?: ResumeFormat;
  /** Original uploaded or generated LaTeX source for reference/reconstruction. */
  rawLatex?: string;
  /** ISO timestamp of when the LaTeX document was compiled or reconstructed. */
  latexGeneratedAt?: string;
  /** True when produced by the LARP study pipeline so it cannot be confused with an unedited base resume. */
  isSynthetic?: boolean;
  /** Metadata about the LARP study run that produced this synthetic resume. */
  syntheticMetadata?: {
    jdId?: string;
    mode: "framing" | "evidence";
    model?: string;
    promptVersion: string;
    timestamp: string;
    injectedClaimsCount: number;
  };
  /** User-defined default 1-line malleable bullets keyed by normalized company/container name or id, shared across all job applications. */
  defaultMalleableByContainer?: Record<string, string>;
  /** Per-resume list of Project / BankProject IDs marked non-selectable (pinned if on resume, excluded from AI Pick if off resume). */
  nonSelectableProjectIds?: string[];
  contact: Contact;
  education: Education[];
  skills: SkillCategory[];
  experience: Job[];
  projects: Project[];
  awards: Award[];
}

export function hasResumeSection(resume: MasterResume, key: ResumeSectionKey): boolean {
  const count =
    key === "contact"
      ? resume.contact.name ||
        resume.contact.email ||
        resume.contact.phone ||
        resume.contact.location ||
        resume.contact.links.length > 0
        ? 1
        : 0
      : key === "education"
      ? resume.education.length
      : key === "skills"
      ? resume.skills.length
      : key === "experience"
      ? resume.experience.length
      : key === "projects"
      ? resume.projects.length
      : (resume.awards ?? []).length;

  if (count > 0) return true;
  if (resume.sections) return resume.sections.includes(key);
  return key === "contact";
}

/**
 * Returns whether a project is selectable (swappable / AI-Pick eligible) for a specific resume.
 * Defaults to `true` (opt-out) when not explicitly marked non-selectable.
 */
export function isProjectSelectableForResume(
  resume: MasterResume | null | undefined,
  projectId: string
): boolean {
  if (!resume || !projectId) return true;
  if (resume.nonSelectableProjectIds?.includes(projectId)) return false;
  const onResume = (resume.projects || []).find(
    (p) => p.id === projectId || p.bankProjectId === projectId
  );
  if (onResume && onResume.selectable === false) return false;
  return true;
}

/**
 * Updates a project's per-resume `selectable` state across both `nonSelectableProjectIds`
 * and any matching entry in `resume.projects`.
 */
export function setProjectSelectableForResume(
  resume: MasterResume,
  projectId: string,
  selectable: boolean
): Pick<MasterResume, "projects" | "nonSelectableProjectIds"> {
  const currentNonSelectable = new Set(resume.nonSelectableProjectIds ?? []);
  const matchingOnResume = (resume.projects || []).find(
    (p) => p.id === projectId || p.bankProjectId === projectId
  );

  const relatedIds = new Set<string>([projectId]);
  if (matchingOnResume) {
    relatedIds.add(matchingOnResume.id);
    if (matchingOnResume.bankProjectId) relatedIds.add(matchingOnResume.bankProjectId);
  }

  for (const id of relatedIds) {
    if (selectable) currentNonSelectable.delete(id);
    else currentNonSelectable.add(id);
  }

  const nextProjects = (resume.projects || []).map((p) => {
    if (p.id === projectId || p.bankProjectId === projectId) {
      return { ...p, selectable };
    }
    return p;
  });

  return {
    projects: nextProjects,
    nonSelectableProjectIds: Array.from(currentNonSelectable),
  };
}

/**
 * Returns all projects currently on `resume` that are marked non-selectable (pinned).
 */
export function getPinnedProjectsForResume(resume: MasterResume | null | undefined): Project[] {
  if (!resume || !Array.isArray(resume.projects)) return [];
  return resume.projects.filter((p) => {
    if (p.selectable === false) return true;
    const id = p.bankProjectId || p.id;
    return Boolean(
      resume.nonSelectableProjectIds?.includes(id) ||
        resume.nonSelectableProjectIds?.includes(p.id)
    );
  });
}

export function emptyResume(meta?: { id?: string; name?: string }): MasterResume {
  return {
    ...(meta?.id ? { id: meta.id } : {}),
    ...(meta?.name ? { name: meta.name } : {}),
    version: 1,
    updatedAt: new Date().toISOString(),
    calibration: { ...DEFAULT_CALIBRATION },
    format: structuredClone(DEFAULT_RESUME_FORMAT),
    contact: { name: "", location: "", phone: "", email: "", links: [] },
    education: [],
    skills: [],
    experience: [],
    projects: [],
    awards: [],
  };
}
