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
];

const STORAGE_KEY = 'relaynas_client_theme_v1';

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
  applyClientTheme(theme);
}

export function applyClientTheme(theme: ClientColorScheme): void {
  const root = document.documentElement;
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
  root.style.setProperty('--rn-hover', theme.isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.05)');
  root.style.setProperty('--rn-input-bg', theme.isLight ? '#FFFFFF' : theme.bgMain);
}
