import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Forward,
  Hash,
  MessageSquare,
  Paperclip,
  Check,
  Send,
  Lock,
} from 'lucide-react';
import type { AttachmentMeta, DmThreadSummary, ServerSummary } from '../shared/types';
import { encodeForwardedPayload, parseForwardedPayload } from '../shared/chatFeatures';
import { apiRequest, formatBytesClient } from '../client/api';
import {
  encryptMessageText,
  unwrapServerRoomKey,
  type RoomCryptoKey,
} from '../client/cryptoClient';
import { CustomIconImg } from './MediaAsset';

export interface ForwardSourcePayload {
  plaintext: string;
  sourceLabel: string;
  attachments: AttachmentMeta[];
  currentTargetScope: 'channel' | 'dm';
  currentTargetId: string;
}

interface ForwardMessageModalProps {
  source: ForwardSourcePayload;
  servers: ServerSummary[];
  dmThreads: DmThreadSummary[];
  roomKeys: Record<string, { key: RoomCryptoKey; fingerprint: string }>;
  dmKeys: Record<string, { key: RoomCryptoKey; fingerprint: string }>;
  token: string;
  onClose: () => void;
  onForwarded?: (dest: { scope: 'channel' | 'dm'; serverId?: string; targetId: string; label: string }) => void;
}

type DestinationItem =
  | {
      scope: 'channel';
      targetId: string;
      serverId: string;
      serverName: string;
      serverIconId: string | null;
      serverIconText: string;
      channelName: string;
      roomKeyWrapped: string | null | undefined;
      inviteCode: string;
    }
  | {
      scope: 'dm';
      targetId: string;
      displayName: string;
      username: string;
      title: string;
      avatarColor: string;
      iconId: string | null;
      roomKeyWrapped: string;
      keySecret: string;
    };

