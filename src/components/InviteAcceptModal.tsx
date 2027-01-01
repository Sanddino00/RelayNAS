import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Link2, Users, X } from 'lucide-react';
import type { InvitePreview, ServerSummary } from '../shared/types';
import { apiRequest } from '../client/api';
import { useAuthorizedMediaUrl } from './MediaAsset';

interface InviteAcceptModalProps {
  token: string;
  inviteCode: string;
  preview: InvitePreview | null;
  loading: boolean;
  loadError: string | null;
  onClose: () => void;
  onJoined: (server: ServerSummary) => void;
  onOpenExistingServer: (serverId: string) => void;
}

export function InviteAcceptModal({
  token,
  inviteCode,
  preview,
  loading,
  loadError,
  onClose,
  onJoined,
  onOpenExistingServer,
}: InviteAcceptModalProps) {
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const iconSrc = useAuthorizedMediaUrl(
    preview?.serverIconId ? `/api/icons/${encodeURIComponent(preview.serverIconId)}` : null,
    token
  );

  async function handleAccept() {
    if (!preview) return;
    if (preview.alreadyMember && preview.serverId) {
      onOpenExistingServer(preview.serverId);
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const res = await apiRequest<{ server: ServerSummary }>('/api/servers/join', {
        method: 'POST',
        token,
        body: { inviteCode: preview.code },
      });
      onJoined(res.server);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join server.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-accept-title"
      data-testid="invite-accept-modal"
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--rn-border)] bg-[var(--rn-bg-rail)]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
            <Link2 className="w-4 h-4 text-[var(--rn-accent)]" />
            <span>Server Invite</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close server invite dialog"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-8 text-center space-y-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-[var(--rn-bg-elevated)] animate-pulse" />
              <p className="text-xs text-[var(--rn-text-muted)]">
                Checking invite <span className="font-mono">{inviteCode}</span>...
              </p>
            </div>
          ) : loadError || !preview ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#DC2626]/15 border border-[#DC2626]/30 flex items-center justify-center">
                <AlertTriangle className="w-6 h-6 text-[#F87171]" />
              </div>
              <div className="space-y-1">
                <h2
                  id="invite-accept-title"
                  className="text-base font-semibold text-[var(--rn-text-primary)]"
                >
                  Invite Unavailable
                </h2>
                <p className="text-xs text-[var(--rn-text-muted)] leading-relaxed">
                  {loadError || 'This invite link is invalid, expired, or has been revoked.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] text-xs font-semibold text-[var(--rn-text-primary)]"
              >
                Close
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-4">
                {iconSrc ? (
                  <img
                    src={iconSrc}
                    alt={preview.serverName}
                    className="w-14 h-14 rounded-2xl object-cover ring-1 ring-[var(--rn-border)] shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-[var(--rn-accent)]/20 border border-[var(--rn-accent)]/40 flex items-center justify-center text-lg font-bold text-[var(--rn-accent)] shrink-0">
                    {preview.serverIconText}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] uppercase tracking-wider font-semibold text-[var(--rn-accent)]">
                    You&apos;ve been invited to join
                  </p>
                  <h2
                    id="invite-accept-title"
                    className="text-lg font-semibold text-[var(--rn-text-primary)] truncate mt-0.5"
                  >
                    {preview.serverName}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--rn-text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        {preview.memberCount} {preview.memberCount === 1 ? 'member' : 'members'}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                      {preview.code}
                    </span>
                  </div>
                </div>
              </div>

              {preview.serverDescription && (
                <p className="text-xs text-[var(--rn-text-secondary)] leading-relaxed p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  {preview.serverDescription}
                </p>
              )}

              {!preview.usable && !preview.alreadyMember && (
                <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{preview.reason || 'This invite link can no longer be used.'}</span>
                </div>
              )}

              {preview.alreadyMember && (
                <div className="p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#4ADE80] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>You are already a member of this server.</span>
                </div>
              )}

              {joinError && (
                <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
                  {joinError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg text-xs font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                >
                  Cancel
                </button>
                {(preview.usable || preview.alreadyMember) && (
                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleAccept()}
                    data-testid="accept-invite-btn"
                    className="px-4 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-xs font-semibold text-white"
                  >
                    {preview.alreadyMember
                      ? 'Open Server'
                      : joining
                        ? 'Joining...'
                        : 'Accept Invite & Join'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
