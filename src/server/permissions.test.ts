import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  CUSTOM_ICON_MAX_BYTES,
  CUSTOM_REACTION_MAX_BYTES,
  canAccessAdminConsole,
  canCreateAccounts,
  canCreateServer,
  classifyReactionMediaKind,
  hasPermission,
  isMemberTimedOut,
  isValidGlobalRole,
  normalizeOptionalEmail,
  normalizeReactionName,
  resolveEffectivePermissions,
  resolveSafeChildPath,
  validateNasDirectoryPath,
} from './permissions';

test('normalizeOptionalEmail allows blank email, normalizes valid email, and rejects invalid format', () => {
  assert.deepEqual(normalizeOptionalEmail(''), { valid: true, email: null });
  assert.deepEqual(normalizeOptionalEmail('   '), { valid: true, email: null });
  assert.deepEqual(normalizeOptionalEmail(undefined), { valid: true, email: null });
  assert.deepEqual(normalizeOptionalEmail(' Admin@HomeLab.Local '), {
    valid: true,
    email: 'admin@homelab.local',
  });
  const bad = normalizeOptionalEmail('not-an-email');
  assert.equal(bad.valid, false);
  assert.equal(bad.email, null);
});

test('global role capabilities: admin & user_plus can create servers; only admin creates accounts or accesses admin console', () => {
  assert.equal(isValidGlobalRole('admin'), true);
  assert.equal(isValidGlobalRole('user_plus'), true);
  assert.equal(isValidGlobalRole('user'), true);
  assert.equal(isValidGlobalRole('superadmin'), false);
  assert.equal(isValidGlobalRole(''), false);

  assert.equal(canCreateServer('admin'), true);
  assert.equal(canCreateServer('user_plus'), true);
  assert.equal(canCreateServer('user'), false);

  assert.equal(canCreateAccounts('admin'), true);
  assert.equal(canCreateAccounts('user_plus'), false);
  assert.equal(canCreateAccounts('user'), false);

  assert.equal(canAccessAdminConsole('admin'), true);
  assert.equal(canAccessAdminConsole('user_plus'), false);
  assert.equal(canAccessAdminConsole('user'), false);
});

test('user_plus receives full permissions inside servers they own but respects role flags inside other servers', () => {
  const limited = {
    createInvites: false,
    manageChannels: false,
    manageServer: false,
    manageRoles: false,
    viewAuditLog: false,
    sendMessages: true,
    uploadAttachments: false,
    addReactions: true,
    manageCustomReactions: false,
    pinMessages: false,
    mentionEveryone: false,
    deleteMessages: false,
    kickMembers: false,
    timeoutMembers: false,
  };

  assert.equal(hasPermission('user_plus', true, limited, 'manageServer'), true);
  assert.equal(hasPermission('user_plus', true, limited, 'manageRoles'), true);
  assert.equal(hasPermission('user_plus', false, limited, 'manageServer'), false);
  assert.equal(hasPermission('user_plus', false, limited, 'manageRoles'), false);
  assert.equal(hasPermission('user_plus', false, limited, 'sendMessages'), true);
});

