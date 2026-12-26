import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  type EncryptedMessage,
  type ReactionRoleToggleResult,
  type ServerBotConfig,
  type ServerPermissions,
  type UserProfile,
} from '../shared/types';
import {
  evaluateAutoModMessage,
  evaluateCommandRoleLock,
  formatBotTemplate,
  normalizeCommandUsername,
  parseBotCommand,
  resolveReactionRoleTransition,
} from '../shared/botEngine';
import {
  decryptSeedMessageAesGcm,
  encryptSeedMessageAesGcm,
  unwrapRoomKeyWithInviteSecret,
} from './cryptoServer';
import {
  addServerWarning,
  clearUserWarnings,
  deleteAttachmentRecordAndFile,
  ensureServerBot,
  getChannelMessages,
  getMemberAllRoleIds,
  getReactionRolePanelByMessage,
  getReactionRolePanels,
  getServerBotConfig,
  getServerWarnings,
  parseStoredPermissions,
  recordAuditLog,
  syncMemberReactionRoles,
  type DatabaseContext,
} from './db';
import { hasPermission } from './permissions';

type BroadcastFn = (event: Record<string, unknown>, targetUserIds?: Set<string>) => void;

// Cache unwrapped server room keys in memory keyed by serverId + wrapped ciphertext hash
// so bot message encryption/inspection doesn't re-run PBKDF2 on every message.
const unwrappedKeyCache = new Map<string, { keyBase64: string; fingerprint: string }>();

// Sliding window timestamps for per-user Auto-Mod anti-spam checks
const spamTracker = new Map<string, number[]>();

export function getServerRoomKeyForBot(
  db: DatabaseSync,
  serverId: string
): { keyBase64: string; fingerprint: string } | null {
  const srv = db
    .prepare('SELECT id, invite_code, room_key_wrapped FROM servers WHERE id = ?')
    .get(serverId) as { id: string; invite_code: string; room_key_wrapped: string } | undefined;
  if (!srv || !srv.room_key_wrapped || !srv.invite_code) return null;

  const cacheKey = `${srv.id}:${srv.invite_code}:${srv.room_key_wrapped.length}`;
  const cached = unwrappedKeyCache.get(cacheKey);
  if (cached) return cached;

  try {
    const unwrapped = unwrapRoomKeyWithInviteSecret(srv.room_key_wrapped, srv.invite_code, srv.id);
    if (unwrappedKeyCache.size > 100) {
      unwrappedKeyCache.clear();
    }
    unwrappedKeyCache.set(cacheKey, unwrapped);
    return unwrapped;
  } catch {
    return null;
  }
}

export function isPrivilegedRolePermissions(perms: ServerPermissions): boolean {
  return Boolean(perms.administrator);
}

export function postEncryptedBotMessage(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  input: {
    serverId: string;
    channelId: string;
    botUserId: string;
    text: string;
    replyToMessageId?: string | null;
  }
): EncryptedMessage | null {
  const roomKey = getServerRoomKeyForBot(ctx.db, input.serverId);
  if (!roomKey) return null;

  const ch = ctx.db
    .prepare(`SELECT id FROM channels WHERE id = ? AND server_id = ? AND type = 'text'`)
    .get(input.channelId, input.serverId) as { id: string } | undefined;
  if (!ch) return null;

  const encrypted = encryptSeedMessageAesGcm(input.text, roomKey.keyBase64);
  const msgId = `msg_${crypto.randomUUID().slice(0, 14)}`;
  const now = Date.now();

  ctx.db
    .prepare(
      `INSERT INTO messages (
        id, channel_id, server_id, author_id, ciphertext, iv, algorithm, key_fingerprint,
        pinned, reply_to_message_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'AES-256-GCM', ?, 0, ?, ?)`
    )
    .run(
      msgId,
      input.channelId,
      input.serverId,
      input.botUserId,
      encrypted.ciphertext,
      encrypted.iv,
      roomKey.fingerprint,
      input.replyToMessageId || null,
      now
    );

  const messages = getChannelMessages(ctx, input.channelId, 200);
  const created = messages.find((m) => m.id === msgId) || null;
  if (created) {
    broadcastEvent({
      type: 'message:created',
      channelId: input.channelId,
      serverId: input.serverId,
      message: created,
    });
  }
  return created;
}

