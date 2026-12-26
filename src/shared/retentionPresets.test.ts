import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RETENTION_MINUTES,
  decomposeMinutesToDuration,
  describeChannelEffectiveRetention,
  formatRetentionLong,
  formatRetentionShort,
  isPresetRetention,
  parseRetentionInput,
  resolveCustomDurationMinutes,
} from './retentionPresets';

test('parseRetentionInput normalizes inherit, keep forever, positive values, and invalid inputs', () => {
  assert.deepEqual(parseRetentionInput(null), { valid: true, value: null });
  assert.deepEqual(parseRetentionInput(undefined), { valid: true, value: null });
  assert.deepEqual(parseRetentionInput(''), { valid: true, value: null });
  assert.deepEqual(parseRetentionInput(0), { valid: true, value: 0 });
  assert.deepEqual(parseRetentionInput('0'), { valid: true, value: 0 });
  assert.deepEqual(parseRetentionInput(60), { valid: true, value: 60 });
  assert.deepEqual(parseRetentionInput('1440'), { valid: true, value: 1440 });
  assert.deepEqual(parseRetentionInput(999_999_999), { valid: true, value: MAX_RETENTION_MINUTES });

  assert.equal(parseRetentionInput(-5).valid, false);
  assert.equal(parseRetentionInput('abc').valid, false);
  assert.equal(parseRetentionInput(Number.NaN).valid, false);
});

test('custom duration conversion and decomposition round-trip cleanly', () => {
  assert.equal(resolveCustomDurationMinutes(45, 'minutes'), 45);
  assert.equal(resolveCustomDurationMinutes(2, 'hours'), 120);
  assert.equal(resolveCustomDurationMinutes(14, 'days'), 20160);
  assert.equal(resolveCustomDurationMinutes(0, 'hours'), null);
  assert.equal(resolveCustomDurationMinutes(-3, 'days'), null);
  assert.equal(resolveCustomDurationMinutes('bad', 'minutes'), null);

  assert.deepEqual(decomposeMinutesToDuration(45), { amount: 45, unit: 'minutes' });
  assert.deepEqual(decomposeMinutesToDuration(120), { amount: 2, unit: 'hours' });
  assert.deepEqual(decomposeMinutesToDuration(20160), { amount: 14, unit: 'days' });
});

test('formatting and preset checks handle presets and custom values', () => {
  assert.equal(isPresetRetention(60), true);
  assert.equal(isPresetRetention(120), false);
  assert.equal(isPresetRetention(0), false);
  assert.equal(isPresetRetention(null), false);

  assert.equal(formatRetentionShort(null), 'Inherit');
  assert.equal(formatRetentionShort(0), 'Never');
  assert.equal(formatRetentionShort(15), '15m');
  assert.equal(formatRetentionShort(120), '2h');
  assert.equal(formatRetentionShort(1440), '24h');
  assert.equal(formatRetentionShort(20160), '14d');

  assert.equal(formatRetentionLong(null), 'Inherit');
  assert.equal(formatRetentionLong(0), 'Keep forever');
  assert.equal(formatRetentionLong(1), '1 minute');
  assert.equal(formatRetentionLong(45), '45 minutes');
  assert.equal(formatRetentionLong(60), '1 hour');
  assert.equal(formatRetentionLong(120), '2 hours');
  assert.equal(formatRetentionLong(1440), '24 hours');
  assert.equal(formatRetentionLong(10080), '7 days');
});

test('describeChannelEffectiveRetention distinguishes channel override vs server default vs global', () => {
  const chOverride = describeChannelEffectiveRetention(60, 1440);
  assert.equal(chOverride.source, 'channel');
  assert.equal(chOverride.effectiveMinutes, 60);
  assert.equal(chOverride.shortLabel, '1h');

  const chNever = describeChannelEffectiveRetention(0, 1440);
  assert.equal(chNever.source, 'channel');
  assert.equal(chNever.effectiveMinutes, 0);
  assert.equal(chNever.shortLabel, 'Never');

  const srvInherited = describeChannelEffectiveRetention(null, 1440);
  assert.equal(srvInherited.source, 'server');
  assert.equal(srvInherited.effectiveMinutes, 1440);
  assert.equal(srvInherited.shortLabel, '24h');

  const globalInherited = describeChannelEffectiveRetention(null, null);
  assert.equal(globalInherited.source, 'global');
  assert.equal(globalInherited.effectiveMinutes, null);
});
