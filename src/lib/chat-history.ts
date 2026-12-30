// JanSahayak AI - Per-Account Email 48-Hour Chatbot History Persistence & Real-Time Sync Helper
// Keys saved conversations by normalized account email (isolated across accounts),
// enforces a strict 48-hour expiry measured from session creation time, and broadcasts
// live updates across open tabs and between the floating widget and /citizen/chat.

export const CHAT_HISTORY_TTL_MS = 48 * 60 * 60 * 1000;
export const CHAT_SYNC_CHANNEL_NAME = 'jansahayak_chat_history_sync';
export const CHAT_SYNC_WINDOW_EVENT = 'jansahayak:chat-sync';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistedChatEnvelope<TMessage> {
  accountEmail?: string | null;
  createdAt: number;
  updatedAt?: number;
  messages: TMessage[];
}

export interface ChatSyncEventPayload<TMessage = any> {
  storageKey: string;
  accountEmail: string | null;
  createdAt: number | null;
  updatedAt: number;
  messages: TMessage[];
  cleared?: boolean;
  sourceId: string;
}

export function normalizeChatAccountEmail(email?: string | null): string | null {
  if (typeof email !== 'string') return null;
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) return null;
  return clean;
}

export function getChatHistoryLegacyStorageKey(userId?: string | null): string {
  const cleanId = typeof userId === 'string' && userId.trim() ? userId.trim() : 'guest';
  return `jansahayak_chat_history_${cleanId}`;
}

/**
 * Computes storage key isolated strictly by normalized account email when available,
 * falling back to userId or guest if unauthenticated.
 */
export function getChatHistoryStorageKey(
  userIdOrEmail?: string | null,
  accountEmail?: string | null
): string {
  const email = normalizeChatAccountEmail(accountEmail ?? userIdOrEmail);
  if (email) {
    return `jansahayak_chat_history_email_${email}`;
  }
  const cleanId = typeof userIdOrEmail === 'string' && userIdOrEmail.trim() ? userIdOrEmail.trim() : 'guest';
  return `jansahayak_chat_history_${cleanId}`;
}

export function isChatSessionExpired(createdAt: number | null | undefined, now = Date.now()): boolean {
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0) {
    return true;
  }
  return now - createdAt >= CHAT_HISTORY_TTL_MS;
}

export function isMissingChatTableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  const msg = String((err as { message?: string } | null)?.message || '');
  return code === 'P2021' || (msg.includes('does not exist') && msg.includes('chat_conversations'));
}

/**
 * Loads persisted chat messages for the given account (email-keyed with legacy userId migration)
 * if still within 48 hours of creation. Expired or corrupt entries are removed automatically.
 */
