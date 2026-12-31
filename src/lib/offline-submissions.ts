// HackFusion 4.0 — Extension 05: Offline-Aware Submission Queue & Exponential Backoff Retry
// Preserves the exact same submissionKey (UUID client_request_id) across every retry
// so backend idempotency guarantees exactly ONE official grievance record.
// Sensitive complaint descriptions are minimized in localStorage and purged immediately on success.

export type PendingSubmissionStatus =
  | 'WAITING_FOR_CONNECTION'
  | 'SUBMISSION_PENDING'
  | 'RETRYING'
  | 'SUCCESSFULLY_SUBMITTED'
  | 'FAILED_RETRY_AVAILABLE';

export interface PendingSubmissionItem {
  submissionKey: string; // UUID client_request_id — NEVER regenerated across retries!
  source: 'FORM' | 'CHATBOT';
  endpoint: '/api/grievances' | '/api/complaints/register-confirmed';
  summaryLabel: string;
  departmentName?: string | null;
  sensitive?: boolean;
  payload: Record<string, any>;
  status: PendingSubmissionStatus;
  retryCount: number;
  lastError?: string | null;
  officialToken?: string | null;
  officialComplaintId?: string | null;
  draftId?: string | null;
  createdAt: string;
  updatedAt: string;
  nextRetryAt?: number | null;
}

const QUEUE_PREFIX = 'jansahayak_pending_submissions_v1::';
export const PENDING_QUEUE_CHANGED_EVENT = 'jansahayak:pending-submissions-changed';
const MAX_AUTO_RETRIES = 5;

function emitQueueChanged() {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PENDING_QUEUE_CHANGED_EVENT));
  } catch {}
}

export function getQueueStorageKey(userId?: string | null): string | null {
  const id = (userId || '').trim();
  return id ? `${QUEUE_PREFIX}${id}` : null;
}

export function createSubmissionKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

export function loadPendingSubmissions(userId?: string | null): PendingSubmissionItem[] {
  if (typeof window === 'undefined') return [];
  const key = getQueueStorageKey(userId);
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.submissionKey === 'string' && typeof item.endpoint === 'string')
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
      .slice(0, 20);
  } catch {
    return [];
  }
}

function savePendingSubmissions(userId: string | null | undefined, items: PendingSubmissionItem[]) {
  if (typeof window === 'undefined') return;
  const key = getQueueStorageKey(userId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items.slice(0, 20)));
    emitQueueChanged();
  } catch {
    // Storage quota exceeded — do not crash UI
  }
}

export function enqueuePendingSubmission(
  userId: string | null | undefined,
  input: Omit<PendingSubmissionItem, 'status' | 'retryCount' | 'createdAt' | 'updatedAt'>
): PendingSubmissionItem[] {
  const existing = loadPendingSubmissions(userId);
  const found = existing.find((x) => x.submissionKey === input.submissionKey);
  const nowIso = new Date().toISOString();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  // For sensitive submissions, avoid storing full plain text title/summary in UI metadata
  const sanitizedSummary = input.sensitive
    ? 'Protected sensitive complaint (pending secure upload)'
    : String(input.summaryLabel || 'Municipal grievance submission').slice(0, 140);

  const entry: PendingSubmissionItem = {
    ...input,
    summaryLabel: sanitizedSummary,
    payload: {
      ...input.payload,
      client_request_id: input.submissionKey,
      ...(input.source === 'CHATBOT' ? { clientRequestId: input.submissionKey } : {}),
    },
    status: isOnline ? 'SUBMISSION_PENDING' : 'WAITING_FOR_CONNECTION',
    retryCount: found ? found.retryCount : 0,
    lastError: found?.lastError || null,
    createdAt: found?.createdAt || nowIso,
    updatedAt: nowIso,
    nextRetryAt: Date.now() + 2000,
  };

  const next = [entry, ...existing.filter((x) => x.submissionKey !== input.submissionKey)];
  savePendingSubmissions(userId, next);
  return next;
}

export function removePendingSubmission(
  userId: string | null | undefined,
  submissionKey: string
): PendingSubmissionItem[] {
  const next = loadPendingSubmissions(userId).filter((x) => x.submissionKey !== submissionKey);
  savePendingSubmissions(userId, next);
  return next;
}

export function clearCompletedSubmissions(userId: string | null | undefined): PendingSubmissionItem[] {
  const next = loadPendingSubmissions(userId).filter((x) => x.status !== 'SUCCESSFULLY_SUBMITTED');
  savePendingSubmissions(userId, next);
  return next;
}