export function ForwardMessageModal({
  source,
  servers,
  dmThreads,
  roomKeys,
  dmKeys,
  token,
  onClose,
  onForwarded,
}: ForwardMessageModalProps) {
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Unwrap nested forwarding envelope if user forwards an already-forwarded message
  const parsedSource = useMemo(() => parseForwardedPayload(source.plaintext), [source.plaintext]);
  const forwardBody = parsedSource.isForwarded ? parsedSource.body : source.plaintext;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const destinations = useMemo<DestinationItem[]>(() => {
    const list: DestinationItem[] = [];
    for (const srv of servers) {
      for (const ch of srv.channels) {
        if (ch.type !== 'text') continue;
        list.push({
          scope: 'channel',
          targetId: ch.id,
          serverId: srv.id,
          serverName: srv.name,
          serverIconId: srv.iconId,
          serverIconText: srv.iconText,
          channelName: ch.name,
          roomKeyWrapped: srv.roomKeyWrapped,
          inviteCode: srv.inviteCode,
        });
      }
    }
    for (const dm of dmThreads) {
      list.push({
        scope: 'dm',
        targetId: dm.id,
        displayName: dm.otherUser.displayName,
        username: dm.otherUser.username,
        title: dm.title || '',
        avatarColor: dm.otherUser.avatarColor,
        iconId: dm.otherUser.iconId,
        roomKeyWrapped: dm.roomKeyWrapped,
        keySecret: dm.keySecret,
      });
    }
    return list;
  }, [servers, dmThreads]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter((d) => {
      if (d.scope === 'channel') {
        return (
          d.channelName.toLowerCase().includes(q) ||
          d.serverName.toLowerCase().includes(q) ||
          `#${d.channelName}`.toLowerCase().includes(q)
        );
      }
      return (
        d.displayName.toLowerCase().includes(q) ||
        d.username.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q)
      );
    });
  }, [destinations, query]);

  const channelDestinations = filtered.filter(
    (d): d is Extract<DestinationItem, { scope: 'channel' }> => d.scope === 'channel'
  );
  const dmDestinations = filtered.filter(
    (d): d is Extract<DestinationItem, { scope: 'dm' }> => d.scope === 'dm'
  );

  const selectedDestination = useMemo(() => {
    if (!selectedKey) return null;
    return (
      destinations.find((d) => `${d.scope}:${d.targetId}` === selectedKey) ?? null
    );
  }, [destinations, selectedKey]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDestination) {
      setError('Select a destination channel or direct message first.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      // 1. Resolve destination E2EE key (from cache or unwrap on demand)
      let destKey: { key: RoomCryptoKey; fingerprint: string } | null = null;
      if (selectedDestination.scope === 'channel') {
        destKey = roomKeys[selectedDestination.serverId] || null;
        if (!destKey && selectedDestination.roomKeyWrapped && selectedDestination.inviteCode) {
          const unwrapped = await unwrapServerRoomKey(
            selectedDestination.roomKeyWrapped,
            selectedDestination.inviteCode,
            selectedDestination.serverId
          );
          destKey = { key: unwrapped.roomKey, fingerprint: unwrapped.keyFingerprint };
        }
      } else {
        destKey = dmKeys[selectedDestination.targetId] || null;
        if (!destKey && selectedDestination.roomKeyWrapped && selectedDestination.keySecret) {
          const unwrapped = await unwrapServerRoomKey(
            selectedDestination.roomKeyWrapped,
            selectedDestination.keySecret,
            selectedDestination.targetId
          );
          destKey = { key: unwrapped.roomKey, fingerprint: unwrapped.keyFingerprint };
        }
      }

      if (!destKey) {
        throw new Error('Encryption key for the destination is not available yet.');
      }

      // 2. Clone attachments server-side (ref-counted NAS file reuse) if any exist
      let forwardedAttachmentIds: string[] = [];
      if (source.attachments.length > 0) {
        const clonedRes = await apiRequest<{ attachments: AttachmentMeta[] }>(
          '/api/attachments/forward',
          {
            method: 'POST',
            token,
            body: {
              attachmentIds: source.attachments.map((a) => a.id),
              targetScope: selectedDestination.scope,
              targetId: selectedDestination.targetId,
            },
          }
        );
        forwardedAttachmentIds = clonedRes.attachments.map((a) => a.id);
      }

      // 3. Wrap plaintext + forwarded origin + optional note inside E2EE ciphertext
      const encodedPlaintext = encodeForwardedPayload({
        body: forwardBody,
        sourceLabel: parsedSource.isForwarded && parsedSource.sourceLabel ? parsedSource.sourceLabel : source.sourceLabel,
        note: note.trim() || null,
      });

      const encrypted = await encryptMessageText(encodedPlaintext, destKey.key);

      // 4. Post encrypted message to destination channel or DM
      if (selectedDestination.scope === 'channel') {
        await apiRequest(`/api/channels/${selectedDestination.targetId}/messages`, {
          method: 'POST',
          token,
          body: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            algorithm: 'AES-256-GCM',
            keyFingerprint: destKey.fingerprint,
            attachmentIds: forwardedAttachmentIds,
          },
        });
        onForwarded?.({
          scope: 'channel',
          serverId: selectedDestination.serverId,
          targetId: selectedDestination.targetId,
          label: `#${selectedDestination.channelName}`,
        });
      } else {
        await apiRequest(`/api/dms/${selectedDestination.targetId}/messages`, {
          method: 'POST',
          token,
          body: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            algorithm: 'AES-256-GCM',
            keyFingerprint: destKey.fingerprint,
            attachmentIds: forwardedAttachmentIds,
          },
        });
        onForwarded?.({
          scope: 'dm',
          targetId: selectedDestination.targetId,
          label: selectedDestination.displayName,
        });
      }

      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to forward message.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forward-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--rn-border)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center shrink-0">
              <Forward className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="forward-modal-title"
                className="text-sm font-semibold text-[var(--rn-text-primary)] truncate"
              >
                Forward Message
              </h2>
              <p className="text-[11px] text-[var(--rn-text-muted)] truncate flex items-center gap-1">
                <Lock className="w-3 h-3 text-[#16A34A] shrink-0" />
                <span>Re-encrypted end-to-end for the destination</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close forward modal"
            className="w-8 h-8 rounded-full border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          {/* Source Message Preview */}
          <div className="px-5 pt-4 pb-3 border-b border-[var(--rn-border)] bg-[var(--rn-bg-main)]/55 shrink-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-1.5">
              From {source.sourceLabel}
            </p>
            {forwardBody.trim() && (
              <p className="text-xs text-[var(--rn-text-primary)] line-clamp-3 whitespace-pre-wrap break-words bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] rounded-lg px-3 py-2">
                {forwardBody}
              </p>
            )}
            {source.attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {source.attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)] max-w-full"
                  >
                    <Paperclip className="w-3 h-3 text-[var(--rn-accent)] shrink-0" />
                    <span className="truncate max-w-[180px]">{att.originalName}</span>
                    <span className="text-[10px] text-[var(--rn-text-muted)] tabular-nums">
                      {formatBytesClient(att.originalSize)}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Search & Destination List */}
          <div className="px-5 pt-3.5 pb-2 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--rn-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search channels or direct messages..."
                aria-label="Search forward destinations"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
              />
            </div>
          </div>

          <div className="px-5 py-2 overflow-y-auto flex-1 space-y-3 min-h-[160px]">
            {channelDestinations.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-1.5 px-1">
                  Server Channels
                </p>
                <div className="space-y-1">
                  {channelDestinations.map((dest) => {
                    const key = `${dest.scope}:${dest.targetId}`;
                    const active = selectedKey === key;
                    const isCurrent =
                      source.currentTargetScope === 'channel' && source.currentTargetId === dest.targetId;
                    return (
                      <button
                        key={key}
                        type="button"
                        data-testid={`forward-dest-channel-${dest.targetId}`}
                        onClick={() => setSelectedKey(key)}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors border ${
                          active
                            ? 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)] text-[var(--rn-text-primary)]'
                            : 'border-transparent hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CustomIconImg
                            iconId={dest.serverIconId}
                            token={token}
                            alt={dest.serverName}
                            fallbackText={dest.serverIconText}
                            className="w-7 h-7 rounded-lg text-[10px]"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate flex items-center gap-1">
                              <Hash className="w-3 h-3 text-[var(--rn-text-muted)] shrink-0" />
                              <span className="truncate">{dest.channelName}</span>
                              {isCurrent && (
                                <span className="text-[10px] text-[var(--rn-text-muted)] font-normal">
                                  (current)
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-[var(--rn-text-muted)] truncate">
                              {dest.serverName}
                            </p>
                          </div>
                        </div>
                        {active && (
                          <span className="w-5 h-5 rounded-full bg-[var(--rn-accent)] text-white flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {dmDestinations.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-1.5 px-1">
                  Direct Messages
                </p>
                <div className="space-y-1">
                  {dmDestinations.map((dest) => {
                    const key = `${dest.scope}:${dest.targetId}`;
                    const active = selectedKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        data-testid={`forward-dest-dm-${dest.targetId}`}
                        onClick={() => setSelectedKey(key)}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors border ${
                          active
                            ? 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)] text-[var(--rn-text-primary)]'
                            : 'border-transparent hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CustomIconImg
                            iconId={dest.iconId}
                            token={token}
                            alt={dest.displayName}
                            fallbackText={dest.displayName.slice(0, 2).toUpperCase()}
                            fallbackBg={dest.avatarColor}
                            className="w-7 h-7 rounded-full text-[10px]"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate flex items-center gap-1">
                              <MessageSquare className="w-3 h-3 text-[var(--rn-text-muted)] shrink-0" />
                              <span className="truncate">{dest.displayName}</span>
                              {dest.title && (
                                <span className="text-[10px] text-[var(--rn-text-muted)] truncate">
                                  · {dest.title}
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-[var(--rn-text-muted)] truncate">
                              @{dest.username}
                            </p>
                          </div>
                        </div>
                        {active && (
                          <span className="w-5 h-5 rounded-full bg-[var(--rn-accent)] text-white flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {filtered.length === 0 && (
              <p className="text-xs text-[var(--rn-text-muted)] text-center py-6">
                No matching channels or DMs found.
              </p>
            )}
          </div>

          {/* Optional Note & Footer */}
          <div className="px-5 py-3.5 border-t border-[var(--rn-border)] bg-[var(--rn-bg-main)]/40 space-y-3 shrink-0">
            {error && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#DC2626]/15 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
            <input
              type="text"
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add an optional note (encrypted with the forwarded message)..."
              aria-label="Optional forward note"
              className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!selectedDestination || sending}
                data-testid="forward-confirm-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-50 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Forwarding...' : 'Forward'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
