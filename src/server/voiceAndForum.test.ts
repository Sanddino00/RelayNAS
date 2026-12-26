import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceStateManager } from './voiceState';
import {
  groupChannelsByCategory,
  normalizeCategoryName,
  normalizeChannelName,
  normalizeChannelType,
  normalizeForumTags,
  sortForumThreads,
} from './forumHelpers';

test('VoiceStateManager tracks join, channel switch, mute/deafen/speaking rules, and disconnect cleanup', () => {
  const vm = new VoiceStateManager();

  const j1 = vm.join(
    {
      userId: 'u1',
      username: 'alex',
      displayName: 'Alex',
      avatarColor: '#0095D5',
      iconId: null,
      serverId: 'srv1',
      channelId: 'vc1',
    },
    1000
  );
  assert.equal(j1.previousChannelId, null);
  assert.equal(j1.participant.muted, false);
  assert.equal(j1.participant.deafened, false);
  assert.equal(vm.getChannelParticipants('vc1').length, 1);

  // Deafen forces mute and clears speaking
  vm.updateState('u1', { speaking: true });
  assert.equal(vm.getParticipant('u1')?.speaking, true);

  vm.updateState('u1', { deafened: true });
  assert.equal(vm.getParticipant('u1')?.deafened, true);
  assert.equal(vm.getParticipant('u1')?.muted, true);
  assert.equal(vm.getParticipant('u1')?.speaking, false);

  // Screen sharing tracks quality and clears cleanly on stop or room switch
  assert.equal(vm.getParticipant('u1')?.screenSharing, false);
  assert.equal(vm.getParticipant('u1')?.screenQuality, null);

  vm.updateState('u1', { screenSharing: true, screenQuality: '1080p30' });
  assert.equal(vm.getParticipant('u1')?.screenSharing, true);
  assert.equal(vm.getParticipant('u1')?.screenQuality, '1080p30');

  vm.updateState('u1', { screenQuality: '720p30' });
  assert.equal(vm.getParticipant('u1')?.screenSharing, true);
  assert.equal(vm.getParticipant('u1')?.screenQuality, '720p30');

  // Switching channels resets active screen sharing
  const j2 = vm.join(
    {
      userId: 'u1',
      username: 'alex',
      displayName: 'Alex',
      avatarColor: '#0095D5',
      iconId: null,
      serverId: 'srv1',
      channelId: 'vc2',
      muted: false,
      deafened: false,
    },
    2000
  );
  assert.equal(j2.previousChannelId, 'vc1');
  assert.equal(j2.participant.screenSharing, false);
  assert.equal(j2.participant.screenQuality, null);
  assert.equal(vm.getChannelParticipants('vc1').length, 0);
  assert.equal(vm.getChannelParticipants('vc2').length, 1);

  // Moving a user clears active screen sharing
  vm.updateState('u1', { screenSharing: true, screenQuality: '1080p30' });
  const moved = vm.moveUser('u1', 'vc1', 2500);
  assert.equal(moved?.participant.screenSharing, false);
  assert.equal(moved?.participant.screenQuality, null);

  // Leave clears state
  const left = vm.leave('u1');
  assert.equal(left?.channelId, 'vc1');
  assert.equal(vm.getChannelParticipants('vc1').length, 0);
  assert.equal(vm.leave('u1'), null);
});

test('normalizeChannelType and normalizeChannelName preserve readable voice room names and slugify text/forum channels', () => {
  assert.equal(normalizeChannelType('voice'), 'voice');
  assert.equal(normalizeChannelType('forum'), 'forum');
  assert.equal(normalizeChannelType('text'), 'text');
  assert.equal(normalizeChannelType('unknown'), 'text');

  assert.equal(normalizeChannelName('  Ops Lounge! ', 'voice'), 'Ops Lounge');
  assert.equal(normalizeChannelName('  ZFS Guides & Help! ', 'forum'), 'zfs-guides-help');
  assert.equal(normalizeChannelName('  Docker Stacks ', 'text'), 'docker-stacks');
});

test('normalizeCategoryName preserves readable labels and strips unsafe chars', () => {
  assert.equal(normalizeCategoryName('  Homelab Core & Ops!  '), 'Homelab Core & Ops');
  assert.equal(normalizeCategoryName('Storage / ZFS-Backups'), 'Storage / ZFS-Backups');
  assert.equal(normalizeCategoryName('   '), '');
});

test('groupChannelsByCategory groups mixed text, forum, and voice channels inside categories and falls back orphaned ones', () => {
  const categories = [
    { id: 'cat2', serverId: 's1', name: 'Storage & Stacks', position: 1, isPrivate: false, roleOverrides: [], createdAt: 200 },
    { id: 'cat1', serverId: 's1', name: 'Homelab Core', position: 0, isPrivate: false, roleOverrides: [], createdAt: 100 },
  ];
  const channels = [
    { id: 'c_voice', serverId: 's1', categoryId: 'cat1', name: 'Ops Lounge', type: 'voice' as const, topic: '', position: 2, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 3 },
    { id: 'c_text', serverId: 's1', categoryId: 'cat1', name: 'general', type: 'text' as const, topic: '', position: 0, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 1 },
    { id: 'c_forum', serverId: 's1', categoryId: 'cat1', name: 'homelab-guides', type: 'forum' as const, topic: '', position: 1, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 2 },
    { id: 'c_orphan', serverId: 's1', categoryId: 'missing_cat', name: 'announcements', type: 'text' as const, topic: '', position: 0, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 4 },
    { id: 'c_uncat', serverId: 's1', categoryId: null, name: 'welcome', type: 'text' as const, topic: '', position: 1, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 5 },
    { id: 'c_storage_v', serverId: 's1', categoryId: 'cat2', name: 'Standup Audio', type: 'voice' as const, topic: '', position: 0, autoDeleteMinutes: null, isPrivate: false, roleOverrides: [], createdAt: 6 },
  ];

  const grouped = groupChannelsByCategory(categories, channels);
  assert.deepEqual(
    grouped.uncategorized.map((c) => c.id),
    ['c_orphan', 'c_uncat']
  );
  assert.deepEqual(
    grouped.sections.map((s) => s.category.id),
    ['cat1', 'cat2']
  );
  assert.deepEqual(
    grouped.sections[0].channels.map((c) => `${c.type}:${c.id}`),
    ['text:c_text', 'forum:c_forum', 'voice:c_voice']
  );
  assert.deepEqual(
    grouped.sections[1].channels.map((c) => `${c.type}:${c.id}`),
    ['voice:c_storage_v']
  );
});

test('normalizeForumTags deduplicates, cleans, and caps tags at 5', () => {
  assert.deepEqual(
    normalizeForumTags(['ZFS', 'zfs', '  Docker Compose! ', 'Guide', 'Backup', 'Network', 'ExtraTag']),
    ['ZFS', 'Docker Compose', 'Guide', 'Backup', 'Network']
  );
  assert.deepEqual(normalizeForumTags(null), []);
});

test('sortForumThreads pins first then sorts by lastActivityAt descending', () => {
  const sorted = sortForumThreads([
    { id: 't1', pinned: false, lastActivityAt: 500, createdAt: 100 },
    { id: 't2', pinned: true, lastActivityAt: 200, createdAt: 150 },
    { id: 't3', pinned: false, lastActivityAt: 900, createdAt: 200 },
    { id: 't4', pinned: true, lastActivityAt: 400, createdAt: 300 },
  ]);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['t4', 't2', 't3', 't1']
  );
});
