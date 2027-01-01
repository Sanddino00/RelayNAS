import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { type Request, type Response, type NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import * as archiverMod from 'archiver';
import Busboy from 'busboy';
import dotenv from 'dotenv';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AttachmentMeta,
  type CustomReaction,
  type GlobalRole,
  type PublicUserProfile,
  type ServerPermissions,
  type UserProfile,
} from './src/shared/types';
import {
  ALLOWED_BACKGROUND_MIMES,
  SERVER_BACKGROUND_MAX_BYTES,
  detectAllowedBackgroundMimeFromBytes,
  getSafeExtensionForBackgroundMime,
  parseStoredServerThemeConfig,
  sanitizeServerThemeConfig,
} from './src/shared/appearance';
import {
  normalizeOptionalHexColor,
  normalizeProfileFont,
} from './src/shared/profileCustomization';
import { sanitizeServerOrderIds } from './src/shared/chatFeatures';
import {
  canUserAccessCustomReaction,
  canUserUploadCustomReaction,
  canUserUseCustomReactionInContext,
  extractCustomReactionId,
} from './src/shared/customReactionAccess';
import {
  initDatabaseContext,
  saveNasConfig,
  rebindDatabasePath,
  mapUserRow,
  parseStoredPermissions,
  getServersForUser,
  getServerMembers,
  getChannelMessages,
  getForumThreadsForChannel,
  getForumThreadPosts,
  getDmThreadsForUser,
  getOrCreateDmThread,
  getDmMessages,
  getAccessibleCustomReactionsForUser,
  getUserMemberServerIds,
  getServerAudienceUserIds,
  isCustomReactionUsedInUserDm,
  recordAuditLog,
  getAuditLogs,
  runRetentionSweep,
  getCleanupPreview,
  runStorageCleanup,
  getStorageStats,
  getIconsDir,
  getReactionsDir,
  getBackgroundsDir,
  groupReactions,
  buildVoiceIceConfig,
  getServerInvites,
  parseChannelOverrides,
  getChannelPolls,
  getPollById,
  expireElapsedPolls,
  findExistingAttachmentBySha256,
  deleteAttachmentRecordAndFile,
  recordMessageEditSnapshot,
  getMessageEditHistory,
  ensureServerBot,
  updateServerBotConfig,
  pruneRoleFromServerBot,
  getReactionRolePanels,
  getServerWarnings,
  addServerWarning,
  clearUserWarnings,
  addDmAllowedPair,
  deleteChannelAttachmentsSafely,
  deleteDmThreadAndAttachments,
  deleteServerCompletely,
  getDmAllowlist,
  getMemberAllRoleIds,
  getServerBans,
  isDmAllowedBetweenUsers,
  isUserBannedFromServer,
  lookupRevokedSessionNotice,
  removeDmAllowedPair,
  reorderServerRoles,
  revokeOtherSessionsOnPasswordChange,
  upsertReadState,
  getReadStateSnapshotForUser,
  mapAttachmentRow,
  setMemberRoles,
} from './src/server/db';
import {
  isSafeInlinePreviewMime,
  queryAdminAttachments,
} from './src/server/adminFileBrowser';
import {
  evaluateIncomingMessageForBot,
  handleBotCommandIfApplicable,
  handleBotMemberJoined,
  handleBotReactionRoleToggle,
  isPrivilegedRolePermissions,
  postBotModLog,
  postEncryptedBotMessage,
} from './src/server/botRuntime';
import { buildReactionRolePanelMarkdown } from './src/shared/botEngine';
import {
  getLiveMemorySnapshot,
  normalizeMemoryLimitMb,
  type MemorySnapshot,
} from './src/server/memoryLimiter';
import { validatePollInput } from './src/shared/chatEnhancements';
import { extractInviteCode } from './src/shared/inviteLinks';
import { formatRetentionLong, parseRetentionInput } from './src/shared/retentionPresets';
import { VoiceStateManager } from './src/server/voiceState';
import {
  normalizeCategoryName,
  normalizeChannelName,
  normalizeChannelType,
  normalizeForumTags,
} from './src/server/forumHelpers';
import {
  evaluateInviteStatus,
  normalizeCustomStatus,
  normalizePresenceStatus,
  normalizeReorderPayload,
  resolveChannelAccess,
  sanitizeRoleOverrides,
} from './src/server/channelAccess';
import {
  generateDesktopArchiveEntries,
  generateDesktopBundleFiles,
  getDesktopZipFilename,
  normalizeDesktopEngine,
  normalizeDesktopPlatform,
  normalizeDesktopServerUrl,
} from './src/server/desktopTemplates';
import {
  ANDROID_APP_VERSION,
  generateAndroidArchiveEntries,
  generateAndroidBundleFiles,
  getAndroidZipFilename,
} from './src/server/androidTemplates';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  generateInviteCode,
} from './src/server/cryptoServer';
import {
  ALLOWED_ICON_MIME_TYPES,
  CUSTOM_ICON_MAX_BYTES,
  CUSTOM_REACTION_MAX_BYTES,
  canActorManageRolePosition,
  canActorModerateMember,
  canCreateAccounts,
  canCreateServer,
  classifyReactionMediaKind,
  computeReorderedRolePositions,
  getHighestRolePosition,
  hasPermission,
  isMemberTimedOut,
  isValidGlobalRole,
  mergeRolePermissions,
  normalizeOptionalEmail,
  normalizeReactionName,
  resolveEffectivePermissions,
  resolveSafeChildPath,
  validateNasDirectoryPath,
  type HierarchyActor,
} from './src/server/permissions';
import {
  ThrottleStream,
  calculateCompressionStats,
  computeEffectiveBandwidthKbps,
} from './src/server/throttle';
import {
  generateDeployScript,
  generateDockerfile,
  generateDockerignore,
  generateEnvTemplate,
  generateTrueNasAutoUpdateComposeYaml,
  generateTrueNasComposeYaml,
  generateTrueNasReadme,
  shouldIncludePublicDeployEntry,
} from './src/server/truenasTemplates';
import {
  DEFAULT_GITHUB_REPO,
  buildAndroidUpdateManifest,
  buildDesktopUpdateManifest,
  buildServerUpdateStatus,
  clearUpdateCache,
  fetchVerifiedGithubReleaseResponse,
  isAllowedGithubDownloadUrl,
  normalizeGithubRepo,
} from './src/server/updates';

interface ZipArchiveInstance {
  on(event: 'error', listener: (err: Error) => void): this;
  pipe<T extends NodeJS.WritableStream>(destination: T): T;
  append(source: string | Buffer, data: { name: string; mode?: number }): this;
  file(filename: string, data: { name: string }): this;
  directory(
    dirpath: string,
    destpath: string | false,
    data?: ((entry: { name: string }) => { name: string } | false) | Record<string, unknown>
  ): this;
  finalize(): Promise<void>;
}

const ZipArchiveCtor = (
  archiverMod as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => ZipArchiveInstance;
  }
).ZipArchive;

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days (sliding)
const SESSION_SHORT_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours when "Keep me signed in" is unchecked
const SESSION_RENEW_WINDOW_MS = 1000 * 60 * 60 * 24 * 25; // Renew when < 25 days remain

const ctx = initDatabaseContext();
const app = express();
const httpServer = http.createServer(app);

app.set('trust proxy', true);
app.use(express.json({ limit: '4mb' }));

// Track active WebSocket clients & online users
interface AuthedSocket {
  ws: WebSocket;
  userId: string;
  username: string;
  sessionToken: string;
}

const activeSockets = new Set<AuthedSocket>();
const voiceState = new VoiceStateManager();
let activeFileTransfers = 0;

function getOnlineUserIds(): Set<string> {
  const ids = new Set<string>();
  for (const client of activeSockets) {
    if (client.ws.readyState === WebSocket.OPEN) {
      ids.add(client.userId);
    }
  }
  return ids;
}

function broadcastEvent(event: Record<string, unknown>, targetUserIds?: Set<string>): void {
  const payload = JSON.stringify(event);
  for (const client of activeSockets) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (targetUserIds && !targetUserIds.has(client.userId)) continue;
    client.ws.send(payload);
  }
}

function broadcastPresence(): void {
  broadcastEvent({
    type: 'presence:update',
    onlineUserIds: Array.from(getOnlineUserIds()),
  });
}

function broadcastVoiceChannelState(serverId: string, channelId: string): void {
  broadcastEvent({
    type: 'voice:state:update',
    serverId,
    channelId,
    participants: voiceState.getChannelParticipants(channelId),
  });
}

function hasAnyOpenSocketForUser(userId: string): boolean {
  for (const client of activeSockets) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}

// WebSocket server attached on same HTTP server (port 3000)
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

wss.on('connection', (ws) => {
  let authed: AuthedSocket | null = null;

  const authTimeout = setTimeout(() => {
    if (!authed) {
      ws.close(4001, 'Authentication timeout');
    }
  }, 15_000);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const session = lookupSessionUser(msg.token);
        if (!session) {
          const notice = lookupRevokedSessionNotice(ctx.db, msg.token);
          if (notice && notice.code === 'PASSWORD_CHANGED') {
            ws.send(
              JSON.stringify({
                type: 'auth:password_changed',
                code: notice.code,
                reason: notice.reason,
                username: notice.username,
              })
            );
            ws.close(4009, 'Password changed on another device');
            return;
          }
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid session' }));
          ws.close(4003, 'Unauthorized');
          return;
        }
        clearTimeout(authTimeout);
        authed = {
          ws,
          userId: session.id,
          username: session.username,
          sessionToken: msg.token,
        };
        activeSockets.add(authed);
        ws.send(
          JSON.stringify({
            type: 'auth:ok',
            userId: session.id,
            onlineUserIds: Array.from(getOnlineUserIds()),
            voiceStates: voiceState.getAllVoiceStates(),
          })
        );
        broadcastPresence();
      } else if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      } else if (authed && msg.type === 'voice:join' && typeof msg.channelId === 'string') {
        const channelId = msg.channelId;
        const ch = ctx.db
          .prepare('SELECT id, server_id, type, is_private, role_overrides_json FROM channels WHERE id = ?')
          .get(channelId) as
          | { id: string; server_id: string; type: string; is_private: number; role_overrides_json: string }
          | undefined;
        if (!ch || ch.type !== 'voice') {
          ws.send(JSON.stringify({ type: 'voice:error', error: 'Voice channel not found.' }));
          return;
        }
        const userRow = ctx.db
          .prepare('SELECT * FROM users WHERE id = ? AND status = ?')
          .get(authed.userId, 'active') as Record<string, unknown> | undefined;
        if (!userRow) return;
        const profile = mapUserRow(userRow, getOnlineUserIds());
        const access = getChannelAccessForUser(channelId, profile);
        const basePerms = resolveEffectivePermissions(
          profile.globalRole,
          access.perm.isOwner,
          access.perm.rolePermissions
        );
        if (!access.found || !access.perm.isMember || !access.canView || !basePerms.connectVoice) {
          ws.send(JSON.stringify({ type: 'voice:error', error: 'Not authorized to join this voice channel.' }));
          return;
        }
        if (isMemberTimedOut(access.perm.timedOutUntil)) {
          ws.send(JSON.stringify({ type: 'voice:error', error: 'You are currently timed out in this server.' }));
          return;
        }

        const joined = voiceState.join({
          userId: profile.id,
          username: profile.username,
          displayName: profile.displayName,
          avatarColor: profile.avatarColor,
          iconId: profile.iconId,
          serverId: ch.server_id,
          channelId: ch.id,
          muted: Boolean(msg.muted),
          deafened: Boolean(msg.deafened),
        });

        if (joined.previousChannelId && joined.previousChannelId !== ch.id && joined.previousServerId) {
          broadcastVoiceChannelState(joined.previousServerId, joined.previousChannelId);
          broadcastEvent({
            type: 'voice:peer:left',
            channelId: joined.previousChannelId,
            userId: profile.id,
          });
        }

        const participants = voiceState.getChannelParticipants(ch.id);
        broadcastVoiceChannelState(ch.server_id, ch.id);

        // Notify existing peers in the voice channel to initiate WebRTC audio handshakes
        const otherPeers = new Set(
          participants.filter((p) => p.userId !== profile.id).map((p) => p.userId)
        );
        if (otherPeers.size > 0) {
          broadcastEvent(
            {
              type: 'voice:peer:joined',
              channelId: ch.id,
              userId: profile.id,
              participant: joined.participant,
            },
            otherPeers
          );
        }
      } else if (authed && msg.type === 'voice:leave') {
        const left = voiceState.leave(authed.userId);
        if (left) {
          broadcastVoiceChannelState(left.serverId, left.channelId);
          broadcastEvent({
            type: 'voice:peer:left',
            channelId: left.channelId,
            userId: authed.userId,
          });
        }
      } else if (authed && msg.type === 'voice:update') {
        const updated = voiceState.updateState(authed.userId, {
          muted: typeof msg.muted === 'boolean' ? msg.muted : undefined,
          deafened: typeof msg.deafened === 'boolean' ? msg.deafened : undefined,
          speaking: typeof msg.speaking === 'boolean' ? msg.speaking : undefined,
          screenSharing: typeof msg.screenSharing === 'boolean' ? msg.screenSharing : undefined,
          screenQuality:
            msg.screenQuality === '720p30' || msg.screenQuality === '1080p30'
              ? msg.screenQuality
              : msg.screenQuality === null
                ? null
                : undefined,
        });
        if (updated) {
          broadcastVoiceChannelState(updated.serverId, updated.channelId);
        }
      } else if (
        authed &&
        msg.type === 'voice:signal' &&
        typeof msg.targetUserId === 'string' &&
        typeof msg.channelId === 'string' &&
        msg.signal &&
        typeof msg.signal === 'object'
      ) {
        const senderVoice = voiceState.getParticipant(authed.userId);
        const targetVoice = voiceState.getParticipant(msg.targetUserId);
        if (
          senderVoice &&
          targetVoice &&
          senderVoice.channelId === msg.channelId &&
          targetVoice.channelId === msg.channelId
        ) {
          broadcastEvent(
            {
              type: 'voice:signal',
              fromUserId: authed.userId,
              channelId: msg.channelId,
              signal: msg.signal,
            },
            new Set([msg.targetUserId])
          );
        }
      } else if (
        authed &&
        msg.type === 'voice:moderate' &&
        typeof msg.targetUserId === 'string' &&
        (msg.action === 'server_mute' || msg.action === 'move')
      ) {
        const targetVoice = voiceState.getParticipant(msg.targetUserId);
        if (!targetVoice) return;

        const actorRow = ctx.db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(authed.userId) as Record<string, unknown> | undefined;
        if (!actorRow) return;
        const actorProfile = mapUserRow(actorRow, getOnlineUserIds());
        const perm = getMemberPermissionContext(targetVoice.serverId, actorProfile);
        const canModerateVoice =
          perm.isMember &&
          (actorProfile.globalRole === 'admin' ||
            perm.isOwner ||
            hasPermission(actorProfile.globalRole, perm.isOwner, perm.rolePermissions, 'timeoutMembers') ||
            hasPermission(actorProfile.globalRole, perm.isOwner, perm.rolePermissions, 'kickMembers') ||
            hasPermission(actorProfile.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels'));

        if (!canModerateVoice) {
          ws.send(JSON.stringify({ type: 'voice:error', error: 'Missing permission to moderate voice participants.' }));
          return;
        }

        if (msg.action === 'server_mute') {
          const nextMuted = typeof msg.serverMuted === 'boolean' ? msg.serverMuted : !targetVoice.serverMuted;
          const updated = voiceState.setServerMuted(msg.targetUserId, nextMuted);
          if (updated) {
            broadcastVoiceChannelState(updated.serverId, updated.channelId);
            broadcastEvent(
              {
                type: 'voice:moderated',
                action: 'server_mute',
                serverMuted: nextMuted,
                channelId: updated.channelId,
                byDisplayName: actorProfile.displayName,
              },
              new Set([msg.targetUserId])
            );
          }
        } else if (msg.action === 'move' && typeof msg.targetChannelId === 'string') {
          const destCh = ctx.db
            .prepare('SELECT id, server_id, type, is_private, role_overrides_json FROM channels WHERE id = ?')
            .get(msg.targetChannelId) as
            | { id: string; server_id: string; type: string; is_private?: number; role_overrides_json?: string }
            | undefined;
          if (!destCh || destCh.server_id !== targetVoice.serverId || destCh.type !== 'voice') {
            ws.send(JSON.stringify({ type: 'voice:error', error: 'Destination must be a voice channel in the same server.' }));
            return;
          }
          const moved = voiceState.moveUser(msg.targetUserId, destCh.id);
          if (moved) {
            broadcastVoiceChannelState(targetVoice.serverId, moved.previousChannelId);
            broadcastVoiceChannelState(targetVoice.serverId, destCh.id);
            broadcastEvent({
              type: 'voice:peer:left',
              channelId: moved.previousChannelId,
              userId: msg.targetUserId,
            });
            broadcastEvent(
              {
                type: 'voice:moderated',
                action: 'move',
                targetChannelId: destCh.id,
                byDisplayName: actorProfile.displayName,
              },
              new Set([msg.targetUserId])
            );
          }
        }
      }
    } catch {
      // Ignore malformed frames
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimeout);
    if (authed) {
      const closedUserId = authed.userId;
      activeSockets.delete(authed);
      if (!hasAnyOpenSocketForUser(closedUserId)) {
        const left = voiceState.leave(closedUserId);
        if (left) {
          broadcastVoiceChannelState(left.serverId, left.channelId);
          broadcastEvent({
            type: 'voice:peer:left',
            channelId: left.channelId,
            userId: closedUserId,
          });
        }
      }
      broadcastPresence();
    }
  });
});

// Auth helper types
interface AuthedRequest extends Request {
  user?: UserProfile;
  sessionToken?: string;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function lookupSessionUser(token: string): UserProfile | null {
  const now = Date.now();
  const row = ctx.db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at, s.created_at AS session_created_at
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.status = 'active'`
    )
    .get(token, now) as (Record<string, unknown> & {
      session_expires_at?: number;
      session_created_at?: number;
    }) | undefined;

  if (!row) return null;

  // Sliding renewal for persistent ("Keep me signed in") sessions so active users stay signed in
  const expiresAt = Number(row.session_expires_at || 0);
  const createdAt = Number(row.session_created_at || 0);
  const isLongLived = expiresAt - createdAt > SESSION_SHORT_TTL_MS + 60_000;
  if (isLongLived && expiresAt - now < SESSION_RENEW_WINDOW_MS) {
    try {
      ctx.db
        .prepare('UPDATE sessions SET expires_at = ? WHERE token = ?')
        .run(now + SESSION_TTL_MS, token);
    } catch {
      // Non-fatal
    }
  }

  return mapUserRow(row, getOnlineUserIds());
}

function createSessionForUser(userId: string, req: Request, rememberMe = true): string {
  const token = generateSessionToken();
  const now = Date.now();
  const ttlMs = rememberMe ? SESSION_TTL_MS : SESSION_SHORT_TTL_MS;
  ctx.db
    .prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at, user_agent, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      token,
      userId,
      now,
      now + ttlMs,
      String(req.headers['user-agent'] || '').slice(0, 200),
      String(req.socket.remoteAddress || '')
    );
  return token;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const user = lookupSessionUser(token);
  if (!user) {
    const notice = lookupRevokedSessionNotice(ctx.db, token);
    if (notice) {
      res.status(401).json({
        error: notice.reason,
        code: notice.code,
        username: notice.username,
      });
      return;
    }
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

// Admin-only middleware: always accessible to authenticated Admin users from anywhere (no IP restrictions)
function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.user || req.user.globalRole !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}

function getMemberPermissionContext(
  serverId: string,
  user: UserProfile
): {
  isMember: boolean;
  isOwner: boolean;
  roleId: string | null;
  memberRoleIds: string[];
  timedOutUntil: number | null;
  rolePermissions: Partial<ServerPermissions> | null;
} {
  const srv = ctx.db
    .prepare('SELECT owner_id FROM servers WHERE id = ?')
    .get(serverId) as { owner_id: string } | undefined;

  if (!srv) {
    return {
      isMember: false,
      isOwner: false,
      roleId: null,
      memberRoleIds: [],
      timedOutUntil: null,
      rolePermissions: null,
    };
  }

  const membership = ctx.db
    .prepare(
      `SELECT sm.user_id, sm.role_id, sm.timed_out_until
       FROM server_members sm
       WHERE sm.server_id = ? AND sm.user_id = ?`
    )
    .get(serverId, user.id) as
    | { user_id: string; role_id: string | null; timed_out_until: number | null }
    | undefined;

  const isOwner = srv.owner_id === user.id;
  const memberRoleIds = getMemberAllRoleIds(ctx.db, serverId, user.id);

  if (user.globalRole === 'admin') {
    return {
      isMember: true,
      isOwner,
      roleId: membership?.role_id ? String(membership.role_id) : null,
      memberRoleIds,
      timedOutUntil: null,
      rolePermissions: FULL_ADMIN_PERMISSIONS,
    };
  }
  if (!membership) {
    return {
      isMember: false,
      isOwner: false,
      roleId: null,
      memberRoleIds: [],
      timedOutUntil: null,
      rolePermissions: null,
    };
  }

  let mergedRolePerms: Partial<ServerPermissions> | null = null;
  if (memberRoleIds.length > 0) {
    const placeholders = memberRoleIds.map(() => '?').join(',');
    const roleRows = ctx.db
      .prepare(
        `SELECT permissions_json FROM server_roles WHERE server_id = ? AND id IN (${placeholders})`
      )
      .all(serverId, ...memberRoleIds) as Array<{ permissions_json: string }>;
    mergedRolePerms = mergeRolePermissions(
      roleRows.map((r) => parseStoredPermissions(r.permissions_json))
    );
  }

  return {
    isMember: true,
    isOwner,
    roleId: membership.role_id ? String(membership.role_id) : null,
    memberRoleIds,
    timedOutUntil: membership.timed_out_until ? Number(membership.timed_out_until) : null,
    rolePermissions: mergedRolePerms,
  };
}

function getChannelAccessForUser(
  channelId: string,
  user: UserProfile
): {
  exists: boolean;
  found: boolean;
  serverId: string | null;
  channelType: string | null;
  isMember: boolean;
  canView: boolean;
  canSend: boolean;
  timedOutUntil: number | null;
  perm: ReturnType<typeof getMemberPermissionContext>;
} {
  const emptyPerm: ReturnType<typeof getMemberPermissionContext> = {
    isMember: false,
    isOwner: false,
    roleId: null,
    memberRoleIds: [],
    timedOutUntil: null,
    rolePermissions: null,
  };
  const ch = ctx.db
    .prepare(
      `SELECT c.server_id, c.type, c.is_private, c.role_overrides_json,
              cat.is_private AS cat_is_private, cat.role_overrides_json AS cat_role_overrides_json
       FROM channels c
       LEFT JOIN channel_categories cat ON cat.id = c.category_id
       WHERE c.id = ?`
    )
    .get(channelId) as
    | {
        server_id: string;
        type: string;
        is_private: number;
        role_overrides_json: string;
        cat_is_private: number | null;
        cat_role_overrides_json: string | null;
      }
    | undefined;
  if (!ch) {
    return {
      exists: false,
      found: false,
      serverId: null,
      channelType: null,
      isMember: false,
      canView: false,
      canSend: false,
      timedOutUntil: null,
      perm: emptyPerm,
    };
  }
  const perm = getMemberPermissionContext(ch.server_id, user);
  if (!perm.isMember) {
    return {
      exists: true,
      found: true,
      serverId: ch.server_id,
      channelType: ch.type,
      isMember: false,
      canView: false,
      canSend: false,
      timedOutUntil: null,
      perm,
    };
  }
  const basePermissions = resolveEffectivePermissions(user.globalRole, perm.isOwner, perm.rolePermissions);
  const access = resolveChannelAccess({
    globalRole: user.globalRole,
    isServerOwner: perm.isOwner,
    roleId: perm.roleId,
    memberRoleIds: perm.memberRoleIds,
    basePermissions,
    isPrivate: Boolean(Number(ch.is_private || 0)),
    roleOverrides: parseChannelOverrides(ch.role_overrides_json),
    categoryIsPrivate: Boolean(Number(ch.cat_is_private || 0)),
    categoryRoleOverrides: parseChannelOverrides(ch.cat_role_overrides_json),
  });
  return {
    exists: true,
    found: true,
    serverId: ch.server_id,
    channelType: ch.type,
    isMember: true,
    canView: access.canView,
    canSend: access.canSend,
    timedOutUntil: perm.timedOutUntil,
    perm,
  };
}

function validateOptionalIconId(iconId: unknown): { valid: boolean; value: string | null } {
  if (iconId === null || iconId === '') return { valid: true, value: null };
  if (typeof iconId !== 'string') return { valid: false, value: null };
  const row = ctx.db.prepare('SELECT id FROM icons WHERE id = ?').get(iconId);
  if (!row) return { valid: false, value: null };
  return { valid: true, value: iconId };
}

function normalizeServerPermissions(
  input?: Partial<ServerPermissions>,
  base: ServerPermissions = DEFAULT_MEMBER_PERMISSIONS
): ServerPermissions {
  return {
    administrator: Boolean(input?.administrator ?? base.administrator),
    viewChannels: Boolean(input?.viewChannels ?? base.viewChannels),
    manageServer: Boolean(input?.manageServer ?? base.manageServer),
    manageRoles: Boolean(input?.manageRoles ?? base.manageRoles),
    manageChannels: Boolean(input?.manageChannels ?? base.manageChannels),
    viewAuditLog: Boolean(input?.viewAuditLog ?? base.viewAuditLog),
    createInvites: Boolean(input?.createInvites ?? base.createInvites),
    manageBot: Boolean(input?.manageBot ?? base.manageBot),
    manageCustomReactions: Boolean(input?.manageCustomReactions ?? base.manageCustomReactions),
    kickMembers: Boolean(input?.kickMembers ?? base.kickMembers),
    banMembers: Boolean(input?.banMembers ?? base.banMembers),
    timeoutMembers: Boolean(input?.timeoutMembers ?? base.timeoutMembers),
    deleteMessages: Boolean(input?.deleteMessages ?? base.deleteMessages),
    manageThreads: Boolean(input?.manageThreads ?? base.manageThreads),
    sendMessages: Boolean(input?.sendMessages ?? base.sendMessages),
    sendMessagesInThreads: Boolean(input?.sendMessagesInThreads ?? base.sendMessagesInThreads),
    createForumThreads: Boolean(input?.createForumThreads ?? base.createForumThreads),
    uploadAttachments: Boolean(input?.uploadAttachments ?? base.uploadAttachments),
    embedLinks: Boolean(input?.embedLinks ?? base.embedLinks),
    addReactions: Boolean(input?.addReactions ?? base.addReactions),
    useExternalReactions: Boolean(input?.useExternalReactions ?? base.useExternalReactions),
    createPolls: Boolean(input?.createPolls ?? base.createPolls),
    pinMessages: Boolean(input?.pinMessages ?? base.pinMessages),
    mentionEveryone: Boolean(input?.mentionEveryone ?? base.mentionEveryone),
    readMessageHistory: Boolean(input?.readMessageHistory ?? base.readMessageHistory),
    connectVoice: Boolean(input?.connectVoice ?? base.connectVoice),
    speakVoice: Boolean(input?.speakVoice ?? base.speakVoice),
    shareScreen: Boolean(input?.shareScreen ?? base.shareScreen),
    muteMembers: Boolean(input?.muteMembers ?? base.muteMembers),
    deafenMembers: Boolean(input?.deafenMembers ?? base.deafenMembers),
    moveMembers: Boolean(input?.moveMembers ?? base.moveMembers),
  };
}

function validateReactionEmoji(emojiInput: string): { valid: boolean; clean: string; reason?: string } {
  const trimmed = (emojiInput || '').trim();
  if (!trimmed) return { valid: false, clean: '', reason: 'Reaction emoji or custom icon is required.' };
  if (trimmed.startsWith('custom:')) {
    const reactionId = trimmed.slice(7);
    const exists = ctx.db.prepare('SELECT id FROM custom_reactions WHERE id = ?').get(reactionId);
    if (!exists) {
      return { valid: false, clean: '', reason: 'Custom reaction icon does not exist.' };
    }
    return { valid: true, clean: `custom:${reactionId}` };
  }
  return { valid: true, clean: trimmed.slice(0, 16) };
}

function hasAnyAdmin(): boolean {
  const row = ctx.db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE global_role = 'admin'`)
    .get() as { cnt: number };
  return row.cnt > 0;
}

// ============================================================================
// Health & Auth Routes
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'RelayNAS', uptimeSec: Math.floor(process.uptime()) });
});

app.get('/api/auth/status', (_req, res) => {
  res.json({
    needsAdminSetup: !hasAnyAdmin(),
    adminPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    publicBaseUrl: ctx.config.cloudflareTunnelUrl || '',
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  if (hasAnyAdmin()) {
    res.status(409).json({ error: 'Administrator account has already been initialized.' });
    return;
  }

  const {
    username,
    displayName,
    email,
    password,
    publicKeyJwk,
    encryptedPrivateKey,
    keyFingerprint,
  } = req.body as Record<string, string>;

  const cleanUsername = (username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const emailCheck = normalizeOptionalEmail(email);
  const cleanEmail = emailCheck.email;
  const cleanDisplay = (displayName || cleanUsername).trim();

  if (cleanUsername.length < 3 || cleanUsername.length > 32) {
    res.status(400).json({ error: 'Username must be 3 to 32 alphanumeric characters.' });
    return;
  }
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.reason });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const now = Date.now();

  try {
    ctx.db
      .prepare(
        `INSERT INTO users (
          id, username, display_name, email, password_hash, global_role,
          avatar_color, bio, status, public_key_jwk, encrypted_private_key, key_fingerprint, created_at
        ) VALUES (?, ?, ?, ?, ?, 'admin', '#0095D5', 'TrueNAS Cluster Administrator', 'active', ?, ?, ?, ?)`
      )
      .run(
        id,
        cleanUsername,
        cleanDisplay,
        cleanEmail,
        hashPassword(password),
        publicKeyJwk || null,
        encryptedPrivateKey || null,
        keyFingerprint || null,
        now
      );

    const token = createSessionForUser(id, req);
    const userRow = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      token,
      user: mapUserRow(userRow, getOnlineUserIds()),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create admin account.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? 'Username or email is already taken.' : msg });
  }
});

