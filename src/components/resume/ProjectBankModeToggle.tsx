"use client";

import React, { useEffect, useState } from "react";
import { Layers } from "lucide-react";
import {
  readLocalProjectBankEnabled,
  setProjectBankEnabled,
  subscribeProjectBankEnabled,
} from "@/lib/resume/projectBank";

export function useProjectBankMode(uid?: string | null) {
  const [enabled, setEnabledState] = useState<boolean>(() =>
    uid ? readLocalProjectBankEnabled(uid) : false
  );

  useEffect(() => {
    if (!uid) {
      setEnabledState(false);
      return;
    }
    return subscribeProjectBankEnabled(uid, (next) => {
      setEnabledState(next);
    });
  }, [uid]);

  const setEnabled = (next: boolean) => {
    setEnabledState(next);
    if (uid) {
      setProjectBankEnabled(uid, next);
    }
  };

  return { projectBankEnabled: enabled, setProjectBankEnabled: setEnabled };
}

export default function ProjectBankModeToggle({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Project engine mode"
      className="inline-flex items-center p-0.5 bg-[#ebebeb]/60 rounded-full border border-[#ebebeb] shadow-2xs"
    >
      <button
        type="button"
        onClick={() => onChange(false)}
        aria-pressed={!enabled}
        className={`px-2.5 py-1 text-[11px] rounded-full transition-all duration-150 active:scale-95 cursor-pointer ${
          !enabled
            ? "bg-white text-neutral-900 shadow-sm font-semibold"
            : "text-neutral-500 hover:text-neutral-900 font-medium"
        }`}
      >
        Stable
      </button>
      <button
        type="button"
        onClick={() => onChange(true)}
        aria-pressed={enabled}
        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-full transition-all duration-150 active:scale-95 cursor-pointer ${
          enabled
            ? "bg-white text-neutral-900 shadow-sm font-semibold"
            : "text-neutral-500 hover:text-neutral-900 font-medium"
        }`}
      >
        <Layers className="w-3 h-3" />
        <span>Project Bank</span>
      </button>
    </div>
  );
}
