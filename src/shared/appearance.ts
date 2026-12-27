import type {
  BackgroundMediaKind,
  MessageLayoutMode,
  ServerThemeColors,
  ServerThemeConfig,
} from './types';

export const ALLOWED_BACKGROUND_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const ALLOWED_BACKGROUND_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
]);

export const ALLOWED_BACKGROUND_MIMES = new Set([
  ...ALLOWED_BACKGROUND_IMAGE_MIMES,
  ...ALLOWED_BACKGROUND_VIDEO_MIMES,
]);

export const SERVER_BACKGROUND_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
export const LOCAL_WALLPAPER_MAX_BYTES = 75 * 1024 * 1024; // 75 MB local IndexedDB cap

export const DEFAULT_BACKGROUND_DIM = 0.48;
export const DEFAULT_BACKGROUND_BLUR = 0;
export const DEFAULT_PANEL_OPACITY = 0.78;
export const DEFAULT_CORNER_RADIUS_PX = 10;

export interface ClientAppearancePrefs {
  hasLocalWallpaper: boolean;
  localWallpaperKind: BackgroundMediaKind | null;
  localWallpaperName: string | null;
  localWallpaperMimeType: string | null;
  backgroundDim: number;
  backgroundBlur: number;
  panelOpacity: number;
  pauseVideoWhenUnfocused: boolean;
  messageLayout: MessageLayoutMode;
  cornerRadiusPx: number;
  allowServerThemes: boolean;
}

export const DEFAULT_APPEARANCE_PREFS: ClientAppearancePrefs = {
  hasLocalWallpaper: false,
  localWallpaperKind: null,
  localWallpaperName: null,
  localWallpaperMimeType: null,
  backgroundDim: DEFAULT_BACKGROUND_DIM,
  backgroundBlur: DEFAULT_BACKGROUND_BLUR,
  panelOpacity: DEFAULT_PANEL_OPACITY,
  pauseVideoWhenUnfocused: true,
  messageLayout: 'classic',
  cornerRadiusPx: DEFAULT_CORNER_RADIUS_PX,
  allowServerThemes: true,
};

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function isValidRgbaOrHexBorder(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return true;
  return /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)$/.test(trimmed);
}

export function getBackgroundMediaKind(mimeType: string | null | undefined): BackgroundMediaKind | null {
  if (!mimeType) return null;
  const lower = mimeType.toLowerCase().split(';')[0].trim();
  if (ALLOWED_BACKGROUND_VIDEO_MIMES.has(lower)) return 'video';
  if (ALLOWED_BACKGROUND_IMAGE_MIMES.has(lower)) return 'image';
  return null;
}

export function getSafeExtensionForBackgroundMime(mimeType: string): string | null {
  switch (mimeType.toLowerCase().split(';')[0].trim()) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/avif':
      return 'avif';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    default:
      return null;
  }
}

/**
 * Verifies real magic bytes for uploaded wallpaper images/GIFs/MP4/WebM videos
 * so disguised HTML/SVG/script files are always rejected server-side.
 */
