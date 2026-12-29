export const CHAT_SCROLL_STORAGE_KEY = 'relaynas_chat_scroll_v1';
export const MAX_STORED_SCROLL_ENTRIES = 100;
export const BOTTOM_STICKY_THRESHOLD_PX = 72;

export interface ChatScrollSnapshot {
  atBottom: boolean;
  scrollTop: number;
  anchorMessageId: string | null;
  anchorOffset: number;
  updatedAt: number;
}

export type ChatScrollStore = Record<string, ChatScrollSnapshot>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function buildConversationScrollKey(
  navMode: 'servers' | 'dms',
  activeChannelId: string | null,
  activeDmThreadId: string | null,
  isTextChannel: boolean
): string | null {
  if (navMode === 'dms') {
    return activeDmThreadId ? `dm:${activeDmThreadId}` : null;
  }
  if (!activeChannelId || !isTextChannel) return null;
  return `channel:${activeChannelId}`;
}

export function isNearBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  thresholdPx: number = BOTTOM_STICKY_THRESHOLD_PX
): boolean {
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
  if (maxScrollTop <= 0) return true;
  return maxScrollTop - scrollTop <= Math.max(0, thresholdPx);
}

export interface RestoreScrollInput {
  saved: ChatScrollSnapshot | null;
  scrollHeight: number;
  clientHeight: number;
  anchorElementOffsetTop: number | null;
}

export function computeRestoredScrollTop(input: RestoreScrollInput): {
  scrollTop: number;
  pinnedToBottom: boolean;
} {
  const maxScrollTop = Math.max(0, input.scrollHeight - input.clientHeight);
  if (!input.saved || input.saved.atBottom) {
    return { scrollTop: maxScrollTop, pinnedToBottom: true };
  }

  let targetTop: number;
  if (
    input.saved.anchorMessageId &&
    typeof input.anchorElementOffsetTop === 'number' &&
    Number.isFinite(input.anchorElementOffsetTop)
  ) {
    targetTop = input.anchorElementOffsetTop - input.saved.anchorOffset;
  } else {
    targetTop = input.saved.scrollTop;
  }

  const clamped = Math.min(maxScrollTop, Math.max(0, Math.round(targetTop)));
  const pinnedToBottom = isNearBottom(clamped, input.clientHeight, input.scrollHeight);
  return {
    scrollTop: pinnedToBottom ? maxScrollTop : clamped,
    pinnedToBottom,
  };
}

export function shouldAutoScrollOnNewMessages(input: {
  pinnedToBottom: boolean;
  latestAuthorId: string | null;
  currentUserId: string;
}): boolean {
  if (input.pinnedToBottom) return true;
  if (input.latestAuthorId && input.latestAuthorId === input.currentUserId) return true;
  return false;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

function isValidSnapshot(value: unknown): value is ChatScrollSnapshot {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.atBottom === 'boolean' &&
    typeof v.scrollTop === 'number' &&
    Number.isFinite(v.scrollTop) &&
    (v.anchorMessageId === null || typeof v.anchorMessageId === 'string') &&
    typeof v.anchorOffset === 'number' &&
    Number.isFinite(v.anchorOffset) &&
    typeof v.updatedAt === 'number' &&
    Number.isFinite(v.updatedAt)
  );
}

export function readChatScrollStore(storage: StorageLike | null = getDefaultStorage()): ChatScrollStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CHAT_SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ChatScrollStore = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidSnapshot(val)) {
        result[key] = val;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function loadChatScrollSnapshot(
  conversationKey: string | null,
  storage: StorageLike | null = getDefaultStorage()
): ChatScrollSnapshot | null {
  if (!conversationKey) return null;
  const store = readChatScrollStore(storage);
  return store[conversationKey] ?? null;
}

export function saveChatScrollSnapshot(
  conversationKey: string,
  snapshot: ChatScrollSnapshot,
  storage: StorageLike | null = getDefaultStorage(),
  maxEntries: number = MAX_STORED_SCROLL_ENTRIES
): ChatScrollStore {
  const store = readChatScrollStore(storage);
  store[conversationKey] = {
    atBottom: Boolean(snapshot.atBottom),
    scrollTop: Math.max(0, Math.round(snapshot.scrollTop)),
    anchorMessageId: snapshot.anchorMessageId,
    anchorOffset: Math.round(snapshot.anchorOffset),
    updatedAt: snapshot.updatedAt,
  };

  const keys = Object.keys(store);
  if (keys.length > maxEntries) {
    keys.sort((a, b) => store[b].updatedAt - store[a].updatedAt);
    const keep = new Set(keys.slice(0, maxEntries));
    for (const k of keys) {
      if (!keep.has(k)) delete store[k];
    }
  }

  if (storage) {
    try {
      storage.setItem(CHAT_SCROLL_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore quota exceeded errors
    }
  }
  return store;
}
