import type {
  BotAutoModConfig,
  BotCustomCommand,
  ReactionRoleMode,
} from './types';

export const DEFAULT_BOT_AUTOMOD: BotAutoModConfig = {
  enabled: false,
  blockedWords: [],
  blockLinks: false,
  maxMentions: 0,
  capsFilterEnabled: false,
  capsThresholdPercent: 75,
  spamEnabled: false,
  spamMaxMessages: 5,
  spamWindowSeconds: 8,
  action: 'warn',
  timeoutMinutes: 5,
  warnThresholdForTimeout: 3,
};

export const VALID_BOT_PREFIXES = ['!', '/', '.', '?'] as const;

export interface ParsedBotCommand {
  name: string;
  args: string[];
  rawArgs: string;
}

/**
 * Parses a prefixed bot command such as "!warn @alice spamming links" or "!rules".
 * Returns null if the message does not start with the configured prefix or has no command name.
 */
export function parseBotCommand(text: string, prefix: string): ParsedBotCommand | null {
  const cleanPrefix = (prefix || '!').trim();
  if (!cleanPrefix) return null;
  const trimmed = (text || '').trim();
  if (!trimmed.startsWith(cleanPrefix)) return null;
  const after = trimmed.slice(cleanPrefix.length);
  if (!after || /^\s/.test(after)) return null;

  const firstSpace = after.search(/\s/);
  const rawName = (firstSpace === -1 ? after : after.slice(0, firstSpace)).toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(rawName)) return null;

  const rawArgs = firstSpace === -1 ? '' : after.slice(firstSpace + 1).trim();
  const args = rawArgs ? rawArgs.split(/\s+/) : [];
  return {
    name: rawName,
    args,
    rawArgs,
  };
}

/**
 * Strips leading '@' from a username argument in bot moderation commands.
 */
export function normalizeCommandUsername(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export interface AutoModEvaluation {
  triggered: boolean;
  rule: 'blocked_word' | 'links' | 'mentions' | 'caps' | 'spam' | null;
  reason: string;
  matchedTerm?: string;
}

/**
 * Normalizes a blocked-word list from comma/newline separated text or string array.
 */
export function normalizeBlockedWords(input: string[] | string): string[] {
  const rawList = Array.isArray(input) ? input : String(input || '').split(/[\n,]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean || clean.length > 64) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length >= 200) break;
  }
  return out;
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return !/[a-z0-9_]/i.test(ch);
}

/**
 * Safe substring/word-boundary matcher without dynamic RegExp (zero ReDoS risk).
 * Multi-word phrases match directly; single words match on token boundaries.
 */
export function findBlockedWordMatch(text: string, blockedWords: string[]): string | null {
  if (!text || blockedWords.length === 0) return null;
  const lower = text.toLowerCase();
  for (const rawTerm of blockedWords) {
    const term = rawTerm.trim().toLowerCase();
    if (!term) continue;
    const isPhrase = /\s/.test(term);
    let idx = lower.indexOf(term);
    while (idx !== -1) {
      if (isPhrase) {
        return term;
      }
      const before = idx > 0 ? lower[idx - 1] : undefined;
      const after = idx + term.length < lower.length ? lower[idx + term.length] : undefined;
      if (isWordBoundaryChar(before) && isWordBoundaryChar(after)) {
        return term;
      }
      idx = lower.indexOf(term, idx + 1);
    }
  }
  return null;
}

/**
 * Evaluates a plaintext channel message against the server bot's Auto-Moderation rules.
 * Pure & deterministic so it can be unit-tested thoroughly.
 */
