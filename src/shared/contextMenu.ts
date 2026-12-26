export const QUICK_CONTEXT_EMOJIS = ['👍', '❤️', '😂', '🔥', '👀', '✅'] as const;

export interface ContextMenuBoundsInput {
  x: number;
  y: number;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  padding?: number;
}

export function computeContextMenuPosition(input: ContextMenuBoundsInput): {
  left: number;
  top: number;
} {
  const padding = input.padding ?? 10;
  const maxLeft = Math.max(padding, input.viewportWidth - input.menuWidth - padding);
  const maxTop = Math.max(padding, input.viewportHeight - input.menuHeight - padding);

  let left = input.x;
  if (left + input.menuWidth + padding > input.viewportWidth) {
    left = input.x - input.menuWidth;
  }
  left = Math.min(Math.max(padding, left), maxLeft);

  let top = input.y;
  if (top + input.menuHeight + padding > input.viewportHeight) {
    top = input.y - input.menuHeight;
  }
  top = Math.min(Math.max(padding, top), maxTop);

  return { left: Math.round(left), top: Math.round(top) };
}

export function shouldIgnoreContextMenuTarget(
  target: { tagName?: string; isContentEditable?: boolean } | null
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