export function postBotModLog(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  bot: ServerBotConfig,
  text: string
): void {
  if (!bot.enabled || !bot.modLogChannelId) return;
  postEncryptedBotMessage(ctx, broadcastEvent, {
    serverId: bot.serverId,
    channelId: bot.modLogChannelId,
    botUserId: bot.botUserId,
    text,
  });
}

export interface IncomingBotCheckResult {
  blocked: boolean;
  reason?: string;
  plaintext: string | null;
  bot: ServerBotConfig | null;
}

/**
 * Inspects an incoming channel message in memory ONLY when the server has its Bot enabled.
 * Enforces Auto-Moderation before the message is persisted or broadcast.
 */
export function evaluateIncomingMessageForBot(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  input: {
    serverId: string;
    channelId: string;
    user: UserProfile;
    isServerOwner: boolean;
    rolePermissions: ServerPermissions;
    ciphertext: string;
    iv: string;
  }
): IncomingBotCheckResult {
  const bot = getServerBotConfig(ctx.db, input.serverId);
  if (!bot || !bot.enabled) {
    return { blocked: false, plaintext: null, bot: null };
  }

  const roomKey = getServerRoomKeyForBot(ctx.db, input.serverId);
  if (!roomKey) {
    return { blocked: false, plaintext: null, bot };
  }

  let plaintext: string;
  try {
    plaintext = decryptSeedMessageAesGcm(input.ciphertext, input.iv, roomKey.keyBase64);
  } catch {
    return { blocked: false, plaintext: null, bot };
  }

  // Staff (global admin, server owner, or moderators with manageServer/deleteMessages) bypass Auto-Mod
  const isStaffExempt =
    input.user.globalRole === 'admin' ||
    input.isServerOwner ||
    input.rolePermissions.manageServer ||
    input.rolePermissions.deleteMessages;

  if (!isStaffExempt && bot.autoMod.enabled) {
    const trackerKey = `${input.serverId}:${input.user.id}`;
    const now = Date.now();
    const prevTimes = (spamTracker.get(trackerKey) || []).filter(
      (ts) => now - ts <= Math.max(60_000, bot.autoMod.spamWindowSeconds * 1000)
    );

    const evaluation = evaluateAutoModMessage(plaintext, bot.autoMod, prevTimes, now);
    if (evaluation.triggered) {
      let extraNotice = '';
      if (bot.autoMod.action === 'warn' || bot.autoMod.action === 'timeout') {
        const { warningCount } = addServerWarning(ctx.db, {
          serverId: input.serverId,
          userId: input.user.id,
          moderatorId: bot.botUserId,
          reason: evaluation.reason,
          source: 'automod',
        });

        const shouldAutoTimeout =
          bot.autoMod.action === 'timeout' ||
          (bot.autoMod.warnThresholdForTimeout > 0 &&
            warningCount >= bot.autoMod.warnThresholdForTimeout);

        if (shouldAutoTimeout) {
          const mins = Math.max(1, Math.min(1440, bot.autoMod.timeoutMinutes || 5));
          const until = now + mins * 60 * 1000;
          ctx.db
            .prepare(
              'UPDATE server_members SET timed_out_until = ? WHERE server_id = ? AND user_id = ?'
            )
            .run(until, input.serverId, input.user.id);
          broadcastEvent({ type: 'member:updated', serverId: input.serverId, userId: input.user.id });
          extraNotice = ` You have been timed out for ${mins} minute${mins === 1 ? '' : 's'} (warning #${warningCount}).`;
        } else {
          extraNotice = ` Warning #${warningCount} recorded.`;
        }
      }

      recordAuditLog(
        ctx.db,
        input.serverId,
        bot.botUserId,
        'bot.automod',
        `Auto-Mod (${evaluation.rule}) blocked message from @${input.user.username}: ${evaluation.reason}`
      );

      const chRow = ctx.db
        .prepare('SELECT name FROM channels WHERE id = ?')
        .get(input.channelId) as { name?: string } | undefined;
      postBotModLog(
        ctx,
        broadcastEvent,
        bot,
        `### Auto-Mod Action\n- **Member:** ${input.user.displayName} (@${input.user.username})\n- **Channel:** #${chRow?.name || 'channel'}\n- **Rule:** ${evaluation.rule}\n- **Action:** ${bot.autoMod.action}${extraNotice ? `\n- **Note:** ${extraNotice.trim()}` : ''}`
      );

      return {
        blocked: true,
        reason: `${evaluation.reason}${extraNotice}`,
        plaintext,
        bot,
      };
    }

    prevTimes.push(now);
    if (spamTracker.size > 500) spamTracker.clear();
    spamTracker.set(trackerKey, prevTimes.slice(-40));
  }

  return { blocked: false, plaintext, bot };
}

