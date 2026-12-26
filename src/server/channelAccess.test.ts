import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MEMBER_PERMISSIONS } from '../shared/types';
import {
  evaluateInviteStatus,
  normalizeCustomStatus,
  normalizePresenceStatus,
  normalizeReorderPayload,
  resolveChannelAccess,
  sanitizeRoleOverrides,
} from './channelAccess';

test('resolveChannelAccess enforces private channels, read-only overrides, and admin bypass', () => {
  // Private channel hidden from normal role without allowView
  const hidden = resolveChannelAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_member',
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: true,
    roleOverrides: [{ roleId: 'role_mod', allowView: true, allowSend: true }],
  });
  assert.deepEqual(hidden, { canView: false, canSend: false });

  // Private channel visible to allowed role
  const allowed = resolveChannelAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_mod',
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: true,
    roleOverrides: [{ roleId: 'role_mod', allowView: true, allowSend: false }],
  });
  assert.deepEqual(allowed, { canView: true, canSend: false });

  // Public read-only announcement channel
  const readOnly = resolveChannelAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_member',
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: false,
    roleOverrides: [{ roleId: 'role_member', allowView: null, allowSend: false }],
  });
  assert.deepEqual(readOnly, { canView: true, canSend: false });

  // Admin always has full access
  const adminAccess = resolveChannelAccess({
    globalRole: 'admin',
    isServerOwner: false,
    roleId: 'role_member',
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: true,
    roleOverrides: [],
  });
  assert.deepEqual(adminAccess, { canView: true, canSend: true });
});

test('sanitizeRoleOverrides strips unknown roles and empty overrides', () => {
  const valid = new Set(['r1', 'r2']);
  const cleaned = sanitizeRoleOverrides(
    [
      { roleId: 'r1', allowView: true, allowSend: false },
      { roleId: 'r2', allowView: null, allowSend: null },
      { roleId: 'rogue', allowView: true },
    ],
    valid
  );
  assert.deepEqual(cleaned, [{ roleId: 'r1', allowView: true, allowSend: false }]);
});

test('evaluateInviteStatus rejects expired and maxed-out invite links', () => {
  const now = 1_700_000_000_000;
  assert.equal(evaluateInviteStatus({ uses: 0, maxUses: 5, expiresAt: now + 60_000 }, now).usable, true);
  assert.equal(evaluateInviteStatus({ uses: 5, maxUses: 5, expiresAt: null }, now).usable, false);
  assert.equal(evaluateInviteStatus({ uses: 1, maxUses: null, expiresAt: now - 1 }, now).usable, false);
  assert.equal(evaluateInviteStatus({ uses: 10, maxUses: null, expiresAt: null }, now).usable, true);
});

test('normalizePresenceStatus and normalizeCustomStatus sanitize user presence', () => {
  assert.equal(normalizePresenceStatus('dnd'), 'dnd');
  assert.equal(normalizePresenceStatus('weird'), 'online');
  assert.equal(normalizeCustomStatus('  Scrubbing\nZFS pool  '), 'Scrubbing ZFS pool');
});

test('normalizeReorderPayload drops foreign IDs and assigns sequential positions', () => {
  const validCats = new Set(['cat1', 'cat2']);
  const validChs = new Set(['ch1', 'ch2']);
  const result = normalizeReorderPayload(
    [{ id: 'cat2' }, { id: 'foreign' }, { id: 'cat1' }],
    [
      { id: 'ch2', categoryId: 'cat2' },
      { id: 'ch1', categoryId: 'missing_cat' },
      { id: 'rogue_ch', categoryId: 'cat1' },
    ],
    validCats,
    validChs
  );
  assert.deepEqual(result.categories, [
    { id: 'cat2', position: 0 },
    { id: 'cat1', position: 1 },
  ]);
  assert.deepEqual(result.channels, [
    { id: 'ch2', categoryId: 'cat2', position: 0 },
    { id: 'ch1', categoryId: null, position: 1 },
  ]);
});

test('resolveChannelAccess enforces private category hiding and multi-role memberRoleIds access', async () => {
  const { resolveCategoryAccess } = await import('./channelAccess');

  // Private category hides category and its channels from unauthorized members
  const hiddenCat = resolveCategoryAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_member',
    memberRoleIds: ['role_member'],
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: true,
    roleOverrides: [{ roleId: 'role_staff', allowView: true, allowSend: true }],
  });
  assert.deepEqual(hiddenCat, { canView: false, canSend: false });

  const hiddenChild = resolveChannelAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_member',
    memberRoleIds: ['role_member'],
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: false,
    roleOverrides: [],
    categoryIsPrivate: true,
    categoryRoleOverrides: [{ roleId: 'role_staff', allowView: true, allowSend: true }],
  });
  assert.deepEqual(hiddenChild, { canView: false, canSend: false });

  // Member who holds role_staff as an EXTRA/reaction role CAN see the private category and child channels
  const allowedChild = resolveChannelAccess({
    globalRole: 'user',
    isServerOwner: false,
    roleId: 'role_member',
    memberRoleIds: ['role_member', 'role_staff'],
    basePermissions: DEFAULT_MEMBER_PERMISSIONS,
    isPrivate: false,
    roleOverrides: [],
    categoryIsPrivate: true,
    categoryRoleOverrides: [{ roleId: 'role_staff', allowView: true, allowSend: false }],
  });
  assert.deepEqual(allowedChild, { canView: true, canSend: false });
});

