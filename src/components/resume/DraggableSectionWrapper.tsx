"use client";

import React from "react";
import { GripVertical } from "lucide-react";
import type { OrderableResumeSectionKey } from "@/lib/resume/types";

export const SECTION_DRAG_MIME = "application/x-hireme-section";

interface DraggableSectionWrapperProps {
  sectionKey: OrderableResumeSectionKey;
  isDragging: boolean;
  isDropTarget: boolean;
  isAnySectionDragging: boolean;
  onDragStart: (e: React.DragEvent<HTMLElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  children: React.ReactNode;
}

export default function DraggableSectionWrapper({
  sectionKey,
  isDragging,
  isDropTarget,
  isAnySectionDragging,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  children,
}: DraggableSectionWrapperProps) {
  return (
    <div
      data-section-key={sectionKey}
      onDragOver={(e) => {
        if (!isAnySectionDragging) return;
        e.preventDefault();
        onDragOver(e);
      }}
      onDrop={(e) => {
        if (!isAnySectionDragging) return;
        e.preventDefault();
        onDrop(e);
      }}
      className={`relative rounded-xl transition-all duration-150 ${
        isDragging
          ? "opacity-45 ring-1 ring-neutral-400"
          : isDropTarget
          ? "ring-2 ring-neutral-900/20 bg-neutral-100/40"
          : ""
      }`}
    >
      <div className="flex items-start gap-2">
        <div
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData(SECTION_DRAG_MIME, sectionKey);
            onDragStart(e);
          }}
          onDragEnd={(e) => {
            e.stopPropagation();
            onDragEnd();
          }}
          title={`Reorder ${sectionKey}`}
          aria-label={`Reorder ${sectionKey} section`}
          className="mt-0.5 flex-shrink-0 p-1 rounded-md text-neutral-300 hover:text-neutral-700 hover:bg-neutral-100 cursor-grab active:cursor-grabbing transition-colors select-none"
        >
          <GripVertical className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </div>
  );
}