// Public self-registration is permanently disabled; only administrators can create accounts.
app.post('/api/auth/register', (_req, res) => {
  res.status(403).json({
    error: 'Public account registration is disabled. Only an administrator can create accounts.',
  });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password, rememberMe } = req.body as {
    identifier?: string;
    password?: string;
    rememberMe?: boolean;
  };
  const cleanId = (identifier || '').trim().toLowerCase();

  if (!cleanId || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const row = ctx.db
    .prepare('SELECT * FROM users WHERE LOWER(username) = ? OR (email IS NOT NULL AND LOWER(email) = ?)')
    .get(cleanId, cleanId) as Record<string, unknown> | undefined;

  if (!row || Number(row.is_bot || 0) === 1) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (row.status === 'suspended') {
    res.status(403).json({ error: 'This account has been suspended by an administrator.' });
    return;
  }

  const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();
  const isEnvOverrideMatch =
    row.global_role === 'admin' &&
    Boolean(envAdminPasscode) &&
    password.length === envAdminPasscode!.length &&
    crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdminPasscode!));

  const validHash = verifyPassword(password, String(row.password_hash));

  if (!validHash && !isEnvOverrideMatch) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  const token = createSessionForUser(String(row.id), req, rememberMe !== false);
  res.json({
    token,
    user: mapUserRow(row, getOnlineUserIds()),
    encryptedPrivateKey: row.encrypted_private_key ? String(row.encrypted_private_key) : null,
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionToken) {
    ctx.db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
  }
  res.json({ ok: true });
});

function checkServerMemoryBudget(res?: Response): MemorySnapshot | null {
  const snap = getLiveMemorySnapshot(ctx.config.memoryLimitMb);
  if (snap.status === 'pressure' || snap.status === 'critical') {
    try {
      ctx.db.exec('PRAGMA shrink_memory');
    } catch {
      // ignore pragma error
    }
  }
  if (res && snap.status === 'critical') {
    const usedMb = Math.round(snap.rssBytes / (1024 * 1024));
    res.status(503).json({
      error: `RAM limiter active (${usedMb} MB / ${snap.limitMb} MB). Try again shortly or raise the RAM limit in Admin Console.`,
      code: 'MEMORY_LIMIT_EXCEEDED',
    });
    return null;
  }
  return snap;
}

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const sessionCountRow = ctx.db
    .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ? AND expires_at > ?')
    .get(req.user!.id, Date.now()) as { cnt: number };
  const mem = getLiveMemorySnapshot(ctx.config.memoryLimitMb);

  res.json({
    user: req.user,
    activeSessions: Number(sessionCountRow?.cnt || 1),
    memoryLimitMb: ctx.config.memoryLimitMb,
    clientMediaCacheMaxMb: mem.clientMediaCacheMaxMb,
  });
});

// Self-service account management (with optional email, avatar, banner, custom font & DM read receipts)
app.patch('/api/account/profile', requireAuth, (req: AuthedRequest, res) => {
  const {
    displayName,
    email,
    bio,
    avatarColor,
    iconId,
    bannerId,
    bannerColor,
    profileFont,
    dmReadReceipts,
    presenceStatus,
    customStatus,
    publicKeyJwk,
    encryptedPrivateKey,
    keyFingerprint,
  } = req.body as Record<string, unknown>;

  const cleanDisplay = (typeof displayName === 'string' ? displayName : req.user!.displayName).trim().slice(0, 48);
  const cleanBio = (typeof bio === 'string' ? bio : req.user!.bio).trim().slice(0, 180);
  const cleanColor =
    typeof avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(avatarColor)
      ? avatarColor
      : req.user!.avatarColor;
  const nextPresence =
    presenceStatus !== undefined
      ? normalizePresenceStatus(presenceStatus)
      : req.user!.presenceStatus;
  const nextCustomStatus =
    customStatus !== undefined
      ? normalizeCustomStatus(typeof customStatus === 'string' ? customStatus : '')
      : req.user!.customStatus;

  if (cleanDisplay.length < 2) {
    res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    return;
  }

  let nextEmail = req.user!.email;
  if (email !== undefined) {
    const emailCheck = normalizeOptionalEmail(typeof email === 'string' || email === null ? email : undefined);
    if (!emailCheck.valid) {
      res.status(400).json({ error: emailCheck.reason });
      return;
    }
    nextEmail = emailCheck.email;
  }

  let nextIconId = req.user!.iconId;
  if (iconId !== undefined) {
    const iconCheck = validateOptionalIconId(typeof iconId === 'string' || iconId === null ? iconId : undefined);
    if (!iconCheck.valid) {
      res.status(400).json({ error: 'Invalid profile icon ID.' });
      return;
    }
    nextIconId = iconCheck.value;
  }

  let nextBannerId = req.user!.bannerId ?? null;
  if (bannerId !== undefined) {
    const bannerCheck = validateOptionalIconId(
      typeof bannerId === 'string' || bannerId === null ? bannerId : undefined
    );
    if (!bannerCheck.valid) {
      res.status(400).json({ error: 'Invalid profile banner ID.' });
      return;
    }
    nextBannerId = bannerCheck.value;
  }

  let nextBannerColor = req.user!.bannerColor ?? null;
  if (bannerColor !== undefined) {
    if (bannerColor === null || bannerColor === '') {
      nextBannerColor = null;
    } else {
      const normalizedHex = normalizeOptionalHexColor(bannerColor);
      if (!normalizedHex) {
        res.status(400).json({ error: 'Invalid banner color. Use a 6-digit hex color.' });
        return;
      }
      nextBannerColor = normalizedHex;
    }
  }

  const nextProfileFont =
    profileFont !== undefined
      ? normalizeProfileFont(profileFont)
      : normalizeProfileFont(req.user!.profileFont);

  const nextDmReadReceipts =
    typeof dmReadReceipts === 'boolean'
      ? dmReadReceipts
      : req.user!.dmReadReceipts !== false;

  try {
    ctx.db
      .prepare(
        `UPDATE users
         SET display_name = ?, email = ?, bio = ?, avatar_color = ?, icon_id = ?,
             banner_id = ?, banner_color = ?, profile_font = ?, dm_read_receipts = ?,
             presence_status = ?, custom_status = ?,
             public_key_jwk = COALESCE(?, public_key_jwk),
             encrypted_private_key = COALESCE(?, encrypted_private_key),
             key_fingerprint = COALESCE(?, key_fingerprint)
         WHERE id = ?`
      )
      .run(
        cleanDisplay,
        nextEmail,
        cleanBio,
        cleanColor,
        nextIconId,
        nextBannerId,
        nextBannerColor,
        nextProfileFont,
        nextDmReadReceipts ? 1 : 0,
        nextPresence,
        nextCustomStatus,
        typeof publicKeyJwk === 'string' && publicKeyJwk ? publicKeyJwk : null,
        typeof encryptedPrivateKey === 'string' && encryptedPrivateKey ? encryptedPrivateKey : null,
        typeof keyFingerprint === 'string' && keyFingerprint ? keyFingerprint : null,
        req.user!.id
      );

    const updated = ctx.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.user!.id) as Record<string, unknown>;
    const mapped = mapUserRow(updated, getOnlineUserIds());
    broadcastEvent({ type: 'user:updated', user: mapped });
    broadcastPresence();
    res.json({ user: mapped });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update profile.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? 'That email address is already in use.' : msg });
  }
});

// Persist user's custom left server rail order
app.put('/api/users/me/server-order', requireAuth, (req: AuthedRequest, res) => {
  const { serverOrder } = req.body as { serverOrder?: unknown };
  if (!Array.isArray(serverOrder)) {
    res.status(400).json({ error: 'serverOrder must be an array of server IDs.' });
    return;
  }
  const cleanOrder = sanitizeServerOrderIds(serverOrder);
  ctx.db
    .prepare('UPDATE users SET server_order_json = ? WHERE id = ?')
    .run(JSON.stringify(cleanOrder), req.user!.id);
  res.json({ serverOrder: cleanOrder });
});

// Per-user channel & DM read states ("New Messages" divider + optional DM read checkmarks)
app.get('/api/read-states', requireAuth, (req: AuthedRequest, res) => {
  const snapshot = getReadStateSnapshotForUser(ctx.db, req.user!.id);
  res.json(snapshot);
});

app.post('/api/read-states', requireAuth, (req: AuthedRequest, res) => {
  const { scope, targetId, lastReadMessageId, lastReadAt } = req.body as {
    scope?: unknown;
    targetId?: unknown;
    lastReadMessageId?: unknown;
    lastReadAt?: unknown;
  };
  if (scope !== 'channel' && scope !== 'dm') {
    res.status(400).json({ error: 'scope must be "channel" or "dm".' });
    return;
  }
  const cleanTargetId = typeof targetId === 'string' ? targetId.trim() : '';
  if (!cleanTargetId) {
    res.status(400).json({ error: 'targetId is required.' });
    return;
  }

  let dmOtherUserId: string | null = null;
  if (scope === 'channel') {
    const access = getChannelAccessForUser(cleanTargetId, req.user!);
    if (!access.found) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (!access.canView) {
      res.status(403).json({ error: 'You do not have access to this channel.' });
      return;
    }
  } else {
    const thread = getDmThreadForParticipant(cleanTargetId, req.user!.id);
    if (!thread) {
      res.status(403).json({ error: 'Not authorized to update read state for this DM.' });
      return;
    }
    dmOtherUserId = thread.user_a_id === req.user!.id ? thread.user_b_id : thread.user_a_id;
  }

  const cleanMsgId =
    typeof lastReadMessageId === 'string' && lastReadMessageId.trim()
      ? lastReadMessageId.trim().slice(0, 64)
      : null;
  const parsedAt =
    typeof lastReadAt === 'number' && Number.isFinite(lastReadAt) && lastReadAt > 0
      ? Math.floor(lastReadAt)
      : Date.now();

  const saved = upsertReadState(ctx.db, req.user!.id, scope, cleanTargetId, cleanMsgId, parsedAt);

  if (scope === 'dm' && dmOtherUserId) {
    const selfEnabled = req.user!.dmReadReceipts !== false;
    if (selfEnabled) {
      broadcastEvent(
        {
          type: 'dm:read',
          threadId: cleanTargetId,
          userId: req.user!.id,
          lastReadMessageId: saved.lastReadMessageId,
          lastReadAt: saved.lastReadAt,
          enabled: true,
        },
        new Set([dmOtherUserId])
      );
    }
  }

  res.json({ ok: true, scope, targetId: cleanTargetId, ...saved });
});

app.post('/api/account/password', requireAuth, (req: AuthedRequest, res) => {
  const { currentPassword, newPassword, encryptedPrivateKey } = req.body as {
    currentPassword?: string;
    newPassword?: string;
    encryptedPrivateKey?: string;
  };

  if (!currentPassword || !newPassword || newPassword.length < 8) {
    res.status(400).json({ error: 'Provide current password and a new password of at least 8 characters.' });
    return;
  }

  const row = ctx.db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  ctx.db
    .prepare(
      `UPDATE users
       SET password_hash = ?, encrypted_private_key = COALESCE(?, encrypted_private_key)
       WHERE id = ?`
    )
    .run(hashPassword(newPassword), encryptedPrivateKey || null, req.user!.id);

  // Revoke all other logged-in sessions and notify other devices/windows to re-authenticate cleanly
  const reauthReason =
    'Your password and encryption key were updated on another device. Please sign in with your new password to re-sync encrypted messages.';
  const keepToken = req.sessionToken || '';
  const revokedTokens = revokeOtherSessionsOnPasswordChange(
    ctx.db,
    req.user!.id,
    keepToken,
    req.user!.username,
    reauthReason
  );

  let notifiedSockets = 0;
  const payload = JSON.stringify({
    type: 'auth:password_changed',
    code: 'PASSWORD_CHANGED',
    reason: reauthReason,
    username: req.user!.username,
  });
  for (const client of Array.from(activeSockets)) {
    if (client.userId !== req.user!.id) continue;
    if (keepToken && client.sessionToken === keepToken) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(payload);
        client.ws.close(4009, 'Password changed on another device');
        notifiedSockets += 1;
      } catch {
        // Ignore already-closing sockets
      }
    }
  }

  res.json({
    ok: true,
    revokedOtherSessions: revokedTokens.length,
    notifiedSockets,
  });
});

// ============================================================================
// Custom Icons (Profiles, Servers, Roles — Gzipped on NAS)
// ============================================================================

app.post('/api/icons', requireAuth, (req: AuthedRequest, res) => {
  if (!checkServerMemoryBudget(res)) return;
  const iconsDir = getIconsDir(ctx.config);
  let responded = false;
  let uploadedIcon: {
    id: string;
    mimeType: string;
    originalSize: number;
    compressedSize: number;
  } | null = null;
  let uploadError: { status: number; message: string } | null = null;
  const filePromises: Promise<void>[] = [];

  const busboy = Busboy({
    headers: req.headers,
    limits: {
      fileSize: CUSTOM_ICON_MAX_BYTES,
      files: 1,
      fields: 8,
    },
  });

  busboy.on('file', (_fieldname, fileStream, info) => {
    const mimeType = (info.mimeType || '').toLowerCase();
    if (!ALLOWED_ICON_MIME_TYPES.has(mimeType)) {
      uploadError = { status: 400, message: 'Unsupported icon format. Use PNG, JPEG, WebP, GIF, or AVIF.' };
      fileStream.resume();
      return;
    }

    const iconId = `ico_${crypto.randomUUID().slice(0, 14)}`;
    const storedFilename = `${iconId}.gz`;
    const destPath = resolveSafeChildPath(iconsDir, storedFilename);
    let exceeded = false;

    fileStream.on('limit', () => {
      exceeded = true;
      uploadError = { status: 413, message: 'Icon exceeds the 10 MB maximum size limit.' };
    });

    const p = (async () => {
      let originalSize = 0;
      let compressedSize = 0;
      let headerBuf = Buffer.alloc(0);
      let headerChecked = false;
      let invalidSignature = false;
      const isValidImageHeader = (buf: Buffer): boolean => {
        if (buf.length < 12) return false;
        const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
        const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
        const isGif = buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a';
        const isWebp = buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
        const isAvif = buf.subarray(4, 8).toString('ascii') === 'ftyp';
        return isPng || isJpeg || isGif || isWebp || isAvif;
      };
      const meterOrig = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          originalSize += chunk.length;
          if (!headerChecked) {
            headerBuf = Buffer.concat([headerBuf, chunk]).subarray(0, 16);
            if (headerBuf.length >= 12) {
              headerChecked = true;
              if (!isValidImageHeader(headerBuf)) {
                invalidSignature = true;
                uploadError = { status: 400, message: 'Uploaded file is not a valid PNG, JPEG, WebP, GIF, or AVIF image.' };
                cb(new Error('Invalid image signature'));
                return;
              }
            }
          }
          cb(null, chunk);
        },
        flush(cb) {
          if (!headerChecked && !isValidImageHeader(headerBuf)) {
            invalidSignature = true;
            uploadError = { status: 400, message: 'Uploaded file is not a valid PNG, JPEG, WebP, GIF, or AVIF image.' };
            cb(new Error('Invalid image signature'));
            return;
          }
          cb();
        },
      });
      const meterComp = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          compressedSize += chunk.length;
          cb(null, chunk);
        },
      });
      const gzip = zlib.createGzip({ level: 6 });
      const writeStream = fs.createWriteStream(destPath);

      try {
        await pipeline(fileStream, meterOrig, gzip, meterComp, writeStream);
      } catch {
        try {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        } catch {
          // ignore
        }
        return;
      }

      if (exceeded || invalidSignature || originalSize === 0) {
        try {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        } catch {
          // ignore
        }
        return;
      }

      ctx.db
        .prepare(
          `INSERT INTO icons (id, uploader_id, mime_type, original_size, compressed_size, stored_filename, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(iconId, req.user!.id, mimeType, originalSize, compressedSize, storedFilename, Date.now());

      uploadedIcon = { id: iconId, mimeType, originalSize, compressedSize };
    })();

    filePromises.push(p);
  });

  busboy.on('error', (err: Error) => {
    if (!responded) {
      responded = true;
      res.status(400).json({ error: `Icon upload failed: ${err.message}` });
    }
  });

  busboy.on('finish', async () => {
    await Promise.all(filePromises);
    if (responded) return;
    responded = true;
    if (uploadError) {
      res.status(uploadError.status).json({ error: uploadError.message });
      return;
    }
    if (!uploadedIcon) {
      res.status(400).json({ error: 'No valid icon image file was provided.' });
      return;
    }
    res.status(201).json({ icon: uploadedIcon });
  });

  req.pipe(busboy);
});

app.get('/api/icons/:iconId', requireAuth, async (req: AuthedRequest, res) => {
  const iconId = String(req.params.iconId);
  const row = ctx.db.prepare('SELECT * FROM icons WHERE id = ?').get(iconId) as
    | { mime_type: string; stored_filename: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Icon not found.' });
    return;
  }

  let filePath: string;
  try {
    filePath = resolveSafeChildPath(getIconsDir(ctx.config), row.stored_filename);
  } catch {
    res.status(400).json({ error: 'Invalid icon path.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Icon file missing on NAS.' });
    return;
  }

  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=86400');

  try {
    await pipeline(fs.createReadStream(filePath), zlib.createGunzip(), res);
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to stream icon.' });
    }
  }
});

// ============================================================================
// Custom Reaction Icons (Images, GIFs & Videos up to 100 MB, Gzipped on NAS)
// ============================================================================

function validateCustomReactionUsageForUser(
  user: UserProfile,
  emoji: string,
  targetScope: 'channel' | 'forum' | 'dm',
  targetServerId?: string | null
): { allowed: true } | { allowed: false; status: number; error: string } {
  const customId = extractCustomReactionId(emoji);
  if (!customId) {
    return { allowed: true };
  }

  const row = ctx.db
    .prepare('SELECT id, server_id FROM custom_reactions WHERE id = ?')
    .get(customId) as { id: string; server_id: string | null } | undefined;

  if (!row) {
    return { allowed: false, status: 404, error: 'Custom reaction not found.' };
  }

  const memberServerIds = getUserMemberServerIds(ctx.db, user.id);
  const ok = canUserUseCustomReactionInContext({
    reactionServerId: row.server_id ? String(row.server_id) : null,
    userGlobalRole: user.globalRole,
    memberServerIds,
    targetScope,
    targetServerId,
  });

  if (!ok) {
    return {
      allowed: false,
      status: 403,
      error: 'You do not have permission to use custom reactions from this server.',
    };
  }

  return { allowed: true };
}

app.get('/api/custom-reactions', requireAuth, (req: AuthedRequest, res) => {
  const serverId = typeof req.query.serverId === 'string' && req.query.serverId ? req.query.serverId : null;
  if (serverId && req.user!.globalRole !== 'admin') {
    const memberServerIds = getUserMemberServerIds(ctx.db, req.user!.id);
    if (!memberServerIds.has(serverId)) {
      res.status(403).json({ error: 'Not authorized to view custom reactions for this server.' });
      return;
    }
  }
  const reactions = getAccessibleCustomReactionsForUser(
    ctx.db,
    req.user!.id,
    req.user!.globalRole,
    serverId
  );
  res.json({ customReactions: reactions });
});

app.post('/api/custom-reactions', requireAuth, (req: AuthedRequest, res) => {
  if (!checkServerMemoryBudget(res)) return;
  const reactionsDir = getReactionsDir(ctx.config);
  let responded = false;
  let reactionNameRaw = '';
  let serverIdRaw: string | null = null;
  let uploadError: { status: number; message: string } | null = null;
  let createdReaction: CustomReaction | null = null;
  let savedFileMeta: {
    id: string;
    mimeType: string;
    mediaKind: 'image' | 'gif' | 'video';
    originalSize: number;
    compressedSize: number;
    compressionRatio: number;
    storedFilename: string;
    destPath: string;
    fallbackName: string;
  } | null = null;

  const filePromises: Promise<void>[] = [];

  const busboy = Busboy({
    headers: req.headers,
    limits: {
      fileSize: CUSTOM_REACTION_MAX_BYTES, // 100 MB cap
      files: 1,
      fields: 12,
    },
  });

  busboy.on('field', (name, val) => {
    if (name === 'name') reactionNameRaw = val;
    if (name === 'serverId') serverIdRaw = val.trim() || null;
  });

  busboy.on('file', (_fieldname, fileStream, info) => {
    const filename = path.basename(info.filename || 'reaction');
    const mimeType = (info.mimeType || 'application/octet-stream').toLowerCase();
    const mediaKind = classifyReactionMediaKind(mimeType, filename);

    if (!mediaKind) {
      uploadError = {
        status: 400,
        message: 'Unsupported reaction media. Upload an image (PNG, JPG, WebP, AVIF), GIF, or video (MP4, WebM, MOV, OGG) up to 100 MB.',
      };
      fileStream.resume();
      return;
    }

    const id = `cr_${crypto.randomUUID().slice(0, 12)}`;
    const storedFilename = `${id}.gz`;
    const destPath = resolveSafeChildPath(reactionsDir, storedFilename);
    let exceeded = false;

    fileStream.on('limit', () => {
      exceeded = true;
      uploadError = {
        status: 413,
        message: 'Custom reaction exceeds the 100 MB size limit.',
      };
    });

    const p = (async () => {
      activeFileTransfers += 1;
      try {
        const effectiveKbps = computeEffectiveBandwidthKbps(
          ctx.config.bandwidthLimitKbps,
          ctx.config.perConnectionLimitKbps,
          activeFileTransfers
        );

        let originalSize = 0;
        let compressedSize = 0;
        const meterOrig = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            originalSize += chunk.length;
            cb(null, chunk);
          },
        });
        const meterComp = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            compressedSize += chunk.length;
            cb(null, chunk);
          },
        });

        const throttle = new ThrottleStream(effectiveKbps);
        const gzip = zlib.createGzip({ level: 6 });
        const writeStream = fs.createWriteStream(destPath);

        try {
          await pipeline(fileStream, throttle, meterOrig, gzip, meterComp, writeStream);
        } catch {
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          } catch {
            // ignore
          }
          return;
        }

        if (exceeded || originalSize === 0) {
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          } catch {
            // ignore
          }
          return;
        }

        const stats = calculateCompressionStats(originalSize, compressedSize);
        savedFileMeta = {
          id,
          mimeType,
          mediaKind,
          originalSize,
          compressedSize,
          compressionRatio: stats.compressionRatio,
          storedFilename,
          destPath,
          fallbackName: filename.replace(/\.[^.]+$/, ''),
        };
      } finally {
        activeFileTransfers = Math.max(0, activeFileTransfers - 1);
      }
    })();

    filePromises.push(p);
  });

  busboy.on('error', (err: Error) => {
    if (!responded) {
      responded = true;
      res.status(400).json({ error: `Reaction upload failed: ${err.message}` });
    }
  });

  busboy.on('finish', async () => {
    await Promise.all(filePromises);
    if (responded) return;
    responded = true;

    const cleanupFile = () => {
      if (savedFileMeta && fs.existsSync(savedFileMeta.destPath)) {
        try {
          fs.unlinkSync(savedFileMeta.destPath);
        } catch {
          // ignore
        }
      }
    };

    if (uploadError) {
      cleanupFile();
      res.status(uploadError.status).json({ error: uploadError.message });
      return;
    }
    if (!savedFileMeta) {
      res.status(400).json({ error: 'No reaction media file was uploaded.' });
      return;
    }

    // Permission check: global reactions are admin-only; server reactions require manageCustomReactions
    if (!serverIdRaw) {
      if (
        !canUserUploadCustomReaction({
          targetServerId: null,
          userGlobalRole: req.user!.globalRole,
          isServerMember: false,
          isServerOwner: false,
          hasManageCustomReactions: false,
        })
      ) {
        cleanupFile();
        res.status(403).json({ error: 'Only administrators can upload global custom reactions.' });
        return;
      }
    } else {
      const perm = getMemberPermissionContext(serverIdRaw, req.user!);
      const allowedUpload = canUserUploadCustomReaction({
        targetServerId: serverIdRaw,
        userGlobalRole: req.user!.globalRole,
        isServerMember: perm.isMember,
        isServerOwner: perm.isOwner,
        hasManageCustomReactions: hasPermission(
          req.user!.globalRole,
          perm.isOwner,
          perm.rolePermissions,
          'manageCustomReactions'
        ),
      });
      if (!allowedUpload) {
        cleanupFile();
        res.status(403).json({ error: 'Missing permission: manageCustomReactions.' });
        return;
      }
    }

    const cleanName = normalizeReactionName(reactionNameRaw || savedFileMeta.fallbackName);
    const createdAt = Date.now();

    ctx.db
      .prepare(
        `INSERT INTO custom_reactions (
          id, server_id, name, uploader_id, mime_type, media_kind,
          original_size, compressed_size, compression_ratio, stored_filename, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        savedFileMeta.id,
        serverIdRaw,
        cleanName,
        req.user!.id,
        savedFileMeta.mimeType,
        savedFileMeta.mediaKind,
        savedFileMeta.originalSize,
        savedFileMeta.compressedSize,
        savedFileMeta.compressionRatio,
        savedFileMeta.storedFilename,
        createdAt
      );

    if (serverIdRaw) {
      recordAuditLog(
        ctx.db,
        serverIdRaw,
        req.user!.id,
        'custom_reaction.created',
        `Added custom ${savedFileMeta.mediaKind} reaction :${cleanName}:`
      );
    }

    createdReaction = {
      id: savedFileMeta.id,
      serverId: serverIdRaw,
      name: cleanName,
      uploaderId: req.user!.id,
      mimeType: savedFileMeta.mimeType,
      mediaKind: savedFileMeta.mediaKind,
      originalSize: savedFileMeta.originalSize,
      compressedSize: savedFileMeta.compressedSize,
      compressionRatio: savedFileMeta.compressionRatio,
      createdAt,
    };

    const reactionAudience = serverIdRaw
      ? getServerAudienceUserIds(ctx.db, serverIdRaw)
      : undefined;
    broadcastEvent({ type: 'custom-reaction:created', customReaction: createdReaction }, reactionAudience);
    res.status(201).json({ customReaction: createdReaction });
  });

  req.pipe(busboy);
});

app.get('/api/custom-reactions/:reactionId/media', requireAuth, async (req: AuthedRequest, res) => {
  const reactionId = String(req.params.reactionId);
  const row = ctx.db.prepare('SELECT * FROM custom_reactions WHERE id = ?').get(reactionId) as
    | {
        server_id: string | null;
        mime_type: string;
        stored_filename: string;
        compressed_size: number;
        original_size: number;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Custom reaction not found.' });
    return;
  }

  const reactionServerId = row.server_id ? String(row.server_id) : null;
  const memberServerIds = getUserMemberServerIds(ctx.db, req.user!.id);
  const canViewMedia =
    canUserAccessCustomReaction({
      reactionServerId,
      userGlobalRole: req.user!.globalRole,
      memberServerIds,
    }) || isCustomReactionUsedInUserDm(ctx.db, reactionId, req.user!.id);

  if (!canViewMedia) {
    res.status(403).json({ error: 'Not authorized to access this custom reaction media.' });
    return;
  }

  let filePath: string;
  try {
    filePath = resolveSafeChildPath(getReactionsDir(ctx.config), row.stored_filename);
  } catch {
    res.status(400).json({ error: 'Invalid reaction storage path.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Custom reaction media missing on NAS.' });
    return;
  }

  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-RelayNAS-Compressed-Bytes', String(row.compressed_size));
  res.setHeader('X-RelayNAS-Original-Bytes', String(row.original_size));

  activeFileTransfers += 1;
  try {
    const effectiveKbps = computeEffectiveBandwidthKbps(
      ctx.config.bandwidthLimitKbps,
      ctx.config.perConnectionLimitKbps,
      activeFileTransfers
    );
    await pipeline(
      fs.createReadStream(filePath),
      zlib.createGunzip(),
      new ThrottleStream(effectiveKbps),
      res
    );
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to stream custom reaction media.' });
    }
  } finally {
    activeFileTransfers = Math.max(0, activeFileTransfers - 1);
  }
});

app.delete('/api/custom-reactions/:reactionId', requireAuth, (req: AuthedRequest, res) => {
  const reactionId = String(req.params.reactionId);
  const row = ctx.db.prepare('SELECT * FROM custom_reactions WHERE id = ?').get(reactionId) as
    | { id: string; server_id: string | null; uploader_id: string; name: string; stored_filename: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Custom reaction not found.' });
    return;
  }

  let allowed = req.user!.globalRole === 'admin' || row.uploader_id === req.user!.id;
  if (!allowed && row.server_id) {
    const perm = getMemberPermissionContext(row.server_id, req.user!);
    allowed =
      perm.isMember &&
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageCustomReactions');
  }

  if (!allowed) {
    res.status(403).json({ error: 'Missing permission to delete this custom reaction.' });
    return;
  }

  try {
    const target = resolveSafeChildPath(getReactionsDir(ctx.config), row.stored_filename);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // ignore missing file
  }

  ctx.db.prepare('DELETE FROM message_reactions WHERE emoji = ?').run(`custom:${reactionId}`);
  ctx.db.prepare('DELETE FROM dm_reactions WHERE emoji = ?').run(`custom:${reactionId}`);
  ctx.db.prepare('DELETE FROM forum_post_reactions WHERE emoji = ?').run(`custom:${reactionId}`);
  ctx.db.prepare('DELETE FROM custom_reactions WHERE id = ?').run(reactionId);

  if (row.server_id) {
    recordAuditLog(ctx.db, row.server_id, req.user!.id, 'custom_reaction.deleted', `Removed custom reaction :${row.name}:`);
  }

  const deleteAudience = row.server_id
    ? getServerAudienceUserIds(ctx.db, row.server_id)
    : undefined;
  broadcastEvent({ type: 'custom-reaction:deleted', reactionId }, deleteAudience);
  res.json({ ok: true });
});

// ============================================================================
// Direct Messages (Private 1-on-1 E2EE Threads)
// ============================================================================

app.get('/api/users/directory', requireAuth, (req: AuthedRequest, res) => {
  const onlineIds = getOnlineUserIds();
  const rows = ctx.db
    .prepare(
      `SELECT * FROM users WHERE status = 'active' AND COALESCE(is_bot, 0) = 0 AND id != ? ORDER BY display_name ASC`
    )
    .all(req.user!.id) as Record<string, unknown>[];
  const mappedUsers = rows
    .map((r) => mapUserRow(r, onlineIds))
    .filter((u) => isDmAllowedBetweenUsers(ctx, req.user!, u));
  res.json({ users: mappedUsers, dmRestricted: Boolean(ctx.config.dmRestricted) });
});

