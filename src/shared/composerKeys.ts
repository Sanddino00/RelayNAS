export type ComposerKeyAction =
  | 'submit'
  | 'newline'
  | 'mention_next'
  | 'mention_prev'
  | 'mention_select'
  | 'mention_close'
  | 'none';

export interface ComposerKeyInput {
  key: string;
  code?: string;
  shiftKey: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
  hasMentionMenu?: boolean;
}

/**
 * Classifies keyboard input inside chat, DM, forum reply, and edit textareas:
 * - Enter / NumpadEnter (without Shift/Ctrl/Alt/Meta and not IME-composing) -> 'submit'
 * - Shift+Enter -> 'newline' (native textarea newline insertion, never prevented)
 * - Mention menu open -> ArrowDown/ArrowUp/Tab/Enter/Escape navigate/select mentions
 */
export function classifyComposerKeyAction(input: ComposerKeyInput): ComposerKeyAction {
  if (input.isComposing) {
    return 'none';
  }

  const isEnter = input.key === 'Enter' || input.code === 'NumpadEnter';

  if (input.hasMentionMenu) {
    if (input.key === 'ArrowDown') return 'mention_next';
    if (input.key === 'ArrowUp') return 'mention_prev';
    if (input.key === 'Escape') return 'mention_close';
    if (input.key === 'Tab' || (isEnter && !input.shiftKey)) return 'mention_select';
  }

  if (isEnter) {
    if (input.shiftKey) {
      return 'newline';
    }
    if (!input.ctrlKey && !input.altKey && !input.metaKey) {
      return 'submit';
    }
  }

  return 'none';
}
