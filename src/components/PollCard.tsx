import React, { useEffect, useState } from 'react';
import { BarChart3, Check, Clock, Lock, Plus, Trash2, X } from 'lucide-react';
import type { ChannelPoll } from '../shared/types';
import {
  computePollResults,
  DEFAULT_POLL_DURATION_MINUTES,
  formatPollTimeRemaining,
  isPollEffectivelyClosed,
  POLL_DURATION_PRESETS,
} from '../shared/chatEnhancements';
import { apiRequest } from '../client/api';

interface PollCardProps {
  poll: ChannelPoll;
  currentUserId: string;
  canClose: boolean;
  canDelete: boolean;
  token: string;
  onUpdated: (poll: ChannelPoll) => void;
  onDeleted: (pollId: string) => void;
}

export function PollCard({
  poll,
  currentUserId,
  canClose,
  canDelete,
  token,
  onUpdated,
  onDeleted,
}: PollCardProps) {
  const [busyIdx, setBusyIdx] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (poll.closed || poll.expiresAt === null) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [poll.closed, poll.expiresAt]);

  const closed = isPollEffectivelyClosed(poll, now);
  const timeRemaining = formatPollTimeRemaining(poll.expiresAt, now);

  const { tallies, totalVotes } = computePollResults(
    poll.options,
    poll.votes,
    currentUserId
  );

  async function handleVote(optionIndex: number) {
    if (closed || busyIdx !== null) return;
    setBusyIdx(optionIndex);
    try {
      const res = await apiRequest<{ poll: ChannelPoll }>(`/api/polls/${poll.id}/vote`, {
        method: 'POST',
        token,
        body: { optionIndex },
      });
      if (res.poll) onUpdated(res.poll);
    } finally {
      setBusyIdx(null);
    }
  }

  async function handleClosePoll() {
    if (closed || closing) return;
    setClosing(true);
    try {
      const res = await apiRequest<{ poll: ChannelPoll }>(`/api/polls/${poll.id}/close`, {
        method: 'PATCH',
        token,
      });
      if (res.poll) onUpdated(res.poll);
    } finally {
      setClosing(false);
    }
  }

  async function handleDeletePoll() {
    if (deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/polls/${poll.id}`, {
        method: 'DELETE',
        token,
      });
      onDeleted(poll.id);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      data-testid="poll-card"
      data-poll-id={poll.id}
      className="my-2 max-w-lg rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-1.5 text-[11px] font-medium text-[var(--rn-accent)] mb-1">
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Poll · {poll.allowMultiple ? 'Multiple choice' : 'Single choice'}
            </span>
            {closed ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--rn-bg-rail)] text-[var(--rn-text-muted)] text-[10px]">
                <Lock className="w-2.5 h-2.5" />
                {timeRemaining === 'Ended' ? 'Ended' : 'Closed'}
              </span>
            ) : timeRemaining ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--rn-bg-rail)] text-[var(--rn-text-muted)] text-[10px] font-mono tabular-nums"
                title={poll.expiresAt ? `Auto-closes ${new Date(poll.expiresAt).toLocaleString()}` : undefined}
              >
                <Clock className="w-2.5 h-2.5 text-[var(--rn-accent)]" />
                <span>{timeRemaining}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--rn-bg-rail)] text-[var(--rn-text-muted)] text-[10px]">
                No limit
              </span>
            )}
          </div>
          <h4 className="text-sm font-semibold text-[var(--rn-text-primary)] leading-snug">
            {poll.question}
          </h4>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!closed && canClose && (
            <button
              type="button"
              disabled={closing}
              onClick={() => void handleClosePoll()}
              className="px-2 py-1 rounded-md text-[11px] font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)]"
            >
              {closing ? 'Closing...' : 'Close Poll'}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeletePoll()}
              aria-label={`Delete poll "${poll.question}"`}
              title="Delete poll"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[var(--rn-text-muted)] hover:text-[#FCA5A5] hover:bg-[#DC2626]/15 border border-[var(--rn-border)] transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span>{deleting ? 'Deleting...' : 'Delete'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        {tallies.map((opt) => (
          <button
            key={opt.index}
            type="button"
            disabled={closed || busyIdx !== null}
            onClick={() => void handleVote(opt.index)}
            data-testid={`poll-option-${opt.index}`}
            aria-pressed={opt.userVoted}
            className={`relative w-full text-left rounded-lg border px-3 py-2 overflow-hidden transition-colors ${
              opt.userVoted
                ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/10'
                : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] hover:border-[var(--rn-accent)]/60'
            } ${closed ? 'cursor-default opacity-90' : ''}`}
          >
            <div
              className="absolute inset-y-0 left-0 bg-[var(--rn-accent)]/18 transition-all duration-300 pointer-events-none"
              style={{ width: `${opt.percent}%` }}
            />
            <div className="relative flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-[var(--rn-text-primary)] min-w-0">
                {opt.userVoted && (
                  <Check className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                )}
                <span className="truncate">{opt.label}</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--rn-text-muted)] tabular-nums shrink-0">
                {opt.count} ({opt.percent}%)
              </span>
            </div>
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--rn-text-muted)] pt-0.5">
        <span>Created by {poll.authorDisplayName}</span>
        <span className="font-mono tabular-nums">
          {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
        </span>
      </div>
    </div>
  );
}

interface CreatePollModalProps {
  channelId: string;
  channelName: string;
  token: string;
  onClose: () => void;
  onCreated: (poll: ChannelPoll) => void;
}

export function CreatePollModal({
  channelId,
  channelName,
  token,
  onClose,
  onCreated,
}: CreatePollModalProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [durationValue, setDurationValue] = useState<string>(String(DEFAULT_POLL_DURATION_MINUTES));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateOption(idx: number, val: string) {
    setOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  }

  function addOption() {
    if (options.length < 8) {
      setOptions((prev) => [...prev, '']);
    }
  }

  function removeOption(idx: number) {
    if (options.length > 2) {
      setOptions((prev) => prev.filter((_, i) => i !== idx));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const durationMinutes = durationValue === 'none' ? null : Number(durationValue);
      const res = await apiRequest<{ poll: ChannelPoll }>(
        `/api/channels/${channelId}/polls`,
        {
          method: 'POST',
          token,
          body: {
            question,
            options,
            allowMultiple,
            durationMinutes,
          },
        }
      );
      if (res.poll) {
        onCreated(res.poll);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create poll.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-poll-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[var(--rn-border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--rn-accent)]" />
            <h2
              id="create-poll-title"
              className="text-sm font-semibold text-[var(--rn-text-primary)]"
            >
              Create Poll in #{channelName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close poll dialog"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="poll-question"
              className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
            >
              Question
            </label>
            <input
              id="poll-question"
              type="text"
              required
              minLength={3}
              maxLength={200}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="When should we run the ZFS scrub?"
              className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--rn-text-secondary)]">
                Options (2–8)
              </span>
              {options.length < 8 && (
                <button
                  type="button"
                  onClick={addOption}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--rn-accent)] hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add option</span>
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  required={idx < 2}
                  maxLength={80}
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  placeholder={`Option ${idx + 1}`}
                  aria-label={`Poll option ${idx + 1}`}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeOption(idx)}
                    aria-label={`Remove option ${idx + 1}`}
                    className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[#FCA5A5] hover:bg-[#DC2626]/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div>
            <label
              htmlFor="poll-duration"
              className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
            >
              Auto-close after
            </label>
            <select
              id="poll-duration"
              value={durationValue}
              onChange={(e) => setDurationValue(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            >
              {POLL_DURATION_PRESETS.map((preset) => {
                const val = preset.minutes === null ? 'none' : String(preset.minutes);
                return (
                  <option key={val} value={val}>
                    {preset.label}
                  </option>
                );
              })}
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--rn-text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => setAllowMultiple(e.target.checked)}
              className="rounded border-[var(--rn-border)] accent-[var(--rn-accent)]"
            />
            <span>Allow members to vote for multiple options</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
            >
              {saving ? 'Posting...' : 'Post Poll'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
