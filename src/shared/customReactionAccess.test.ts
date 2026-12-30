import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCustomReactionId,
  canUserAccessCustomReaction,
  canUserUseCustomReactionInContext,
  filterAccessibleCustomReactions,
  canUserUploadCustomReaction,
} from './customReactionAccess';

test('extractCustomReactionId parses custom reaction tokens cleanly', () => {
  assert.equal(extractCustomReactionId('custom:cr_abc123'), 'cr_abc123');
  assert.equal(extractCustomReactionId('🔥'), null);
  assert.equal(extractCustomReactionId('custom:'), null);
  assert.equal(extractCustomReactionId(''), null);
});

test('non-admin user not in any server cannot access or use server custom reactions globally or in DMs', () => {
  const emptyServers = new Set<string>();

  // Server-scoped reaction must be blocked everywhere for non-members
  assert.equal(
    canUserAccessCustomReaction({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: emptyServers,
    }),
    false
  );
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: emptyServers,
      targetScope: 'dm',
    }),
    false
  );
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: emptyServers,
      targetScope: 'channel',
      targetServerId: 'srv_beta',
    }),
    false
  );

  // Global reactions (serverId === null) remain usable
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: null,
      userGlobalRole: 'user',
      memberServerIds: emptyServers,
      targetScope: 'dm',
    }),
    true
  );
});

test('non-admin server member can use own server reactions in that server and DMs, but never another server', () => {
  const memberOfAlpha = new Set<string>(['srv_alpha']);

  // Can use Alpha reaction in Alpha channel and in DMs
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: memberOfAlpha,
      targetScope: 'channel',
      targetServerId: 'srv_alpha',
    }),
    true
  );
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: memberOfAlpha,
      targetScope: 'dm',
    }),
    true
  );

  // Cannot use Beta reaction in DMs or Alpha
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_beta',
      userGlobalRole: 'user',
      memberServerIds: memberOfAlpha,
      targetScope: 'dm',
    }),
    false
  );
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_beta',
      userGlobalRole: 'user',
      memberServerIds: memberOfAlpha,
      targetScope: 'forum',
      targetServerId: 'srv_alpha',
    }),
    false
  );

  // Even if a member of both Alpha and Beta, Alpha's reaction cannot be used inside Beta channel by non-admin
  const memberOfBoth = new Set<string>(['srv_alpha', 'srv_beta']);
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'user',
      memberServerIds: memberOfBoth,
      targetScope: 'channel',
      targetServerId: 'srv_beta',
    }),
    false
  );
});

test('admin can access and use custom reactions from all servers and upload global reactions', () => {
  const emptyServers = new Set<string>();

  assert.equal(
    canUserAccessCustomReaction({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'admin',
      memberServerIds: emptyServers,
    }),
    true
  );
  assert.equal(
    canUserUseCustomReactionInContext({
      reactionServerId: 'srv_alpha',
      userGlobalRole: 'admin',
      memberServerIds: emptyServers,
      targetScope: 'dm',
    }),
    true
  );
  assert.equal(
    canUserUploadCustomReaction({
      targetServerId: null,
      userGlobalRole: 'admin',
      isServerMember: false,
      isServerOwner: false,
      hasManageCustomReactions: false,
    }),
    true
  );
  assert.equal(
    canUserUploadCustomReaction({
      targetServerId: null,
      userGlobalRole: 'user_plus',
      isServerMember: true,
      isServerOwner: true,
      hasManageCustomReactions: true,
    }),
    false
  );
});

test('filterAccessibleCustomReactions filters DM and server pickers accurately', () => {
  const all = [
    { id: 'r_global', serverId: null },
    { id: 'r_alpha', serverId: 'srv_alpha' },
    { id: 'r_beta', serverId: 'srv_beta' },
  ];

  // Non-member in DMs: only global
  assert.deepEqual(
    filterAccessibleCustomReactions(all, {
      userGlobalRole: 'user',
      memberServerIds: new Set(),
      scope: 'dm',
    }).map((r) => r.id),
    ['r_global']
  );

  // Member of Alpha in DMs: global + Alpha
  assert.deepEqual(
    filterAccessibleCustomReactions(all, {
      userGlobalRole: 'user',
      memberServerIds: new Set(['srv_alpha']),
      scope: 'dm',
    }).map((r) => r.id),
    ['r_global', 'r_alpha']
  );

  // Admin in DMs: all
  assert.deepEqual(
    filterAccessibleCustomReactions(all, {
      userGlobalRole: 'admin',
      memberServerIds: new Set(),
      scope: 'dm',
    }).map((r) => r.id),
    ['r_global', 'r_alpha', 'r_beta']
  );

  // Member of Alpha viewing Alpha server channel: global + Alpha only
  assert.deepEqual(
    filterAccessibleCustomReactions(all, {
      userGlobalRole: 'user',
      memberServerIds: new Set(['srv_alpha']),
      scope: 'server',
      activeServerId: 'srv_alpha',
    }).map((r) => r.id),
    ['r_global', 'r_alpha']
  );

  // Admin viewing Alpha server channel: ALL servers' reactions (Alpha + global + Beta)
  assert.deepEqual(
    filterAccessibleCustomReactions(all, {
      userGlobalRole: 'admin',
      memberServerIds: new Set(),
      scope: 'server',
      activeServerId: 'srv_alpha',
    }).map((r) => r.id),
    ['r_alpha', 'r_global', 'r_beta']
  );
});