app.get('/api/users/:userId/profile', requireAuth, (req: AuthedRequest, res) => {
  const targetUserId = String(req.params.userId);
  const serverId = typeof req.query.serverId === 'string' && req.query.serverId.trim()
    ? req.query.serverId.trim()
    : null;

  const row = ctx.db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(targetUserId) as Record<string, unknown> | undefined;

  if (!row || (String(row.status) !== 'active' && req.user!.globalRole !== 'admin')) {
    res.status(404).json({ error: 'User profile not found.' });
    return;
  }

  const onlineIds = getOnlineUserIds();
  const mapped = mapUserRow(row, onlineIds);

  const sharedRows = ctx.db
    .prepare(
      `SELECT s.id, s.name, s.icon_text, s.icon_id
       FROM servers s
       INNER JOIN server_members m1 ON m1.server_id = s.id AND m1.user_id = ?
       INNER JOIN server_members m2 ON m2.server_id = s.id AND m2.user_id = ?
       ORDER BY s.name ASC`
    )
    .all(req.user!.id, targetUserId) as Array<{
    id: string;
    name: string;
    icon_text: string;
    icon_id: string | null;
  }>;

  let serverRole: PublicUserProfile['serverRole'] = null;
  if (serverId) {
    const requesterPerm = getMemberPermissionContext(serverId, req.user!);
    if (requesterPerm.isMember || req.user!.globalRole === 'admin') {
      const srvRow = ctx.db
        .prepare(
          `SELECT s.id AS server_id, s.name AS server_name, s.owner_id,
                  sm.role_id, sm.joined_at, sm.timed_out_until,
                  sr.name AS role_name, sr.color AS role_color, sr.icon_id AS role_icon_id
           FROM servers s
           INNER JOIN server_members sm ON sm.server_id = s.id AND sm.user_id = ?
           LEFT JOIN server_roles sr ON sr.id = sm.role_id
           WHERE s.id = ?`
        )
        .get(targetUserId, serverId) as
        | {
            server_id: string;
            server_name: string;
            owner_id: string;
            role_id: string | null;
            joined_at: number;
            timed_out_until: number | null;
            role_name: string | null;
            role_color: string | null;
            role_icon_id: string | null;
          }
        | undefined;

      if (srvRow) {
        const extraRows = ctx.db
          .prepare(
            `SELECT sr.id, sr.name, sr.color, sr.icon_id
             FROM server_member_roles smr
             INNER JOIN server_roles sr ON sr.id = smr.role_id
             WHERE smr.server_id = ? AND smr.user_id = ?
             ORDER BY sr.position DESC, sr.name ASC`
          )
          .all(serverId, targetUserId) as Array<{
          id: string;
          name: string;
          color: string;
          icon_id: string | null;
        }>;
        const extraRoles = extraRows
          .filter((er) => er.id !== srvRow.role_id)
          .map((er) => ({
            id: String(er.id),
            name: String(er.name),
            color: String(er.color || '#94A3B8'),
            iconId: er.icon_id ? String(er.icon_id) : null,
          }));
        serverRole = {
          serverId: srvRow.server_id,
          serverName: srvRow.server_name,
          roleId: srvRow.role_id,
          roleName: srvRow.role_name,
          roleColor: srvRow.role_color,
          roleIconId: srvRow.role_icon_id,
          extraRoles,
          isOwner: srvRow.owner_id === targetUserId,
          joinedAt: Number(srvRow.joined_at),
          timedOutUntil: srvRow.timed_out_until ? Number(srvRow.timed_out_until) : null,
        };
      }
    }
  }

  let resolvedOnline = Boolean(mapped.online);
  let resolvedCustomStatus = mapped.customStatus;
  let resolvedSharedServers = sharedRows.map((s) => ({
    id: s.id,
    name: s.name,
    iconText: s.icon_text,
    iconId: s.icon_id,
  }));

  if (mapped.isBot) {
    const botRow = ctx.db
      .prepare(
        `SELECT sb.server_id, sb.enabled, sb.prefix, sb.avatar_color,
                s.name AS server_name, s.icon_text, s.icon_id
         FROM server_bots sb
         INNER JOIN servers s ON s.id = sb.server_id
         WHERE sb.bot_user_id = ?`
      )
      .get(targetUserId) as
      | {
          server_id: string;
          enabled: number;
          prefix: string;
          avatar_color: string;
          server_name: string;
          icon_text: string;
          icon_id: string | null;
        }
      | undefined;

    if (botRow) {
      resolvedOnline = Boolean(Number(botRow.enabled || 0));
      resolvedCustomStatus = resolvedOnline
        ? `Prefix ${botRow.prefix || '!'} · Server Bot`
        : 'Disabled';

      const requesterPerm = getMemberPermissionContext(botRow.server_id, req.user!);
      if (requesterPerm.isMember || req.user!.globalRole === 'admin') {
        if (!serverId || serverId === botRow.server_id) {
          const botRoleRows = ctx.db
            .prepare(
              `SELECT sr.id, sr.name, sr.color, sr.icon_id
               FROM server_member_roles smr
               INNER JOIN server_roles sr ON sr.id = smr.role_id
               WHERE smr.server_id = ? AND smr.user_id = ?
               ORDER BY sr.position DESC, sr.name ASC`
            )
            .all(botRow.server_id, targetUserId) as Array<{
            id: string;
            name: string;
            color: string;
            icon_id: string | null;
          }>;
          const primaryBotRole = botRoleRows[0] || null;
          const extraBotRoles = botRoleRows.slice(1).map((er) => ({
            id: String(er.id),
            name: String(er.name),
            color: String(er.color || '#94A3B8'),
            iconId: er.icon_id ? String(er.icon_id) : null,
          }));
          serverRole = {
            serverId: botRow.server_id,
            serverName: botRow.server_name,
            roleId: primaryBotRole ? primaryBotRole.id : null,
            roleName: primaryBotRole ? primaryBotRole.name : 'Server Bot',
            roleColor: primaryBotRole ? primaryBotRole.color : botRow.avatar_color || mapped.avatarColor,
            roleIconId: primaryBotRole ? primaryBotRole.icon_id : null,
            extraRoles: extraBotRoles,
            isOwner: false,
            joinedAt: mapped.createdAt,
            timedOutUntil: null,
          };
        }
        if (!resolvedSharedServers.some((s) => s.id === botRow.server_id)) {
          resolvedSharedServers = [
            ...resolvedSharedServers,
            {
              id: botRow.server_id,
              name: botRow.server_name,
              iconText: botRow.icon_text,
              iconId: botRow.icon_id,
            },
          ];
        }
      }
    }
  }

  const profile: PublicUserProfile = {
    id: mapped.id,
    username: mapped.username,
    displayName: mapped.displayName,
    globalRole: mapped.globalRole,
    avatarColor: mapped.avatarColor,
    iconId: mapped.iconId,
    bannerId: mapped.bannerId ?? null,
    bannerColor: mapped.bannerColor ?? null,
    profileFont: mapped.profileFont ?? 'default',
    bio: mapped.bio,
    presenceStatus: mapped.presenceStatus,
    customStatus: resolvedCustomStatus,
    online: resolvedOnline,
    isBot: Boolean(mapped.isBot),
    keyFingerprint: mapped.keyFingerprint,
    createdAt: mapped.createdAt,
    serverRole,
    sharedServers: resolvedSharedServers,
  };

  res.json({ profile });
});

app.get('/api/dms', requireAuth, (req: AuthedRequest, res) => {
  const threads = getDmThreadsForUser(ctx.db, req.user!.id, getOnlineUserIds());
  res.json({ threads });
});

app.post('/api/dms', requireAuth, (req: AuthedRequest, res) => {
  const { targetUserId, createNew, title } = req.body as {
    targetUserId?: string;
    createNew?: boolean;
    title?: string;
  };
  if (!targetUserId || targetUserId === req.user!.id) {
    res.status(400).json({ error: 'Select another active user to start a direct message.' });
    return;
  }

  const target = ctx.db
    .prepare(`SELECT id, global_role FROM users WHERE id = ? AND status = 'active' AND COALESCE(is_bot, 0) = 0`)
    .get(targetUserId) as { id: string; global_role: GlobalRole } | undefined;

  if (!target) {
    res.status(404).json({ error: 'Recipient user not found.' });
    return;
  }

  if (!isDmAllowedBetweenUsers(ctx, req.user!, { id: target.id, globalRole: target.global_role })) {
    res.status(403).json({
      error: 'Direct messages are restricted by the administrator. You can only message approved contacts.',
    });
    return;
  }

  const onlineIds = getOnlineUserIds();
  const threadForRequester = getOrCreateDmThread(ctx.db, req.user!.id, targetUserId, onlineIds, {
    createNew: Boolean(createNew),
    title,
  });
  const threadForTarget = getDmThreadsForUser(ctx.db, targetUserId, onlineIds).find(
    (t) => t.id === threadForRequester.id
  );

  if (threadForTarget) {
    broadcastEvent({ type: 'dm:thread:updated', thread: threadForTarget }, new Set([targetUserId]));
  }
  res.status(201).json({ thread: threadForRequester });
});

app.patch('/api/dms/:threadId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to edit this private conversation.' });
    return;
  }
  const { title, autoDeleteMinutes } = req.body as {
    title?: string;
    autoDeleteMinutes?: number | string | null;
  };

  if (typeof title === 'string') {
    const cleanTitle = title.trim().slice(0, 60);
    ctx.db.prepare('UPDATE dm_threads SET title = ? WHERE id = ?').run(cleanTitle, threadId);
  }

  let retentionUpdated = false;
  if (autoDeleteMinutes !== undefined) {
    const parsed = parseRetentionInput(autoDeleteMinutes);
    if (!parsed.valid) {
      res.status(400).json({ error: 'Invalid cleanup time value.' });
      return;
    }
    const normalized = parsed.value !== null && parsed.value > 0 ? parsed.value : 0;
    ctx.db
      .prepare('UPDATE dm_threads SET auto_delete_minutes = ? WHERE id = ?')
      .run(normalized, threadId);
    retentionUpdated = true;
  }

  const participants = new Set([thread.user_a_id, thread.user_b_id]);
  if (retentionUpdated) {
    const sweep = runRetentionSweep(ctx);
    if (sweep.purgedDmMessageIds.length > 0) {
      broadcastEvent(
        {
          type: 'dm:messages:purged',
          threadId,
          purgedMessageIds: sweep.purgedDmMessageIds,
        },
        participants
      );
    }
  }

  const onlineIds = getOnlineUserIds();
  const otherId = thread.user_a_id === req.user!.id ? thread.user_b_id : thread.user_a_id;
  const threadForRequester = getDmThreadsForUser(ctx.db, req.user!.id, onlineIds).find(
    (t) => t.id === threadId
  );
  const threadForOther = getDmThreadsForUser(ctx.db, otherId, onlineIds).find(
    (t) => t.id === threadId
  );
  if (threadForOther) {
    broadcastEvent({ type: 'dm:thread:updated', thread: threadForOther }, new Set([otherId]));
  }
  res.json({ thread: threadForRequester });
});

app.delete('/api/dms/:threadId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to delete this private conversation.' });
    return;
  }

  const removed = deleteDmThreadAndAttachments(ctx, threadId);
  if (!removed.deleted) {
    res.status(404).json({ error: 'Private conversation not found.' });
    return;
  }

  const participants = new Set([thread.user_a_id, thread.user_b_id]);
  broadcastEvent({ type: 'dm:thread:deleted', threadId }, participants);
  res.json({ ok: true, threadId, purgedAttachmentFiles: removed.purgedAttachmentFiles });
});

function getDmThreadForParticipant(
  threadId: string,
  userId: string
): { id: string; user_a_id: string; user_b_id: string } | null {
  const row = ctx.db
    .prepare('SELECT id, user_a_id, user_b_id FROM dm_threads WHERE id = ? AND (user_a_id = ? OR user_b_id = ?)')
    .get(threadId, userId, userId) as { id: string; user_a_id: string; user_b_id: string } | undefined;
  return row || null;
}

app.get('/api/dms/:threadId/messages', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to access this private conversation.' });
    return;
  }
  const messages = getDmMessages(ctx.db, threadId, 150);
  res.json({ messages });
});

app.post('/api/dms/:threadId/messages', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to message this private conversation.' });
    return;
  }

  const otherId = thread.user_a_id === req.user!.id ? thread.user_b_id : thread.user_a_id;
  const otherRow = ctx.db
    .prepare('SELECT id, global_role FROM users WHERE id = ?')
    .get(otherId) as { id: string; global_role: GlobalRole } | undefined;
  if (
    otherRow &&
    !isDmAllowedBetweenUsers(ctx, req.user!, { id: otherRow.id, globalRole: otherRow.global_role })
  ) {
    res.status(403).json({
      error: 'Direct messages with this user are currently restricted by the administrator.',
    });
    return;
  }

  const { ciphertext, iv, algorithm, keyFingerprint, attachmentIds, replyToMessageId } = req.body as {
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
    attachmentIds?: string[];
    replyToMessageId?: string | null;
  };

  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted DM payload (ciphertext, iv, keyFingerprint) is required.' });
    return;
  }

  let validReplyId: string | null = null;
  if (typeof replyToMessageId === 'string' && replyToMessageId.trim()) {
    const refMsg = ctx.db
      .prepare('SELECT id FROM dm_messages WHERE id = ? AND thread_id = ?')
      .get(replyToMessageId.trim(), threadId) as { id: string } | undefined;
    if (refMsg) validReplyId = refMsg.id;
  }

  const msgId = `dmm_${crypto.randomUUID().slice(0, 14)}`;
  const now = Date.now();

  ctx.db
    .prepare(
      `INSERT INTO dm_messages (
        id, thread_id, author_id, ciphertext, iv, algorithm, key_fingerprint, reply_to_message_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(msgId, threadId, req.user!.id, ciphertext, iv, algorithm || 'AES-256-GCM', keyFingerprint, validReplyId, now);

  ctx.db.prepare('UPDATE dm_threads SET last_message_at = ? WHERE id = ?').run(now, threadId);

  if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
    const linkStmt = ctx.db.prepare(
      'UPDATE attachments SET message_id = ? WHERE id = ? AND dm_thread_id = ? AND uploader_id = ?'
    );
    for (const attId of attachmentIds) {
      linkStmt.run(msgId, String(attId), threadId, req.user!.id);
    }
  }

  const messages = getDmMessages(ctx.db, threadId, 150);
  const created = messages.find((m) => m.id === msgId);
  const participants = new Set([thread.user_a_id, thread.user_b_id]);

  broadcastEvent({ type: 'dm:created', threadId, message: created }, participants);
  res.status(201).json({ message: created });
});

app.patch('/api/dms/:threadId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const messageId = String(req.params.messageId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to access this DM thread.' });
    return;
  }

  const msg = ctx.db
    .prepare(
      `SELECT id, author_id, ciphertext, iv, algorithm, key_fingerprint, created_at, edited_at
       FROM dm_messages
       WHERE id = ? AND thread_id = ?`
    )
    .get(messageId, threadId) as
    | {
        id: string;
        author_id: string;
        ciphertext: string;
        iv: string;
        algorithm: string;
        key_fingerprint: string;
        created_at: number;
        edited_at: number | null;
      }
    | undefined;
  if (!msg) {
    res.status(404).json({ error: 'DM message not found.' });
    return;
  }
  if (msg.author_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only edit your own private messages.' });
    return;
  }

  const { ciphertext, iv, algorithm, keyFingerprint } = req.body as {
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
  };
  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted message payload is required.' });
    return;
  }

  // Archive the previous encrypted ciphertext before overwriting (zero-knowledge edit history)
  recordMessageEditSnapshot(ctx.db, {
    messageId,
    scope: 'dm',
    ciphertext: msg.ciphertext,
    iv: msg.iv,
    algorithm: msg.algorithm || 'AES-256-GCM',
    keyFingerprint: msg.key_fingerprint,
    editedAt: msg.edited_at ?? msg.created_at,
  });

  const editedAt = Date.now();
  ctx.db
    .prepare(
      `UPDATE dm_messages
       SET ciphertext = ?, iv = ?, algorithm = ?, key_fingerprint = ?, edited_at = ?
       WHERE id = ? AND thread_id = ?`
    )
    .run(ciphertext, iv, algorithm || 'AES-256-GCM', keyFingerprint, editedAt, messageId, threadId);

  const messages = getDmMessages(ctx.db, threadId, 150);
  const updated = messages.find((m) => m.id === messageId);
  const participants = new Set([thread.user_a_id, thread.user_b_id]);
  broadcastEvent({ type: 'dm:updated', threadId, message: updated }, participants);
  res.json({ message: updated });
});

app.get('/api/dms/:threadId/messages/:messageId/history', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const messageId = String(req.params.messageId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to access this DM thread.' });
    return;
  }

  const exists = ctx.db
    .prepare('SELECT id FROM dm_messages WHERE id = ? AND thread_id = ?')
    .get(messageId, threadId) as { id: string } | undefined;
  if (!exists) {
    res.status(404).json({ error: 'DM message not found.' });
    return;
  }

  const history = getMessageEditHistory(ctx.db, 'dm', messageId);
  res.json({ history });
});

app.delete('/api/dms/:threadId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const messageId = String(req.params.messageId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to access this DM thread.' });
    return;
  }

  const msg = ctx.db
    .prepare('SELECT id, author_id FROM dm_messages WHERE id = ? AND thread_id = ?')
    .get(messageId, threadId) as { id: string; author_id: string } | undefined;

  if (!msg) {
    res.status(404).json({ error: 'DM message not found.' });
    return;
  }
  if (msg.author_id !== req.user!.id && req.user!.globalRole !== 'admin') {
    res.status(403).json({ error: 'You can only delete your own private messages.' });
    return;
  }

  const attachRows = ctx.db
    .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
    .all(messageId) as Array<{ id: string; stored_filename: string }>;

  for (const a of attachRows) {
    deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, a.id, a.stored_filename);
  }

  ctx.db.prepare('DELETE FROM dm_messages WHERE id = ?').run(messageId);
  const participants = new Set([thread.user_a_id, thread.user_b_id]);
  broadcastEvent({ type: 'dm:deleted', threadId, messageId }, participants);
  res.json({ ok: true });
});

app.post('/api/dm-messages/:messageId/reactions', requireAuth, (req: AuthedRequest, res) => {
  const messageId = String(req.params.messageId);
  const { emoji } = req.body as { emoji?: string };
  const emojiCheck = validateReactionEmoji(emoji || '');
  if (!emojiCheck.valid) {
    res.status(400).json({ error: emojiCheck.reason });
    return;
  }

  const msg = ctx.db
    .prepare('SELECT id, thread_id FROM dm_messages WHERE id = ?')
    .get(messageId) as { id: string; thread_id: string } | undefined;

  if (!msg) {
    res.status(404).json({ error: 'DM message not found.' });
    return;
  }

  const thread = getDmThreadForParticipant(msg.thread_id, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to react to this private message.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT 1 FROM dm_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(messageId, req.user!.id, emojiCheck.clean);

  if (existing) {
    ctx.db
      .prepare('DELETE FROM dm_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .run(messageId, req.user!.id, emojiCheck.clean);
  } else {
    const accessCheck = validateCustomReactionUsageForUser(req.user!, emojiCheck.clean, 'dm', null);
    if (!accessCheck.allowed) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }
    ctx.db
      .prepare('INSERT INTO dm_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
      .run(messageId, req.user!.id, emojiCheck.clean, Date.now());
  }

  const reactRows = ctx.db
    .prepare(
      `SELECT r.emoji, r.user_id, u.username
       FROM dm_reactions r
       INNER JOIN users u ON u.id = r.user_id
       WHERE r.message_id = ?
       ORDER BY r.created_at ASC`
    )
    .all(messageId) as Array<{ emoji: string; user_id: string; username: string }>;

  const reactions = groupReactions(reactRows);
  const participants = new Set([thread.user_a_id, thread.user_b_id]);
  broadcastEvent({ type: 'dm:reaction:updated', threadId: msg.thread_id, messageId, reactions }, participants);
  res.json({ reactions });
});

// ============================================================================
// Servers, Channels, Roles, Members & Audit Logs Routes
// ============================================================================

app.get('/api/servers', requireAuth, (req: AuthedRequest, res) => {
  const servers = getServersForUser(ctx.db, req.user!.id, req.user!.globalRole);
  res.json({ servers });
});

// Admin or User+ can create servers
app.post('/api/servers', requireAuth, (req: AuthedRequest, res) => {
  if (!canCreateServer(req.user!.globalRole)) {
    res.status(403).json({
      error: 'Only Administrator or User+ accounts can create new servers.',
    });
    return;
  }

  const {
    id: clientServerId,
    name,
    description,
    iconText,
    iconId,
    inviteCode: clientInviteCode,
    roomKeyWrapped,
    keyFingerprint,
    autoDeleteMinutes,
  } = req.body as Record<string, unknown>;

  const cleanName = String(name || '').trim().slice(0, 48);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Server name must be at least 2 characters.' });
    return;
  }
  if (!roomKeyWrapped || !keyFingerprint) {
    res.status(400).json({ error: 'Client-generated E2EE room key envelope is required.' });
    return;
  }

  let validatedIconId: string | null = null;
  if (iconId !== undefined) {
    const check = validateOptionalIconId(iconId);
    if (!check.valid) {
      res.status(400).json({ error: 'Invalid server icon ID.' });
      return;
    }
    validatedIconId = check.value;
  }

  const serverId =
    typeof clientServerId === 'string' && /^srv_[a-zA-Z0-9_-]{6,32}$/.test(clientServerId)
      ? clientServerId
      : `srv_${crypto.randomUUID().slice(0, 12)}`;

  const inviteCode =
    typeof clientInviteCode === 'string' && clientInviteCode.trim().length >= 6
      ? clientInviteCode.trim().toUpperCase().slice(0, 24)
      : generateInviteCode();

  const cleanIcon =
    String(iconText || '')
      .trim()
      .toUpperCase()
      .slice(0, 3) ||
    cleanName
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

  const ttl =
    autoDeleteMinutes !== null && autoDeleteMinutes !== undefined && autoDeleteMinutes !== ''
      ? Math.max(0, Number(autoDeleteMinutes))
      : null;

  const now = Date.now();
  ctx.db
    .prepare(
      `INSERT INTO servers (
        id, name, icon_text, icon_id, description, owner_id, auto_delete_minutes,
        invite_code, room_key_wrapped, key_fingerprint, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      serverId,
      cleanName,
      cleanIcon,
      validatedIconId,
      String(description || '').trim().slice(0, 180),
      req.user!.id,
      ttl,
      inviteCode,
      String(roomKeyWrapped),
      String(keyFingerprint).slice(0, 32),
      now
    );

  const modRoleId = `role_${crypto.randomUUID().slice(0, 10)}`;
  const memberRoleId = `role_${crypto.randomUUID().slice(0, 10)}`;
  const roRoleId = `role_${crypto.randomUUID().slice(0, 10)}`;

  ctx.db
    .prepare(
      `INSERT INTO server_roles (id, server_id, name, color, position, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      modRoleId,
      serverId,
      'Moderator',
      '#22A7E0',
      2,
      JSON.stringify({ ...FULL_ADMIN_PERMISSIONS, manageRoles: false, manageServer: false })
    );
  ctx.db
    .prepare(
      `INSERT INTO server_roles (id, server_id, name, color, position, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(memberRoleId, serverId, 'Member', '#94A3B8', 1, JSON.stringify(DEFAULT_MEMBER_PERMISSIONS));
  ctx.db
    .prepare(
      `INSERT INTO server_roles (id, server_id, name, color, position, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      roRoleId,
      serverId,
      'Read-Only',
      '#64748B',
      0,
      JSON.stringify({
        ...DEFAULT_MEMBER_PERMISSIONS,
        createInvites: false,
        sendMessages: false,
        uploadAttachments: false,
      })
    );

  ctx.db
    .prepare('INSERT INTO server_members (server_id, user_id, role_id, joined_at) VALUES (?, ?, ?, ?)')
    .run(serverId, req.user!.id, modRoleId, now);

  const defaultCatId = `cat_${crypto.randomUUID().slice(0, 10)}`;
  ctx.db
    .prepare(
      `INSERT INTO channel_categories (id, server_id, name, position, created_at)
       VALUES (?, ?, 'General', 0, ?)`
    )
    .run(defaultCatId, serverId, now);

  const chId = `ch_${crypto.randomUUID().slice(0, 10)}`;
  ctx.db
    .prepare(
      `INSERT INTO channels (id, server_id, category_id, name, type, topic, position, auto_delete_minutes, created_at)
       VALUES (?, ?, ?, 'general', 'text', 'End-to-end encrypted general channel.', 0, NULL, ?)`
    )
    .run(chId, serverId, defaultCatId, now);

  recordAuditLog(ctx.db, serverId, req.user!.id, 'server.created', `Created server "${cleanName}"`);

  const servers = getServersForUser(ctx.db, req.user!.id, req.user!.globalRole);
  const created = servers.find((s) => s.id === serverId);
  broadcastEvent({ type: 'server:created', server: created });
  res.status(201).json({ server: created });
});

// Edit Server Profile (name, description, iconText, iconId) — requires manageServer
app.patch('/api/servers/:serverId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer')) {
    res.status(403).json({ error: 'Missing permission: manageServer.' });
    return;
  }

  const existing = ctx.db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Server not found.' });
    return;
  }

  const { name, description, iconText, iconId, autoDeleteMinutes } = req.body as {
    name?: string;
    description?: string;
    iconText?: string;
    iconId?: string | null;
    autoDeleteMinutes?: number | string | null;
  };

  const cleanName = (name ?? String(existing.name)).trim().slice(0, 48);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Server name must be at least 2 characters.' });
    return;
  }

  const cleanDesc = (description ?? String(existing.description || '')).trim().slice(0, 180);
  const cleanIconText =
    (iconText ?? String(existing.icon_text)).trim().toUpperCase().slice(0, 3) ||
    cleanName.slice(0, 2).toUpperCase();

  let nextIconId = existing.icon_id ? String(existing.icon_id) : null;
  if (iconId !== undefined) {
    const check = validateOptionalIconId(iconId);
    if (!check.valid) {
      res.status(400).json({ error: 'Invalid server icon ID.' });
      return;
    }
    nextIconId = check.value;
  }

  let nextAutoDelete: number | null =
    existing.auto_delete_minutes !== null && existing.auto_delete_minutes !== undefined
      ? Number(existing.auto_delete_minutes)
      : null;
  if (autoDeleteMinutes !== undefined) {
    const parsedTtl = parseRetentionInput(autoDeleteMinutes);
    if (!parsedTtl.valid) {
      res.status(400).json({ error: 'Invalid auto-delete duration.' });
      return;
    }
    nextAutoDelete = parsedTtl.value;
  }

  ctx.db
    .prepare(
      'UPDATE servers SET name = ?, description = ?, icon_text = ?, icon_id = ?, auto_delete_minutes = ? WHERE id = ?'
    )
    .run(cleanName, cleanDesc, cleanIconText, nextIconId, nextAutoDelete, serverId);

  recordAuditLog(ctx.db, serverId, req.user!.id, 'server.updated', `Updated server settings for "${cleanName}"`);

  const updated = getServersForUser(ctx.db, req.user!.id, 'admin').find((s) => s.id === serverId);
  broadcastEvent({ type: 'server:updated', server: updated });
  res.json({ server: updated });
});

// Upload Server Background Wallpaper (Image, GIF, or MP4/WebM up to 50 MB) — requires manageServer
app.post('/api/servers/:serverId/background', requireAuth, (req: AuthedRequest, res) => {
  if (!checkServerMemoryBudget(res)) return;
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer')) {
    res.status(403).json({ error: 'Missing permission: manageServer.' });
    return;
  }

  const srvExists = ctx.db.prepare('SELECT id FROM servers WHERE id = ?').get(serverId);
  if (!srvExists) {
    res.status(404).json({ error: 'Server not found.' });
    return;
  }

  const backgroundsDir = getBackgroundsDir(ctx.config);
  let responded = false;
  let uploadedBg: { id: string; mimeType: string; fileSize: number } | null = null;
  let uploadError: { status: number; message: string } | null = null;
  const filePromises: Promise<void>[] = [];

  const busboy = Busboy({
    headers: req.headers,
    limits: {
      fileSize: SERVER_BACKGROUND_MAX_BYTES,
      files: 1,
      fields: 4,
    },
  });

  busboy.on('file', (_fieldname, fileStream, info) => {
    const declaredMime = (info.mimeType || '').toLowerCase().split(';')[0].trim();
    if (!ALLOWED_BACKGROUND_MIMES.has(declaredMime)) {
      uploadError = {
        status: 400,
        message: 'Unsupported background format. Use PNG, JPEG, WebP, GIF, AVIF, MP4, or WebM.',
      };
      fileStream.resume();
      return;
    }

    const bgId = `bg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const tempFilename = `${bgId}.tmp`;
    const tempPath = resolveSafeChildPath(backgroundsDir, tempFilename);
    let exceeded = false;

    fileStream.on('limit', () => {
      exceeded = true;
      uploadError = { status: 413, message: 'Server background exceeds the 50 MB limit.' };
    });

    const p = (async () => {
      let fileSize = 0;
      const headerChunks: Buffer[] = [];
      let headerBytes = 0;

      const inspector = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          fileSize += chunk.length;
          if (headerBytes < 64) {
            const take = chunk.subarray(0, Math.min(chunk.length, 64 - headerBytes));
            headerChunks.push(Buffer.from(take));
            headerBytes += take.length;
          }
          cb(null, chunk);
        },
      });

      const writeStream = fs.createWriteStream(tempPath);
      try {
        await pipeline(fileStream, inspector, writeStream);
      } catch {
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        } catch {
          // ignore
        }
        return;
      }

      if (exceeded || fileSize === 0) {
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        } catch {
          // ignore
        }
        return;
      }

      const headerBuf = Buffer.concat(headerChunks);
      const verifiedMime = detectAllowedBackgroundMimeFromBytes(headerBuf, declaredMime);
      const safeExt = verifiedMime ? getSafeExtensionForBackgroundMime(verifiedMime) : null;
      if (!verifiedMime || !safeExt) {
        try {
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        } catch {
          // ignore
        }
        uploadError = {
          status: 400,
          message: 'File signature does not match a supported image, GIF, or MP4/WebM video.',
        };
        return;
      }

      const storedFilename = `${bgId}.${safeExt}`;
      const finalPath = resolveSafeChildPath(backgroundsDir, storedFilename);
      fs.renameSync(tempPath, finalPath);

      ctx.db
        .prepare(
          `INSERT INTO server_backgrounds (id, server_id, uploader_id, mime_type, file_size, stored_filename, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(bgId, serverId, req.user!.id, verifiedMime, fileSize, storedFilename, Date.now());

      uploadedBg = { id: bgId, mimeType: verifiedMime, fileSize };
    })();

    filePromises.push(p);
  });

  busboy.on('error', (err: Error) => {
    if (!responded) {
      responded = true;
      res.status(400).json({ error: `Background upload failed: ${err.message}` });
    }
  });

  busboy.on('finish', async () => {
    await Promise.all(filePromises);
    if (responded) return;
    responded = true;
    if (uploadError) {
      res.status(uploadError.status).json({ error: uploadError.message });
      return;
    }
    if (!uploadedBg) {
      res.status(400).json({ error: 'No valid background file was provided.' });
      return;
    }
    res.status(201).json({ background: uploadedBg });
  });

  req.pipe(busboy);
});

// Update Server Theme & Background Settings — requires manageServer
app.patch('/api/servers/:serverId/theme', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer')) {
    res.status(403).json({ error: 'Missing permission: manageServer.' });
    return;
  }

  const existing = ctx.db.prepare('SELECT id, name FROM servers WHERE id = ?').get(serverId) as
    | { id: string; name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Server not found.' });
    return;
  }

  const { themeConfig } = req.body as { themeConfig?: unknown };
  let sanitized = themeConfig === null ? null : sanitizeServerThemeConfig(themeConfig);

  if (sanitized?.backgroundId) {
    const bgRow = ctx.db
      .prepare('SELECT id, mime_type FROM server_backgrounds WHERE id = ? AND server_id = ?')
      .get(sanitized.backgroundId, serverId) as { id: string; mime_type: string } | undefined;
    if (!bgRow) {
      res.status(400).json({ error: 'Referenced server background does not belong to this server.' });
      return;
    }
    sanitized = {
      ...sanitized,
      backgroundMimeType: bgRow.mime_type,
    };
  }

  // Clean up any unreferenced background files belonging to this server
  const keepBgId = sanitized?.backgroundId ?? null;
  const staleBgs = (
    keepBgId
      ? ctx.db
          .prepare('SELECT id, stored_filename FROM server_backgrounds WHERE server_id = ? AND id != ?')
          .all(serverId, keepBgId)
      : ctx.db
          .prepare('SELECT id, stored_filename FROM server_backgrounds WHERE server_id = ?')
          .all(serverId)
  ) as Array<{ id: string; stored_filename: string }>;

  const backgroundsDir = getBackgroundsDir(ctx.config);
  for (const stale of staleBgs) {
    try {
      const target = resolveSafeChildPath(backgroundsDir, stale.stored_filename);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore cleanup errors
    }
    ctx.db.prepare('DELETE FROM server_backgrounds WHERE id = ?').run(stale.id);
  }

  ctx.db
    .prepare('UPDATE servers SET theme_json = ? WHERE id = ?')
    .run(sanitized ? JSON.stringify(sanitized) : null, serverId);

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'server.theme_updated',
    sanitized?.enabled
      ? `Updated custom theme & background for "${existing.name}"`
      : `Disabled custom theme for "${existing.name}"`
  );

  const updated = getServersForUser(ctx.db, req.user!.id, req.user!.globalRole).find((s) => s.id === serverId);
  broadcastEvent({ type: 'server:updated', serverId });
  res.json({ server: updated });
});

// Remove Server Background Wallpaper — requires manageServer
app.delete('/api/servers/:serverId/background', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer')) {
    res.status(403).json({ error: 'Missing permission: manageServer.' });
    return;
  }

  const srv = ctx.db.prepare('SELECT id, name, theme_json FROM servers WHERE id = ?').get(serverId) as
    | { id: string; name: string; theme_json: string | null }
    | undefined;
  if (!srv) {
    res.status(404).json({ error: 'Server not found.' });
    return;
  }

  const bgs = ctx.db
    .prepare('SELECT id, stored_filename FROM server_backgrounds WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; stored_filename: string }>;
  const backgroundsDir = getBackgroundsDir(ctx.config);
  for (const bg of bgs) {
    try {
      const target = resolveSafeChildPath(backgroundsDir, bg.stored_filename);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore
    }
  }
  ctx.db.prepare('DELETE FROM server_backgrounds WHERE server_id = ?').run(serverId);

  const parsed = parseStoredServerThemeConfig(srv.theme_json);
  const nextTheme = parsed
    ? { ...parsed, backgroundId: null, backgroundMimeType: null }
    : null;
  ctx.db
    .prepare('UPDATE servers SET theme_json = ? WHERE id = ?')
    .run(nextTheme ? JSON.stringify(nextTheme) : null, serverId);

  const updated = getServersForUser(ctx.db, req.user!.id, req.user!.globalRole).find((s) => s.id === serverId);
  broadcastEvent({ type: 'server:updated', serverId });
  res.json({ server: updated });
});

// Stream Authenticated Server Background Wallpaper (supports HTTP Range for MP4/WebM)
app.get('/api/server-backgrounds/:backgroundId', requireAuth, (req: AuthedRequest, res) => {
  const backgroundId = String(req.params.backgroundId);
  if (!/^bg_[a-zA-Z0-9_-]{6,32}$/.test(backgroundId)) {
    res.status(400).json({ error: 'Invalid background ID.' });
    return;
  }

  const row = ctx.db
    .prepare('SELECT server_id, mime_type, file_size, stored_filename FROM server_backgrounds WHERE id = ?')
    .get(backgroundId) as
    | { server_id: string; mime_type: string; file_size: number; stored_filename: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Server background not found.' });
    return;
  }

  const perm = getMemberPermissionContext(row.server_id, req.user!);
  if (!perm.isMember && req.user!.globalRole !== 'admin') {
    res.status(403).json({ error: 'You do not have access to this server background.' });
    return;
  }

  let filePath: string;
  try {
    filePath = resolveSafeChildPath(getBackgroundsDir(ctx.config), row.stored_filename);
  } catch {
    res.status(400).json({ error: 'Invalid background path.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Server background file missing on NAS.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Accept-Ranges', 'bytes');

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = startStr ? Number.parseInt(startStr, 10) : 0;
    const end = endStr ? Math.min(Number.parseInt(endStr, 10), totalSize - 1) : totalSize - 1;
    if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < totalSize) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(totalSize));
  fs.createReadStream(filePath).pipe(res);
});

app.delete('/api/servers/:serverId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const srv = ctx.db
    .prepare('SELECT id, name, owner_id FROM servers WHERE id = ?')
    .get(serverId) as { id: string; name: string; owner_id: string } | undefined;
  if (!srv) {
    res.status(404).json({ error: 'Server not found.' });
    return;
  }
  const isOwner = srv.owner_id === req.user!.id;
  if (!isOwner && req.user!.globalRole !== 'admin') {
    res.status(403).json({ error: 'Only the server owner or a global administrator can delete this server.' });
    return;
  }

  deleteServerCompletely(ctx.db, ctx.config.attachmentsDir, serverId);
  broadcastEvent({ type: 'server:deleted', serverId });
  res.json({ ok: true, serverId });
});

app.get('/api/invites/:code', (req, res) => {
  const cleanCode = extractInviteCode(String(req.params.code || ''));
  if (!cleanCode) {
    res.status(400).json({ error: 'Invalid invite link or code.' });
    return;
  }

  const bearer = extractBearerToken(req);
  const viewer = bearer ? lookupSessionUser(bearer) : null;

  let targetServerId: string | null = null;
  let isPermanent = false;
  let usable = true;
  let reason: string | null = null;
  let expiresAt: number | null = null;
  let maxUses: number | null = null;
  let uses = 0;

  const customInvite = ctx.db
    .prepare('SELECT id, server_id, uses, max_uses, expires_at FROM server_invites WHERE UPPER(code) = ?')
    .get(cleanCode) as
    | { id: string; server_id: string; uses: number; max_uses: number | null; expires_at: number | null }
    | undefined;

  if (customInvite) {
    uses = Number(customInvite.uses || 0);
    maxUses = customInvite.max_uses !== null ? Number(customInvite.max_uses) : null;
    expiresAt = customInvite.expires_at !== null ? Number(customInvite.expires_at) : null;
    const status = evaluateInviteStatus({ uses, maxUses, expiresAt });
    usable = status.usable;
    reason = status.usable ? null : (status.reason ?? null);
    targetServerId = customInvite.server_id;
  } else {
    const srv = ctx.db
      .prepare('SELECT id FROM servers WHERE UPPER(invite_code) = ?')
      .get(cleanCode) as { id: string } | undefined;
    if (srv) {
      targetServerId = srv.id;
      isPermanent = true;
    }
  }

  if (!targetServerId) {
    res.status(404).json({ error: 'This invite link is invalid or has been revoked.' });
    return;
  }

  const serverRow = ctx.db
    .prepare('SELECT id, name, icon_text, icon_id, description FROM servers WHERE id = ?')
    .get(targetServerId) as
    | { id: string; name: string; icon_text: string; icon_id: string | null; description: string | null }
    | undefined;

  if (!serverRow) {
    res.status(404).json({ error: 'This invite link is invalid or has been revoked.' });
    return;
  }

  const countRow = ctx.db
    .prepare('SELECT COUNT(*) as c FROM server_members WHERE server_id = ?')
    .get(targetServerId) as { c: number } | undefined;

  let alreadyMember = false;
  if (viewer) {
    const membership = ctx.db
      .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
      .get(targetServerId, viewer.id);
    alreadyMember = Boolean(membership);
    if (usable && !alreadyMember && viewer.globalRole !== 'admin' && isUserBannedFromServer(ctx.db, targetServerId, viewer.id)) {
      usable = false;
      reason = 'You are banned from joining this server.';
    }
  }

  res.json({
    invite: {
      code: cleanCode,
      serverName: serverRow.name,
      serverIconText: serverRow.icon_text || serverRow.name.slice(0, 2).toUpperCase(),
      serverIconId: viewer ? serverRow.icon_id || null : null,
      serverDescription: (serverRow.description || '').slice(0, 240),
      memberCount: Number(countRow?.c || 0),
      isPermanent,
      usable,
      reason,
      expiresAt,
      maxUses,
      uses,
      alreadyMember,
      serverId: viewer ? serverRow.id : null,
    },
  });
});

app.post('/api/servers/join', requireAuth, (req: AuthedRequest, res) => {
  const { inviteCode } = req.body as { inviteCode?: string };
  const cleanCode = extractInviteCode(inviteCode || '');
  if (!cleanCode) {
    res.status(400).json({ error: 'A valid invite link or code is required.' });
    return;
  }

  let targetServerId: string | null = null;
  let customInviteId: string | null = null;

  // Check expirable / limited-use invite links first
  const customInvite = ctx.db
    .prepare('SELECT id, server_id, uses, max_uses, expires_at FROM server_invites WHERE UPPER(code) = ?')
    .get(cleanCode) as
    | { id: string; server_id: string; uses: number; max_uses: number | null; expires_at: number | null }
    | undefined;

  if (customInvite) {
    const status = evaluateInviteStatus({
      uses: Number(customInvite.uses || 0),
      maxUses: customInvite.max_uses !== null ? Number(customInvite.max_uses) : null,
      expiresAt: customInvite.expires_at !== null ? Number(customInvite.expires_at) : null,
    });
    if (!status.usable) {
      res.status(410).json({ error: status.reason });
      return;
    }
    targetServerId = customInvite.server_id;
    customInviteId = customInvite.id;
  } else {
    const srv = ctx.db
      .prepare('SELECT id FROM servers WHERE UPPER(invite_code) = ?')
      .get(cleanCode) as { id: string } | undefined;
    if (srv) {
      targetServerId = srv.id;
    }
  }

  if (!targetServerId) {
    res.status(404).json({ error: 'No server found with that invite code.' });
    return;
  }

  if (req.user!.globalRole !== 'admin' && isUserBannedFromServer(ctx.db, targetServerId, req.user!.id)) {
    res.status(403).json({ error: 'You are banned from joining this server.' });
    return;
  }

  const alreadyMember = ctx.db
    .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(targetServerId, req.user!.id);

  if (!alreadyMember) {
    const memberRole = ctx.db
      .prepare(`SELECT id FROM server_roles WHERE server_id = ? AND LOWER(name) = 'member' LIMIT 1`)
      .get(targetServerId) as { id: string } | undefined;

    ctx.db
      .prepare(
        `INSERT OR IGNORE INTO server_members (server_id, user_id, role_id, joined_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(targetServerId, req.user!.id, memberRole?.id || null, Date.now());

    if (customInviteId) {
      ctx.db.prepare('UPDATE server_invites SET uses = uses + 1 WHERE id = ?').run(customInviteId);
    }

    handleBotMemberJoined(ctx, broadcastEvent, {
      serverId: targetServerId,
      user: req.user!,
    });
  }

  const servers = getServersForUser(ctx.db, req.user!.id, req.user!.globalRole);
  const joined = servers.find((s) => s.id === targetServerId);
  res.json({ server: joined });
});

