import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampNoiseGateHoldMs,
  clampNoiseGateThreshold,
  clampPeerVolume,
  clampPttReleaseDelayMs,
  clampStreamVolume,
  evaluateNoiseGateStep,
  formatPeerVolumePercent,
  formatPttKeyCode,
  isBindablePttKeyCode,
  parseStoredPeerVolumes,
} from './voiceControls';

test('clampPeerVolume supports 0% to 200% boost and guards invalid values', () => {
  assert.equal(clampPeerVolume(0), 0);
  assert.equal(clampPeerVolume(1), 1);
  assert.equal(clampPeerVolume(1.75), 1.75);
  assert.equal(clampPeerVolume(2.8), 2);
  assert.equal(clampPeerVolume(-0.4), 0);
  assert.equal(clampPeerVolume(Number.NaN), 1);
  assert.equal(formatPeerVolumePercent(1.5), '150%');
  assert.equal(formatPeerVolumePercent(2), '200%');
});

test('formatPttKeyCode and isBindablePttKeyCode format custom keys cleanly and block OS/Escape keys', () => {
  assert.equal(formatPttKeyCode('KeyV'), 'V');
  assert.equal(formatPttKeyCode('Digit4'), '4');
  assert.equal(formatPttKeyCode('Space'), 'Spacebar');
  assert.equal(formatPttKeyCode('ControlRight'), 'Right Ctrl');
  assert.equal(formatPttKeyCode('Backquote'), 'Backtick (`)');
  assert.equal(formatPttKeyCode('F9'), 'F9');
  assert.equal(formatPttKeyCode('Numpad0'), 'Num 0');

  assert.equal(isBindablePttKeyCode('KeyV'), true);
  assert.equal(isBindablePttKeyCode('Space'), true);
  assert.equal(isBindablePttKeyCode('Escape'), false);
  assert.equal(isBindablePttKeyCode('Tab'), false);
  assert.equal(isBindablePttKeyCode('MetaLeft'), false);
});

test('clampPttReleaseDelayMs and parseStoredPeerVolumes enforce safe bounds', () => {
  assert.equal(clampPttReleaseDelayMs(-50), 0);
  assert.equal(clampPttReleaseDelayMs(240), 240);
  assert.equal(clampPttReleaseDelayMs(5000), 600);
  assert.equal(clampPttReleaseDelayMs(Number.NaN), 180);

  assert.deepEqual(
    parseStoredPeerVolumes(JSON.stringify({ u1: 1.65, u2: 5, u3: -1, u4: 'bad' })),
    { u1: 1.65, u2: 2, u3: 0 }
  );
  assert.deepEqual(parseStoredPeerVolumes('not-json'), {});
});

test('evaluateNoiseGateStep opens above threshold, holds through release tail, and closes cleanly', () => {
  const closedInit = { isOpen: false, lastAboveThresholdAt: 0 };

  // Below threshold stays closed
  const s1 = evaluateNoiseGateStep(closedInit, 10, 25, 250, 1000);
  assert.equal(s1.isOpen, false);

  // Above threshold opens immediately
  const s2 = evaluateNoiseGateStep(s1, 32, 25, 250, 1100);
  assert.equal(s2.isOpen, true);
  assert.equal(s2.lastAboveThresholdAt, 1100);

  // Drops slightly below threshold within hysteresis band (25 - 3 = 22) -> stays open & refreshes timestamp
  const s3 = evaluateNoiseGateStep(s2, 23, 25, 250, 1200);
  assert.equal(s3.isOpen, true);
  assert.equal(s3.lastAboveThresholdAt, 1200);

  // Drops to quiet (5) within holdMs (1200 + 250 = 1450) -> stays open
  const s4 = evaluateNoiseGateStep(s3, 5, 25, 250, 1350);
  assert.equal(s4.isOpen, true);

  // Still quiet past holdMs -> closes gate
  const s5 = evaluateNoiseGateStep(s4, 5, 25, 250, 1500);
  assert.equal(s5.isOpen, false);

  // Clamping helpers
  assert.equal(clampNoiseGateThreshold(-5), 0);
  assert.equal(clampNoiseGateThreshold(120), 100);
  assert.equal(clampNoiseGateHoldMs(10), 50);
  assert.equal(clampNoiseGateHoldMs(2500), 1000);
  assert.equal(clampStreamVolume(-0.2), 0);
  assert.equal(clampStreamVolume(1.5), 1);
  assert.equal(clampStreamVolume(0.75), 0.75);
});

