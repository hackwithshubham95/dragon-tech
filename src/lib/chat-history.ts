// JanSahayak AI - Per-Account 48-Hour Chatbot History Persistence Helper
// Keys saved conversations by authenticated user ID (isolated across accounts)
// and enforces a strict 48-hour expiry measured from session creation time.

export const CHAT_HISTORY_TTL_MS = 48 * 60 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistedChatEnvelope<TMessage> {
  createdAt: number;
  messages: TMessage[];
}

export function getChatHistoryStorageKey(userId?: string | null): string {
  const cleanId = typeof userId === 'string' && userId.trim() ? userId.trim() : 'guest';
  return `jansahayak_chat_history_${cleanId}`;
}

export function isChatSessionExpired(createdAt: number | null | undefined, now = Date.now()): boolean {
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0) {
    return true;
  }
  return now - createdAt >= CHAT_HISTORY_TTL_MS;
}

/**
 * Loads persisted chat messages for the given account if still within 48 hours of creation.
 * Expired or corrupt entries are removed automatically and replaced with `[welcomeMessage]`.
 */
export function loadAccountChatHistory<TMessage extends { id: string }>(
  storage: StorageLike | null | undefined,
  userId: string | null | undefined,
  welcomeMessage: TMessage,
  now = Date.now()
): { createdAt: number | null; messages: TMessage[]; expired: boolean } {
  if (!storage) {
    return { createdAt: null, messages: [welcomeMessage], expired: false };
  }

  const key = getChatHistoryStorageKey(userId);
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return { createdAt: null, messages: [welcomeMessage], expired: false };
    }

    const parsed = JSON.parse(raw) as Partial<PersistedChatEnvelope<TMessage>>;
    if (!parsed || typeof parsed.createdAt !== 'number' || !Array.isArray(parsed.messages)) {
      storage.removeItem(key);
      return { createdAt: null, messages: [welcomeMessage], expired: false };
    }

    if (isChatSessionExpired(parsed.createdAt, now)) {
      storage.removeItem(key);
      return { createdAt: null, messages: [welcomeMessage], expired: true };
    }

    const nonWelcome = parsed.messages.filter((m) => m && typeof m.id === 'string' && m.id !== 'welcome-msg');
    if (nonWelcome.length === 0) {
      return { createdAt: null, messages: [welcomeMessage], expired: false };
    }

    return {
      createdAt: parsed.createdAt,
      messages: [welcomeMessage, ...nonWelcome],
      expired: false,
    };
  } catch {
    try {
      storage.removeItem(key);
    } catch {}
    return { createdAt: null, messages: [welcomeMessage], expired: false };
  }
}

/**
 * Saves chat history for the given account while preserving the original `createdAt`
 * timestamp so the 48-hour expiration counts strictly from conversation creation.
 */
export function saveAccountChatHistory<TMessage extends { id: string }>(
  storage: StorageLike | null | undefined,
  userId: string | null | undefined,
  messages: TMessage[],
  existingCreatedAt: number | null = null,
  now = Date.now()
): number | null {
  if (!storage) return existingCreatedAt;

  const key = getChatHistoryStorageKey(userId);
  const hasConversation = messages.some((m) => m && m.id !== 'welcome-msg');
  if (!hasConversation) {
    return null;
  }

  // Re-anchor createdAt only if missing or previously expired
  const createdAt =
    existingCreatedAt && !isChatSessionExpired(existingCreatedAt, now) ? existingCreatedAt : now;

  try {
    const payload: PersistedChatEnvelope<TMessage> = {
      createdAt,
      messages,
    };
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore quota errors cleanly without breaking chat UX
  }
  return createdAt;
}
