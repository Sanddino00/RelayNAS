import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConversationScrollKey,
  computeRestoredScrollTop,
  isNearBottom,
  loadChatScrollSnapshot,
  readChatScrollStore,
  saveChatScrollSnapshot,
  shouldAutoScrollOnNewMessages,
  type StorageLike,
} from './chatScroll';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('buildConversationScrollKey scopes channel and DM keys cleanly', () => {
  assert.equal(buildConversationScrollKey('servers', 'ch-1', 'dm-1', true), 'channel:ch-1');
  assert.equal(buildConversationScrollKey('servers', 'ch-voice', 'dm-1', false), null);
  assert.equal(buildConversationScrollKey('dms', 'ch-1', 'dm-9', true), 'dm:dm-9');
  assert.equal(buildConversationScrollKey('dms', 'ch-1', null, true), null);
});

test('isNearBottom detects bottom threshold and short lists accurately', () => {
  assert.equal(isNearBottom(0, 600, 400), true);
  assert.equal(isNearBottom(1400, 600, 2000), true);
  assert.equal(isNearBottom(1340, 600, 2000, 72), true);
  assert.equal(isNearBottom(1200, 600, 2000, 72), false);
});

test('computeRestoredScrollTop defaults to bottom and restores exact anchor position when scrolled up', () => {
  // No saved state -> start at bottom
  assert.deepEqual(
    computeRestoredScrollTop({
      saved: null,
      scrollHeight: 2400,
      clientHeight: 600,
      anchorElementOffsetTop: null,
    }),
    { scrollTop: 1800, pinnedToBottom: true }
  );

  // Saved at bottom -> stay pinned at bottom even as scrollHeight expands
  assert.deepEqual(
    computeRestoredScrollTop({
      saved: {
        atBottom: true,
        scrollTop: 900,
        anchorMessageId: 'm-10',
        anchorOffset: 0,
        updatedAt: 100,
      },
      scrollHeight: 3200,
      clientHeight: 600,
      anchorElementOffsetTop: 2100,
    }),
    { scrollTop: 2600, pinnedToBottom: true }
  );

  // Saved scrolled up with anchor message -> preserves exact reading position when images above expanded height
  assert.deepEqual(
    computeRestoredScrollTop({
      saved: {
        atBottom: false,
        scrollTop: 500,
        anchorMessageId: 'm-42',
        anchorOffset: 24,
        updatedAt: 200,
      },
      scrollHeight: 3000,
      clientHeight: 600,
      anchorElementOffsetTop: 924,
    }),
    { scrollTop: 900, pinnedToBottom: false }
  );

  // Saved scrolled up but anchor message was deleted -> falls back to clamped saved scrollTop
  assert.deepEqual(
    computeRestoredScrollTop({
      saved: {
        atBottom: false,
        scrollTop: 750,
        anchorMessageId: 'm-deleted',
        anchorOffset: 10,
        updatedAt: 300,
      },
      scrollHeight: 2400,
      clientHeight: 600,
      anchorElementOffsetTop: null,
    }),
    { scrollTop: 750, pinnedToBottom: false }
  );
});

test('shouldAutoScrollOnNewMessages never yanks user reading history unless they sent the message', () => {
  assert.equal(
    shouldAutoScrollOnNewMessages({
      pinnedToBottom: true,
      latestAuthorId: 'u-other',
      currentUserId: 'u-me',
    }),
    true
  );
  assert.equal(
    shouldAutoScrollOnNewMessages({
      pinnedToBottom: false,
      latestAuthorId: 'u-other',
      currentUserId: 'u-me',
    }),
    false
  );
  assert.equal(
    shouldAutoScrollOnNewMessages({
      pinnedToBottom: false,
      latestAuthorId: 'u-me',
      currentUserId: 'u-me',
    }),
    true
  );
});

test('saveChatScrollSnapshot persists to storage, handles corrupt JSON, and prunes oldest entries', () => {
  const storage = createMemoryStorage();
  storage.setItem('relaynas_chat_scroll_v1', '{broken-json');
  assert.deepEqual(readChatScrollStore(storage), {});

  saveChatScrollSnapshot(
    'channel:a',
    { atBottom: false, scrollTop: 420, anchorMessageId: 'm1', anchorOffset: 12, updatedAt: 10 },
    storage,
    2
  );
  saveChatScrollSnapshot(
    'channel:b',
    { atBottom: true, scrollTop: 900, anchorMessageId: null, anchorOffset: 0, updatedAt: 20 },
    storage,
    2
  );
  saveChatScrollSnapshot(
    'dm:c',
    { atBottom: false, scrollTop: 150, anchorMessageId: 'm9', anchorOffset: 4, updatedAt: 30 },
    storage,
    2
  );

  // Oldest entry (channel:a) was pruned to keep maxEntries = 2
  assert.equal(loadChatScrollSnapshot('channel:a', storage), null);
  assert.equal(loadChatScrollSnapshot('channel:b', storage)?.atBottom, true);
  assert.equal(loadChatScrollSnapshot('dm:c', storage)?.scrollTop, 150);
  assert.equal(loadChatScrollSnapshot('dm:c', storage)?.anchorMessageId, 'm9');
});
