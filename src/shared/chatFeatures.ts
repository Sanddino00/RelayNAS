import type { ServerSummary } from './types';

export interface MinimalTimedMessage {
  id: string;
  authorId: string;
  createdAt: number;
}

/**
 * Finds the earliest message sent by someone else strictly after `lastReadAt`.
 * Returns null if the user has never read the channel (`lastReadAt == null`),
 * if there are no messages, or if all messages are already read.
 */
export function findFirstUnreadMessageId(
  messages: readonly MinimalTimedMessage[],
  lastReadAt: number | null | undefined,
  currentUserId: string
): string | null {
  if (lastReadAt === null || lastReadAt === undefined || !Number.isFinite(lastReadAt) || lastReadAt <= 0) {
    return null;
  }
  for (const msg of messages) {
    if (msg.authorId !== currentUserId && msg.createdAt > lastReadAt) {
      return msg.id;
    }
  }
  return null;
}

export type DmReadReceiptStatus = 'read' | 'sent' | null;

/**
 * Computes optional DM read-receipt status for a single DM message.
 * Read checkmarks only display on outgoing messages when BOTH participants
 * have `dmReadReceipts` enabled.
 */
export function getDmMessageReadStatus(params: {
  isOwnMessage: boolean;
  messageCreatedAt: number;
  selfReadReceiptsEnabled: boolean;
  otherReadReceiptsEnabled: boolean;
  otherLastReadAt: number | null | undefined;
}): DmReadReceiptStatus {
  if (!params.isOwnMessage) return null;
  if (!params.selfReadReceiptsEnabled || !params.otherReadReceiptsEnabled) return null;
  if (
    typeof params.otherLastReadAt === 'number' &&
    Number.isFinite(params.otherLastReadAt) &&
    params.otherLastReadAt >= params.messageCreatedAt
  ) {
    return 'read';
  }
  return 'sent';
}

// ============================================================================
// End-to-End Encrypted Message Forwarding Envelope
// Keeps forwarded origin label & optional note encrypted inside the E2EE payload.
// ============================================================================

const FORWARD_ENVELOPE_PREFIX = '[[RN_FWD_V1:';
const FORWARD_ENVELOPE_MARKER = ']]\n';

export interface ForwardedPayloadData {
  isForwarded: boolean;
  sourceLabel: string | null;
  note: string | null;
  body: string;
}

export function encodeForwardedPayload(input: {
  body: string;
  sourceLabel?: string | null;
  note?: string | null;
}): string {
  const cleanSource = (input.sourceLabel || '').trim().slice(0, 80);
  const cleanNote = (input.note || '').trim().slice(0, 400);
  const meta = JSON.stringify({
    s: cleanSource || undefined,
    n: cleanNote || undefined,
  });
  return `${FORWARD_ENVELOPE_PREFIX}${meta}${FORWARD_ENVELOPE_MARKER}${input.body}`;
}

export function parseForwardedPayload(plaintext: string): ForwardedPayloadData {
  if (!plaintext || !plaintext.startsWith(FORWARD_ENVELOPE_PREFIX)) {
    return {
      isForwarded: false,
      sourceLabel: null,
      note: null,
      body: plaintext,
    };
  }

  const endIdx = plaintext.indexOf(FORWARD_ENVELOPE_MARKER, FORWARD_ENVELOPE_PREFIX.length);
  if (endIdx === -1) {
    return {
      isForwarded: false,
      sourceLabel: null,
      note: null,
      body: plaintext,
    };
  }

  const jsonSlice = plaintext.slice(FORWARD_ENVELOPE_PREFIX.length, endIdx);
  const body = plaintext.slice(endIdx + FORWARD_ENVELOPE_MARKER.length);
  try {
    const parsed = JSON.parse(jsonSlice) as { s?: unknown; n?: unknown };
    if (!parsed || typeof parsed !== 'object') {
      return { isForwarded: false, sourceLabel: null, note: null, body: plaintext };
    }
    const sourceLabel = typeof parsed.s === 'string' && parsed.s.trim() ? parsed.s.trim().slice(0, 80) : null;
    const note = typeof parsed.n === 'string' && parsed.n.trim() ? parsed.n.trim().slice(0, 400) : null;
    return {
      isForwarded: true,
      sourceLabel,
      note,
      body,
    };
  } catch {
    return {
      isForwarded: false,
      sourceLabel: null,
      note: null,
      body: plaintext,
    };
  }
}

// ============================================================================
// Custom Server Rail Order Helpers
// ============================================================================

export function sanitizeServerOrderIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || clean.length > 64 || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 200) break;
  }
  return out;
}

export function applyServerOrder<T extends Pick<ServerSummary, 'id'>>(
  servers: readonly T[],
  orderedIds: readonly string[]
): T[] {
  if (!orderedIds.length) return [...servers];
  const rank = new Map<string, number>();
  orderedIds.forEach((id, idx) => {
    if (!rank.has(id)) rank.set(id, idx);
  });
  return [...servers].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return 0;
  });
}

export function reorderServerIds(
  currentIds: readonly string[],
  draggedId: string,
  targetId: string
): string[] {
  if (draggedId === targetId) return [...currentIds];
  const fromIdx = currentIds.indexOf(draggedId);
  const toIdx = currentIds.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return [...currentIds];
  const next = [...currentIds];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function moveServerIdByStep(
  currentIds: readonly string[],
  serverId: string,
  delta: -1 | 1
): string[] {
  const idx = currentIds.indexOf(serverId);
  if (idx === -1) return [...currentIds];
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= currentIds.length) return [...currentIds];
  const next = [...currentIds];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}