// Expirable & Limited-Use Invite Links
app.get('/api/servers/:serverId/invites', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'createInvites')) {
    res.status(403).json({ error: 'Missing permission: createInvites.' });
    return;
  }
  res.json({ invites: getServerInvites(ctx.db, serverId) });
});

app.post('/api/servers/:serverId/invites', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'createInvites')) {
    res.status(403).json({ error: 'Missing permission: createInvites.' });
    return;
  }

  const { maxUses, expiresInMinutes } = req.body as {
    maxUses?: number | null;
    expiresInMinutes?: number | null;
  };

  const cleanMaxUses =
    maxUses !== null && maxUses !== undefined && Number(maxUses) > 0
      ? Math.min(1000, Math.floor(Number(maxUses)))
      : null;
  const cleanExpiresIn =
    expiresInMinutes !== null && expiresInMinutes !== undefined && Number(expiresInMinutes) > 0
      ? Math.min(60 * 24 * 90, Math.floor(Number(expiresInMinutes)))
      : null;

  const now = Date.now();
  const id = `inv_${crypto.randomUUID().slice(0, 10)}`;
  const code = generateInviteCode();
  const expiresAt = cleanExpiresIn ? now + cleanExpiresIn * 60_000 : null;

  ctx.db
    .prepare(
      `INSERT INTO server_invites (id, server_id, code, created_by, max_uses, uses, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(id, serverId, code, req.user!.id, cleanMaxUses, expiresAt, now);

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'invite.created',
    `Created invite ${code} (${cleanMaxUses ? `max ${cleanMaxUses} uses` : 'unlimited uses'}, ${cleanExpiresIn ? `${cleanExpiresIn}m expiry` : 'no expiry'})`
  );

  const invites = getServerInvites(ctx.db, serverId);
  const created = invites.find((i) => i.id === id);
  res.status(201).json({ invite: created });
});

app.delete('/api/servers/:serverId/invites/:inviteId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const inviteId = String(req.params.inviteId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  const canManage =
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer') ||
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'createInvites');
  if (!perm.isMember || !canManage) {
    res.status(403).json({ error: 'Not authorized to revoke invites.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT id, code, created_by FROM server_invites WHERE id = ? AND server_id = ?')
    .get(inviteId, serverId) as { id: string; code: string; created_by: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Invite not found.' });
    return;
  }
  if (
    existing.created_by !== req.user!.id &&
    !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer')
  ) {
    res.status(403).json({ error: 'You can only revoke invites you created.' });
    return;
  }

  ctx.db.prepare('DELETE FROM server_invites WHERE id = ? AND server_id = ?').run(inviteId, serverId);
  recordAuditLog(ctx.db, serverId, req.user!.id, 'invite.revoked', `Revoked invite ${existing.code}`);
  res.json({ ok: true });
});

// Drag-and-Drop Reordering for Categories & Channels
app.post('/api/servers/:serverId/reorder', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const validCatIds = new Set(
    (ctx.db.prepare('SELECT id FROM channel_categories WHERE server_id = ?').all(serverId) as Array<{ id: string }>).map(
      (r) => r.id
    )
  );
  const validChIds = new Set(
    (ctx.db.prepare('SELECT id FROM channels WHERE server_id = ?').all(serverId) as Array<{ id: string }>).map(
      (r) => r.id
    )
  );

  const { categories, channels } = req.body as { categories?: unknown; channels?: unknown };
  const normalized = normalizeReorderPayload(categories, channels, validCatIds, validChIds);

  const updateCat = ctx.db.prepare('UPDATE channel_categories SET position = ? WHERE id = ? AND server_id = ?');
  const updateCh = ctx.db.prepare('UPDATE channels SET category_id = ?, position = ? WHERE id = ? AND server_id = ?');

  ctx.db.exec('BEGIN TRANSACTION');
  try {
    for (const cat of normalized.categories) {
      updateCat.run(cat.position, cat.id, serverId);
    }
    for (const ch of normalized.channels) {
      updateCh.run(ch.categoryId, ch.position, ch.id, serverId);
    }
    ctx.db.exec('COMMIT');
  } catch (err) {
    ctx.db.exec('ROLLBACK');
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save new channel order.' });
    return;
  }

  broadcastEvent({ type: 'channel:updated', serverId });
  res.json({ ok: true });
});

app.get('/api/servers/:serverId/members', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'Not a member of this server.' });
    return;
  }
  const members = getServerMembers(ctx.db, serverId, getOnlineUserIds());
  res.json({ members });
});

app.get('/api/servers/:serverId/audit-logs', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'viewAuditLog')) {
    res.status(403).json({ error: 'Missing permission: viewAuditLog.' });
    return;
  }
  res.json({ logs: getAuditLogs(ctx.db, serverId, 80) });
});

// Category CRUD (supports mixed text, forum, and voice channels inside any category)
app.post('/api/servers/:serverId/categories', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const { name, isPrivate, roleOverrides } = req.body as {
    name?: string;
    isPrivate?: boolean;
    roleOverrides?: unknown;
  };
  const cleanName = normalizeCategoryName(name || '');
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Category name must be at least 2 characters.' });
    return;
  }

  const validRoleRows = ctx.db
    .prepare('SELECT id FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string }>;
  const validRoleIds = new Set(validRoleRows.map((r) => r.id));
  const cleanOverrides = sanitizeRoleOverrides(roleOverrides, validRoleIds);
  const cleanIsPrivate = Boolean(isPrivate);

  const countRow = ctx.db
    .prepare('SELECT COUNT(*) AS cnt FROM channel_categories WHERE server_id = ?')
    .get(serverId) as { cnt: number };

  const id = `cat_${crypto.randomUUID().slice(0, 10)}`;
  const now = Date.now();
  ctx.db
    .prepare(
      `INSERT INTO channel_categories (id, server_id, name, position, is_private, role_overrides_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, serverId, cleanName, countRow.cnt, cleanIsPrivate ? 1 : 0, JSON.stringify(cleanOverrides), now);

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'category.created',
    `Created ${cleanIsPrivate ? 'private ' : ''}category "${cleanName}"`
  );

  const category = {
    id,
    serverId,
    name: cleanName,
    position: countRow.cnt,
    isPrivate: cleanIsPrivate,
    roleOverrides: cleanOverrides,
    createdAt: now,
  };
  broadcastEvent({ type: 'category:created', category });
  res.status(201).json({ category });
});

app.patch('/api/servers/:serverId/categories/:categoryId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const categoryId = String(req.params.categoryId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT * FROM channel_categories WHERE id = ? AND server_id = ?')
    .get(categoryId, serverId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }

  const { name, position, isPrivate, roleOverrides } = req.body as {
    name?: string;
    position?: number;
    isPrivate?: boolean;
    roleOverrides?: unknown;
  };
  let nextName = String(existing.name);
  if (typeof name === 'string') {
    const clean = normalizeCategoryName(name);
    if (clean.length < 2) {
      res.status(400).json({ error: 'Category name must be at least 2 characters.' });
      return;
    }
    nextName = clean;
  }
  const nextPos = typeof position === 'number' && Number.isFinite(position) ? Math.max(0, Math.floor(position)) : Number(existing.position);
  const nextIsPrivate =
    typeof isPrivate === 'boolean' ? isPrivate : Boolean(Number(existing.is_private || 0));
  let nextOverrides = parseChannelOverrides(
    typeof existing.role_overrides_json === 'string' ? existing.role_overrides_json : undefined
  );
  if (roleOverrides !== undefined) {
    const validRoleRows = ctx.db
      .prepare('SELECT id FROM server_roles WHERE server_id = ?')
      .all(serverId) as Array<{ id: string }>;
    nextOverrides = sanitizeRoleOverrides(roleOverrides, new Set(validRoleRows.map((r) => r.id)));
  }

  ctx.db
    .prepare(
      'UPDATE channel_categories SET name = ?, position = ?, is_private = ?, role_overrides_json = ? WHERE id = ? AND server_id = ?'
    )
    .run(nextName, nextPos, nextIsPrivate ? 1 : 0, JSON.stringify(nextOverrides), categoryId, serverId);

  recordAuditLog(ctx.db, serverId, req.user!.id, 'category.updated', `Updated category "${nextName}"`);
  broadcastEvent({ type: 'category:updated', serverId, categoryId });
  res.json({
    ok: true,
    category: {
      id: categoryId,
      serverId,
      name: nextName,
      position: nextPos,
      isPrivate: nextIsPrivate,
      roleOverrides: nextOverrides,
      createdAt: Number(existing.created_at),
    },
  });
});

app.delete('/api/servers/:serverId/categories/:categoryId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const categoryId = String(req.params.categoryId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT name FROM channel_categories WHERE id = ? AND server_id = ?')
    .get(categoryId, serverId) as { name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }

  // Safely keep all channels by moving them to Uncategorized before removing the category
  ctx.db
    .prepare('UPDATE channels SET category_id = NULL WHERE category_id = ? AND server_id = ?')
    .run(categoryId, serverId);
  ctx.db
    .prepare('DELETE FROM channel_categories WHERE id = ? AND server_id = ?')
    .run(categoryId, serverId);

  recordAuditLog(ctx.db, serverId, req.user!.id, 'category.deleted', `Deleted category "${existing.name}" (channels preserved)`);
  broadcastEvent({ type: 'category:deleted', serverId, categoryId });
  res.json({ ok: true });
});

app.post('/api/servers/:serverId/channels', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const { name, type, topic, autoDeleteMinutes, categoryId, isPrivate, roleOverrides } = req.body as {
    name?: string;
    type?: string;
    topic?: string;
    autoDeleteMinutes?: number | null;
    categoryId?: string | null;
    isPrivate?: boolean;
    roleOverrides?: unknown;
  };
  const channelType = normalizeChannelType(type);
  const cleanName = normalizeChannelName(name || '', channelType);

  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Channel name must be at least 2 characters.' });
    return;
  }

  let resolvedCategoryId: string | null = null;
  if (typeof categoryId === 'string' && categoryId.trim()) {
    const cat = ctx.db
      .prepare('SELECT id FROM channel_categories WHERE id = ? AND server_id = ?')
      .get(categoryId.trim(), serverId) as { id: string } | undefined;
    if (!cat) {
      res.status(400).json({ error: 'Selected category does not exist in this server.' });
      return;
    }
    resolvedCategoryId = cat.id;
  }

  const validRoleIds = new Set(
    (ctx.db.prepare('SELECT id FROM server_roles WHERE server_id = ?').all(serverId) as Array<{ id: string }>).map(
      (r) => r.id
    )
  );
  const cleanOverrides = sanitizeRoleOverrides(roleOverrides, validRoleIds);
  const privateFlag = Boolean(isPrivate);

  const countRow = ctx.db
    .prepare('SELECT COUNT(*) AS cnt FROM channels WHERE server_id = ?')
    .get(serverId) as { cnt: number };

  const id = `ch_${crypto.randomUUID().slice(0, 10)}`;
  const now = Date.now();
  let ttl: number | null = null;
  if (channelType !== 'voice' && autoDeleteMinutes !== undefined) {
    const parsedTtl = parseRetentionInput(autoDeleteMinutes);
    if (!parsedTtl.valid) {
      res.status(400).json({ error: 'Invalid channel auto-delete duration.' });
      return;
    }
    ttl = parsedTtl.value;
  }

  ctx.db
    .prepare(
      `INSERT INTO channels (
        id, server_id, category_id, name, type, topic, position, auto_delete_minutes, is_private, role_overrides_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      serverId,
      resolvedCategoryId,
      cleanName,
      channelType,
      String(topic || '').trim().slice(0, 140),
      countRow.cnt,
      ttl,
      privateFlag ? 1 : 0,
      JSON.stringify(cleanOverrides),
      now
    );

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'channel.created',
    `Created ${privateFlag ? 'private ' : ''}${channelType} channel "${cleanName}"`
  );

  const channel = {
    id,
    serverId,
    categoryId: resolvedCategoryId,
    name: cleanName,
    type: channelType,
    topic: String(topic || '').trim().slice(0, 140),
    position: countRow.cnt,
    autoDeleteMinutes: ttl,
    isPrivate: privateFlag,
    roleOverrides: cleanOverrides,
    createdAt: now,
  };
  broadcastEvent({ type: 'channel:created', channel });
  res.status(201).json({ channel });
});

app.patch('/api/servers/:serverId/channels/:channelId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const channelId = String(req.params.channelId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT * FROM channels WHERE id = ? AND server_id = ?')
    .get(channelId, serverId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const { name, topic, categoryId, position, isPrivate, roleOverrides, autoDeleteMinutes } = req.body as {
    name?: string;
    topic?: string;
    categoryId?: string | null;
    position?: number;
    isPrivate?: boolean;
    roleOverrides?: unknown;
    autoDeleteMinutes?: number | string | null;
  };

  const chType = normalizeChannelType(existing.type);
  let nextName = String(existing.name);
  if (typeof name === 'string') {
    const clean = normalizeChannelName(name, chType);
    if (clean.length < 2) {
      res.status(400).json({ error: 'Channel name must be at least 2 characters.' });
      return;
    }
    nextName = clean;
  }

  const nextTopic = typeof topic === 'string' ? topic.trim().slice(0, 140) : String(existing.topic || '');
  let nextCategoryId: string | null = existing.category_id ? String(existing.category_id) : null;
  if (categoryId !== undefined) {
    if (categoryId === null || categoryId === '') {
      nextCategoryId = null;
    } else if (typeof categoryId === 'string') {
      const cat = ctx.db
        .prepare('SELECT id FROM channel_categories WHERE id = ? AND server_id = ?')
        .get(categoryId, serverId) as { id: string } | undefined;
      if (!cat) {
        res.status(400).json({ error: 'Selected category does not exist in this server.' });
        return;
      }
      nextCategoryId = cat.id;
    }
  }

  const nextPos = typeof position === 'number' && Number.isFinite(position) ? Math.max(0, Math.floor(position)) : Number(existing.position);
  const nextPrivate =
    typeof isPrivate === 'boolean' ? (isPrivate ? 1 : 0) : Number(existing.is_private || 0);

  const prevAutoDelete: number | null =
    existing.auto_delete_minutes !== null && existing.auto_delete_minutes !== undefined
      ? Number(existing.auto_delete_minutes)
      : null;
  let nextAutoDelete: number | null = prevAutoDelete;
  if (chType !== 'voice' && autoDeleteMinutes !== undefined) {
    const parsedTtl = parseRetentionInput(autoDeleteMinutes);
    if (!parsedTtl.valid) {
      res.status(400).json({ error: 'Invalid channel auto-delete duration.' });
      return;
    }
    nextAutoDelete = parsedTtl.value;
  }

  let nextOverridesJson = String(existing.role_overrides_json || '[]');
  if (roleOverrides !== undefined) {
    const validRoleIds = new Set(
      (ctx.db.prepare('SELECT id FROM server_roles WHERE server_id = ?').all(serverId) as Array<{ id: string }>).map(
        (r) => r.id
      )
    );
    nextOverridesJson = JSON.stringify(sanitizeRoleOverrides(roleOverrides, validRoleIds));
  }

  ctx.db
    .prepare(
      `UPDATE channels
       SET name = ?, topic = ?, category_id = ?, position = ?, auto_delete_minutes = ?, is_private = ?, role_overrides_json = ?
       WHERE id = ? AND server_id = ?`
    )
    .run(nextName, nextTopic, nextCategoryId, nextPos, nextAutoDelete, nextPrivate, nextOverridesJson, channelId, serverId);

  const retentionChanged = prevAutoDelete !== nextAutoDelete;
  const auditDetail = retentionChanged
    ? `Updated ${chType} channel "${nextName}" (auto-delete: ${
        nextAutoDelete === null ? 'inherit server default' : formatRetentionLong(nextAutoDelete)
      })`
    : `Updated ${chType} channel "${nextName}"`;
  recordAuditLog(ctx.db, serverId, req.user!.id, 'channel.updated', auditDetail);
  broadcastEvent({ type: 'channel:updated', serverId, channelId, retentionChanged });
  res.json({ ok: true, autoDeleteMinutes: nextAutoDelete });
});

app.delete('/api/servers/:serverId/channels/:channelId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const channelId = String(req.params.channelId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')) {
    res.status(403).json({ error: 'Missing permission: manageChannels.' });
    return;
  }
  const chCount = ctx.db
    .prepare('SELECT COUNT(*) AS cnt FROM channels WHERE server_id = ?')
    .get(serverId) as { cnt: number };
  if (chCount.cnt <= 1) {
    res.status(400).json({ error: 'A server must keep at least one channel.' });
    return;
  }
  const chInfo = ctx.db
    .prepare('SELECT name, type FROM channels WHERE id = ? AND server_id = ?')
    .get(channelId, serverId) as { name: string; type: string } | undefined;

  deleteChannelAttachmentsSafely(ctx.db, ctx.config.attachmentsDir, channelId);
  ctx.db.prepare('DELETE FROM channels WHERE id = ? AND server_id = ?').run(channelId, serverId);
  const removedVoice = voiceState.removeChannel(channelId);
  if (removedVoice.length > 0) {
    broadcastVoiceChannelState(serverId, channelId);
  }
  if (chInfo) {
    recordAuditLog(
      ctx.db,
      serverId,
      req.user!.id,
      'channel.deleted',
      `Deleted ${chInfo.type} channel "${chInfo.name}"`
    );
  }
  broadcastEvent({ type: 'channel:deleted', serverId, channelId });
  res.json({ ok: true });
});

app.get('/api/voice/ice-config', requireAuth, (_req: AuthedRequest, res) => {
  res.json(buildVoiceIceConfig(ctx.config));
});

app.get('/api/servers/:serverId/voice-state', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'You are not a member of this server.' });
    return;
  }
  res.json({ voiceStates: voiceState.getServerVoiceStates(serverId) });
});

// Customizable Server Roles, Icons & 14 Granular Permissions
app.post('/api/servers/:serverId/roles', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles')) {
    res.status(403).json({ error: 'Missing permission: manageRoles.' });
    return;
  }

  const { name, color, iconId, permissions } = req.body as {
    name?: string;
    color?: string;
    iconId?: string | null;
    permissions?: Partial<ServerPermissions>;
  };

  const cleanName = (name || '').trim().slice(0, 32);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Role name must be at least 2 characters.' });
    return;
  }

  let validatedIconId: string | null = null;
  if (iconId !== undefined) {
    const check = validateOptionalIconId(iconId);
    if (!check.valid) {
      res.status(400).json({ error: 'Invalid role icon ID.' });
      return;
    }
    validatedIconId = check.value;
  }

  const cleanColor = /^#[0-9a-fA-F]{6}$/.test(color || '') ? color! : '#22A7E0';
  const normalizedPerms = normalizeServerPermissions(permissions, DEFAULT_MEMBER_PERMISSIONS);

  const countRow = ctx.db
    .prepare('SELECT COUNT(*) AS cnt FROM server_roles WHERE server_id = ?')
    .get(serverId) as { cnt: number };

  const id = `role_${crypto.randomUUID().slice(0, 10)}`;
  ctx.db
    .prepare(
      `INSERT INTO server_roles (id, server_id, name, color, icon_id, position, permissions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, serverId, cleanName, cleanColor, validatedIconId, countRow.cnt + 1, JSON.stringify(normalizedPerms));

  recordAuditLog(ctx.db, serverId, req.user!.id, 'role.created', `Created role "${cleanName}"`);

  const role = {
    id,
    serverId,
    name: cleanName,
    color: cleanColor,
    iconId: validatedIconId,
    position: countRow.cnt + 1,
    permissions: normalizedPerms,
  };
  broadcastEvent({ type: 'roles:updated', serverId });
  res.status(201).json({ role });
});

