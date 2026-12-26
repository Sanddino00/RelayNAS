import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyComposerKeyAction } from './composerKeys';

test('Enter without Shift submits message and NumpadEnter submits message', () => {
  assert.equal(classifyComposerKeyAction({ key: 'Enter', shiftKey: false }), 'submit');
  assert.equal(
    classifyComposerKeyAction({ key: 'Enter', code: 'NumpadEnter', shiftKey: false }),
    'submit'
  );
});

test('Shift+Enter inserts a new row instead of submitting', () => {
  assert.equal(classifyComposerKeyAction({ key: 'Enter', shiftKey: true }), 'newline');
  assert.equal(
    classifyComposerKeyAction({ key: 'Enter', code: 'NumpadEnter', shiftKey: true }),
    'newline'
  );
});

test('IME composition ignores Enter so CJK/dead-key input does not accidentally send', () => {
  assert.equal(
    classifyComposerKeyAction({ key: 'Enter', shiftKey: false, isComposing: true }),
    'none'
  );
});

test('Mention menu intercepts navigation and Enter selection before submit', () => {
  assert.equal(
    classifyComposerKeyAction({ key: 'ArrowDown', shiftKey: false, hasMentionMenu: true }),
    'mention_next'
  );
  assert.equal(
    classifyComposerKeyAction({ key: 'Enter', shiftKey: false, hasMentionMenu: true }),
    'mention_select'
  );
  assert.equal(
    classifyComposerKeyAction({ key: 'Enter', shiftKey: true, hasMentionMenu: true }),
    'newline'
  );
});
