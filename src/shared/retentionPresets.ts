export interface RetentionPreset {
  minutes: number;
  label: string;
  shortLabel: string;
}

export type CustomDurationUnit = 'minutes' | 'hours' | 'days';

export const MAX_RETENTION_MINUTES = 5_256_000; // 10 years

export const RETENTION_PRESETS: ReadonlyArray<RetentionPreset> = [
  { minutes: 5, label: '5 minutes', shortLabel: '5m' },
  { minutes: 15, label: '15 minutes', shortLabel: '15m' },
  { minutes: 60, label: '1 hour', shortLabel: '1h' },
  { minutes: 360, label: '6 hours', shortLabel: '6h' },
  { minutes: 720, label: '12 hours', shortLabel: '12h' },
  { minutes: 1440, label: '24 hours', shortLabel: '24h' },
  { minutes: 4320, label: '3 days', shortLabel: '3d' },
  { minutes: 10080, label: '7 days', shortLabel: '7d' },
  { minutes: 43200, label: '30 days', shortLabel: '30d' },
  { minutes: 129600, label: '90 days', shortLabel: '90d' },
];

export function isPresetRetention(minutes: number | null | undefined): boolean {
  if (minutes === null || minutes === undefined || minutes <= 0) return false;
  return RETENTION_PRESETS.some((p) => p.minutes === minutes);
}

/**
 * Normalizes a raw API or form retention value:
 * - null / undefined / '' -> null (inherit parent policy)
 * - 0 -> 0 (explicitly keep forever / never delete)
 * - positive finite number -> clamped integer minutes [1, MAX_RETENTION_MINUTES]
 * Returns { valid: false } for NaN, negative, or non-numeric strings.
 */
export function parseRetentionInput(raw: unknown): { valid: boolean; value: number | null } {
  if (raw === null || raw === undefined || raw === '') {
    return { valid: true, value: null };
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, value: null };
  }
  const floored = Math.floor(num);
  if (floored === 0) {
    return { valid: true, value: 0 };
  }
  return {
    valid: true,
    value: Math.min(MAX_RETENTION_MINUTES, floored),
  };
}

export function resolveCustomDurationMinutes(
  amountRaw: number | string,
  unit: CustomDurationUnit
): number | null {
  const amount = typeof amountRaw === 'number' ? amountRaw : Number(String(amountRaw).trim());
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const multiplier = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
  const total = Math.floor(amount * multiplier);
  if (total < 1) return null;
  return Math.min(MAX_RETENTION_MINUTES, total);
}

export function decomposeMinutesToDuration(minutes: number): {
  amount: number;
  unit: CustomDurationUnit;
} {
  const safe = Math.max(1, Math.floor(minutes));
  if (safe % 1440 === 0) {
    return { amount: safe / 1440, unit: 'days' };
  }
  if (safe % 60 === 0) {
    return { amount: safe / 60, unit: 'hours' };
  }
  return { amount: safe, unit: 'minutes' };
}

export function formatRetentionShort(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Inherit';
  if (minutes <= 0) return 'Never';
  const preset = RETENTION_PRESETS.find((p) => p.minutes === minutes);
  if (preset) return preset.shortLabel;
  if (minutes < 60) return `${minutes}m`;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

export function formatRetentionLong(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Inherit';
  if (minutes <= 0) return 'Keep forever';
  if (minutes < 60) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '24 hours' : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${minutes} minutes`;
}

/**
 * Resolves what a channel effectively uses given its own override and its server's default.
 * Note: when both are null, the NAS global policy (if configured) applies, otherwise Keep forever.
 */
export function describeChannelEffectiveRetention(
  channelMinutes: number | null | undefined,
  serverMinutes: number | null | undefined
): {
  source: 'channel' | 'server' | 'global';
  effectiveMinutes: number | null;
  shortLabel: string;
  longLabel: string;
} {
  if (channelMinutes !== null && channelMinutes !== undefined) {
    if (channelMinutes <= 0) {
      return {
        source: 'channel',
        effectiveMinutes: 0,
        shortLabel: 'Never',
        longLabel: 'Keep forever (channel override)',
      };
    }
    return {
      source: 'channel',
      effectiveMinutes: channelMinutes,
      shortLabel: formatRetentionShort(channelMinutes),
      longLabel: `${formatRetentionLong(channelMinutes)} (channel)`,
    };
  }
  if (serverMinutes !== null && serverMinutes !== undefined) {
    if (serverMinutes <= 0) {
      return {
        source: 'server',
        effectiveMinutes: 0,
        shortLabel: 'Never',
        longLabel: 'Keep forever (server default)',
      };
    }
    return {
      source: 'server',
      effectiveMinutes: serverMinutes,
      shortLabel: formatRetentionShort(serverMinutes),
      longLabel: `${formatRetentionLong(serverMinutes)} (server default)`,
    };
  }
  return {
    source: 'global',
    effectiveMinutes: null,
    shortLabel: 'Default',
    longLabel: 'Server / global default',
  };
}
