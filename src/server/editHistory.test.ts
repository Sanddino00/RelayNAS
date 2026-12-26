import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { getMessageEditHistory, initSchema, recordMessageEditSnapshot } from './db';

describe('encrypted message edit history storage', () => {
  it('records sequential zero-knowledge encrypted revisions separately for channel and dm scopes', () => {
    const db = new DatabaseSync(':memory:');
    initSchema(db);

    const rev1 = recordMessageEditSnapshot(db, {
      messageId: 'msg_1',
      scope: 'channel',
      ciphertext: 'CIPHER_V1==',
      iv: 'IV_1==',
      algorithm: 'AES-256-GCM',
      keyFingerprint: 'FP-AAA',
      editedAt: 1700000001000,
    });
    const rev2 = recordMessageEditSnapshot(db, {
      messageId: 'msg_1',
      scope: 'channel',
      ciphertext: 'CIPHER_V2==',
      iv: 'IV_2==',
      algorithm: 'AES-256-GCM',
      keyFingerprint: 'FP-AAA',
      editedAt: 1700000002000,
    });

    const dmRev1 = recordMessageEditSnapshot(db, {
      messageId: 'msg_1',
      scope: 'dm',
      ciphertext: 'DM_CIPHER_V1==',
      iv: 'DM_IV_1==',
      keyFingerprint: 'FP-DM',
      editedAt: 1700000003000,
    });

    assert.equal(rev1.versionNumber, 1);
    assert.equal(rev2.versionNumber, 2);
    assert.equal(dmRev1.versionNumber, 1);

    const channelHistory = getMessageEditHistory(db, 'channel', 'msg_1');
    assert.equal(channelHistory.length, 2);
    assert.equal(channelHistory[0].ciphertext, 'CIPHER_V1==');
    assert.equal(channelHistory[1].ciphertext, 'CIPHER_V2==');
    assert.equal(channelHistory[0].versionNumber, 1);
    assert.equal(channelHistory[1].versionNumber, 2);

    const dmHistory = getMessageEditHistory(db, 'dm', 'msg_1');
    assert.equal(dmHistory.length, 1);
    assert.equal(dmHistory[0].ciphertext, 'DM_CIPHER_V1==');
    assert.equal(dmHistory[0].scope, 'dm');

    db.close();
  });
});
