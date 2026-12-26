import path from 'node:path';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type GlobalRole,
  type ServerPermissions,
} from '../shared/types';

export const CUSTOM_REACTION_MAX_BYTES = 100 * 1024 * 1024; // 100 MB
export const CUSTOM_ICON_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_ICON_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const ALLOWED_REACTION_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/apng',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
]);

export function classifyReactionMediaKind(
  mimeType: string,
  filename?: string
): 'image' | 'gif' | 'video' | null {
  const clean = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (ALLOWED_REACTION_MIME_TYPES.has(clean)) {
    if (clean.startsWith('video/')) return 'video';
    if (clean === 'image/gif' || clean === 'image/apng') return 'gif';
    return 'image';
  }
  if (filename && (!clean || clean === 'application/octet-stream')) {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.gif' || ext === '.apng') return 'gif';
    if (ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.ogv' || ext === '.ogg') {
      return 'video';
    }
    if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.avif') {
      return 'image';
    }
  }
  return null;
}

export function isValidGlobalRole(value: unknown): value is GlobalRole {
  return value === 'admin' || value === 'user_plus' || value === 'user';
}

export function canCreateServer(globalRole: GlobalRole): boolean {
  return globalRole === 'admin' || globalRole === 'user_plus';
}

export function canCreateAccounts(globalRole: GlobalRole): boolean {
  return globalRole === 'admin';
}

export function canAccessAdminConsole(globalRole: GlobalRole): boolean {
  return globalRole === 'admin';
}

export const ALL_SERVER_PERMISSION_KEYS: ReadonlyArray<keyof ServerPermissions> = [
  'administrator',
  'viewChannels',
  'manageServer',
  'manageRoles',
  'manageChannels',
  'viewAuditLog',
  'createInvites',
  'manageBot',
  'manageCustomReactions',
  'kickMembers',
  'banMembers',
  'timeoutMembers',
  'deleteMessages',
  'manageThreads',
  'sendMessages',
  'sendMessagesInThreads',
  'createForumThreads',
  'uploadAttachments',
  'embedLinks',
  'addReactions',
  'useExternalReactions',
  'createPolls',
  'pinMessages',
  'mentionEveryone',
  'readMessageHistory',
  'connectVoice',
  'speakVoice',
  'shareScreen',
  'muteMembers',
  'deafenMembers',
  'moveMembers',
];

/**
 * Combines permissions across all roles assigned to a server member (logical OR).
 * If any assigned role grants `administrator`, full permissions are returned.
 */
export function mergeRolePermissions(
  roles: ReadonlyArray<Partial<ServerPermissions> | null | undefined>
): Partial<ServerPermissions> | null {
  const valid = roles.filter(Boolean) as Array<Partial<ServerPermissions>>;
  if (valid.length === 0) return null;
  if (valid.some((r) => Boolean(r.administrator))) {
    return { ...FULL_ADMIN_PERMISSIONS };
  }
  const merged: ServerPermissions = {
    administrator: false,
    viewChannels: false,
    manageServer: false,
    manageRoles: false,
    manageChannels: false,
    viewAuditLog: false,
    createInvites: false,
    manageBot: false,
    manageCustomReactions: false,
    kickMembers: false,
    banMembers: false,
    timeoutMembers: false,
    deleteMessages: false,
    manageThreads: false,
    sendMessages: false,
    sendMessagesInThreads: false,
    createForumThreads: false,
    uploadAttachments: false,
    embedLinks: false,
    addReactions: false,
    useExternalReactions: false,
    createPolls: false,
    pinMessages: false,
    mentionEveryone: false,
    readMessageHistory: false,
    connectVoice: false,
    speakVoice: false,
    shareScreen: false,
    muteMembers: false,
    deafenMembers: false,
    moveMembers: false,
  };
  for (const role of valid) {
    for (const key of ALL_SERVER_PERMISSION_KEYS) {
      const value = role[key] ?? DEFAULT_MEMBER_PERMISSIONS[key];
      if (value) {
        merged[key] = true;
      }
    }
  }
  return merged;
}

