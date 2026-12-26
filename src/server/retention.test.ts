import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExpiresAt,
  formatRetentionLabel,
  isMessageExpired,
  resolveEffectiveRetentionMinutes,
} from './retention';

test('resolveEffectiveRetentionMinutes follows channel > server > global precedence', () => {
  assert.equal(
    resolveEffectiveRetentionMinutes({
      channelAutoDeleteMinutes: 60,
      serverAutoDeleteMinutes: 1440,
      globalAutoDeleteMinutes: 10080,
    }),
    60
  );

  // Explicit 0 on channel disables auto-delete even if server/global has a policy
  assert.equal(
    resolveEffectiveRetentionMinutes({
      channelAutoDeleteMinutes: 0,
      serverAutoDeleteMinutes: 1440,
      globalAutoDeleteMinutes: 10080,
    }),
    null
  );

  assert.equal(
    resolveEffectiveRetentionMinutes({
      channelAutoDeleteMinutes: null,
      serverAutoDeleteMinutes: 1440,
      globalAutoDeleteMinutes: 10080,
    }),
    1440
  );

  assert.equal(
    resolveEffectiveRetentionMinutes({
      channelAutoDeleteMinutes: null,
      serverAutoDeleteMinutes: null,
      globalAutoDeleteMinutes: 10080,
    }),
    10080
  );
});

test('isMessageExpired flags messages past cutoff and preserves non-expiring messages', () => {
  const created = 1_700_000_000_000;
  const expiresAt = computeExpiresAt(created, 30);
  assert.equal(expiresAt, created + 30 * 60 * 1000);
  assert.equal(isMessageExpired(created, created + 29 * 60 * 1000, 30), false);
  assert.equal(isMessageExpired(created, created + 30 * 60 * 1000, 30), true);
  assert.equal(isMessageExpired(created, created + 999_999_999, null), false);
});

test('formatRetentionLabel produces clean human-readable durations', () => {
  assert.equal(formatRetentionLabel(null), 'Keep forever');
  assert.equal(formatRetentionLabel(15), '15 min');
  assert.equal(formatRetentionLabel(60), '1 hour');
  assert.equal(formatRetentionLabel(1440), '1 day');
  assert.equal(formatRetentionLabel(10080), '7 days');
});

