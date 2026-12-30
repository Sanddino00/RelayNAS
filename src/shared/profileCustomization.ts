export type ProfileFontId =
  | 'default'
  | 'jakarta'
  | 'mono'
  | 'serif'
  | 'space'
  | 'rounded'
  | 'pixel'
  | 'handwritten';

export interface ProfileFontOption {
  id: ProfileFontId;
  label: string;
  category: string;
  fontFamily: string;
  sample: string;
}

export const PROFILE_FONTS: readonly ProfileFontOption[] = [
  {
    id: 'default',
    label: 'DM Sans',
    category: 'Clean Sans',
    fontFamily: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'jakarta',
    label: 'Plus Jakarta',
    category: 'Modern Geometric',
    fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'space',
    label: 'Space Grotesk',
    category: 'Tech Display',
    fontFamily: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'rounded',
    label: 'Nunito',
    category: 'Soft Rounded',
    fontFamily: '"Nunito", ui-sans-serif, system-ui, sans-serif',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'serif',
    label: 'Playfair Display',
    category: 'Editorial Serif',
    fontFamily: '"Playfair Display", Georgia, ui-serif, serif',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    category: 'Developer Mono',
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'pixel',
    label: 'Silkscreen',
    category: 'Retro Pixel',
    fontFamily: '"Silkscreen", ui-monospace, monospace',
    sample: 'RelayNAS Crew',
  },
  {
    id: 'handwritten',
    label: 'Caveat',
    category: 'Handwritten',
    fontFamily: '"Caveat", cursive',
    sample: 'RelayNAS Crew',
  },
] as const;

const PROFILE_FONT_MAP = new Map<ProfileFontId, ProfileFontOption>(
  PROFILE_FONTS.map((f) => [f.id, f])
);

export const BANNER_COLOR_PRESETS: readonly string[] = [
  '#0095D5',
  '#1D4ED8',
  '#6366F1',
  '#7C3AED',
  '#0F766E',
  '#059669',
  '#D97706',
  '#E11D48',
  '#334155',
] as const;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeProfileFont(input: unknown): ProfileFontId {
  if (typeof input !== 'string') return 'default';
  const cleaned = input.trim().toLowerCase() as ProfileFontId;
  return PROFILE_FONT_MAP.has(cleaned) ? cleaned : 'default';
}

export function getProfileFontOption(fontId: unknown): ProfileFontOption {
  const normalized = normalizeProfileFont(fontId);
  return PROFILE_FONT_MAP.get(normalized) ?? PROFILE_FONTS[0];
}

export function getProfileFontFamily(fontId: unknown): string | undefined {
  const normalized = normalizeProfileFont(fontId);
  if (normalized === 'default') return undefined;
  return PROFILE_FONT_MAP.get(normalized)?.fontFamily;
}

export function normalizeOptionalHexColor(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : null;
}

export function buildBannerGradient(bannerColor: string | null | undefined, fallbackColor: string): string {
  const base = normalizeOptionalHexColor(bannerColor) || normalizeOptionalHexColor(fallbackColor) || '#0095D5';
  return `linear-gradient(125deg, ${base} 0%, ${base}99 55%, ${base}44 100%)`;
}