test('hasPermission and resolveEffectivePermissions enforce all 14 server role flags while granting admins and owners full control', () => {
  const readOnly = {
    createInvites: false,
    manageChannels: false,
    manageServer: false,
    manageRoles: false,
    viewAuditLog: false,
    sendMessages: false,
    uploadAttachments: false,
    addReactions: true,
    manageCustomReactions: false,
    pinMessages: false,
    mentionEveryone: false,
    deleteMessages: false,
    kickMembers: false,
    timeoutMembers: false,
  };

  assert.equal(hasPermission('user', false, readOnly, 'sendMessages'), false);
  assert.equal(hasPermission('user', false, readOnly, 'addReactions'), true);
  assert.equal(hasPermission('user', false, readOnly, 'manageRoles'), false);
  assert.equal(hasPermission('user', false, readOnly, 'manageServer'), false);
  assert.equal(hasPermission('user', false, readOnly, 'pinMessages'), false);
  assert.equal(hasPermission('user', false, readOnly, 'timeoutMembers'), false);
  assert.equal(hasPermission('user', false, readOnly, 'viewAuditLog'), false);
  assert.equal(hasPermission('user', false, readOnly, 'manageCustomReactions'), false);
  assert.equal(hasPermission('user', false, readOnly, 'createInvites'), false);
  assert.equal(hasPermission('user', false, readOnly, 'mentionEveryone'), false);

  const moderator = resolveEffectivePermissions('user', false, {
    ...readOnly,
    sendMessages: true,
    pinMessages: true,
    timeoutMembers: true,
    viewAuditLog: true,
    manageCustomReactions: true,
  });
  assert.equal(moderator.pinMessages, true);
  assert.equal(moderator.timeoutMembers, true);
  assert.equal(moderator.viewAuditLog, true);
  assert.equal(moderator.manageCustomReactions, true);
  assert.equal(moderator.manageServer, false);
  assert.equal(moderator.kickMembers, false);

  assert.equal(hasPermission('admin', false, readOnly, 'manageRoles'), true);
  assert.equal(hasPermission('admin', false, readOnly, 'manageServer'), true);
  assert.equal(hasPermission('user', true, readOnly, 'manageChannels'), true);
  assert.equal(hasPermission('user', true, readOnly, 'timeoutMembers'), true);
});

test('isMemberTimedOut detects active vs expired or unset timeouts', () => {
  const now = 1_700_000_000_000;
  assert.equal(isMemberTimedOut(null, now), false);
  assert.equal(isMemberTimedOut(undefined, now), false);
  assert.equal(isMemberTimedOut(now - 1000, now), false);
  assert.equal(isMemberTimedOut(now, now), false);
  assert.equal(isMemberTimedOut(now + 60_000, now), true);
});

test('classifyReactionMediaKind classifies images, GIFs, and videos up to 100 MB and rejects unsafe MIME types', () => {
  assert.equal(CUSTOM_REACTION_MAX_BYTES, 100 * 1024 * 1024);
  assert.equal(CUSTOM_ICON_MAX_BYTES, 10 * 1024 * 1024);

  assert.equal(classifyReactionMediaKind('image/png'), 'image');
  assert.equal(classifyReactionMediaKind('image/webp'), 'image');
  assert.equal(classifyReactionMediaKind('image/jpeg'), 'image');
  assert.equal(classifyReactionMediaKind('image/gif'), 'gif');
  assert.equal(classifyReactionMediaKind('image/apng'), 'gif');
  assert.equal(classifyReactionMediaKind('video/mp4'), 'video');
  assert.equal(classifyReactionMediaKind('video/webm; codecs=vp9'), 'video');
  assert.equal(classifyReactionMediaKind('video/quicktime'), 'video');

  assert.equal(classifyReactionMediaKind('image/svg+xml'), null);
  assert.equal(classifyReactionMediaKind('application/pdf'), null);
  assert.equal(classifyReactionMediaKind('text/html'), null);
});

test('normalizeReactionName sanitizes custom reaction shortcodes', () => {
  assert.equal(normalizeReactionName('  Party Parrot! '), 'party_parrot');
  assert.equal(normalizeReactionName('___ZFS-Pool 99___'), 'zfs-pool_99');
  assert.equal(normalizeReactionName('a'.repeat(50)).length, 28);
});

test('resolveSafeChildPath confines files to NAS base directory and blocks path traversal', () => {
  const base = '/tmp/relaynas-test/attachments';
  const safe = resolveSafeChildPath(base, 'att_12345.gz');
  assert.equal(safe, path.resolve(base, 'att_12345.gz'));

  assert.throws(() => {
    resolveSafeChildPath(base, '../../etc/passwd');
  }, /Path traversal rejected/);
});

