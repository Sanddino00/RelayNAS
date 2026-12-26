import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BOT_AUTOMOD,
  buildReactionRolePanelMarkdown,
  evaluateAutoModMessage,
  evaluateCommandRoleLock,
  findBlockedWordMatch,
  formatBotTemplate,
  normalizeBlockedWords,
  normalizeCommandUsername,
  parseBotCommand,
  resolveReactionRoleTransition,
  sanitizeAutoModConfig,
  sanitizeCommandRoleLocks,
  sanitizeCustomCommands,
} from './botEngine';
import {
  decryptSeedMessageAesGcm,
  encryptSeedMessageAesGcm,
  generateRoomKeyBase64,
  unwrapRoomKeyWithInviteSecret,
  wrapRoomKeyWithInviteSecret,
} from '../server/cryptoServer';

test('parseBotCommand parses prefix commands and ignores plain messages', () => {
  assert.deepEqual(parseBotCommand('!warn @alice spamming links', '!'), {
    name: 'warn',
    args: ['@alice', 'spamming', 'links'],
    rawArgs: '@alice spamming links',
  });
  assert.deepEqual(parseBotCommand('/HELP', '/'), {
    name: 'help',
    args: [],
    rawArgs: '',
  });
  assert.equal(parseBotCommand('hello world', '!'), null);
  assert.equal(parseBotCommand('! spaced', '!'), null);
  assert.equal(parseBotCommand('!!invalid', '!'), null);
  assert.equal(normalizeCommandUsername('@Alice_1'), 'alice_1');
});

test('blocked words matching respects token boundaries for single words and substring for phrases', () => {
  const words = normalizeBlockedWords('spam, bad phrase, scam\nSPAM');
  assert.deepEqual(words, ['spam', 'bad phrase', 'scam']);
  assert.equal(findBlockedWordMatch('This is pure SPAM!', words), 'spam');
  assert.equal(findBlockedWordMatch('antispam filter works', words), null);
  assert.equal(findBlockedWordMatch('watch out for a bad phrase here', words), 'bad phrase');
});

test('evaluateAutoModMessage triggers blocked words, links, mentions, caps, and spam rules', () => {
  const cfg = {
    ...DEFAULT_BOT_AUTOMOD,
    enabled: true,
    blockedWords: ['forbidden'],
    blockLinks: true,
    maxMentions: 2,
    capsFilterEnabled: true,
    capsThresholdPercent: 75,
    spamEnabled: true,
    spamMaxMessages: 3,
    spamWindowSeconds: 10,
  };

  assert.equal(evaluateAutoModMessage('Normal friendly message', cfg, [], 10_000).triggered, false);

  const wordHit = evaluateAutoModMessage('This has a forbidden token', cfg, [], 10_000);
  assert.equal(wordHit.triggered, true);
  assert.equal(wordHit.rule, 'blocked_word');

  const linkHit = evaluateAutoModMessage('Check https://example.com right now', cfg, [], 10_000);
  assert.equal(linkHit.triggered, true);
  assert.equal(linkHit.rule, 'links');

  const mentionHit = evaluateAutoModMessage('Hi @a @b @c please look', cfg, [], 10_000);
  assert.equal(mentionHit.triggered, true);
  assert.equal(mentionHit.rule, 'mentions');

  const capsHit = evaluateAutoModMessage('STOP SHOUTING IN THIS CHANNEL NOW', cfg, [], 10_000);
  assert.equal(capsHit.triggered, true);
  assert.equal(capsHit.rule, 'caps');

  // Short uppercase acronym (< 10 letters) should not trip caps filter
  assert.equal(evaluateAutoModMessage('OK LOL', cfg, [], 10_000).triggered, false);

  const spamHit = evaluateAutoModMessage('msg 4', cfg, [7000, 8000, 9000], 10_000);
  assert.equal(spamHit.triggered, true);
  assert.equal(spamHit.rule, 'spam');

  // Old timestamps outside 10s window do not trigger spam
  assert.equal(evaluateAutoModMessage('msg 4', cfg, [100, 200, 300], 20_000).triggered, false);
});

test('resolveReactionRoleTransition handles multiple and single-choice reaction panels', () => {
  const multiAdd = resolveReactionRoleTransition({
    mode: 'multiple',
    currentRoleIds: ['role_member', 'role_dev'],
    targetRoleId: 'role_gamer',
    panelRoleIds: ['role_dev', 'role_gamer'],
    isAdding: true,
  });
  assert.deepEqual(multiAdd.nextRoleIds.sort(), ['role_dev', 'role_gamer', 'role_member']);
  assert.deepEqual(multiAdd.addedRoleIds, ['role_gamer']);
  assert.deepEqual(multiAdd.removedRoleIds, []);

  const singleSwap = resolveReactionRoleTransition({
    mode: 'single',
    currentRoleIds: ['role_member', 'role_dev'],
    targetRoleId: 'role_gamer',
    panelRoleIds: ['role_dev', 'role_gamer'],
    isAdding: true,
  });
  assert.deepEqual(singleSwap.nextRoleIds.sort(), ['role_gamer', 'role_member']);
  assert.deepEqual(singleSwap.addedRoleIds, ['role_gamer']);
  assert.deepEqual(singleSwap.removedRoleIds, ['role_dev']);

  const remove = resolveReactionRoleTransition({
    mode: 'multiple',
    currentRoleIds: ['role_member', 'role_gamer'],
    targetRoleId: 'role_gamer',
    panelRoleIds: ['role_dev', 'role_gamer'],
    isAdding: false,
  });
  assert.deepEqual(remove.nextRoleIds, ['role_member']);
  assert.deepEqual(remove.removedRoleIds, ['role_gamer']);
});

