export const AUTH_SESSION_STORAGE_KEY = 'relaynas_auth_session_v1';
export const LAST_NAV_STORAGE_KEY = 'relaynas_last_nav_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StoredAuthSession {
  token: string;
  rememberMe: boolean;
  savedAt: number;
}

export interface StoredNavState {
  navMode: 'servers' | 'dms';
  activeServerId: string | null;
  activeChannelId: string | null;
  activeDmThreadId: string | null;
}

function getDefaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function parseStoredSession(raw: string | null): StoredAuthSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    if (typeof parsed.token !== 'string') return null;
    const trimmed = parsed.token.trim();
    if (trimmed.length < 12) return null;
    return {
      token: trimmed,
      rememberMe: parsed.rememberMe !== false,
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function loadStoredSessionToken(
  localStore: StorageLike | null = getDefaultLocalStorage(),
  sessionStore: StorageLike | null = getDefaultSessionStorage()
): StoredAuthSession | null {
  try {
    const fromLocal = parseStoredSession(localStore?.getItem(AUTH_SESSION_STORAGE_KEY) ?? null);
    if (fromLocal) return fromLocal;
  } catch {
    // Ignore storage access errors
  }

  try {
    const fromSession = parseStoredSession(sessionStore?.getItem(AUTH_SESSION_STORAGE_KEY) ?? null);
    if (fromSession) return fromSession;
  } catch {
    // Ignore storage access errors
  }

  return null;
}

export function saveStoredSessionToken(
  token: string,
  rememberMe = true,
  localStore: StorageLike | null = getDefaultLocalStorage(),
  sessionStore: StorageLike | null = getDefaultSessionStorage()
): void {
  const clean = token.trim();
  if (!clean) return;
  const payload = JSON.stringify({
    token: clean,
    rememberMe: Boolean(rememberMe),
    savedAt: Date.now(),
  } satisfies StoredAuthSession);

  if (rememberMe) {
    try {
      localStore?.setItem(AUTH_SESSION_STORAGE_KEY, payload);
    } catch {
      // Ignore quota / privacy errors
    }
    try {
      sessionStore?.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // Ignore
    }
  } else {
    try {
      sessionStore?.setItem(AUTH_SESSION_STORAGE_KEY, payload);
    } catch {
      // Ignore
    }
    try {
      localStore?.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export function clearStoredSessionToken(
  localStore: StorageLike | null = getDefaultLocalStorage(),
  sessionStore: StorageLike | null = getDefaultSessionStorage()
): void {
  try {
    localStore?.removeItem(AUTH_SESSION_STORAGE_KEY);
    localStore?.removeItem(LAST_NAV_STORAGE_KEY);
  } catch {
    // Ignore
  }
  try {
    sessionStore?.removeItem(AUTH_SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadLastNavState(
  localStore: StorageLike | null = getDefaultLocalStorage()
): StoredNavState | null {
  try {
    const raw = localStore?.getItem(LAST_NAV_STORAGE_KEY) ?? null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredNavState>;
    const navMode = parsed.navMode === 'dms' ? 'dms' : 'servers';
    return {
      navMode,
      activeServerId: typeof parsed.activeServerId === 'string' && parsed.activeServerId ? parsed.activeServerId : null,
      activeChannelId:
        typeof parsed.activeChannelId === 'string' && parsed.activeChannelId ? parsed.activeChannelId : null,
      activeDmThreadId:
        typeof parsed.activeDmThreadId === 'string' && parsed.activeDmThreadId ? parsed.activeDmThreadId : null,
    };
  } catch {
    return null;
  }
}

export function saveLastNavState(
  state: StoredNavState,
  localStore: StorageLike | null = getDefaultLocalStorage()
): void {
  try {
    localStore?.setItem(LAST_NAV_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}
