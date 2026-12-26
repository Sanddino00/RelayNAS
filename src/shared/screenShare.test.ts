import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDisplayMediaConstraints,
  classifyIceCandidateTypes,
  formatPeerTransportLabel,
  formatStreamSpecs,
  getScreenSharePresetConfig,
  isPolitePeer,
  normalizeScreenSharePreset,
} from './screenShare';

test('normalizeScreenSharePreset and buildDisplayMediaConstraints enforce 720p/1080p @ 30fps', () => {
  assert.equal(normalizeScreenSharePreset('720p30'), '720p30');
  assert.equal(normalizeScreenSharePreset('1080p30'), '1080p30');
  assert.equal(normalizeScreenSharePreset('4k60'), '720p30');

  const cfg720 = getScreenSharePresetConfig('720p30');
  assert.equal(cfg720.width, 1280);
  assert.equal(cfg720.height, 720);
  assert.equal(cfg720.frameRate, 30);

  const cfg1080 = getScreenSharePresetConfig('1080p30');
  assert.equal(cfg1080.width, 1920);
  assert.equal(cfg1080.height, 1080);
  assert.equal(cfg1080.frameRate, 30);

  const c1 = buildDisplayMediaConstraints('1080p30', false);
  assert.equal(c1.audio, false);
  assert.deepEqual(c1.video, {
    width: { ideal: 1920, max: 1920 },
    height: { ideal: 1080, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
  });

  const c2 = buildDisplayMediaConstraints('720p30', true);
  assert.equal(typeof c2.audio, 'object');
});

test('isPolitePeer breaks WebRTC glare asymmetrically and deterministically', () => {
  assert.equal(isPolitePeer('usr_a', 'usr_b'), true);
  assert.equal(isPolitePeer('usr_b', 'usr_a'), false);
  assert.notEqual(isPolitePeer('usr_123', 'usr_999'), isPolitePeer('usr_999', 'usr_123'));
});

test('classifyIceCandidateTypes distinguishes Direct LAN P2P, Direct P2P, and Relayed', () => {
  assert.equal(classifyIceCandidateTypes('host', 'host'), 'direct-lan');
  assert.equal(classifyIceCandidateTypes('srflx', 'host'), 'direct-p2p');
  assert.equal(classifyIceCandidateTypes('prflx', 'srflx'), 'direct-p2p');
  assert.equal(classifyIceCandidateTypes('relay', 'srflx'), 'relayed');
  assert.equal(classifyIceCandidateTypes(null, null), 'connecting');

  assert.equal(formatPeerTransportLabel('direct-lan'), 'Direct LAN P2P');
  assert.equal(formatPeerTransportLabel('direct-p2p'), 'Direct P2P');
  assert.equal(formatStreamSpecs('1080p30'), '1080p · 30 FPS');
  assert.equal(formatStreamSpecs('720p30', 1920, 1080), '1080p · 30 FPS');
});
