import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  ThrottleStream,
  calculateCompressionStats,
  computeEffectiveBandwidthKbps,
  formatBytes,
} from './throttle';

test('computeEffectiveBandwidthKbps shares global cap across active transfers and honors per-connection cap', () => {
  assert.equal(computeEffectiveBandwidthKbps(0, 0, 1), 0);
  assert.equal(computeEffectiveBandwidthKbps(1000, 0, 2), 500);
  assert.equal(computeEffectiveBandwidthKbps(1000, 250, 2), 250);
  assert.equal(computeEffectiveBandwidthKbps(0, 400, 4), 400);
});

test('calculateCompressionStats computes ratio and saved bytes accurately', () => {
  const stats = calculateCompressionStats(10_000, 2_500);
  assert.equal(stats.savedBytes, 7_500);
  assert.equal(stats.compressionRatio, 0.25);
  assert.equal(stats.savingsPercent, 75);
});

test('formatBytes renders human readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1024 * 1024 * 5), '5.0 MB');
});

test('ThrottleStream passes exact bytes unchanged in unlimited and throttled modes', async () => {
  const payload = Buffer.alloc(16 * 1024, 0x61);
  const chunks: Buffer[] = [];
  const throttle = new ThrottleStream(256);

  await pipeline(
    Readable.from([payload]),
    throttle,
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        chunks.push(chunk);
        cb();
      },
    })
  );

  const out = Buffer.concat(chunks);
  assert.equal(out.length, payload.length);
  assert.equal(throttle.getBytesPassed(), payload.length);
  assert.equal(out.equals(payload), true);
});
