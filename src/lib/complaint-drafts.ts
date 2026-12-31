// Per-user local draft storage for unfinished citizen complaints.
// Scoped strictly by authenticated user ID (never shared across accounts).

export interface DraftPhotoItem {
  id: string;
  url: string;
  previewUrl: string;
  fileName: string;
  detectedCategory?: string;
  detectedSubject?: string;
  provider?: string;
}

export interface ComplaintDraft {
  id: string;
  step: number;
  category: string;
  title: string;
  description: string;
  priority: string;
  wardId: string;
  taluka: string;
  address: string;
  landmark: string;
  latitude: number | null;
  longitude: number | null;
  photos: DraftPhotoItem[];
  isPublic: boolean;
  dynamicAnswers: Record<string, string | number | boolean>;
  manualBypass: boolean;
  manualBypassReason: string;
  savedAt: string;
}

const STORAGE_PREFIX = 'jansahayak_complaint_drafts_v1::';
export const DRAFTS_CHANGED_EVENT = 'jansahayak:complaint-drafts-changed';
const MAX_DRAFTS = 10;

function emitDraftsChanged() {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT));
  } catch {}
}

export function getDraftStorageKey(userId?: string | null, email?: string | null): string | null {
  const cleanId = (userId || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanId) return `${STORAGE_PREFIX}${cleanId}`;
  if (cleanEmail) return `${STORAGE_PREFIX}${cleanEmail}`;
  return null;
}

export function hasMeaningfulDraftContent(draft: Partial<ComplaintDraft>): boolean {
  return Boolean(
    (draft.category || '').trim() ||
      (draft.title || '').trim() ||
      (draft.description || '').trim() ||
      (draft.wardId || '').trim() ||
      (draft.address || '').trim() ||
      (draft.landmark || '').trim() ||
      (Array.isArray(draft.photos) && draft.photos.length > 0) ||
      (draft.dynamicAnswers && Object.keys(draft.dynamicAnswers).length > 0)
  );
}

export function loadComplaintDrafts(storageKey: string | null): ComplaintDraft[] {
  if (typeof window === 'undefined' || !storageKey) return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((d) => d && typeof d.id === 'string' && hasMeaningfulDraftContent(d))
      .sort((a, b) => new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime())
      .slice(0, MAX_DRAFTS);
  } catch {
    return [];
  }
}

export function upsertComplaintDraft(storageKey: string | null, draft: ComplaintDraft): ComplaintDraft[] {
  if (typeof window === 'undefined' || !storageKey || !hasMeaningfulDraftContent(draft)) {
    return loadComplaintDrafts(storageKey);
  }
  try {
    const existing = loadComplaintDrafts(storageKey).filter((d) => d.id !== draft.id);
    const updated: ComplaintDraft[] = [
      { ...draft, savedAt: new Date().toISOString() },
      ...existing,
    ].slice(0, MAX_DRAFTS);
    window.localStorage.setItem(storageKey, JSON.stringify(updated));
    emitDraftsChanged();
    return updated;
  } catch {
    return loadComplaintDrafts(storageKey);
  }
}

export function deleteComplaintDraft(storageKey: string | null, draftId: string): ComplaintDraft[] {
  if (typeof window === 'undefined' || !storageKey) return [];
  try {
    const next = loadComplaintDrafts(storageKey).filter((d) => d.id !== draftId);
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    emitDraftsChanged();
    return next;
  } catch {
    return loadComplaintDrafts(storageKey);
  }
}