test('formatBotTemplate and buildReactionRolePanelMarkdown format cleanly', () => {
  const welcome = formatBotTemplate('Welcome {user} to {server}! Member #{memberCount}.', {
    user: 'Alice',
    server: 'Homelab',
    memberCount: 7,
  });
  assert.equal(welcome, 'Welcome Alice to Homelab! Member #7.');

  const md = buildReactionRolePanelMarkdown({
    title: 'Pick Your Roles',
    description: 'React to unlock channel pings.',
    mode: 'single',
    items: [
      { emoji: '🎮', roleName: 'Gamer', label: 'Game nights' },
      { emoji: '💻', roleName: 'Developer' },
    ],
  });
  assert.ok(md.includes('## Pick Your Roles'));
  assert.ok(md.includes('- 🎮  **Gamer** — Game nights'));
  assert.ok(md.includes('swaps your role'));
});

test('sanitizeCustomCommands and sanitizeAutoModConfig clamp and clean untrusted input', () => {
  const cmds = sanitizeCustomCommands([
    { trigger: '!Rules!!', response: 'Be respectful.', description: 'Server rules' },
    { trigger: 'rules', response: 'Duplicate ignored' },
    { trigger: 'empty', response: '   ' },
  ]);
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].trigger, 'rules');

  const cfg = sanitizeAutoModConfig({
    enabled: true,
    capsThresholdPercent: 12,
    timeoutMinutes: 99999,
    action: 'invalid',
  });
  assert.equal(cfg.capsThresholdPercent, 50);
  assert.equal(cfg.timeoutMinutes, 1440);
  assert.equal(cfg.action, 'warn');
});

test('server-side room key wrap/unwrap and AES-GCM encrypt/decrypt round-trip', () => {
  const { keyBase64, fingerprint } = generateRoomKeyBase64();
  const wrapped = wrapRoomKeyWithInviteSecret(keyBase64, 'INVITE123', 'srv_test_1');
  const unwrapped = unwrapRoomKeyWithInviteSecret(wrapped, 'INVITE123', 'srv_test_1');
  assert.equal(unwrapped.keyBase64, keyBase64);
  assert.equal(unwrapped.fingerprint, fingerprint);

  const enc = encryptSeedMessageAesGcm('## Welcome from RelayBot!', unwrapped.keyBase64);
  const dec = decryptSeedMessageAesGcm(enc.ciphertext, enc.iv, unwrapped.keyBase64);
  assert.equal(dec, '## Welcome from RelayBot!');
});

test('evaluateCommandRoleLock enforces required roles, bypasses for owners/admins, and ignores deleted roles', () => {
  const serverRoles = new Set(['role_gamer', 'role_vip']);

  // Unlocked command allows everyone
  assert.equal(
    evaluateCommandRoleLock({
      requiredRoleIds: [],
      memberRoleIds: [],
      isServerOwner: false,
      isGlobalAdmin: false,
      existingServerRoleIds: serverRoles,
    }).allowed,
    true
  );

  // Locked command blocks member without required role
  const denied = evaluateCommandRoleLock({
    requiredRoleIds: ['role_gamer'],
    memberRoleIds: ['role_member'],
    isServerOwner: false,
    isGlobalAdmin: false,
    existingServerRoleIds: serverRoles,
  });
  assert.equal(denied.allowed, false);
  assert.deepEqual(denied.effectiveRequiredRoleIds, ['role_gamer']);

  // Member with matching role is allowed
  assert.equal(
    evaluateCommandRoleLock({
      requiredRoleIds: ['role_gamer', 'role_vip'],
      memberRoleIds: ['role_member', 'role_vip'],
      isServerOwner: false,
      isGlobalAdmin: false,
      existingServerRoleIds: serverRoles,
    }).allowed,
    true
  );

  // Owner and global admin always bypass locks
  assert.equal(
    evaluateCommandRoleLock({
      requiredRoleIds: ['role_gamer'],
      memberRoleIds: [],
      isServerOwner: true,
      isGlobalAdmin: false,
      existingServerRoleIds: serverRoles,
    }).allowed,
    true
  );
  assert.equal(
    evaluateCommandRoleLock({
      requiredRoleIds: ['role_gamer'],
      memberRoleIds: [],
      isServerOwner: false,
      isGlobalAdmin: true,
      existingServerRoleIds: serverRoles,
    }).allowed,
    true
  );

  // Deleted role IDs are ignored safely so commands don't brick
  const stale = evaluateCommandRoleLock({
    requiredRoleIds: ['role_deleted'],
    memberRoleIds: [],
    isServerOwner: false,
    isGlobalAdmin: false,
    existingServerRoleIds: serverRoles,
  });
  assert.equal(stale.allowed, true);
  assert.deepEqual(stale.effectiveRequiredRoleIds, []);
});

test('sanitizeCommandRoleLocks and sanitizeCustomCommands filter unknown commands and cross-server roles', () => {
  const allowed = new Set(['role_gamer', 'role_mod']);
  const locks = sanitizeCommandRoleLocks(
    {
      SERVERINFO: ['role_gamer', 'role_other_server', 'role_gamer'],
      notacommand: ['role_mod'],
      roles: ['role_other_server'],
    },
    allowed
  );
  assert.deepEqual(locks, { serverinfo: ['role_gamer'] });

  const custom = sanitizeCustomCommands(
    [
      {
        trigger: 'vip',
        response: 'Welcome VIP!',
        description: 'VIP perk',
        requiredRoleIds: ['role_gamer', 'role_foreign'],
      },
    ],
    allowed
  );
  assert.equal(custom.length, 1);
  assert.deepEqual(custom[0].requiredRoleIds, ['role_gamer']);
});
