import { rtdb, isFirebaseConfigured } from "@/lib/firebase";
import { ref, get, update, onValue } from "firebase/database";
import { isOnline, enqueueOfflineItem } from "@/lib/offlineSync";
import type { ProjectBankStoreData } from "./types";
import { emptyProjectBank, normalizeProjectBankData } from "./projectBankModel";

export {
  applyProjectSelectionToResume,
  buildCombinedProjectBankFromResumes,
  convertResumeProjectToBankProject,
  emptyProjectBank,
  findMatchingBankProject,
  getCaseForBankProject,
  getSelectionEntriesFromMasterResume,
  materializeProjectFromBank,
  materializeProjectSelection,
  mergeResumeProjectsIntoBank,
  normalizeProjectBankData,
  normalizeProjectNameKey,
  seedProjectBankFromResumes,
} from "./projectBankModel";

const PROJECT_BANK_KEY = (uidStr: string) => `hireme_project_bank_${uidStr}`;
const PROJECT_BANK_MODE_KEY = (uidStr: string) => `hireme_feature_project_bank_${uidStr}`;

const BANK_CHANGED_EVENT = "hireme:project-bank-changed";
const MODE_CHANGED_EVENT = "hireme:project-bank-mode-changed";

const memoryProjectBank: Record<string, ProjectBankStoreData> = {};
const memoryProjectBankMode: Record<string, boolean> = {};

/* ============================================================================
 * FEATURE MODE FLAG: STABLE (DEFAULT = FALSE) vs. PROJECT BANK (TRUE)
 * ============================================================================ */

export function readLocalProjectBankEnabled(uidStr: string): boolean {
  if (!uidStr) return false;
  if (uidStr in memoryProjectBankMode) {
    return memoryProjectBankMode[uidStr];
  }
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(PROJECT_BANK_MODE_KEY(uidStr));
    if (raw === "true") {
      memoryProjectBankMode[uidStr] = true;
      return true;
    }
    if (raw === "false") {
      memoryProjectBankMode[uidStr] = false;
      return false;
    }
  } catch {}
  return false;
}

export function setProjectBankEnabled(uidStr: string, enabled: boolean): void {
  if (!uidStr) return;
  const flag = Boolean(enabled);
  memoryProjectBankMode[uidStr] = flag;
  const now = new Date().toISOString();

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(PROJECT_BANK_MODE_KEY(uidStr), String(flag));
    } catch {}
    window.dispatchEvent(
      new CustomEvent(MODE_CHANGED_EVENT, { detail: { uid: uidStr, enabled: flag } })
    );
  }

  if (isOnline() && isFirebaseConfigured && rtdb) {
    update(ref(rtdb, `masterResumes/${uidStr}/preferences`), {
      projectBankEnabled: flag,
      updatedAt: now,
    }).catch((e) => {
      console.warn("RTDB projectBankEnabled write failed, queueing offline:", e);
      enqueueOfflineItem({
        type: "projectBankMode",
        uid: uidStr,
        enabled: flag,
        timestamp: now,
      });
    });
  } else {
    enqueueOfflineItem({
      type: "projectBankMode",
      uid: uidStr,
      enabled: flag,
      timestamp: now,
    });
  }
}

export function subscribeProjectBankEnabled(
  uidStr: string,
  callback: (enabled: boolean) => void
): () => void {
  if (typeof window === "undefined" || !uidStr) return () => {};

  callback(readLocalProjectBankEnabled(uidStr));

  const onLocalEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ uid: string; enabled: boolean }>).detail;
    if (detail && detail.uid === uidStr) {
      callback(Boolean(detail.enabled));
    }
  };
  window.addEventListener(MODE_CHANGED_EVENT, onLocalEvent);

  let unsubRtdb: (() => void) | null = null;
  if (isFirebaseConfigured && rtdb) {
    try {
      const prefRef = ref(rtdb, `masterResumes/${uidStr}/preferences/projectBankEnabled`);
      unsubRtdb = onValue(
        prefRef,
        (snap) => {
          if (snap.exists()) {
            const val = Boolean(snap.val());
            memoryProjectBankMode[uidStr] = val;
            try {
              localStorage.setItem(PROJECT_BANK_MODE_KEY(uidStr), String(val));
            } catch {}
            callback(val);
          }
        },
        (err) => {
          console.warn("Live RTDB projectBankEnabled sync warning:", err);
        }
      );
    } catch (e) {
      console.warn("Could not attach RTDB projectBankEnabled listener:", e);
    }
  }

  return () => {
    window.removeEventListener(MODE_CHANGED_EVENT, onLocalEvent);
    unsubRtdb?.();
  };
}

/* ============================================================================
 * PROJECT BANK CLOUD + LOCAL SYNC
 * ============================================================================ */