function getHierarchyActorForUser(serverId: string, userId: string): HierarchyActor {
  const srv = ctx.db.prepare('SELECT owner_id FROM servers WHERE id = ?').get(serverId) as
    | { owner_id: string }
    | undefined;
  const userRow = ctx.db.prepare('SELECT global_role FROM users WHERE id = ?').get(userId) as
    | { global_role: string }
    | undefined;
  const globalRole = (userRow?.global_role as GlobalRole) || 'user';
  const isServerOwner = Boolean(srv && srv.owner_id === userId);
  const serverRoles = ctx.db
    .prepare('SELECT id, position FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; position: number }>;
  const memberRoleIds = getMemberAllRoleIds(ctx.db, serverId, userId);
  const highestRolePosition = getHighestRolePosition(
    serverRoles.map((r) => ({ id: String(r.id), position: Number(r.position || 0) })),
    memberRoleIds
  );
  return {
    globalRole,
    isServerOwner,
    highestRolePosition,
  };
}

app.put('/api/servers/:serverId/roles/reorder', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles')) {
    res.status(403).json({ error: 'Missing permission: manageRoles.' });
    return;
  }

  const { roleIds } = (req.body || {}) as { roleIds?: unknown };
  if (!Array.isArray(roleIds) || roleIds.length === 0) {
    res.status(400).json({ error: 'Provide an ordered array of roleIds.' });
    return;
  }

  const existingRows = ctx.db
    .prepare('SELECT id, position FROM server_roles WHERE server_id = ? ORDER BY position DESC, name ASC')
    .all(serverId) as Array<{ id: string; position: number }>;
  const existing = existingRows.map((r) => ({
    id: String(r.id),
    position: Number(r.position || 0),
  }));
  const actor = getHierarchyActorForUser(serverId, req.user!.id);
  const nextRanking = computeReorderedRolePositions(
    existing,
    roleIds.map((id) => String(id || '').trim())
  );

  // Enforce hierarchy: non-owner/non-admin members cannot move roles at/above their own highest role
  if (actor.globalRole !== 'admin' && !actor.isServerOwner) {
    const oldOrder = existing.map((r) => r.id);
    const newOrder = nextRanking.map((r) => r.id);
    const oldPosMap = new Map(existing.map((r) => [r.id, r.position]));
    const lockedPrefixCount = existing.filter((r) => !canActorManageRolePosition(actor, r.position)).length;
    for (let i = 0; i < lockedPrefixCount; i += 1) {
      if (oldOrder[i] !== newOrder[i]) {
        res.status(403).json({
          error: 'You can only reorder roles positioned strictly below your highest role.',
        });
        return;
      }
    }
    for (let i = lockedPrefixCount; i < newOrder.length; i += 1) {
      const origPos = oldPosMap.get(newOrder[i]) ?? 0;
      if (!canActorManageRolePosition(actor, origPos)) {
        res.status(403).json({
          error: 'You cannot move a role that is equal to or higher than your highest role.',
        });
        return;
      }
    }
  }

  reorderServerRoles(ctx.db, serverId, nextRanking);
  recordAuditLog(ctx.db, serverId, req.user!.id, 'roles.reordered', 'Updated server role hierarchy order');
  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ ok: true, roles: nextRanking });
});

app.patch('/api/servers/:serverId/roles/:roleId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const roleId = String(req.params.roleId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles')) {
    res.status(403).json({ error: 'Missing permission: manageRoles.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT * FROM server_roles WHERE id = ? AND server_id = ?')
    .get(roleId, serverId) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Role not found.' });
    return;
  }

  const actor = getHierarchyActorForUser(serverId, req.user!.id);
  if (!canActorManageRolePosition(actor, Number(existing.position || 0))) {
    res.status(403).json({
      error: 'You cannot edit a role positioned equal to or higher than your highest role.',
    });
    return;
  }

  const { name, color, iconId, permissions } = req.body as {
    name?: string;
    color?: string;
    iconId?: string | null;
    permissions?: Partial<ServerPermissions>;
  };

  const cleanName = (name ?? String(existing.name)).trim().slice(0, 32);
  const cleanColor = /^#[0-9a-fA-F]{6}$/.test(color || '')
    ? color!
    : String(existing.color);

  let nextIconId = existing.icon_id ? String(existing.icon_id) : null;
  if (iconId !== undefined) {
    const check = validateOptionalIconId(iconId);
    if (!check.valid) {
      res.status(400).json({ error: 'Invalid role icon ID.' });
      return;
    }
    nextIconId = check.value;
  }

  const prevPerms = parseStoredPermissions(String(existing.permissions_json));
  const nextPerms = normalizeServerPermissions(permissions, prevPerms);

  ctx.db
    .prepare(
      `UPDATE server_roles SET name = ?, color = ?, icon_id = ?, permissions_json = ?
       WHERE id = ? AND server_id = ?`
    )
    .run(cleanName, cleanColor, nextIconId, JSON.stringify(nextPerms), roleId, serverId);

  recordAuditLog(ctx.db, serverId, req.user!.id, 'role.updated', `Updated permissions/icon for role "${cleanName}"`);

  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({
    role: {
      id: roleId,
      serverId,
      name: cleanName,
      color: cleanColor,
      iconId: nextIconId,
      position: Number(existing.position),
      permissions: nextPerms,
    },
  });
});

app.delete('/api/servers/:serverId/roles/:roleId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const roleId = String(req.params.roleId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles')) {
    res.status(403).json({ error: 'Missing permission: manageRoles.' });
    return;
  }
  const roleInfo = ctx.db
    .prepare('SELECT name, position FROM server_roles WHERE id = ? AND server_id = ?')
    .get(roleId, serverId) as { name: string; position: number } | undefined;

  if (roleInfo) {
    const actor = getHierarchyActorForUser(serverId, req.user!.id);
    if (!canActorManageRolePosition(actor, Number(roleInfo.position || 0))) {
      res.status(403).json({
        error: 'You cannot delete a role positioned equal to or higher than your highest role.',
      });
      return;
    }
  }

  ctx.db.prepare('DELETE FROM server_roles WHERE id = ? AND server_id = ?').run(roleId, serverId);
  pruneRoleFromServerBot(ctx.db, serverId, roleId);
  if (roleInfo) {
    recordAuditLog(ctx.db, serverId, req.user!.id, 'role.deleted', `Deleted role "${roleInfo.name}"`);
  }
  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ ok: true });
});

app.patch('/api/servers/:serverId/members/:userId/role', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles')) {
    res.status(403).json({ error: 'Missing permission: manageRoles.' });
    return;
  }

  const requesterHasAdmin =
    req.user!.globalRole === 'admin' ||
    perm.isOwner ||
    Boolean(perm.rolePermissions?.administrator);

  const body = (req.body || {}) as { roleId?: string | null; roleIds?: string[] };
  let requestedRoleIds: string[];
  if (Array.isArray(body.roleIds)) {
    requestedRoleIds = Array.from(
      new Set(body.roleIds.map((r) => String(r || '').trim()).filter(Boolean))
    );
  } else if (body.roleId !== undefined) {
    requestedRoleIds = body.roleId ? [String(body.roleId).trim()] : [];
  } else {
    res.status(400).json({ error: 'Provide roleId or roleIds.' });
    return;
  }

  const actor = getHierarchyActorForUser(serverId, req.user!.id);
  const existingTargetRoleIds = getMemberAllRoleIds(ctx.db, serverId, targetUserId);
  const existingTargetSet = new Set(existingTargetRoleIds);
  const requestedSet = new Set(requestedRoleIds);

  if (targetUserId !== req.user!.id) {
    const targetActor = getHierarchyActorForUser(serverId, targetUserId);
    if (!canActorModerateMember(actor, targetActor)) {
      res.status(403).json({
        error: 'You cannot manage roles for a member whose highest role is equal to or higher than yours.',
      });
      return;
    }
  }

  const allServerRoles = ctx.db
    .prepare('SELECT id, name, position, permissions_json FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; name: string; position: number; permissions_json: string }>;
  const roleById = new Map(allServerRoles.map((r) => [String(r.id), r]));

  const validatedRoleNames: string[] = [];
  for (const rid of requestedRoleIds) {
    const roleExists = roleById.get(rid);
    if (!roleExists) {
      res.status(404).json({ error: 'One or more roles do not belong to this server.' });
      return;
    }
    const rolePerms = parseStoredPermissions(roleExists.permissions_json);
    if (rolePerms.administrator && !requesterHasAdmin) {
      res.status(403).json({ error: 'Only the server owner or an Administrator can assign an Administrator role.' });
      return;
    }
    if (!existingTargetSet.has(rid) && !canActorManageRolePosition(actor, Number(roleExists.position || 0))) {
      res.status(403).json({
        error: `You cannot assign "${roleExists.name}" because it is positioned equal to or higher than your highest role.`,
      });
      return;
    }
    validatedRoleNames.push(roleExists.name);
  }

  // Also ensure actor cannot strip a role positioned at or above their own highest role
  for (const prevRid of existingTargetRoleIds) {
    if (!requestedSet.has(prevRid)) {
      const prevRole = roleById.get(prevRid);
      if (prevRole && !canActorManageRolePosition(actor, Number(prevRole.position || 0))) {
        res.status(403).json({
          error: `You cannot remove "${prevRole.name}" because it is positioned equal to or higher than your highest role.`,
        });
        return;
      }
    }
  }

  const targetUser = ctx.db.prepare('SELECT display_name, is_bot FROM users WHERE id = ?').get(targetUserId) as
    | { display_name: string; is_bot?: number }
    | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const isBot = Number(targetUser.is_bot || 0) === 1;
  if (!isBot) {
    const isServerMember = ctx.db
      .prepare('SELECT 1 FROM server_members WHERE server_id = ? AND user_id = ?')
      .get(serverId, targetUserId);
    if (!isServerMember) {
      res.status(404).json({ error: 'User is not a member of this server.' });
      return;
    }
  } else {
    const bot = ensureServerBot(ctx.db, serverId);
    if (bot.botUserId !== targetUserId) {
      res.status(404).json({ error: 'Bot does not belong to this server.' });
      return;
    }
  }

  setMemberRoles(ctx.db, serverId, targetUserId, requestedRoleIds);
  const label = validatedRoleNames.length > 0 ? validatedRoleNames.join(', ') : 'No Role';
  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'member.role_changed',
    `Assigned roles [${label}] to ${targetUser.display_name || targetUserId}`
  );

  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ ok: true, roleIds: requestedRoleIds });
});

// Member Timeout (requires timeoutMembers)
app.patch('/api/servers/:serverId/members/:userId/timeout', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'timeoutMembers')) {
    res.status(403).json({ error: 'Missing permission: timeoutMembers.' });
    return;
  }
  if (targetUserId === req.user!.id) {
    res.status(400).json({ error: 'You cannot time out yourself.' });
    return;
  }

  const { durationMinutes } = req.body as { durationMinutes?: number | null };
  const timedOutUntil =
    durationMinutes && durationMinutes > 0
      ? Date.now() + Math.min(60 * 24 * 7, Math.floor(durationMinutes)) * 60_000
      : null;

  const targetUser = ctx.db.prepare('SELECT display_name, is_bot FROM users WHERE id = ?').get(targetUserId) as
    | { display_name: string; is_bot?: number }
    | undefined;
  if (Number(targetUser?.is_bot || 0) === 1) {
    res.status(400).json({ error: 'Server bots cannot be timed out. Disable the bot in Server Bot settings instead.' });
    return;
  }

  const timeoutActor = getHierarchyActorForUser(serverId, req.user!.id);
  const timeoutTarget = getHierarchyActorForUser(serverId, targetUserId);
  if (!canActorModerateMember(timeoutActor, timeoutTarget)) {
    res.status(403).json({ error: 'You cannot time out a member with an equal or higher role.' });
    return;
  }

  ctx.db
    .prepare('UPDATE server_members SET timed_out_until = ? WHERE server_id = ? AND user_id = ?')
    .run(timedOutUntil, serverId, targetUserId);
  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    timedOutUntil ? 'member.timed_out' : 'member.timeout_cleared',
    timedOutUntil
      ? `Timed out ${targetUser?.display_name || targetUserId} for ${durationMinutes} min`
      : `Cleared timeout for ${targetUser?.display_name || targetUserId}`
  );

  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ ok: true, timedOutUntil });
});

// Kick Member (requires kickMembers)
app.delete('/api/servers/:serverId/members/:userId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'kickMembers')) {
    res.status(403).json({ error: 'Missing permission: kickMembers.' });
    return;
  }
  if (targetUserId === req.user!.id) {
    res.status(400).json({ error: 'You cannot kick yourself.' });
    return;
  }

  const targetUser = ctx.db.prepare('SELECT display_name, global_role, is_bot FROM users WHERE id = ?').get(targetUserId) as
    | { display_name: string; global_role: string; is_bot?: number }
    | undefined;
  if (Number(targetUser?.is_bot || 0) === 1) {
    res.status(400).json({ error: 'Server bots cannot be kicked. Disable the bot in Server Bot settings instead.' });
    return;
  }
  if (targetUser?.global_role === 'admin') {
    res.status(403).json({ error: 'Global administrators cannot be kicked from servers.' });
    return;
  }

  const kickActor = getHierarchyActorForUser(serverId, req.user!.id);
  const kickTarget = getHierarchyActorForUser(serverId, targetUserId);
  if (!canActorModerateMember(kickActor, kickTarget)) {
    res.status(403).json({ error: 'You cannot kick a member with an equal or higher role.' });
    return;
  }

  ctx.db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  ctx.db.prepare('DELETE FROM server_member_roles WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'member.kicked',
    `Removed ${targetUser?.display_name || targetUserId} from server`
  );
  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ ok: true });
});

// Server Bans (requires banMembers)
app.get('/api/servers/:serverId/bans', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'banMembers')) {
    res.status(403).json({ error: 'Missing permission: banMembers.' });
    return;
  }
  res.json({ bans: getServerBans(ctx.db, serverId) });
});

app.post('/api/servers/:serverId/bans', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'banMembers')) {
    res.status(403).json({ error: 'Missing permission: banMembers.' });
    return;
  }
  const { userId, reason } = req.body as { userId?: string; reason?: string };
  const targetUserId = String(userId || '').trim();
  if (!targetUserId || targetUserId === req.user!.id) {
    res.status(400).json({ error: 'Select a valid member to ban.' });
    return;
  }
  const srv = ctx.db.prepare('SELECT owner_id FROM servers WHERE id = ?').get(serverId) as
    | { owner_id: string }
    | undefined;
  if (srv?.owner_id === targetUserId) {
    res.status(403).json({ error: 'The server owner cannot be banned.' });
    return;
  }
  const targetUser = ctx.db
    .prepare('SELECT display_name, global_role, is_bot FROM users WHERE id = ?')
    .get(targetUserId) as { display_name: string; global_role: string; is_bot?: number } | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (Number(targetUser.is_bot || 0) === 1) {
    res.status(400).json({ error: 'Server bots cannot be banned. Disable the bot in Server Bot settings instead.' });
    return;
  }
  if (targetUser.global_role === 'admin') {
    res.status(403).json({ error: 'Global administrators cannot be banned from servers.' });
    return;
  }

  const banActor = getHierarchyActorForUser(serverId, req.user!.id);
  const banTarget = getHierarchyActorForUser(serverId, targetUserId);
  if (!canActorModerateMember(banActor, banTarget)) {
    res.status(403).json({ error: 'You cannot ban a member with an equal or higher role.' });
    return;
  }

  const cleanReason = String(reason || '').trim().slice(0, 200);
  ctx.db
    .prepare(
      `INSERT OR REPLACE INTO server_bans (server_id, user_id, banned_by_id, reason, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(serverId, targetUserId, req.user!.id, cleanReason, Date.now());
  ctx.db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  ctx.db.prepare('DELETE FROM server_member_roles WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'member.banned',
    `Banned ${targetUser.display_name}${cleanReason ? ` (${cleanReason})` : ''}`
  );
  broadcastEvent({ type: 'roles:updated', serverId });
  res.status(201).json({ ok: true, bans: getServerBans(ctx.db, serverId) });
});

app.delete('/api/servers/:serverId/bans/:userId', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'banMembers')) {
    res.status(403).json({ error: 'Missing permission: banMembers.' });
    return;
  }
  ctx.db.prepare('DELETE FROM server_bans WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  recordAuditLog(ctx.db, serverId, req.user!.id, 'member.unbanned', `Unbanned user ${targetUserId}`);
  res.json({ ok: true, bans: getServerBans(ctx.db, serverId) });
});

// ============================================================================
// E2EE Channel Messages, Pinning & Reactions Routes
// ============================================================================

app.get('/api/channels/:channelId/messages', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const access = getChannelAccessForUser(channelId, req.user!);

  if (!access.exists) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (!access.canView) {
    res.status(403).json({ error: 'Not authorized to view this private channel.' });
    return;
  }

  const messages = getChannelMessages(ctx, channelId, 120);
  res.json({ messages });
});

app.post('/api/channels/:channelId/messages', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const access = getChannelAccessForUser(channelId, req.user!);

  if (!access.exists || !access.serverId) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (!access.canView || !access.canSend) {
    res.status(403).json({ error: 'You do not have permission to send messages in this channel.' });
    return;
  }
  if (isMemberTimedOut(access.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  const { ciphertext, iv, algorithm, keyFingerprint, attachmentIds, replyToMessageId } = req.body as {
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
    attachmentIds?: string[];
    replyToMessageId?: string | null;
  };

  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted message payload (ciphertext, iv, keyFingerprint) is required.' });
    return;
  }

  const permCtx = getMemberPermissionContext(access.serverId, req.user!);
  const resolvedPermissions =
    permCtx.isOwner || req.user!.globalRole === 'admin'
      ? FULL_ADMIN_PERMISSIONS
      : normalizeServerPermissions(permCtx.rolePermissions ?? undefined, DEFAULT_MEMBER_PERMISSIONS);
  const botCheck = evaluateIncomingMessageForBot(ctx, broadcastEvent, {
    serverId: access.serverId,
    channelId,
    user: req.user!,
    isServerOwner: permCtx.isOwner,
    rolePermissions: resolvedPermissions,
    ciphertext,
    iv,
  });
  if (botCheck.blocked) {
    res.status(403).json({
      error: botCheck.reason || 'Message blocked by server Auto-Mod.',
      automodBlocked: true,
    });
    return;
  }

  let validReplyId: string | null = null;
  if (typeof replyToMessageId === 'string' && replyToMessageId.trim()) {
    const refMsg = ctx.db
      .prepare('SELECT id FROM messages WHERE id = ? AND channel_id = ?')
      .get(replyToMessageId.trim(), channelId) as { id: string } | undefined;
    if (refMsg) validReplyId = refMsg.id;
  }

  const msgId = `msg_${crypto.randomUUID().slice(0, 14)}`;
  const now = Date.now();

  ctx.db
    .prepare(
      `INSERT INTO messages (
        id, channel_id, server_id, author_id, ciphertext, iv, algorithm, key_fingerprint, pinned, reply_to_message_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      msgId,
      channelId,
      access.serverId,
      req.user!.id,
      ciphertext,
      iv,
      algorithm || 'AES-256-GCM',
      keyFingerprint,
      validReplyId,
      now
    );

  if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
    const linkStmt = ctx.db.prepare(
      'UPDATE attachments SET message_id = ? WHERE id = ? AND channel_id = ? AND uploader_id = ?'
    );
    for (const attId of attachmentIds) {
      linkStmt.run(msgId, String(attId), channelId, req.user!.id);
    }
  }

  const messages = getChannelMessages(ctx, channelId, 120);
  const created = messages.find((m) => m.id === msgId);

  broadcastEvent({ type: 'message:created', channelId, serverId: access.serverId, message: created });

  if (botCheck.bot && botCheck.plaintext) {
    handleBotCommandIfApplicable(ctx, broadcastEvent, {
      bot: botCheck.bot,
      serverId: access.serverId,
      channelId,
      messageId: msgId,
      plaintext: botCheck.plaintext,
      actor: req.user!,
      isServerOwner: permCtx.isOwner,
      rolePermissions: resolvedPermissions,
    });
  }

  res.status(201).json({ message: created });
});

app.patch('/api/channels/:channelId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const messageId = String(req.params.messageId);
  const access = getChannelAccessForUser(channelId, req.user!);
  if (!access.exists || !access.canView) {
    res.status(403).json({ error: 'Not authorized to access this channel.' });
    return;
  }

  const msg = ctx.db
    .prepare(
      `SELECT id, author_id, server_id, ciphertext, iv, algorithm, key_fingerprint, created_at, edited_at
       FROM messages
       WHERE id = ? AND channel_id = ?`
    )
    .get(messageId, channelId) as
    | {
        id: string;
        author_id: string;
        server_id: string;
        ciphertext: string;
        iv: string;
        algorithm: string;
        key_fingerprint: string;
        created_at: number;
        edited_at: number | null;
      }
    | undefined;
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (msg.author_id !== req.user!.id) {
    res.status(403).json({ error: 'You can only edit your own messages.' });
    return;
  }

  const { ciphertext, iv, algorithm, keyFingerprint } = req.body as {
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
  };
  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted message payload is required.' });
    return;
  }

  // Archive the previous encrypted ciphertext before overwriting (zero-knowledge edit history)
  recordMessageEditSnapshot(ctx.db, {
    messageId,
    scope: 'channel',
    ciphertext: msg.ciphertext,
    iv: msg.iv,
    algorithm: msg.algorithm || 'AES-256-GCM',
    keyFingerprint: msg.key_fingerprint,
    editedAt: msg.edited_at ?? msg.created_at,
  });

  const editedAt = Date.now();
  ctx.db
    .prepare(
      `UPDATE messages
       SET ciphertext = ?, iv = ?, algorithm = ?, key_fingerprint = ?, edited_at = ?
       WHERE id = ? AND channel_id = ?`
    )
    .run(ciphertext, iv, algorithm || 'AES-256-GCM', keyFingerprint, editedAt, messageId, channelId);

  const messages = getChannelMessages(ctx, channelId, 120);
  const updated = messages.find((m) => m.id === messageId);
  broadcastEvent({ type: 'message:updated', channelId, serverId: msg.server_id, message: updated });
  res.json({ message: updated });
});

app.get('/api/channels/:channelId/messages/:messageId/history', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const messageId = String(req.params.messageId);
  const access = getChannelAccessForUser(channelId, req.user!);
  if (!access.exists || !access.canView) {
    res.status(403).json({ error: 'Not authorized to access this channel.' });
    return;
  }

  const exists = ctx.db
    .prepare('SELECT id FROM messages WHERE id = ? AND channel_id = ?')
    .get(messageId, channelId) as { id: string } | undefined;
  if (!exists) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const history = getMessageEditHistory(ctx.db, 'channel', messageId);
  res.json({ history });
});

// Pin / Unpin Channel Message (requires pinMessages)
app.post('/api/channels/:channelId/messages/:messageId/pin', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const messageId = String(req.params.messageId);

  const msg = ctx.db
    .prepare('SELECT id, server_id, pinned FROM messages WHERE id = ? AND channel_id = ?')
    .get(messageId, channelId) as { id: string; server_id: string; pinned: number } | undefined;

  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const perm = getMemberPermissionContext(msg.server_id, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'pinMessages')) {
    res.status(403).json({ error: 'Missing permission: pinMessages.' });
    return;
  }

  const nextPinned = msg.pinned ? 0 : 1;
  ctx.db.prepare('UPDATE messages SET pinned = ? WHERE id = ?').run(nextPinned, messageId);
  recordAuditLog(
    ctx.db,
    msg.server_id,
    req.user!.id,
    nextPinned ? 'message.pinned' : 'message.unpinned',
    `${nextPinned ? 'Pinned' : 'Unpinned'} a message in channel`
  );

  broadcastEvent({ type: 'message:pinned', channelId, messageId, pinned: Boolean(nextPinned) });
  res.json({ ok: true, pinned: Boolean(nextPinned) });
});

app.delete('/api/channels/:channelId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const messageId = String(req.params.messageId);

  const msg = ctx.db
    .prepare('SELECT id, server_id, author_id FROM messages WHERE id = ? AND channel_id = ?')
    .get(messageId, channelId) as { id: string; server_id: string; author_id: string } | undefined;

  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const perm = getMemberPermissionContext(msg.server_id, req.user!);
  const canDelete =
    msg.author_id === req.user!.id ||
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages');

  if (!canDelete) {
    res.status(403).json({ error: 'Missing permission to delete this message.' });
    return;
  }

  const attachRows = ctx.db
    .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
    .all(messageId) as Array<{ id: string; stored_filename: string }>;

  for (const a of attachRows) {
    deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, a.id, a.stored_filename);
  }

  ctx.db.prepare('DELETE FROM messages WHERE id = ?').run(messageId);
  if (msg.author_id !== req.user!.id) {
    recordAuditLog(ctx.db, msg.server_id, req.user!.id, 'message.deleted', 'Deleted a member message');
  }
  broadcastEvent({ type: 'message:deleted', channelId, messageId });
  res.json({ ok: true });
});

app.post('/api/messages/:messageId/reactions', requireAuth, (req: AuthedRequest, res) => {
  const messageId = String(req.params.messageId);
  const { emoji } = req.body as { emoji?: string };
  const emojiCheck = validateReactionEmoji(emoji || '');
  if (!emojiCheck.valid) {
    res.status(400).json({ error: emojiCheck.reason });
    return;
  }

  const msg = ctx.db
    .prepare('SELECT id, channel_id, server_id FROM messages WHERE id = ?')
    .get(messageId) as { id: string; channel_id: string; server_id: string } | undefined;

  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const perm = getMemberPermissionContext(msg.server_id, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'addReactions')) {
    res.status(403).json({ error: 'Missing permission: addReactions.' });
    return;
  }
  if (isMemberTimedOut(perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(messageId, req.user!.id, emojiCheck.clean);

  const isAdding = !existing;
  if (existing) {
    ctx.db
      .prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .run(messageId, req.user!.id, emojiCheck.clean);
  } else {
    const accessCheck = validateCustomReactionUsageForUser(
      req.user!,
      emojiCheck.clean,
      'channel',
      msg.server_id
    );
    if (!accessCheck.allowed) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }
    ctx.db
      .prepare(
        'INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(messageId, req.user!.id, emojiCheck.clean, Date.now());
  }

  const roleChange = handleBotReactionRoleToggle(ctx, broadcastEvent, {
    messageId,
    serverId: msg.server_id,
    userId: req.user!.id,
    emoji: emojiCheck.clean,
    isAdding,
  });

  const reactRows = ctx.db
    .prepare(
      `SELECT mr.emoji, mr.user_id, u.username
       FROM message_reactions mr
       INNER JOIN users u ON u.id = mr.user_id
       WHERE mr.message_id = ?
       ORDER BY mr.created_at ASC`
    )
    .all(messageId) as Array<{ emoji: string; user_id: string; username: string }>;

  const reactions = groupReactions(reactRows);
  broadcastEvent({
    type: 'reaction:updated',
    channelId: msg.channel_id,
    messageId,
    reactions,
  });
  res.json({ reactions, roleChange });
});

// ============================================================================
// Server Bot, Auto-Moderation, Reaction Roles & Warnings API
// ============================================================================

app.get('/api/servers/:serverId/bot', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'Not a member of this server.' });
    return;
  }
  const canManage =
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageBot') ||
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer') ||
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles') ||
    hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'timeoutMembers');

  const bot = ensureServerBot(ctx.db, serverId);
  const reactionRoles = getReactionRolePanels(ctx.db, serverId);
  const warnings = canManage ? getServerWarnings(ctx.db, serverId) : [];

  res.json({ bot, reactionRoles, warnings, canManage });
});

app.patch('/api/servers/:serverId/bot', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  const canConfigure =
    perm.isMember &&
    (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageBot') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles'));
  if (!canConfigure) {
    res.status(403).json({ error: 'Missing permission: manageBot, manageServer, or manageRoles.' });
    return;
  }

  const requesterHasAdmin =
    req.user!.globalRole === 'admin' ||
    perm.isOwner ||
    Boolean(perm.rolePermissions?.administrator);

  const body = (req.body || {}) as Record<string, unknown>;

  const validateTextChannel = (chId: unknown): string | null | undefined => {
    if (chId === undefined) return undefined;
    if (chId === null || chId === '') return null;
    const clean = String(chId).trim();
    const row = ctx.db
      .prepare(`SELECT id FROM channels WHERE id = ? AND server_id = ? AND type = 'text'`)
      .get(clean, serverId) as { id: string } | undefined;
    return row ? row.id : undefined;
  };

  let welcomeChannelId = validateTextChannel(body.welcomeChannelId);
  if (body.welcomeChannelId && welcomeChannelId === undefined) {
    res.status(400).json({ error: 'Welcome channel must be a text channel in this server.' });
    return;
  }
  let modLogChannelId = validateTextChannel(body.modLogChannelId);
  if (body.modLogChannelId && modLogChannelId === undefined) {
    res.status(400).json({ error: 'Mod log channel must be a text channel in this server.' });
    return;
  }

  let autoRoleId: string | null | undefined = undefined;
  if (body.autoRoleId !== undefined) {
    if (body.autoRoleId === null || body.autoRoleId === '') {
      autoRoleId = null;
    } else {
      const roleRow = ctx.db
        .prepare('SELECT id, permissions_json FROM server_roles WHERE id = ? AND server_id = ?')
        .get(String(body.autoRoleId).trim(), serverId) as
        | { id: string; permissions_json: string }
        | undefined;
      if (!roleRow) {
        res.status(400).json({ error: 'Auto-role must belong to this server.' });
        return;
      }
      if (!requesterHasAdmin && isPrivilegedRolePermissions(parseStoredPermissions(roleRow.permissions_json))) {
        res.status(400).json({
          error: 'Only the server owner or an Administrator can configure an Administrator auto-role.',
        });
        return;
      }
      autoRoleId = roleRow.id;
    }
  }

  let nextIconId: string | null | undefined = undefined;
  if (body.iconId !== undefined) {
    const iconCheck = validateOptionalIconId(body.iconId);
    if (!iconCheck.valid) {
      res.status(400).json({ error: 'Invalid bot icon reference.' });
      return;
    }
    nextIconId = iconCheck.value;
  }

  const updated = updateServerBotConfig(ctx.db, serverId, {
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
    name: typeof body.name === 'string' ? body.name : undefined,
    avatarColor: typeof body.avatarColor === 'string' ? body.avatarColor : undefined,
    iconId: nextIconId,
    prefix: typeof body.prefix === 'string' ? body.prefix : undefined,
    welcomeEnabled: body.welcomeEnabled !== undefined ? Boolean(body.welcomeEnabled) : undefined,
    welcomeChannelId,
    welcomeMessage: typeof body.welcomeMessage === 'string' ? body.welcomeMessage : undefined,
    autoRoleId,
    modLogChannelId,
    autoMod: body.autoMod !== undefined ? (body.autoMod as never) : undefined,
    customCommands: body.customCommands !== undefined ? (body.customCommands as never) : undefined,
    commandRoleLocks:
      body.commandRoleLocks !== undefined ? (body.commandRoleLocks as never) : undefined,
  });

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'bot.config.updated',
    `Updated server bot "${updated.name}" (${updated.enabled ? 'enabled' : 'disabled'}, prefix "${updated.prefix}")`
  );
  broadcastEvent({ type: 'user:updated', serverId, userId: updated.botUserId, botUpdated: true });
  broadcastEvent({ type: 'roles:updated', serverId });
  res.json({ bot: updated });
});

