import {
  DEFAULT_CALIBRATION,
  DEFAULT_RESUME_FORMAT,
  hasResumeSection,
  type BankProject,
  type Bullet,
  type MasterResume,
  type Project,
  type ProjectCase,
  type ResumeFormat,
  type ResumeSectionKey,
} from "./types";
import { parseMarkup } from "./utils";
import { HELVETICA_WIDTHS, countCompiledPdfPages } from "./exportPdf";
export { countCompiledPdfPages };

type FontVariant = "regular" | "bold" | "italic" | "boldItalic";

interface SimpleSpan {
  text: string;
  font: FontVariant;
}

function charWidthPt(ch: string, font: FontVariant, sizePt: number): number {
  const isBold = font === "bold" || font === "boldItalic";
  const pair = HELVETICA_WIDTHS[ch];
  const w1000 = pair ? (isBold ? pair[1] : pair[0]) : isBold ? 580 : 530;
  return (w1000 / 1000) * sizePt;
}

function measureTextPt(text: string, font: FontVariant, sizePt: number): number {
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += charWidthPt(text[i], font, sizePt);
  }
  return total;
}

function markupToSimpleSpans(markup: string): SimpleSpan[] {
  const links: { label: string }[] = [];
  const tokenized = markup.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|[^\s)]+)\)/g,
    (_, label) => {
      const idx = links.length;
      links.push({ label });
      return `\u0000LINK_${idx}\u0000`;
    }
  );

  const segments = parseMarkup(tokenized);
  const spans: SimpleSpan[] = [];

  for (const seg of segments) {
    const tokens = seg.text.split(/(\u0000LINK_\d+\u0000)/g);
    for (const t of tokens) {
      const match = t.match(/\u0000LINK_(\d+)\u0000/);
      if (match) {
        const link = links[Number(match[1])];
        const isBold = seg.bold || /\*\*[^*]+\*\*/.test(link.label);
        const cleanLabel = link.label.replace(/\*\*/g, "");
        spans.push({ text: cleanLabel, font: isBold ? "bold" : "regular" });
      } else if (t) {
        spans.push({ text: t, font: seg.bold ? "bold" : "regular" });
      }
    }
  }
  return spans;
}

function countWrappedLines(spans: SimpleSpan[], sizePt: number, maxWidthPt: number): number {
  const tokens: { text: string; widthPt: number }[] = [];
  for (const span of spans) {
    const parts = span.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({ text: part, widthPt: measureTextPt(part, span.font, sizePt) });
    }
  }

  let lineCount = 0;
  let currentLineLen = 0;
  let currentWidth = 0;

  for (const tok of tokens) {
    const isSpace = /^\s+$/.test(tok.text);
    if (currentLineLen === 0 && isSpace) continue;
    if (currentLineLen > 0 && currentWidth + tok.widthPt > maxWidthPt && !isSpace) {
      lineCount++;
      currentLineLen = 1;
      currentWidth = tok.widthPt;
    } else {
      currentLineLen++;
      currentWidth += tok.widthPt;
    }
  }
  if (currentLineLen > 0) lineCount++;
  return Math.max(1, lineCount);
}

interface LayoutMetrics {
  fmt: ResumeFormat;
  pageHeight: number;
  availableHeightPt: number;
  contentWidth: number;
  basePt: number;
  smallPt: number;
  sectionPt: number;
  namePt: number;
  bulletPt: number;
  indentPt: number;
  bulletAvailWidth: number;
  lineFactor: number;
  bulletLinePt: number;
  /** Point cost of 1 additional 1-line bullet (line height + itemSepPt). */
  lineUnitPt: number;
  sectionHeadingPt: number;
  projectHeaderRowPt: number;
}

