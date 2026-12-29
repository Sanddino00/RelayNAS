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

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

export interface ContextMenuTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/**
 * Returns true ONLY when the user right-clicks inside an editable text field
 * where native Copy/Cut/Paste/Spellcheck actions are expected.
 * Everywhere else (images, messages, sidebars, buttons, blank canvas), RelayNAS
 * suppresses the browser/WebView2 context menu in favor of custom app menus.
 */
export function shouldAllowNativeContextMenu(target: ContextMenuTargetLike | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = (target.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (typeof target.closest === 'function') {
    if (target.closest('textarea, [contenteditable="true"], [contenteditable=""]')) {
      return true;
    }
  }
  return false;
}

