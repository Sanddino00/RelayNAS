export const MIN_PEER_VOLUME = 0;
export const MAX_PEER_VOLUME = 2;
export const DEFAULT_PEER_VOLUME = 1;

export const DEFAULT_PTT_RELEASE_DELAY_MS = 180;
export const MIN_PTT_RELEASE_DELAY_MS = 0;
export const MAX_PTT_RELEASE_DELAY_MS = 600;

export const PRESET_PTT_KEYS: Array<{ code: string; label: string }> = [
  { code: 'KeyV', label: 'V' },
  { code: 'KeyT', label: 'T' },
  { code: 'Space', label: 'Spacebar' },
  { code: 'AltLeft', label: 'Left Alt' },
  { code: 'ControlLeft', label: 'Left Ctrl' },
  { code: 'Backquote', label: 'Backtick (`)' },
];

const SPECIAL_KEY_LABELS: Record<string, string> = {
  Space: 'Spacebar',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  Backquote: 'Backtick (`)',
  CapsLock: 'Caps Lock',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  Mouse3: 'Mouse Back',
  Mouse4: 'Mouse Forward',
};

const BLOCKED_PTT_KEYS = new Set(['Escape', 'Tab', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);

export function clampPeerVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_PEER_VOLUME;
  const clamped = Math.max(MIN_PEER_VOLUME, Math.min(MAX_PEER_VOLUME, volume));
  return Math.round(clamped * 100) / 100;
}

export function formatPeerVolumePercent(volume: number): string {
  return `${Math.round(clampPeerVolume(volume) * 100)}%`;
}

export function clampPttReleaseDelayMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_PTT_RELEASE_DELAY_MS;
  return Math.max(MIN_PTT_RELEASE_DELAY_MS, Math.min(MAX_PTT_RELEASE_DELAY_MS, Math.round(ms)));
}

export function isBindablePttKeyCode(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return false;
  return !BLOCKED_PTT_KEYS.has(trimmed);
}

export function formatPttKeyCode(code: string): string {
  const trimmed = (code || '').trim();
  if (!trimmed) return 'V';
  if (SPECIAL_KEY_LABELS[trimmed]) {
    return SPECIAL_KEY_LABELS[trimmed];
  }
  if (/^Key[A-Z]$/.test(trimmed)) {
    return trimmed.slice(3);
  }
  if (/^Digit[0-9]$/.test(trimmed)) {
    return trimmed.slice(5);
  }
  if (/^Numpad[0-9]$/.test(trimmed)) {
    return `Num ${trimmed.slice(6)}`;
  }
  if (/^F([1-9]|1[0-2])$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed;
}

export const DEFAULT_NOISE_GATE_THRESHOLD = 18;
export const DEFAULT_NOISE_GATE_HOLD_MS = 220;
export const MIN_NOISE_GATE_HOLD_MS = 50;
export const MAX_NOISE_GATE_HOLD_MS = 1000;
export const DEFAULT_STREAM_VOLUME = 0.85;

export function clampNoiseGateThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_NOISE_GATE_THRESHOLD;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clampNoiseGateHoldMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_NOISE_GATE_HOLD_MS;
  return Math.max(MIN_NOISE_GATE_HOLD_MS, Math.min(MAX_NOISE_GATE_HOLD_MS, Math.round(ms)));
}

export function clampStreamVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_STREAM_VOLUME;
  return Math.round(Math.max(0, Math.min(1, volume)) * 100) / 100;
}

export interface NoiseGateState {
  isOpen: boolean;
  lastAboveThresholdAt: number;
}

/**
 * Pure voice noise gate state transition with hysteresis + hold tail so speech
 * never clips between syllables while silencing background fan/keyboard hum.
 */
export function evaluateNoiseGateStep(
  prev: NoiseGateState,
  inputLevel: number,
  threshold: number,
  holdMs: number,
  nowMs: number
): NoiseGateState {
  const safeThreshold = clampNoiseGateThreshold(threshold);
  const safeHold = clampNoiseGateHoldMs(holdMs);
  // 3-point hysteresis below open threshold avoids rapid chatter around the threshold
  const closeThreshold = Math.max(0, safeThreshold - 3);

  if (inputLevel >= safeThreshold) {
    return { isOpen: true, lastAboveThresholdAt: nowMs };
  }
  if (prev.isOpen) {
    if (inputLevel >= closeThreshold) {
      return { isOpen: true, lastAboveThresholdAt: nowMs };
    }
    if (nowMs - prev.lastAboveThresholdAt <= safeHold) {
      return { isOpen: true, lastAboveThresholdAt: prev.lastAboveThresholdAt };
    }
  }
  return { isOpen: false, lastAboveThresholdAt: prev.lastAboveThresholdAt };
}

export function parseStoredPeerVolumes(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [userId, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof userId === 'string' && userId && typeof val === 'number' && Number.isFinite(val)) {
        out[userId] = clampPeerVolume(val);
      }
    }
    return out;
  } catch {
    return {};
  }
}