export function getResumeLayoutMetrics(
  format: ResumeFormat = DEFAULT_RESUME_FORMAT
): LayoutMetrics {
  const fmt = format ?? DEFAULT_RESUME_FORMAT;
  const pageWidth = fmt.paperSize === "a4" ? 595.28 : 612;
  const pageHeight = fmt.paperSize === "a4" ? 841.89 : 792;
  const marginLeft = Math.max(24, fmt.margins.leftIn * 72);
  const marginRight = Math.max(24, fmt.margins.rightIn * 72);
  const marginTop = Math.max(24, fmt.margins.topIn * 72);
  const marginBottom = Math.max(24, fmt.margins.bottomIn * 72);
  const contentWidth = pageWidth - marginLeft - marginRight;
  const availableHeightPt = pageHeight - marginTop - marginBottom;

  const scale = fmt.fontScale || 1.0;
  const basePt = fmt.baseFontSizePt * scale;
  const smallPt = (fmt.baseFontSizePt - 1) * scale;
  const sectionPt = (fmt.baseFontSizePt + 1.2) * scale;
  const namePt =
    fmt.headerStyle.nameSize === "Huge"
      ? (fmt.baseFontSizePt + 7) * scale
      : fmt.headerStyle.nameSize === "LARGE"
      ? (fmt.baseFontSizePt + 5) * scale
      : (fmt.baseFontSizePt + 3) * scale;

  // LaTeX \usepackage[scaled=...]{helvet} scales glyph widths, NOT \baselineskip.
  // Match standard article class baselineskips (10pt -> 12/11, 11pt -> 13.6/12, 12pt -> 14.5/13.6).
  const baseLeadingPt =
    fmt.baseFontSizePt <= 10 ? 12.0 : fmt.baseFontSizePt === 11 ? 13.6 : 14.5;
  const smallLeadingPt =
    fmt.baseFontSizePt <= 10 ? 11.0 : fmt.baseFontSizePt === 11 ? 12.0 : 13.6;

  const bulletPt = fmt.bulletStyle.smallText ? smallPt : basePt;
  const baseIndentPt = Math.max(10, fmt.bulletStyle.leftMarginIn * 72);
  // In subheading-macro layout, \resumeItemListStart is nested inside \resumeSubHeadingListStart
  // (leftmargin=0.15in + nested itemize leftmarginii ~2.0em), narrowing the bullet text box.
  const nestedBulletIndentPt =
    fmt.entryStyle.layout === "subheading-macro" ? baseIndentPt + basePt * 1.9 : baseIndentPt;
  const indentPt = nestedBulletIndentPt;
  const bulletAvailWidth = Math.max(120, contentWidth - indentPt);
  const lineSpread = fmt.lineSpread || 1.0;
  const lineFactor = 1.2 * lineSpread;
  const bulletLinePt = (fmt.bulletStyle.smallText ? smallLeadingPt : baseLeadingPt) * lineSpread;
  const lineUnitPt = bulletLinePt + fmt.bulletStyle.itemSepPt;

  const spaceAbove = fmt.sectionStyle.spaceAbovePt ?? 7;
  const spaceBelow = fmt.sectionStyle.spaceBelowPt ?? 4;
  const sectionHeadingPt =
    spaceAbove + sectionPt * 0.95 + (fmt.sectionStyle.hasRule ? 4.5 : 0) + spaceBelow;
  const projectHeaderRowPt =
    (fmt.bulletStyle.smallText ? smallLeadingPt : baseLeadingPt) * lineSpread;

  return {
    fmt,
    pageHeight,
    availableHeightPt,
    contentWidth,
    basePt,
    smallPt,
    sectionPt,
    namePt,
    bulletPt,
    indentPt,
    bulletAvailWidth,
    lineFactor,
    bulletLinePt,
    lineUnitPt,
    sectionHeadingPt,
    projectHeaderRowPt,
  };
}

export function measureBulletWrappedLines(
  markup: string,
  format: ResumeFormat = DEFAULT_RESUME_FORMAT
): number {
  if (!markup || !markup.trim()) return 0;
  const m = getResumeLayoutMetrics(format);
  return countWrappedLines(markupToSimpleSpans(markup), m.bulletPt, m.bulletAvailWidth);
}

function measureBulletsBlockHeightPt(bullets: { text: string }[], m: LayoutMetrics): number {
  const nonEmpty = bullets.filter((b) => b.text && b.text.trim().length > 0);
  if (nonEmpty.length === 0) return 0;
  let h = m.fmt.bulletStyle.topSepPt;
  for (let i = 0; i < nonEmpty.length; i++) {
    const lines = countWrappedLines(
      markupToSimpleSpans(nonEmpty[i].text),
      m.bulletPt,
      m.bulletAvailWidth
    );
    h += lines * m.bulletLinePt;
    if (i + 1 < nonEmpty.length) {
      h += m.fmt.bulletStyle.itemSepPt;
    }
  }
  return h;
}

