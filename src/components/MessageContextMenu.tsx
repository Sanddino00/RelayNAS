import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  Forward,
  History,
  Pencil,
  Pin,
  Reply,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import {
  computeContextMenuPosition,
  QUICK_CONTEXT_EMOJIS,
} from '../shared/contextMenu';

export interface MessageContextMenuProps {
  x: number;
  y: number;
  isPinned?: boolean;
  canReact: boolean;
  canReply: boolean;
  canForward?: boolean;
  canEdit: boolean;
  hasEditHistory: boolean;
  canPin: boolean;
  canCopy: boolean;
  canDelete: boolean;
  onClose: () => void;
  onQuickReact: (emoji: string) => void;
  onOpenReactionPicker: () => void;
  onReply: () => void;
  onForward?: () => void;
  onEdit: () => void;
  onViewEditHistory: () => void;
  onTogglePin: () => void;
  onCopyText: () => void;
  onInspectEncryption: () => void;
  onDelete: () => void;
}

export function MessageContextMenu({
  x,
  y,
  isPinned = false,
  canReact,
  canReply,
  canForward = false,
  canEdit,
  hasEditHistory,
  canPin,
  canCopy,
  canDelete,
  onClose,
  onQuickReact,
  onOpenReactionPicker,
  onReply,
  onForward,
  onEdit,
  onViewEditHistory,
  onTogglePin,
  onCopyText,
  onInspectEncryption,
  onDelete,
}: MessageContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(() =>
    computeContextMenuPosition({
      x,
      y,
      menuWidth: 228,
      menuHeight: 300,
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    })
  );

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(
      computeContextMenuPosition({
        x,
        y,
        menuWidth: rect.width || 228,
        menuHeight: rect.height || 300,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      })
    );
  }, [x, y]);

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    function handleScrollOrResize() {
      onClose();
    }

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [onClose]);

  function runAction(fn: () => void) {
    onClose();
    fn();
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Message actions"
      data-testid="message-context-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      className="fixed z-50 w-56 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl p-1.5 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {canReact && (
        <div className="flex items-center justify-between gap-1 px-1 pb-1.5 mb-1 border-b border-[var(--rn-border)]">
          {QUICK_CONTEXT_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              role="menuitem"
              aria-label={`React with ${emoji}`}
              onClick={() => runAction(() => onQuickReact(emoji))}
              className="flex-1 h-8 rounded-lg flex items-center justify-center text-base hover:bg-[var(--rn-hover)] transition-colors"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-0.5 text-xs">
        {canReact && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onOpenReactionPicker)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <SmilePlus className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>Add Reaction</span>
          </button>
        )}

        {canReply && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onReply)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <Reply className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>Reply</span>
          </button>
        )}

        {canForward && onForward && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onForward)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <Forward className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>Forward Message</span>
          </button>
        )}

        {canEdit && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onEdit)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <Pencil className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>Edit Message</span>
          </button>
        )}

        {hasEditHistory && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onViewEditHistory)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <History className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>View Edit History</span>
          </button>
        )}

        {canPin && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onTogglePin)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <Pin className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>{isPinned ? 'Unpin Message' : 'Pin Message'}</span>
          </button>
        )}

        {canCopy && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onCopyText)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
          >
            <Copy className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
            <span>Copy Text</span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onInspectEncryption)}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] text-left"
        >
          <Eye className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
          <span>Inspect Encryption</span>
        </button>

        {canDelete && (
          <>
            <div className="my-1 border-t border-[var(--rn-border)]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onDelete)}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#FCA5A5] hover:bg-[#DC2626]/15 hover:text-[#FECACA] text-left"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Delete Message</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
