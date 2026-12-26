import {
  parseNativeDesktopEvent,
  serializeRustHostAction,
  serializeRustPttConfig,
  serializeRustUnreadCount,
  serializeRustVoiceState,
  type NativeDesktopEvent,
  type RustPttConfigPayload,
  type RustVoiceStatePayload,
} from '../shared/desktopBridge';

export interface RustDesktopHostInfo {
  version: string;
  autoUpdate: boolean;
  globalPtt: boolean;
  systemTray: boolean;
  openFolders: boolean;
  configPath: string;
  appDir: string;
}

declare global {
  interface Window {
    __RELAYNAS_RUST__?: Partial<RustDesktopHostInfo>;
    ipc?: {
      postMessage: (message: string) => void;
    };
    __relayNasNativeEvent?: (payload: unknown) => void;
  }
}

export function getRustDesktopHostInfo(): RustDesktopHostInfo | null {
  if (typeof window === 'undefined') return null;
  const info = window.__RELAYNAS_RUST__;
  if (info && typeof info === 'object') {
    return {
      version: String(info.version || '2.0'),
      autoUpdate: Boolean(info.autoUpdate),
      globalPtt: Boolean(info.globalPtt),
      systemTray: Boolean(info.systemTray),
      openFolders: info.openFolders !== false,
      configPath: typeof info.configPath === 'string' ? info.configPath : '',
      appDir: typeof info.appDir === 'string' ? info.appDir : '',
    };
  }
  return null;
}

export function isRustDesktopApp(): boolean {
  return getRustDesktopHostInfo() !== null;
}

function postRustIpc(message: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      window.ipc.postMessage(message);
      return true;
    }
  } catch {
    // Ignore IPC errors outside Rust WebView
  }
  return false;
}

export function syncRustPttConfig(config: RustPttConfigPayload): void {
  if (!isRustDesktopApp()) return;
  postRustIpc(serializeRustPttConfig(config));
}

export function syncRustVoiceState(state: RustVoiceStatePayload): void {
  if (!isRustDesktopApp()) return;
  postRustIpc(serializeRustVoiceState(state));
}

export function syncRustUnreadCount(unreadCount: number): void {
  if (!isRustDesktopApp()) return;
  postRustIpc(serializeRustUnreadCount(unreadCount));
}

export function openRustConfigLocation(): boolean {
  if (!isRustDesktopApp()) return false;
  return postRustIpc(serializeRustHostAction('open_config_dir'));
}

export function openRustAppDirectory(): boolean {
  if (!isRustDesktopApp()) return false;
  return postRustIpc(serializeRustHostAction('open_app_dir'));
}

export function openRustServerSettings(): boolean {
  if (!isRustDesktopApp()) return false;
  return postRustIpc(serializeRustHostAction('open_settings'));
}

export function triggerRustUpdateCheck(): boolean {
  if (!isRustDesktopApp()) return false;
  return postRustIpc(serializeRustHostAction('check_for_updates'));
}

export function triggerRustUpdateInstall(): boolean {
  if (!isRustDesktopApp()) return false;
  return postRustIpc(serializeRustHostAction('install_update'));
}

export function subscribeNativeDesktopEvents(
  listener: (event: NativeDesktopEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const prevHandler = window.__relayNasNativeEvent;
  const handlePayload = (payload: unknown) => {
    const parsed = parseNativeDesktopEvent(payload);
    if (parsed) {
      listener(parsed);
    }
  };

  window.__relayNasNativeEvent = (payload: unknown) => {
    handlePayload(payload);
    if (typeof prevHandler === 'function') {
      prevHandler(payload);
    }
  };

  const domListener = (ev: Event) => {
    const custom = ev as CustomEvent<unknown>;
    handlePayload(custom.detail);
  };
  window.addEventListener('relaynas:native', domListener);

  return () => {
    window.removeEventListener('relaynas:native', domListener);
    if (prevHandler) {
      window.__relayNasNativeEvent = prevHandler;
    } else {
      delete window.__relayNasNativeEvent;
    }
  };
}
