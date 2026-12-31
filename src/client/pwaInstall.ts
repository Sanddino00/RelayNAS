export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) {
    fn();
  }
}

export function initPwaInstallSupport(): void {
  if (typeof window === 'undefined') return;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isStandalone) {
    installed = true;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    emit();
  });

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Optional on self-signed LAN certificates; ready-to-run download handles those cleanly
    });
  }
}

export function getPwaInstallState(): { canInstall: boolean; isInstalled: boolean } {
  return {
    canInstall: deferredPrompt !== null,
    isInstalled: installed,
  };
}

export function subscribePwaInstallState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  emit();
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    installed = true;
    emit();
  }
  return choice.outcome;
}

export interface AndroidHostInfo {
  version: string;
  versionCode: number;
  platform: 'android';
  autoUpdate: boolean;
  serverUrl: string;
}

export interface AndroidNativeUpdateEvent {
  type: 'update_status';
  state: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'error';
  message: string;
  version?: string | null;
  releaseUrl?: string | null;
}

interface RelayNasAndroidBridgeApi {
  getHostInfo?: () => string;
  getLastUpdateEvent?: () => string;
  openServerSettings?: () => void;
  checkForUpdates?: () => void;
  installUpdate?: () => void;
}

declare global {
  interface Window {
    __RELAYNAS_ANDROID__?: Partial<AndroidHostInfo>;
    __RELAYNAS_ANDROID_LAST_EVENT__?: unknown;
    RelayNasAndroid?: RelayNasAndroidBridgeApi;
    __relayNasAndroidEvent?: (payload: unknown) => void;
  }
}

export function detectClientOs(): 'windows' | 'macos' | 'linux' {
  if (typeof navigator === 'undefined') return 'windows';
  const raw = `${navigator.userAgent || ''} ${navigator.platform || ''}`.toLowerCase();
  if (raw.includes('mac')) return 'macos';
  if (raw.includes('linux') && !raw.includes('android')) return 'linux';
  return 'windows';
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent || '');
}

export function getAndroidHostInfo(): AndroidHostInfo | null {
  if (typeof window === 'undefined') return null;
  let raw: Partial<AndroidHostInfo> | null = window.__RELAYNAS_ANDROID__ || null;
  if (!raw && window.RelayNasAndroid?.getHostInfo) {
    try {
      raw = JSON.parse(window.RelayNasAndroid.getHostInfo()) as Partial<AndroidHostInfo>;
    } catch {
      raw = null;
    }
  }
  if (!raw || typeof raw !== 'object') return null;
  return {
    version: String(raw.version || '2.5.9'),
    versionCode: Number(raw.versionCode || 1),
    platform: 'android',
    autoUpdate: raw.autoUpdate !== false,
    serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl : '',
  };
}

export function isAndroidNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    getAndroidHostInfo() ||
      window.RelayNasAndroid ||
      /RelayNAS-Android\//i.test(navigator.userAgent || '')
  );
}

export function detectClientPlatform(): 'windows' | 'macos' | 'linux' | 'android' {
  if (isAndroidNativeApp() || isAndroidDevice()) return 'android';
  return detectClientOs();
}

export function openAndroidServerSettings(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.RelayNasAndroid?.openServerSettings) {
      window.RelayNasAndroid.openServerSettings();
      return true;
    }
  } catch {
    // ignore outside Android WebView
  }
  return false;
}

export function triggerAndroidUpdateCheck(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.RelayNasAndroid?.checkForUpdates) {
      window.RelayNasAndroid.checkForUpdates();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function triggerAndroidUpdateInstall(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.RelayNasAndroid?.installUpdate) {
      window.RelayNasAndroid.installUpdate();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

const VALID_ANDROID_UPDATE_STATES = new Set<AndroidNativeUpdateEvent['state']>([
  'checking',
  'available',
  'up_to_date',
  'downloading',
  'error',
]);

export function parseAndroidUpdateEvent(payload: unknown): AndroidNativeUpdateEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  if (obj.type !== 'update_status') return null;
  const state = typeof obj.state === 'string' ? obj.state : '';
  if (!VALID_ANDROID_UPDATE_STATES.has(state as AndroidNativeUpdateEvent['state'])) return null;
  return {
    type: 'update_status',
    state: state as AndroidNativeUpdateEvent['state'],
    message: typeof obj.message === 'string' ? obj.message : '',
    version: typeof obj.version === 'string' ? obj.version : null,
    releaseUrl: typeof obj.releaseUrl === 'string' ? obj.releaseUrl : null,
  };
}

export function getLastAndroidUpdateEvent(): AndroidNativeUpdateEvent | null {
  if (typeof window === 'undefined') return null;
  const fromWindow = parseAndroidUpdateEvent(window.__RELAYNAS_ANDROID_LAST_EVENT__);
  if (fromWindow) return fromWindow;
  if (window.RelayNasAndroid?.getLastUpdateEvent) {
    try {
      const raw = window.RelayNasAndroid.getLastUpdateEvent();
      if (raw) {
        return parseAndroidUpdateEvent(JSON.parse(raw));
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function subscribeAndroidNativeEvents(
  listener: (event: AndroidNativeUpdateEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handlePayload = (payload: unknown) => {
    const parsed = parseAndroidUpdateEvent(payload);
    if (parsed) listener(parsed);
  };

  const prev = window.__relayNasAndroidEvent;
  window.__relayNasAndroidEvent = (payload: unknown) => {
    handlePayload(payload);
    if (typeof prev === 'function') prev(payload);
  };

  const domListener = (ev: Event) => {
    handlePayload((ev as CustomEvent<unknown>).detail);
  };
  window.addEventListener('relaynas:android', domListener);

  return () => {
    window.removeEventListener('relaynas:android', domListener);
    if (prev) {
      window.__relayNasAndroidEvent = prev;
    } else {
      delete window.__relayNasAndroidEvent;
    }
  };
}
