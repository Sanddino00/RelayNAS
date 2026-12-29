import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { computeContextMenuPosition } from '../shared/contextMenu';

export type AppContextMenuItem =
  | {
      type: 'divider';
      id: string;
    }
  | {
      type?: 'item';
      id: string;
      label: string;
      icon?: React.ReactNode;
      danger?: boolean;
      disabled?: boolean;
      active?: boolean;
      onSelect: () => void;
    };

export interface AppContextMenuState {
  x: number;
  y: number;
  kind: 'media' | 'server' | 'channel' | 'category' | 'dm' | 'member';
  title?: string;
  subtitle?: string;
  ariaLabel?: string;
  items: AppContextMenuItem[];
}

export interface AppContextMenuProps extends AppContextMenuState {
  onClose: () => void;
}

export function AppContextMenu({
  x,
  y,
  kind,
  title,
  subtitle,
  ariaLabel,
  items,
  onClose,
}: AppContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(() =>
    computeContextMenuPosition({
      x,
      y,
      menuWidth: 236,
      menuHeight: Math.min(420, 48 + items.length * 36),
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
        menuWidth: rect.width || 236,
        menuHeight: rect.height || 260,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      })
    );
  }, [x, y, items.length]);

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

  const cleanedItems = items.filter((item, idx, arr) => {
    if (item.type !== 'divider') return true;
    if (idx === 0 || idx === arr.length - 1) return false;
    return arr[idx - 1].type !== 'divider';
  });

  if (cleanedItems.length === 0) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel || `${kind} actions`}
      data-testid="app-context-menu"
      data-menu-kind={kind}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      className="fixed z-50 w-58 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl p-1.5 select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {title && (
        <div className="px-2.5 py-1.5 mb-1 border-b border-[var(--rn-border)]">
          <p className="text-xs font-semibold text-[var(--rn-text-primary)] truncate">{title}</p>
          {subtitle && (
            <p className="text-[11px] text-[var(--rn-text-muted)] truncate mt-0.5">{subtitle}</p>
          )}
        </div>
      )}

      <div className="space-y-0.5 text-xs">
        {cleanedItems.map((item) => {
          if (item.type === 'divider') {
            return <div key={item.id} className="my-1 border-t border-[var(--rn-border)]" />;
          }
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                onClose();
                item.onSelect();
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                item.danger
                  ? 'text-[#FCA5A5] hover:bg-[#DC2626]/15 hover:text-[#FECACA]'
                  : item.active
                    ? 'text-[var(--rn-accent)] hover:bg-[var(--rn-hover)] font-medium'
                    : 'text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
              }`}
            >
              {item.icon && (
                <span
                  className={`shrink-0 ${
                    item.danger
                      ? 'text-[#FCA5A5]'
                      : item.active
                        ? 'text-[var(--rn-accent)]'
                        : 'text-[var(--rn-text-muted)]'
                  }`}
                >
                  {item.icon}
                </span>
              )}
              <span className="truncate flex-1">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