app.post('/api/servers/:serverId/bot/reaction-roles', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  const canCreate =
    perm.isMember &&
    (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageBot') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer'));
  if (!canCreate) {
    res.status(403).json({ error: 'Missing permission: manageBot, manageRoles, or manageServer.' });
    return;
  }
  const requesterHasAdmin =
    req.user!.globalRole === 'admin' ||
    perm.isOwner ||
    Boolean(perm.rolePermissions?.administrator);

  const { channelId, title, description, mode, items } = req.body as {
    channelId?: string;
    title?: string;
    description?: string;
    mode?: string;
    items?: Array<{ emoji?: string; roleId?: string; label?: string }>;
  };

  const cleanChannelId = String(channelId || '').trim();
  const chRow = ctx.db
    .prepare(`SELECT id, name FROM channels WHERE id = ? AND server_id = ? AND type = 'text'`)
    .get(cleanChannelId, serverId) as { id: string; name: string } | undefined;
  if (!chRow) {
    res.status(400).json({ error: 'Select a valid text channel in this server.' });
    return;
  }

  const cleanTitle = String(title || '').trim().slice(0, 80);
  if (!cleanTitle) {
    res.status(400).json({ error: 'Panel title is required.' });
    return;
  }
  const cleanDesc = String(description || '').trim().slice(0, 400);
  const cleanMode = mode === 'single' ? 'single' : 'multiple';

  if (!Array.isArray(items) || items.length === 0 || items.length > 12) {
    res.status(400).json({ error: 'Add between 1 and 12 emoji-to-role mappings.' });
    return;
  }

  const seenEmojis = new Set<string>();
  const validatedItems: Array<{ emoji: string; roleId: string; roleName: string; label: string }> = [];

  for (const rawItem of items) {
    const emojiCheck = validateReactionEmoji(String(rawItem?.emoji || ''));
    if (!emojiCheck.valid) {
      res.status(400).json({ error: emojiCheck.reason || 'Invalid reaction emoji.' });
      return;
    }
    if (seenEmojis.has(emojiCheck.clean)) {
      res.status(400).json({ error: `Duplicate emoji "${emojiCheck.clean}" in reaction role panel.` });
      return;
    }
    seenEmojis.add(emojiCheck.clean);

    const roleId = String(rawItem?.roleId || '').trim();
    const roleRow = ctx.db
      .prepare('SELECT id, name, permissions_json FROM server_roles WHERE id = ? AND server_id = ?')
      .get(roleId, serverId) as
      | { id: string; name: string; permissions_json: string }
      | undefined;
    if (!roleRow) {
      res.status(400).json({ error: 'Every mapped role must belong to this server.' });
      return;
    }
    if (!requesterHasAdmin && isPrivilegedRolePermissions(parseStoredPermissions(roleRow.permissions_json))) {
      res.status(400).json({
        error: `Only the server owner or an Administrator can add Administrator role "${roleRow.name}" to reaction roles.`,
      });
      return;
    }

    validatedItems.push({
      emoji: emojiCheck.clean,
      roleId: roleRow.id,
      roleName: roleRow.name,
      label: String(rawItem?.label || '').trim().slice(0, 80),
    });
  }

  // Ensure server bot exists and is enabled when publishing a Reaction Role panel
  let bot = ensureServerBot(ctx.db, serverId);
  if (!bot.enabled) {
    bot = updateServerBotConfig(ctx.db, serverId, { enabled: true });
  }

  const markdown = buildReactionRolePanelMarkdown({
    title: cleanTitle,
    description: cleanDesc,
    mode: cleanMode,
    items: validatedItems,
  });

  const postedMsg = postEncryptedBotMessage(ctx, broadcastEvent, {
    serverId,
    channelId: chRow.id,
    botUserId: bot.botUserId,
    text: markdown,
  });

  if (!postedMsg) {
    res.status(500).json({ error: 'Unable to publish encrypted reaction role message.' });
    return;
  }

  const panelId = `rrp_${crypto.randomUUID().slice(0, 12)}`;
  const now = Date.now();
  ctx.db
    .prepare(
      `INSERT INTO bot_reaction_roles (id, server_id, channel_id, message_id, title, description, mode, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(panelId, serverId, chRow.id, postedMsg.id, cleanTitle, cleanDesc, cleanMode, now);

  const insertItemStmt = ctx.db.prepare(
    `INSERT INTO bot_reaction_role_items (id, panel_id, emoji, role_id, label)
     VALUES (?, ?, ?, ?, ?)`
  );
  const seedReactStmt = ctx.db.prepare(
    `INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji, created_at)
     VALUES (?, ?, ?, ?)`
  );

  for (let i = 0; i < validatedItems.length; i++) {
    const it = validatedItems[i];
    insertItemStmt.run(`rri_${crypto.randomUUID().slice(0, 12)}`, panelId, it.emoji, it.roleId, it.label);
    seedReactStmt.run(postedMsg.id, bot.botUserId, it.emoji, now + i);
  }

  // Broadcast seeded bot reactions so everyone immediately sees the clickable reaction buttons
  const seededReactRows = ctx.db
    .prepare(
      `SELECT mr.emoji, mr.user_id, u.username
       FROM message_reactions mr
       INNER JOIN users u ON u.id = mr.user_id
       WHERE mr.message_id = ?
       ORDER BY mr.created_at ASC`
    )
    .all(postedMsg.id) as Array<{ emoji: string; user_id: string; username: string }>;
  const reactions = groupReactions(seededReactRows);
  broadcastEvent({
    type: 'reaction:updated',
    channelId: chRow.id,
    messageId: postedMsg.id,
    reactions,
  });

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'bot.reaction_panel.created',
    `Published reaction role panel "${cleanTitle}" in #${chRow.name} (${validatedItems.length} roles)`
  );

  const panels = getReactionRolePanels(ctx.db, serverId);
  const createdPanel = panels.find((p) => p.id === panelId) || null;
  res.status(201).json({ panel: createdPanel, panels, bot });
});

app.delete(
  '/api/servers/:serverId/bot/reaction-roles/:panelId',
  requireAuth,
  (req: AuthedRequest, res) => {
    const serverId = String(req.params.serverId);
    const panelId = String(req.params.panelId);
    const deleteMsg = String(req.query.deleteMessage || '') === '1';

    const perm = getMemberPermissionContext(serverId, req.user!);
    const canDelete =
      perm.isMember &&
      (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageRoles') ||
        hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer'));
    if (!canDelete) {
      res.status(403).json({ error: 'Missing permission: manageRoles or manageServer.' });
      return;
    }

    const panel = ctx.db
      .prepare(
        'SELECT id, title, channel_id, message_id FROM bot_reaction_roles WHERE id = ? AND server_id = ?'
      )
      .get(panelId, serverId) as
      | { id: string; title: string; channel_id: string; message_id: string }
      | undefined;
    if (!panel) {
      res.status(404).json({ error: 'Reaction role panel not found.' });
      return;
    }

    ctx.db.prepare('DELETE FROM bot_reaction_roles WHERE id = ?').run(panelId);

    if (deleteMsg) {
      ctx.db.prepare('DELETE FROM messages WHERE id = ? AND server_id = ?').run(panel.message_id, serverId);
      broadcastEvent({
        type: 'message:deleted',
        channelId: panel.channel_id,
        messageId: panel.message_id,
      });
    }

    recordAuditLog(
      ctx.db,
      serverId,
      req.user!.id,
      'bot.reaction_panel.deleted',
      `Removed reaction role panel "${panel.title}"`
    );
    res.json({ ok: true, panels: getReactionRolePanels(ctx.db, serverId) });
  }
);

app.post('/api/servers/:serverId/bot/warnings', requireAuth, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  const perm = getMemberPermissionContext(serverId, req.user!);
  const canWarn =
    perm.isMember &&
    (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'timeoutMembers') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'kickMembers') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer'));
  if (!canWarn) {
    res.status(403).json({ error: 'Missing moderation permission to issue warnings.' });
    return;
  }

  const { userId, reason } = req.body as { userId?: string; reason?: string };
  const targetUserId = String(userId || '').trim();
  const cleanReason = String(reason || '').trim().slice(0, 300);
  if (!targetUserId || !cleanReason) {
    res.status(400).json({ error: 'Target member and warning reason are required.' });
    return;
  }

  const memberRow = ctx.db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.global_role, s.owner_id
       FROM server_members sm
       INNER JOIN users u ON u.id = sm.user_id
       INNER JOIN servers s ON s.id = sm.server_id
       WHERE sm.server_id = ? AND sm.user_id = ?`
    )
    .get(serverId, targetUserId) as
    | { id: string; username: string; display_name: string; global_role: string; owner_id: string }
    | undefined;
  if (!memberRow) {
    res.status(404).json({ error: 'Member not found in this server.' });
    return;
  }
  if (memberRow.owner_id === memberRow.id || memberRow.global_role === 'admin') {
    res.status(403).json({ error: 'Server owners and global administrators cannot be warned.' });
    return;
  }

  const { warningCount } = addServerWarning(ctx.db, {
    serverId,
    userId: targetUserId,
    moderatorId: req.user!.id,
    reason: cleanReason,
    source: 'manual',
  });

  const bot = ensureServerBot(ctx.db, serverId);
  if (
    bot.enabled &&
    bot.autoMod.warnThresholdForTimeout > 0 &&
    warningCount >= bot.autoMod.warnThresholdForTimeout
  ) {
    const mins = Math.max(1, Math.min(1440, bot.autoMod.timeoutMinutes || 5));
    ctx.db
      .prepare('UPDATE server_members SET timed_out_until = ? WHERE server_id = ? AND user_id = ?')
      .run(Date.now() + mins * 60 * 1000, serverId, targetUserId);
    broadcastEvent({ type: 'member:updated', serverId, userId: targetUserId });
  }

  recordAuditLog(
    ctx.db,
    serverId,
    req.user!.id,
    'bot.warn',
    `Warned @${memberRow.username} (#${warningCount}): ${cleanReason}`
  );
  postBotModLog(
    ctx,
    broadcastEvent,
    bot,
    `### Member Warned\n- **Member:** ${memberRow.display_name} (@${memberRow.username})\n- **Moderator:** ${req.user!.displayName}\n- **Reason:** ${cleanReason}\n- **Total Warnings:** ${warningCount}`
  );

  res.status(201).json({ warningCount, warnings: getServerWarnings(ctx.db, serverId) });
});

app.delete(
  '/api/servers/:serverId/bot/warnings/:userId',
  requireAuth,
  (req: AuthedRequest, res) => {
    const serverId = String(req.params.serverId);
    const targetUserId = String(req.params.userId);
    const perm = getMemberPermissionContext(serverId, req.user!);
    const canClear =
      perm.isMember &&
      (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'timeoutMembers') ||
        hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageServer'));
    if (!canClear) {
      res.status(403).json({ error: 'Missing moderation permission to clear warnings.' });
      return;
    }

    const cleared = clearUserWarnings(ctx.db, serverId, targetUserId);
    recordAuditLog(
      ctx.db,
      serverId,
      req.user!.id,
      'bot.warnings.cleared',
      `Cleared ${cleared} moderation warning(s)`
    );
    res.json({ ok: true, cleared, warnings: getServerWarnings(ctx.db, serverId) });
  }
);

// ============================================================================
// Forum Channels & End-to-End Encrypted Threads
// ============================================================================

app.get('/api/forums/:channelId/threads', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const ch = ctx.db
    .prepare('SELECT id, server_id, type FROM channels WHERE id = ?')
    .get(channelId) as { id: string; server_id: string; type: string } | undefined;

  if (!ch || ch.type !== 'forum') {
    res.status(404).json({ error: 'Forum channel not found.' });
    return;
  }

  const perm = getMemberPermissionContext(ch.server_id, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'You are not a member of this server.' });
    return;
  }

  res.json({ threads: getForumThreadsForChannel(ctx.db, channelId) });
});

app.post('/api/forums/:channelId/threads', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const ch = ctx.db
    .prepare('SELECT id, server_id, type FROM channels WHERE id = ?')
    .get(channelId) as { id: string; server_id: string; type: string } | undefined;

  if (!ch || ch.type !== 'forum') {
    res.status(404).json({ error: 'Forum channel not found.' });
    return;
  }

  const perm = getMemberPermissionContext(ch.server_id, req.user!);
  if (
    !perm.isMember ||
    !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'createForumThreads') ||
    !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'sendMessages')
  ) {
    res.status(403).json({ error: 'Missing permission to create forum threads.' });
    return;
  }
  if (isMemberTimedOut(perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  const { title, tags, ciphertext, iv, algorithm, keyFingerprint, attachmentIds } = req.body as {
    title?: string;
    tags?: unknown;
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
    attachmentIds?: string[];
  };

  const cleanTitle = (title || '').trim().slice(0, 120);
  if (cleanTitle.length < 2) {
    res.status(400).json({ error: 'Thread title must be at least 2 characters.' });
    return;
  }
  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted starter post payload is required.' });
    return;
  }

  const cleanTags = normalizeForumTags(tags);
  const threadId = `ft_${crypto.randomUUID().slice(0, 12)}`;
  const postId = `fp_${crypto.randomUUID().slice(0, 14)}`;
  const now = Date.now();

  ctx.db
    .prepare(
      `INSERT INTO forum_threads (
        id, channel_id, server_id, title, tags_json, author_id, pinned, locked, created_at, last_activity_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
    )
    .run(threadId, channelId, ch.server_id, cleanTitle, JSON.stringify(cleanTags), req.user!.id, now, now);

  ctx.db
    .prepare(
      `INSERT INTO forum_posts (
        id, thread_id, channel_id, server_id, author_id, ciphertext, iv, algorithm, key_fingerprint, is_starter, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      postId,
      threadId,
      channelId,
      ch.server_id,
      req.user!.id,
      ciphertext,
      iv,
      algorithm || 'AES-256-GCM',
      keyFingerprint.slice(0, 32),
      now
    );

  if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
    const linkStmt = ctx.db.prepare(
      'UPDATE attachments SET message_id = ?, forum_thread_id = ? WHERE id = ? AND channel_id = ? AND uploader_id = ?'
    );
    for (const attId of attachmentIds) {
      if (typeof attId === 'string') {
        linkStmt.run(postId, threadId, attId, channelId, req.user!.id);
      }
    }
  }

  const thread = getForumThreadsForChannel(ctx.db, channelId).find((t) => t.id === threadId);
  const posts = getForumThreadPosts(ctx.db, threadId);

  broadcastEvent({
    type: 'forum:thread:created',
    serverId: ch.server_id,
    channelId,
    thread,
  });
  res.status(201).json({ thread, posts });
});

app.get('/api/forum-threads/:threadId/posts', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const threadRow = ctx.db
    .prepare('SELECT id, channel_id, server_id FROM forum_threads WHERE id = ?')
    .get(threadId) as { id: string; channel_id: string; server_id: string } | undefined;

  if (!threadRow) {
    res.status(404).json({ error: 'Forum thread not found.' });
    return;
  }

  const perm = getMemberPermissionContext(threadRow.server_id, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'You are not a member of this server.' });
    return;
  }

  const thread = getForumThreadsForChannel(ctx.db, threadRow.channel_id).find((t) => t.id === threadId);
  const posts = getForumThreadPosts(ctx.db, threadId);
  res.json({ thread, posts });
});

app.post('/api/forum-threads/:threadId/posts', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const threadRow = ctx.db
    .prepare('SELECT id, channel_id, server_id, locked FROM forum_threads WHERE id = ?')
    .get(threadId) as { id: string; channel_id: string; server_id: string; locked: number } | undefined;

  if (!threadRow) {
    res.status(404).json({ error: 'Forum thread not found.' });
    return;
  }

  const perm = getMemberPermissionContext(threadRow.server_id, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'sendMessages')) {
    res.status(403).json({ error: 'Missing permission: sendMessages.' });
    return;
  }
  if (isMemberTimedOut(perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  const canBypassLock = hasPermission(
    req.user!.globalRole,
    perm.isOwner,
    perm.rolePermissions,
    'manageChannels'
  );
  if (Number(threadRow.locked) === 1 && !canBypassLock) {
    res.status(403).json({ error: 'This thread is locked. Only moderators can post replies.' });
    return;
  }

  const { ciphertext, iv, algorithm, keyFingerprint, attachmentIds } = req.body as {
    ciphertext?: string;
    iv?: string;
    algorithm?: string;
    keyFingerprint?: string;
    attachmentIds?: string[];
  };

  if (!ciphertext || !iv || !keyFingerprint) {
    res.status(400).json({ error: 'Encrypted reply payload is required.' });
    return;
  }

  const postId = `fp_${crypto.randomUUID().slice(0, 14)}`;
  const now = Date.now();

  ctx.db
    .prepare(
      `INSERT INTO forum_posts (
        id, thread_id, channel_id, server_id, author_id, ciphertext, iv, algorithm, key_fingerprint, is_starter, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      postId,
      threadId,
      threadRow.channel_id,
      threadRow.server_id,
      req.user!.id,
      ciphertext,
      iv,
      algorithm || 'AES-256-GCM',
      keyFingerprint.slice(0, 32),
      now
    );

  ctx.db
    .prepare('UPDATE forum_threads SET last_activity_at = ? WHERE id = ?')
    .run(now, threadId);

  if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
    const linkStmt = ctx.db.prepare(
      'UPDATE attachments SET message_id = ?, forum_thread_id = ? WHERE id = ? AND channel_id = ? AND uploader_id = ?'
    );
    for (const attId of attachmentIds) {
      if (typeof attId === 'string') {
        linkStmt.run(postId, threadId, attId, threadRow.channel_id, req.user!.id);
      }
    }
  }

  const post = getForumThreadPosts(ctx.db, threadId).find((p) => p.id === postId);
  broadcastEvent({
    type: 'forum:post:created',
    serverId: threadRow.server_id,
    channelId: threadRow.channel_id,
    threadId,
    post,
  });
  res.status(201).json({ post });
});

app.patch('/api/forum-threads/:threadId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const existing = ctx.db
    .prepare('SELECT * FROM forum_threads WHERE id = ?')
    .get(threadId) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Forum thread not found.' });
    return;
  }

  const serverId = String(existing.server_id);
  const channelId = String(existing.channel_id);
  const perm = getMemberPermissionContext(serverId, req.user!);
  if (!perm.isMember) {
    res.status(403).json({ error: 'Not a member of this server.' });
    return;
  }

  const { pinned, locked, solved, title, tags } = req.body as {
    pinned?: boolean;
    locked?: boolean;
    solved?: boolean;
    title?: string;
    tags?: unknown;
  };

  let nextPinned = Number(existing.pinned || 0);
  let nextLocked = Number(existing.locked || 0);
  let nextSolved = Number(existing.solved || 0);
  let nextTitle = String(existing.title);
  let nextTagsJson = String(existing.tags_json || '[]');

  if (typeof pinned === 'boolean') {
    if (!hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'pinMessages')) {
      res.status(403).json({ error: 'Missing permission: pinMessages.' });
      return;
    }
    nextPinned = pinned ? 1 : 0;
    recordAuditLog(
      ctx.db,
      serverId,
      req.user!.id,
      pinned ? 'forum.thread_pinned' : 'forum.thread_unpinned',
      `${pinned ? 'Pinned' : 'Unpinned'} thread "${nextTitle}"`
    );
  }

  if (typeof locked === 'boolean') {
    const canLock =
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages');
    if (!canLock) {
      res.status(403).json({ error: 'Missing permission to lock or unlock forum threads.' });
      return;
    }
    nextLocked = locked ? 1 : 0;
    recordAuditLog(
      ctx.db,
      serverId,
      req.user!.id,
      locked ? 'forum.thread_locked' : 'forum.thread_unlocked',
      `${locked ? 'Locked' : 'Unlocked'} thread "${nextTitle}"`
    );
  }

  if (typeof solved === 'boolean') {
    const isAuthor = String(existing.author_id) === req.user!.id;
    const canSolve =
      isAuthor ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages');
    if (!canSolve) {
      res.status(403).json({ error: 'Not authorized to change solved status on this thread.' });
      return;
    }
    nextSolved = solved ? 1 : 0;
  }

  if (title !== undefined || tags !== undefined) {
    const isAuthor = String(existing.author_id) === req.user!.id;
    const canEdit =
      isAuthor ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels');
    if (!canEdit) {
      res.status(403).json({ error: 'Not authorized to edit this thread.' });
      return;
    }
    if (typeof title === 'string' && title.trim().length >= 2) {
      nextTitle = title.trim().slice(0, 120);
    }
    if (tags !== undefined) {
      nextTagsJson = JSON.stringify(normalizeForumTags(tags));
    }
  }

  ctx.db
    .prepare(
      `UPDATE forum_threads SET pinned = ?, locked = ?, solved = ?, title = ?, tags_json = ? WHERE id = ?`
    )
    .run(nextPinned, nextLocked, nextSolved, nextTitle, nextTagsJson, threadId);

  const updatedThread = getForumThreadsForChannel(ctx.db, channelId).find((t) => t.id === threadId);
  broadcastEvent({
    type: 'forum:thread:updated',
    serverId,
    channelId,
    threadId,
    thread: updatedThread,
  });
  res.json({ thread: updatedThread });
});

// ============================================================================
// Lightweight Channel Polls
// ============================================================================

app.get('/api/channels/:channelId/polls', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const access = getChannelAccessForUser(channelId, req.user!);
  if (!access.found) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (!access.canView) {
    res.status(403).json({ error: 'You do not have access to this private channel.' });
    return;
  }
  res.json({ polls: getChannelPolls(ctx.db, channelId) });
});

app.post('/api/channels/:channelId/polls', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const access = getChannelAccessForUser(channelId, req.user!);
  if (!access.found || access.channelType !== 'text') {
    res.status(404).json({ error: 'Text channel not found.' });
    return;
  }
  if (req.user!.globalRole !== 'admin' && !access.perm.isOwner && isMemberTimedOut(access.perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are temporarily timed out in this server.' });
    return;
  }
  if (
    !access.canView ||
    !access.canSend ||
    !hasPermission(req.user!.globalRole, access.perm.isOwner, access.perm.rolePermissions, 'createPolls')
  ) {
    res.status(403).json({ error: 'Missing permission to create polls in this channel.' });
    return;
  }
  const ch = { server_id: access.serverId! };

  let validated;
  try {
    validated = validatePollInput(req.body || {});
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid poll.' });
    return;
  }

  const pollId = `poll_${crypto.randomUUID().slice(0, 12)}`;
  const now = Date.now();
  const expiresAt =
    validated.durationMinutes !== null ? now + validated.durationMinutes * 60_000 : null;
  ctx.db
    .prepare(
      `INSERT INTO channel_polls (id, channel_id, server_id, author_id, question, options_json, allow_multiple, closed, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      pollId,
      channelId,
      ch.server_id,
      req.user!.id,
      validated.question,
      JSON.stringify(validated.options),
      validated.allowMultiple ? 1 : 0,
      expiresAt,
      now
    );

  const poll = getPollById(ctx.db, pollId);
  if (poll) {
    broadcastEvent({ type: 'poll:created', channelId, serverId: ch.server_id, poll });
  }
  res.status(201).json({ poll });
});

app.post('/api/polls/:pollId/vote', requireAuth, (req: AuthedRequest, res) => {
  const pollId = String(req.params.pollId);
  const existing = getPollById(ctx.db, pollId);
  if (!existing) {
    res.status(404).json({ error: 'Poll not found.' });
    return;
  }
  if (existing.closed) {
    res.status(400).json({ error: 'This poll is closed.' });
    return;
  }
  const access = getChannelAccessForUser(existing.channelId, req.user!);
  if (!access.found) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (!access.canView) {
    res.status(403).json({ error: 'You do not have access to this channel.' });
    return;
  }

  const optionIndex = Number((req.body as { optionIndex?: unknown })?.optionIndex);
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= existing.options.length) {
    res.status(400).json({ error: 'Invalid poll option.' });
    return;
  }

  const alreadyVoted = ctx.db
    .prepare('SELECT 1 FROM poll_votes WHERE poll_id = ? AND user_id = ? AND option_index = ?')
    .get(pollId, req.user!.id, optionIndex);

  if (alreadyVoted) {
    ctx.db
      .prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ? AND option_index = ?')
      .run(pollId, req.user!.id, optionIndex);
  } else {
    if (!existing.allowMultiple) {
      ctx.db
        .prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?')
        .run(pollId, req.user!.id);
    }
    ctx.db
      .prepare(
        'INSERT OR IGNORE INTO poll_votes (poll_id, user_id, option_index, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(pollId, req.user!.id, optionIndex, Date.now());
  }

  const updated = getPollById(ctx.db, pollId);
  if (updated) {
    broadcastEvent({
      type: 'poll:updated',
      channelId: updated.channelId,
      serverId: updated.serverId,
      poll: updated,
    });
  }
  res.json({ poll: updated });
});

app.patch('/api/polls/:pollId/close', requireAuth, (req: AuthedRequest, res) => {
  const pollId = String(req.params.pollId);
  const existing = getPollById(ctx.db, pollId);
  if (!existing) {
    res.status(404).json({ error: 'Poll not found.' });
    return;
  }
  const perm = getMemberPermissionContext(existing.serverId, req.user!);
  const canClose =
    perm.isMember &&
    (existing.authorId === req.user!.id ||
      req.user!.globalRole === 'admin' ||
      perm.isOwner ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages') ||
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels'));
  if (!canClose) {
    res.status(403).json({ error: 'Not authorized to close this poll.' });
    return;
  }

  ctx.db.prepare('UPDATE channel_polls SET closed = 1 WHERE id = ?').run(pollId);
  const updated = getPollById(ctx.db, pollId);
  if (updated) {
    broadcastEvent({
      type: 'poll:updated',
      channelId: updated.channelId,
      serverId: updated.serverId,
      poll: updated,
    });
  }
  res.json({ poll: updated });
});

app.delete('/api/polls/:pollId', requireAuth, (req: AuthedRequest, res) => {
  const pollId = String(req.params.pollId);
  const existing = getPollById(ctx.db, pollId);
  if (!existing) {
    res.status(404).json({ error: 'Poll not found.' });
    return;
  }
  const perm = getMemberPermissionContext(existing.serverId, req.user!);
  const canDelete =
    (perm.isMember &&
      (existing.authorId === req.user!.id ||
        perm.isOwner ||
        hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages') ||
        hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels'))) ||
    req.user!.globalRole === 'admin';
  if (!canDelete) {
    res.status(403).json({ error: 'Not authorized to delete this poll.' });
    return;
  }

  ctx.db.prepare('DELETE FROM channel_polls WHERE id = ?').run(pollId);
  broadcastEvent({
    type: 'poll:deleted',
    channelId: existing.channelId,
    serverId: existing.serverId,
    pollId,
  });
  res.json({ deleted: true, pollId });
});

app.delete('/api/forum-threads/:threadId', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const existing = ctx.db
    .prepare('SELECT id, channel_id, server_id, author_id, title FROM forum_threads WHERE id = ?')
    .get(threadId) as
    | { id: string; channel_id: string; server_id: string; author_id: string; title: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Forum thread not found.' });
    return;
  }

  const perm = getMemberPermissionContext(existing.server_id, req.user!);
  const canDelete =
    existing.author_id === req.user!.id ||
    (perm.isMember &&
      (hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages') ||
        hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'manageChannels')));

  if (!canDelete) {
    res.status(403).json({ error: 'Missing permission to delete this forum thread.' });
    return;
  }

  const attachRows = ctx.db
    .prepare('SELECT id, stored_filename FROM attachments WHERE forum_thread_id = ?')
    .all(threadId) as Array<{ id: string; stored_filename: string }>;

  for (const a of attachRows) {
    deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, a.id, a.stored_filename);
  }

  ctx.db.prepare('DELETE FROM forum_threads WHERE id = ?').run(threadId);
  recordAuditLog(
    ctx.db,
    existing.server_id,
    req.user!.id,
    'forum.thread_deleted',
    `Deleted forum thread "${existing.title}"`
  );

  broadcastEvent({
    type: 'forum:thread:deleted',
    serverId: existing.server_id,
    channelId: existing.channel_id,
    threadId,
  });
  res.json({ ok: true });
});

app.delete('/api/forum-posts/:postId', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.postId);
  const existing = ctx.db
    .prepare('SELECT id, thread_id, channel_id, server_id, author_id, is_starter FROM forum_posts WHERE id = ?')
    .get(postId) as
    | { id: string; thread_id: string; channel_id: string; server_id: string; author_id: string; is_starter: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Forum post not found.' });
    return;
  }
  if (Number(existing.is_starter) === 1) {
    res.status(400).json({ error: 'Delete the entire thread to remove the opening post.' });
    return;
  }

  const perm = getMemberPermissionContext(existing.server_id, req.user!);
  const canDelete =
    existing.author_id === req.user!.id ||
    (perm.isMember &&
      hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'deleteMessages'));

  if (!canDelete) {
    res.status(403).json({ error: 'Missing permission to delete this reply.' });
    return;
  }

  const attachRows = ctx.db
    .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
    .all(postId) as Array<{ id: string; stored_filename: string }>;

  for (const a of attachRows) {
    deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, a.id, a.stored_filename);
  }

  ctx.db.prepare('DELETE FROM forum_posts WHERE id = ?').run(postId);
  broadcastEvent({
    type: 'forum:post:deleted',
    serverId: existing.server_id,
    channelId: existing.channel_id,
    threadId: existing.thread_id,
    postId,
  });
  res.json({ ok: true });
});

