export interface NotificationPreferences {
  desktopEnabled: boolean;
  soundEnabled: boolean;
  mutedChannelIds: string[];
  mutedDmIds: string[];
}

const STORAGE_KEY = 'relaynas_notification_prefs_v1';

const DEFAULT_PREFS: NotificationPreferences = {
  desktopEnabled: true,
  soundEnabled: true,
  mutedChannelIds: [],
  mutedDmIds: [],
};

export function loadNotificationPrefs(): NotificationPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      desktopEnabled: parsed.desktopEnabled !== false,
      soundEnabled: parsed.soundEnabled !== false,
      mutedChannelIds: Array.isArray(parsed.mutedChannelIds)
        ? parsed.mutedChannelIds.filter((id): id is string => typeof id === 'string')
        : [],
      mutedDmIds: Array.isArray(parsed.mutedDmIds)
        ? parsed.mutedDmIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

let sharedAudioCtx: AudioContext | null = null;

/**
 * Plays a gentle, short synthesized chime using Web Audio API (zero external audio files needed).
 */
export function playNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.setValueAtTime(880, now + 0.08); // A5
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

export function dispatchNativeAlert(
  title: string,
  body: string,
  prefs: NotificationPreferences
): void {
  if (prefs.soundEnabled) {
    playNotificationChime();
  }
  if (
    prefs.desktopEnabled &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(title, {
        body: body.slice(0, 140),
        silent: true, // We handle optional chime ourselves
      });
    } catch {
      // Ignore notification constructor failure in restricted iframes
    }
  }
}
