"use client";

import React, { useMemo, useState } from "react";
import { GripVertical } from "lucide-react";
import {
  getOrderedResumeSections,
  hasResumeSection,
  type MasterResume,
  type OrderableResumeSectionKey,
} from "@/lib/resume/types";
import { measureResumeTreeLines } from "@/lib/resume/layoutMeasure";
import { SECTION_DRAG_MIME } from "./DraggableSectionWrapper";

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function formatLines(n: number | undefined): string | undefined {
  if (n === undefined) return undefined;
  const clean = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1)));
  return `${clean}L`;
}

function Node({
  label,
  lines,
  target,
  strong,
}: {
  label: string;
  lines?: number;
  target: string;
  strong?: boolean;
}) {
  const badge = formatLines(lines);
  return (
    <button
      type="button"
      onClick={() => jump(target)}
      className={`w-full flex items-center justify-between gap-2 text-left text-xs py-1 rounded transition-colors hover:text-neutral-900 active:scale-95 cursor-pointer ${
        strong ? "font-semibold text-neutral-900" : "text-neutral-500"
      }`}
    >
      <span className="truncate">{label}</span>
      {badge !== undefined && (
        <span className="font-mono text-[10px] text-neutral-400 flex-shrink-0 tabular-nums">
          {badge}
        </span>
      )}
    </button>
  );
}

function Branch({ children }: { children: React.ReactNode }) {
  return <div className="ml-1 pl-3 border-l border-[#ebebeb]">{children}</div>;
}

export default function ResumeTree({
  resume,
  onReorderSections,
}: {
  resume: MasterResume;
  onReorderSections?: (
    fromKey: OrderableResumeSectionKey,
    toKey: OrderableResumeSectionKey
  ) => void;
}) {
  const orderedSections = getOrderedResumeSections(resume);
  const lineBreakdown = useMemo(() => measureResumeTreeLines(resume), [resume]);
  const [draggedKey, setDraggedKey] = useState<OrderableResumeSectionKey | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<OrderableResumeSectionKey | null>(null);

  const renderSectionNode = (key: OrderableResumeSectionKey) => {
    if (!hasResumeSection(resume, key)) return null;

    let heading: React.ReactNode = null;
    let children: React.ReactNode = null;

    if (key === "education") {
      heading = (
        <Node
          label="education"
          lines={lineBreakdown.sections.education}
          target="sec-education"
          strong
        />
      );
    } else if (key === "skills") {
      heading = (
        <Node label="skills" lines={lineBreakdown.sections.skills} target="sec-skills" strong />
      );
      children = (
        <Branch>
          {resume.skills.map((c) => (
            <Node
              key={c.id}
              label={c.name}
              lines={lineBreakdown.skillCategories[c.id]}
              target={`cat-${c.id}`}
            />
          ))}
        </Branch>
      );
    } else if (key === "experience") {
      heading = (
        <Node
          label="experience"
          lines={lineBreakdown.sections.experience}
          target="sec-experience"
          strong
        />
      );
      children = (
        <Branch>
          {resume.experience.map((j) => (
            <Node
              key={j.id}
              label={j.company || j.title}
              lines={lineBreakdown.experienceJobs[j.id]}
              target={`job-${j.id}`}
            />
          ))}
        </Branch>
      );
    } else if (key === "projects") {
      heading = (
        <Node
          label="projects"
          lines={lineBreakdown.sections.projects}
          target="sec-projects"
          strong
        />
      );
      children = (
        <Branch>
          {resume.projects.map((p) => (
            <Node
              key={p.id}
              label={p.name}
              lines={lineBreakdown.projects[p.id]}
              target={`proj-${p.id}`}
            />
          ))}
        </Branch>
      );
    } else if (key === "awards") {
      heading = (
        <Node label="awards" lines={lineBreakdown.sections.awards} target="sec-awards" strong />
      );
      children = (
        <Branch>
          {(resume.awards ?? []).map((a) => (
            <Node
              key={a.id}
              label={a.title}
              lines={lineBreakdown.awards[a.id]}
              target={`award-${a.id}`}
            />
          ))}
        </Branch>
      );
    }

    if (!onReorderSections) {
      return (
        <React.Fragment key={key}>
          {heading}
          {children}
        </React.Fragment>
      );
    }

    const isDragging = draggedKey === key;
    const isDropTarget = dropTargetKey === key && draggedKey !== null && draggedKey !== key;

    return (
      <div
        key={key}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(SECTION_DRAG_MIME, key);
          setDraggedKey(key);
        }}
        onDragOver={(e) => {
          if (!draggedKey) return;
          e.preventDefault();
          if (dropTargetKey !== key) setDropTargetKey(key);
        }}
        onDrop={(e) => {
          if (!draggedKey) return;
          e.preventDefault();
          if (draggedKey !== key) {
            onReorderSections(draggedKey, key);
          }
          setDraggedKey(null);
          setDropTargetKey(null);
        }}
        onDragEnd={() => {
          setDraggedKey(null);
          setDropTargetKey(null);
        }}
        className={`rounded-md transition-all duration-150 ${
          isDragging
            ? "opacity-40"
            : isDropTarget
            ? "bg-neutral-100 ring-1 ring-neutral-900/20 px-1 -mx-1"
            : ""
        }`}
      >
        <div className="flex items-center gap-1 group">
          <GripVertical className="w-3 h-3 text-neutral-300 group-hover:text-neutral-600 cursor-grab active:cursor-grabbing flex-shrink-0 transition-colors" />
          <div className="flex-1 min-w-0">{heading}</div>
        </div>
        {children}
      </div>
    );
  };

  return (
    <nav className="space-y-1">
      <div className="flex items-center justify-between gap-2 pb-1">
        <p className="text-xs font-semibold tracking-tight text-neutral-900 lowercase">
          master resume
        </p>
        <span className="font-mono text-[10px] text-neutral-400 tabular-nums">
          {formatLines(lineBreakdown.totalLines)} / {formatLines(lineBreakdown.pageCapacityLines)}
        </span>
      </div>
      <Branch>
        {hasResumeSection(resume, "contact") && (
          <Node
            label="contact"
            lines={lineBreakdown.sections.contact}
            target="sec-contact"
            strong
          />
        )}
        {orderedSections.map((key) => renderSectionNode(key))}
      </Branch>
    </nav>
  );
}
