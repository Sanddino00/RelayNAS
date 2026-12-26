export type ScreenSharePreset = '720p30' | '1080p30';

export interface ScreenSharePresetConfig {
  id: ScreenSharePreset;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrateBps: number;
  description: string;
}

export const SCREEN_SHARE_PRESETS: Record<ScreenSharePreset, ScreenSharePresetConfig> = {
  '720p30': {
    id: '720p30',
    label: '720p · 30 FPS',
    shortLabel: '720p 30fps',
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrateBps: 2_500_000,
    description: 'Smooth low-bandwidth P2P stream (~2.5 Mbps)',
  },
  '1080p30': {
    id: '1080p30',
    label: '1080p · 30 FPS',
    shortLabel: '1080p 30fps',
    width: 1920,
    height: 1080,
    frameRate: 30,
    maxBitrateBps: 5_000_000,
    description: 'Sharp full-HD P2P stream (~5 Mbps)',
  },
};

export function normalizeScreenSharePreset(raw: unknown): ScreenSharePreset {
  return raw === '1080p30' ? '1080p30' : '720p30';
}

export function getScreenSharePresetConfig(preset: ScreenSharePreset): ScreenSharePresetConfig {
  return SCREEN_SHARE_PRESETS[preset] || SCREEN_SHARE_PRESETS['720p30'];
}

/**
 * Builds standard getDisplayMedia constraints capped at 720p/1080p @ 30 FPS
 * for crisp low-CPU P2P screen sharing.
 */
export function buildDisplayMediaConstraints(
  preset: ScreenSharePreset,
  includeAudio: boolean
): DisplayMediaStreamOptions {
  const cfg = getScreenSharePresetConfig(preset);
  const options: DisplayMediaStreamOptions & {
    systemAudio?: 'include' | 'exclude';
    selfBrowserSurface?: 'include' | 'exclude';
  } = {
    video: {
      width: { ideal: cfg.width, max: cfg.width },
      height: { ideal: cfg.height, max: cfg.height },
      frameRate: { ideal: cfg.frameRate, max: cfg.frameRate },
    },
    audio: includeAudio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      : false,
  };
  if (includeAudio) {
    options.systemAudio = 'include';
  }
  return options;
}

/**
 * Deterministic WebRTC Perfect Negotiation tie-breaker.
 * One peer is always "polite" (rolls back on glare) and the other "impolite",
 * allowing live mid-call P2P screen share renegotiation without dropping voice.
 */
export function isPolitePeer(selfUserId: string, peerUserId: string): boolean {
  return selfUserId.localeCompare(peerUserId) < 0;
}

export type PeerTransportKind = 'direct-lan' | 'direct-p2p' | 'relayed' | 'connecting';

export function classifyIceCandidateTypes(
  localType?: string | null,
  remoteType?: string | null
): PeerTransportKind {
  if (!localType && !remoteType) return 'connecting';
  if (localType === 'relay' || remoteType === 'relay') return 'relayed';
  if (localType === 'host' && remoteType === 'host') return 'direct-lan';
  return 'direct-p2p';
}

export function formatPeerTransportLabel(kind: PeerTransportKind): string {
  switch (kind) {
    case 'direct-lan':
      return 'Direct LAN P2P';
    case 'direct-p2p':
      return 'Direct P2P';
    case 'relayed':
      return 'Relayed';
    default:
      return 'Connecting P2P…';
  }
}

export function formatStreamSpecs(
  preset: ScreenSharePreset | null | undefined,
  actualWidth?: number,
  actualHeight?: number
): string {
  if (actualWidth && actualHeight && actualWidth > 0 && actualHeight > 0) {
    const labelHeight = actualHeight >= 1000 ? '1080p' : actualHeight >= 700 ? '720p' : `${actualHeight}p`;
    return `${labelHeight} · 30 FPS`;
  }
  const cfg = getScreenSharePresetConfig(normalizeScreenSharePreset(preset));
  return cfg.label;
}
