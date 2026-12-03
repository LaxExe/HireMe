import { rtdb, isFirebaseConfigured } from "./firebase";
import { ref, push, set, update } from "firebase/database";

export interface PendingAppliedJob {
  type: "appliedJob";
  jobTitle: string;
  jobUrl: string;
  status: "queued" | "applied";
  timestamp: string;
  userEmail?: string;
  userId?: string;
  jobDescription?: string;
}

export interface PendingCandidate {
  type: "candidate";
  candidate: {
    id: string;
    name: string;
    email: string;
    roleTitle: string;
    stage: "Review" | "Interview" | "Offer" | "Hired";
    appliedDate: string;
  };
}

export interface PendingRole {
  type: "role";
  role: {
    id: string;
    title: string;
    department: string;
    location: string;
    type: string;
    status: "active" | "draft" | "closed";
    createdAt: string;
  };
}

export interface PendingAgentsQueue {
  type: "agentsQueue";
  uid: string;
  data: string;
  timestamp: string;
}

export interface PendingPreviewQueue {
  type: "previewQueue";
  uid: string;
  data: string;
  timestamp: string;
}

export interface PendingMasterResume {
  type: "masterResume";
  uid: string;
  data: string;
  resumesData?: string;
  activeResumeId?: string;
  timestamp: string;
}

export interface PendingProjectBank {
  type: "projectBank";
  uid: string;
  data: string;
  timestamp: string;
}

export interface PendingProjectBankMode {
  type: "projectBankMode";
  uid: string;
  enabled: boolean;
  timestamp: string;
}

export type PendingSyncItem =
  | PendingAppliedJob
  | PendingCandidate
  | PendingRole
  | PendingAgentsQueue
  | PendingPreviewQueue
  | PendingMasterResume
  | PendingProjectBank
  | PendingProjectBankMode;

const OFFLINE_QUEUE_KEY = "hireme_offline_sync_queue";

/**
 * Returns true if the device currently has active network / wifi connectivity.
 */
export function isOnline(): boolean {
  if (typeof window === "undefined") return true;
  return typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
    ? navigator.onLine
    : true;
}

/**
 * Reads any pending offline mutations waiting to be synced to Firebase.
 */
export function getOfflineQueue(): PendingSyncItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Queues an item in localStorage ONLY when offline or network write fails.
 */
export function enqueueOfflineItem(item: PendingSyncItem): void {
  if (typeof window === "undefined") return;
  try {
    const queue = getOfflineQueue();
    queue.push(item);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch (e) {
    console.warn("Failed to store item in offline queue:", e);
  }
}

/**
 * Flushes all offline queued data up to Firebase Realtime Database and cleans up localStorage.
 */
export async function flushOfflineQueue(): Promise<void> {
  if (typeof window === "undefined") return;
  if (!isOnline() || !isFirebaseConfigured) return;

  const queue = getOfflineQueue();
  if (queue.length === 0) return;

  const remaining: PendingSyncItem[] = [];

  for (const item of queue) {
    try {
      if (item.type === "appliedJob") {
        const jobRef = push(ref(rtdb, "appliedJobs"));
        const payload: Record<string, unknown> = {
          jobTitle: item.jobTitle,
          jobUrl: item.jobUrl,
          status: item.status,
          timestamp: item.timestamp,
        };
        if (item.userEmail) payload.userEmail = item.userEmail;
        if (item.userId) payload.userId = item.userId;
        if (item.jobDescription) payload.jobDescription = item.jobDescription;
        await set(jobRef, payload);
      } else if (item.type === "candidate") {
        await set(ref(rtdb, `candidates/${item.candidate.id}`), item.candidate);
      } else if (item.type === "role") {
        await set(ref(rtdb, `roles/${item.role.id}`), item.role);
      } else if (item.type === "agentsQueue") {
        await set(ref(rtdb, `agentsQueues/${item.uid}`), {
          data: item.data,
          updatedAt: item.timestamp,
        });
      } else if (item.type === "previewQueue") {
        await update(ref(rtdb, `previewQueues/${item.uid}`), {
          data: item.data,
          updatedAt: item.timestamp,
        });
      } else if (item.type === "masterResume") {
        const payload: Record<string, string> = {
          data: item.data,
          updatedAt: item.timestamp,
        };
        if (item.resumesData) {
          payload.resumesData = item.resumesData;
        }
        if (item.activeResumeId) {
          payload.activeResumeId = item.activeResumeId;
        }
        await update(ref(rtdb, `masterResumes/${item.uid}`), payload);
      } else if (item.type === "projectBank") {
        await update(ref(rtdb, `masterResumes/${item.uid}/projectBank`), {
          data: item.data,
          updatedAt: item.timestamp,
        });
      } else if (item.type === "projectBankMode") {
        await update(ref(rtdb, `masterResumes/${item.uid}/preferences`), {
          projectBankEnabled: item.enabled,
          updatedAt: item.timestamp,
        });
      }
    } catch (e) {
      console.warn("Could not sync offline item to Firebase, will retry when network restores:", e);
      remaining.push(item);
    }
  }

  if (remaining.length > 0) {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  } else {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  }
}

/**
 * Initializes automatic sync when WiFi or network connection is restored.
 */
export function initOfflineSyncListener(): () => void {
  if (typeof window === "undefined") return () => {};

  const handleOnline = () => {
    flushOfflineQueue();
  };

  window.addEventListener("online", handleOnline);

  // Also check on window focus
  window.addEventListener("focus", handleOnline);

  // Initial flush check on startup
  if (isOnline()) {
    flushOfflineQueue();
  }

  return () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("focus", handleOnline);
  };
}
