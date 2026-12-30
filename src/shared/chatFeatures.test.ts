import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyServerOrder,
  encodeForwardedPayload,
  findFirstUnreadMessageId,
  getDmMessageReadStatus,
  moveServerIdByStep,
  parseForwardedPayload,
  reorderServerIds,
  sanitizeServerOrderIds,
} from './chatFeatures';

describe('findFirstUnreadMessageId', () => {
  const msgs = [
    { id: 'm1', authorId: 'u2', createdAt: 1000 },
    { id: 'm2', authorId: 'u1', createdAt: 2000 },
    { id: 'm3', authorId: 'u2', createdAt: 3000 },
    { id: 'm4', authorId: 'u2', createdAt: 4000 },
  ];

  it('returns null when lastReadAt is missing or zero', () => {
    assert.equal(findFirstUnreadMessageId(msgs, null, 'u1'), null);
    assert.equal(findFirstUnreadMessageId(msgs, undefined, 'u1'), null);
    assert.equal(findFirstUnreadMessageId(msgs, 0, 'u1'), null);
  });

  it('skips own messages and finds the first unread foreign message', () => {
    assert.equal(findFirstUnreadMessageId(msgs, 1500, 'u1'), 'm3');
  });

  it('returns null when all foreign messages are read', () => {
    assert.equal(findFirstUnreadMessageId(msgs, 4000, 'u1'), null);
    assert.equal(findFirstUnreadMessageId(msgs, 9999, 'u1'), null);
  });
});

describe('getDmMessageReadStatus', () => {
  it('returns null for incoming messages or when either side disables read receipts', () => {
    assert.equal(
      getDmMessageReadStatus({
        isOwnMessage: false,
        messageCreatedAt: 1000,
        selfReadReceiptsEnabled: true,
        otherReadReceiptsEnabled: true,
        otherLastReadAt: 5000,
      }),
      null
    );
    assert.equal(
      getDmMessageReadStatus({
        isOwnMessage: true,
        messageCreatedAt: 1000,
        selfReadReceiptsEnabled: false,
        otherReadReceiptsEnabled: true,
        otherLastReadAt: 5000,
      }),
      null
    );
    assert.equal(
      getDmMessageReadStatus({
        isOwnMessage: true,
        messageCreatedAt: 1000,
        selfReadReceiptsEnabled: true,
        otherReadReceiptsEnabled: false,
        otherLastReadAt: 5000,
      }),
      null
    );
  });

  it('returns sent before other reads and read once otherLastReadAt covers message timestamp', () => {
    assert.equal(
      getDmMessageReadStatus({
        isOwnMessage: true,
        messageCreatedAt: 2000,
        selfReadReceiptsEnabled: true,
        otherReadReceiptsEnabled: true,
        otherLastReadAt: 1500,
      }),
      'sent'
    );
    assert.equal(
      getDmMessageReadStatus({
        isOwnMessage: true,
        messageCreatedAt: 2000,
        selfReadReceiptsEnabled: true,
        otherReadReceiptsEnabled: true,
        otherLastReadAt: 2000,
      }),
      'read'
    );
  });
});

describe('E2EE forwarding envelope', () => {
  it('round-trips forwarded source label, optional note, and multiline body', () => {
    const encoded = encodeForwardedPayload({
      body: 'Line 1\nLine 2 **bold**',
      sourceLabel: '#general · Home Lab',
      note: 'Check this out!',
    });
    const parsed = parseForwardedPayload(encoded);
    assert.equal(parsed.isForwarded, true);
    assert.equal(parsed.sourceLabel, '#general · Home Lab');
    assert.equal(parsed.note, 'Check this out!');
    assert.equal(parsed.body, 'Line 1\nLine 2 **bold**');
  });

  it('supports forwarding with empty body (attachment-only) and no note', () => {
    const encoded = encodeForwardedPayload({
      body: '',
      sourceLabel: 'Direct Message',
    });
    const parsed = parseForwardedPayload(encoded);
    assert.equal(parsed.isForwarded, true);
    assert.equal(parsed.sourceLabel, 'Direct Message');
    assert.equal(parsed.note, null);
    assert.equal(parsed.body, '');
  });

  it('treats regular or malformed messages as non-forwarded without altering text', () => {
    const plain = parseForwardedPayload('Hello world');
    assert.equal(plain.isForwarded, false);
    assert.equal(plain.body, 'Hello world');

    const malformed = parseForwardedPayload('[[RN_FWD_V1:{bad json]]\nHello');
    assert.equal(malformed.isForwarded, false);
    assert.equal(malformed.body, '[[RN_FWD_V1:{bad json]]\nHello');
  });
});

describe('server rail ordering', () => {
  const servers = [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }];

  it('sanitizes arbitrary input into deduplicated valid IDs', () => {
    assert.deepEqual(sanitizeServerOrderIds(['s2', 's1', 's2', '', 42, ' s3 ']), ['s2', 's1', 's3']);
    assert.deepEqual(sanitizeServerOrderIds(null), []);
  });

  it('applies custom order and appends newly joined servers at the end', () => {
    const ordered = applyServerOrder(servers, ['s3', 's1', 'deleted_srv']);
    assert.deepEqual(
      ordered.map((s) => s.id),
      ['s3', 's1', 's2', 's4']
    );
  });

  it('reorders via drag-and-drop and step moves respecting bounds', () => {
    assert.deepEqual(reorderServerIds(['s1', 's2', 's3'], 's3', 's1'), ['s3', 's1', 's2']);
    assert.deepEqual(reorderServerIds(['s1', 's2', 's3'], 's1', 's3'), ['s2', 's3', 's1']);
    assert.deepEqual(moveServerIdByStep(['s1', 's2', 's3'], 's2', -1), ['s2', 's1', 's3']);
    assert.deepEqual(moveServerIdByStep(['s1', 's2', 's3'], 's1', -1), ['s1', 's2', 's3']);
    assert.deepEqual(moveServerIdByStep(['s1', 's2', 's3'], 's3', 1), ['s1', 's2', 's3']);
  });
});
