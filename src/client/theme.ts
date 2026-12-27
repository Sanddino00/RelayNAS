import {
  DEFAULT_APPEARANCE_PREFS,
  DEFAULT_CORNER_RADIUS_PX,
  hexToRgba,
  sanitizeClientAppearancePrefs,
  sanitizeCornerRadiusPx,
  type ClientAppearancePrefs,
} from '../shared/appearance';
import type { ServerThemeColors } from '../shared/types';

export type { ClientAppearancePrefs };
export type ThemeFilterMode = 'all' | 'dark' | 'light';

export interface ClientColorScheme {
  id: string;
  name: string;
  bgMain: string;
  bgSidebar: string;
  bgRail: string;
  bgSurface: string;
  bgElevated: string;
  accent: string;
  accentHover: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  isLight?: boolean;
}

export const THEME_PRESETS: ClientColorScheme[] = [
  {
    id: 'truenas-slate',
    name: 'TrueNAS Slate',
    bgMain: '#0E1116',
    bgSidebar: '#12161E',
    bgRail: '#0B0D12',
    bgSurface: '#141922',
    bgElevated: '#1D2533',
    accent: '#0095D5',
    accentHover: '#0082BA',
    textPrimary: '#E6EDF3',
    textSecondary: '#B8C4D4',
    textMuted: '#7D8C9F',
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
  },
  {
    id: 'midnight-obsidian',
    name: 'Midnight Obsidian',
    bgMain: '#09090B',
    bgSidebar: '#101014',
    bgRail: '#060608',
    bgSurface: '#16161C',
    bgElevated: '#22222C',
    accent: '#6366F1',
    accentHover: '#4F46E5',
    textPrimary: '#F4F4F5',
    textSecondary: '#C4C4CC',
    textMuted: '#81818E',
    borderSubtle: 'rgba(255, 255, 255, 0.09)',
  },
  {
    id: 'discord-ash',
    name: 'Charcoal Blurple',
    bgMain: '#313338',
    bgSidebar: '#2B2D31',
    bgRail: '#1E1F22',
    bgSurface: '#2B2D31',
    bgElevated: '#383A40',
    accent: '#5865F2',
    accentHover: '#4752C4',
    textPrimary: '#F2F3F5',
    textSecondary: '#C4C9CE',
    textMuted: '#949BA4',
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
  },
  {
    id: 'oled-pitch',
    name: 'OLED Pitch',
    bgMain: '#000000',
    bgSidebar: '#08090B',
    bgRail: '#000000',
    bgSurface: '#0E1014',
    bgElevated: '#171A21',
    accent: '#2563EB',
    accentHover: '#1D4ED8',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#8593A8',
    borderSubtle: 'rgba(255, 255, 255, 0.11)',
  },
  {
    id: 'emerald-zfs',
    name: 'Emerald Terminal',
    bgMain: '#0A100E',
    bgSidebar: '#0E1714',
    bgRail: '#070B0A',
    bgSurface: '#121F1A',
    bgElevated: '#1B2D26',
    accent: '#10B981',
    accentHover: '#059669',
    textPrimary: '#ECFDF5',
    textSecondary: '#A7C4B8',
    textMuted: '#6D8C80',
    borderSubtle: 'rgba(167, 243, 208, 0.1)',
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Blue',
    bgMain: '#1B2028',
    bgSidebar: '#212731',
    bgRail: '#161A21',
    bgSurface: '#262E3A',
    bgElevated: '#313B4A',
    accent: '#5E81AC',
    accentHover: '#4C6B91',
    textPrimary: '#ECEFF4',
    textSecondary: '#C6CEDB',
    textMuted: '#8F9BB0',
    borderSubtle: 'rgba(236, 239, 244, 0.09)',
  },
  {
    id: 'ocean-abyss',
    name: 'Ocean Abyss',
    bgMain: '#0B1520',
    bgSidebar: '#0F1C2A',
    bgRail: '#070E16',
    bgSurface: '#142436',
    bgElevated: '#1C3148',
    accent: '#0E7490',
    accentHover: '#155E75',
    textPrimary: '#EEF6FC',
    textSecondary: '#B5CADB',
    textMuted: '#7B97B0',
    borderSubtle: 'rgba(186, 230, 253, 0.1)',
  },
  {
    id: 'amethyst-dusk',
    name: 'Amethyst Dusk',
    bgMain: '#16141F',
    bgSidebar: '#1C1928',
    bgRail: '#110F18',
    bgSurface: '#221F30',
    bgElevated: '#2C283E',
    accent: '#7C3AED',
    accentHover: '#6D28D9',
    textPrimary: '#F3F1FA',
    textSecondary: '#C8C2DE',
    textMuted: '#8E86AA',
    borderSubtle: 'rgba(232, 226, 255, 0.09)',
  },
  {
    id: 'crimson-velvet',
    name: 'Crimson Velvet',
    bgMain: '#140E11',
    bgSidebar: '#1B1216',
    bgRail: '#0E090B',
    bgSurface: '#22161B',
    bgElevated: '#2E1E25',
    accent: '#E11D48',
    accentHover: '#BE123C',
    textPrimary: '#FAF2F4',
    textSecondary: '#D8C0C7',
    textMuted: '#9E828B',
    borderSubtle: 'rgba(255, 228, 235, 0.09)',
  },
  {
    id: 'amber-studio',
    name: 'Amber Carbon',
    bgMain: '#121110',
    bgSidebar: '#181614',
    bgRail: '#0D0C0B',
    bgSurface: '#1F1C19',
    bgElevated: '#2C2722',
    accent: '#D97706',
    accentHover: '#B45309',
    textPrimary: '#F5F2EE',
    textSecondary: '#CBC3B8',
    textMuted: '#8F867A',
    borderSubtle: 'rgba(245, 242, 238, 0.09)',
  },
  {
    id: 'forest-moss',
    name: 'Pine & Copper',
    bgMain: '#101511',
    bgSidebar: '#151C16',
    bgRail: '#0B0F0C',
    bgSurface: '#1B241D',
    bgElevated: '#243027',
    accent: '#C2591A',
    accentHover: '#A34712',
    textPrimary: '#F1F5F0',
    textSecondary: '#C1CCC0',
    textMuted: '#869685',
    borderSubtle: 'rgba(220, 238, 220, 0.09)',
  },
  {
    id: 'crisp-daylight',
    name: 'Crisp Daylight',
    bgMain: '#FFFFFF',
    bgSidebar: '#F4F6F9',
    bgRail: '#E9EEF5',
    bgSurface: '#F8FAFC',
    bgElevated: '#E2E8F0',
    accent: '#0284C7',
    accentHover: '#0369A1',
    textPrimary: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    borderSubtle: 'rgba(15, 23, 42, 0.1)',
    isLight: true,
  },
  {
    id: 'warm-parchment',
    name: 'Warm Parchment',
    bgMain: '#FAF8F4',
    bgSidebar: '#F2EFE9',
    bgRail: '#E8E4DC',
    bgSurface: '#FFFFFF',
    bgElevated: '#E9E4DA',
    accent: '#15803D',
    accentHover: '#166534',
    textPrimary: '#1C1917',
    textSecondary: '#44403C',
    textMuted: '#6E675F',
    borderSubtle: 'rgba(28, 25, 23, 0.11)',
    isLight: true,
  },
  {
    id: 'lavender-mist',
    name: 'Lavender Mist',
    bgMain: '#FBFBFE',
    bgSidebar: '#F3F2FA',
    bgRail: '#E8E6F5',
    bgSurface: '#FFFFFF',
    bgElevated: '#E5E3F3',
    accent: '#6D28D9',
    accentHover: '#5B21B6',
    textPrimary: '#18162B',
    textSecondary: '#3E3B5C',
    textMuted: '#666287',
    borderSubtle: 'rgba(24, 22, 43, 0.11)',
    isLight: true,
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    bgMain: '#FDFBFC',
    bgSidebar: '#F8F2F5',
    bgRail: '#EFE5EA',
    bgSurface: '#FFFFFF',
    bgElevated: '#ECE0E6',
    accent: '#BE185D',
    accentHover: '#9D174D',
    textPrimary: '#24141C',
    textSecondary: '#4E3542',
    textMuted: '#7A5E6C',
    borderSubtle: 'rgba(36, 20, 28, 0.11)',
    isLight: true,
  },
];