export function evaluateAutoModMessage(
  text: string,
  config: BotAutoModConfig,
  recentMessageTimestampsMs: number[],
  nowMs = Date.now()
): AutoModEvaluation {
  if (!config.enabled) {
    return { triggered: false, rule: null, reason: '' };
  }

  const trimmed = (text || '').trim();

  // 1. Blocked words / phrases
  if (config.blockedWords.length > 0 && trimmed) {
    const match = findBlockedWordMatch(trimmed, config.blockedWords);
    if (match) {
      return {
        triggered: true,
        rule: 'blocked_word',
        matchedTerm: match,
        reason: `Blocked by Auto-Mod: message contains a restricted word ("${match}").`,
      };
    }
  }

  // 2. External links filter
  if (config.blockLinks && /(?:https?:\/\/|www\.)[^\s]+/i.test(trimmed)) {
    return {
      triggered: true,
      rule: 'links',
      reason: 'Blocked by Auto-Mod: external links are not allowed in this server.',
    };
  }

  // 3. Excessive mentions
  if (config.maxMentions > 0) {
    const mentionMatches = trimmed.match(/(^|[\s(])@[a-z0-9_.-]+/gi) || [];
    if (mentionMatches.length > config.maxMentions) {
      return {
        triggered: true,
        rule: 'mentions',
        reason: `Blocked by Auto-Mod: too many mentions (${mentionMatches.length} > max ${config.maxMentions}).`,
      };
    }
  }

  // 4. Excessive ALL CAPS (only evaluate when message has at least 10 alphabetic chars)
  if (config.capsFilterEnabled) {
    const letters = trimmed.match(/[a-zA-Z]/g) || [];
    if (letters.length >= 10) {
      const upper = letters.filter((c) => c >= 'A' && c <= 'Z').length;
      const ratio = Math.round((upper / letters.length) * 100);
      const threshold = Math.max(50, Math.min(100, config.capsThresholdPercent || 75));
      if (ratio >= threshold) {
        return {
          triggered: true,
          rule: 'caps',
          reason: `Blocked by Auto-Mod: excessive uppercase text (${ratio}% caps).`,
        };
      }
    }
  }

  // 5. Anti-spam burst rate limit
  if (config.spamEnabled && config.spamMaxMessages > 0 && config.spamWindowSeconds > 0) {
    const windowMs = config.spamWindowSeconds * 1000;
    const recentInWindow = recentMessageTimestampsMs.filter((ts) => nowMs - ts <= windowMs);
    // Including the current message being evaluated
    if (recentInWindow.length + 1 > config.spamMaxMessages) {
      return {
        triggered: true,
        rule: 'spam',
        reason: `Blocked by Auto-Mod: slow down (more than ${config.spamMaxMessages} messages in ${config.spamWindowSeconds}s).`,
      };
    }
  }

  return { triggered: false, rule: null, reason: '' };
}

/**
 * Interpolates safe bot message variables ({user}, {username}, {server}, {channel}, {memberCount}).
 */
export function formatBotTemplate(
  template: string,
  vars: {
    user?: string;
    username?: string;
    server?: string;
    channel?: string;
    memberCount?: number;
  }
): string {
  return String(template || '')
    .replace(/\{user\}/gi, vars.user ?? '')
    .replace(/\{username\}/gi, vars.username ?? '')
    .replace(/\{server\}/gi, vars.server ?? '')
    .replace(/\{channel\}/gi, vars.channel ?? '')
    .replace(/\{memberCount\}/gi, vars.memberCount !== undefined ? String(vars.memberCount) : '');
}

/**
 * Formats a Discord-style Markdown message for a published Reaction Role panel.
 */
export function buildReactionRolePanelMarkdown(input: {
  title: string;
  description: string;
  mode: ReactionRoleMode;
  items: Array<{ emoji: string; roleName: string; label?: string }>;
}): string {
  const lines: string[] = [];
  lines.push(`## ${input.title.trim() || 'Choose Your Roles'}`);
  if (input.description.trim()) {
    lines.push(input.description.trim());
  }
  lines.push('');
  for (const item of input.items) {
    const emojiDisplay = item.emoji.startsWith('custom:') ? 'Custom reaction' : item.emoji;
    const desc = item.label?.trim() ? ` — ${item.label.trim()}` : '';
    lines.push(`- ${emojiDisplay}  **${item.roleName}**${desc}`);
  }
  lines.push('');
  lines.push(
    input.mode === 'single'
      ? '-# React below to pick one role from this list (choosing another swaps your role).'
      : '-# React below to toggle roles on or off at any time.'
  );
  return lines.join('\n');
}

/**
 * Pure state machine for computing a member's updated role set when toggling a reaction role.
 */
export function resolveReactionRoleTransition(input: {
  mode: ReactionRoleMode;
  currentRoleIds: string[];
  targetRoleId: string;
  panelRoleIds: string[];
  isAdding: boolean;
}): {
  nextRoleIds: string[];
  addedRoleIds: string[];
  removedRoleIds: string[];
} {
  const next = new Set(input.currentRoleIds);
  const added: string[] = [];
  const removed: string[] = [];

  if (input.isAdding) {
    if (input.mode === 'single') {
      const panelSet = new Set(input.panelRoleIds);
      for (const existingId of Array.from(next)) {
        if (existingId !== input.targetRoleId && panelSet.has(existingId)) {
          next.delete(existingId);
          removed.push(existingId);
        }
      }
    }
    if (!next.has(input.targetRoleId)) {
      next.add(input.targetRoleId);
      added.push(input.targetRoleId);
    }
  } else {
    if (next.has(input.targetRoleId)) {
      next.delete(input.targetRoleId);
      removed.push(input.targetRoleId);
    }
  }

  return {
    nextRoleIds: Array.from(next),
    addedRoleIds: added,
    removedRoleIds: removed,
  };
}

export interface BuiltinBotCommandMeta {
  name: string;
  usage: string;
  description: string;
  defaultAccess: string;
}

export const LOCKABLE_BUILTIN_COMMANDS: readonly BuiltinBotCommandMeta[] = [
  { name: 'help', usage: 'help', description: 'Lists built-in and custom commands', defaultAccess: 'Everyone' },
  { name: 'serverinfo', usage: 'serverinfo', description: 'Shows server member, channel, and Auto-Mod summary', defaultAccess: 'Everyone' },
  { name: 'roles', usage: 'roles', description: 'Lists server roles and active reaction role panels', defaultAccess: 'Everyone' },
  { name: 'mywarnings', usage: 'mywarnings', description: 'Shows your own warning count', defaultAccess: 'Everyone' },
  { name: 'warn', usage: 'warn @user [reason]', description: 'Records a warning and triggers auto-timeout thresholds', defaultAccess: 'Moderators' },
  { name: 'warnings', usage: 'warnings @user', description: 'Inspects a member’s warning log', defaultAccess: 'Moderators' },
  { name: 'clearwarnings', usage: 'clearwarnings @user', description: 'Clears all warnings for a member', defaultAccess: 'Moderators' },
  { name: 'timeout', usage: 'timeout @user <mins> [reason]', description: 'Temporarily mutes a member', defaultAccess: 'Timeout permission' },
  { name: 'untimeout', usage: 'untimeout @user', description: 'Lifts an active member timeout', defaultAccess: 'Timeout permission' },
  { name: 'kick', usage: 'kick @user [reason]', description: 'Removes a member from this server', defaultAccess: 'Kick permission' },
  { name: 'purge', usage: 'purge <1-50>', description: 'Deletes the last N messages in the current channel', defaultAccess: 'Delete permission' },
  { name: 'role', usage: 'role @user <roleName>', description: 'Assigns a server role to a member', defaultAccess: 'Manage Roles' },
  { name: 'say', usage: 'say <message>', description: 'Posts a formatted announcement as the bot', defaultAccess: 'Manage Server/Channels' },
] as const;

const VALID_BUILTIN_COMMAND_NAMES = new Set<string>(LOCKABLE_BUILTIN_COMMANDS.map((c) => c.name));

export function sanitizeRoleIdList(raw: unknown, allowedRoleIds?: Set<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 64);
    if (!clean) continue;
    if (allowedRoleIds && !allowedRoleIds.has(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Normalizes built-in command role locks (command name -> allowed server role IDs).
 */
export function sanitizeCommandRoleLocks(
  raw: unknown,
  allowedRoleIds?: Set<string>
): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(obj)) {
    const cmd = key.trim().toLowerCase();
    if (!VALID_BUILTIN_COMMAND_NAMES.has(cmd)) continue;
    const roleIds = sanitizeRoleIdList(val, allowedRoleIds);
    if (roleIds.length > 0) {
      out[cmd] = roleIds;
    }
  }
  return out;
}

/**
 * Pure access evaluator for role-locked bot commands.
 * Server owners and global admins always bypass role locks so they cannot lock themselves out.
 * Stale/deleted role IDs not present in existingServerRoleIds are ignored safely.
 */
export function evaluateCommandRoleLock(input: {
  requiredRoleIds?: string[];
  memberRoleIds: string[];
  isServerOwner: boolean;
  isGlobalAdmin: boolean;
  existingServerRoleIds?: Set<string>;
}): {
  allowed: boolean;
  effectiveRequiredRoleIds: string[];
} {
  const effectiveRequiredRoleIds = sanitizeRoleIdList(
    input.requiredRoleIds || [],
    input.existingServerRoleIds
  );

  if (effectiveRequiredRoleIds.length === 0) {
    return { allowed: true, effectiveRequiredRoleIds: [] };
  }

  if (input.isServerOwner || input.isGlobalAdmin) {
    return { allowed: true, effectiveRequiredRoleIds };
  }

  const memberSet = new Set(input.memberRoleIds);
  const allowed = effectiveRequiredRoleIds.some((roleId) => memberSet.has(roleId));
  return { allowed, effectiveRequiredRoleIds };
}

/**
 * Normalizes and validates custom bot commands saved by a server administrator.
 */
export function sanitizeCustomCommands(
  raw: unknown,
  allowedRoleIds?: Set<string>
): BotCustomCommand[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BotCustomCommand[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const trigger = String(obj.trigger || '')
      .trim()
      .toLowerCase()
      .replace(/^[^a-z0-9]+/, '')
      .replace(/[^a-z0-9_-]+/g, '');
    const response = String(obj.response || '').trim().slice(0, 1500);
    const description = String(obj.description || '').trim().slice(0, 120);
    if (!trigger || trigger.length > 28 || !response) continue;
    if (seen.has(trigger)) continue;
    seen.add(trigger);
    const requiredRoleIds = sanitizeRoleIdList(obj.requiredRoleIds, allowedRoleIds);
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 40) : `cmd_${trigger}`,
      trigger,
      response,
      description,
      ...(requiredRoleIds.length > 0 ? { requiredRoleIds } : {}),
    });
    if (out.length >= 40) break;
  }
  return out;
}