export interface ProjectCaseLineMetrics {
  /** Total wrapped text lines across active bullets only. */
  bulletLines: number;
  /** Mandatory-only bullet lines. */
  mandatoryBulletLines: number;
  /** Optional bullet lines. */
  optionalBulletLines: number;
  /** Total vertical points for this project entry (header + spacing + active bullets). */
  totalHeightPt: number;
  /** Mandatory-only vertical points for this project entry (header + spacing + mandatory bullets). */
  mandatoryHeightPt: number;
  /** Total height expressed in resume bullet line equivalents (includes header + spacing). */
  lineEquivalents: number;
  /** Mandatory-only height expressed in resume bullet line equivalents (includes header + spacing). */
  mandatoryLineEquivalents: number;
  /** Line count per bullet ID. */
  linesByBulletId: Record<string, number>;
}

/**
 * Measures the exact vertical footprint of a Project or ProjectCase in points and line equivalents,
 * including the project title/tech header row and inter-project spacing.
 */
export function measureProjectCaseFootprint(
  bullets: Bullet[],
  format: ResumeFormat = DEFAULT_RESUME_FORMAT,
  options?: { isFirstProject?: boolean; excludedOptionalBulletIds?: string[] }
): ProjectCaseLineMetrics {
  const m = getResumeLayoutMetrics(format);
  const isFirst = options?.isFirstProject ?? false;
  const excludedSet = new Set(options?.excludedOptionalBulletIds ?? []);

  const entryGap = isFirst ? 0 : m.fmt.entryStyle.entrySpacingPt;
  const linesByBulletId: Record<string, number> = {};

  const activeBullets: Bullet[] = [];
  const mandatoryBullets: Bullet[] = [];
  let bulletLines = 0;
  let mandatoryBulletLines = 0;
  let optionalBulletLines = 0;

  for (const b of bullets) {
    const lines = measureBulletWrappedLines(b.text, format);
    linesByBulletId[b.id] = lines;
    const isIncluded = !b.optional || !excludedSet.has(b.id);
    if (!b.optional) {
      mandatoryBullets.push(b);
      mandatoryBulletLines += lines;
    } else if (isIncluded) {
      optionalBulletLines += lines;
    }
    if (isIncluded) {
      activeBullets.push(b);
      bulletLines += lines;
    }
  }

  const totalHeightPt =
    entryGap + m.projectHeaderRowPt + measureBulletsBlockHeightPt(activeBullets, m);
  const mandatoryHeightPt =
    entryGap + m.projectHeaderRowPt + measureBulletsBlockHeightPt(mandatoryBullets, m);

  return {
    bulletLines,
    mandatoryBulletLines,
    optionalBulletLines,
    totalHeightPt: Number(totalHeightPt.toFixed(2)),
    mandatoryHeightPt: Number(mandatoryHeightPt.toFixed(2)),
    lineEquivalents: Number((totalHeightPt / m.lineUnitPt).toFixed(1)),
    mandatoryLineEquivalents: Number((mandatoryHeightPt / m.lineUnitPt).toFixed(1)),
    linesByBulletId,
  };
}

export function measureBankProjectCaseFootprint(
  _project: BankProject,
  projectCase: ProjectCase,
  format: ResumeFormat = DEFAULT_RESUME_FORMAT,
  options?: { isFirstProject?: boolean; excludedOptionalBulletIds?: string[] }
): ProjectCaseLineMetrics {
  return measureProjectCaseFootprint(projectCase.bullets, format, options);
}