app.post('/api/forum-posts/:postId/reactions', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.postId);
  const { emoji } = req.body as { emoji?: string };
  const emojiCheck = validateReactionEmoji(emoji || '');
  if (!emojiCheck.valid) {
    res.status(400).json({ error: emojiCheck.reason });
    return;
  }

  const post = ctx.db
    .prepare('SELECT id, thread_id, channel_id, server_id FROM forum_posts WHERE id = ?')
    .get(postId) as { id: string; thread_id: string; channel_id: string; server_id: string } | undefined;

  if (!post) {
    res.status(404).json({ error: 'Forum post not found.' });
    return;
  }

  const perm = getMemberPermissionContext(post.server_id, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'addReactions')) {
    res.status(403).json({ error: 'Missing permission: addReactions.' });
    return;
  }
  if (isMemberTimedOut(perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  const existing = ctx.db
    .prepare('SELECT 1 FROM forum_post_reactions WHERE post_id = ? AND user_id = ? AND emoji = ?')
    .get(postId, req.user!.id, emojiCheck.clean);

  if (existing) {
    ctx.db
      .prepare('DELETE FROM forum_post_reactions WHERE post_id = ? AND user_id = ? AND emoji = ?')
      .run(postId, req.user!.id, emojiCheck.clean);
  } else {
    const accessCheck = validateCustomReactionUsageForUser(
      req.user!,
      emojiCheck.clean,
      'forum',
      post.server_id
    );
    if (!accessCheck.allowed) {
      res.status(accessCheck.status).json({ error: accessCheck.error });
      return;
    }
    ctx.db
      .prepare(
        'INSERT INTO forum_post_reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(postId, req.user!.id, emojiCheck.clean, Date.now());
  }

  const reactRows = ctx.db
    .prepare(
      `SELECT r.emoji, r.user_id, u.username
       FROM forum_post_reactions r
       INNER JOIN users u ON u.id = r.user_id
       WHERE r.post_id = ?
       ORDER BY r.created_at ASC`
    )
    .all(postId) as Array<{ emoji: string; user_id: string; username: string }>;

  const reactions = groupReactions(reactRows);
  broadcastEvent({
    type: 'forum:reaction:updated',
    threadId: post.thread_id,
    channelId: post.channel_id,
    postId,
    reactions,
  });
  res.json({ reactions });
});

// ============================================================================
// Streaming Compressed NAS Attachments (Channels & DMs — ZERO Size/Count Limit)
// ============================================================================

function handleStreamingAttachmentUpload(
  req: AuthedRequest,
  res: Response,
  scope: { channelId: string | null; dmThreadId: string | null }
): void {
  fs.mkdirSync(ctx.config.attachmentsDir, { recursive: true });

  const busboy = Busboy({
    headers: req.headers,
    limits: {
      fileSize: Infinity,
      files: Infinity,
      fields: 64,
    },
  });

  const mem = checkServerMemoryBudget(res);
  if (!mem) return;

  const savedAttachments: AttachmentMeta[] = [];
  const filePromises: Promise<void>[] = [];
  const clientOriginalSizes = new Map<string, number>();
  let storeUncompressed =
    req.query.uncompressed === '1' || req.query.uncompressed === 'true';

  busboy.on('field', (fieldname, val) => {
    if (fieldname === 'sendUncompressed') {
      storeUncompressed = val === '1' || val === 'true';
    } else if (fieldname === 'originalSizes' && val) {
      try {
        const parsed = JSON.parse(val) as Record<string, number>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
              clientOriginalSizes.set(k, Math.floor(v));
            }
          }
        }
      } catch {
        // ignore malformed optional originalSizes map
      }
    }
  });

  busboy.on('file', (_fieldname, fileStream, info) => {
    const originalName = path.basename(info.filename || 'attachment.bin').slice(0, 180);
    const mimeType = info.mimeType || 'application/octet-stream';
    const attId = `att_${crypto.randomUUID().slice(0, 14)}`;
    const skipServerCompress = storeUncompressed;
    let storedFilename = skipServerCompress ? `${attId}.raw` : `${attId}.br`;
    const destPath = resolveSafeChildPath(ctx.config.attachmentsDir, storedFilename);

    const p = (async () => {
      activeFileTransfers += 1;
      try {
        const effectiveKbps = computeEffectiveBandwidthKbps(
          ctx.config.bandwidthLimitKbps,
          ctx.config.perConnectionLimitKbps,
          activeFileTransfers
        );

        let uploadedSize = 0;
        let compressedSize = 0;
        const hash = crypto.createHash('sha256');

        const meterOriginal = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            uploadedSize += chunk.length;
            hash.update(chunk);
            cb(null, chunk);
          },
        });

        const meterCompressed = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            compressedSize += chunk.length;
            cb(null, chunk);
          },
        });

        const throttle = new ThrottleStream(effectiveKbps);
        const writeStream = fs.createWriteStream(destPath, {
          highWaterMark: mem.recommendedStreamHighWaterMark,
        });

        if (skipServerCompress) {
          await pipeline(fileStream, throttle, meterOriginal, meterCompressed, writeStream);
        } else {
          const brotli = zlib.createBrotliCompress({
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 6,
            },
          });
          await pipeline(fileStream, throttle, meterOriginal, brotli, meterCompressed, writeStream);
        }

        const reportedOriginalSize = clientOriginalSizes.get(originalName) || 0;
        const originalSize = Math.max(uploadedSize, reportedOriginalSize);
        const sha256 = hash.digest('hex');
        const createdAt = Date.now();

        // Fallback server-side SHA-256 deduplication (strictly scoped by storage mode: raw vs compressed)
        const existingMatch = findExistingAttachmentBySha256(
          ctx.db,
          ctx.config.attachmentsDir,
          sha256,
          skipServerCompress ? 'raw' : 'compressed'
        );
        let deduplicated = false;
        let finalCompressedSize = compressedSize;
        let finalRatio = calculateCompressionStats(originalSize, compressedSize).compressionRatio;

        if (
          existingMatch &&
          existingMatch.storedFilename !== storedFilename &&
          (!skipServerCompress || existingMatch.originalSize === originalSize)
        ) {
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
          } catch {
            // ignore unlink race
          }
          storedFilename = existingMatch.storedFilename;
          finalCompressedSize = existingMatch.compressedSize;
          finalRatio = calculateCompressionStats(originalSize, finalCompressedSize).compressionRatio;
          deduplicated = true;
        }

        ctx.db
          .prepare(
            `INSERT INTO attachments (
              id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
              original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
            ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            attId,
            scope.channelId,
            scope.dmThreadId,
            req.user!.id,
            originalName,
            mimeType,
            originalSize,
            finalCompressedSize,
            finalRatio,
            sha256,
            storedFilename,
            createdAt
          );

        savedAttachments.push({
          id: attId,
          channelId: scope.channelId,
          dmThreadId: scope.dmThreadId,
          messageId: null,
          uploaderId: req.user!.id,
          originalName,
          mimeType,
          originalSize,
          compressedSize: finalCompressedSize,
          compressionRatio: finalRatio,
          sha256,
          createdAt,
          deduplicated,
          uncompressed: storedFilename.endsWith('.raw'),
        });
      } finally {
        activeFileTransfers = Math.max(0, activeFileTransfers - 1);
      }
    })();

    filePromises.push(p);
  });

  busboy.on('error', (err: Error) => {
    res.status(400).json({ error: `Upload failed: ${err.message}` });
  });

  busboy.on('finish', async () => {
    try {
      await Promise.all(filePromises);
      res.status(201).json({ attachments: savedAttachments });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compress and store attachments.',
      });
    }
  });

  req.pipe(busboy);
}

app.post('/api/attachments/check-dedup', requireAuth, (req: AuthedRequest, res) => {
  const { channelId, dmThreadId, sendUncompressed, files } = req.body as {
    channelId?: string | null;
    dmThreadId?: string | null;
    sendUncompressed?: boolean;
    files?: Array<{
      index: number;
      sha256: string;
      originalName: string;
      mimeType: string;
      originalSize: number;
    }>;
  };
  const targetStorageMode: 'raw' | 'compressed' = sendUncompressed ? 'raw' : 'compressed';

  const scopeChannelId = channelId ? String(channelId) : null;
  const scopeDmThreadId = dmThreadId ? String(dmThreadId) : null;

  if (!scopeChannelId && !scopeDmThreadId) {
    res.status(400).json({ error: 'channelId or dmThreadId is required.' });
    return;
  }

  if (scopeChannelId) {
    const ch = ctx.db
      .prepare('SELECT server_id FROM channels WHERE id = ?')
      .get(scopeChannelId) as { server_id: string } | undefined;
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    const perm = getMemberPermissionContext(ch.server_id, req.user!);
    if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'uploadAttachments')) {
      res.status(403).json({ error: 'Missing permission: uploadAttachments.' });
      return;
    }
    if (isMemberTimedOut(perm.timedOutUntil)) {
      res.status(403).json({ error: 'You are currently timed out in this server.' });
      return;
    }
  } else if (scopeDmThreadId) {
    const thread = getDmThreadForParticipant(scopeDmThreadId, req.user!.id);
    if (!thread) {
      res.status(403).json({ error: 'Not authorized to upload files to this private conversation.' });
      return;
    }
  }

  const candidateList = Array.isArray(files) ? files.slice(0, 15) : [];
  const matched: Array<{ index: number; attachment: AttachmentMeta }> = [];

  for (const item of candidateList) {
    const sha = String(item?.sha256 || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha)) continue;

    const existing = findExistingAttachmentBySha256(
      ctx.db,
      ctx.config.attachmentsDir,
      sha,
      targetStorageMode
    );
    if (!existing) continue;

    const reqSize = Number(item.originalSize || 0);
    if (reqSize > 0 && existing.originalSize > 0 && reqSize !== existing.originalSize) {
      continue;
    }
    const reqMime = String(item.mimeType || 'application/octet-stream').slice(0, 120);
    if (
      reqMime &&
      existing.mimeType &&
      reqMime !== 'application/octet-stream' &&
      existing.mimeType !== 'application/octet-stream' &&
      reqMime.toLowerCase() !== existing.mimeType.toLowerCase()
    ) {
      continue;
    }

    const attId = `att_${crypto.randomUUID().slice(0, 14)}`;
    const originalName = path.basename(String(item.originalName || 'attachment.bin')).slice(0, 180);
    const mimeType = reqMime;
    const createdAt = Date.now();

    ctx.db
      .prepare(
        `INSERT INTO attachments (
          id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
          original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        attId,
        scopeChannelId,
        scopeDmThreadId,
        req.user!.id,
        originalName,
        mimeType,
        existing.originalSize,
        existing.compressedSize,
        existing.compressionRatio,
        sha,
        existing.storedFilename,
        createdAt
      );

    matched.push({
      index: Number(item.index),
      attachment: {
        id: attId,
        channelId: scopeChannelId,
        dmThreadId: scopeDmThreadId,
        messageId: null,
        uploaderId: req.user!.id,
        originalName,
        mimeType,
        originalSize: existing.originalSize,
        compressedSize: existing.compressedSize,
        compressionRatio: existing.compressionRatio,
        sha256: sha,
        createdAt,
        deduplicated: true,
        uncompressed: existing.uncompressed,
      },
    });
  }

  res.json({ matched });
});

app.delete('/api/attachments/staged/:attachmentId', requireAuth, (req: AuthedRequest, res) => {
  const attachmentId = String(req.params.attachmentId || '');
  const row = ctx.db
    .prepare(
      'SELECT id, uploader_id, message_id, stored_filename FROM attachments WHERE id = ?'
    )
    .get(attachmentId) as
    | { id: string; uploader_id: string; message_id: string | null; stored_filename: string }
    | undefined;

  if (!row) {
    res.json({ ok: true, deleted: false });
    return;
  }
  if (row.message_id !== null) {
    res.status(409).json({ error: 'Cannot discard an attachment already linked to a message.' });
    return;
  }
  if (row.uploader_id !== req.user!.id && req.user!.globalRole !== 'admin') {
    res.status(403).json({ error: 'Not authorized to remove this staged attachment.' });
    return;
  }

  deleteAttachmentRecordAndFile(ctx.db, ctx.config.attachmentsDir, row.id, row.stored_filename);
  res.json({ ok: true, deleted: true });
});

app.post('/api/channels/:channelId/attachments', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const ch = ctx.db
    .prepare('SELECT server_id FROM channels WHERE id = ?')
    .get(channelId) as { server_id: string } | undefined;

  if (!ch) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const perm = getMemberPermissionContext(ch.server_id, req.user!);
  if (!perm.isMember || !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'uploadAttachments')) {
    res.status(403).json({ error: 'Missing permission: uploadAttachments.' });
    return;
  }
  if (isMemberTimedOut(perm.timedOutUntil)) {
    res.status(403).json({ error: 'You are currently timed out in this server.' });
    return;
  }

  handleStreamingAttachmentUpload(req, res, { channelId, dmThreadId: null });
});

app.post('/api/dms/:threadId/attachments', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to upload files to this private conversation.' });
    return;
  }

  handleStreamingAttachmentUpload(req, res, { channelId: null, dmThreadId: threadId });
});

// Forward existing accessible attachments to another channel or DM using ref-counted NAS files
app.post('/api/attachments/forward', requireAuth, (req: AuthedRequest, res) => {
  const { attachmentIds, targetScope, targetId } = req.body as {
    attachmentIds?: unknown;
    targetScope?: unknown;
    targetId?: unknown;
  };
  if (targetScope !== 'channel' && targetScope !== 'dm') {
    res.status(400).json({ error: 'targetScope must be "channel" or "dm".' });
    return;
  }
  const cleanTargetId = typeof targetId === 'string' ? targetId.trim() : '';
  if (!cleanTargetId) {
    res.status(400).json({ error: 'targetId is required.' });
    return;
  }
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0 || attachmentIds.length > 10) {
    res.status(400).json({ error: 'Provide between 1 and 10 attachmentIds to forward.' });
    return;
  }

  // Verify destination write + upload permissions
  let destChannelId: string | null = null;
  let destDmThreadId: string | null = null;
  if (targetScope === 'channel') {
    const access = getChannelAccessForUser(cleanTargetId, req.user!);
    if (!access.found) {
      res.status(404).json({ error: 'Destination channel not found.' });
      return;
    }
    if (!access.canView || !access.canSend) {
      res.status(403).json({ error: 'You do not have permission to send messages in the destination channel.' });
      return;
    }
    const chRow = ctx.db
      .prepare('SELECT server_id FROM channels WHERE id = ?')
      .get(cleanTargetId) as { server_id: string } | undefined;
    if (!chRow) {
      res.status(404).json({ error: 'Destination channel not found.' });
      return;
    }
    const perm = getMemberPermissionContext(chRow.server_id, req.user!);
    if (
      !perm.isMember ||
      !hasPermission(req.user!.globalRole, perm.isOwner, perm.rolePermissions, 'uploadAttachments')
    ) {
      res.status(403).json({ error: 'Missing permission to forward attachments into that channel.' });
      return;
    }
    if (isMemberTimedOut(perm.timedOutUntil)) {
      res.status(403).json({ error: 'You are currently timed out in the destination server.' });
      return;
    }
    destChannelId = cleanTargetId;
  } else {
    const thread = getDmThreadForParticipant(cleanTargetId, req.user!.id);
    if (!thread) {
      res.status(403).json({ error: 'Not authorized to forward files into that DM.' });
      return;
    }
    const otherId = thread.user_a_id === req.user!.id ? thread.user_b_id : thread.user_a_id;
    const otherRow = ctx.db
      .prepare('SELECT id, global_role FROM users WHERE id = ?')
      .get(otherId) as { id: string; global_role: GlobalRole } | undefined;
    if (
      otherRow &&
      !isDmAllowedBetweenUsers(ctx, req.user!, { id: otherRow.id, globalRole: otherRow.global_role })
    ) {
      res.status(403).json({ error: 'Direct messages with this user are currently restricted.' });
      return;
    }
    destDmThreadId = cleanTargetId;
  }

  const cleanIds = attachmentIds
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .map((id) => id.trim());

  const cloned: AttachmentMeta[] = [];
  const now = Date.now();
  const insertStmt = ctx.db.prepare(
    `INSERT INTO attachments (
      id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
      original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const srcId of cleanIds) {
    const att = ctx.db
      .prepare(
        `SELECT a.*, c.server_id
         FROM attachments a
         LEFT JOIN channels c ON c.id = a.channel_id
         WHERE a.id = ?`
      )
      .get(srcId) as Record<string, unknown> | undefined;

    if (!att) {
      res.status(404).json({ error: 'One or more source attachments no longer exist.' });
      return;
    }

    // Verify caller has read access to the source attachment
    if (att.channel_id) {
      const srcAccess = getChannelAccessForUser(String(att.channel_id), req.user!);
      if (!srcAccess.found || !srcAccess.canView) {
        res.status(403).json({ error: 'Not authorized to forward one or more selected attachments.' });
        return;
      }
    } else if (att.dm_thread_id) {
      const srcThread = getDmThreadForParticipant(String(att.dm_thread_id), req.user!.id);
      if (!srcThread) {
        res.status(403).json({ error: 'Not authorized to forward one or more selected DM attachments.' });
        return;
      }
    } else if (String(att.uploader_id) !== req.user!.id && req.user!.globalRole !== 'admin') {
      res.status(403).json({ error: 'Not authorized to forward one or more attachments.' });
      return;
    }

    // Ensure the referenced file exists inside the attachments directory
    const storedFilename = String(att.stored_filename || '');
    try {
      const fullPath = resolveSafeChildPath(ctx.config.attachmentsDir, storedFilename);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Source attachment file is missing on NAS.' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid source attachment path.' });
      return;
    }

    const newId = `att_${crypto.randomUUID().slice(0, 14)}`;
    insertStmt.run(
      newId,
      destChannelId,
      destDmThreadId,
      req.user!.id,
      String(att.original_name),
      String(att.mime_type),
      Number(att.original_size),
      Number(att.compressed_size),
      Number(att.compression_ratio),
      String(att.sha256),
      storedFilename,
      now
    );

    const insertedRow = ctx.db.prepare('SELECT * FROM attachments WHERE id = ?').get(newId) as Record<
      string,
      unknown
    >;
    cloned.push(mapAttachmentRow(insertedRow));
  }

  res.status(201).json({ attachments: cloned });
});

app.get('/api/channels/:channelId/media', requireAuth, (req: AuthedRequest, res) => {
  const channelId = String(req.params.channelId);
  const access = getChannelAccessForUser(channelId, req.user!);
  if (!access.found) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }
  if (!access.canView) {
    res.status(403).json({ error: 'You do not have access to this channel.' });
    return;
  }

  const rows = ctx.db
    .prepare(
      `SELECT a.id, a.original_name, a.mime_type, a.original_size, a.compressed_size,
              a.uploader_id, a.created_at, a.forum_thread_id,
              u.username AS uploader_username,
              u.display_name AS uploader_display_name,
              u.avatar_color AS uploader_avatar_color,
              u.icon_id AS uploader_icon_id,
              ft.title AS thread_title
       FROM attachments a
       JOIN users u ON u.id = a.uploader_id
       LEFT JOIN forum_threads ft ON ft.id = a.forum_thread_id
       WHERE a.channel_id = ? AND a.message_id IS NOT NULL
       ORDER BY a.created_at DESC
       LIMIT 500`
    )
    .all(channelId) as Array<Record<string, unknown>>;

  res.json({
    items: rows.map((r) => ({
      id: String(r.id),
      originalName: String(r.original_name),
      mimeType: String(r.mime_type),
      originalSize: Number(r.original_size),
      compressedSize: Number(r.compressed_size),
      uploaderId: String(r.uploader_id),
      uploaderUsername: String(r.uploader_username),
      uploaderDisplayName: String(r.uploader_display_name),
      uploaderAvatarColor: String(r.uploader_avatar_color || '#0095D5'),
      uploaderIconId: r.uploader_icon_id ? String(r.uploader_icon_id) : null,
      createdAt: Number(r.created_at),
      threadId: r.forum_thread_id ? String(r.forum_thread_id) : null,
      threadTitle: r.thread_title ? String(r.thread_title) : null,
    })),
  });
});

app.get('/api/dms/:threadId/media', requireAuth, (req: AuthedRequest, res) => {
  const threadId = String(req.params.threadId);
  const thread = getDmThreadForParticipant(threadId, req.user!.id);
  if (!thread) {
    res.status(403).json({ error: 'Not authorized to view files in this private conversation.' });
    return;
  }

  const rows = ctx.db
    .prepare(
      `SELECT a.id, a.original_name, a.mime_type, a.original_size, a.compressed_size,
              a.uploader_id, a.created_at,
              u.username AS uploader_username,
              u.display_name AS uploader_display_name,
              u.avatar_color AS uploader_avatar_color,
              u.icon_id AS uploader_icon_id
       FROM attachments a
       JOIN users u ON u.id = a.uploader_id
       WHERE a.dm_thread_id = ? AND a.message_id IS NOT NULL
       ORDER BY a.created_at DESC
       LIMIT 500`
    )
    .all(threadId) as Array<Record<string, unknown>>;

  res.json({
    items: rows.map((r) => ({
      id: String(r.id),
      originalName: String(r.original_name),
      mimeType: String(r.mime_type),
      originalSize: Number(r.original_size),
      compressedSize: Number(r.compressed_size),
      uploaderId: String(r.uploader_id),
      uploaderUsername: String(r.uploader_username),
      uploaderDisplayName: String(r.uploader_display_name),
      uploaderAvatarColor: String(r.uploader_avatar_color || '#0095D5'),
      uploaderIconId: r.uploader_icon_id ? String(r.uploader_icon_id) : null,
      createdAt: Number(r.created_at),
      threadId: null,
      threadTitle: null,
    })),
  });
});

app.get('/api/attachments/:attachmentId', requireAuth, async (req: AuthedRequest, res) => {
  const attachmentId = String(req.params.attachmentId);
  const att = ctx.db
    .prepare(
      `SELECT a.*, c.server_id
       FROM attachments a
       LEFT JOIN channels c ON c.id = a.channel_id
       WHERE a.id = ?`
    )
    .get(attachmentId) as Record<string, unknown> | undefined;

  if (!att) {
    res.status(404).json({ error: 'Attachment not found.' });
    return;
  }

  if (att.server_id) {
    const perm = getMemberPermissionContext(String(att.server_id), req.user!);
    if (!perm.isMember) {
      res.status(403).json({ error: 'Not authorized to download this attachment.' });
      return;
    }
  } else if (att.dm_thread_id) {
    const thread = getDmThreadForParticipant(String(att.dm_thread_id), req.user!.id);
    if (!thread) {
      res.status(403).json({ error: 'Not authorized to download this DM attachment.' });
      return;
    }
  } else if (String(att.uploader_id) !== req.user!.id && req.user!.globalRole !== 'admin') {
    res.status(403).json({ error: 'Not authorized to download this attachment.' });
    return;
  }

  let filePath: string;
  try {
    filePath = resolveSafeChildPath(ctx.config.attachmentsDir, String(att.stored_filename));
  } catch {
    res.status(400).json({ error: 'Invalid storage path.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Compressed attachment file is missing on NAS volume.' });
    return;
  }

  const safeFilename = String(att.original_name).replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', String(att.mime_type || 'application/octet-stream'));
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('X-RelayNAS-Compressed-Bytes', String(att.compressed_size));
  res.setHeader('X-RelayNAS-Original-Bytes', String(att.original_size));

  activeFileTransfers += 1;
  try {
    const effectiveKbps = computeEffectiveBandwidthKbps(
      ctx.config.bandwidthLimitKbps,
      ctx.config.perConnectionLimitKbps,
      activeFileTransfers
    );
    const mem = checkServerMemoryBudget()!;
    const readStream = fs.createReadStream(filePath, {
      highWaterMark: mem.recommendedStreamHighWaterMark,
    });
    const storedName = String(att.stored_filename || '');
    const throttle = new ThrottleStream(effectiveKbps);
    if (storedName.endsWith('.raw')) {
      await pipeline(readStream, throttle, res);
    } else {
      const decompressor = storedName.endsWith('.br')
        ? zlib.createBrotliDecompress()
        : zlib.createGunzip();
      await pipeline(readStream, decompressor, throttle, res);
    }
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to stream attachment.' });
    }
  } finally {
    activeFileTransfers = Math.max(0, activeFileTransfers - 1);
  }
});

// ============================================================================
// Admin Dashboard Routes (Always Available to Authenticated Admins)
// ============================================================================

app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
  const onlineIds = getOnlineUserIds();
  const userRows = ctx.db
    .prepare('SELECT * FROM users WHERE COALESCE(is_bot, 0) = 0 ORDER BY created_at ASC')
    .all() as Record<string, unknown>[];
  const users = userRows.map((u) => mapUserRow(u, onlineIds));
  const servers = getServersForUser(ctx.db, req.user!.id, 'admin');

  const retentionOverrides = [
    ...servers.map((s) => ({
      id: `srv:${s.id}`,
      scope: 'server' as const,
      targetId: s.id,
      targetName: s.name,
      autoDeleteMinutes: s.autoDeleteMinutes,
    })),
    ...servers.flatMap((s) =>
      s.channels.map((c) => ({
        id: `ch:${c.id}`,
        scope: 'channel' as const,
        targetId: c.id,
        targetName: `#${c.name}`,
        serverName: s.name,
        autoDeleteMinutes: c.autoDeleteMinutes,
      }))
    ),
  ];

  res.json({
    config: ctx.config,
    stats: getStorageStats(ctx, activeSockets.size),
    memory: getLiveMemorySnapshot(ctx.config.memoryLimitMb),
    users,
    servers,
    retentionOverrides,
    dmAllowlist: getDmAllowlist(ctx.db),
  });
});

app.patch('/api/admin/dm-policy', requireAdmin, (req: AuthedRequest, res) => {
  const { dmRestricted } = req.body as { dmRestricted?: boolean };
  ctx.config = {
    ...ctx.config,
    dmRestricted: Boolean(dmRestricted),
  };
  saveNasConfig(ctx.config);
  broadcastEvent({ type: 'dm:policy:updated', dmRestricted: ctx.config.dmRestricted });
  res.json({ ok: true, dmRestricted: Boolean(ctx.config.dmRestricted) });
});

app.post('/api/admin/dm-allowlist', requireAdmin, (req: AuthedRequest, res) => {
  const { userAId, userBId } = req.body as { userAId?: string; userBId?: string };
  const cleanA = String(userAId || '').trim();
  const cleanB = String(userBId || '').trim();
  if (!cleanA || !cleanB || cleanA === cleanB) {
    res.status(400).json({ error: 'Select two different users to allow direct messages.' });
    return;
  }
  const uA = ctx.db.prepare('SELECT id FROM users WHERE id = ? AND COALESCE(is_bot, 0) = 0').get(cleanA);
  const uB = ctx.db.prepare('SELECT id FROM users WHERE id = ? AND COALESCE(is_bot, 0) = 0').get(cleanB);
  if (!uA || !uB) {
    res.status(404).json({ error: 'Both users must exist.' });
    return;
  }
  addDmAllowedPair(ctx.db, cleanA, cleanB, req.user!.id);
  res.status(201).json({ ok: true, dmAllowlist: getDmAllowlist(ctx.db) });
});

app.delete('/api/admin/dm-allowlist', requireAdmin, (req: AuthedRequest, res) => {
  const { userAId, userBId } = req.body as { userAId?: string; userBId?: string };
  const cleanA = String(userAId || '').trim();
  const cleanB = String(userBId || '').trim();
  if (!cleanA || !cleanB) {
    res.status(400).json({ error: 'userAId and userBId are required.' });
    return;
  }
  removeDmAllowedPair(ctx.db, cleanA, cleanB);
  res.json({ ok: true, dmAllowlist: getDmAllowlist(ctx.db) });
});

app.patch('/api/admin/storage', requireAdmin, (req: AuthedRequest, res) => {
  const {
    dataDir,
    dbPath,
    attachmentsDir,
    truenasDatasetPath,
    hostPort,
    cloudflareTunnelUrl,
  } = req.body as Partial<{
    dataDir: string;
    dbPath: string;
    attachmentsDir: string;
    truenasDatasetPath: string;
    hostPort: number;
    cloudflareTunnelUrl: string;
  }>;

  const pathsToCheck = [
    { label: 'Data Directory', val: dataDir },
    { label: 'Database File Path', val: dbPath },
    { label: 'Attachments Directory', val: attachmentsDir },
  ];

  for (const item of pathsToCheck) {
    if (item.val !== undefined) {
      const check = validateNasDirectoryPath(item.val);
      if (!check.valid) {
        res.status(400).json({ error: `${item.label}: ${check.reason}` });
        return;
      }
    }
  }

  try {
    if (dataDir) {
      ctx.config.dataDir = path.resolve(dataDir);
      fs.mkdirSync(ctx.config.dataDir, { recursive: true });
    }
    if (attachmentsDir) {
      ctx.config.attachmentsDir = path.resolve(attachmentsDir);
      fs.mkdirSync(ctx.config.attachmentsDir, { recursive: true });
    }
    if (dbPath) {
      rebindDatabasePath(ctx, dbPath);
    }
    if (truenasDatasetPath && truenasDatasetPath.trim()) {
      ctx.config.truenasDatasetPath = truenasDatasetPath.trim();
    }
    if (hostPort !== undefined) {
      const parsedPort = Number(hostPort);
      if (Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535) {
        ctx.config.hostPort = parsedPort;
      }
    }
    if (cloudflareTunnelUrl !== undefined) {
      ctx.config.cloudflareTunnelUrl = cloudflareTunnelUrl.trim().slice(0, 200);
    }

    saveNasConfig(ctx.config);
    res.json({
      config: ctx.config,
      stats: getStorageStats(ctx, activeSockets.size),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to update NAS storage paths.',
    });
  }
});

// Admin-only Attachment File Browser (strictly requireAdmin)
app.get('/api/admin/attachments', requireAdmin, (req: AuthedRequest, res) => {
  try {
    const result = queryAdminAttachments(ctx.db, ctx.config.attachmentsDir, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      scope: typeof req.query.scope === 'string' ? req.query.scope : undefined,
      serverId: typeof req.query.serverId === 'string' ? req.query.serverId : undefined,
      uploaderId: typeof req.query.uploaderId === 'string' ? req.query.uploaderId : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      limit: req.query.limit !== undefined ? Number(req.query.limit) : undefined,
      offset: req.query.offset !== undefined ? Number(req.query.offset) : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load attachments list.',
    });
  }
});