test('runRetentionSweep enforces independent deletion times per channel on the same server', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { initSchema, runRetentionSweep } = await import('./db');
  type DatabaseContext = import('./db').DatabaseContext;

  const db = new DatabaseSync(':memory:');
  try {
    initSchema(db);
    const ctx: DatabaseContext = {
      db,
      config: {
        dataDir: '/tmp',
        dbPath: ':memory:',
        attachmentsDir: '/tmp',
        bandwidthLimitKbps: 0,
        perConnectionLimitKbps: 0,
        memoryLimitMb: 512,
        globalAutoDeleteMinutes: null,
        cloudflareTunnelUrl: '',
        hostPort: 3000,
        truenasDatasetPath: '/mnt/big/big/TruenasApps/ComDC',
        turnEnabled: false,
        turnUrls: '',
        turnUsername: 'relaynas',
        turnCredential: '',
        turnRealm: 'relaynas.local',
      },
      lastSweepAt: null,
      totalPurgedMessages: 0,
    };

    const now = Date.now();
    // Create owner user
    ctx.db
      .prepare(
        `INSERT INTO users (id, username, display_name, email, password_hash, global_role, avatar_color, status, created_at)
         VALUES ('usr_1', 'admin', 'Admin', '', 'hash', 'admin', '#0095D5', 'active', ?)`
      )
      .run(now);

    // Server default: 60 minutes
    ctx.db
      .prepare(
        `INSERT INTO servers (id, name, icon_text, description, owner_id, auto_delete_minutes, invite_code, room_key_wrapped, key_fingerprint, created_at)
         VALUES ('srv_1', 'Lab', 'LA', '', 'usr_1', 60, 'INV12345', 'wrapped_key', 'fp_1', ?)`
      )
      .run(now);

    // Channel 1: 15-minute override
    ctx.db
      .prepare(
        `INSERT INTO channels (id, server_id, name, type, topic, position, auto_delete_minutes, created_at)
         VALUES ('ch_fast', 'srv_1', 'ephemeral', 'text', '', 0, 15, ?)`
      )
      .run(now);

    // Channel 2: explicit 0 (keep forever, overrides server 60-minute default)
    ctx.db
      .prepare(
        `INSERT INTO channels (id, server_id, name, type, topic, position, auto_delete_minutes, created_at)
         VALUES ('ch_keep', 'srv_1', 'archive', 'text', '', 1, 0, ?)`
      )
      .run(now);

    // Channel 3: null (inherits server 60-minute default)
    ctx.db
      .prepare(
        `INSERT INTO channels (id, server_id, name, type, topic, position, auto_delete_minutes, created_at)
         VALUES ('ch_inherit', 'srv_1', 'general', 'text', '', 2, NULL, ?)`
      )
      .run(now);

    // Channel 4: forum channel with 30-minute override
    ctx.db
      .prepare(
        `INSERT INTO channels (id, server_id, name, type, topic, position, auto_delete_minutes, created_at)
         VALUES ('ch_forum', 'srv_1', 'guides', 'forum', '', 3, 30, ?)`
      )
      .run(now);

    const minsAgo = (m: number) => now - m * 60 * 1000;

    // Insert messages across channels with different ages
    const insertMsg = ctx.db.prepare(
      `INSERT INTO messages (id, channel_id, server_id, author_id, ciphertext, iv, key_fingerprint, created_at)
       VALUES (?, ?, 'srv_1', 'usr_1', 'ct', 'iv', 'fp', ?)`
    );
    insertMsg.run('m_fast_old', 'ch_fast', minsAgo(30)); // expired (> 15m)
    insertMsg.run('m_fast_new', 'ch_fast', minsAgo(5));  // fresh (< 15m)
    insertMsg.run('m_keep_old', 'ch_keep', minsAgo(180)); // spared (channel = 0)
    insertMsg.run('m_inh_30m', 'ch_inherit', minsAgo(30)); // spared (< server 60m)
    insertMsg.run('m_inh_90m', 'ch_inherit', minsAgo(90)); // expired (> server 60m)

    // Insert an expired forum thread (45m old, channel TTL = 30m) and a fresh forum thread (10m old)
    ctx.db
      .prepare(
        `INSERT INTO forum_threads (id, channel_id, server_id, author_id, title, tags_json, last_activity_at, created_at)
         VALUES ('th_old', 'ch_forum', 'srv_1', 'usr_1', 'Old thread', '[]', ?, ?)`
      )
      .run(minsAgo(45), minsAgo(45));
    ctx.db
      .prepare(
        `INSERT INTO forum_posts (id, thread_id, channel_id, server_id, author_id, ciphertext, iv, key_fingerprint, is_starter, created_at)
         VALUES ('fp_old', 'th_old', 'ch_forum', 'srv_1', 'usr_1', 'ct', 'iv', 'fp', 1, ?)`
      )
      .run(minsAgo(45));

    ctx.db
      .prepare(
        `INSERT INTO forum_threads (id, channel_id, server_id, author_id, title, tags_json, last_activity_at, created_at)
         VALUES ('th_fresh', 'ch_forum', 'srv_1', 'usr_1', 'Fresh thread', '[]', ?, ?)`
      )
      .run(minsAgo(10), minsAgo(10));
    ctx.db
      .prepare(
        `INSERT INTO forum_posts (id, thread_id, channel_id, server_id, author_id, ciphertext, iv, key_fingerprint, is_starter, created_at)
         VALUES ('fp_fresh', 'th_fresh', 'ch_forum', 'srv_1', 'usr_1', 'ct', 'iv', 'fp', 1, ?)`
      )
      .run(minsAgo(10));

    const result = runRetentionSweep(ctx);
    assert.deepEqual(
      new Set(result.purgedMessageIds),
      new Set(['m_fast_old', 'm_inh_90m', 'fp_old'])
    );
    assert.deepEqual(
      new Set(result.affectedChannelIds),
      new Set(['ch_fast', 'ch_inherit', 'ch_forum'])
    );

    const remainingMsgs = (
      ctx.db.prepare('SELECT id FROM messages ORDER BY id ASC').all() as Array<{ id: string }>
    ).map((r) => r.id);
    assert.deepEqual(remainingMsgs, ['m_fast_new', 'm_inh_30m', 'm_keep_old']);

    const remainingThreads = (
      ctx.db.prepare('SELECT id FROM forum_threads ORDER BY id ASC').all() as Array<{ id: string }>
    ).map((r) => r.id);
    assert.deepEqual(remainingThreads, ['th_fresh']);
  } finally {
    db.close();
  }
});