export function computeBackoffMs(retryCount: number): number {
  const base = 2000;
  return Math.min(60000, base * Math.pow(2, Math.max(0, retryCount - 1)));
}

/**
 * Retries a single pending submission using the EXACT SAME submissionKey (idempotent!).
 * Clears temporary payload data immediately after confirmed backend submission.
 */
export async function retrySingleSubmission(
  userId: string | null | undefined,
  submissionKey: string
): Promise<{ ok: boolean; item?: PendingSubmissionItem; error?: string }> {
  const items = loadPendingSubmissions(userId);
  const target = items.find((x) => x.submissionKey === submissionKey);
  if (!target) return { ok: false, error: 'Pending submission not found.' };
  if (target.status === 'SUCCESSFULLY_SUBMITTED') return { ok: true, item: target };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offlineItem: PendingSubmissionItem = {
      ...target,
      status: 'WAITING_FOR_CONNECTION',
      lastError: 'Still offline. Will retry automatically when connection returns.',
      updatedAt: new Date().toISOString(),
    };
    savePendingSubmissions(
      userId,
      items.map((x) => (x.submissionKey === submissionKey ? offlineItem : x))
    );
    return { ok: false, item: offlineItem, error: offlineItem.lastError || undefined };
  }

  const retryingItem: PendingSubmissionItem = {
    ...target,
    status: 'RETRYING',
    updatedAt: new Date().toISOString(),
  };
  savePendingSubmissions(
    userId,
    items.map((x) => (x.submissionKey === submissionKey ? retryingItem : x))
  );

  try {
    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...target.payload,
        client_request_id: target.submissionKey,
        ...(target.source === 'CHATBOT' ? { clientRequestId: target.submissionKey } : {}),
        ...(target.draftId ? { draft_id: target.draftId, draftId: target.draftId } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Server returned HTTP ${res.status}`);
    }

    const officialToken = data?.token || data?.complaint?.complaint_id || null;
    const officialComplaintId = data?.id || data?.complaint?.id || null;
    if (!officialToken || !officialComplaintId) {
      throw new Error('Server did not confirm an official grievance reference number.');
    }

    // Purge temporary submission payload immediately after confirmed success (security!)
    const successItem: PendingSubmissionItem = {
      ...retryingItem,
      status: 'SUCCESSFULLY_SUBMITTED',
      officialToken,
      officialComplaintId,
      payload: {},
      lastError: null,
      nextRetryAt: null,
      updatedAt: new Date().toISOString(),
    };
    savePendingSubmissions(
      userId,
      loadPendingSubmissions(userId).map((x) => (x.submissionKey === submissionKey ? successItem : x))
    );
    return { ok: true, item: successItem };
  } catch (err: any) {
    const nextRetry = target.retryCount + 1;
    const offline = isLikelyNetworkError(err);
    const failedItem: PendingSubmissionItem = {
      ...retryingItem,
      status: offline ? 'WAITING_FOR_CONNECTION' : 'FAILED_RETRY_AVAILABLE',
      retryCount: nextRetry,
      lastError: err?.message || 'Submission failed — retry available.',
      nextRetryAt: nextRetry <= MAX_AUTO_RETRIES ? Date.now() + computeBackoffMs(nextRetry) : null,
      updatedAt: new Date().toISOString(),
    };
    savePendingSubmissions(
      userId,
      loadPendingSubmissions(userId).map((x) => (x.submissionKey === submissionKey ? failedItem : x))
    );
    return { ok: false, item: failedItem, error: failedItem.lastError || undefined };
  }
}

export async function flushDuePendingSubmissions(
  userId: string | null | undefined
): Promise<PendingSubmissionItem[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return loadPendingSubmissions(userId);
  }
  const now = Date.now();
  const candidates = loadPendingSubmissions(userId).filter(
    (x) =>
      (x.status === 'WAITING_FOR_CONNECTION' ||
        x.status === 'SUBMISSION_PENDING' ||
        x.status === 'FAILED_RETRY_AVAILABLE') &&
      x.retryCount < MAX_AUTO_RETRIES &&
      (!x.nextRetryAt || x.nextRetryAt <= now)
  );
  for (const item of candidates) {
    await retrySingleSubmission(userId, item.submissionKey);
  }
  return loadPendingSubmissions(userId);
}
