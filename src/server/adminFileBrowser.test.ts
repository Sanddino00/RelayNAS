import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  classifyAttachmentCategory,
  isSafeInlinePreviewMime,
  queryAdminAttachments,
} from './adminFileBrowser';

test('isSafeInlinePreviewMime permits only safe non-scripting media and blocks SVG/HTML/JS', () => {
  assert.equal(isSafeInlinePreviewMime('image/png'), true);
  assert.equal(isSafeInlinePreviewMime('image/webp; charset=binary'), true);
  assert.equal(isSafeInlinePreviewMime('video/mp4'), true);
  assert.equal(isSafeInlinePreviewMime('audio/mpeg'), true);
  assert.equal(isSafeInlinePreviewMime('application/pdf'), true);
  assert.equal(isSafeInlinePreviewMime('text/plain; charset=utf-8'), true);

  // Active-content MIME types MUST NEVER be previewed inline
  assert.equal(isSafeInlinePreviewMime('image/svg+xml'), false);
  assert.equal(isSafeInlinePreviewMime('text/html'), false);
  assert.equal(isSafeInlinePreviewMime('application/xhtml+xml'), false);
  assert.equal(isSafeInlinePreviewMime('application/javascript'), false);
  assert.equal(isSafeInlinePreviewMime('text/javascript'), false);
  assert.equal(isSafeInlinePreviewMime('application/octet-stream'), false);
});

test('classifyAttachmentCategory groups MIME types and extensions cleanly', () => {
  assert.equal(classifyAttachmentCategory('image/png', 'photo.png'), 'image');
  assert.equal(classifyAttachmentCategory('video/webm', 'clip.webm'), 'video');
  assert.equal(classifyAttachmentCategory('audio/ogg', 'voice.ogg'), 'audio');
  assert.equal(classifyAttachmentCategory('application/pdf', 'guide.pdf'), 'document');
  assert.equal(classifyAttachmentCategory('application/octet-stream', 'backup.tar.gz'), 'archive');
  assert.equal(classifyAttachmentCategory('application/octet-stream', 'binary.bin'), 'other');
});

test('queryAdminAttachments lists, filters, sorts, detects dedup refcounts and missing files safely', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relaynas-filebrowser-test-'));
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_color TEXT NOT NULL
      );
      CREATE TABLE servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL,
        name TEXT NOT NULL
      );
      CREATE TABLE forum_threads (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL
      );
      CREATE TABLE dm_threads (
        id TEXT PRIMARY KEY,
        user_a_id TEXT NOT NULL,
        user_b_id TEXT NOT NULL
      );
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        channel_id TEXT,
        dm_thread_id TEXT,
        message_id TEXT,
        forum_thread_id TEXT,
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

    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run('u1', 'admin', 'Admin User', '#0095D5');
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run('u2', 'alice', 'Alice', '#10B981');
    db.prepare('INSERT INTO servers VALUES (?, ?)').run('s1', 'Homelab');
    db.prepare('INSERT INTO channels VALUES (?, ?, ?)').run('c1', 's1', 'general');
    db.prepare('INSERT INTO dm_threads VALUES (?, ?, ?)').run('dm1', 'u1', 'u2');

    // Create two real files on disk (one shared by two deduplicated records, one SVG)
    fs.writeFileSync(path.join(tmpDir, 'att_1.br'), Buffer.alloc(1024, 1));
    fs.writeFileSync(path.join(tmpDir, 'att_svg.br'), Buffer.from('<svg onload="alert(1)"/>'));

    const insertAtt = db.prepare(
      'INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertAtt.run('a1', 'c1', null, 'm1', null, 'u1', 'diagram.png', 'image/png', 4096, 1024, 0.25, 'hash1', 'att_1.br', 1000);
    insertAtt.run('a2', null, 'dm1', 'm2', null, 'u2', 'diagram-copy.png', 'image/png', 4096, 1024, 0.25, 'hash1', 'att_1.br', 2000);
    insertAtt.run('a3', 'c1', null, 'm3', null, 'u2', 'vector.svg', 'image/svg+xml', 500, 300, 0.6, 'hash2', 'att_svg.br', 3000);
    insertAtt.run('a4', null, null, null, null, 'u1', 'missing-notes.pdf', 'application/pdf', 9000, 4500, 0.5, 'hash3', 'does-not-exist.br', 4000);

    const all = queryAdminAttachments(db, tmpDir, { sort: 'newest' });
    assert.equal(all.summary.totalCount, 4);
    assert.equal(all.summary.filteredCount, 4);
    assert.equal(all.summary.missingOnDiskCount, 1);
    assert.equal(all.summary.categoryCounts.image, 3);
    assert.equal(all.summary.categoryCounts.document, 1);
    assert.equal(all.summary.uniqueDiskBytes, 1024 + Buffer.byteLength('<svg onload="alert(1)"/>'));

    // Newest first
    assert.equal(all.items[0].id, 'a4');
    assert.equal(all.items[0].scopeType, 'staged');
    assert.equal(all.items[0].fileExistsOnDisk, false);
    assert.equal(all.items[0].canInlinePreview, false);

    // SVG is never allowed inline preview
    const svgItem = all.items.find((i) => i.id === 'a3')!;
    assert.equal(svgItem.fileExistsOnDisk, true);
    assert.equal(svgItem.canInlinePreview, false);

    // Deduplicated blob refcount is 2 and DM participants are formatted
    const dmItem = all.items.find((i) => i.id === 'a2')!;
    assert.equal(dmItem.sharedBlobCount, 2);
    assert.equal(dmItem.scopeType, 'dm');
    assert.equal(dmItem.dmParticipants, 'Admin User ↔ Alice');
    assert.equal(dmItem.canInlinePreview, true);

    // Filtering by scope + search + sort by largest
    const filtered = queryAdminAttachments(db, tmpDir, {
      scope: 'channel',
      category: 'image',
      q: 'diagram',
      sort: 'largest',
    });
    assert.equal(filtered.summary.filteredCount, 1);
    assert.equal(filtered.items[0].id, 'a1');
    assert.equal(filtered.items[0].serverName, 'Homelab');
    assert.equal(filtered.items[0].channelName, 'general');
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