function findServerMemberByUsername(
  db: DatabaseSync,
  serverId: string,
  rawUsername: string
): {
  userId: string;
  username: string;
  displayName: string;
  globalRole: string;
  isOwner: boolean;
} | null {
  const clean = normalizeCommandUsername(rawUsername);
  if (!clean) return null;
  const row = db
    .prepare(
      `SELECT u.id AS user_id, u.username, u.display_name, u.global_role, s.owner_id
       FROM server_members sm
       INNER JOIN users u ON u.id = sm.user_id
       INNER JOIN servers s ON s.id = sm.server_id
       WHERE sm.server_id = ? AND LOWER(u.username) = ?`
    )
    .get(serverId, clean) as
    | {
        user_id: string;
        username: string;
        display_name: string;
        global_role: string;
        owner_id: string;
      }
    | undefined;
  if (!row) return null;
  return {
    userId: String(row.user_id),
    username: String(row.username),
    displayName: String(row.display_name),
    globalRole: String(row.global_role),
    isOwner: String(row.owner_id) === String(row.user_id),
  };
}

/**
 * Executes a built-in or custom bot prefix command if the message starts with the server bot's prefix.
 */
export function handleBotCommandIfApplicable(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  input: {
    bot: ServerBotConfig;
    serverId: string;
    channelId: string;
    messageId: string;
    plaintext: string;
    actor: UserProfile;
    isServerOwner: boolean;
    rolePermissions: ServerPermissions;
  }
): void {
  const parsed = parseBotCommand(input.plaintext, input.bot.prefix);
  if (!parsed) return;

  const { bot, serverId, channelId, actor, isServerOwner, rolePermissions } = input;
  const p = bot.prefix;

  const reply = (text: string) => {
    postEncryptedBotMessage(ctx, broadcastEvent, {
      serverId,
      channelId,
      botUserId: bot.botUserId,
      text,
      replyToMessageId: input.messageId,
    });
  };

  const srvRow = ctx.db
    .prepare('SELECT name, (SELECT COUNT(*) FROM server_members WHERE server_id = servers.id) AS member_count FROM servers WHERE id = ?')
    .get(serverId) as { name: string; member_count: number } | undefined;
  const chRow = ctx.db
    .prepare('SELECT name FROM channels WHERE id = ?')
    .get(channelId) as { name: string } | undefined;

  const serverRoleRows = ctx.db
    .prepare('SELECT id, name FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; name: string }>;
  const existingServerRoleIds = new Set(serverRoleRows.map((r) => String(r.id)));
  const roleNameById = new Map(serverRoleRows.map((r) => [String(r.id), String(r.name)]));
  const actorRoleIds = getMemberAllRoleIds(ctx.db, serverId, actor.id);

  const enforceRoleLock = (requiredRoleIds?: string[]): boolean => {
    const check = evaluateCommandRoleLock({
      requiredRoleIds,
      memberRoleIds: actorRoleIds,
      isServerOwner,
      isGlobalAdmin: actor.globalRole === 'admin',
      existingServerRoleIds,
    });
    if (!check.allowed) {
      const names = check.effectiveRequiredRoleIds
        .map((id) => roleNameById.get(id))
        .filter((n): n is string => Boolean(n));
      if (names.length === 1) {
        reply(`This command is locked to members with the **${names[0]}** role.`);
      } else if (names.length > 1) {
        reply(
          `This command requires one of these roles: ${names.map((n) => `**${n}**`).join(', ')}.`
        );
      } else {
        reply('You do not have the required role to use this command.');
      }
      return false;
    }
    return true;
  };

  const formatLockSuffix = (requiredRoleIds?: string[]): string => {
    const names = (requiredRoleIds || [])
      .filter((id) => existingServerRoleIds.has(id))
      .map((id) => roleNameById.get(id))
      .filter((n): n is string => Boolean(n));
    return names.length > 0 ? ` *(Requires: ${names.join(' / ')})*` : '';
  };

  // 1. Built-in commands
  if (parsed.name === 'help') {
    if (!enforceRoleLock(bot.commandRoleLocks?.help)) return;
    const customList =
      bot.customCommands.length > 0
        ? `\n\n### Custom Commands\n${bot.customCommands
            .map(
              (c) =>
                `- \`${p}${c.trigger}\`${c.description ? ` — ${c.description}` : ''}${formatLockSuffix(c.requiredRoleIds)}`
            )
            .join('\n')}`
        : '';

    const locks = bot.commandRoleLocks || {};
    reply(
      `## ${bot.name} Commands\n` +
        `- \`${p}help\` — Show available commands${formatLockSuffix(locks.help)}\n` +
        `- \`${p}serverinfo\` — Display server overview & stats${formatLockSuffix(locks.serverinfo)}\n` +
        `- \`${p}roles\` — List server roles & reaction-role panels${formatLockSuffix(locks.roles)}\n` +
        `- \`${p}mywarnings\` — View your own moderation warnings${formatLockSuffix(locks.mywarnings)}\n` +
        `\n### Moderation Commands (Staff Only)\n` +
        `- \`${p}warn @user [reason]\` — Issue a warning${formatLockSuffix(locks.warn)}\n` +
        `- \`${p}warnings @user\`${formatLockSuffix(locks.warnings)} / \`${p}clearwarnings @user\`${formatLockSuffix(locks.clearwarnings)} — Inspect or clear warnings\n` +
        `- \`${p}timeout @user <minutes> [reason]\`${formatLockSuffix(locks.timeout)} / \`${p}untimeout @user\`${formatLockSuffix(locks.untimeout)} — Mute or unmute a member\n` +
        `- \`${p}kick @user [reason]\` — Kick a member from this server${formatLockSuffix(locks.kick)}\n` +
        `- \`${p}purge <1-50>\` — Delete recent messages in this channel${formatLockSuffix(locks.purge)}\n` +
        `- \`${p}role @user <roleName>\` — Assign a server role${formatLockSuffix(locks.role)}\n` +
        `- \`${p}say <message>\` — Post an announcement as ${bot.name}${formatLockSuffix(locks.say)}` +
        customList
    );
    return;
  }

  if (parsed.name === 'serverinfo') {
    if (!enforceRoleLock(bot.commandRoleLocks?.serverinfo)) return;
    const chCount = (
      ctx.db.prepare('SELECT COUNT(*) AS cnt FROM channels WHERE server_id = ?').get(serverId) as {
        cnt: number;
      }
    ).cnt;
    const roleCount = (
      ctx.db.prepare('SELECT COUNT(*) AS cnt FROM server_roles WHERE server_id = ?').get(serverId) as {
        cnt: number;
      }
    ).cnt;
    const panelCount = (
      ctx.db
        .prepare('SELECT COUNT(*) AS cnt FROM bot_reaction_roles WHERE server_id = ?')
        .get(serverId) as { cnt: number }
    ).cnt;
    reply(
      `### ${srvRow?.name || 'Server'} Overview\n` +
        `- **Members:** ${Number(srvRow?.member_count || 0)}\n` +
        `- **Channels:** ${Number(chCount || 0)}\n` +
        `- **Roles:** ${Number(roleCount || 0)}\n` +
        `- **Reaction Role Panels:** ${Number(panelCount || 0)}\n` +
        `- **Auto-Mod:** ${bot.autoMod.enabled ? 'Active' : 'Off'}`
    );
    return;
  }

  if (parsed.name === 'roles') {
    if (!enforceRoleLock(bot.commandRoleLocks?.roles)) return;
    const roles = ctx.db
      .prepare('SELECT name FROM server_roles WHERE server_id = ? ORDER BY position DESC, name ASC')
      .all(serverId) as Array<{ name: string }>;
    const panels = getReactionRolePanels(ctx.db, serverId);
    const roleLines = roles.map((r) => `- **${r.name}**`).join('\n') || '- No roles configured';
    const panelLines =
      panels.length > 0
        ? `\n\n### Reaction Role Panels\n${panels
            .map((pl) => `- **${pl.title}** in #${pl.channelName} (${pl.items.length} options)`)
            .join('\n')}`
        : '';
    reply(`### Server Roles\n${roleLines}${panelLines}`);
    return;
  }

  if (parsed.name === 'mywarnings') {
    if (!enforceRoleLock(bot.commandRoleLocks?.mywarnings)) return;
    const warns = getServerWarnings(ctx.db, serverId, actor.id);
    if (warns.length === 0) {
      reply(`You have **0** moderation warnings in **${srvRow?.name || 'this server'}**.`);
    } else {
      const list = warns
        .slice(0, 5)
        .map((w, i) => `${i + 1}. ${w.reason} (${w.source})`)
        .join('\n');
      reply(`You have **${warns.length}** warning${warns.length === 1 ? '' : 's'}:\n${list}`);
    }
    return;
  }

  if (parsed.name === 'warn') {
    if (!enforceRoleLock(bot.commandRoleLocks?.warn)) return;
    const canWarn =
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'timeoutMembers') ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'kickMembers') ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'manageServer');
    if (!canWarn) {
      reply('You do not have permission to issue warnings.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    if (!target) {
      reply(`Usage: \`${p}warn @username [reason]\` — member not found in this server.`);
      return;
    }
    if (target.isOwner || target.globalRole === 'admin') {
      reply('Server owners and global administrators cannot be warned.');
      return;
    }
    const reason = parsed.args.slice(1).join(' ').trim() || 'Violated server guidelines';
    const { warningCount } = addServerWarning(ctx.db, {
      serverId,
      userId: target.userId,
      moderatorId: actor.id,
      reason,
      source: 'command',
    });

    let escalationText = '';
    if (
      bot.autoMod.warnThresholdForTimeout > 0 &&
      warningCount >= bot.autoMod.warnThresholdForTimeout
    ) {
      const mins = Math.max(1, Math.min(1440, bot.autoMod.timeoutMinutes || 5));
      ctx.db
        .prepare('UPDATE server_members SET timed_out_until = ? WHERE server_id = ? AND user_id = ?')
        .run(Date.now() + mins * 60 * 1000, serverId, target.userId);
      broadcastEvent({ type: 'member:updated', serverId, userId: target.userId });
      escalationText = `\n-# Auto-timeout applied for ${mins} min (reached ${warningCount} warnings).`;
    }

    recordAuditLog(
      ctx.db,
      serverId,
      actor.id,
      'bot.warn',
      `Warned @${target.username} (#${warningCount}): ${reason}`
    );
    postBotModLog(
      ctx,
      broadcastEvent,
      bot,
      `### Member Warned\n- **Member:** ${target.displayName} (@${target.username})\n- **Moderator:** ${actor.displayName}\n- **Reason:** ${reason}\n- **Total Warnings:** ${warningCount}`
    );
    reply(`Warned **${target.displayName}** (@${target.username}) — **${reason}** (Warning #${warningCount}).${escalationText}`);
    return;
  }

  if (parsed.name === 'warnings') {
    if (!enforceRoleLock(bot.commandRoleLocks?.warnings)) return;
    const canView =
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'timeoutMembers') ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'viewAuditLog');
    if (!canView) {
      reply('You do not have permission to view member warnings.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    if (!target) {
      reply(`Usage: \`${p}warnings @username\``);
      return;
    }
    const warns = getServerWarnings(ctx.db, serverId, target.userId);
    if (warns.length === 0) {
      reply(`**${target.displayName}** (@${target.username}) has **0** warnings.`);
      return;
    }
    const lines = warns
      .slice(0, 8)
      .map((w, i) => `${i + 1}. **${w.reason}** — by ${w.moderatorDisplayName} (${w.source})`)
      .join('\n');
    reply(`### Warnings for ${target.displayName} (${warns.length})\n${lines}`);
    return;
  }

  if (parsed.name === 'clearwarnings') {
    if (!enforceRoleLock(bot.commandRoleLocks?.clearwarnings)) return;
    const canClear =
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'timeoutMembers') ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'manageServer');
    if (!canClear) {
      reply('You do not have permission to clear warnings.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    if (!target) {
      reply(`Usage: \`${p}clearwarnings @username\``);
      return;
    }
    const cleared = clearUserWarnings(ctx.db, serverId, target.userId);
    recordAuditLog(ctx.db, serverId, actor.id, 'bot.warnings.cleared', `Cleared ${cleared} warnings for @${target.username}`);
    reply(`Cleared **${cleared}** warning${cleared === 1 ? '' : 's'} for **${target.displayName}**.`);
    return;
  }

  if (parsed.name === 'timeout') {
    if (!enforceRoleLock(bot.commandRoleLocks?.timeout)) return;
    if (!hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'timeoutMembers')) {
      reply('You need the **Timeout members** permission to use this command.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    const mins = Math.max(1, Math.min(10080, Math.round(Number(parsed.args[1] || 0))));
    if (!target || !Number.isFinite(mins) || mins <= 0) {
      reply(`Usage: \`${p}timeout @username <minutes> [reason]\``);
      return;
    }
    if (target.isOwner || target.globalRole === 'admin') {
      reply('Server owners and global administrators cannot be timed out.');
      return;
    }
    const reason = parsed.args.slice(2).join(' ').trim() || 'Timed out by moderator';
    const until = Date.now() + mins * 60 * 1000;
    ctx.db
      .prepare('UPDATE server_members SET timed_out_until = ? WHERE server_id = ? AND user_id = ?')
      .run(until, serverId, target.userId);
    recordAuditLog(
      ctx.db,
      serverId,
      actor.id,
      'bot.timeout',
      `Timed out @${target.username} for ${mins}m: ${reason}`
    );
    broadcastEvent({ type: 'member:updated', serverId, userId: target.userId });
    postBotModLog(
      ctx,
      broadcastEvent,
      bot,
      `### Member Timed Out\n- **Member:** ${target.displayName} (@${target.username})\n- **Duration:** ${mins} minute${mins === 1 ? '' : 's'}\n- **Moderator:** ${actor.displayName}\n- **Reason:** ${reason}`
    );
    reply(`Timed out **${target.displayName}** for **${mins} minute${mins === 1 ? '' : 's'}** — ${reason}.`);
    return;
  }

  if (parsed.name === 'untimeout') {
    if (!enforceRoleLock(bot.commandRoleLocks?.untimeout)) return;
    if (!hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'timeoutMembers')) {
      reply('You need the **Timeout members** permission to use this command.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    if (!target) {
      reply(`Usage: \`${p}untimeout @username\``);
      return;
    }
    ctx.db
      .prepare('UPDATE server_members SET timed_out_until = NULL WHERE server_id = ? AND user_id = ?')
      .run(serverId, target.userId);
    recordAuditLog(ctx.db, serverId, actor.id, 'bot.untimeout', `Lifted timeout for @${target.username}`);
    broadcastEvent({ type: 'member:updated', serverId, userId: target.userId });
    reply(`Lifted timeout for **${target.displayName}**.`);
    return;
  }

  if (parsed.name === 'kick') {
    if (!enforceRoleLock(bot.commandRoleLocks?.kick)) return;
    if (!hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'kickMembers')) {
      reply('You need the **Kick members** permission to use this command.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    if (!target) {
      reply(`Usage: \`${p}kick @username [reason]\``);
      return;
    }
    if (target.isOwner || target.globalRole === 'admin' || target.userId === actor.id) {
      reply('Cannot kick the server owner, a global administrator, or yourself.');
      return;
    }
    const reason = parsed.args.slice(1).join(' ').trim() || 'Kicked by moderator';
    ctx.db
      .prepare('DELETE FROM server_member_roles WHERE server_id = ? AND user_id = ?')
      .run(serverId, target.userId);
    ctx.db
      .prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?')
      .run(serverId, target.userId);
    recordAuditLog(ctx.db, serverId, actor.id, 'bot.kick', `Kicked @${target.username}: ${reason}`);
    broadcastEvent({ type: 'member:updated', serverId, userId: target.userId });
    postBotModLog(
      ctx,
      broadcastEvent,
      bot,
      `### Member Kicked\n- **Member:** ${target.displayName} (@${target.username})\n- **Moderator:** ${actor.displayName}\n- **Reason:** ${reason}`
    );
    reply(`Removed **${target.displayName}** (@${target.username}) from the server — ${reason}.`);
    return;
  }

  if (parsed.name === 'purge') {
    if (!enforceRoleLock(bot.commandRoleLocks?.purge)) return;
    if (!hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'deleteMessages')) {
      reply('You need the **Delete any message** permission to use purge.');
      return;
    }
    const count = Math.round(Number(parsed.args[0] || 0));
    if (!Number.isFinite(count) || count < 1 || count > 50) {
      reply(`Usage: \`${p}purge <1-50>\``);
      return;
    }
    const targets = ctx.db
      .prepare(
        `SELECT id FROM messages
         WHERE channel_id = ? AND server_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(channelId, serverId, count + 1) as Array<{ id: string }>;

    const purgedIds: string[] = [];
    for (const row of targets) {
      const attachRows = ctx.db
        .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
        .all(row.id) as Array<{ id: string; stored_filename: string }>;
      for (const a of attachRows) {
        deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, a.id, a.stored_filename);
      }
      ctx.db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
      purgedIds.push(String(row.id));
    }

    if (purgedIds.length > 0) {
      broadcastEvent({ type: 'messages:purged', channelId, purgedMessageIds: purgedIds });
    }
    recordAuditLog(
      ctx.db,
      serverId,
      actor.id,
      'bot.purge',
      `Purged ${purgedIds.length} message(s) in #${chRow?.name || 'channel'}`
    );
    postBotModLog(
      ctx,
      broadcastEvent,
      bot,
      `### Channel Purge\n- **Moderator:** ${actor.displayName}\n- **Channel:** #${chRow?.name || 'channel'}\n- **Deleted:** ${purgedIds.length} message${purgedIds.length === 1 ? '' : 's'}`
    );
    postEncryptedBotMessage(ctx, broadcastEvent, {
      serverId,
      channelId,
      botUserId: bot.botUserId,
      text: `Purged **${purgedIds.length}** message${purgedIds.length === 1 ? '' : 's'} in this channel.`,
    });
    return;
  }

  if (parsed.name === 'role') {
    if (!enforceRoleLock(bot.commandRoleLocks?.role)) return;
    if (!hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'manageRoles')) {
      reply('You need the **Manage roles** permission to assign roles.');
      return;
    }
    const target = findServerMemberByUsername(ctx.db, serverId, parsed.args[0]);
    const roleQuery = parsed.args.slice(1).join(' ').trim().toLowerCase();
    if (!target || !roleQuery) {
      reply(`Usage: \`${p}role @username <roleName>\``);
      return;
    }
    const roleRow = ctx.db
      .prepare('SELECT id, name, permissions_json FROM server_roles WHERE server_id = ? AND LOWER(name) = ?')
      .get(serverId, roleQuery) as { id: string; name: string; permissions_json: string } | undefined;
    if (!roleRow) {
      reply(`Role "${parsed.args.slice(1).join(' ')}" was not found in this server.`);
      return;
    }
    const rolePerms = parseStoredPermissions(roleRow.permissions_json);
    const actorIsAdmin =
      isServerOwner ||
      actor.globalRole === 'admin' ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'administrator');
    if (rolePerms.administrator && !actorIsAdmin) {
      reply('Only the server owner or an Administrator can assign an Administrator role.');
      return;
    }
    const currentRoleIds = getMemberAllRoleIds(ctx.db, serverId, target.userId);
    const nextRoleIds = Array.from(new Set([...currentRoleIds, roleRow.id]));
    syncMemberReactionRoles(ctx.db, serverId, target.userId, nextRoleIds);
    recordAuditLog(
      ctx.db,
      serverId,
      actor.id,
      'bot.role.assigned',
      `Assigned role "${roleRow.name}" to @${target.username}`
    );
    broadcastEvent({ type: 'member:updated', serverId, userId: target.userId });
    reply(`Assigned role **${roleRow.name}** to **${target.displayName}**.`);
    return;
  }

  if (parsed.name === 'say') {
    if (!enforceRoleLock(bot.commandRoleLocks?.say)) return;
    const canSay =
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'manageServer') ||
      hasPermission(actor.globalRole, isServerOwner, rolePermissions, 'manageChannels');
    if (!canSay) {
      reply('You need **Manage server** or **Manage channels** permission to post as the bot.');
      return;
    }
    if (!parsed.rawArgs) {
      reply(`Usage: \`${p}say <announcement text>\``);
      return;
    }
    postEncryptedBotMessage(ctx, broadcastEvent, {
      serverId,
      channelId,
      botUserId: bot.botUserId,
      text: parsed.rawArgs.slice(0, 1800),
    });
    return;
  }

  // 2. Admin-configured Custom Commands
  const custom = bot.customCommands.find((c) => c.trigger === parsed.name);
  if (custom) {
    if (!enforceRoleLock(custom.requiredRoleIds)) return;
    const formatted = formatBotTemplate(custom.response, {
      user: actor.displayName,
      username: actor.username,
      server: srvRow?.name || 'Server',
      channel: chRow?.name || 'channel',
      memberCount: Number(srvRow?.member_count || 0),
    });
    reply(formatted);
  }
}

