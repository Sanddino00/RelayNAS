import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  findExistingAttachmentBySha256,
  deleteAttachmentRecordAndFile,
} from './db';

function createTempDedupFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relaynas-dedup-'));
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE attachments (
      id TEXT PRIMARY KEY,
      channel_id TEXT,
      dm_thread_id TEXT,
      message_id TEXT,
      uploader_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      original_size INTEGER NOT NULL,
      compressed_size INTEGER NOT NULL,
      compression_ratio REAL NOT NULL,
      sha256 TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  return { tmpDir, db };
}

test('findExistingAttachmentBySha256 finds live file and ignores missing disk files', () => {
  const { tmpDir, db } = createTempDedupFixture();
  try {
    const hash = 'a'.repeat(64);
    const liveFile = 'att_live1.gz';
    fs.writeFileSync(path.join(tmpDir, liveFile), Buffer.from('compressed-payload'));

    db.prepare(
      `INSERT INTO attachments (
        id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
        original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
      ) VALUES (?, NULL, NULL, NULL, 'u1', 'photo.png', 'image/png', 1000, 18, 0.018, ?, ?, ?)`
    ).run('att_1', hash, liveFile, 100);

    const found = findExistingAttachmentBySha256(db, tmpDir, hash.toUpperCase());
    assert.ok(found);
    assert.equal(found.storedFilename, liveFile);
    assert.equal(found.originalSize, 1000);
    assert.equal(found.compressedSize, 18);

    // Invalid hash returns null
    assert.equal(findExistingAttachmentBySha256(db, tmpDir, 'not-a-hash'), null);

    // Missing disk file returns null
    fs.unlinkSync(path.join(tmpDir, liveFile));
    assert.equal(findExistingAttachmentBySha256(db, tmpDir, hash), null);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('deleteAttachmentRecordAndFile preserves shared physical file until last reference is deleted', () => {
  const { tmpDir, db } = createTempDedupFixture();
  try {
    const hash = 'b'.repeat(64);
    const sharedFile = 'att_shared.gz';
    const fullPath = path.join(tmpDir, sharedFile);
    fs.writeFileSync(fullPath, Buffer.from('shared-gzip-data'));

    const insert = db.prepare(
      `INSERT INTO attachments (
        id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
        original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
      ) VALUES (?, NULL, NULL, NULL, 'u1', 'doc.pdf', 'application/pdf', 2000, 16, 0.008, ?, ?, ?)`
    );
    insert.run('att_ref_1', hash, sharedFile, 100);
    insert.run('att_ref_2', hash, sharedFile, 200);

    // Delete first reference -> physical file MUST stay intact!
    const firstDelete = deleteAttachmentRecordAndFile(db, tmpDir, 'att_ref_1', sharedFile);
    assert.equal(firstDelete.unlinkedFile, false);
    assert.equal(firstDelete.reclaimedBytes, 0);
    assert.equal(fs.existsSync(fullPath), true);

    // Delete last reference -> physical file MUST be unlinked!
    const secondDelete = deleteAttachmentRecordAndFile(db, tmpDir, 'att_ref_2', sharedFile);
    assert.equal(secondDelete.unlinkedFile, true);
    assert.equal(secondDelete.reclaimedBytes, 16);
    assert.equal(fs.existsSync(fullPath), false);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('findExistingAttachmentBySha256 keeps compressed (.br/.gz) and uncompressed (.raw) modes isolated', () => {
  const { tmpDir, db } = createTempDedupFixture();
  try {
    const hash = 'c'.repeat(64);
    const compressedFile = 'att_comp.br';
    const rawFile = 'att_raw.raw';
    fs.writeFileSync(path.join(tmpDir, compressedFile), Buffer.from('brotli-bytes'));

    const insert = db.prepare(
      `INSERT INTO attachments (
        id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
        original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
      ) VALUES (?, NULL, NULL, NULL, 'u1', 'sprite.png', 'image/png', 5000, ?, ?, ?, ?, ?)`
    );
    insert.run('att_comp_1', 1200, 0.24, hash, compressedFile, 100);

    // Requesting raw (uncompressed) MUST NOT match the previously compressed .br file
    assert.equal(findExistingAttachmentBySha256(db, tmpDir, hash, 'raw'), null);
    // Requesting compressed DOES match the .br file
    const compMatch = findExistingAttachmentBySha256(db, tmpDir, hash, 'compressed');
    assert.ok(compMatch);
    assert.equal(compMatch.storedFilename, compressedFile);
    assert.equal(compMatch.uncompressed, false);

    // Once an uncompressed .raw copy is stored, each mode resolves strictly to its own copy
    fs.writeFileSync(path.join(tmpDir, rawFile), Buffer.from('raw-uncompressed-bytes'));
    insert.run('att_raw_1', 5000, 1, hash, rawFile, 200);

    const rawMatch = findExistingAttachmentBySha256(db, tmpDir, hash, 'raw');
    assert.ok(rawMatch);
    assert.equal(rawMatch.storedFilename, rawFile);
    assert.equal(rawMatch.uncompressed, true);
    assert.equal(rawMatch.compressedSize, 5000);

    const stillCompMatch = findExistingAttachmentBySha256(db, tmpDir, hash, 'compressed');
    assert.ok(stillCompMatch);
    assert.equal(stillCompMatch.storedFilename, compressedFile);
    assert.equal(stillCompMatch.uncompressed, false);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
