"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { CalibrationConfig, DEFAULT_CALIBRATION } from "@/lib/resume/types";

interface CalibrationContextValue {
  calibration: CalibrationConfig;
  setCalibration: (config: CalibrationConfig) => void;
  setOneLineMax: (n: number) => void;
  setTwoLineMax: (n: number) => void;
  setMalleableLines: (n: number) => void;
  setFreeProjectBulletLines: (n: number | undefined) => void;
  setMaxProjects: (n: number | undefined) => void;
  resetToDefault: () => void;
  isCalibrated: boolean;
}

const STORAGE_KEY = "hireme_resume_calibration";

const CalibrationContext = createContext<CalibrationContextValue | null>(null);

export function CalibrationProvider({
  children,
  initialCalibration,
  onCalibrationChange,
}: {
  children: React.ReactNode;
  initialCalibration?: CalibrationConfig;
  onCalibrationChange?: (cfg: CalibrationConfig) => void;
}) {
  const [calibration, setInternalCalibration] = useState<CalibrationConfig>(() => {
    if (initialCalibration) return initialCalibration;
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) return JSON.parse(stored);
      } catch {
        // fallback
      }
    }
    return DEFAULT_CALIBRATION;
  });

  const [isCalibrated, setIsCalibrated] = useState(false);

  useEffect(() => {
    if (initialCalibration) {
      setInternalCalibration(initialCalibration);
      setIsCalibrated(true);
      return;
    }
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        setInternalCalibration(JSON.parse(stored));
        setIsCalibrated(true);
      }
    } catch {
      // fallback
    }
  }, [initialCalibration]);

  const update = (next: CalibrationConfig) => {
    setInternalCalibration(next);
    setIsCalibrated(true);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    onCalibrationChange?.(next);
  };

  const setOneLineMax = (n: number) => {
    if (!Number.isFinite(n) || n < 1) return;
    const valid = Math.max(1, Math.min(500, Math.round(n)));
    const newTwoLine = calibration.twoLineMax <= valid ? valid * 2 : calibration.twoLineMax;
    update({ ...calibration, oneLineMax: valid, twoLineMax: newTwoLine });
  };

  const setTwoLineMax = (n: number) => {
    if (!Number.isFinite(n) || n < 1) return;
    const valid = Math.max(calibration.oneLineMax + 1, Math.min(1000, Math.round(n)));
    update({ ...calibration, twoLineMax: valid });
  };

  const setMalleableLines = (n: number) => {
    if (!Number.isFinite(n) || n < 0) return;
    const valid = Math.max(0, Math.min(6, Math.round(n)));
    update({ ...calibration, malleableLines: valid });
  };

  const setFreeProjectBulletLines = (n: number | undefined) => {
    if (n === undefined) {
      const next = { ...calibration };
      delete next.freeProjectBulletLines;
      update(next);
      return;
    }
    if (!Number.isFinite(n) || n < 0) return;
    const valid = Math.max(0, Math.min(60, Math.round(n)));
    update({ ...calibration, freeProjectBulletLines: valid });
  };

  const setMaxProjects = (n: number | undefined) => {
    if (n === undefined) {
      const next = { ...calibration };
      delete next.maxProjects;
      update(next);
      return;
    }
    if (!Number.isFinite(n) || n < 1) return;
    const valid = Math.max(1, Math.min(10, Math.round(n)));
    update({ ...calibration, maxProjects: valid });
  };

  const resetToDefault = () => {
    update(DEFAULT_CALIBRATION);
    setIsCalibrated(false);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  return (
    <CalibrationContext.Provider
      value={{
        calibration,
        setCalibration: update,
        setOneLineMax,
        setTwoLineMax,
        setMalleableLines,
        setFreeProjectBulletLines,
        setMaxProjects,
        resetToDefault,
        isCalibrated,
      }}
    >
      {children}
    </CalibrationContext.Provider>
  );
}

export function useCalibration() {
  const ctx = useContext(CalibrationContext);
  if (!ctx) {
    return {
      calibration: DEFAULT_CALIBRATION,
      setCalibration: () => {},
      setOneLineMax: () => {},
      setTwoLineMax: () => {},
      setMalleableLines: () => {},
      setFreeProjectBulletLines: () => {},
      setMaxProjects: () => {},
      resetToDefault: () => {},
      isCalibrated: false,
    };
  }
  return ctx;
}