/**
 * Applies Reaction Role assignment/removal when a user toggles a reaction on a Reaction Role panel message.
 */
export function handleBotReactionRoleToggle(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  input: {
    messageId: string;
    serverId: string;
    userId: string;
    emoji: string;
    isAdding: boolean;
  }
): ReactionRoleToggleResult | null {
  const bot = getServerBotConfig(ctx.db, input.serverId);
  if (!bot || !bot.enabled) return null;
  if (input.userId === bot.botUserId) return null;

  const panel = getReactionRolePanelByMessage(ctx.db, input.messageId);
  if (!panel || panel.serverId !== input.serverId) return null;

  const matchedItem = panel.items.find((it) => it.emoji === input.emoji);
  if (!matchedItem) return null;

  const roleRow = ctx.db
    .prepare('SELECT id, name, color, permissions_json FROM server_roles WHERE id = ? AND server_id = ?')
    .get(matchedItem.roleId, input.serverId) as
    | { id: string; name: string; color: string; permissions_json: string }
    | undefined;
  if (!roleRow) return null;

  const currentRoleIds = getMemberAllRoleIds(ctx.db, input.serverId, input.userId);
  const panelRoleIds = panel.items.map((it) => it.roleId);
  const transition = resolveReactionRoleTransition({
    mode: panel.mode,
    currentRoleIds,
    targetRoleId: roleRow.id,
    panelRoleIds,
    isAdding: input.isAdding,
  });

  // In single-choice mode, remove user's previous reactions on sibling emojis in this panel
  if (panel.mode === 'single' && input.isAdding) {
    const deleteSibling = ctx.db.prepare(
      'DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?'
    );
    for (const item of panel.items) {
      if (item.emoji !== input.emoji) {
        deleteSibling.run(input.messageId, input.userId, item.emoji);
      }
    }
  }

  syncMemberReactionRoles(ctx.db, input.serverId, input.userId, transition.nextRoleIds);

  recordAuditLog(
    ctx.db,
    input.serverId,
    bot.botUserId,
    input.isAdding ? 'bot.reaction_role.added' : 'bot.reaction_role.removed',
    `${input.isAdding ? 'Assigned' : 'Removed'} role "${roleRow.name}" via reaction role panel "${panel.title}"`
  );
  broadcastEvent({ type: 'member:updated', serverId: input.serverId, userId: input.userId });

  return {
    action: input.isAdding ? 'added' : 'removed',
    roleId: roleRow.id,
    roleName: roleRow.name,
    roleColor: roleRow.color || '#94A3B8',
  };
}