function measureSectionHeightPt(
  resume: MasterResume,
  key: ResumeSectionKey,
  m: LayoutMetrics
): number {
  if (!hasResumeSection(resume, key)) return 0;

  if (key === "contact") {
    let h = 0;
    const { contact } = resume;
    if (contact.name) {
      h += m.namePt * 0.85 + 5;
    }
    const hasContactLine = Boolean(
      contact.location ||
        contact.phone ||
        contact.email ||
        (contact.links && contact.links.some((l) => l.label || l.url))
    );
    if (hasContactLine) {
      h += m.smallPt * m.lineFactor + 4;
    }
    return h;
  }

  if (key === "education" && resume.education.length > 0) {
    let h = m.sectionHeadingPt;
    const row1Pt = m.basePt;
    const row2Pt = m.fmt.entryStyle.line2Bold ? m.basePt : m.smallPt;
    resume.education.forEach((edu, idx) => {
      if (idx > 0) h += m.fmt.entryStyle.entrySpacingPt;
      h += row1Pt * m.lineFactor + row2Pt * 1.15;
      if (edu.relevantCoursework) {
        const cwSpans: SimpleSpan[] = [
          { text: "Relevant Coursework: ", font: "bold" },
          ...markupToSimpleSpans(edu.relevantCoursework),
        ];
        h += countWrappedLines(cwSpans, m.smallPt, m.contentWidth) * (m.smallPt * m.lineFactor);
      }
      if (edu.other) {
        const hasPrefix = /^(Awards?|Honours?|Honors?|Scholarships?|Other)\s*:\s*/i.exec(edu.other);
        const prefix = hasPrefix ? hasPrefix[1] : "Awards";
        const cleanOther = hasPrefix ? edu.other.slice(hasPrefix[0].length) : edu.other;
        const otherSpans: SimpleSpan[] = [
          { text: `${prefix}: `, font: "bold" },
          ...markupToSimpleSpans(cleanOther),
        ];
        h += countWrappedLines(otherSpans, m.smallPt, m.contentWidth) * (m.smallPt * m.lineFactor);
      }
      if (edu.bullets && edu.bullets.length > 0) {
        h += measureBulletsBlockHeightPt(edu.bullets, m);
      }
    });
    return h;
  }

  if (key === "skills" && resume.skills.length > 0) {
    let h = m.sectionHeadingPt + 1;
    const skillPt = m.fmt.skillStyle.smallText ? m.smallPt : m.basePt;
    const isBulletList = m.fmt.skillStyle.layout === "itemize-bullets";
    const indentPt = isBulletList ? m.indentPt : 0;
    const availWidth = m.contentWidth - indentPt;

    for (const cat of resume.skills) {
      if (!cat.name && cat.skills.length === 0) continue;
      const skillNames = cat.skills.map((s) => s.name).filter(Boolean).join(", ");
      const spans: SimpleSpan[] = [
        {
          text: m.fmt.skillStyle.colonInsideBold ? `${cat.name}: ` : cat.name,
          font: "bold",
        },
        ...(!m.fmt.skillStyle.colonInsideBold ? [{ text: ": ", font: "regular" as const }] : []),
        { text: skillNames, font: "regular" },
      ];
      h += countWrappedLines(spans, skillPt, availWidth) * (skillPt * m.lineFactor) + 1.5;
    }
    return h;
  }

  if (key === "experience" && resume.experience.length > 0) {
    let h = m.sectionHeadingPt;
    const row1Pt = m.basePt;
    const row2Pt = m.fmt.entryStyle.line2Bold ? m.basePt : m.smallPt;
    resume.experience.forEach((job, idx) => {
      if (idx > 0) h += m.fmt.entryStyle.entrySpacingPt;
      h += row1Pt * m.lineFactor + row2Pt * 1.15;
      h += measureBulletsBlockHeightPt(job.bullets, m);
    });
    return h;
  }

  if (key === "projects" && resume.projects.length > 0) {
    let h = m.sectionHeadingPt;
    resume.projects.forEach((proj, idx) => {
      if (idx > 0) h += m.fmt.entryStyle.entrySpacingPt;
      h += m.projectHeaderRowPt;
      h += measureBulletsBlockHeightPt(proj.bullets, m);
    });
    return h;
  }

  if (key === "awards" && (resume.awards ?? []).length > 0) {
    let h = m.sectionHeadingPt;
    const awardPt = m.fmt.bulletStyle.smallText ? m.smallPt : m.basePt;
    for (const award of resume.awards ?? []) {
      h += awardPt * m.lineFactor;
      if (award.description) {
        const descLines = countWrappedLines(
          [{ text: award.description, font: "regular" }],
          awardPt,
          m.bulletAvailWidth
        );
        h += descLines * (awardPt * m.lineFactor);
      }
      h += m.fmt.bulletStyle.itemSepPt;
    }
    return h;
  }

  return 0;
}

