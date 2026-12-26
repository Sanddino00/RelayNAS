import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClientMediaCacheMaxMb,
  evaluateMemoryState,
  normalizeMemoryLimitMb,
} from './memoryLimiter';

test('normalizeMemoryLimitMb handles unlimited, bounds, and invalid inputs', () => {
  assert.equal(normalizeMemoryLimitMb(0), 0);
  assert.equal(normalizeMemoryLimitMb(-100), 0);
  assert.equal(normalizeMemoryLimitMb('bad'), 0);
  assert.equal(normalizeMemoryLimitMb(64), 128);
  assert.equal(normalizeMemoryLimitMb(512), 512);
  assert.equal(normalizeMemoryLimitMb(999999), 65536);
});

test('evaluateMemoryState detects ok, pressure, critical, and unlimited states', () => {
  const mb = 1024 * 1024;
  const ok = evaluateMemoryState({ rss: 200 * mb, heapUsed: 80 * mb, heapTotal: 120 * mb }, 512);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.recommendedStreamHighWaterMark, 64 * 1024);

  const pressure = evaluateMemoryState({ rss: 450 * mb, heapUsed: 200 * mb, heapTotal: 300 * mb }, 512);
  assert.equal(pressure.status, 'pressure');
  assert.equal(pressure.recommendedStreamHighWaterMark, 16 * 1024);

  const critical = evaluateMemoryState({ rss: 505 * mb, heapUsed: 300 * mb, heapTotal: 400 * mb }, 512);
  assert.equal(critical.status, 'critical');
  assert.equal(critical.recommendedStreamHighWaterMark, 8 * 1024);

  const unlimited = evaluateMemoryState({ rss: 900 * mb, heapUsed: 200 * mb, heapTotal: 300 * mb }, 0);
  assert.equal(unlimited.status, 'unlimited');
  assert.equal(unlimited.clientMediaCacheMaxMb, 128);
});

test('computeClientMediaCacheMaxMb scales sensibly with server limit', () => {
  assert.equal(computeClientMediaCacheMaxMb(128), 16);
  assert.equal(computeClientMediaCacheMaxMb(512), 61);
  assert.equal(computeClientMediaCacheMaxMb(2048), 128);
  assert.equal(computeClientMediaCacheMaxMb(0), 128);
});