/**
 * Triggers Auto-Role and Welcome Message when a new member joins a server.
 */
export function handleBotMemberJoined(
  ctx: DatabaseContext,
  broadcastEvent: BroadcastFn,
  input: {
    serverId: string;
    user: UserProfile;
  }
): void {
  const bot = getServerBotConfig(ctx.db, input.serverId);
  if (!bot || !bot.enabled) return;

  // 1. Auto-assign configured role on join
  if (bot.autoRoleId) {
    const roleRow = ctx.db
      .prepare('SELECT id, name, permissions_json FROM server_roles WHERE id = ? AND server_id = ?')
      .get(bot.autoRoleId, input.serverId) as
      | { id: string; name: string; permissions_json: string }
      | undefined;
    if (roleRow) {
      const currentIds = getMemberAllRoleIds(ctx.db, input.serverId, input.user.id);
      syncMemberReactionRoles(
        ctx.db,
        input.serverId,
        input.user.id,
        Array.from(new Set([...currentIds, roleRow.id]))
      );
      recordAuditLog(
        ctx.db,
        input.serverId,
        bot.botUserId,
        'bot.autorole.assigned',
        `Auto-assigned role "${roleRow.name}" to @${input.user.username} on join`
      );
    }
  }

  // 2. Welcome message
  if (bot.welcomeEnabled && bot.welcomeChannelId) {
    const srvRow = ctx.db
      .prepare(
        'SELECT name, (SELECT COUNT(*) FROM server_members WHERE server_id = servers.id) AS member_count FROM servers WHERE id = ?'
      )
      .get(input.serverId) as { name: string; member_count: number } | undefined;
    const chRow = ctx.db
      .prepare('SELECT name FROM channels WHERE id = ? AND server_id = ?')
      .get(bot.welcomeChannelId, input.serverId) as { name: string } | undefined;

    if (chRow) {
      const text = formatBotTemplate(bot.welcomeMessage, {
        user: input.user.displayName,
        username: input.user.username,
        server: srvRow?.name || 'this server',
        channel: chRow.name,
        memberCount: Number(srvRow?.member_count || 1),
      });
      postEncryptedBotMessage(ctx, broadcastEvent, {
        serverId: input.serverId,
        channelId: bot.welcomeChannelId,
        botUserId: bot.botUserId,
        text,
      });
    }
  }

  broadcastEvent({ type: 'member:updated', serverId: input.serverId, userId: input.user.id });
}

export { ensureServerBot };