export interface ProjectSpaceBudget {
  /** Exact height of 1 resume bullet line in PDF points. */
  lineUnitPt: number;
  /** Total printable page height on page 1 in PDF points. */
  availablePageHeightPt: number;
  /** Vertical points used by Contact + Education + Skills + Experience + Awards (without malleable lines). */
  nonProjectsUsedPt: number;
  /** Vertical points required by the PROJECTS section heading (when >= 1 project is included). */
  projectsHeadingPt: number;
  /** Number of 1-line malleable Experience bullets reserved for the "with malleable" budget. */
  malleableLinesReserved: number;
  /** Free points available for project entries assuming `malleableLinesReserved` malleable lines will be added. */
  freePointsWithMalleable: number;
  /** Free line equivalents available for project entries WITH malleable lines reserved. */
  freeLinesWithMalleable: number;
  /** Free points available for project entries WITHOUT any malleable lines added. */
  freePointsWithoutMalleable: number;
  /** Free line equivalents available for project entries WITHOUT malleable lines. */
  freeLinesWithoutMalleable: number;
  /** Vertical points used by currently selected projects (0 when no projects selected). */
  projectsEntriesUsedPt: number;
  /** Vertical points permanently occupied by non-selectable (pinned) projects on this resume. */
  pinnedProjectsUsedPt: number;
  /** Line equivalents permanently occupied by non-selectable (pinned) projects on this resume. */
  pinnedProjectsUsedLines: number;
  /** Total vertical points used by the Projects section (heading + entries). */
  projectsTotalUsedPt: number;
  /** Selected project entries height in line equivalents (excluding section heading). */
  projectsUsedLines: number;
  /** Actual malleable lines currently active (accepted on Preview, or `malleableLinesReserved` on Operations/Experience). */
  activeMalleableLines: number;
  /** Total estimated height of the assembled resume with current active malleable lines & projects. */
  totalEstimatedHeightPt: number;
  /** Estimated page count (1, 2, ...). */
  estimatedPageCount: number;
  /** True when totalEstimatedHeightPt exceeds page 1 height. */
  exceedsOnePage: boolean;
  /** Remaining free lines on page 1 under current active malleable lines (>= 0). */
  remainingLinesCurrent: number;
  /** Spillover past page 1 in line equivalents (0 when fits on 1 page). */
  overflowLinesCurrent: number;
  /** True when the user manually set `calibration.freeProjectBulletLines` instead of using automatic estimation. */
  isManualBudget: boolean;
  /** Remaining free lines assuming planned malleable lines are included (negative means spillover). */
  deltaLinesWithMalleable: number;
  /** Remaining free lines assuming 0 malleable lines are included (negative means spillover). */
  deltaLinesWithoutMalleable: number;
}

/**
 * Automatically measures how much vertical space is available for the Projects section on Page 1:
 * - computes space WITH planned `malleableLines` reserved for Work Experience
 * - computes space WITHOUT malleable lines (showing exact extra room available)
 * - measures current selected projects & detects 1-page spillover live
 *
 * NOTE: Pass `baseResumeWithoutMalleable` (where `experience` does NOT yet include accepted malleable bullets)
 * alongside `selectedProjects`, `reservedMalleableLines` (from `calibration.malleableLines`),
 * and optional `activeMalleableLines` (defaults to `reservedMalleableLines`, or pass `acceptedMalleableIds.length` on Preview).
 */