test('validateNasDirectoryPath allows ZFS dataset paths and blocks system roots', () => {
  assert.equal(validateNasDirectoryPath('/mnt/big/big/TruenasApps/ComDC/data/attachments').valid, true);
  assert.equal(validateNasDirectoryPath('/mnt/tank/relaynas/attachments').valid, true);
  assert.equal(validateNasDirectoryPath('./data/attachments').valid, true);
  assert.equal(validateNasDirectoryPath('/etc/relaynas').valid, false);
  assert.equal(validateNasDirectoryPath('/mnt/tank/../etc').valid, false);
});

test('mergeRolePermissions unions all assigned roles and grants full admin when administrator is enabled', async () => {
  const { mergeRolePermissions } = await import('./permissions');
  const modRole = { kickMembers: true, banMembers: true, muteMembers: true, sendMessages: true };
  const pollRole = { createPolls: true, pinMessages: true, shareScreen: true, sendMessages: true };
  const merged = mergeRolePermissions([modRole, pollRole]);
  assert.equal(hasPermission('user', false, merged, 'banMembers'), true);
  assert.equal(hasPermission('user', false, merged, 'pinMessages'), true);
  assert.equal(hasPermission('user', false, merged, 'muteMembers'), true);
  assert.equal(hasPermission('user', false, merged, 'manageServer'), false);

  const withAdmin = mergeRolePermissions([modRole, { administrator: true }]);
  assert.equal(hasPermission('user', false, withAdmin, 'manageServer'), true);
  assert.equal(hasPermission('user', false, withAdmin, 'manageBot'), true);
  assert.equal(hasPermission('user', false, withAdmin, 'moveMembers'), true);
});

test('role hierarchy enforces strict outranking for role management and member moderation', async () => {
  const {
    getHighestRolePosition,
    canActorManageRolePosition,
    canActorModerateMember,
    computeReorderedRolePositions,
  } = await import('./permissions');

  const roles = [
    { id: 'r_admin', position: 40 },
    { id: 'r_mod', position: 30 },
    { id: 'r_vip', position: 20 },
    { id: 'r_member', position: 10 },
  ];

  assert.equal(getHighestRolePosition(roles, []), -Infinity);
  assert.equal(getHighestRolePosition(roles, ['r_member', 'r_mod']), 30);

  const modActor = { globalRole: 'user' as const, isServerOwner: false, highestRolePosition: 30 };
  const ownerActor = { globalRole: 'user_plus' as const, isServerOwner: true, highestRolePosition: -Infinity };
  const equalModTarget = { globalRole: 'user' as const, isServerOwner: false, highestRolePosition: 30 };
  const higherTarget = { globalRole: 'user' as const, isServerOwner: false, highestRolePosition: 40 };
  const lowerTarget = { globalRole: 'user' as const, isServerOwner: false, highestRolePosition: 20 };
  const noRoleTarget = { globalRole: 'user' as const, isServerOwner: false, highestRolePosition: -Infinity };

  // Role position management
  assert.equal(canActorManageRolePosition(modActor, 20), true);
  assert.equal(canActorManageRolePosition(modActor, 30), false);
  assert.equal(canActorManageRolePosition(modActor, 40), false);
  assert.equal(canActorManageRolePosition(ownerActor, 40), true);

  // Member moderation hierarchy
  assert.equal(canActorModerateMember(modActor, lowerTarget), true);
  assert.equal(canActorModerateMember(modActor, noRoleTarget), true);
  assert.equal(canActorModerateMember(modActor, equalModTarget), false);
  assert.equal(canActorModerateMember(modActor, higherTarget), false);
  assert.equal(canActorModerateMember(modActor, ownerActor), false);
  assert.equal(canActorModerateMember(ownerActor, higherTarget), true);

  // Reorder computation drops foreign IDs, dedupes, preserves omitted roles at bottom, assigns descending positions
  const reordered = computeReorderedRolePositions(roles, ['r_vip', 'foreign_role', 'r_admin', 'r_vip']);
  assert.deepEqual(reordered, [
    { id: 'r_vip', position: 40 },
    { id: 'r_admin', position: 30 },
    { id: 'r_mod', position: 20 },
    { id: 'r_member', position: 10 },
  ]);
});