export function detectAllowedBackgroundMimeFromBytes(
  bytes: Uint8Array,
  declaredMime?: string | null
): string | null {
  if (!bytes || bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // WebM / EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }

  // ISO Base Media File Format (MP4 / AVIF): bytes 4..7 == "ftyp"
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || (declaredMime || '').toLowerCase() === 'image/avif') {
      return 'image/avif';
    }
    return 'video/mp4';
  }

  return null;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clampedAlpha = clampNumber(alpha, 0, 1, 1);
  if (!isValidHexColor(hex)) {
    return `rgba(14, 17, 22, ${clampedAlpha.toFixed(3)})`;
  }
  const clean = hex.trim().slice(1);
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(3)})`;
}

export function sanitizeMessageLayout(value: unknown): MessageLayoutMode {
  if (value === 'glass' || value === 'compact' || value === 'classic') {
    return value;
  }
  return 'classic';
}

export function sanitizeCornerRadiusPx(value: unknown): number {
  return Math.round(clampNumber(value, 2, 20, DEFAULT_CORNER_RADIUS_PX));
}

export function sanitizeServerThemeColors(raw: unknown): ServerThemeColors | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const requiredKeys = [
    'bgMain',
    'bgSidebar',
    'bgRail',
    'bgSurface',
    'bgElevated',
    'accent',
    'accentHover',
    'textPrimary',
    'textSecondary',
    'textMuted',
  ] as const;

  for (const key of requiredKeys) {
    if (!isValidHexColor(obj[key])) {
      return null;
    }
  }

  const isLight = Boolean(obj.isLight);
  const borderSubtle = isValidRgbaOrHexBorder(obj.borderSubtle)
    ? String(obj.borderSubtle).trim()
    : isLight
      ? 'rgba(15, 23, 42, 0.11)'
      : 'rgba(255, 255, 255, 0.09)';

  const presetId =
    typeof obj.presetId === 'string' && /^[a-z0-9-]{1,48}$/i.test(obj.presetId.trim())
      ? obj.presetId.trim()
      : null;

  return {
    presetId,
    bgMain: String(obj.bgMain).trim(),
    bgSidebar: String(obj.bgSidebar).trim(),
    bgRail: String(obj.bgRail).trim(),
    bgSurface: String(obj.bgSurface).trim(),
    bgElevated: String(obj.bgElevated).trim(),
    accent: String(obj.accent).trim(),
    accentHover: String(obj.accentHover).trim(),
    textPrimary: String(obj.textPrimary).trim(),
    textSecondary: String(obj.textSecondary).trim(),
    textMuted: String(obj.textMuted).trim(),
    borderSubtle,
    isLight,
  };
}

export function sanitizeServerThemeConfig(raw: unknown): ServerThemeConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawBgId =
    typeof obj.backgroundId === 'string' && /^bg_[a-zA-Z0-9_-]{6,32}$/.test(obj.backgroundId.trim())
      ? obj.backgroundId.trim()
      : null;
  const rawMime =
    typeof obj.backgroundMimeType === 'string' &&
    ALLOWED_BACKGROUND_MIMES.has(obj.backgroundMimeType.toLowerCase().trim())
      ? obj.backgroundMimeType.toLowerCase().trim()
      : null;

  return {
    enabled: Boolean(obj.enabled),
    colors: sanitizeServerThemeColors(obj.colors),
    backgroundId: rawBgId,
    backgroundMimeType: rawBgId ? rawMime : null,
    backgroundDim: Number(clampNumber(obj.backgroundDim, 0, 0.9, DEFAULT_BACKGROUND_DIM).toFixed(2)),
    backgroundBlur: Math.round(clampNumber(obj.backgroundBlur, 0, 24, DEFAULT_BACKGROUND_BLUR)),
    panelOpacity: Number(clampNumber(obj.panelOpacity, 0.4, 1, DEFAULT_PANEL_OPACITY).toFixed(2)),
  };
}

export function parseStoredServerThemeConfig(rawJson: unknown): ServerThemeConfig | null {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return null;
  try {
    return sanitizeServerThemeConfig(JSON.parse(rawJson));
  } catch {
    return null;
  }
}

export function sanitizeClientAppearancePrefs(raw: unknown): ClientAppearancePrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APPEARANCE_PREFS };
  const obj = raw as Record<string, unknown>;
  const rawMime =
    typeof obj.localWallpaperMimeType === 'string' &&
    ALLOWED_BACKGROUND_MIMES.has(obj.localWallpaperMimeType.toLowerCase().trim())
      ? obj.localWallpaperMimeType.toLowerCase().trim()
      : null;
  const rawKind =
    obj.localWallpaperKind === 'video' || obj.localWallpaperKind === 'image'
      ? obj.localWallpaperKind
      : getBackgroundMediaKind(rawMime);

  return {
    hasLocalWallpaper: Boolean(obj.hasLocalWallpaper && rawKind),
    localWallpaperKind: obj.hasLocalWallpaper ? rawKind : null,
    localWallpaperName:
      obj.hasLocalWallpaper && typeof obj.localWallpaperName === 'string'
        ? obj.localWallpaperName.slice(0, 120)
        : null,
    localWallpaperMimeType: obj.hasLocalWallpaper ? rawMime : null,
    backgroundDim: Number(clampNumber(obj.backgroundDim, 0, 0.9, DEFAULT_BACKGROUND_DIM).toFixed(2)),
    backgroundBlur: Math.round(clampNumber(obj.backgroundBlur, 0, 24, DEFAULT_BACKGROUND_BLUR)),
    panelOpacity: Number(clampNumber(obj.panelOpacity, 0.4, 1, DEFAULT_PANEL_OPACITY).toFixed(2)),
    pauseVideoWhenUnfocused: obj.pauseVideoWhenUnfocused !== false,
    messageLayout: sanitizeMessageLayout(obj.messageLayout),
    cornerRadiusPx: sanitizeCornerRadiusPx(obj.cornerRadiusPx),
    allowServerThemes: obj.allowServerThemes !== false,
  };
}

export interface ResolvedWorkspaceAppearance {
  colors: ServerThemeColors;
  usingServerTheme: boolean;
  wallpaperSource: 'server' | 'local' | 'none';
  wallpaperKind: BackgroundMediaKind | null;
  serverBackgroundId: string | null;
  backgroundDim: number;
  backgroundBlur: number;
  panelOpacity: number;
  messageLayout: MessageLayoutMode;
  cornerRadiusPx: number;
  pauseVideoWhenUnfocused: boolean;
}

/**
 * Pure resolver combining the user's personal PC theme + local wallpaper preferences
 * with an optional server-defined theme & background when viewing a server.
 */
export function resolveEffectiveAppearance(
  localTheme: ServerThemeColors,
  localPrefs: ClientAppearancePrefs,
  activeServerTheme: ServerThemeConfig | null | undefined,
  isInServerView: boolean
): ResolvedWorkspaceAppearance {
  const applyServer = Boolean(
    isInServerView && localPrefs.allowServerThemes && activeServerTheme?.enabled
  );

  const effectiveColors: ServerThemeColors =
    applyServer && activeServerTheme?.colors ? activeServerTheme.colors : localTheme;

  const serverHasBackground = Boolean(
    applyServer &&
      activeServerTheme?.backgroundId &&
      getBackgroundMediaKind(activeServerTheme.backgroundMimeType)
  );

  if (serverHasBackground && activeServerTheme) {
    return {
      colors: effectiveColors,
      usingServerTheme: true,
      wallpaperSource: 'server',
      wallpaperKind: getBackgroundMediaKind(activeServerTheme.backgroundMimeType),
      serverBackgroundId: activeServerTheme.backgroundId,
      backgroundDim: activeServerTheme.backgroundDim,
      backgroundBlur: activeServerTheme.backgroundBlur,
      panelOpacity: activeServerTheme.panelOpacity,
      messageLayout: localPrefs.messageLayout,
      cornerRadiusPx: localPrefs.cornerRadiusPx,
      pauseVideoWhenUnfocused: localPrefs.pauseVideoWhenUnfocused,
    };
  }

  if (localPrefs.hasLocalWallpaper && localPrefs.localWallpaperKind) {
    return {
      colors: effectiveColors,
      usingServerTheme: applyServer && Boolean(activeServerTheme?.colors),
      wallpaperSource: 'local',
      wallpaperKind: localPrefs.localWallpaperKind,
      serverBackgroundId: null,
      backgroundDim: localPrefs.backgroundDim,
      backgroundBlur: localPrefs.backgroundBlur,
      panelOpacity: localPrefs.panelOpacity,
      messageLayout: localPrefs.messageLayout,
      cornerRadiusPx: localPrefs.cornerRadiusPx,
      pauseVideoWhenUnfocused: localPrefs.pauseVideoWhenUnfocused,
    };
  }

  return {
    colors: effectiveColors,
    usingServerTheme: applyServer && Boolean(activeServerTheme?.colors),
    wallpaperSource: 'none',
    wallpaperKind: null,
    serverBackgroundId: null,
    backgroundDim: 0,
    backgroundBlur: 0,
    panelOpacity: 1,
    messageLayout: localPrefs.messageLayout,
    cornerRadiusPx: localPrefs.cornerRadiusPx,
    pauseVideoWhenUnfocused: localPrefs.pauseVideoWhenUnfocused,
  };
}
