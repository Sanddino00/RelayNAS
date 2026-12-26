import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMentionSuggestion,
  buildMentionSuggestions,
  detectActiveMentionQuery,
  slugifyRoleMention,
} from './mentions';

const SAMPLE_MEMBERS = [
  {
    userId: 'u1',
    username: 'admin',
    displayName: 'NAS Admin',
    avatarColor: '#0095D5',
    iconId: null,
    roleName: 'Admin',
    online: true,
    presenceStatus: 'online' as const,
  },
  {
    userId: 'u2',
    username: 'maya',
    displayName: 'Maya Lin',
    avatarColor: '#16A34A',
    iconId: null,
    roleName: 'NAS Operator',
    online: false,
    presenceStatus: 'idle' as const,
  },
  {
    userId: 'u3',
    username: 'devon',
    displayName: 'Devon Park',
    avatarColor: '#6366F1',
    iconId: null,
    roleName: 'Moderator',
    online: true,
    presenceStatus: 'dnd' as const,
  },
];

const SAMPLE_ROLES = [
  { id: 'r1', name: 'Admin', color: '#0095D5', iconId: null },
  { id: 'r2', name: 'Moderator', color: '#8B5CF6', iconId: null },
  { id: 'r3', name: 'NAS Operator', color: '#10B981', iconId: null },
  { id: 'r4', name: 'Member', color: '#94A3B8', iconId: null },
];

test('slugifyRoleMention converts spaces to hyphens and strips unsafe characters', () => {
  assert.equal(slugifyRoleMention('NAS Operator'), 'NAS-Operator');
  assert.equal(slugifyRoleMention('  Moderator  '), 'Moderator');
  assert.equal(slugifyRoleMention('Ops & Backup!'), 'Ops-Backup');
});

test('detectActiveMentionQuery finds active @ triggers and ignores email addresses', () => {
  assert.deepEqual(detectActiveMentionQuery('@', 1), { start: 0, end: 1, query: '' });
  assert.deepEqual(detectActiveMentionQuery('Ping @may', 9), { start: 5, end: 9, query: 'may' });
  assert.deepEqual(detectActiveMentionQuery('Check (@NAS-Op', 14), {
    start: 7,
    end: 14,
    query: 'NAS-Op',
  });
  // Email address should NOT trigger mention menu
  assert.equal(detectActiveMentionQuery('admin@homelab.local', 12), null);
  // Completed mention followed by space should NOT trigger mention menu
  assert.equal(detectActiveMentionQuery('Ping @maya please', 17), null);
});

test('buildMentionSuggestions returns broadcast, roles, and people on bare @ and filters accurately on query', () => {
  const all = buildMentionSuggestions({
    query: '',
    members: SAMPLE_MEMBERS,
    roles: SAMPLE_ROLES,
    includeEveryone: true,
  });
  assert.ok(all.some((s) => s.kind === 'everyone' && s.handle === 'everyone'));
  assert.ok(all.some((s) => s.kind === 'role' && s.handle === 'NAS-Operator'));
  assert.ok(all.some((s) => s.kind === 'person' && s.handle === 'maya'));

  const nasFiltered = buildMentionSuggestions({
    query: 'nas',
    members: SAMPLE_MEMBERS,
    roles: SAMPLE_ROLES,
    includeEveryone: true,
  });
  assert.equal(nasFiltered.length, 2);
  assert.equal(nasFiltered[0].kind, 'role');
  assert.equal(nasFiltered[0].handle, 'NAS-Operator');
  assert.equal(nasFiltered[1].kind, 'person');
  assert.equal(nasFiltered[1].handle, 'admin');

  const noBroadcast = buildMentionSuggestions({
    query: 'ev',
    members: SAMPLE_MEMBERS,
    roles: SAMPLE_ROLES,
    includeEveryone: false,
  });
  assert.equal(
    noBroadcast.some((s) => s.handle === 'everyone'),
    false
  );
});

test('applyMentionSuggestion replaces the active query span and advances caret cleanly', () => {
  const text = 'Hey @nas check tank01';
  const match = detectActiveMentionQuery(text, 8);
  assert.ok(match);
  const applied = applyMentionSuggestion(text, match, 'NAS-Operator');
  assert.equal(applied.text, 'Hey @NAS-Operator check tank01');
  assert.equal(applied.caretPos, 'Hey @NAS-Operator'.length);

  const atEnd = applyMentionSuggestion('Ping @m', { start: 5, end: 7, query: 'm' }, 'maya');
  assert.equal(atEnd.text, 'Ping @maya ');
  assert.equal(atEnd.caretPos, 'Ping @maya '.length);
});
