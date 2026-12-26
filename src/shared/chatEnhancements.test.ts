import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAttachmentPreviewKind,
  computePollResults,
  DEFAULT_POLL_DURATION_MINUTES,
  filterForumThreads,
  formatPollTimeRemaining,
  getMessagePreviewText,
  isPollEffectivelyClosed,
  resolveVisibleMessageText,
  shouldDispatchNotification,
  validatePollInput,
} from './chatEnhancements';
import { VoiceStateManager } from '../server/voiceState';
import type { ForumThreadSummary } from './types';

test('classifyAttachmentPreviewKind classifies image, video, audio, and generic files', () => {
  assert.equal(classifyAttachmentPreviewKind('image/png'), 'image');
  assert.equal(classifyAttachmentPreviewKind('image/gif'), 'image');
  assert.equal(classifyAttachmentPreviewKind('video/mp4'), 'video');
  assert.equal(classifyAttachmentPreviewKind('audio/ogg'), 'audio');
  assert.equal(classifyAttachmentPreviewKind('application/pdf'), 'file');
});

test('validatePollInput and computePollResults enforce bounds, duration defaults, and expiration helpers', () => {
  const valid = validatePollInput({
    question: '  Next ZFS scrub window?  ',
    options: ['Saturday 02:00', 'Sunday 04:00', 'Saturday 02:00', ''],
    allowMultiple: false,
  });
  assert.equal(valid.question, 'Next ZFS scrub window?');
  assert.deepEqual(valid.options, ['Saturday 02:00', 'Sunday 04:00']);
  assert.equal(valid.durationMinutes, DEFAULT_POLL_DURATION_MINUTES);

  const shortPoll = validatePollInput({
    question: 'Quick vote?',
    options: ['Yes', 'No'],
    durationMinutes: 15,
  });
  assert.equal(shortPoll.durationMinutes, 15);

  const unlimitedPoll = validatePollInput({
    question: 'Ongoing poll?',
    options: ['A', 'B'],
    durationMinutes: null,
  });
  assert.equal(unlimitedPoll.durationMinutes, null);

  assert.throws(() => validatePollInput({ question: 'Hi', options: ['A', 'B'] }));
  assert.throws(() => validatePollInput({ question: 'Valid?', options: ['Only one'] }));
  assert.throws(() => validatePollInput({ question: 'Valid?', options: ['A', 'B'], durationMinutes: -5 }));
  assert.throws(() => validatePollInput({ question: 'Valid?', options: ['A', 'B'], durationMinutes: 99999 }));

  const now = 1_700_000_000_000;
  assert.equal(isPollEffectivelyClosed({ closed: false, expiresAt: now + 60_000 }, now), false);
  assert.equal(isPollEffectivelyClosed({ closed: false, expiresAt: now - 1 }, now), true);
  assert.equal(isPollEffectivelyClosed({ closed: true, expiresAt: null }, now), true);
  assert.equal(isPollEffectivelyClosed({ closed: false, expiresAt: null }, now), false);

  assert.equal(formatPollTimeRemaining(null, now), null);
  assert.equal(formatPollTimeRemaining(now - 500, now), 'Ended');
  assert.equal(formatPollTimeRemaining(now + 20_000, now), 'Ends in <1m');
  assert.equal(formatPollTimeRemaining(now + 15 * 60_000, now), 'Ends in 15m');
  assert.equal(formatPollTimeRemaining(now + 125 * 60_000, now), 'Ends in 2h 5m');
  assert.equal(formatPollTimeRemaining(now + (2 * 1440 + 3 * 60) * 60_000, now), 'Ends in 2d 3h');

  const res = computePollResults(valid.options, { 0: ['u1', 'u2'], 1: ['u3'] }, 'u1');
  assert.equal(res.totalVotes, 3);
  assert.equal(res.tallies[0].percent, 67);
  assert.equal(res.tallies[0].userVoted, true);
  assert.equal(res.tallies[1].percent, 33);
  assert.equal(res.tallies[1].userVoted, false);
});

