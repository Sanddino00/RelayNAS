import { useEffect, useState } from 'react';
import { History, Lock, X, AlertCircle } from 'lucide-react';
import type { MessageEditRevision } from '../shared/types';
import { apiRequest } from '../client/api';
import { decryptMessageText, type RoomCryptoKey } from '../client/cryptoClient';
import { MessageMarkdown } from './MessageMarkdown';

interface MessageEditHistoryModalProps {
  scope: 'channel' | 'dm';
  parentId: string;
  messageId: string;
  authorDisplayName: string;
  currentPlaintext: string;
  currentEditedAt: number | null;
  createdAt: number;
  token: string;
  roomKey: RoomCryptoKey | null;
  onClose: () => void;
}

interface DecryptedRevision {
  id: string;
  versionNumber: number;
  editedAt: number;
  plaintext: string;
}

export function MessageEditHistoryModal({
  scope,
  parentId,
  messageId,
  authorDisplayName,
  currentPlaintext,
  currentEditedAt,
  createdAt,
  token,
  roomKey,
  onClose,
}: MessageEditHistoryModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<DecryptedRevision[]>([]);

  useEffect(() => {
    let cancelled = false;
    const url =
      scope === 'dm'
        ? `/api/dms/${parentId}/messages/${messageId}/history`
        : `/api/channels/${parentId}/messages/${messageId}/history`;

    setLoading(true);
    setError(null);

    apiRequest<{ history: MessageEditRevision[] }>(url, { token })
      .then(async (res) => {
        if (cancelled) return;
        const decoded: DecryptedRevision[] = [];
        for (const rev of res.history || []) {
          let text = '[Encrypted revision]';
          if (roomKey) {
            try {
              text = await decryptMessageText(rev.ciphertext, rev.iv, roomKey);
            } catch {
              text = '[Unable to decrypt revision with current key]';
            }
          }
          decoded.push({
            id: rev.id,
            versionNumber: rev.versionNumber,
            editedAt: rev.editedAt,
            plaintext: text,
          });
        }
        if (!cancelled) {
          setRevisions(decoded);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load edit history.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [scope, parentId, messageId, token, roomKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const orderedPrevious = [...revisions].sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Encrypted Message Edit History"
        data-testid="message-edit-history-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[82vh] rounded-2xl bg-[var(--rn-bg-sidebar)] border border-[var(--rn-border)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--rn-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center shrink-0">
              <History className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                Message Edit History
              </h2>
              <p className="text-[11px] text-[var(--rn-text-muted)] flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#16A34A]" />
                <span>{authorDisplayName} · Zero-knowledge E2EE revisions</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit history"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {/* Current Version */}
          <div
            data-testid="edit-history-current"
            className="p-3.5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/40 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--rn-accent)]">
                Current Version
              </span>
              <span className="text-[10px] font-mono text-[var(--rn-text-muted)]">
                {new Date(currentEditedAt || createdAt).toLocaleString()}
              </span>
            </div>
            <div className="text-xs text-[var(--rn-text-primary)] leading-relaxed break-words">
              <MessageMarkdown text={currentPlaintext} />
            </div>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-[var(--rn-text-muted)]">
              Decrypting encrypted revision snapshots…
            </div>
          ) : error ? (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : orderedPrevious.length === 0 ? (
            <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-center text-xs text-[var(--rn-text-muted)]">
              No archived revisions recorded for this edit (messages edited before edit history was enabled do not have prior snapshots).
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] px-1">
                Previous Revisions ({orderedPrevious.length})
              </p>
              {orderedPrevious.map((rev) => (
                <div
                  key={rev.id}
                  data-testid={`edit-history-revision-${rev.versionNumber}`}
                  className="p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--rn-text-secondary)]">
                      {rev.versionNumber === 1 ? 'Original Message' : `Revision #${rev.versionNumber}`}
                    </span>
                    <span className="text-[10px] font-mono text-[var(--rn-text-muted)]">
                      {new Date(rev.editedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--rn-text-secondary)] leading-relaxed break-words">
                    <MessageMarkdown text={rev.plaintext} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
