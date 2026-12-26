import type { ForumThreadSummary, PresenceStatus } from './types';

export type AttachmentPreviewKind = 'image' | 'video' | 'audio' | 'file';

export function classifyAttachmentPreviewKind(mimeType: string): AttachmentPreviewKind {
  const mime = (mimeType || '').toLowerCase().trim();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

export interface PollDurationPreset {
  label: string;
  minutes: number | null;
}

export const DEFAULT_POLL_DURATION_MINUTES = 1440; // 24 hours

export const POLL_DURATION_PRESETS: PollDurationPreset[] = [
  { label: '15 minutes', minutes: 15 },
  { label: '1 hour', minutes: 60 },
  { label: '6 hours', minutes: 360 },
  { label: '24 hours', minutes: 1440 },
  { label: '3 days', minutes: 4320 },
  { label: '7 days', minutes: 10080 },
  { label: 'No time limit', minutes: null },
];

export interface ValidatedPollInput {
  question: string;
  options: string[];
  allowMultiple: boolean;
  durationMinutes: number | null;
}

export function validatePollInput(raw: {
  question?: unknown;
  options?: unknown;
  allowMultiple?: unknown;
  durationMinutes?: unknown;
}): ValidatedPollInput {
  const question = typeof raw.question === 'string' ? raw.question.trim() : '';
  if (question.length < 3 || question.length > 200) {
    throw new Error('Poll question must be between 3 and 200 characters.');
  }
  if (!Array.isArray(raw.options)) {
    throw new Error('Poll must include between 2 and 8 options.');
  }
  const seen = new Set<string>();
  const options: string[] = [];
  for (const item of raw.options) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(clean);
  }
  if (options.length < 2 || options.length > 8) {
    throw new Error('Poll must have between 2 and 8 distinct non-empty options.');
  }

  let durationMinutes: number | null = DEFAULT_POLL_DURATION_MINUTES;
  if (raw.durationMinutes === null || raw.durationMinutes === '' || raw.durationMinutes === 'none' || raw.durationMinutes === 0) {
    durationMinutes = null;
  } else if (raw.durationMinutes !== undefined) {
    const parsed = Number(raw.durationMinutes);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1 || parsed > 43200) {
      throw new Error('Poll duration must be between 1 minute and 30 days, or left unlimited.');
    }
    durationMinutes = parsed;
  }

  return {
    question,
    options,
    allowMultiple: Boolean(raw.allowMultiple),
    durationMinutes,
  };
}

export function isPollEffectivelyClosed(
  poll: { closed: boolean; expiresAt: number | null },
  now = Date.now()
): boolean {
  if (poll.closed) return true;
  return poll.expiresAt !== null && poll.expiresAt <= now;
}

export function formatPollTimeRemaining(
  expiresAt: number | null,
  now = Date.now()
): string | null {
  if (expiresAt === null) return null;
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) return 'Ended';
  const totalMinutes = Math.floor(remainingMs / 60_000);
  if (totalMinutes < 1) return 'Ends in <1m';
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `Ends in ${days}d ${hours}h` : `Ends in ${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `Ends in ${hours}h ${mins}m` : `Ends in ${hours}h`;
  }
  return `Ends in ${mins}m`;
}

export interface PollOptionTally {
  index: number;
  label: string;
  count: number;
  percent: number;
  userVoted: boolean;
}

export function computePollResults(
  options: string[],
  votes: Record<number, string[]>,
  currentUserId: string
): { tallies: PollOptionTally[]; totalVotes: number } {
  let totalVotes = 0;
  const counts = options.map((_, idx) => {
    const voters = Array.isArray(votes[idx]) ? votes[idx] : [];
    totalVotes += voters.length;
    return voters;
  });

  const tallies: PollOptionTally[] = options.map((label, idx) => {
    const voters = counts[idx];
    const count = voters.length;
    const percent = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
    return {
      index: idx,
      label,
      count,
      percent,
      userVoted: voters.includes(currentUserId),
    };
  });

  return { tallies, totalVotes };
}

export type ForumSolvedFilter = 'all' | 'solved' | 'unsolved';

export function filterForumThreads(
  threads: ForumThreadSummary[],
  opts: {
    query: string;
    tag: string | null;
    solvedFilter: ForumSolvedFilter;
    decryptedPreviews?: Record<string, string>;
  }
): ForumThreadSummary[] {
  const q = opts.query.trim().toLowerCase();
  const tagLower = opts.tag ? opts.tag.trim().toLowerCase() : null;

  return threads.filter((t) => {
    if (opts.solvedFilter === 'solved' && !t.solved) return false;
    if (opts.solvedFilter === 'unsolved' && t.solved) return false;

    if (tagLower && !t.tags.some((tg) => tg.toLowerCase() === tagLower)) {
      return false;
    }

    if (q) {
      const preview = opts.decryptedPreviews?.[t.id] || '';
      const haystack = `${t.title} ${t.authorDisplayName} ${t.tags.join(' ')} ${preview}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function shouldDispatchNotification(input: {
  notificationsEnabled: boolean;
  presenceStatus: PresenceStatus;
  isMutedTarget: boolean;
  isActiveVisibleTarget: boolean;
}): boolean {
  if (!input.notificationsEnabled) return false;
  if (input.presenceStatus === 'dnd') return false;
  if (input.isMutedTarget) return false;
  if (input.isActiveVisibleTarget) return false;
  return true;
}

const LEGACY_ATTACHMENT_PLACEHOLDER_RE =
  /^(?:Shared \d+ compressed attachments?|\[Attached \d+ compressed file\(s\)\])$/;

/**
 * Returns the message body text to display. When a message includes attachments and has no
 * real caption (either empty or a legacy auto-generated placeholder string), returns ''
 * so attachments render cleanly without stock filler text.
 */
export function resolveVisibleMessageText(plaintext: string, attachmentCount: number): string {
  const trimmed = (plaintext || '').trim();
  if (attachmentCount > 0) {
    if (!trimmed || LEGACY_ATTACHMENT_PLACEHOLDER_RE.test(trimmed)) {
      return '';
    }
  }
  return plaintext;
}

export function getMessagePreviewText(plaintext: string, attachmentCount: number): string {
  const visible = resolveVisibleMessageText(plaintext, attachmentCount).trim();
  if (visible) return visible;
  if (attachmentCount === 1) return 'Attachment';
  if (attachmentCount > 1) return `${attachmentCount} attachments`;
  return '';
}