test('filterForumThreads filters by tag, solved status, and search query', () => {
  const base: Omit<ForumThreadSummary, 'id' | 'title' | 'tags' | 'solved'> = {
    channelId: 'ch1',
    serverId: 's1',
    authorId: 'u1',
    authorUsername: 'maya',
    authorDisplayName: 'Maya Lin',
    authorAvatarColor: '#16A34A',
    authorIconId: null,
    authorRoleName: 'NAS Operator',
    authorRoleColor: '#10B981',
    authorRoleIconId: null,
    authorGlobalRole: 'user',
    pinned: false,
    locked: false,
    replyCount: 2,
    reactionCount: 1,
    starterCiphertext: null,
    starterIv: null,
    coverAttachmentId: null,
    coverMimeType: null,
    createdAt: 100,
    lastActivityAt: 200,
  };
  const threads: ForumThreadSummary[] = [
    { ...base, id: 't1', title: 'ZFS ARC tuning', tags: ['ZFS', 'Guide'], solved: true },
    { ...base, id: 't2', title: 'Cloudflare Tunnel drops', tags: ['Network'], solved: false },
  ];

  assert.equal(
    filterForumThreads(threads, { query: '', tag: 'ZFS', solvedFilter: 'all' }).length,
    1
  );
  assert.equal(
    filterForumThreads(threads, { query: '', tag: null, solvedFilter: 'solved' })[0].id,
    't1'
  );
  assert.equal(
    filterForumThreads(threads, { query: 'tunnel', tag: null, solvedFilter: 'unsolved' })[0].id,
    't2'
  );
});

test('shouldDispatchNotification respects DND, mute, enabled toggle, and active focus', () => {
  assert.equal(
    shouldDispatchNotification({
      notificationsEnabled: true,
      presenceStatus: 'online',
      isMutedTarget: false,
      isActiveVisibleTarget: false,
    }),
    true
  );
  assert.equal(
    shouldDispatchNotification({
      notificationsEnabled: true,
      presenceStatus: 'dnd',
      isMutedTarget: false,
      isActiveVisibleTarget: false,
    }),
    false
  );
  assert.equal(
    shouldDispatchNotification({
      notificationsEnabled: true,
      presenceStatus: 'online',
      isMutedTarget: true,
      isActiveVisibleTarget: false,
    }),
    false
  );
  assert.equal(
    shouldDispatchNotification({
      notificationsEnabled: true,
      presenceStatus: 'online',
      isMutedTarget: false,
      isActiveVisibleTarget: true,
    }),
    false
  );
});

test('VoiceStateManager enforces serverMuted and moves participants cleanly between voice channels', () => {
  const vm = new VoiceStateManager();
  vm.join({
    userId: 'u1',
    username: 'devon',
    displayName: 'Devon',
    avatarColor: '#6366F1',
    iconId: null,
    serverId: 's1',
    channelId: 'v1',
    muted: false,
  });

  const muted = vm.setServerMuted('u1', true);
  assert.equal(muted?.serverMuted, true);
  assert.equal(muted?.muted, true);

  // User attempting to unmute themselves while serverMuted must stay muted
  const selfUnmuteAttempt = vm.updateState('u1', { muted: false, speaking: true });
  assert.equal(selfUnmuteAttempt?.muted, true);
  assert.equal(selfUnmuteAttempt?.speaking, false);

  const moved = vm.moveUser('u1', 'v2');
  assert.equal(moved?.previousChannelId, 'v1');
  assert.equal(moved?.participant.channelId, 'v2');
  assert.equal(vm.getChannelParticipants('v1').length, 0);
  assert.equal(vm.getChannelParticipants('v2').length, 1);

  const unmuted = vm.setServerMuted('u1', false);
  assert.equal(unmuted?.serverMuted, false);
  assert.equal(unmuted?.muted, false);
});

test('resolveVisibleMessageText hides empty captions and legacy stock attachment placeholders', () => {
  assert.equal(resolveVisibleMessageText('', 1), '');
  assert.equal(resolveVisibleMessageText('   ', 2), '');
  assert.equal(resolveVisibleMessageText('Shared 1 compressed attachment', 1), '');
  assert.equal(resolveVisibleMessageText('Shared 3 compressed attachments', 3), '');
  assert.equal(resolveVisibleMessageText('[Attached 2 compressed file(s)]', 2), '');
  // Real user captions stay intact alongside attachments
  assert.equal(resolveVisibleMessageText('Check out this screenshot', 1), 'Check out this screenshot');
  // Without attachments, plain text is never suppressed
  assert.equal(resolveVisibleMessageText('Shared 1 compressed attachment', 0), 'Shared 1 compressed attachment');

  assert.equal(getMessagePreviewText('', 1), 'Attachment');
  assert.equal(getMessagePreviewText('Shared 2 compressed attachments', 2), '2 attachments');
  assert.equal(getMessagePreviewText('Hello world', 1), 'Hello world');
});