export function measureProjectSpaceBudget(
  baseResumeWithoutMalleable: MasterResume,
  options?: {
    selectedProjects?: Project[];
    pinnedProjects?: Project[];
    reservedMalleableLines?: number;
    activeMalleableLines?: number;
  }
): ProjectSpaceBudget {
  const fmt = baseResumeWithoutMalleable.format ?? DEFAULT_RESUME_FORMAT;
  const m = getResumeLayoutMetrics(fmt);
  const reservedMalleableLines = Math.max(
    0,
    options?.reservedMalleableLines ??
      baseResumeWithoutMalleable.calibration?.malleableLines ??
      DEFAULT_CALIBRATION.malleableLines ??
      1
  );
  const activeMalleableLines = Math.max(
    0,
    options?.activeMalleableLines ?? reservedMalleableLines
  );

  // Measure every non-project section on the base resume
  const nonProjectKeys: ResumeSectionKey[] = [
    "contact",
    "education",
    "skills",
    "experience",
    "awards",
  ];
  let nonProjectsUsedPt = 0;
  for (const key of nonProjectKeys) {
    nonProjectsUsedPt += measureSectionHeightPt(baseResumeWithoutMalleable, key, m);
  }

  const projectsList = options?.selectedProjects ?? baseResumeWithoutMalleable.projects ?? [];
  let projectsEntriesUsedPt = 0;
  projectsList.forEach((proj, idx) => {
    if (idx > 0) projectsEntriesUsedPt += m.fmt.entryStyle.entrySpacingPt;
    projectsEntriesUsedPt += m.projectHeaderRowPt;
    projectsEntriesUsedPt += measureBulletsBlockHeightPt(proj.bullets, m);
  });

  const pinnedList = options?.pinnedProjects ?? [];
  let pinnedProjectsUsedPt = 0;
  pinnedList.forEach((proj, idx) => {
    if (idx > 0) pinnedProjectsUsedPt += m.fmt.entryStyle.entrySpacingPt;
    pinnedProjectsUsedPt += m.projectHeaderRowPt;
    pinnedProjectsUsedPt += measureBulletsBlockHeightPt(proj.bullets, m);
  });
  // If pinned projects exist, any additional selectable project placed after them incurs one inter-project gap
  const pinnedGapReservePt = pinnedList.length > 0 ? m.fmt.entryStyle.entrySpacingPt : 0;

  const projectsHeadingPt = m.sectionHeadingPt;
  const projectsTotalUsedPt =
    projectsList.length > 0 ? projectsHeadingPt + projectsEntriesUsedPt : 0;

  const malleableReservePt = reservedMalleableLines * m.lineUnitPt;
  const activeMalleablePt = activeMalleableLines * m.lineUnitPt;

  const manualFreeBulletLines = baseResumeWithoutMalleable.calibration?.freeProjectBulletLines;
  const hasManualBudget =
    typeof manualFreeBulletLines === "number" &&
    Number.isFinite(manualFreeBulletLines) &&
    manualFreeBulletLines >= 0;

  if (hasManualBudget) {
    const countProjectBulletLines = (list: Project[]) =>
      list.reduce(
        (sum, proj) =>
          sum +
          proj.bullets.reduce(
            (bSum, b) => bSum + measureBulletWrappedLines(b.text, fmt),
            0
          ),
        0
      );

    const selectedBulletLines = countProjectBulletLines(projectsList);
    const pinnedBulletLines = countProjectBulletLines(pinnedList);
    const freeWithoutMall = Math.max(0, manualFreeBulletLines - pinnedBulletLines);
    const freeWithMall = Math.max(0, freeWithoutMall - reservedMalleableLines);
    const usedTotalLines = selectedBulletLines + activeMalleableLines;
    const overflowLines = Math.max(0, usedTotalLines - manualFreeBulletLines);
    const exceeds = overflowLines > 0;
    const remaining = exceeds ? 0 : Math.max(0, manualFreeBulletLines - usedTotalLines);

    return {
      lineUnitPt: Number(m.lineUnitPt.toFixed(2)),
      availablePageHeightPt: Number(m.availableHeightPt.toFixed(2)),
      nonProjectsUsedPt: Number(nonProjectsUsedPt.toFixed(2)),
      projectsHeadingPt: Number(projectsHeadingPt.toFixed(2)),
      malleableLinesReserved: reservedMalleableLines,
      freePointsWithMalleable: Number((freeWithMall * m.lineUnitPt).toFixed(2)),
      freeLinesWithMalleable: Number(freeWithMall.toFixed(1)),
      freePointsWithoutMalleable: Number((freeWithoutMall * m.lineUnitPt).toFixed(2)),
      freeLinesWithoutMalleable: Number(freeWithoutMall.toFixed(1)),
      projectsEntriesUsedPt: Number(projectsEntriesUsedPt.toFixed(2)),
      pinnedProjectsUsedPt: Number(pinnedProjectsUsedPt.toFixed(2)),
      pinnedProjectsUsedLines: Number(pinnedBulletLines.toFixed(1)),
      projectsTotalUsedPt: Number(projectsTotalUsedPt.toFixed(2)),
      projectsUsedLines: Number(selectedBulletLines.toFixed(1)),
      activeMalleableLines,
      totalEstimatedHeightPt: Number(
        (nonProjectsUsedPt + activeMalleablePt + projectsTotalUsedPt).toFixed(2)
      ),
      estimatedPageCount: exceeds ? 2 : 1,
      exceedsOnePage: exceeds,
      remainingLinesCurrent: Number(remaining.toFixed(1)),
      overflowLinesCurrent: Number(overflowLines.toFixed(1)),
      isManualBudget: true,
      deltaLinesWithMalleable: Number(
        (manualFreeBulletLines - (selectedBulletLines + reservedMalleableLines)).toFixed(1)
      ),
      deltaLinesWithoutMalleable: Number(
        (manualFreeBulletLines - selectedBulletLines).toFixed(1)
      ),
    };
  }

  // Free space for selectable project entries (after accounting for the PROJECTS heading and any pinned projects)
  const rawFreeWithoutMalleable =
    m.availableHeightPt -
    nonProjectsUsedPt -
    projectsHeadingPt -
    pinnedProjectsUsedPt -
    pinnedGapReservePt;
  const rawFreeWithMalleable = rawFreeWithoutMalleable - malleableReservePt;

  const freePointsWithoutMalleable = Number(rawFreeWithoutMalleable.toFixed(2));
  const freePointsWithMalleable = Number(rawFreeWithMalleable.toFixed(2));

  const freeLinesWithoutMalleable = Number(
    Math.max(0, rawFreeWithoutMalleable / m.lineUnitPt).toFixed(1)
  );
  const freeLinesWithMalleable = Number(
    Math.max(0, rawFreeWithMalleable / m.lineUnitPt).toFixed(1)
  );
  const projectsUsedLines = Number((projectsEntriesUsedPt / m.lineUnitPt).toFixed(1));

  const totalEstimatedHeightPt = Number(
    (nonProjectsUsedPt + activeMalleablePt + projectsTotalUsedPt).toFixed(2)
  );

  const overflowPt = totalEstimatedHeightPt - m.availableHeightPt;
  const exceedsOnePage = overflowPt > 0.5;
  const estimatedPageCount = exceedsOnePage
    ? Math.max(2, Math.ceil(totalEstimatedHeightPt / m.availableHeightPt))
    : 1;

  const remainingLinesCurrent = exceedsOnePage
    ? 0
    : Number(Math.max(0, (m.availableHeightPt - totalEstimatedHeightPt) / m.lineUnitPt).toFixed(1));
  const overflowLinesCurrent = exceedsOnePage
    ? Math.max(0.5, Number((overflowPt / m.lineUnitPt).toFixed(1)))
    : 0;

  const deltaLinesWithMalleable = Number(
    ((m.availableHeightPt - (nonProjectsUsedPt + malleableReservePt + projectsTotalUsedPt)) / m.lineUnitPt).toFixed(1)
  );
  const deltaLinesWithoutMalleable = Number(
    ((m.availableHeightPt - (nonProjectsUsedPt + projectsTotalUsedPt)) / m.lineUnitPt).toFixed(1)
  );

  return {
    lineUnitPt: Number(m.lineUnitPt.toFixed(2)),
    availablePageHeightPt: Number(m.availableHeightPt.toFixed(2)),
    nonProjectsUsedPt: Number(nonProjectsUsedPt.toFixed(2)),
    projectsHeadingPt: Number(projectsHeadingPt.toFixed(2)),
    malleableLinesReserved: reservedMalleableLines,
    freePointsWithMalleable,
    freeLinesWithMalleable,
    freePointsWithoutMalleable,
    freeLinesWithoutMalleable,
    projectsEntriesUsedPt: Number(projectsEntriesUsedPt.toFixed(2)),
    pinnedProjectsUsedPt: Number(pinnedProjectsUsedPt.toFixed(2)),
    pinnedProjectsUsedLines: Number((pinnedProjectsUsedPt / m.lineUnitPt).toFixed(1)),
    projectsTotalUsedPt: Number(projectsTotalUsedPt.toFixed(2)),
    projectsUsedLines,
    activeMalleableLines,
    totalEstimatedHeightPt,
    estimatedPageCount,
    exceedsOnePage,
    remainingLinesCurrent,
    overflowLinesCurrent,
    isManualBudget: false,
    deltaLinesWithMalleable,
    deltaLinesWithoutMalleable,
  };
}

