export interface RetentionContext {
  channelAutoDeleteMinutes: number | null;
  serverAutoDeleteMinutes: number | null;
  globalAutoDeleteMinutes: number | null;
}

/**
 * Resolves the effective auto-delete retention duration in minutes.
 * Precedence: Channel Override > Server Override > Global Policy > Never (null).
 * A value of 0 means explicitly disabled ("Never delete") at that override level.
 */
export function resolveEffectiveRetentionMinutes(
  ctx: RetentionContext
): number | null {
  if (ctx.channelAutoDeleteMinutes !== null && ctx.channelAutoDeleteMinutes !== undefined) {
    return ctx.channelAutoDeleteMinutes > 0 ? ctx.channelAutoDeleteMinutes : null;
  }
  if (ctx.serverAutoDeleteMinutes !== null && ctx.serverAutoDeleteMinutes !== undefined) {
    return ctx.serverAutoDeleteMinutes > 0 ? ctx.serverAutoDeleteMinutes : null;
  }
  if (ctx.globalAutoDeleteMinutes !== null && ctx.globalAutoDeleteMinutes !== undefined) {
    return ctx.globalAutoDeleteMinutes > 0 ? ctx.globalAutoDeleteMinutes : null;
  }
  return null;
}

export function computeExpiresAt(
  createdAtMs: number,
  retentionMinutes: number | null
): number | null {
  if (retentionMinutes === null || retentionMinutes <= 0) {
    return null;
  }
  return createdAtMs + retentionMinutes * 60 * 1000;
}

export function isMessageExpired(
  createdAtMs: number,
  nowMs: number,
  retentionMinutes: number | null
): boolean {
  const expiresAt = computeExpiresAt(createdAtMs, retentionMinutes);
  if (expiresAt === null) return false;
  return nowMs >= expiresAt;
}

export function formatRetentionLabel(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return 'Keep forever';
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 day' : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${minutes} min`;
}
