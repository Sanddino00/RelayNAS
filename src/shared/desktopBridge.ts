import { clampPttReleaseDelayMs } from './voiceControls';

export type DesktopUpdateState =
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'restarting'
  | 'error';

export type NativeDesktopEvent =
  | { type: 'ptt_down' }
  | { type: 'ptt_up' }
  | { type: 'tray_toggle_mute' }
  | { type: 'tray_toggle_deafen' }
  | { type: 'tray_leave_voice' }
  | {
      type: 'update_status';
      state: DesktopUpdateState;
      message: string;
      version?: string | null;
      releaseUrl?: string | null;
    };

export interface RustPttConfigPayload {
  enabled: boolean;
  keyCode: string;
  releaseDelayMs: number;
  voiceConnected: boolean;
}

export interface RustVoiceStatePayload {
  connected: boolean;
  muted: boolean;
  deafened: boolean;
  channelName: string;
}

const VALID_UPDATE_STATES = new Set<DesktopUpdateState>([
  'checking',
  'available',
  'up_to_date',
  'downloading',
  'restarting',
  'error',
]);

export function parseNativeDesktopEvent(raw: unknown): NativeDesktopEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (
    type === 'ptt_down' ||
    type === 'ptt_up' ||
    type === 'tray_toggle_mute' ||
    type === 'tray_toggle_deafen' ||
    type === 'tray_leave_voice'
  ) {
    return { type };
  }
  if (type === 'update_status' && typeof obj.state === 'string' && VALID_UPDATE_STATES.has(obj.state as DesktopUpdateState)) {
    return {
      type: 'update_status',
      state: obj.state as DesktopUpdateState,
      message: typeof obj.message === 'string' ? obj.message.slice(0, 240) : '',
      version: typeof obj.version === 'string' ? obj.version.slice(0, 32) : null,
      releaseUrl: typeof obj.releaseUrl === 'string' ? obj.releaseUrl.slice(0, 300) : null,
    };
  }
  return null;
}

export function serializeRustPttConfig(config: RustPttConfigPayload): string {
  const safeKey = String(config.keyCode || 'KeyV')
    .trim()
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 24);
  return `ptt_config:${JSON.stringify({
    enabled: Boolean(config.enabled),
    keyCode: safeKey || 'KeyV',
    releaseDelayMs: clampPttReleaseDelayMs(config.releaseDelayMs),
    voiceConnected: Boolean(config.voiceConnected),
  })}`;
}

export function serializeRustVoiceState(state: RustVoiceStatePayload): string {
  return `voice_state:${JSON.stringify({
    connected: Boolean(state.connected),
    muted: Boolean(state.muted),
    deafened: Boolean(state.deafened),
    channelName: String(state.channelName || '').slice(0, 64),
  })}`;
}

export function serializeRustUnreadCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.min(9999, Math.floor(count))) : 0;
  return `unread_count:${safe}`;
}

export type RustHostAction =
  | 'open_config_dir'
  | 'open_app_dir'
  | 'open_settings'
  | 'check_for_updates'
  | 'install_update';

export function serializeRustHostAction(action: RustHostAction): string {
  return action;
}

export function formatWindowTitleBadge(baseTitle: string, unreadCount: number): string {
  const safe = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
  if (safe <= 0) return baseTitle;
  const badge = safe > 99 ? '99+' : String(safe);
  return `(${badge}) ${baseTitle}`;
}
