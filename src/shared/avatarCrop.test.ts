import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAvatarOffsets,
  computeAvatarDrawRect,
  computeFitZoom,
} from './avatarCrop';

test('computeFitZoom returns 1 for squares and smaller ratio for rectangular images', () => {
  assert.equal(computeFitZoom(500, 500), 1);
  assert.equal(computeFitZoom(1000, 500), 0.5);
  assert.equal(computeFitZoom(500, 1000), 0.5);
  // Clamped at MIN_AVATAR_ZOOM (0.4) for extreme aspect ratios
  assert.equal(computeFitZoom(2000, 400), 0.4);
});

test('computeAvatarDrawRect centers cover-fit image at zoom=1 and scales offsets cleanly', () => {
  const rect = computeAvatarDrawRect(1000, 500, 512, { zoom: 1, offsetX: 0, offsetY: 0 }, 256);
  assert.equal(Math.round(rect.height), 512);
  assert.equal(Math.round(rect.width), 1024);
  assert.equal(Math.round(rect.x), -256);
  assert.equal(Math.round(rect.y), 0);

  // Moving +20px in a 256px viewport shifts +40px in a 512px output canvas
  const shifted = computeAvatarDrawRect(1000, 500, 512, { zoom: 1, offsetX: 20, offsetY: -10 }, 256);
  assert.equal(Math.round(shifted.x), -216);
  assert.equal(Math.round(shifted.y), -20);
});

test('clampAvatarOffsets prevents dragging image completely out of bounds', () => {
  const clamped = clampAvatarOffsets(500, 500, 280, 1.5, 9999, -9999);
  assert.ok(clamped.offsetX > 0 && clamped.offsetX <= 280);
  assert.ok(clamped.offsetY < 0 && clamped.offsetY >= -280);
});