/**
 * Normalizes Auto-Mod config safely with clamped numeric bounds.
 */
export function sanitizeAutoModConfig(raw: unknown): BotAutoModConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const actionRaw = String(obj.action || 'warn');
  const action: BotAutoModConfig['action'] =
    actionRaw === 'delete' || actionRaw === 'timeout' ? actionRaw : 'warn';

  const clamp = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  return {
    enabled: Boolean(obj.enabled),
    blockedWords: normalizeBlockedWords(
      Array.isArray(obj.blockedWords) ? (obj.blockedWords as string[]) : String(obj.blockedWords || '')
    ),
    blockLinks: Boolean(obj.blockLinks),
    maxMentions: clamp(obj.maxMentions, 0, 0, 50),
    capsFilterEnabled: Boolean(obj.capsFilterEnabled),
    capsThresholdPercent: clamp(obj.capsThresholdPercent, 75, 50, 100),
    spamEnabled: Boolean(obj.spamEnabled),
    spamMaxMessages: clamp(obj.spamMaxMessages, 5, 2, 30),
    spamWindowSeconds: clamp(obj.spamWindowSeconds, 8, 2, 60),
    action,
    timeoutMinutes: clamp(obj.timeoutMinutes, 5, 1, 1440),
    warnThresholdForTimeout: clamp(obj.warnThresholdForTimeout, 3, 0, 20),
  };
}