function writeLocalProjectBankCache(uidStr: string, data: ProjectBankStoreData): void {
  if (typeof window === "undefined" || !uidStr) return;
  try {
    localStorage.setItem(PROJECT_BANK_KEY(uidStr), JSON.stringify(data));
  } catch (e) {
    console.warn("Project bank localStorage write warning:", e);
  }
}

export function readLocalProjectBank(uidStr: string): ProjectBankStoreData {
  if (!uidStr) return emptyProjectBank();
  if (memoryProjectBank[uidStr]) {
    return memoryProjectBank[uidStr];
  }
  if (typeof window === "undefined") return emptyProjectBank();
  try {
    const raw = localStorage.getItem(PROJECT_BANK_KEY(uidStr));
    if (raw) {
      const normalized = normalizeProjectBankData(JSON.parse(raw));
      memoryProjectBank[uidStr] = normalized;
      return normalized;
    }
  } catch {}
  return emptyProjectBank();
}

export async function loadProjectBank(uidStr: string): Promise<ProjectBankStoreData> {
  if (isFirebaseConfigured && rtdb && uidStr) {
    try {
      const snap = await get(ref(rtdb, `masterResumes/${uidStr}/projectBank`));
      if (snap.exists()) {
        const val = snap.val();
        const raw = typeof val?.data === "string" ? JSON.parse(val.data) : val;
        const normalized = normalizeProjectBankData(raw);
        memoryProjectBank[uidStr] = normalized;
        writeLocalProjectBankCache(uidStr, normalized);
        return normalized;
      }
    } catch (e) {
      console.warn("RTDB project bank read failed, using local cache:", e);
    }
  }
  return readLocalProjectBank(uidStr);
}

export function saveProjectBank(uidStr: string, data: ProjectBankStoreData): void {
  if (!uidStr) return;
  const normalized: ProjectBankStoreData = {
    ...normalizeProjectBankData(data),
    updatedAt: new Date().toISOString(),
  };
  memoryProjectBank[uidStr] = normalized;
  writeLocalProjectBankCache(uidStr, normalized);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(BANK_CHANGED_EVENT, { detail: { uid: uidStr, data: normalized } })
    );
  }

  const serialized = JSON.stringify(normalized);
  const now = normalized.updatedAt;

  if (isOnline() && isFirebaseConfigured && rtdb) {
    update(ref(rtdb, `masterResumes/${uidStr}/projectBank`), {
      data: serialized,
      updatedAt: now,
    }).catch((e) => {
      console.warn("RTDB project bank write failed, queueing offline:", e);
      enqueueOfflineItem({
        type: "projectBank",
        uid: uidStr,
        data: serialized,
        timestamp: now,
      });
    });
  } else {
    enqueueOfflineItem({
      type: "projectBank",
      uid: uidStr,
      data: serialized,
      timestamp: now,
    });
  }
}

export function subscribeProjectBank(
  uidStr: string,
  callback: (data: ProjectBankStoreData) => void
): () => void {
  if (typeof window === "undefined" || !uidStr) return () => {};

  const local = readLocalProjectBank(uidStr);
  callback(local);

  const onLocalEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ uid: string; data: ProjectBankStoreData }>).detail;
    if (detail && detail.uid === uidStr) {
      callback(detail.data);
    }
  };
  window.addEventListener(BANK_CHANGED_EVENT, onLocalEvent);

  let unsubRtdb: (() => void) | null = null;
  if (isFirebaseConfigured && rtdb) {
    try {
      const bankRef = ref(rtdb, `masterResumes/${uidStr}/projectBank`);
      unsubRtdb = onValue(
        bankRef,
        (snap) => {
          try {
            if (snap.exists()) {
              const val = snap.val();
              const raw = typeof val?.data === "string" ? JSON.parse(val.data) : val;
              const normalized = normalizeProjectBankData(raw);
              memoryProjectBank[uidStr] = normalized;
              writeLocalProjectBankCache(uidStr, normalized);
              callback(normalized);
              return;
            }
            const currentLocal = readLocalProjectBank(uidStr);
            if (currentLocal.projects.length > 0 || currentLocal.presets.length > 0) {
              saveProjectBank(uidStr, currentLocal);
              callback(currentLocal);
            } else {
              callback(emptyProjectBank());
            }
          } catch (err) {
            console.warn("Error processing RTDB project bank snapshot:", err);
          }
        },
        (err) => {
          console.warn("Live RTDB project bank sync warning:", err);
        }
      );
    } catch (e) {
      console.warn("Could not attach RTDB project bank listener:", e);
    }
  }

  return () => {
    window.removeEventListener(BANK_CHANGED_EVENT, onLocalEvent);
    unsubRtdb?.();
  };
}
