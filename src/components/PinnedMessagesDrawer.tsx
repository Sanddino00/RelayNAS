import { Pin, ArrowUpRight, X, Paperclip } from 'lucide-react';
import type { EncryptedMessage } from '../shared/types';
import { CustomIconImg } from './MediaAsset';
import { MessageMarkdown } from './MessageMarkdown';

interface PinnedMessagesDrawerProps {
  channelName: string;
  token: string;
  pinnedMessages: EncryptedMessage[];
  decryptedMap: Record<string, string>;
  canPin: boolean;
  onJumpToMessage: (messageId: string) => void;
  onUnpinMessage: (messageId: string) => void;
  onClose: () => void;
}

export function PinnedMessagesDrawer({
  channelName,
  token,
  pinnedMessages,
  decryptedMap,
  canPin,
  onJumpToMessage,
  onUnpinMessage,
  onClose,
}: PinnedMessagesDrawerProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-label={`Pinned messages in #${channelName}`}
        data-testid="pinned-messages-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[var(--rn-bg-sidebar)] border-l border-[var(--rn-border)] shadow-2xl flex flex-col"
      >
        <div className="px-4 py-3.5 border-b border-[var(--rn-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#F59E0B]/15 text-[#F59E0B] flex items-center justify-center shrink-0">
              <Pin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                Pinned Messages
              </h2>
              <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                #{channelName} · {pinnedMessages.length} pinned
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close pinned messages drawer"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {pinnedMessages.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-text-muted)] mb-3">
                <Pin className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                No pinned messages yet
              </p>
              <p className="text-xs text-[var(--rn-text-muted)] mt-1">
                Pin important decisions, links, or TrueNAS maintenance notes so everyone can find them quickly.
              </p>
            </div>
          ) : (
            [...pinnedMessages]
              .sort((a, b) => b.createdAt - a.createdAt)
              .map((msg) => {
                const body = decryptedMap[msg.id] ?? 'Decrypting…';
                return (
                  <article
                    key={msg.id}
                    data-testid={`pinned-drawer-item-${msg.id}`}
                    className="p-3 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-2 hover:border-[#F59E0B]/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CustomIconImg
                          iconId={msg.authorIconId}
                          token={token}
                          fallbackText={msg.authorDisplayName.slice(0, 2).toUpperCase()}
                          fallbackBg={msg.authorAvatarColor}
                          alt={msg.authorDisplayName}
                          className="w-6 h-6 rounded-full text-[10px] shrink-0"
                        />
                        <span className="text-xs font-semibold text-[var(--rn-text-primary)] truncate">
                          {msg.authorDisplayName}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--rn-text-muted)] shrink-0">
                          {new Date(msg.createdAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToMessage(msg.id);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--rn-bg-elevated)] text-[11px] font-medium text-[var(--rn-text-primary)] hover:opacity-90"
                        >
                          <span>Jump</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                        {canPin && (
                          <button
                            type="button"
                            onClick={() => onUnpinMessage(msg.id)}
                            title="Unpin message"
                            aria-label="Unpin message"
                            className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/10"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-[var(--rn-text-secondary)] leading-relaxed break-words line-clamp-6">
                      <MessageMarkdown text={body} />
                    </div>

                    {msg.attachments.length > 0 && (
                      <div className="flex items-center gap-1 text-[10px] font-mono text-[var(--rn-text-muted)] pt-1 border-t border-[var(--rn-border)]/60">
                        <Paperclip className="w-3 h-3" />
                        <span>
                          {msg.attachments.length} attachment{msg.attachments.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    )}
                  </article>
                );
              })
          )}
        </div>
      </aside>
    </div>
  );
}
