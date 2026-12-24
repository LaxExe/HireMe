"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  GripVertical,
  Layers,
  Lock,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_RESUME_FORMAT,
  getPinnedProjectsForResume,
  isProjectSelectableForResume,
  type BankProject,
  type MasterResume,
  type Project,
  type ProjectBankStoreData,
  type ProjectCase,
  type ProjectPreset,
} from "@/lib/resume/types";
import {
  findMatchingBankProject,
  getCaseForBankProject,
  getSelectionEntriesFromMasterResume,
  materializeProjectFromBank,
  materializeProjectSelection,
  normalizeProjectNameKey,
} from "@/lib/resume/projectBank";
import {
  measureProjectCaseFootprint,
  measureProjectSpaceBudget,
} from "@/lib/resume/layoutMeasure";
import { splitItems, uid } from "@/lib/resume/utils";
import BulletList from "./BulletList";
import Chip from "./Chip";
import FieldEditor from "./FieldEditor";

const bankProjectMetaFields = (p?: BankProject) => [
  { key: "name", label: "Name", value: p?.name ?? "", required: true, wide: true },
  { key: "url", label: "Link", value: p?.url ?? "", mono: true },
  { key: "meta", label: "Type / Date", value: p?.meta ?? "" },
];

function BankProjectCard({
  project,
  isIncluded,
  isSelectable,
  activeSetName,
  activeCaseIdFromParent,
  format,
  known,
  isDragging,
  isDropTarget,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onToggleIncluded,
  onToggleSelectable,
  onChangeProject,
  onSelectCase,
  onDeleteProject,
}: {
  project: BankProject;
  isIncluded: boolean;
  isSelectable: boolean;
  activeSetName?: string;
  activeCaseIdFromParent?: string;
  format: typeof DEFAULT_RESUME_FORMAT;
  known: string[];
  isDragging: boolean;
  isDropTarget: boolean;
  onDragStart: (e: React.DragEvent<HTMLElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onToggleIncluded: (caseId: string) => void;
  onToggleSelectable?: () => void;
  onChangeProject: (next: BankProject, activeCaseId: string) => void;
  onSelectCase: (caseId: string) => void;
  onDeleteProject: () => void;
}) {
  const [editingMeta, setEditingMeta] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    activeCaseIdFromParent || project.defaultCaseId || project.cases[0]?.id || ""
  );
  const [renamingCaseId, setRenamingCaseId] = useState<string | null>(null);
  const [caseNameDraft, setCaseNameDraft] = useState("");
  const [editingTechStack, setEditingTechStack] = useState(false);
  const [techStackDraft, setTechStackDraft] = useState("");

  // Sync displayed Case whenever switching between Sets or Master Resumes
  useEffect(() => {
    if (
      activeCaseIdFromParent &&
      project.cases.some((c) => c.id === activeCaseIdFromParent)
    ) {
      setSelectedCaseId(activeCaseIdFromParent);
    }
  }, [activeCaseIdFromParent, project.cases]);

  const activeCase = getCaseForBankProject(
    project,
    project.cases.some((c) => c.id === selectedCaseId)
      ? selectedCaseId
      : activeCaseIdFromParent || project.defaultCaseId
  );

  const handleSwitchCase = (caseId: string) => {
    setSelectedCaseId(caseId);
    setRenamingCaseId(null);
    setEditingTechStack(false);
    onSelectCase(caseId);
  };

  const handleUpdateActiveCase = (patch: Partial<ProjectCase>) => {
    const nextCases = project.cases.map((c) =>
      c.id === activeCase.id ? { ...c, ...patch } : c
    );
    onChangeProject(
      {
        ...project,
        cases: nextCases,
        updatedAt: new Date().toISOString(),
      },
      activeCase.id
    );
  };

  const handleAddCase = () => {
    const newCaseId = uid("case");
    const newCase: ProjectCase = {
      id: newCaseId,
      name: `Case ${project.cases.length + 1}`,
      techStack: [...activeCase.techStack],
      bullets: [],
    };
    const nextProj: BankProject = {
      ...project,
      cases: [...project.cases, newCase],
      defaultCaseId: newCaseId,
      updatedAt: new Date().toISOString(),
    };
    setSelectedCaseId(newCaseId);
    setRenamingCaseId(null);
    setEditingTechStack(false);
    // Single atomic update (avoid calling onSelectCase with stale project closure)
    onChangeProject(nextProj, newCaseId);
  };

  const handleDuplicateCase = () => {
    const newCaseId = uid("case");
    const clonedCase: ProjectCase = {
      id: newCaseId,
      name: `Case ${project.cases.length + 1}`,
      techStack: [...activeCase.techStack],
      bullets: activeCase.bullets.map((b) => ({
        ...structuredClone(b),
        id: uid("b"),
      })),
    };
    const nextProj: BankProject = {
      ...project,
      cases: [...project.cases, clonedCase],
      defaultCaseId: newCaseId,
      updatedAt: new Date().toISOString(),
    };
    setSelectedCaseId(newCaseId);
    setRenamingCaseId(null);
    setEditingTechStack(false);
    // Single atomic update
    onChangeProject(nextProj, newCaseId);
  };

  const handleDeleteCase = (caseId: string) => {
    if (project.cases.length <= 1) return;
    const nextCases = project.cases.filter((c) => c.id !== caseId);
    const nextDefault =
      project.defaultCaseId === caseId ? nextCases[0].id : project.defaultCaseId;
    const nextSelected = selectedCaseId === caseId ? nextCases[0].id : selectedCaseId;
    setSelectedCaseId(nextSelected);
    onChangeProject(
      {
        ...project,
        cases: nextCases,
        defaultCaseId: nextDefault,
        updatedAt: new Date().toISOString(),
      },
      nextSelected
    );
  };

  const handleCommitCaseRename = () => {
    if (renamingCaseId && caseNameDraft.trim()) {
      const nextCases = project.cases.map((c) =>
        c.id === renamingCaseId ? { ...c, name: caseNameDraft.trim() } : c
      );
      onChangeProject(
        {
          ...project,
          cases: nextCases,
          updatedAt: new Date().toISOString(),
        },
        activeCase.id
      );
    }
    setRenamingCaseId(null);
  };

  if (editingMeta) {
    return (
      <div id={`proj-${project.id}`} className="scroll-mt-20">
        <FieldEditor
          fields={bankProjectMetaFields(project)}
          onCancel={() => setEditingMeta(false)}
          onSave={(v) => {
            onChangeProject(
              {
                ...project,
                name: v.name,
                url: v.url,
                meta: v.meta,
                updatedAt: new Date().toISOString(),
              },
              activeCase.id
            );
            setEditingMeta(false);
          }}
        />
      </div>
    );
  }

  const activeFp = measureProjectCaseFootprint(activeCase.bullets, format, {
    isFirstProject: true,
  });
  const optionalCount = activeCase.bullets.filter((b) => b.optional).length;
  const mandatoryCount = activeCase.bullets.length - optionalCount;

  const includedLabel = activeSetName
    ? isIncluded
      ? `In "${activeSetName}"`
      : "Bank Only"
    : isIncluded
    ? "On Resume"
    : "Bank Only";

  return (
    <article
      id={`proj-${project.id}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`scroll-mt-20 bg-white rounded-xl border transition-all duration-150 shadow-subtle overflow-hidden ${
        isDragging
          ? "opacity-40 border-neutral-400"
          : isDropTarget
          ? "border-neutral-900 ring-1 ring-neutral-900/10"
          : isIncluded
          ? "border-neutral-300"
          : "border-[#ebebeb] opacity-85"
      }`}
    >
      <header className="px-4 py-3.5 space-y-2.5">
        {/* Top Row: Name + In Set / On Resume toggle + Actions */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2 min-w-0">
            <span
              className="mt-0.5 text-neutral-300 hover:text-neutral-600 cursor-grab active:cursor-grabbing flex-shrink-0 transition-colors"
              title="Drag to reorder project"
            >
              <GripVertical className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold tracking-tight text-neutral-900 min-w-0 flex items-center gap-1.5 flex-wrap">
                {project.url ? (
                  <a
                    href={project.url.startsWith("http") ? project.url : `https://${project.url}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 hover:underline decoration-blue-200 underline-offset-2"
                  >
                    <span>{project.name}</span>
                    <ExternalLink className="w-3 h-3 text-blue-600" />
                  </a>
                ) : (
                  <span>{project.name}</span>
                )}
                {project.meta && (
                  <span className="text-[11px] font-mono font-normal text-neutral-500">
                    · {project.meta}
                  </span>
                )}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap">
            {onToggleSelectable && (
              <button
                type="button"
                role="switch"
                aria-checked={isSelectable}
                onClick={onToggleSelectable}
                title={
                  isSelectable
                    ? "Selectable: AI Pick can choose this project and counts its lines in the selectable pool"
                    : isIncluded
                    ? "Pinned: stays fixed on this resume and excluded from AI Pick swapping"
                    : "Not selectable: excluded from AI Pick for this resume"
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[10px] font-medium border active:scale-95 transition-all cursor-pointer ${
                  isSelectable
                    ? "bg-white text-neutral-700 border-[#ebebeb] hover:border-neutral-400 hover:text-neutral-900"
                    : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70"
                }`}
              >
                {!isSelectable && <Lock className="w-2.5 h-2.5" />}
                <span>
                  {isSelectable ? "Selectable" : isIncluded ? "Pinned" : "Not Selectable"}
                </span>
              </button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={isIncluded}
              onClick={() => onToggleIncluded(activeCase.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[10px] font-medium border active:scale-95 transition-all cursor-pointer ${
                isIncluded
                  ? "bg-neutral-900 text-white border-neutral-900"
                  : "bg-[#fafafa] text-neutral-600 border-[#ebebeb] hover:border-neutral-400 hover:text-neutral-900"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isIncluded ? "bg-emerald-400" : "bg-neutral-400"
                }`}
              />
              <span className="max-w-[140px] truncate">{includedLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingMeta(true)}
              aria-label={`Edit ${project.name}`}
              className="p-1 text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 rounded transition-colors active:scale-95 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteProject}
              title="Permanently delete project from Shared Project Bank"
              aria-label={`Delete ${project.name} from Project Bank`}
              className="p-1 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors active:scale-95 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Links Row */}
        <div className="flex flex-wrap items-center gap-1.5 pl-6">
          {project.links &&
            project.links.map((l) => (
              <Chip
                key={l.id}
                variant="skill"
                onRemove={() =>
                  onChangeProject(
                    {
                      ...project,
                      links: project.links?.filter((x) => x.id !== l.id),
                      updatedAt: new Date().toISOString(),
                    },
                    activeCase.id
                  )
                }
              >
                <a
                  href={l.url.startsWith("http") ? l.url : `https://${l.url}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline font-mono text-[11px]"
                >
                  {l.label}
                </a>
              </Chip>
            ))}
          <button
            type="button"
            onClick={() => setAddingLink(true)}
            className="inline-flex items-center gap-1 text-[11px] leading-none px-2 py-1 rounded-full border border-dashed border-[#d4d4d4] text-neutral-500 hover:text-neutral-900 hover:border-neutral-900 transition-colors active:scale-95 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Link</span>
          </button>
        </div>

        {addingLink && (
          <div className="pl-6 pt-1">
            <FieldEditor
              fields={[
                { key: "label", label: "Label (e.g. GitHub, Demo)", value: "", required: true },
                { key: "url", label: "URL", value: "", mono: true, required: true },
              ]}
              submitLabel="Add Link"
              onCancel={() => setAddingLink(false)}
              onSave={(v) => {
                onChangeProject(
                  {
                    ...project,
                    links: [
                      ...(project.links || []),
                      { id: uid("l"), label: v.label, url: v.url },
                    ],
                    updatedAt: new Date().toISOString(),
                  },
                  activeCase.id
                );
                setAddingLink(false);
              }}
            />
          </div>
        )}

        {/* Legacy Version Switcher (only shown if a project already has multiple saved versions) */}
        {project.cases.length > 1 && (
          <div className="pl-6 pt-1 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {project.cases.map((c) => {
                const isSelected = c.id === activeCase.id;
                const fp = measureProjectCaseFootprint(c.bullets, format, { isFirstProject: true });
                const hasOpt = c.bullets.some((b) => b.optional);
                return (
                  <div
                    key={c.id}
                    className={`inline-flex items-center rounded-full border transition-all duration-150 ${
                      isSelected
                        ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                        : "bg-[#fafafa] text-neutral-700 border-[#ebebeb] hover:bg-neutral-100 hover:border-neutral-300"
                    }`}
                  >
                    {renamingCaseId === c.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={caseNameDraft}
                        onChange={(e) => setCaseNameDraft(e.target.value)}
                        onBlur={handleCommitCaseRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCommitCaseRename();
                          if (e.key === "Escape") setRenamingCaseId(null);
                        }}
                        className="px-2.5 py-0.5 text-[11px] font-medium bg-white text-neutral-900 rounded-full w-28 focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchCase(c.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-full active:scale-95 transition-all cursor-pointer"
                      >
                        <span>{c.name}</span>
                        <span
                          className={`font-mono text-[10px] ${
                            isSelected ? "text-neutral-300" : "text-neutral-400"
                          }`}
                        >
                          {hasOpt
                            ? `${fp.mandatoryLineEquivalents}–${fp.lineEquivalents}L`
                            : `${fp.lineEquivalents}L`}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleDeleteCase(activeCase.id)}
                title="Delete active version"
                className="p-1 rounded text-neutral-400 hover:text-red-600 hover:bg-red-50 active:scale-95 transition-all cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Active Case Tech Stack & Line Summary */}
        <div className="pl-6 space-y-1.5">
          {editingTechStack ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleUpdateActiveCase({ techStack: splitItems(techStackDraft) });
                setEditingTechStack(false);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                autoFocus
                value={techStackDraft}
                onChange={(e) => setTechStackDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingTechStack(false);
                }}
                placeholder="TypeScript, Next.js, PostgreSQL..."
                className="flex-1 text-xs font-mono text-neutral-900 bg-[#fafafa] border border-neutral-400 rounded-md px-2.5 py-1 focus:outline-none focus:border-neutral-900"
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-medium text-white bg-neutral-900 hover:bg-neutral-800 rounded-md active:scale-95 transition-all cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingTechStack(false)}
                className="px-2 py-1 text-xs text-neutral-500 hover:text-neutral-900 cursor-pointer"
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex flex-wrap items-center gap-1.5">
                {activeCase.techStack.map((t) => (
                  <Chip key={t} variant="skill">
                    {t}
                  </Chip>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setTechStackDraft(activeCase.techStack.join(", "));
                    setEditingTechStack(true);
                  }}
                  className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border border-dashed border-[#d4d4d4] text-neutral-500 hover:text-neutral-900 hover:border-neutral-900 active:scale-95 transition-all cursor-pointer"
                >
                  <Pencil className="w-2.5 h-2.5" />
                  <span>{activeCase.techStack.length > 0 ? "Stack" : "Add Stack"}</span>
                </button>
              </div>
              <span className="font-mono text-[10px] text-neutral-500">
                {mandatoryCount} mandatory · {optionalCount} optional · {activeFp.lineEquivalents}L
              </span>
            </div>
          )}
        </div>
      </header>

      <div className="bg-[#fafafa] border-t border-[#ebebeb] p-3">
        <BulletList
          bullets={activeCase.bullets}
          known={known}
          showOptionalToggle
          onChange={(bullets) => handleUpdateActiveCase({ bullets })}
        />
      </div>
    </article>
  );
}

export default function ProjectBankSection({
  bank,
  activeResume,
  known,
  onChangeBank,
  onChangeResumeProjects,
  onToggleProjectSelectable,
}: {
  bank: ProjectBankStoreData;
  activeResume: MasterResume;
  known: string[];
  onChangeBank: (next: ProjectBankStoreData) => void;
  onChangeResumeProjects: (nextProjects: Project[]) => void;
  onToggleProjectSelectable?: (projectId: string, selectable: boolean) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draggedProjId, setDraggedProjId] = useState<string | null>(null);
  const [dropTargetProjId, setDropTargetProjId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState("");

  const fmt = activeResume.format ?? DEFAULT_RESUME_FORMAT;

  const activePreset = useMemo(
    () =>
      bank.activePresetId
        ? bank.presets.find((p) => p.id === bank.activePresetId) ?? null
        : null,
    [bank.presets, bank.activePresetId]
  );

  const pinnedProjects = useMemo(
    () => getPinnedProjectsForResume(activeResume),
    [activeResume]
  );

  const budget = useMemo(
    () =>
      measureProjectSpaceBudget(activeResume, {
        selectedProjects: activeResume.projects,
        pinnedProjects,
      }),
    [activeResume, pinnedProjects]
  );

  const onResumeMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const rp of activeResume.projects || []) {
      const match = findMatchingBankProject(bank, rp);
      if (match) {
        map.set(match.id, rp);
      }
    }
    return map;
  }, [activeResume.projects, bank]);

  const activePresetEntryByProjectId = useMemo(() => {
    const map = new Map(
      (activePreset?.entries ?? []).map((entry) => [entry.projectId, entry])
    );
    return map;
  }, [activePreset]);

  const syncBankIntoResume = (nextBank: ProjectBankStoreData, targetPreset?: ProjectPreset | null) => {
    if (targetPreset) {
      const materialized = materializeProjectSelection(nextBank, targetPreset.entries);
      onChangeResumeProjects(materialized);
      return;
    }
    const nextProjects = activeResume.projects.map((rp) => {
      const bp = findMatchingBankProject(nextBank, rp);
      if (!bp) return rp;
      return materializeProjectFromBank(bp, rp.bankCaseId || bp.defaultCaseId);
    });
    onChangeResumeProjects(nextProjects);
  };

  /**
   * Toggles a project ON/OFF in ONLY the active Set (if a Set is selected) or on the Master Resume.
   * Never touches other Sets or deletes the project from the Shared Project Bank.
   */
  const handleToggleIncluded = (bp: BankProject, activeCaseId: string) => {
    const now = new Date().toISOString();
    if (activePreset) {
      const existsInSet = activePresetEntryByProjectId.has(bp.id);
      const nextEntries = existsInSet
        ? activePreset.entries.filter((e) => e.projectId !== bp.id)
        : [
            ...activePreset.entries,
            {
              projectId: bp.id,
              caseId: activeCaseId,
              excludedOptionalBulletIds: [],
            },
          ];

      const updatedPreset: ProjectPreset = {
        ...activePreset,
        entries: nextEntries,
        updatedAt: now,
      };
      const nextBank: ProjectBankStoreData = {
        ...bank,
        presets: bank.presets.map((pr) => (pr.id === activePreset.id ? updatedPreset : pr)),
        updatedAt: now,
      };
      onChangeBank(nextBank);
      syncBankIntoResume(nextBank, updatedPreset);
      return;
    }

    const isCurrentlyOn = onResumeMap.has(bp.id);
    if (isCurrentlyOn) {
      const next = activeResume.projects.filter(
        (rp) =>
          rp.bankProjectId !== bp.id &&
          rp.id !== bp.id &&
          normalizeProjectNameKey(rp.name) !== normalizeProjectNameKey(bp.name)
      );
      onChangeResumeProjects(next);
    } else {
      const materialized = materializeProjectFromBank(bp, activeCaseId);
      onChangeResumeProjects([...activeResume.projects, materialized]);
    }
  };

  /**
   * Switches a project's Case:
   * - If a Set is active and includes this project, updates ONLY that active Set's `caseId`
   *   (leaving all other Sets completely independent).
   * - Otherwise updates the project's default Case and Master Resume.
   */
  const handleSelectCase = (bp: BankProject, caseId: string) => {
    const now = new Date().toISOString();

    if (activePreset && activePresetEntryByProjectId.has(bp.id)) {
      const updatedPreset: ProjectPreset = {
        ...activePreset,
        entries: activePreset.entries.map((e) =>
          e.projectId === bp.id
            ? { ...e, caseId, excludedOptionalBulletIds: [] }
            : e
        ),
        updatedAt: now,
      };
      const nextBank: ProjectBankStoreData = {
        ...bank,
        presets: bank.presets.map((pr) => (pr.id === activePreset.id ? updatedPreset : pr)),
        updatedAt: now,
      };
      onChangeBank(nextBank);
      syncBankIntoResume(nextBank, updatedPreset);
      return;
    }

    const updatedBankProj: BankProject = {
      ...bp,
      defaultCaseId: caseId,
      updatedAt: now,
    };
    const nextBank: ProjectBankStoreData = {
      ...bank,
      projects: bank.projects.map((p) => (p.id === bp.id ? updatedBankProj : p)),
      updatedAt: now,
    };
    onChangeBank(nextBank);

    if (onResumeMap.has(bp.id)) {
      const nextProjects = activeResume.projects.map((rp) => {
        const matches =
          rp.bankProjectId === bp.id ||
          rp.id === bp.id ||
          normalizeProjectNameKey(rp.name) === normalizeProjectNameKey(bp.name);
        return matches ? materializeProjectFromBank(updatedBankProj, caseId) : rp;
      });
      onChangeResumeProjects(nextProjects);
    }
  };

  /**
   * Atomically updates a BankProject (metadata, Case additions/clones/deletes, Case techStack/bullets).
   * If an active Set includes this project, points ONLY the active Set to `activeCaseId` and leaves other Sets untouched.
   */
  const handleChangeBankProject = (nextProj: BankProject, activeCaseId: string) => {
    const now = new Date().toISOString();
    const validCaseIds = new Set(nextProj.cases.map((c) => c.id));

    let nextActivePreset: ProjectPreset | null = activePreset;
    const nextPresets = bank.presets.map((pr) => {
      const hasProj = pr.entries.some((e) => e.projectId === nextProj.id);
      if (!hasProj) return pr;

      const updatedEntries = pr.entries.map((e) => {
        if (e.projectId !== nextProj.id) return e;
        if (activePreset && pr.id === activePreset.id) {
          return {
            ...e,
            caseId: validCaseIds.has(activeCaseId) ? activeCaseId : nextProj.defaultCaseId,
            excludedOptionalBulletIds: e.caseId === activeCaseId ? e.excludedOptionalBulletIds : [],
          };
        }
        // Other Sets keep their own chosen Case unless that Case was deleted
        return validCaseIds.has(e.caseId)
          ? e
          : { ...e, caseId: nextProj.defaultCaseId, excludedOptionalBulletIds: [] };
      });

      const updated = { ...pr, entries: updatedEntries, updatedAt: now };
      if (activePreset && pr.id === activePreset.id) {
        nextActivePreset = updated;
      }
      return updated;
    });

    const nextBank: ProjectBankStoreData = {
      ...bank,
      projects: bank.projects.map((p) => (p.id === nextProj.id ? nextProj : p)),
      presets: nextPresets,
      updatedAt: now,
    };

    onChangeBank(nextBank);

    if (nextActivePreset) {
      syncBankIntoResume(nextBank, nextActivePreset);
    } else if (onResumeMap.has(nextProj.id)) {
      const nextProjects = activeResume.projects.map((rp) => {
        const matches =
          rp.bankProjectId === nextProj.id ||
          rp.id === nextProj.id ||
          normalizeProjectNameKey(rp.name) === normalizeProjectNameKey(nextProj.name);
        return matches ? materializeProjectFromBank(nextProj, activeCaseId) : rp;
      });
      onChangeResumeProjects(nextProjects);
    }
  };

  const handleDeleteBankProject = (bp: BankProject) => {
    if (typeof window !== "undefined") {
      const setHint = activePreset
        ? ` To remove it only from "${activePreset.name}", toggle the pill button instead.`
        : "";
      const confirmed = window.confirm(
        `Permanently delete "${bp.name}" from your Shared Project Bank and all Sets?${setHint}`
      );
      if (!confirmed) return;
    }

    const now = new Date().toISOString();
    const nextBank: ProjectBankStoreData = {
      ...bank,
      projects: bank.projects.filter((p) => p.id !== bp.id),
      presets: bank.presets.map((pr) => ({
        ...pr,
        entries: pr.entries.filter((e) => e.projectId !== bp.id),
      })),
      updatedAt: now,
    };
    onChangeBank(nextBank);
    if (onResumeMap.has(bp.id)) {
      const next = activeResume.projects.filter(
        (rp) =>
          rp.bankProjectId !== bp.id &&
          rp.id !== bp.id &&
          normalizeProjectNameKey(rp.name) !== normalizeProjectNameKey(bp.name)
      );
      onChangeResumeProjects(next);
    }
  };

  const handleProjectDrop = (targetId: string) => {
    if (!draggedProjId || draggedProjId === targetId) {
      setDraggedProjId(null);
      setDropTargetProjId(null);
      return;
    }
    const srcIdx = bank.projects.findIndex((p) => p.id === draggedProjId);
    const dstIdx = bank.projects.findIndex((p) => p.id === targetId);
    if (srcIdx >= 0 && dstIdx >= 0) {
      const nextBankProjects = [...bank.projects];
      const [moved] = nextBankProjects.splice(srcIdx, 1);
      nextBankProjects.splice(dstIdx, 0, moved);
      const orderIndex = new Map(nextBankProjects.map((p, i) => [p.id, i]));
      const now = new Date().toISOString();

      let nextActivePreset: ProjectPreset | null = activePreset;
      const nextPresets = bank.presets.map((pr) => {
        if (!activePreset || pr.id !== activePreset.id) return pr;
        const sortedEntries = [...pr.entries].sort(
          (a, b) => (orderIndex.get(a.projectId) ?? 999) - (orderIndex.get(b.projectId) ?? 999)
        );
        const updated = { ...pr, entries: sortedEntries, updatedAt: now };
        nextActivePreset = updated;
        return updated;
      });

      const nextBank: ProjectBankStoreData = {
        ...bank,
        projects: nextBankProjects,
        presets: nextPresets,
        updatedAt: now,
      };
      onChangeBank(nextBank);

      if (nextActivePreset) {
        syncBankIntoResume(nextBank, nextActivePreset);
      } else if (onResumeMap.size > 1) {
        const sortedResumeProjects = [...activeResume.projects].sort((a, b) => {
          const ma = findMatchingBankProject(bank, a);
          const mb = findMatchingBankProject(bank, b);
          return (
            (ma ? orderIndex.get(ma.id) ?? 999 : 999) -
            (mb ? orderIndex.get(mb.id) ?? 999 : 999)
          );
        });
        onChangeResumeProjects(sortedResumeProjects);
      }
    }
    setDraggedProjId(null);
    setDropTargetProjId(null);
  };

  const handleApplyPresetToResume = (preset: ProjectPreset) => {
    const materialized = materializeProjectSelection(bank, preset.entries);
    onChangeResumeProjects(materialized);
    onChangeBank({
      ...bank,
      activePresetId: preset.id,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSelectCustomMode = () => {
    onChangeBank({
      ...bank,
      activePresetId: undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveCurrentPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = presetNameDraft.trim();
    if (!cleanName) return;
    const entries = activePreset
      ? structuredClone(activePreset.entries)
      : getSelectionEntriesFromMasterResume(activeResume, bank);

    const now = new Date().toISOString();
    const newPreset: ProjectPreset = {
      id: uid("pset"),
      name: cleanName,
      entries,
      createdAt: now,
      updatedAt: now,
    };
    const nextBank: ProjectBankStoreData = {
      ...bank,
      presets: [...bank.presets, newPreset],
      activePresetId: newPreset.id,
      updatedAt: now,
    };
    onChangeBank(nextBank);
    syncBankIntoResume(nextBank, newPreset);
    setPresetNameDraft("");
    setSavingPreset(false);
  };

  const handleDeletePreset = (presetId: string) => {
    onChangeBank({
      ...bank,
      presets: bank.presets.filter((p) => p.id !== presetId),
      activePresetId: bank.activePresetId === presetId ? undefined : bank.activePresetId,
      updatedAt: new Date().toISOString(),
    });
  };

  const onResumeCount = activeResume.projects.length;

  return (
    <section id="sec-projects" className="scroll-mt-20 space-y-3">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-semibold tracking-tight text-neutral-900 lowercase inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-neutral-700" />
            <span>project bank</span>
          </h2>
          <span className="font-mono text-[11px] text-neutral-500 bg-white border border-[#ebebeb] px-2 py-0.5 rounded-full">
            {onResumeCount} on resume · {bank.projects.length} in bank
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 bg-white hover:bg-neutral-50 border border-[#ebebeb] rounded-full shadow-2xs active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Project</span>
        </button>
      </div>

      {/* Automatic Space Measurement & Pre-Configured Project Sets Bar */}
      <div className="bg-white rounded-xl border border-[#ebebeb] shadow-subtle p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap font-mono text-[11px]">
            <span className="px-2 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-700">
              On resume: {budget.projectsUsedLines}L
            </span>
            {budget.pinnedProjectsUsedLines > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                Pinned: {budget.pinnedProjectsUsedLines}L
              </span>
            )}
            {budget.malleableLinesReserved > 0 ? (
              <>
                <span className="px-2 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-600">
                  Selectable space ({budget.malleableLinesReserved}L mall.): {budget.freeLinesWithMalleable}L
                </span>
                <span className="px-2 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-600">
                  Without malleable: {budget.freeLinesWithoutMalleable}L
                </span>
              </>
            ) : (
              <span className="px-2 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-600">
                Selectable space: {budget.freeLinesWithoutMalleable}L
              </span>
            )}
          </div>

          {budget.exceedsOnePage ? (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              <AlertTriangle className="w-3 h-3 text-amber-600" />
              <span>Exceeds 1 page (+{budget.overflowLinesCurrent}L)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Check className="w-3 h-3" />
              <span>Fits 1 page ({budget.remainingLinesCurrent}L free)</span>
            </span>
          )}
        </div>

        {/* Independent Pre-Configured Sets (Presets) */}
        <div className="pt-2.5 border-t border-[#ebebeb] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-neutral-500 font-semibold mr-1">
              <Bookmark className="w-3 h-3" />
              <span>Sets</span>
            </span>

            <button
              type="button"
              onClick={handleSelectCustomMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border active:scale-95 transition-all cursor-pointer ${
                !activePreset
                  ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                  : "bg-[#fafafa] text-neutral-600 border-[#ebebeb] hover:border-neutral-300"
              }`}
            >
              <span>Custom</span>
            </button>

            {bank.presets.map((preset) => {
              const isSelected = activePreset?.id === preset.id;
              return (
                <div
                  key={preset.id}
                  className={`inline-flex items-center rounded-full border transition-all ${
                    isSelected
                      ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                      : "bg-[#fafafa] text-neutral-700 border-[#ebebeb] hover:border-neutral-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleApplyPresetToResume(preset)}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 text-[11px] font-medium active:scale-95 transition-all cursor-pointer"
                  >
                    <span>{preset.name}</span>
                    <span
                      className={`font-mono text-[10px] ${
                        isSelected ? "text-neutral-300" : "text-neutral-400"
                      }`}
                    >
                      {preset.entries.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(preset.id)}
                    aria-label={`Delete set ${preset.name}`}
                    className={`p-1 mr-0.5 rounded-full transition-colors cursor-pointer ${
                      isSelected
                        ? "text-neutral-300 hover:text-white hover:bg-white/15"
                        : "text-neutral-400 hover:text-red-600 hover:bg-red-50"
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {savingPreset ? (
              <form onSubmit={handleSaveCurrentPreset} className="inline-flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setSavingPreset(false);
                  }}
                  placeholder="New set name..."
                  className="px-2.5 py-1 text-[11px] bg-[#fafafa] border border-neutral-400 rounded-full w-36 focus:outline-none focus:border-neutral-900"
                />
                <button
                  type="submit"
                  disabled={!presetNameDraft.trim()}
                  className="px-2.5 py-1 text-[11px] font-medium text-white bg-neutral-900 hover:bg-neutral-800 rounded-full disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setSavingPreset(false)}
                  className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setSavingPreset(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-[#d4d4d4] text-[11px] font-mono text-neutral-500 hover:text-neutral-900 hover:border-neutral-900 active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>New Set</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Add Project Form */}
      {adding && (
        <FieldEditor
          fields={[
            ...bankProjectMetaFields(),
            { key: "techStack", label: "Case 1 Tech stack", value: "", wide: true },
          ]}
          submitLabel="Add to Bank"
          onCancel={() => setAdding(false)}
          onSave={(v) => {
            const now = new Date().toISOString();
            const caseId = uid("case");
            const newBp: BankProject = {
              id: uid("bp"),
              name: v.name,
              url: v.url,
              meta: v.meta,
              cases: [
                {
                  id: caseId,
                  name: "Case 1",
                  techStack: splitItems(v.techStack || ""),
                  bullets: [],
                },
              ],
              defaultCaseId: caseId,
              createdAt: now,
              updatedAt: now,
            };
            onChangeBank({
              ...bank,
              projects: [newBp, ...bank.projects],
              updatedAt: now,
            });
            setAdding(false);
          }}
        />
      )}

      {bank.projects.length === 0 && !adding && (
        <p className="text-xs text-neutral-400 font-mono py-8 text-center">
          no projects in bank
        </p>
      )}

      {bank.projects.map((bp) => {
        const presetEntry = activePreset ? activePresetEntryByProjectId.get(bp.id) : undefined;
        const matchedOnResume = onResumeMap.get(bp.id);
        const isIncluded = activePreset ? Boolean(presetEntry) : Boolean(matchedOnResume);
        const isSelectable = isProjectSelectableForResume(activeResume, bp.id);
        const activeCaseIdFromParent = activePreset
          ? presetEntry?.caseId || bp.defaultCaseId
          : matchedOnResume?.bankCaseId || bp.defaultCaseId;

        return (
          <BankProjectCard
            key={bp.id}
            project={bp}
            isIncluded={isIncluded}
            isSelectable={isSelectable}
            activeSetName={activePreset?.name}
            activeCaseIdFromParent={activeCaseIdFromParent}
            format={fmt}
            known={known}
            isDragging={draggedProjId === bp.id}
            isDropTarget={dropTargetProjId === bp.id && draggedProjId !== bp.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              setDraggedProjId(bp.id);
            }}
            onDragOver={(e) => {
              if (!draggedProjId) return;
              e.preventDefault();
              if (dropTargetProjId !== bp.id) setDropTargetProjId(bp.id);
            }}
            onDrop={(e) => {
              if (!draggedProjId) return;
              e.preventDefault();
              handleProjectDrop(bp.id);
            }}
            onDragEnd={() => {
              setDraggedProjId(null);
              setDropTargetProjId(null);
            }}
            onToggleIncluded={(caseId) => handleToggleIncluded(bp, caseId)}
            onToggleSelectable={
              onToggleProjectSelectable
                ? () => onToggleProjectSelectable(bp.id, !isSelectable)
                : undefined
            }
            onChangeProject={(next, caseId) => handleChangeBankProject(next, caseId)}
            onSelectCase={(caseId) => handleSelectCase(bp, caseId)}
            onDeleteProject={() => handleDeleteBankProject(bp)}
          />
        );
      })}
    </section>
  );
}
