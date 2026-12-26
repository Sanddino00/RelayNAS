export const MEMORY_LIMIT_PRESETS_MB = [256, 512, 1024, 2048, 4096] as const;
export const MIN_MEMORY_LIMIT_MB = 128;
export const MAX_MEMORY_LIMIT_MB = 65536;

export type MemoryPressureStatus = 'unlimited' | 'ok' | 'pressure' | 'critical';

export interface MemorySnapshot {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  limitMb: number;
  usagePercent: number;
  status: MemoryPressureStatus;
  recommendedStreamHighWaterMark: number;
  clientMediaCacheMaxMb: number;
}

/**
 * Normalizes a configured RAM limit in MB.
 * 0 means unlimited; positive values are clamped to [128, 65536] MB.
 */
export function normalizeMemoryLimitMb(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(MAX_MEMORY_LIMIT_MB, Math.max(MIN_MEMORY_LIMIT_MB, Math.round(num)));
}

/**
 * Computes a proportional client-side browser media blob cache budget (in MB)
 * so tabs stay lightweight on low-RAM deployments.
 */
export function computeClientMediaCacheMaxMb(serverLimitMb: number): number {
  if (serverLimitMb <= 0) return 128;
  return Math.min(128, Math.max(16, Math.round(serverLimitMb * 0.12)));
}

/**
 * Pure evaluation of current Node.js memory usage against a configured MB cap.
 */
export function evaluateMemoryState(
  usage: { rss: number; heapUsed: number; heapTotal: number; external?: number },
  limitMb: number
): MemorySnapshot {
  const normalizedLimit = normalizeMemoryLimitMb(limitMb);
  const clientMediaCacheMaxMb = computeClientMediaCacheMaxMb(normalizedLimit);

  if (normalizedLimit === 0) {
    return {
      rssBytes: usage.rss,
      heapUsedBytes: usage.heapUsed,
      heapTotalBytes: usage.heapTotal,
      externalBytes: usage.external ?? 0,
      limitMb: 0,
      usagePercent: 0,
      status: 'unlimited',
      recommendedStreamHighWaterMark: 64 * 1024,
      clientMediaCacheMaxMb,
    };
  }

  const limitBytes = normalizedLimit * 1024 * 1024;
  const usagePercent = Math.round((usage.rss / limitBytes) * 1000) / 10;

  let status: MemoryPressureStatus = 'ok';
  let recommendedStreamHighWaterMark = 64 * 1024;

  if (usage.rss >= limitBytes * 0.98) {
    status = 'critical';
    recommendedStreamHighWaterMark = 8 * 1024;
  } else if (usage.rss >= limitBytes * 0.85) {
    status = 'pressure';
    recommendedStreamHighWaterMark = 16 * 1024;
  }

  return {
    rssBytes: usage.rss,
    heapUsedBytes: usage.heapUsed,
    heapTotalBytes: usage.heapTotal,
    externalBytes: usage.external ?? 0,
    limitMb: normalizedLimit,
    usagePercent,
    status,
    recommendedStreamHighWaterMark,
    clientMediaCacheMaxMb,
  };
}

export function getLiveMemorySnapshot(limitMb: number): MemorySnapshot {
  return evaluateMemoryState(process.memoryUsage(), limitMb);
}
