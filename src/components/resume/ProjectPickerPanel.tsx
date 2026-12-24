"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  Lock,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import {
  DEFAULT_RESUME_FORMAT,
  getPinnedProjectsForResume,
  isProjectSelectableForResume,
  type BankProject,
  type MasterResume,
  type ProjectBankStoreData,
  type ProjectPreset,
  type ProjectSelectionEntry,
} from "@/lib/resume/types";
import type { ProjectRecommendationRun } from "@/lib/resume/larpEngine";
import {
  getCaseForBankProject,
  materializeProjectSelection,
} from "@/lib/resume/projectBank";
import {
  measureProjectCaseFootprint,
  measureProjectSpaceBudget,
} from "@/lib/resume/layoutMeasure";
import { parseMarkup } from "@/lib/resume/utils";

export interface ProjectPickerPanelProps {
  bank: ProjectBankStoreData;
  /** Base resume WITHOUT malleable bullets added (so layout budget calculates with & without malleable accurately). */
  baseResume: MasterResume;
  selectedEntries: ProjectSelectionEntry[];
  activePresetId?: string | null;
  recommendation?: ProjectRecommendationRun;
  /** Number of malleable 1L bullets currently active on this job (or planned on Operations). */
  activeMalleableLines: number;
  /** Optional exact page count returned by TeX Live after Visualize PDF on Preview. */
  compiledPdfPageCount?: number | null;
  onChangeSelection: (entries: ProjectSelectionEntry[], presetId: string | null) => void;
  onToggleProjectSelectable?: (projectId: string, selectable: boolean) => void;
  onSavePreset?: (name: string, entries: ProjectSelectionEntry[]) => void;
  title?: string;
}

function entriesEqual(a: ProjectSelectionEntry[], b: ProjectSelectionEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].projectId !== b[i].projectId || a[i].caseId !== b[i].caseId) return false;
    const exA = [...a[i].excludedOptionalBulletIds].sort().join(",");
    const exB = [...b[i].excludedOptionalBulletIds].sort().join(",");
    if (exA !== exB) return false;
  }
  return true;
}

