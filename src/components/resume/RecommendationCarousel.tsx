"use client";

import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface RecommendationCarouselProps<T> {
  items: T[];
  getKey: (item: T, index: number) => string;
  getLabel?: (item: T, index: number) => string;
  isSelected?: (item: T, index: number) => boolean;
  resetKey?: string | number;
  compact?: boolean;
  renderItem: (item: T, index: number) => React.ReactNode;
}

export default function RecommendationCarousel<T>({
  items,
  getKey,
  getLabel,
  isSelected,
  resetKey,
  compact = false,
  renderItem,
}: RecommendationCarouselProps<T>) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [resetKey]);

  useEffect(() => {
    if (items.length === 0) {
      setIndex(0);
    } else if (index >= items.length) {
      setIndex(items.length - 1);
    }
  }, [items.length, index]);

  if (items.length === 0) return null;

  const safeIndex = Math.min(index, items.length - 1);
  const current = items[safeIndex];
  const hasMultiple = items.length > 1;

  const goPrev = () => setIndex((prev) => (prev - 1 + items.length) % items.length);
  const goNext = () => setIndex((prev) => (prev + 1) % items.length);

  return (
    <div
      className={compact ? "space-y-2" : "space-y-2.5"}
      onKeyDown={(e) => {
        if (!hasMultiple) return;
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          goPrev();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          goNext();
        }
      }}
    >
      {hasMultiple && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {items.map((item, idx) => {
              const active = idx === safeIndex;
              const selected = isSelected ? isSelected(item, idx) : false;
              const label = getLabel ? getLabel(item, idx) : `${idx + 1}`;
              return (
                <button
                  key={getKey(item, idx)}
                  type="button"
                  onClick={() => setIndex(idx)}
                  className={`inline-flex items-center gap-1.5 font-mono text-[10px] rounded-full border transition-all duration-150 active:scale-95 cursor-pointer ${
                    compact ? "px-2 py-0.5" : "px-2.5 py-1"
                  } ${
                    active
                      ? "bg-neutral-900 border-neutral-900 text-white shadow-2xs"
                      : "bg-[#fafafa] border-[#ebebeb] text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100"
                  }`}
                >
                  {selected && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                        active ? "bg-emerald-400" : "bg-emerald-500"
                      }`}
                    />
                  )}
                  <span className="truncate max-w-[140px]">{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="font-mono text-[10px] text-neutral-500 tabular-nums">
              {safeIndex + 1} / {items.length}
            </span>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous recommendation"
              className="p-1 rounded-full bg-white hover:bg-neutral-100 border border-[#ebebeb] text-neutral-600 hover:text-neutral-900 shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next recommendation"
              className="p-1 rounded-full bg-white hover:bg-neutral-100 border border-[#ebebeb] text-neutral-600 hover:text-neutral-900 shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div key={getKey(current, safeIndex)} className="animate-fadeIn">
        {renderItem(current, safeIndex)}
      </div>
    </div>
  );
}
