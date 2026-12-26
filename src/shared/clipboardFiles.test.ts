import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScreenshotFilename,
  computeUploadPercent,
  describeUploadPhase,
  extractClipboardFiles,
} from './clipboardFiles';

test('buildScreenshotFilename creates readable timestamped names per image MIME type', () => {
  const ts = Date.UTC(2026, 11, 24, 13, 27, 38);
  assert.equal(buildScreenshotFilename('image/png', ts), 'screenshot-2026-12-24-132738.png');
  assert.equal(buildScreenshotFilename('image/jpeg', ts, 1), 'screenshot-2026-12-24-132738-2.jpg');
  assert.equal(buildScreenshotFilename('image/webp', ts), 'screenshot-2026-12-24-132738.webp');
});

test('extractClipboardFiles renames generic clipboard images and preserves named files without duplicates', () => {
  const ts = Date.UTC(2026, 11, 24, 14, 0, 0);
  const rawScreenshot = new File([new Uint8Array([1, 2, 3])], 'image.png', {
    type: 'image/png',
    lastModified: ts,
  });
  const namedDoc = new File([new Uint8Array([4, 5])], 'notes.pdf', {
    type: 'application/pdf',
    lastModified: ts,
  });

  const extracted = extractClipboardFiles(
    [
      { kind: 'file', type: 'image/png', getAsFile: () => rawScreenshot },
      { kind: 'file', type: 'image/png', getAsFile: () => rawScreenshot },
      { kind: 'file', type: 'application/pdf', getAsFile: () => namedDoc },
    ],
    [rawScreenshot],
    ts
  );

  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].name, 'screenshot-2026-12-24-140000.png');
  assert.equal(extracted[1].name, 'notes.pdf');
});

test('computeUploadPercent and describeUploadPhase progress smoothly across phases', () => {
  assert.equal(computeUploadPercent(0, 1000, 'hashing'), 6);
  assert.equal(computeUploadPercent(0, 1000, 'dedup'), 12);
  assert.equal(computeUploadPercent(500, 1000, 'uploading'), 54);
  assert.equal(computeUploadPercent(1000, 1000, 'processing'), 96);
  assert.equal(computeUploadPercent(1000, 1000, 'reused'), 100);

  const label = describeUploadPhase({
    phase: 'reused',
    loadedBytes: 1000,
    totalBytes: 1000,
    percent: 100,
    fileCount: 1,
    fileNames: ['shot.png'],
    deduplicatedCount: 1,
  });
  assert.match(label, /Reused existing NAS file/);
});