export default function ProjectPickerPanel({
  bank,
  baseResume,
  selectedEntries,
  activePresetId,
  recommendation,
  activeMalleableLines,
  compiledPdfPageCount,
  onChangeSelection,
  onToggleProjectSelectable,
  onSavePreset,
  title = "Projects",
}: ProjectPickerPanelProps) {
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState("");
  const [showUnselected, setShowUnselected] = useState(true);

  const fmt = baseResume.format ?? DEFAULT_RESUME_FORMAT;

  const materializedProjects = useMemo(
    () => materializeProjectSelection(bank, selectedEntries),
    [bank, selectedEntries]
  );

  const pinnedProjects = useMemo(
    () => getPinnedProjectsForResume(baseResume),
    [baseResume]
  );

  const budget = useMemo(
    () =>
      measureProjectSpaceBudget(baseResume, {
        selectedProjects: materializedProjects,
        pinnedProjects,
        activeMalleableLines,
      }),
    [baseResume, materializedProjects, pinnedProjects, activeMalleableLines]
  );

  const rankedById = useMemo(() => {
    const map = new Map(
      (recommendation?.rankedProjects ?? []).map((r) => [r.projectId, r])
    );
    return map;
  }, [recommendation]);

  const bankById = useMemo(
    () => new Map(bank.projects.map((p) => [p.id, p])),
    [bank.projects]
  );

  const selectedEntryById = useMemo(
    () => new Map(selectedEntries.map((e) => [e.projectId, e])),
    [selectedEntries]
  );

  const selectedProjectsOrdered = useMemo(() => {
    return selectedEntries
      .map((entry) => {
        const project = bankById.get(entry.projectId);
        return project ? { project, entry } : null;
      })
      .filter((x): x is { project: BankProject; entry: ProjectSelectionEntry } => Boolean(x));
  }, [selectedEntries, bankById]);

  const unselectedProjects = useMemo(() => {
    const list = bank.projects.filter((p) => !selectedEntryById.has(p.id));
    if (rankedById.size > 0) {
      return [...list].sort(
        (a, b) => (rankedById.get(b.id)?.score ?? 0) - (rankedById.get(a.id)?.score ?? 0)
      );
    }
    return list;
  }, [bank.projects, selectedEntryById, rankedById]);

  const aiOrderByProjectId = useMemo(() => {
    const map = new Map<string, number>();
    (recommendation?.recommendedEntries ?? []).forEach((e, idx) => {
      map.set(e.projectId, idx + 1);
    });
    return map;
  }, [recommendation]);

  const recommendedOrderNames = useMemo(() => {
    if (!recommendation || recommendation.recommendedEntries.length <= 1) return [];
    return recommendation.recommendedEntries
      .map((e) => bankById.get(e.projectId)?.name)
      .filter((n): n is string => Boolean(n));
  }, [recommendation, bankById]);

  const isAiPickActive = Boolean(
    recommendation &&
      entriesEqual(selectedEntries, recommendation.recommendedEntries)
  );

  const exceedsOnePage =
    budget.exceedsOnePage ||
    (typeof compiledPdfPageCount === "number" && compiledPdfPageCount > 1);

  const handleToggleProject = (project: BankProject) => {
    if (selectedEntryById.has(project.id)) {
      onChangeSelection(
        selectedEntries.filter((e) => e.projectId !== project.id),
        null
      );
    } else {
      const ranked = rankedById.get(project.id);
      const preferredCaseId =
        ranked?.recommendedCaseId &&
        project.cases.some((c) => c.id === ranked.recommendedCaseId)
          ? ranked.recommendedCaseId
          : project.defaultCaseId || project.cases[0]?.id || "";
      onChangeSelection(
        [
          ...selectedEntries,
          {
            projectId: project.id,
            caseId: preferredCaseId,
            excludedOptionalBulletIds: [],
          },
        ],
        null
      );
    }
  };

  const handleSelectCaseForProject = (project: BankProject, caseId: string) => {
    if (selectedEntryById.has(project.id)) {
      onChangeSelection(
        selectedEntries.map((e) =>
          e.projectId === project.id
            ? { projectId: project.id, caseId, excludedOptionalBulletIds: [] }
            : e
        ),
        null
      );
    } else {
      onChangeSelection(
        [
          ...selectedEntries,
          { projectId: project.id, caseId, excludedOptionalBulletIds: [] },
        ],
        null
      );
    }
  };

  const handleToggleOptionalBullet = (projectId: string, bulletId: string) => {
    const next = selectedEntries.map((e) => {
      if (e.projectId !== projectId) return e;
      const excluded = new Set(e.excludedOptionalBulletIds);
      if (excluded.has(bulletId)) excluded.delete(bulletId);
      else excluded.add(bulletId);
      return {
        ...e,
        excludedOptionalBulletIds: Array.from(excluded),
      };
    });
    onChangeSelection(next, null);
  };

  const handleDropSelected = (targetProjectId: string) => {
    if (!draggedId || draggedId === targetProjectId) {
      setDraggedId(null);
      setDropTargetId(null);
      return;
    }
    const srcIdx = selectedEntries.findIndex((e) => e.projectId === draggedId);
    const dstIdx = selectedEntries.findIndex((e) => e.projectId === targetProjectId);
    if (srcIdx >= 0 && dstIdx >= 0) {
      const next = [...selectedEntries];
      const [moved] = next.splice(srcIdx, 1);
      next.splice(dstIdx, 0, moved);
      onChangeSelection(next, null);
    }
    setDraggedId(null);
    setDropTargetId(null);
  };

  const handleApplyPreset = (preset: ProjectPreset) => {
    onChangeSelection(structuredClone(preset.entries), preset.id);
  };

  const handleSaveCurrentAsPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = presetNameDraft.trim();
    if (!clean || !onSavePreset || selectedEntries.length === 0) return;
    onSavePreset(clean, structuredClone(selectedEntries));
    setPresetNameDraft("");
    setSavingPreset(false);
  };

  if (bank.projects.length === 0) {
    return (
      <div className="rounded-xl border border-[#ebebeb] bg-[#fafafa] p-4 text-xs font-mono text-neutral-500">
        No projects in Shared Project Bank yet. Add projects in Experience.
      </div>
    );
  }

  return (
    <div className="space-y-3 pt-2 border-t border-[#ebebeb]">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">
            <Layers className="w-3.5 h-3.5 text-neutral-700" />
            <span>
              {title} ({selectedProjectsOrdered.length} of {bank.projects.length} selected)
            </span>
          </span>
          {recommendation && (
            <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-neutral-100 border border-[#ebebeb] text-neutral-600 uppercase">
              {recommendation.source}
            </span>
          )}
        </div>

        {selectedProjectsOrdered.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeSelection([], null)}
            className="font-mono text-[10px] text-neutral-500 hover:text-neutral-900 underline decoration-[#ebebeb] cursor-pointer"
          >
            Clear selection
          </button>
        )}
      </div>

      {/* Automatic Layout Space Meter + 1-Page Spillover Warning */}
      <div className="rounded-xl border border-[#ebebeb] bg-[#fafafa] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap font-mono text-[10px]">
            <span className="px-2 py-0.5 rounded bg-white border border-[#ebebeb] text-neutral-800 font-medium">
              Selected: {budget.projectsUsedLines}L
            </span>
            {budget.pinnedProjectsUsedLines > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                Pinned: {budget.pinnedProjectsUsedLines}L
              </span>
            )}
            {budget.malleableLinesReserved > 0 ? (
              <>
                <span className="px-2 py-0.5 rounded bg-white border border-[#ebebeb] text-neutral-600">
                  Selectable space ({budget.malleableLinesReserved}L mall.):{" "}
                  <strong className="text-neutral-900">{budget.freeLinesWithMalleable}L</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-[#ebebeb] text-neutral-600">
                  Without malleable:{" "}
                  <strong className="text-neutral-900">{budget.freeLinesWithoutMalleable}L</strong>
                </span>
              </>
            ) : (
              <span className="px-2 py-0.5 rounded bg-white border border-[#ebebeb] text-neutral-600">
                Selectable space:{" "}
                <strong className="text-neutral-900">{budget.freeLinesWithoutMalleable}L</strong>
              </span>
            )}
          </div>

          {exceedsOnePage ? (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
              <AlertTriangle className="w-3 h-3 text-red-600" />
              <span>
                {typeof compiledPdfPageCount === "number" && compiledPdfPageCount > 1
                  ? `Exceeds 1 page (${compiledPdfPageCount} pages)`
                  : `Exceeds 1 page (+${budget.overflowLinesCurrent}L)`}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Check className="w-3 h-3" />
              <span>Fits 1 page · {budget.remainingLinesCurrent}L free</span>
            </span>
          )}
        </div>

        {/* Non-blocking 1-Page Spillover Banner */}
        {exceedsOnePage && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 flex items-center gap-2 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong className="font-semibold">Exceeds 1 page.</strong>{" "}
              {typeof compiledPdfPageCount === "number" && compiledPdfPageCount > 1
                ? `Compiled PDF rendered ${compiledPdfPageCount} pages.`
                : `Current selection + ${activeMalleableLines} active malleable line${
                    activeMalleableLines === 1 ? "" : "s"
                  } overflows page 1 by ~${budget.overflowLinesCurrent}L.`}{" "}
              Uncheck an optional bullet or drop a project to fit cleanly.
            </span>
          </div>
        )}

        {/* Quick Mode & Pre-Configured Sets Strip */}
        <div className="pt-2 border-t border-[#ebebeb] flex items-center gap-1.5 flex-wrap">
          {recommendation && (
            <button
              type="button"
              onClick={() =>
                onChangeSelection(structuredClone(recommendation.recommendedEntries), "ai")
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border active:scale-95 transition-all cursor-pointer ${
                isAiPickActive
                  ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                  : "bg-white text-neutral-700 border-[#ebebeb] hover:border-neutral-300"
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>AI Pick</span>
              <span
                className={`font-mono text-[10px] ${
                  isAiPickActive ? "text-neutral-300" : "text-neutral-400"
                }`}
              >
                {recommendation.recommendedEntries.length}
              </span>
            </button>
          )}

          {bank.presets.map((preset) => {
            const isPresetActive =
              activePresetId === preset.id || entriesEqual(selectedEntries, preset.entries);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border active:scale-95 transition-all cursor-pointer ${
                  isPresetActive
                    ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                    : "bg-white text-neutral-700 border-[#ebebeb] hover:border-neutral-300"
                }`}
              >
                <Bookmark className="w-3 h-3" />
                <span>{preset.name}</span>
                <span
                  className={`font-mono text-[10px] ${
                    isPresetActive ? "text-neutral-300" : "text-neutral-400"
                  }`}
                >
                  {preset.entries.length}
                </span>
              </button>
            );
          })}

          {onSavePreset &&
            (savingPreset ? (
              <form
                onSubmit={handleSaveCurrentAsPreset}
                className="inline-flex items-center gap-1.5"
              >
                <input
                  type="text"
                  autoFocus
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setSavingPreset(false);
                  }}
                  placeholder="Preset name..."
                  className="px-2.5 py-1 text-[11px] bg-white border border-neutral-400 rounded-full w-32 focus:outline-none focus:border-neutral-900"
                />
                <button
                  type="submit"
                  disabled={!presetNameDraft.trim()}
                  className="px-2.5 py-1 text-[11px] font-medium text-white bg-neutral-900 hover:bg-neutral-800 rounded-full disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                >
                  Save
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
                disabled={selectedEntries.length === 0}
                onClick={() => setSavingPreset(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-[#d4d4d4] text-[11px] font-mono text-neutral-500 hover:text-neutral-900 hover:border-neutral-900 disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Save Set</span>
              </button>
            ))}
        </div>

        {recommendedOrderNames.length > 1 && (
          <div className="pt-2 border-t border-[#ebebeb] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap font-mono text-[10px] text-neutral-600 min-w-0">
              <span className="uppercase tracking-wider text-neutral-400">AI Order:</span>
              {recommendedOrderNames.map((name, i) => (
                <React.Fragment key={`${name}-${i}`}>
                  {i > 0 && <span className="text-neutral-300">→</span>}
                  <span className="px-1.5 py-0.5 rounded bg-white border border-[#ebebeb] text-neutral-800">
                    {i + 1}. {name}
                  </span>
                </React.Fragment>
              ))}
            </div>
            {recommendation && !isAiPickActive && (
              <button
                type="button"
                onClick={() =>
                  onChangeSelection(structuredClone(recommendation.recommendedEntries), "ai")
                }
                className="font-mono text-[10px] text-neutral-700 hover:text-neutral-900 underline decoration-[#d4d4d4] cursor-pointer shrink-0"
              >
                Apply order
              </button>
            )}
          </div>
        )}
      </div>

      {/* Selected Projects (Ordered, Drag-to-Reorder) */}
      {selectedProjectsOrdered.length > 0 && (
        <div className="space-y-2">
          {selectedProjectsOrdered.map(({ project, entry }, idx) => {
            const activeCase = getCaseForBankProject(project, entry.caseId);
            const ranked = rankedById.get(project.id);
            const fp = measureProjectCaseFootprint(activeCase.bullets, fmt, {
              isFirstProject: idx === 0,
              excludedOptionalBulletIds: entry.excludedOptionalBulletIds,
            });
            const optionalBullets = activeCase.bullets.filter((b) => b.optional);
            const isExpanded =
              expandedProjectIds[project.id] ?? optionalBullets.length > 0;
            const excludedSet = new Set(entry.excludedOptionalBulletIds);

            return (
              <div
                key={project.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  setDraggedId(project.id);
                }}
                onDragOver={(e) => {
                  if (!draggedId) return;
                  e.preventDefault();
                  if (dropTargetId !== project.id) setDropTargetId(project.id);
                }}
                onDrop={(e) => {
                  if (!draggedId) return;
                  e.preventDefault();
                  handleDropSelected(project.id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDropTargetId(null);
                }}
                className={`rounded-xl border p-3.5 space-y-2.5 transition-all bg-white ${
                  draggedId === project.id
                    ? "opacity-40 border-neutral-400"
                    : dropTargetId === project.id
                    ? "border-neutral-900 ring-1 ring-neutral-900/10"
                    : "border-neutral-900"
                }`}
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span className="text-neutral-300 hover:text-neutral-600 cursor-grab active:cursor-grabbing">
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-mono text-[10px] text-neutral-400 tabular-nums">
                      #{idx + 1}
                    </span>
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked
                        onChange={() => handleToggleProject(project)}
                        className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                      />
                      <span className="text-xs font-semibold text-neutral-900">
                        {project.name}
                      </span>
                    </label>
                    {project.meta && (
                      <span className="font-mono text-[10px] text-neutral-400">
                        {project.meta}
                      </span>
                    )}
                    {(() => {
                      const isSel = isProjectSelectableForResume(baseResume, project.id);
                      if (onToggleProjectSelectable) {
                        return (
                          <button
                            type="button"
                            onClick={() => onToggleProjectSelectable(project.id, !isSel)}
                            className={`inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full border active:scale-95 transition-all cursor-pointer ${
                              isSel
                                ? "bg-white border-[#ebebeb] text-neutral-600 hover:border-neutral-400 hover:text-neutral-900"
                                : "bg-amber-50 border-amber-200 text-amber-800"
                            }`}
                          >
                            {!isSel && <Lock className="w-2.5 h-2.5" />}
                            <span>{isSel ? "Selectable" : "Pinned"}</span>
                          </button>
                        );
                      }
                      return !isSel ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Pinned</span>
                        </span>
                      ) : null;
                    })()}
                    {ranked && (
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-neutral-900 text-white">
                        Match {ranked.score}
                      </span>
                    )}
                    {aiOrderByProjectId.has(project.id) &&
                      aiOrderByProjectId.get(project.id) !== idx + 1 && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 border border-[#ebebeb] text-neutral-600">
                          AI #{aiOrderByProjectId.get(project.id)}
                        </span>
                      )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {ranked?.matchedKeywords.slice(0, 4).map((kw) => (
                      <span
                        key={kw}
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700"
                      >
                        {kw}
                      </span>
                    ))}
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-700">
                      {fp.lineEquivalents}L ({fp.bulletLines} bullet L)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedProjectIds((prev) => ({
                          ...prev,
                          [project.id]: !isExpanded,
                        }))
                      }
                      aria-label={isExpanded ? "Hide bullets" : "Show bullets"}
                      className="p-1 rounded text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 active:scale-95 transition-all cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {ranked?.rationale && (
                  <p className="pl-6 font-mono text-[10px] text-neutral-500">
                    {ranked.rationale}
                  </p>
                )}

                {/* Saved Version Switcher (only shown if a legacy project has multiple versions) */}
                {project.cases.length > 1 && (
                  <div className="pl-6 flex items-center gap-1.5 flex-wrap">
                    {project.cases.map((c) => {
                      const isCaseActive = c.id === activeCase.id;
                      const cFp = measureProjectCaseFootprint(c.bullets, fmt, {
                        isFirstProject: idx === 0,
                      });
                      const isAiCase = ranked?.recommendedCaseId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectCaseForProject(project, c.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border active:scale-95 transition-all cursor-pointer ${
                            isCaseActive
                              ? "bg-neutral-900 text-white border-neutral-900 shadow-2xs"
                              : "bg-[#fafafa] text-neutral-700 border-[#ebebeb] hover:border-neutral-300"
                          }`}
                        >
                          <span>{c.name}</span>
                          <span
                            className={`font-mono text-[10px] ${
                              isCaseActive ? "text-neutral-300" : "text-neutral-400"
                            }`}
                          >
                            {cFp.lineEquivalents}L
                          </span>
                          {isAiCase && (
                            <span
                              className={`font-mono text-[9px] px-1 rounded ${
                                isCaseActive
                                  ? "bg-white/20 text-white"
                                  : "bg-neutral-200 text-neutral-700"
                              }`}
                            >
                              AI
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Active Case Tech Stack */}
                {activeCase.techStack.length > 0 && (
                  <div className="pl-6 flex flex-wrap gap-1">
                    {activeCase.techStack.map((t) => (
                      <span
                        key={t}
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#fafafa] border border-[#ebebeb] text-neutral-600"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                {/* Mandatory & Optional Bullets */}
                {isExpanded && activeCase.bullets.length > 0 && (
                  <div className="pl-6 pt-1 space-y-1.5">
                    {activeCase.bullets.map((b) => {
                      const isOptional = Boolean(b.optional);
                      const isIncluded = !isOptional || !excludedSet.has(b.id);
                      const bLines = fp.linesByBulletId[b.id] ?? 1;
                      return (
                        <div
                          key={b.id}
                          onClick={() => {
                            if (isOptional) handleToggleOptionalBullet(project.id, b.id);
                          }}
                          className={`rounded-lg border px-2.5 py-2 flex items-start justify-between gap-2 text-xs transition-colors ${
                            isOptional ? "cursor-pointer" : ""
                          } ${
                            isIncluded
                              ? "bg-[#fafafa] border-[#ebebeb] text-neutral-800"
                              : "bg-white border-dashed border-[#e5e5e5] text-neutral-400 line-through"
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            {isOptional ? (
                              <input
                                type="checkbox"
                                checked={isIncluded}
                                onChange={() => {}}
                                className="mt-0.5 rounded border-neutral-300 text-neutral-900 focus:ring-0"
                              />
                            ) : (
                              <Lock className="w-3 h-3 mt-0.5 text-neutral-400 shrink-0" />
                            )}
                            <p className="leading-relaxed">
                              {parseMarkup(b.text).map((seg, sIdx) =>
                                seg.bold ? (
                                  <strong
                                    key={sIdx}
                                    className={
                                      isIncluded
                                        ? "font-semibold text-neutral-900"
                                        : "font-semibold text-neutral-400"
                                    }
                                  >
                                    {seg.text}
                                  </strong>
                                ) : (
                                  <span key={sIdx}>{seg.text}</span>
                                )
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span
                              className={`font-mono text-[9px] px-1.5 py-0.5 rounded border ${
                                isOptional
                                  ? "bg-white text-neutral-600 border-[#ebebeb]"
                                  : "bg-neutral-900 text-white border-neutral-900"
                              }`}
                            >
                              {isOptional ? "Optional" : "Mandatory"}
                            </span>
                            <span className="font-mono text-[10px] text-neutral-500">
                              {bLines}L
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Unselected Bank Projects */}
      {unselectedProjects.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setShowUnselected((prev) => !prev)}
            className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-neutral-400 hover:text-neutral-700 cursor-pointer"
          >
            <span>More Bank Projects ({unselectedProjects.length})</span>
            {showUnselected ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>

          {showUnselected && (
            <div className="space-y-1.5">
              {unselectedProjects.map((project) => {
                const ranked = rankedById.get(project.id);
                return (
                  <div
                    key={project.id}
                    className="rounded-xl border border-[#ebebeb] bg-[#fafafa] p-3 flex flex-col gap-2 opacity-85 hover:opacity-100 hover:border-neutral-300 transition-all"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
                        <input
                          type="checkbox"
                          checked={false}
                          onChange={() => handleToggleProject(project)}
                          className="rounded border-neutral-300 text-neutral-900 focus:ring-0"
                        />
                        <span className="text-xs font-semibold text-neutral-800 truncate">
                          {project.name}
                        </span>
                        {project.meta && (
                          <span className="font-mono text-[10px] text-neutral-400">
                            {project.meta}
                          </span>
                        )}
                      </label>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(() => {
                          const isSel = isProjectSelectableForResume(baseResume, project.id);
                          if (onToggleProjectSelectable) {
                            return (
                              <button
                                type="button"
                                onClick={() => onToggleProjectSelectable(project.id, !isSel)}
                                className={`inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full border active:scale-95 transition-all cursor-pointer ${
                                  isSel
                                    ? "bg-white border-[#ebebeb] text-neutral-600 hover:border-neutral-400 hover:text-neutral-900"
                                    : "bg-amber-50 border-amber-200 text-amber-800"
                                }`}
                              >
                                {!isSel && <Lock className="w-2.5 h-2.5" />}
                                <span>{isSel ? "Selectable" : "Not Selectable"}</span>
                              </button>
                            );
                          }
                          return !isSel ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                              <Lock className="w-2.5 h-2.5" />
                              <span>Not Selectable</span>
                            </span>
                          ) : null;
                        })()}
                        {ranked && (
                          <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#ebebeb] text-neutral-600">
                            Match {ranked.score}
                          </span>
                        )}
                        {project.cases.length <= 1 ? (
                          (() => {
                            const c = project.cases[0];
                            if (!c) return null;
                            const cFp = measureProjectCaseFootprint(c.bullets, fmt, {
                              isFirstProject: false,
                            });
                            return (
                              <button
                                type="button"
                                onClick={() => handleSelectCaseForProject(project, c.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-white hover:bg-neutral-900 text-neutral-700 hover:text-white border border-[#ebebeb] hover:border-neutral-900 active:scale-95 transition-all cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Add</span>
                                <span className="opacity-60">{cFp.lineEquivalents}L</span>
                              </button>
                            );
                          })()
                        ) : (
                          project.cases.map((c) => {
                            const cFp = measureProjectCaseFootprint(c.bullets, fmt, {
                              isFirstProject: false,
                            });
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleSelectCaseForProject(project, c.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-white hover:bg-neutral-900 text-neutral-700 hover:text-white border border-[#ebebeb] hover:border-neutral-900 active:scale-95 transition-all cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>{c.name}</span>
                                <span className="opacity-60">{cFp.lineEquivalents}L</span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {ranked?.rationale && (
                      <p className="pl-6 font-mono text-[10px] text-neutral-500">
                        {ranked.rationale}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