export interface ResumeTreeLineBreakdown {
  totalLines: number;
  pageCapacityLines: number;
  sections: Record<ResumeSectionKey, number>;
  skillCategories: Record<string, number>;
  experienceJobs: Record<string, number>;
  projects: Record<string, number>;
  awards: Record<string, number>;
}

/**
 * Computes total line equivalents for every section and individual item in a resume
 * using the exact same layout metrics as `measureProjectSpaceBudget`.
 */
export function measureResumeTreeLines(resume: MasterResume): ResumeTreeLineBreakdown {
  const fmt = resume.format ?? DEFAULT_RESUME_FORMAT;
  const m = getResumeLayoutMetrics(fmt);
  const toLines = (pt: number) => Number(Math.max(0, pt / m.lineUnitPt).toFixed(1));

  const sections: Record<ResumeSectionKey, number> = {
    contact: toLines(measureSectionHeightPt(resume, "contact", m)),
    education: toLines(measureSectionHeightPt(resume, "education", m)),
    skills: toLines(measureSectionHeightPt(resume, "skills", m)),
    experience: toLines(measureSectionHeightPt(resume, "experience", m)),
    projects: toLines(measureSectionHeightPt(resume, "projects", m)),
    awards: toLines(measureSectionHeightPt(resume, "awards", m)),
  };

  const skillCategories: Record<string, number> = {};
  const skillPt = m.fmt.skillStyle.smallText ? m.smallPt : m.basePt;
  const skillIndentPt = m.fmt.skillStyle.layout === "itemize-bullets" ? m.indentPt : 0;
  const skillAvailWidth = m.contentWidth - skillIndentPt;
  for (const cat of resume.skills || []) {
    if (!cat.name && cat.skills.length === 0) {
      skillCategories[cat.id] = 0;
      continue;
    }
    const skillNames = cat.skills.map((s) => s.name).filter(Boolean).join(", ");
    const spans: SimpleSpan[] = [
      {
        text: m.fmt.skillStyle.colonInsideBold ? `${cat.name}: ` : cat.name,
        font: "bold",
      },
      ...(!m.fmt.skillStyle.colonInsideBold ? [{ text: ": ", font: "regular" as const }] : []),
      { text: skillNames, font: "regular" },
    ];
    const wrapped = countWrappedLines(spans, skillPt, skillAvailWidth);
    skillCategories[cat.id] = wrapped;
  }

  const experienceJobs: Record<string, number> = {};
  const row1Pt = m.basePt;
  const row2Pt = m.fmt.entryStyle.line2Bold ? m.basePt : m.smallPt;
  (resume.experience || []).forEach((job, idx) => {
    const gap = idx > 0 ? m.fmt.entryStyle.entrySpacingPt : 0;
    const h = gap + row1Pt * m.lineFactor + row2Pt * 1.15 + measureBulletsBlockHeightPt(job.bullets, m);
    experienceJobs[job.id] = toLines(h);
  });

  const projects: Record<string, number> = {};
  (resume.projects || []).forEach((proj, idx) => {
    const fp = measureProjectCaseFootprint(proj.bullets, fmt, { isFirstProject: idx === 0 });
    projects[proj.id] = fp.lineEquivalents;
  });

  const awards: Record<string, number> = {};
  const awardPt = m.fmt.bulletStyle.smallText ? m.smallPt : m.basePt;
  for (const award of resume.awards ?? []) {
    let h = awardPt * m.lineFactor + m.fmt.bulletStyle.itemSepPt;
    if (award.description) {
      const descLines = countWrappedLines(
        [{ text: award.description, font: "regular" }],
        awardPt,
        m.bulletAvailWidth
      );
      h += descLines * (awardPt * m.lineFactor);
    }
    awards[award.id] = toLines(h);
  }

  const totalPt =
    measureSectionHeightPt(resume, "contact", m) +
    measureSectionHeightPt(resume, "education", m) +
    measureSectionHeightPt(resume, "skills", m) +
    measureSectionHeightPt(resume, "experience", m) +
    measureSectionHeightPt(resume, "projects", m) +
    measureSectionHeightPt(resume, "awards", m);

  return {
    totalLines: toLines(totalPt),
    pageCapacityLines: toLines(m.availableHeightPt),
    sections,
    skillCategories,
    experienceJobs,
    projects,
    awards,
  };
}