test('runRetentionSweep purges expired DM messages and deleteDmThreadAndAttachments deletes DM threads cleanly', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { initSchema, runRetentionSweep, deleteDmThreadAndAttachments } = await import('./db');
  type DatabaseContext = import('./db').DatabaseContext;

  const db = new DatabaseSync(':memory:');
  try {
    initSchema(db);
    const ctx: DatabaseContext = {
      db,
      config: {
        dataDir: '/tmp',
        dbPath: ':memory:',
        attachmentsDir: '/tmp',
        bandwidthLimitKbps: 0,
        perConnectionLimitKbps: 0,
        memoryLimitMb: 512,
        globalAutoDeleteMinutes: null,
        cloudflareTunnelUrl: '',
        hostPort: 3000,
        truenasDatasetPath: '/mnt/big/big/TruenasApps/ComDC',
        turnEnabled: false,
        turnUrls: '',
        turnUsername: 'relaynas',
        turnCredential: '',
        turnRealm: 'relaynas.local',
      },
      lastSweepAt: null,
      totalPurgedMessages: 0,
    };

    const now = Date.now();
    const minsAgo = (m: number) => now - m * 60 * 1000;
    const insertUser = db.prepare(
      `INSERT INTO users (id, username, display_name, email, password_hash, global_role, avatar_color, status, created_at)
       VALUES (?, ?, ?, NULL, 'hash', 'user', '#0095D5', 'active', ?)`
    );
    insertUser.run('u1', 'alice', 'Alice', now);
    insertUser.run('u2', 'bob', 'Bob', now);

    db.prepare(
      `INSERT INTO dm_threads (id, user_a_id, user_b_id, title, auto_delete_minutes, key_secret, room_key_wrapped, key_fingerprint, created_at, last_message_at)
       VALUES ('dm_auto', 'u1', 'u2', 'Temp', 15, 'sec1', 'wrap1', 'fp1', ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO dm_threads (id, user_a_id, user_b_id, title, auto_delete_minutes, key_secret, room_key_wrapped, key_fingerprint, created_at, last_message_at)
       VALUES ('dm_keep', 'u1', 'u2', 'Permanent', 0, 'sec2', 'wrap2', 'fp2', ?, ?)`
    ).run(now, now);

    const insertDm = db.prepare(
      `INSERT INTO dm_messages (id, thread_id, author_id, ciphertext, iv, key_fingerprint, created_at)
       VALUES (?, ?, 'u1', 'ct', 'iv', 'fp', ?)`
    );
    insertDm.run('dmm_old', 'dm_auto', minsAgo(30));
    insertDm.run('dmm_new', 'dm_auto', minsAgo(5));
    insertDm.run('dmm_keep_old', 'dm_keep', minsAgo(120));

    const sweep = runRetentionSweep(ctx);
    assert.deepEqual(sweep.purgedDmMessageIds, ['dmm_old']);
    assert.equal(sweep.affectedDmThreads.length, 1);
    assert.equal(sweep.affectedDmThreads[0].threadId, 'dm_auto');

    const remainingDms = (
      db.prepare('SELECT id FROM dm_messages ORDER BY id ASC').all() as Array<{ id: string }>
    ).map((r) => r.id);
    assert.deepEqual(remainingDms, ['dmm_keep_old', 'dmm_new']);

    // Deleting a DM thread removes the thread and cascades its remaining messages
    const del = deleteDmThreadAndAttachments(ctx, 'dm_auto');
    assert.equal(del.deleted, true);
    assert.equal(db.prepare('SELECT id FROM dm_threads WHERE id = ?').get('dm_auto'), undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM dm_messages WHERE thread_id = ?').get('dm_auto')?.cnt, 0);
    // Permanent thread remains untouched
    assert.ok(db.prepare('SELECT id FROM dm_threads WHERE id = ?').get('dm_keep'));
  } finally {
    db.close();
  }
});