export function resolveEffectivePermissions(
  globalRole: GlobalRole,
  isServerOwner: boolean,
  rolePermissions: Partial<ServerPermissions> | null | undefined
): ServerPermissions {
  if (globalRole === 'admin' || isServerOwner || rolePermissions?.administrator) {
    return { ...FULL_ADMIN_PERMISSIONS };
  }
  if (!rolePermissions) {
    return { ...DEFAULT_MEMBER_PERMISSIONS };
  }
  return {
    administrator: false,
    viewChannels: Boolean(rolePermissions.viewChannels ?? DEFAULT_MEMBER_PERMISSIONS.viewChannels),
    manageServer: Boolean(rolePermissions.manageServer),
    manageRoles: Boolean(rolePermissions.manageRoles),
    manageChannels: Boolean(rolePermissions.manageChannels),
    viewAuditLog: Boolean(rolePermissions.viewAuditLog),
    createInvites: Boolean(rolePermissions.createInvites ?? DEFAULT_MEMBER_PERMISSIONS.createInvites),
    manageBot: Boolean(
      rolePermissions.manageBot ??
        (rolePermissions.manageServer || rolePermissions.manageRoles)
    ),
    manageCustomReactions: Boolean(rolePermissions.manageCustomReactions),
    kickMembers: Boolean(rolePermissions.kickMembers),
    banMembers: Boolean(rolePermissions.banMembers),
    timeoutMembers: Boolean(rolePermissions.timeoutMembers),
    deleteMessages: Boolean(rolePermissions.deleteMessages),
    manageThreads: Boolean(
      rolePermissions.manageThreads ??
        (rolePermissions.manageChannels || rolePermissions.deleteMessages)
    ),
    sendMessages: Boolean(rolePermissions.sendMessages ?? DEFAULT_MEMBER_PERMISSIONS.sendMessages),
    sendMessagesInThreads: Boolean(
      rolePermissions.sendMessagesInThreads ??
        rolePermissions.sendMessages ??
        DEFAULT_MEMBER_PERMISSIONS.sendMessagesInThreads
    ),
    createForumThreads: Boolean(
      rolePermissions.createForumThreads ?? DEFAULT_MEMBER_PERMISSIONS.createForumThreads
    ),
    uploadAttachments: Boolean(
      rolePermissions.uploadAttachments ?? DEFAULT_MEMBER_PERMISSIONS.uploadAttachments
    ),
    embedLinks: Boolean(rolePermissions.embedLinks ?? DEFAULT_MEMBER_PERMISSIONS.embedLinks),
    addReactions: Boolean(rolePermissions.addReactions ?? DEFAULT_MEMBER_PERMISSIONS.addReactions),
    useExternalReactions: Boolean(
      rolePermissions.useExternalReactions ?? DEFAULT_MEMBER_PERMISSIONS.useExternalReactions
    ),
    createPolls: Boolean(rolePermissions.createPolls ?? DEFAULT_MEMBER_PERMISSIONS.createPolls),
    pinMessages: Boolean(rolePermissions.pinMessages),
    mentionEveryone: Boolean(rolePermissions.mentionEveryone),
    readMessageHistory: Boolean(
      rolePermissions.readMessageHistory ?? DEFAULT_MEMBER_PERMISSIONS.readMessageHistory
    ),
    connectVoice: Boolean(rolePermissions.connectVoice ?? DEFAULT_MEMBER_PERMISSIONS.connectVoice),
    speakVoice: Boolean(rolePermissions.speakVoice ?? DEFAULT_MEMBER_PERMISSIONS.speakVoice),
    shareScreen: Boolean(rolePermissions.shareScreen ?? DEFAULT_MEMBER_PERMISSIONS.shareScreen),
    muteMembers: Boolean(rolePermissions.muteMembers),
    deafenMembers: Boolean(rolePermissions.deafenMembers),
    moveMembers: Boolean(rolePermissions.moveMembers),
  };
}

export function hasPermission(
  globalRole: GlobalRole,
  isServerOwner: boolean,
  rolePermissions: Partial<ServerPermissions> | null | undefined,
  permission: keyof ServerPermissions
): boolean {
  const effective = resolveEffectivePermissions(
    globalRole,
    isServerOwner,
    rolePermissions
  );
  return effective[permission];
}

export function isMemberTimedOut(timedOutUntil: number | null | undefined, nowMs = Date.now()): boolean {
  return typeof timedOutUntil === 'number' && timedOutUntil > nowMs;
}

export function resolveSafeChildPath(baseDir: string, childName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, childName);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error('Path traversal rejected: target escapes configured storage directory.');
  }
  return resolvedTarget;
}

