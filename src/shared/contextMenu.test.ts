import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContextMenuPosition,
  QUICK_CONTEXT_EMOJIS,
  shouldAllowNativeContextMenu,
  shouldIgnoreContextMenuTarget,
} from './contextMenu';

test('computeContextMenuPosition places menu at cursor and flips/clamps near viewport edges', () => {
  // Plenty of space
  assert.deepEqual(
    computeContextMenuPosition({
      x: 300,
      y: 250,
      menuWidth: 224,
      menuHeight: 280,
      viewportWidth: 1440,
      viewportHeight: 900,
    }),
    { left: 300, top: 250 }
  );

  // Near bottom-right corner: flips up and left
  const corner = computeContextMenuPosition({
    x: 1400,
    y: 860,
    menuWidth: 224,
    menuHeight: 280,
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.equal(corner.left, 1176);
  assert.equal(corner.top, 580);
  assert.ok(corner.left + 224 <= 1430);
  assert.ok(corner.top + 280 <= 890);

  // Tiny viewport clamps safely to padding
  const tiny = computeContextMenuPosition({
    x: 5,
    y: 5,
    menuWidth: 240,
    menuHeight: 320,
    viewportWidth: 220,
    viewportHeight: 300,
    padding: 8,
  });
  assert.deepEqual(tiny, { left: 8, top: 8 });
});

test('shouldIgnoreContextMenuTarget preserves native menu for editable inputs', () => {
  assert.equal(shouldIgnoreContextMenuTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(shouldIgnoreContextMenuTarget({ tagName: 'input' }), true);
  assert.equal(shouldIgnoreContextMenuTarget({ tagName: 'div', isContentEditable: true }), true);
  assert.equal(shouldIgnoreContextMenuTarget({ tagName: 'P' }), false);
  assert.equal(shouldIgnoreContextMenuTarget(null), false);
  assert.ok(QUICK_CONTEXT_EMOJIS.length >= 5);
});

test('shouldAllowNativeContextMenu only permits editable text inputs and suppresses images/UI', () => {
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'TEXTAREA' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'search' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'password' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'DIV', isContentEditable: true }), true);

  assert.equal(shouldAllowNativeContextMenu({ tagName: 'IMG' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'BUTTON' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'DIV' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'range' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'file' }), false);
  assert.equal(shouldAllowNativeContextMenu(null), false);
});