app.get('/api/admin/attachments/:attachmentId/content', requireAdmin, async (req: AuthedRequest, res) => {
  const attachmentId = String(req.params.attachmentId || '').trim();
  const att = ctx.db
    .prepare('SELECT id, original_name, mime_type, original_size, compressed_size, stored_filename FROM attachments WHERE id = ?')
    .get(attachmentId) as Record<string, unknown> | undefined;

  if (!att) {
    res.status(404).json({ error: 'Attachment not found.' });
    return;
  }

  let filePath: string;
  try {
    filePath = resolveSafeChildPath(ctx.config.attachmentsDir, String(att.stored_filename));
  } catch {
    res.status(400).json({ error: 'Invalid attachment storage path.' });
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Attachment file is missing on NAS volume.' });
    return;
  }

  const wantsInline = req.query.inline === '1' || req.query.inline === 'true';
  const rawMime = String(att.mime_type || 'application/octet-stream');
  const safeInline = wantsInline && isSafeInlinePreviewMime(rawMime);
  const safeFilename = String(att.original_name || 'attachment').replace(/["\r\n]/g, '_');

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Type', safeInline ? rawMime : 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    safeInline ? `inline; filename="${safeFilename}"` : `attachment; filename="${safeFilename}"`
  );
  res.setHeader('X-RelayNAS-Compressed-Bytes', String(att.compressed_size));
  res.setHeader('X-RelayNAS-Original-Bytes', String(att.original_size));

  activeFileTransfers += 1;
  try {
    const effectiveKbps = computeEffectiveBandwidthKbps(
      ctx.config.bandwidthLimitKbps,
      ctx.config.perConnectionLimitKbps,
      activeFileTransfers
    );
    const mem = checkServerMemoryBudget()!;
    const readStream = fs.createReadStream(filePath, {
      highWaterMark: mem.recommendedStreamHighWaterMark,
    });
    const storedName = String(att.stored_filename || '');
    const throttle = new ThrottleStream(effectiveKbps);
    if (storedName.endsWith('.raw')) {
      await pipeline(readStream, throttle, res);
    } else {
      const decompressor = storedName.endsWith('.br')
        ? zlib.createBrotliDecompress()
        : zlib.createGunzip();
      await pipeline(readStream, decompressor, throttle, res);
    }
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to stream attachment.' });
    }
  } finally {
    activeFileTransfers = Math.max(0, activeFileTransfers - 1);
  }
});

app.delete('/api/admin/attachments/:attachmentId', requireAdmin, (req: AuthedRequest, res) => {
  const attachmentId = String(req.params.attachmentId || '').trim();
  const row = ctx.db
    .prepare('SELECT id, stored_filename FROM attachments WHERE id = ?')
    .get(attachmentId) as { id: string; stored_filename: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Attachment not found.' });
    return;
  }

  const outcome = deleteAttachmentRecordAndFile(
    ctx.db,
    ctx.config.attachmentsDir,
    row.id,
    row.stored_filename
  );
  res.json({
    ok: true,
    deletedId: row.id,
    unlinkedFile: outcome.unlinkedFile,
    reclaimedBytes: outcome.reclaimedBytes,
  });
});

app.post('/api/admin/attachments/bulk-delete', requireAdmin, (req: AuthedRequest, res) => {
  const body = req.body as { ids?: unknown };
  if (!Array.isArray(body?.ids) || body.ids.length === 0) {
    res.status(400).json({ error: 'Provide at least one attachment ID to delete.' });
    return;
  }
  const cleanIds = Array.from(
    new Set(
      body.ids
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter(Boolean)
    )
  ).slice(0, 200);

  if (cleanIds.length === 0) {
    res.status(400).json({ error: 'No valid attachment IDs provided.' });
    return;
  }

  let deletedCount = 0;
  let unlinkedFiles = 0;
  let reclaimedBytes = 0;
  const selectStmt = ctx.db.prepare('SELECT id, stored_filename FROM attachments WHERE id = ?');

  for (const id of cleanIds) {
    const row = selectStmt.get(id) as { id: string; stored_filename: string } | undefined;
    if (!row) continue;
    const outcome = deleteAttachmentRecordAndFile(
      ctx.db,
      ctx.config.attachmentsDir,
      row.id,
      row.stored_filename
    );
    deletedCount += 1;
    if (outcome.unlinkedFile) unlinkedFiles += 1;
    reclaimedBytes += outcome.reclaimedBytes;
  }

  res.json({
    ok: true,
    deletedCount,
    unlinkedFiles,
    reclaimedBytes,
  });
});

app.patch('/api/admin/bandwidth', requireAdmin, (req: AuthedRequest, res) => {
  const { bandwidthLimitKbps, perConnectionLimitKbps } = req.body as {
    bandwidthLimitKbps?: number;
    perConnectionLimitKbps?: number;
  };

  if (bandwidthLimitKbps !== undefined) {
    const val = Number(bandwidthLimitKbps);
    if (!Number.isFinite(val) || val < 0 || val > 1_000_000) {
      res.status(400).json({ error: 'Global bandwidth limit must be between 0 (unlimited) and 1,000,000 KB/s.' });
      return;
    }
    ctx.config.bandwidthLimitKbps = Math.floor(val);
  }

  if (perConnectionLimitKbps !== undefined) {
    const val = Number(perConnectionLimitKbps);
    if (!Number.isFinite(val) || val < 0 || val > 1_000_000) {
      res.status(400).json({ error: 'Per-connection limit must be between 0 (unlimited) and 1,000,000 KB/s.' });
      return;
    }
    ctx.config.perConnectionLimitKbps = Math.floor(val);
  }

  saveNasConfig(ctx.config);
  res.json({ config: ctx.config });
});

app.patch('/api/admin/memory', requireAdmin, (req: AuthedRequest, res) => {
  const { memoryLimitMb } = req.body as { memoryLimitMb?: number };
  if (memoryLimitMb === undefined) {
    res.status(400).json({ error: 'memoryLimitMb is required (0 for unlimited, or 128-65536 MB).' });
    return;
  }
  const num = Number(memoryLimitMb);
  if (!Number.isFinite(num) || num < 0 || num > 65536) {
    res.status(400).json({ error: 'RAM limit must be 0 (unlimited) or between 128 MB and 65,536 MB.' });
    return;
  }

  ctx.config.memoryLimitMb = normalizeMemoryLimitMb(num);
  saveNasConfig(ctx.config);

  const memory = checkServerMemoryBudget() || getLiveMemorySnapshot(ctx.config.memoryLimitMb);
  broadcastEvent({
    type: 'runtime:limits',
    memoryLimitMb: ctx.config.memoryLimitMb,
    clientMediaCacheMaxMb: memory.clientMediaCacheMaxMb,
  });

  res.json({ config: ctx.config, memory });
});

app.patch('/api/admin/turn', requireAdmin, (req: AuthedRequest, res) => {
  const { turnEnabled, turnUrls, turnUsername, turnCredential, turnRealm } = req.body as {
    turnEnabled?: boolean;
    turnUrls?: string;
    turnUsername?: string;
    turnCredential?: string;
    turnRealm?: string;
  };

  if (typeof turnEnabled === 'boolean') {
    ctx.config.turnEnabled = turnEnabled;
  }
  if (typeof turnUrls === 'string') {
    ctx.config.turnUrls = turnUrls.trim().slice(0, 400);
  }
  if (typeof turnUsername === 'string') {
    ctx.config.turnUsername = turnUsername.trim().slice(0, 80);
  }
  if (typeof turnCredential === 'string') {
    ctx.config.turnCredential = turnCredential.trim().slice(0, 160);
  }
  if (typeof turnRealm === 'string') {
    ctx.config.turnRealm = turnRealm.trim().slice(0, 120) || 'relaynas.local';
  }

  saveNasConfig(ctx.config);
  res.json({ config: ctx.config, iceConfig: buildVoiceIceConfig(ctx.config) });
});

app.patch('/api/admin/retention', requireAdmin, (req: AuthedRequest, res) => {
  const { scope, targetId, autoDeleteMinutes } = req.body as {
    scope: 'global' | 'server' | 'channel';
    targetId?: string;
    autoDeleteMinutes: number | string | null;
  };

  const parsed = parseRetentionInput(autoDeleteMinutes);
  if (!parsed.valid) {
    res.status(400).json({ error: 'Invalid auto-delete duration.' });
    return;
  }
  const normalizedMinutes = parsed.value;

  if (scope === 'global') {
    ctx.config.globalAutoDeleteMinutes = normalizedMinutes && normalizedMinutes > 0 ? normalizedMinutes : null;
    saveNasConfig(ctx.config);
    broadcastEvent({ type: 'server:updated', retentionChanged: true });
    res.json({ config: ctx.config });
    return;
  }

  if (scope === 'server' && targetId) {
    ctx.db
      .prepare('UPDATE servers SET auto_delete_minutes = ? WHERE id = ?')
      .run(normalizedMinutes, targetId);
    broadcastEvent({ type: 'server:updated', serverId: targetId, retentionChanged: true });
    res.json({ ok: true });
    return;
  }

  if (scope === 'channel' && targetId) {
    ctx.db
      .prepare('UPDATE channels SET auto_delete_minutes = ? WHERE id = ?')
      .run(normalizedMinutes, targetId);
    const chRow = ctx.db.prepare('SELECT server_id FROM channels WHERE id = ?').get(targetId) as
      | { server_id: string }
      | undefined;
    broadcastEvent({
      type: 'channel:updated',
      serverId: chRow?.server_id,
      channelId: targetId,
      retentionChanged: true,
    });
    res.json({ ok: true });
    return;
  }

  res.status(400).json({ error: 'Invalid retention policy target.' });
});

app.post('/api/admin/retention/sweep', requireAdmin, (_req: AuthedRequest, res) => {
  const result = runRetentionSweep(ctx);
  if (result.purgedMessageIds.length > 0) {
    broadcastEvent({
      type: 'messages:purged',
      purgedMessageIds: result.purgedMessageIds,
      affectedChannelIds: result.affectedChannelIds,
    });
  }
  res.json({
    ...result,
    stats: getStorageStats(ctx, activeSockets.size),
  });
});

// Admin-Only Storage Cleanup (Preview + Execute)
app.get('/api/admin/cleanup/preview', requireAdmin, (req: AuthedRequest, res) => {
  const oldDays = Number(req.query.oldDays ?? 30);
  const safeDays = Number.isFinite(oldDays) && oldDays >= 0 ? Math.min(3650, Math.floor(oldDays)) : 30;
  const preview = getCleanupPreview(ctx, safeDays);
  res.json({ preview });
});

app.post('/api/admin/cleanup/run', requireAdmin, (req: AuthedRequest, res) => {
  const {
    deleteOrphans,
    deleteStrayFiles,
    deleteOldAttachmentsDays,
    deleteUnusedReactions,
    deleteExpiredSessions,
    runRetentionSweep: shouldSweep,
    vacuumDb,
  } = req.body as {
    deleteOrphans?: boolean;
    deleteStrayFiles?: boolean;
    deleteOldAttachmentsDays?: number | null;
    deleteUnusedReactions?: boolean;
    deleteExpiredSessions?: boolean;
    runRetentionSweep?: boolean;
    vacuumDb?: boolean;
  };

  const { result, purgedMessageIds, affectedChannelIds } = runStorageCleanup(ctx, {
    deleteOrphans: Boolean(deleteOrphans),
    deleteStrayFiles: Boolean(deleteStrayFiles),
    deleteOldAttachmentsDays:
      typeof deleteOldAttachmentsDays === 'number' && deleteOldAttachmentsDays > 0
        ? Math.floor(deleteOldAttachmentsDays)
        : null,
    deleteUnusedReactions: Boolean(deleteUnusedReactions),
    deleteExpiredSessions: Boolean(deleteExpiredSessions),
    runRetentionSweep: Boolean(shouldSweep),
    vacuumDb: Boolean(vacuumDb),
  });

  if (purgedMessageIds.length > 0) {
    broadcastEvent({
      type: 'messages:purged',
      purgedMessageIds,
      affectedChannelIds,
    });
  }

  res.json({
    result,
    stats: getStorageStats(ctx, activeSockets.size),
    preview: getCleanupPreview(ctx, typeof deleteOldAttachmentsDays === 'number' ? deleteOldAttachmentsDays : 30),
  });
});

// Strictly Admin-Only Account Creation
app.post('/api/admin/users', requireAdmin, (req: AuthedRequest, res) => {
  if (!canCreateAccounts(req.user!.globalRole)) {
    res.status(403).json({ error: 'Only administrators can create accounts.' });
    return;
  }

  const { username, displayName, email, password, globalRole } = req.body as {
    username?: string;
    displayName?: string;
    email?: string;
    password?: string;
    globalRole?: GlobalRole;
  };

  const cleanUsername = (username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const emailCheck = normalizeOptionalEmail(email);
  const cleanEmail = emailCheck.email;
  const cleanDisplay = (displayName || cleanUsername).trim().slice(0, 48);
  const assignedRole: GlobalRole = isValidGlobalRole(globalRole) ? globalRole : 'user';

  if (cleanUsername.length < 3 || cleanUsername.length > 32) {
    res.status(400).json({ error: 'Username must be 3 to 32 characters (letters, numbers, ., _, -).' });
    return;
  }
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.reason });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Initial password must be at least 8 characters long.' });
    return;
  }
  if (globalRole !== undefined && !isValidGlobalRole(globalRole)) {
    res.status(400).json({ error: 'Invalid global role. Choose user, user_plus, or admin.' });
    return;
  }

  const palette = ['#0EA5E9', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6'];
  const avatarColor =
    assignedRole === 'admin'
      ? '#0095D5'
      : assignedRole === 'user_plus'
        ? '#10B981'
        : palette[Math.floor(Math.random() * palette.length)];
  const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
  const now = Date.now();

  try {
    ctx.db
      .prepare(
        `INSERT INTO users (
          id, username, display_name, email, password_hash, global_role,
          avatar_color, bio, status, public_key_jwk, encrypted_private_key, key_fingerprint, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', 'active', NULL, NULL, NULL, ?)`
      )
      .run(id, cleanUsername, cleanDisplay, cleanEmail, hashPassword(password), assignedRole, avatarColor, now);

    const createdRow = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    const mapped = mapUserRow(createdRow, getOnlineUserIds());
    broadcastEvent({ type: 'user:updated', user: mapped });
    res.status(201).json({ user: mapped });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create account.';
    res.status(400).json({ error: msg.includes('UNIQUE') ? 'Username or email is already in use.' : msg });
  }
});

app.patch('/api/admin/users/:userId', requireAdmin, (req: AuthedRequest, res) => {
  const targetUserId = String(req.params.userId);
  const { globalRole, status } = req.body as {
    globalRole?: GlobalRole;
    status?: 'active' | 'suspended';
  };

  if (targetUserId === req.user!.id) {
    res.status(400).json({ error: 'You cannot change your own administrator role or suspend yourself.' });
    return;
  }

  const existing = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (globalRole !== undefined && !isValidGlobalRole(globalRole)) {
    res.status(400).json({ error: 'Invalid global role. Choose user, user_plus, or admin.' });
    return;
  }

  const nextRole: GlobalRole = isValidGlobalRole(globalRole)
    ? globalRole
    : (existing.global_role as GlobalRole);
  const nextStatus =
    status === 'active' || status === 'suspended'
      ? status
      : (existing.status as 'active' | 'suspended');

  // Guard against demoting or suspending the last remaining active admin
  if (existing.global_role === 'admin' && (nextRole !== 'admin' || nextStatus !== 'active')) {
    const adminCountRow = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE global_role = 'admin' AND status = 'active'`)
      .get() as { cnt: number };
    if (Number(adminCountRow?.cnt || 0) <= 1) {
      res.status(400).json({ error: 'Cannot remove or suspend the last active administrator.' });
      return;
    }
  }

  ctx.db
    .prepare('UPDATE users SET global_role = ?, status = ? WHERE id = ?')
    .run(nextRole, nextStatus, targetUserId);

  if (nextStatus === 'suspended') {
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUserId);
  }

  const updated = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as Record<string, unknown>;
  const mapped = mapUserRow(updated, getOnlineUserIds());
  broadcastEvent({ type: 'user:updated', user: mapped });
  res.json({ user: mapped });
});

app.delete('/api/admin/servers/:serverId', requireAdmin, (req: AuthedRequest, res) => {
  const serverId = String(req.params.serverId);
  deleteServerCompletely(ctx.db, ctx.config.attachmentsDir, serverId);
  broadcastEvent({ type: 'server:deleted', serverId });
  res.json({ ok: true });
});

// Ready-to-Run Desktop GUI App (Windows, macOS, Linux) + optional Electron/Tauri source bundles
app.get('/api/desktop/files', requireAuth, (req: AuthedRequest, res) => {
  const engine = normalizeDesktopEngine(req.query.engine);
  const platform = normalizeDesktopPlatform(req.query.os);
  const fallbackUrl =
    ctx.config.cloudflareTunnelUrl || `http://localhost:${ctx.config.hostPort || PORT}`;
  try {
    const serverUrl = normalizeDesktopServerUrl(req.query.serverUrl, fallbackUrl);
    const files = generateDesktopBundleFiles(serverUrl, engine, platform);
    res.json({
      engine,
      platform,
      zipName: getDesktopZipFilename(engine, platform),
      serverUrl,
      defaultTunnelUrl: ctx.config.cloudflareTunnelUrl || '',
      files,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid server URL.',
    });
  }
});

app.get('/api/desktop/bundle.zip', requireAuth, (req: AuthedRequest, res) => {
  const engine = normalizeDesktopEngine(req.query.engine);
  const platform = normalizeDesktopPlatform(req.query.os);
  const fallbackUrl =
    ctx.config.cloudflareTunnelUrl || `http://localhost:${ctx.config.hostPort || PORT}`;
  let serverUrl: string;
  try {
    serverUrl = normalizeDesktopServerUrl(req.query.serverUrl, fallbackUrl);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid server URL.',
    });
    return;
  }

  const entries = generateDesktopArchiveEntries(serverUrl, engine, platform);
  const zipName = getDesktopZipFilename(engine, platform);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const archive = new ZipArchiveCtor({ zlib: { level: 9 } });
  archive.on('error', (err: Error) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  });
  archive.pipe(res);

  for (const entry of entries) {
    archive.append(entry.data, {
      name: entry.path,
      mode: entry.executable ? 0o755 : 0o644,
    });
  }

  void archive.finalize();
});

// Desktop Auto-Update Manifest (publicly readable by desktop shell on startup; contains non-sensitive release metadata only)
app.get('/api/desktop/update-manifest', async (req, res) => {
  const platform = normalizeDesktopPlatform(req.query.platform || req.query.os);
  const rawCurrent = typeof req.query.currentVersion === 'string' ? req.query.currentVersion.trim().slice(0, 32) : null;
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';
  try {
    const repo = ctx.config.githubRepo || DEFAULT_GITHUB_REPO;
    const manifest = await buildDesktopUpdateManifest(repo, platform, rawCurrent || null, forceRefresh);
    res.json(manifest);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to fetch desktop update manifest.',
    });
  }
});

// Desktop Auto-Update Binary Proxy (streams verified GitHub Release binary through TrueNAS with strict host allowlist)
app.get('/api/desktop/download-release', async (req, res) => {
  const platform = normalizeDesktopPlatform(req.query.platform || req.query.os);
  try {
    const repo = ctx.config.githubRepo || DEFAULT_GITHUB_REPO;
    let manifest = await buildDesktopUpdateManifest(repo, platform, null, false);
    if (!manifest.hasPrebuiltBinary || !manifest.directGithubUrl || !isAllowedGithubDownloadUrl(manifest.directGithubUrl)) {
      manifest = await buildDesktopUpdateManifest(repo, platform, null, true);
    }
    if (!manifest.hasPrebuiltBinary || !manifest.directGithubUrl || !isAllowedGithubDownloadUrl(manifest.directGithubUrl)) {
      res.status(404).json({
        error: 'No pre-built desktop release binary is published on GitHub yet. Push to GitHub or trigger the Build Desktop workflow first.',
      });
      return;
    }

    const userAgent = `RelayNAS-Server/${manifest.serverVersion}`;
    const envToken = process.env.GITHUB_TOKEN?.trim() || null;
    let download = await fetchVerifiedGithubReleaseResponse({
      browserDownloadUrl: manifest.directGithubUrl,
      apiAssetUrl: manifest.apiAssetUrl || null,
      userAgent,
      githubToken: envToken,
    });

    // If cached release URL was stale (e.g. re-uploaded release asset), force-refresh manifest once and retry
    if (!download.ok) {
      const refreshed = await buildDesktopUpdateManifest(repo, platform, null, true);
      if (refreshed.hasPrebuiltBinary && refreshed.directGithubUrl && isAllowedGithubDownloadUrl(refreshed.directGithubUrl)) {
        manifest = refreshed;
        download = await fetchVerifiedGithubReleaseResponse({
          browserDownloadUrl: refreshed.directGithubUrl,
          apiAssetUrl: refreshed.apiAssetUrl || null,
          userAgent,
          githubToken: envToken,
        });
      }
    }

    if (!download.ok || !download.response || !download.response.body) {
      const errMsg = download.error || 'Unable to download release binary from GitHub.';
      console.warn(`[RelayNAS] Desktop release proxy failed (${platform}): ${errMsg}`);
      res.status(502).json({ error: errMsg });
      return;
    }

    const upstream = download.response;
    const upstreamBody = download.response.body;
    const downloadFilename =
      platform === 'windows' ? 'RelayNAS.exe' : platform === 'macos' ? 'RelayNAS-macOS' : 'RelayNAS-Linux';
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
    if (manifest.sha256) {
      res.setHeader('X-RelayNAS-SHA256', manifest.sha256);
    }
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    const reader = upstreamBody.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (!res.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
      }
      res.end();
    } finally {
      reader.releaseLock();
    }
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to stream desktop release binary.',
      });
    } else {
      res.end();
    }
  }
});

// Native Android App (Kotlin/Gradle project preview & ZIP download + GitHub Release APK auto-update proxy)
app.get('/api/android/files', requireAuth, (req: AuthedRequest, res) => {
  const fallbackUrl =
    ctx.config.cloudflareTunnelUrl || `http://localhost:${ctx.config.hostPort || PORT}`;
  try {
    const serverUrl = normalizeDesktopServerUrl(req.query.serverUrl, fallbackUrl);
    const files = generateAndroidBundleFiles(serverUrl);
    res.json({
      version: ANDROID_APP_VERSION,
      zipName: getAndroidZipFilename(),
      serverUrl,
      defaultTunnelUrl: ctx.config.cloudflareTunnelUrl || '',
      files,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid server URL.',
    });
  }
});

app.get('/api/android/bundle.zip', requireAuth, (req: AuthedRequest, res) => {
  const fallbackUrl =
    ctx.config.cloudflareTunnelUrl || `http://localhost:${ctx.config.hostPort || PORT}`;
  let serverUrl: string;
  try {
    serverUrl = normalizeDesktopServerUrl(req.query.serverUrl, fallbackUrl);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid server URL.',
    });
    return;
  }

  const entries = generateAndroidArchiveEntries(serverUrl);
  const zipName = getAndroidZipFilename();
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const archive = new ZipArchiveCtor({ zlib: { level: 9 } });
  archive.on('error', (err: Error) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  });
  archive.pipe(res);

  for (const entry of entries) {
    archive.append(entry.data, {
      name: entry.path,
      mode: entry.executable ? 0o755 : 0o644,
    });
  }

  void archive.finalize();
});

app.get('/api/android/update-manifest', async (req, res) => {
  const rawCurrent =
    typeof req.query.currentVersion === 'string' ? req.query.currentVersion.trim().slice(0, 32) : null;
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';
  try {
    const repo = ctx.config.githubRepo || DEFAULT_GITHUB_REPO;
    const manifest = await buildAndroidUpdateManifest(repo, rawCurrent || null, forceRefresh);
    res.json(manifest);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to fetch Android update manifest.',
    });
  }
});

app.get('/api/android/download-release', async (_req, res) => {
  try {
    const repo = ctx.config.githubRepo || DEFAULT_GITHUB_REPO;
    let manifest = await buildAndroidUpdateManifest(repo, null, false);
    if (!manifest.hasPrebuiltApk || !manifest.directGithubUrl || !isAllowedGithubDownloadUrl(manifest.directGithubUrl)) {
      manifest = await buildAndroidUpdateManifest(repo, null, true);
    }
    if (!manifest.hasPrebuiltApk || !manifest.directGithubUrl || !isAllowedGithubDownloadUrl(manifest.directGithubUrl)) {
      res.status(404).json({
        error: 'No pre-built Android APK is published on GitHub yet. Push to GitHub or trigger the Build Android APK workflow first.',
      });
      return;
    }

    const userAgent = `RelayNAS-Server/${manifest.serverVersion}`;
    const envToken = process.env.GITHUB_TOKEN?.trim() || null;
    let download = await fetchVerifiedGithubReleaseResponse({
      browserDownloadUrl: manifest.directGithubUrl,
      apiAssetUrl: manifest.apiAssetUrl || null,
      userAgent,
      githubToken: envToken,
    });

    if (!download.ok) {
      const refreshed = await buildAndroidUpdateManifest(repo, null, true);
      if (refreshed.hasPrebuiltApk && refreshed.directGithubUrl && isAllowedGithubDownloadUrl(refreshed.directGithubUrl)) {
        manifest = refreshed;
        download = await fetchVerifiedGithubReleaseResponse({
          browserDownloadUrl: refreshed.directGithubUrl,
          apiAssetUrl: refreshed.apiAssetUrl || null,
          userAgent,
          githubToken: envToken,
        });
      }
    }

    if (!download.ok || !download.response || !download.response.body) {
      const errMsg = download.error || 'Unable to download Android APK from GitHub.';
      console.warn(`[RelayNAS] Android APK release proxy failed: ${errMsg}`);
      res.status(502).json({ error: errMsg });
      return;
    }

    const upstream = download.response;
    const upstreamBody = download.response.body;
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="RelayNAS-Android.apk"');
    if (manifest.sha256) {
      res.setHeader('X-RelayNAS-SHA256', manifest.sha256);
    }
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    const reader = upstreamBody.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (!res.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
      }
      res.end();
    } finally {
      reader.releaseLock();
    }
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to stream Android APK release.',
      });
    } else {
      res.end();
    }
  }
});

// Admin Auto-Update Status & Configuration
app.get('/api/admin/updates/status', requireAdmin, async (req: AuthedRequest, res) => {
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';
  try {
    const status = await buildServerUpdateStatus(
      ctx.config.githubRepo || DEFAULT_GITHUB_REPO,
      Boolean(ctx.config.autoUpdateWatchtower),
      forceRefresh
    );
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to check GitHub update status.',
    });
  }
});

app.patch('/api/admin/updates', requireAdmin, async (req: AuthedRequest, res) => {
  const { githubRepo, autoUpdateWatchtower } = req.body as Partial<{
    githubRepo: string;
    autoUpdateWatchtower: boolean;
  }>;

  try {
    if (githubRepo !== undefined) {
      ctx.config.githubRepo = normalizeGithubRepo(githubRepo);
    }
    if (autoUpdateWatchtower !== undefined) {
      ctx.config.autoUpdateWatchtower = Boolean(autoUpdateWatchtower);
    }
    saveNasConfig(ctx.config);
    clearUpdateCache();
    const status = await buildServerUpdateStatus(
      ctx.config.githubRepo || DEFAULT_GITHUB_REPO,
      Boolean(ctx.config.autoUpdateWatchtower),
      true
    );
    res.json({
      config: ctx.config,
      status,
      autoUpdateComposeYaml: generateTrueNasAutoUpdateComposeYaml(ctx.config),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid GitHub update settings.',
    });
  }
});

app.get('/api/admin/truenas-files', requireAdmin, (_req: AuthedRequest, res) => {
  res.json({
    autoUpdateComposeYaml: generateTrueNasAutoUpdateComposeYaml(ctx.config),
    composeYaml: generateTrueNasComposeYaml(ctx.config),
    dockerfile: generateDockerfile(),
    dockerignore: generateDockerignore(),
    deployScript: generateDeployScript(ctx.config),
    envTemplate: generateEnvTemplate(ctx.config),
    readme: generateTrueNasReadme(ctx.config),
  });
});

// Real One-Click TrueNAS Deployment ZIP Generator (excludes all runtime DB/attachments/secrets)
app.get('/api/admin/deploy-bundle', requireAdmin, (_req: AuthedRequest, res) => {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="relaynas-truenas-bundle.zip"');

  const archive = new ZipArchiveCtor({ zlib: { level: 9 } });
  archive.on('error', (err: Error) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  });
  archive.pipe(res);

  archive.append(generateTrueNasAutoUpdateComposeYaml(ctx.config), {
    name: 'docker-compose.truenas-github.yaml',
  });
  archive.append(generateTrueNasComposeYaml(ctx.config), { name: 'docker-compose.truenas.yaml' });
  archive.append(generateDockerfile(), { name: 'Dockerfile' });
  archive.append(generateDockerignore(), { name: '.dockerignore' });
  archive.append(generateDeployScript(ctx.config), { name: 'deploy-truenas.sh', mode: 0o755 });
  archive.append(generateEnvTemplate(ctx.config), { name: '.env.example' });
  archive.append(generateTrueNasReadme(ctx.config), { name: 'README-TRUENAS.md' });

  const rootFiles = ['package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'index.html', 'server.ts', 'metadata.json'];
  for (const filename of rootFiles) {
    const full = path.join(process.cwd(), filename);
    if (fs.existsSync(full)) {
      archive.file(full, { name: filename });
    }
  }

  const srcDir = path.join(process.cwd(), 'src');
  if (fs.existsSync(srcDir)) {
    archive.directory(srcDir, 'src', (entry) => {
      const lower = entry.name.toLowerCase();
      if (
        lower.endsWith('.db') ||
        lower.endsWith('.sqlite') ||
        lower.endsWith('.sqlite-wal') ||
        lower.endsWith('.sqlite-shm') ||
        lower.includes('.env')
      ) {
        return false;
      }
      return entry;
    });
  }

  const publicDir = path.join(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    archive.directory(publicDir, 'public', (entry) => {
      return shouldIncludePublicDeployEntry(entry.name) ? entry : false;
    });
  }

  void archive.finalize();
});

// Background auto-delete retention & poll expiration sweeper (every 30s)
setInterval(() => {
  try {
    const result = runRetentionSweep(ctx);
    if (result.purgedMessageIds.length > 0) {
      broadcastEvent({
        type: 'messages:purged',
        purgedMessageIds: result.purgedMessageIds,
        affectedChannelIds: result.affectedChannelIds,
      });
    }
    if (result.purgedDmMessageIds.length > 0) {
      for (const dm of result.affectedDmThreads) {
        broadcastEvent(
          {
            type: 'dm:messages:purged',
            threadId: dm.threadId,
            purgedMessageIds: result.purgedDmMessageIds,
          },
          new Set([dm.userAId, dm.userBId])
        );
      }
    }
    const expiredPolls = expireElapsedPolls(ctx.db);
    for (const poll of expiredPolls) {
      broadcastEvent({
        type: 'poll:updated',
        channelId: poll.channelId,
        serverId: poll.serverId,
        poll,
      });
    }
  } catch (err) {
    console.error('[RelayNAS] Retention sweep error:', err);
  }
}, 30_000);

// ============================================================================
// Vite Dev Middleware / Production Static Serving
// ============================================================================

async function startServer(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const publicDir = path.resolve(process.cwd(), 'public');
    app.use(express.static(distDir));
    if (fs.existsSync(publicDir)) {
      app.use(express.static(publicDir));
    }
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/icons/')) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[RelayNAS] Server running on http://0.0.0.0:${PORT}`);
    console.log(`[RelayNAS] DB: ${ctx.config.dbPath}`);
    console.log(`[RelayNAS] Attachments: ${ctx.config.attachmentsDir}`);
  });
}

void startServer();