export function validateNasDirectoryPath(inputPath: string): { valid: boolean; reason?: string } {
  const trimmed = inputPath.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Path cannot be empty.' };
  }
  if (trimmed.includes('\0') || trimmed.includes('..')) {
    return { valid: false, reason: 'Path must not contain null bytes or parent (..) traversal segments.' };
  }
  const normalized = path.resolve(trimmed);
  const forbiddenRoots = ['/etc', '/proc', '/sys', '/dev', '/bin', '/sbin', '/usr', '/boot', '/root'];
  for (const root of forbiddenRoots) {
    if (normalized === root || normalized.startsWith(root + path.sep)) {
      return { valid: false, reason: `System directory ${root} cannot be used for NAS data storage.` };
    }
  }
  return { valid: true };
}

export function normalizeOptionalEmail(raw: string | null | undefined): {
  valid: boolean;
  email: string | null;
  reason?: string;
} {
  const trimmed = (raw || '').trim().toLowerCase();
  if (!trimmed) {
    return { valid: true, email: null };
  }
  if (trimmed.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { valid: false, email: null, reason: 'Please enter a valid email address or leave it blank.' };
  }
  return { valid: true, email: trimmed };
}

export function normalizeReactionName(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
}

export interface RoleRankInput {
  id: string;
  position: number;
}

export interface HierarchyActor {
  globalRole: GlobalRole;
  isServerOwner: boolean;
  highestRolePosition: number;
}

/**
 * Computes the highest numeric role position held by a member (-Infinity if they hold no roles).
 * Higher numeric position = higher rank in the server role hierarchy.
 */
export function getHighestRolePosition(
  serverRoles: ReadonlyArray<RoleRankInput>,
  assignedRoleIds: ReadonlyArray<string>
): number {
  if (!assignedRoleIds.length || !serverRoles.length) return -Infinity;
  const assigned = new Set(assignedRoleIds);
  let highest = -Infinity;
  for (const role of serverRoles) {
    if (assigned.has(role.id) && Number.isFinite(role.position) && role.position > highest) {
      highest = role.position;
    }
  }
  return highest;
}

/**
 * Returns true if the actor is allowed to edit, delete, reorder, or assign/revoke a role
 * at `targetRolePosition`. Global Admins and Server Owners bypass role position limits;
 * all other members must strictly outrank the role.
 */
export function canActorManageRolePosition(
  actor: HierarchyActor,
  targetRolePosition: number
): boolean {
  if (actor.globalRole === 'admin' || actor.isServerOwner) return true;
  return actor.highestRolePosition > targetRolePosition;
}

/**
 * Returns true if the actor is allowed to moderate (timeout, kick, ban, or manage roles of)
 * the target member according to server role hierarchy.
 */
export function canActorModerateMember(
  actor: HierarchyActor,
  target: HierarchyActor
): boolean {
  if (target.globalRole === 'admin' && actor.globalRole !== 'admin') return false;
  if (target.isServerOwner && actor.globalRole !== 'admin') return false;
  if (actor.globalRole === 'admin' || actor.isServerOwner) return true;
  if (target.highestRolePosition === -Infinity) {
    return true;
  }
  return actor.highestRolePosition > target.highestRolePosition;
}

/**
 * Given a desired top-to-bottom visual list of role IDs, produces deterministic descending
 * numeric positions (index 0 = highest rank). Foreign IDs are dropped, duplicates are collapsed,
 * and any server roles omitted from `orderedRoleIds` are appended at the bottom in their prior order.
 */
export function computeReorderedRolePositions(
  existingRoles: ReadonlyArray<RoleRankInput>,
  orderedRoleIds: ReadonlyArray<string>
): RoleRankInput[] {
  const validIds = new Set(existingRoles.map((r) => r.id));
  const seen = new Set<string>();
  const finalOrder: string[] = [];

  for (const rawId of orderedRoleIds) {
    const id = String(rawId || '').trim();
    if (!id || !validIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    finalOrder.push(id);
  }

  const remaining = [...existingRoles]
    .filter((r) => !seen.has(r.id))
    .sort((a, b) => b.position - a.position);
  for (const r of remaining) {
    finalOrder.push(r.id);
  }

  const total = finalOrder.length;
  return finalOrder.map((id, idx) => ({
    id,
    position: (total - idx) * 10,
  }));
}