export function loadAccountChatHistory<TMessage extends { id: string }>(
  storage: StorageLike | null | undefined,
  userId: string | null | undefined,
  welcomeMessage: TMessage,
  now = Date.now(),
  accountEmail?: string | null
): { createdAt: number | null; updatedAt: number | null; messages: TMessage[]; expired: boolean } {
  if (!storage) {
    return { createdAt: null, updatedAt: null, messages: [welcomeMessage], expired: false };
  }

  const normalizedEmail = normalizeChatAccountEmail(accountEmail);
  const key = getChatHistoryStorageKey(userId, normalizedEmail);
  const legacyKey =
    normalizedEmail && userId ? getChatHistoryLegacyStorageKey(userId) : null;

  const tryRead = (targetKey: string) => {
    try {
      const raw = storage.getItem(targetKey);
      if (!raw) return { found: false as const, expired: false };

      const parsed = JSON.parse(raw) as Partial<PersistedChatEnvelope<TMessage>>;
      if (!parsed || typeof parsed.createdAt !== 'number' || !Array.isArray(parsed.messages)) {
        storage.removeItem(targetKey);
        return { found: false as const, expired: false };
      }

      if (isChatSessionExpired(parsed.createdAt, now)) {
        storage.removeItem(targetKey);
        return { found: false as const, expired: true };
      }

      const nonWelcome = parsed.messages.filter(
        (m) => m && typeof m.id === 'string' && m.id !== 'welcome-msg'
      );
      if (nonWelcome.length === 0) {
        return { found: false as const, expired: false };
      }

      return {
        found: true as const,
        createdAt: parsed.createdAt,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : parsed.createdAt,
        messages: [welcomeMessage, ...nonWelcome],
        expired: false,
      };
    } catch {
      try {
        storage.removeItem(targetKey);
      } catch {}
      return { found: false as const, expired: false };
    }
  };

  const primary = tryRead(key);
  if (primary.found) {
    return {
      createdAt: primary.createdAt,
      updatedAt: primary.updatedAt,
      messages: primary.messages,
      expired: false,
    };
  }

  if (legacyKey && legacyKey !== key) {
    const legacy = tryRead(legacyKey);
    if (legacy.found) {
      // Promote legacy userId entry into the new email-keyed slot cleanly
      try {
        const envelope: PersistedChatEnvelope<TMessage> = {
          accountEmail: normalizedEmail,
          createdAt: legacy.createdAt,
          updatedAt: legacy.updatedAt,
          messages: legacy.messages,
        };
        storage.setItem(key, JSON.stringify(envelope));
      } catch {}
      return {
        createdAt: legacy.createdAt,
        updatedAt: legacy.updatedAt,
        messages: legacy.messages,
        expired: false,
      };
    }
  }

  return {
    createdAt: null,
    updatedAt: null,
    messages: [welcomeMessage],
    expired: primary.expired,
  };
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
  now = Date.now(),
  accountEmail?: string | null,
  explicitUpdatedAt?: number | null
): number | null {
  if (!storage) return existingCreatedAt;

  const normalizedEmail = normalizeChatAccountEmail(accountEmail);
  const key = getChatHistoryStorageKey(userId, normalizedEmail);
  const hasConversation = messages.some((m) => m && m.id !== 'welcome-msg');
  if (!hasConversation) {
    return null;
  }

  const createdAt =
    existingCreatedAt && !isChatSessionExpired(existingCreatedAt, now) ? existingCreatedAt : now;
  const updatedAt =
    typeof explicitUpdatedAt === 'number' && Number.isFinite(explicitUpdatedAt)
      ? explicitUpdatedAt
      : now;

  try {
    const payload: PersistedChatEnvelope<TMessage> = {
      accountEmail: normalizedEmail,
      createdAt,
      updatedAt,
      messages,
    };
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore quota errors cleanly without breaking chat UX
  }
  return createdAt;
}

export function clearAccountChatHistory(
  storage: StorageLike | null | undefined,
  userId: string | null | undefined,
  accountEmail?: string | null
): void {
  if (!storage) return;
  const normalizedEmail = normalizeChatAccountEmail(accountEmail);
  const key = getChatHistoryStorageKey(userId, normalizedEmail);
  try {
    storage.removeItem(key);
  } catch {}
  if (normalizedEmail && userId) {
    try {
      storage.removeItem(getChatHistoryLegacyStorageKey(userId));
    } catch {}
  }
}

export function broadcastChatHistorySync<TMessage>(payload: ChatSyncEventPayload<TMessage>): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(CHAT_SYNC_WINDOW_EVENT, { detail: payload }));
  } catch {}
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHAT_SYNC_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {}
}

export function subscribeChatHistorySync<TMessage>(
  storageKey: string,
  sourceId: string,
  onSync: (payload: ChatSyncEventPayload<TMessage>) => void,
  onStorageKeyChanged: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handlePayload = (payload: ChatSyncEventPayload<TMessage> | null | undefined) => {
    if (!payload || payload.storageKey !== storageKey || payload.sourceId === sourceId) return;
    onSync(payload);
  };

  const onWindowEvent = (ev: Event) => {
    const ce = ev as CustomEvent<ChatSyncEventPayload<TMessage>>;
    handlePayload(ce.detail);
  };

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === storageKey) {
      onStorageKeyChanged();
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHAT_SYNC_CHANNEL_NAME);
      bc.onmessage = (ev) => handlePayload(ev.data as ChatSyncEventPayload<TMessage>);
    }
  } catch {}

  window.addEventListener(CHAT_SYNC_WINDOW_EVENT, onWindowEvent);
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener(CHAT_SYNC_WINDOW_EVENT, onWindowEvent);
    window.removeEventListener('storage', onStorage);
    try {
      bc?.close();
    } catch {}
  };
}