export function filterThemePresets(mode: ThemeFilterMode): ClientColorScheme[] {
  if (mode === 'dark') {
    return THEME_PRESETS.filter((preset) => !preset.isLight);
  }
  if (mode === 'light') {
    return THEME_PRESETS.filter((preset) => Boolean(preset.isLight));
  }
  return THEME_PRESETS;
}

const STORAGE_KEY = 'relaynas_client_theme_v1';
const APPEARANCE_PREFS_KEY = 'relaynas_appearance_prefs_v1';

export function getDefaultTheme(): ClientColorScheme {
  return THEME_PRESETS[0];
}

export function loadClientTheme(): ClientColorScheme {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultTheme();
    const parsed = JSON.parse(raw) as Partial<ClientColorScheme>;
    return {
      ...getDefaultTheme(),
      ...parsed,
    };
  } catch {
    return getDefaultTheme();
  }
}

export function saveClientTheme(theme: ClientColorScheme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAppearancePrefs(): ClientAppearancePrefs {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_PREFS };
    return sanitizeClientAppearancePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE_PREFS };
  }
}

export function saveAppearancePrefs(prefs: ClientAppearancePrefs): void {
  try {
    window.localStorage.setItem(APPEARANCE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ApplyThemeOptions {
  hasWallpaper?: boolean;
  panelOpacity?: number;
  cornerRadiusPx?: number;
}

export function applyClientTheme(
  theme: ServerThemeColors,
  options: ApplyThemeOptions = {}
): void {
  const root = document.documentElement;
  const hasWallpaper = Boolean(options.hasWallpaper);
  const panelOpacity = hasWallpaper
    ? Math.max(0.4, Math.min(1, options.panelOpacity ?? 0.78))
    : 1;
  const radiusPx = sanitizeCornerRadiusPx(options.cornerRadiusPx ?? DEFAULT_CORNER_RADIUS_PX);
  const radiusSm = Math.max(2, Math.round(radiusPx * 0.65));
  const radiusLg = Math.min(24, Math.round(radiusPx * 1.35));

  root.style.setProperty('--rn-bg-main', theme.bgMain);
  root.style.setProperty('--rn-bg-sidebar', theme.bgSidebar);
  root.style.setProperty('--rn-bg-rail', theme.bgRail);
  root.style.setProperty('--rn-bg-surface', theme.bgSurface);
  root.style.setProperty('--rn-bg-elevated', theme.bgElevated);
  root.style.setProperty('--rn-accent', theme.accent);
  root.style.setProperty('--rn-accent-hover', theme.accentHover);
  root.style.setProperty('--rn-text-primary', theme.textPrimary);
  root.style.setProperty('--rn-text-secondary', theme.textSecondary);
  root.style.setProperty('--rn-text-muted', theme.textMuted);
  root.style.setProperty('--rn-border', theme.borderSubtle);
  root.style.setProperty(
    '--rn-hover',
    theme.isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)'
  );
  root.style.setProperty('--rn-input-bg', theme.isLight ? '#FFFFFF' : theme.bgMain);

  // Corner radius scale
  root.style.setProperty('--rn-radius', `${radiusPx}px`);
  root.style.setProperty('--rn-radius-sm', `${radiusSm}px`);
  root.style.setProperty('--rn-radius-lg', `${radiusLg}px`);

  // Frosted-glass panel surfaces (transparent only when a wallpaper is active)
  if (hasWallpaper) {
    const mainAlpha = Math.max(0.28, Number((panelOpacity * 0.72).toFixed(3)));
    const sidebarAlpha = Math.max(0.42, Number((panelOpacity * 0.88).toFixed(3)));
    const railAlpha = Math.max(0.48, Number((panelOpacity * 0.92).toFixed(3)));
    const surfaceAlpha = Math.max(0.46, Number((panelOpacity * 0.9).toFixed(3)));
    root.style.setProperty('--rn-panel-main', hexToRgba(theme.bgMain, mainAlpha));
    root.style.setProperty('--rn-panel-sidebar', hexToRgba(theme.bgSidebar, sidebarAlpha));
    root.style.setProperty('--rn-panel-rail', hexToRgba(theme.bgRail, railAlpha));
    root.style.setProperty('--rn-panel-surface', hexToRgba(theme.bgSurface, surfaceAlpha));
    root.style.setProperty('--rn-panel-blur', '14px');
  } else {
    root.style.setProperty('--rn-panel-main', theme.bgMain);
    root.style.setProperty('--rn-panel-sidebar', theme.bgSidebar);
    root.style.setProperty('--rn-panel-rail', theme.bgRail);
    root.style.setProperty('--rn-panel-surface', theme.bgSurface);
    root.style.setProperty('--rn-panel-blur', '0px');
  }

  // Frosted-glass message bubble surface (works both with and without wallpaper)
  const msgAlpha = hasWallpaper
    ? Math.max(0.52, Number((panelOpacity * 0.86).toFixed(3)))
    : theme.isLight
      ? 0.92
      : 0.78;
  root.style.setProperty('--rn-glass-msg-bg', hexToRgba(theme.bgSurface, msgAlpha));
  root.style.setProperty(
    '--rn-glass-msg-hover',
    hexToRgba(theme.bgElevated, Math.min(0.96, msgAlpha + 0.08))
  );
  root.style.setProperty(
    '--rn-glass-msg-border',
    theme.isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.11)'
  );
}
