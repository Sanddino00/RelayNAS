import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  type AttachmentMeta,
  type AuditLogEntry,
  type BotAutoModConfig,
  type BotCustomCommand,
  type BotWarningEntry,
  type ChannelCategory,
  type ChannelItem,
  type ChannelPoll,
  type ChannelRoleOverride,
  type ChannelType,
  type CleanupPreview,
  type CleanupRunResult,
  type CustomReaction,
  type DmAllowlistEntry,
  type DmThreadSummary,
  type EncryptedDmMessage,
  type EncryptedForumPost,
  type EncryptedMessage,
  type ForumThreadSummary,
  type GlobalRole,
  type MemberRoleBadge,
  type MessageEditRevision,
  type NasRuntimeConfig,
  type PresenceStatus,
  type ReactionGroup,
  type ReactionRoleMode,
  type ReactionRolePanel,
  type ReadStateSnapshot,
  type ServerBanEntry,
  type ServerBotConfig,
  type ServerInvite,
  type ServerMember,
  type ServerPermissions,
  type ServerRole,
  type ServerSummary,
  type StorageStats,
  type UserProfile,
  type VoiceIceConfig,
} from '../shared/types';
import { parseStoredServerThemeConfig } from '../shared/appearance';
import { normalizeOptionalHexColor, normalizeProfileFont } from '../shared/profileCustomization';
import { sanitizeServerOrderIds } from '../shared/chatFeatures';
import {
  DEFAULT_BOT_AUTOMOD,
  sanitizeAutoModConfig,
  sanitizeCommandRoleLocks,
  sanitizeCustomCommands,
  VALID_BOT_PREFIXES,
} from '../shared/botEngine';
import { resolveEffectiveRetentionMinutes, computeExpiresAt } from './retention';
import { calculateCompressionStats } from './throttle';
import {
  mergeRolePermissions,
  resolveEffectivePermissions,
  resolveSafeChildPath,
} from './permissions';
import { normalizeChannelType, sortForumThreads } from './forumHelpers';
import {
  normalizePresenceStatus,
  resolveCategoryAccess,
  resolveChannelAccess,
} from './channelAccess';
import { normalizeMemoryLimitMb } from './memoryLimiter';
import {
  generateRoomKeyBase64,
  wrapRoomKeyWithInviteSecret,
} from './cryptoServer';

const PROJECT_ROOT = process.cwd();
const DEFAULT_DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(PROJECT_ROOT, 'data'));
const CONFIG_FILE_PATH = path.join(DEFAULT_DATA_DIR, 'nas-config.json');

export interface DatabaseContext {
  db: DatabaseSync;
  config: NasRuntimeConfig;
  lastSweepAt: number | null;
  totalPurgedMessages: number;
}

export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function getIconsDir(config: NasRuntimeConfig): string {
  const dir = path.join(config.attachmentsDir, 'icons');
  ensureDir(dir);
  return dir;
}

export function getReactionsDir(config: NasRuntimeConfig): string {
  const dir = path.join(config.attachmentsDir, 'reactions');
  ensureDir(dir);
  return dir;
}

export function getBackgroundsDir(config: NasRuntimeConfig): string {
  const dir = path.join(config.attachmentsDir, 'backgrounds');
  ensureDir(dir);
  return dir;
}

function loadOrCreateConfig(): NasRuntimeConfig {
  ensureDir(DEFAULT_DATA_DIR);

  const defaultConfig: NasRuntimeConfig = {
    dataDir: DEFAULT_DATA_DIR,
    dbPath: path.resolve(process.env.DB_PATH || path.join(DEFAULT_DATA_DIR, 'db', 'relaynas.sqlite')),
    attachmentsDir: path.resolve(process.env.ATTACHMENTS_DIR || path.join(DEFAULT_DATA_DIR, 'attachments')),
    bandwidthLimitKbps: Number(process.env.BANDWIDTH_LIMIT_KBPS || 0) || 0,
    perConnectionLimitKbps: Number(process.env.PER_CONNECTION_LIMIT_KBPS || 0) || 0,
    memoryLimitMb: normalizeMemoryLimitMb(
      process.env.MEMORY_LIMIT_MB !== undefined ? process.env.MEMORY_LIMIT_MB : 512
    ),
    globalAutoDeleteMinutes: process.env.GLOBAL_AUTO_DELETE_MINUTES
      ? Number(process.env.GLOBAL_AUTO_DELETE_MINUTES) || null
      : null,
    cloudflareTunnelUrl:
      process.env.CLOUDFLARE_TUNNEL_URL ||
      (process.env.APP_URL && !process.env.APP_URL.includes('.run.app')
        ? process.env.APP_URL
        : 'https://chat.yourdomain.com'),
    hostPort: Number(process.env.PORT || 3000) || 3000,
    truenasDatasetPath: process.env.TRUENAS_DATASET_PATH || '/mnt/big/big/TruenasApps/ComDC',
    turnEnabled: process.env.TURN_ENABLED === 'true',
    turnUrls: process.env.TURN_URLS || '',
    turnUsername: process.env.TURN_USERNAME || 'relaynas',
    turnCredential: process.env.TURN_CREDENTIAL || '',
    turnRealm: process.env.TURN_REALM || 'relaynas.local',
    dmRestricted: process.env.DM_RESTRICTED === 'true',
    githubRepo: process.env.GITHUB_REPO || 'Sanddino00/RelayNAS',
    autoUpdateWatchtower: process.env.AUTO_UPDATE_WATCHTOWER === 'true',
  };

  if (fs.existsSync(CONFIG_FILE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf8')) as Partial<NasRuntimeConfig>;
      return {
        dataDir: parsed.dataDir || defaultConfig.dataDir,
        dbPath: parsed.dbPath || defaultConfig.dbPath,
        attachmentsDir: parsed.attachmentsDir || defaultConfig.attachmentsDir,
        bandwidthLimitKbps:
          typeof parsed.bandwidthLimitKbps === 'number'
            ? parsed.bandwidthLimitKbps
            : defaultConfig.bandwidthLimitKbps,
        perConnectionLimitKbps:
          typeof parsed.perConnectionLimitKbps === 'number'
            ? parsed.perConnectionLimitKbps
            : defaultConfig.perConnectionLimitKbps,
        memoryLimitMb:
          typeof parsed.memoryLimitMb === 'number'
            ? normalizeMemoryLimitMb(parsed.memoryLimitMb)
            : defaultConfig.memoryLimitMb,
        globalAutoDeleteMinutes:
          parsed.globalAutoDeleteMinutes !== undefined
            ? parsed.globalAutoDeleteMinutes
            : defaultConfig.globalAutoDeleteMinutes,
        cloudflareTunnelUrl: parsed.cloudflareTunnelUrl || defaultConfig.cloudflareTunnelUrl,
        hostPort: typeof parsed.hostPort === 'number' ? parsed.hostPort : defaultConfig.hostPort,
        truenasDatasetPath: parsed.truenasDatasetPath || defaultConfig.truenasDatasetPath,
        turnEnabled: typeof parsed.turnEnabled === 'boolean' ? parsed.turnEnabled : defaultConfig.turnEnabled,
        turnUrls: typeof parsed.turnUrls === 'string' ? parsed.turnUrls : defaultConfig.turnUrls,
        turnUsername: typeof parsed.turnUsername === 'string' ? parsed.turnUsername : defaultConfig.turnUsername,
        turnCredential: typeof parsed.turnCredential === 'string' ? parsed.turnCredential : defaultConfig.turnCredential,
        turnRealm: typeof parsed.turnRealm === 'string' ? parsed.turnRealm : defaultConfig.turnRealm,
        dmRestricted: typeof parsed.dmRestricted === 'boolean' ? parsed.dmRestricted : defaultConfig.dmRestricted,
        githubRepo: typeof parsed.githubRepo === 'string' && parsed.githubRepo.trim() ? parsed.githubRepo.trim() : defaultConfig.githubRepo,
        autoUpdateWatchtower:
          typeof parsed.autoUpdateWatchtower === 'boolean'
            ? parsed.autoUpdateWatchtower
            : defaultConfig.autoUpdateWatchtower,
      };
    } catch {
      return defaultConfig;
    }
  }

  fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(defaultConfig, null, 2), 'utf8');
  return defaultConfig;
}

export function buildVoiceIceConfig(config: NasRuntimeConfig): VoiceIceConfig {
  const iceServers: VoiceIceConfig['iceServers'] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const rawUrls = (config.turnUrls || '')
    .split(/[\n,]+/)
    .map((u) => u.trim())
    .filter((u) => u.startsWith('turn:') || u.startsWith('turns:') || u.startsWith('stun:'));

  if (config.turnEnabled && rawUrls.length > 0) {
    iceServers.push({
      urls: rawUrls,
      ...(config.turnUsername ? { username: config.turnUsername } : {}),
      ...(config.turnCredential ? { credential: config.turnCredential } : {}),
    });
  }

  return {
    iceServers,
    turnEnabled: Boolean(config.turnEnabled && rawUrls.length > 0),
  };
}

export function saveNasConfig(config: NasRuntimeConfig): void {
  ensureDir(path.dirname(CONFIG_FILE_PATH));
  ensureDir(config.dataDir);
  ensureDir(path.dirname(config.dbPath));
  ensureDir(config.attachmentsDir);
  ensureDir(path.join(config.attachmentsDir, 'icons'));
  ensureDir(path.join(config.attachmentsDir, 'reactions'));
  fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(config, null, 2), 'utf8');
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      global_role TEXT NOT NULL CHECK(global_role IN ('admin', 'user_plus', 'user')),
      avatar_color TEXT NOT NULL DEFAULT '#0095D5',
      icon_id TEXT,
      bio TEXT NOT NULL DEFAULT '',
      presence_status TEXT NOT NULL DEFAULT 'online',
      custom_status TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      public_key_jwk TEXT,
      encrypted_private_key TEXT,
      key_fingerprint TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      user_agent TEXT,
      ip_address TEXT
    );

    CREATE TABLE IF NOT EXISTS revoked_session_notices (
      token_hash TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      reason TEXT NOT NULL,
      username TEXT,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon_text TEXT NOT NULL,
      icon_id TEXT,
      description TEXT NOT NULL DEFAULT '',
      owner_id TEXT NOT NULL,
      auto_delete_minutes INTEGER,
      invite_code TEXT NOT NULL UNIQUE,
      room_key_wrapped TEXT NOT NULL,
      key_fingerprint TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_roles (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#94A3B8',
      icon_id TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      permissions_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_members (
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT REFERENCES server_roles(id) ON DELETE SET NULL,
      timed_out_until INTEGER,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS channel_categories (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      is_private INTEGER NOT NULL DEFAULT 0,
      role_overrides_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_bans (
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      banned_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS dm_allowed_pairs (
      user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_a_id, user_b_id)
    );

    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      category_id TEXT REFERENCES channel_categories(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'text' CHECK(type IN ('text', 'voice', 'forum')),
      topic TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      auto_delete_minutes INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'AES-256-GCM',
      key_fingerprint TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_channel_time ON messages(channel_id, created_at);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS dm_threads (
      id TEXT PRIMARY KEY,
      user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      auto_delete_minutes INTEGER,
      key_secret TEXT NOT NULL,
      room_key_wrapped TEXT NOT NULL,
      key_fingerprint TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_message_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dm_threads_users ON dm_threads(user_a_id, user_b_id);

    CREATE TABLE IF NOT EXISTS dm_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'AES-256-GCM',
      key_fingerprint TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dm_messages_thread_time ON dm_messages(thread_id, created_at);

    CREATE TABLE IF NOT EXISTS dm_reactions (
      message_id TEXT NOT NULL REFERENCES dm_messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
      dm_thread_id TEXT REFERENCES dm_threads(id) ON DELETE CASCADE,
      message_id TEXT,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      original_size INTEGER NOT NULL,
      compressed_size INTEGER NOT NULL,
      compression_ratio REAL NOT NULL,
      sha256 TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS icons (
      id TEXT PRIMARY KEY,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mime_type TEXT NOT NULL,
      original_size INTEGER NOT NULL,
      compressed_size INTEGER NOT NULL,
      stored_filename TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_reactions (
      id TEXT PRIMARY KEY,
      server_id TEXT REFERENCES servers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mime_type TEXT NOT NULL,
      media_kind TEXT NOT NULL CHECK(media_kind IN ('image', 'gif', 'video')),
      original_size INTEGER NOT NULL,
      compressed_size INTEGER NOT NULL,
      compression_ratio REAL NOT NULL,
      stored_filename TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forum_threads (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pinned INTEGER NOT NULL DEFAULT 0,
      locked INTEGER NOT NULL DEFAULT 0,
      solved INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_forum_threads_channel ON forum_threads(channel_id, last_activity_at DESC);

    CREATE TABLE IF NOT EXISTS forum_posts (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES forum_threads(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'AES-256-GCM',
      key_fingerprint TEXT NOT NULL,
      is_starter INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_forum_posts_thread ON forum_posts(thread_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS forum_post_reactions (
      post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_server_time ON audit_logs(server_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS server_invites (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      max_uses INTEGER,
      uses INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_server_invites_server ON server_invites(server_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS channel_polls (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      allow_multiple INTEGER NOT NULL DEFAULT 0,
      closed INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_channel_polls_channel ON channel_polls(channel_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id TEXT NOT NULL REFERENCES channel_polls(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_index INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (poll_id, user_id, option_index)
    );

    CREATE TABLE IF NOT EXISTS message_edit_history (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      scope TEXT NOT NULL CHECK(scope IN ('channel', 'dm')),
      version_number INTEGER NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'AES-256-GCM',
      key_fingerprint TEXT NOT NULL,
      edited_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_message_edit_history_msg
      ON message_edit_history(scope, message_id, version_number ASC);

    CREATE TABLE IF NOT EXISTS server_member_roles (
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES server_roles(id) ON DELETE CASCADE,
      assigned_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id, role_id)
    );

    CREATE INDEX IF NOT EXISTS idx_server_member_roles_lookup
      ON server_member_roles(server_id, user_id);

    CREATE TABLE IF NOT EXISTS server_bots (
      server_id TEXT PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0,
      bot_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT 'RelayBot',
      avatar_color TEXT NOT NULL DEFAULT '#22A7E0',
      icon_id TEXT,
      prefix TEXT NOT NULL DEFAULT '!',
      welcome_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
      welcome_message TEXT NOT NULL DEFAULT 'Welcome {user} to **{server}**! You are member #{memberCount}.',
      auto_role_id TEXT REFERENCES server_roles(id) ON DELETE SET NULL,
      mod_log_channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
      automod_json TEXT NOT NULL DEFAULT '{}',
      custom_commands_json TEXT NOT NULL DEFAULT '[]',
      command_role_locks_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_reaction_roles (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'multiple' CHECK(mode IN ('multiple', 'single')),
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bot_reaction_roles_server
      ON bot_reaction_roles(server_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_bot_reaction_roles_msg
      ON bot_reaction_roles(message_id);

    CREATE TABLE IF NOT EXISTS bot_reaction_role_items (
      id TEXT PRIMARY KEY,
      panel_id TEXT NOT NULL REFERENCES bot_reaction_roles(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      role_id TEXT NOT NULL REFERENCES server_roles(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT '',
      UNIQUE(panel_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS bot_warnings (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      moderator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('command', 'automod', 'manual')),
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bot_warnings_server_user
      ON bot_warnings(server_id, user_id, created_at DESC);
  `);

  // Safe migrations for existing SQLite databases
  addColumnIfMissing(db, 'users', 'icon_id', 'TEXT');
  addColumnIfMissing(db, 'users', 'presence_status', "TEXT NOT NULL DEFAULT 'online'");
  addColumnIfMissing(db, 'users', 'custom_status', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'servers', 'icon_id', 'TEXT');
  addColumnIfMissing(db, 'server_roles', 'icon_id', 'TEXT');
  addColumnIfMissing(db, 'server_members', 'timed_out_until', 'INTEGER');
  addColumnIfMissing(db, 'channel_categories', 'is_private', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'channel_categories', 'role_overrides_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'channels', 'type', "TEXT NOT NULL DEFAULT 'text'");
  addColumnIfMissing(db, 'channels', 'category_id', 'TEXT');
  addColumnIfMissing(db, 'channels', 'is_private', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'channels', 'role_overrides_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'messages', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'messages', 'reply_to_message_id', 'TEXT');
  addColumnIfMissing(db, 'messages', 'edited_at', 'INTEGER');
  addColumnIfMissing(db, 'dm_messages', 'reply_to_message_id', 'TEXT');
  addColumnIfMissing(db, 'dm_messages', 'edited_at', 'INTEGER');
  addColumnIfMissing(db, 'attachments', 'forum_thread_id', 'TEXT');
  addColumnIfMissing(db, 'forum_threads', 'solved', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'channel_polls', 'expires_at', 'INTEGER');
  addColumnIfMissing(db, 'dm_threads', 'title', "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, 'dm_threads', 'auto_delete_minutes', 'INTEGER');

  // Migrate dm_threads off UNIQUE(user_a_id, user_b_id) so users can open multiple named DM threads with the same person
  const dmThreadsDdl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'dm_threads'`)
    .get() as { sql?: string } | undefined;
  if (dmThreadsDdl?.sql && /UNIQUE\s*\(\s*user_a_id\s*,\s*user_b_id\s*\)/i.test(dmThreadsDdl.sql)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE dm_threads_new (
        id TEXT PRIMARY KEY,
        user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        key_secret TEXT NOT NULL,
        room_key_wrapped TEXT NOT NULL,
        key_fingerprint TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_message_at INTEGER NOT NULL
      );
      INSERT INTO dm_threads_new (
        id, user_a_id, user_b_id, title, key_secret, room_key_wrapped, key_fingerprint, created_at, last_message_at
      )
      SELECT id, user_a_id, user_b_id, COALESCE(title, ''), key_secret, room_key_wrapped, key_fingerprint, created_at, last_message_at
      FROM dm_threads;
      DROP TABLE dm_threads;
      ALTER TABLE dm_threads_new RENAME TO dm_threads;
      CREATE INDEX IF NOT EXISTS idx_dm_threads_users ON dm_threads(user_a_id, user_b_id);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Migrate attachments table if channel_id was NOT NULL or dm_thread_id missing
  const attachCols = db.prepare('PRAGMA table_info(attachments)').all() as Array<{
    name: string;
    notnull: number;
  }>;
  const chCol = attachCols.find((c) => c.name === 'channel_id');
  const dmCol = attachCols.find((c) => c.name === 'dm_thread_id');
  if (!dmCol || (chCol && chCol.notnull === 1)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE attachments_new (
        id TEXT PRIMARY KEY,
        channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
        dm_thread_id TEXT REFERENCES dm_threads(id) ON DELETE CASCADE,
        message_id TEXT,
        uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        original_size INTEGER NOT NULL,
        compressed_size INTEGER NOT NULL,
        compression_ratio REAL NOT NULL,
        sha256 TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO attachments_new (
        id, channel_id, dm_thread_id, message_id, uploader_id, original_name, mime_type,
        original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
      )
      SELECT id, channel_id, NULL, message_id, uploader_id, original_name, mime_type,
             original_size, compressed_size, compression_ratio, sha256, stored_filename, created_at
      FROM attachments;
      DROP TABLE attachments;
      ALTER TABLE attachments_new RENAME TO attachments;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Migrate existing users table non-destructively if email was NOT NULL
  // or if global_role CHECK constraint does not yet include 'user_plus'.
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{
    name: string;
    notnull: number;
  }>;
  const emailCol = userCols.find((c) => c.name === 'email');
  const usersTableDdl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`)
    .get() as { sql?: string } | undefined;
  const missingUserPlusConstraint =
    Boolean(usersTableDdl?.sql) && !String(usersTableDdl?.sql).includes("'user_plus'");

  if ((emailCol && emailCol.notnull === 1) || missingUserPlusConstraint) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE users_new (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        global_role TEXT NOT NULL CHECK(global_role IN ('admin', 'user_plus', 'user')),
        avatar_color TEXT NOT NULL DEFAULT '#0095D5',
        icon_id TEXT,
        bio TEXT NOT NULL DEFAULT '',
        presence_status TEXT NOT NULL DEFAULT 'online',
        custom_status TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
        public_key_jwk TEXT,
        encrypted_private_key TEXT,
        key_fingerprint TEXT,
        created_at INTEGER NOT NULL
      );
      INSERT INTO users_new (
        id, username, display_name, email, password_hash, global_role,
        avatar_color, icon_id, bio, presence_status, custom_status, status,
        public_key_jwk, encrypted_private_key, key_fingerprint, created_at
      )
      SELECT id, username, display_name, email, password_hash, global_role,
             avatar_color, icon_id, bio,
             COALESCE(presence_status, 'online'),
             COALESCE(custom_status, ''),
             status, public_key_jwk, encrypted_private_key, key_fingerprint, created_at
      FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  addColumnIfMissing(db, 'users', 'is_bot', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'banner_id', 'TEXT');
  addColumnIfMissing(db, 'users', 'banner_color', 'TEXT');
  addColumnIfMissing(db, 'users', 'profile_font', "TEXT NOT NULL DEFAULT 'default'");
  addColumnIfMissing(db, 'users', 'dm_read_receipts', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'users', 'server_order_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(db, 'server_bots', 'icon_id', 'TEXT');
  addColumnIfMissing(db, 'server_bots', 'command_role_locks_json', "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, 'servers', 'theme_json', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS server_backgrounds (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      uploader_id TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      stored_filename TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_server_backgrounds_server ON server_backgrounds(server_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_sha256 ON attachments(sha256);
    CREATE INDEX IF NOT EXISTS idx_attachments_stored_filename ON attachments(stored_filename);

    CREATE TABLE IF NOT EXISTS read_states (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK(scope IN ('channel', 'dm')),
      target_id TEXT NOT NULL,
      last_read_message_id TEXT,
      last_read_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, scope, target_id)
    );
    CREATE INDEX IF NOT EXISTS idx_read_states_target ON read_states(scope, target_id);
  `);
}

export interface DeduplicatedFileMatch {
  storedFilename: string;
  mimeType: string;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  uncompressed: boolean;
}

/**
 * Looks up an existing attachment on disk matching the exact SHA-256 hash so
 * repeated uploads reuse the stored file instead of storing duplicates.
 * When storageMode is specified, 'raw' only matches uncompressed .raw files
 * and 'compressed' only matches compressed (.br / .gz) files.
 */
export function findExistingAttachmentBySha256(
  db: DatabaseSync,
  attachmentsDir: string,
  sha256: string,
  storageMode?: 'compressed' | 'raw'
): DeduplicatedFileMatch | null {
  const cleanHash = String(sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) return null;

  const modeClause =
    storageMode === 'raw'
      ? ` AND stored_filename LIKE '%.raw'`
      : storageMode === 'compressed'
        ? ` AND stored_filename NOT LIKE '%.raw'`
        : '';

  const candidates = db
    .prepare(
      `SELECT stored_filename, mime_type, original_size, compressed_size, compression_ratio
       FROM attachments
       WHERE sha256 = ?${modeClause}
       ORDER BY created_at ASC
       LIMIT 10`
    )
    .all(cleanHash) as Array<{
    stored_filename: string;
    mime_type: string;
    original_size: number;
    compressed_size: number;
    compression_ratio: number;
  }>;

  for (const row of candidates) {
    try {
      const fullPath = resolveSafeChildPath(attachmentsDir, row.stored_filename);
      if (fs.existsSync(fullPath)) {
        return {
          storedFilename: row.stored_filename,
          mimeType: String(row.mime_type || 'application/octet-stream'),
          originalSize: Number(row.original_size || 0),
          compressedSize: Number(row.compressed_size || 0),
          compressionRatio: Number(row.compression_ratio || 1),
          uncompressed: row.stored_filename.endsWith('.raw'),
        };
      }
    } catch {
      // ignore invalid path candidates
    }
  }
  return null;
}

/**
 * Reference-counted attachment deletion: deletes the DB row first, then only unlinks
 * the physical .gz file on disk when zero remaining attachment rows reference it.
 */
export function deleteAttachmentRecordAndFile(
  db: DatabaseSync,
  attachmentsDir: string,
  attachmentId: string,
  storedFilename: string
): { unlinkedFile: boolean; reclaimedBytes: number } {
  db.prepare('DELETE FROM attachments WHERE id = ?').run(attachmentId);
  const remaining = db
    .prepare('SELECT COUNT(*) AS cnt FROM attachments WHERE stored_filename = ?')
    .get(storedFilename) as { cnt: number };

  if (Number(remaining?.cnt || 0) > 0) {
    return { unlinkedFile: false, reclaimedBytes: 0 };
  }

  try {
    const fullPath = resolveSafeChildPath(attachmentsDir, storedFilename);
    if (fs.existsSync(fullPath)) {
      const size = fs.statSync(fullPath).size;
      fs.unlinkSync(fullPath);
      return { unlinkedFile: true, reclaimedBytes: size };
    }
  } catch {
    // ignore file cleanup race
  }
  return { unlinkedFile: false, reclaimedBytes: 0 };
}

/**
 * Safely removes all attachments scoped to a channel using reference-counted deletion
 * so shared deduplicated files still referenced by other channels remain untouched.
 */
export function deleteChannelAttachmentsSafely(
  db: DatabaseSync,
  attachmentsDir: string,
  channelId: string
): number {
  const rows = db
    .prepare('SELECT id, stored_filename FROM attachments WHERE channel_id = ?')
    .all(channelId) as Array<{ id: string; stored_filename: string }>;
  let unlinked = 0;
  for (const row of rows) {
    if (deleteAttachmentRecordAndFile(db, attachmentsDir, row.id, row.stored_filename).unlinkedFile) {
      unlinked += 1;
    }
  }
  return unlinked;
}

/**
 * Safely deletes a server along with its ref-counted attachment files and dedicated server bot account.
 */
export function deleteServerCompletely(
  db: DatabaseSync,
  attachmentsDir: string,
  serverId: string
): { deletedChannels: number; unlinkedFiles: number } {
  const chRows = db
    .prepare('SELECT id FROM channels WHERE server_id = ?')
    .all(serverId) as Array<{ id: string }>;
  let unlinkedFiles = 0;
  for (const ch of chRows) {
    unlinkedFiles += deleteChannelAttachmentsSafely(db, attachmentsDir, ch.id);
  }

  const bgRows = db
    .prepare('SELECT stored_filename FROM server_backgrounds WHERE server_id = ?')
    .all(serverId) as Array<{ stored_filename: string }>;
  const backgroundsDir = path.join(attachmentsDir, 'backgrounds');
  for (const bg of bgRows) {
    try {
      const target = resolveSafeChildPath(backgroundsDir, bg.stored_filename);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
        unlinkedFiles += 1;
      }
    } catch {
      // Ignore missing or invalid background paths on cleanup
    }
  }

  const botRow = db
    .prepare('SELECT bot_user_id FROM server_bots WHERE server_id = ?')
    .get(serverId) as { bot_user_id: string } | undefined;

  db.prepare('DELETE FROM servers WHERE id = ?').run(serverId);

  if (botRow?.bot_user_id) {
    db.prepare('DELETE FROM users WHERE id = ? AND COALESCE(is_bot, 0) = 1').run(botRow.bot_user_id);
  }

  return { deletedChannels: chRows.length, unlinkedFiles };
}

export function initDatabaseContext(): DatabaseContext {
  const config = loadOrCreateConfig();
  ensureDir(config.dataDir);
  ensureDir(path.dirname(config.dbPath));
  ensureDir(config.attachmentsDir);
  ensureDir(path.join(config.attachmentsDir, 'icons'));
  ensureDir(path.join(config.attachmentsDir, 'reactions'));
  ensureDir(path.join(config.attachmentsDir, 'backgrounds'));

  const db = new DatabaseSync(config.dbPath);
  initSchema(db);

  return {
    db,
    config,
    lastSweepAt: null,
    totalPurgedMessages: 0,
  };
}

export function rebindDatabasePath(ctx: DatabaseContext, newDbPath: string): void {
  const resolvedNew = path.resolve(newDbPath);
  if (resolvedNew === path.resolve(ctx.config.dbPath)) {
    return;
  }
  ensureDir(path.dirname(resolvedNew));
  const oldPath = path.resolve(ctx.config.dbPath);

  ctx.db.close();
  if (fs.existsSync(oldPath) && !fs.existsSync(resolvedNew)) {
    fs.copyFileSync(oldPath, resolvedNew);
  }
  ctx.db = new DatabaseSync(resolvedNew);
  initSchema(ctx.db);
  ctx.config.dbPath = resolvedNew;
}

export function mapUserRow(row: Record<string, unknown>, onlineUserIds?: Set<string>): UserProfile {
  const presenceStatus: PresenceStatus = normalizePresenceStatus(row.presence_status);
  const rawOnline = onlineUserIds ? onlineUserIds.has(String(row.id)) : false;
  let parsedServerOrder: string[] = [];
  if (typeof row.server_order_json === 'string' && row.server_order_json.trim()) {
    try {
      parsedServerOrder = sanitizeServerOrderIds(JSON.parse(row.server_order_json));
    } catch {
      parsedServerOrder = [];
    }
  }
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    email: row.email ? String(row.email) : null,
    globalRole: row.global_role as GlobalRole,
    avatarColor: String(row.avatar_color || '#0095D5'),
    iconId: row.icon_id ? String(row.icon_id) : null,
    bannerId: row.banner_id ? String(row.banner_id) : null,
    bannerColor: normalizeOptionalHexColor(row.banner_color),
    profileFont: normalizeProfileFont(row.profile_font),
    dmReadReceipts: row.dm_read_receipts === undefined || row.dm_read_receipts === null ? true : Boolean(Number(row.dm_read_receipts)),
    serverOrder: parsedServerOrder,
    bio: String(row.bio || ''),
    presenceStatus,
    customStatus: String(row.custom_status || ''),
    status: (row.status as 'active' | 'suspended') || 'active',
    publicKeyJwk: row.public_key_jwk ? String(row.public_key_jwk) : null,
    keyFingerprint: row.key_fingerprint ? String(row.key_fingerprint) : null,
    createdAt: Number(row.created_at),
    online: rawOnline && presenceStatus !== 'invisible',
    isBot: Boolean(Number(row.is_bot || 0)),
  };
}

export function parseChannelOverrides(jsonStr: unknown): ChannelRoleOverride[] {
  if (typeof jsonStr !== 'string' || !jsonStr.trim()) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((o) => o && typeof o === 'object' && typeof (o as { roleId?: unknown }).roleId === 'string')
      .map((o) => {
        const obj = o as Record<string, unknown>;
        return {
          roleId: String(obj.roleId),
          allowView: obj.allowView === true ? true : obj.allowView === false ? false : null,
          allowSend: obj.allowSend === true ? true : obj.allowSend === false ? false : null,
        };
      });
  } catch {
    return [];
  }
}

export function parseStoredPermissions(jsonStr: string): ServerPermissions {
  try {
    const raw = JSON.parse(jsonStr) as Partial<ServerPermissions>;
    return {
      ...DEFAULT_MEMBER_PERMISSIONS,
      ...raw,
    };
  } catch {
    return { ...DEFAULT_MEMBER_PERMISSIONS };
  }
}

export function getServersForUser(db: DatabaseSync, userId: string, globalRole: GlobalRole): ServerSummary[] {
  const serverRows = (
    globalRole === 'admin'
      ? db.prepare('SELECT * FROM servers ORDER BY created_at ASC').all()
      : db
          .prepare(
            `SELECT s.* FROM servers s
             INNER JOIN server_members sm ON sm.server_id = s.id
             WHERE sm.user_id = ?
             ORDER BY s.created_at ASC`
          )
          .all(userId)
  ) as Record<string, unknown>[];

  const categoriesStmt = db.prepare(
    'SELECT * FROM channel_categories WHERE server_id = ? ORDER BY position ASC, created_at ASC'
  );
  const channelsStmt = db.prepare('SELECT * FROM channels WHERE server_id = ? ORDER BY position ASC, created_at ASC');
  const rolesStmt = db.prepare('SELECT * FROM server_roles WHERE server_id = ? ORDER BY position DESC, name ASC');
  const memberCountStmt = db.prepare('SELECT COUNT(*) AS cnt FROM server_members WHERE server_id = ?');
  const membershipStmt = db.prepare('SELECT role_id FROM server_members WHERE server_id = ? AND user_id = ?');

  return serverRows.map((s) => {
    const serverId = String(s.id);
    const ownerId = String(s.owner_id);
    const categoryRows = categoriesStmt.all(serverId) as Record<string, unknown>[];
    const channelRows = channelsStmt.all(serverId) as Record<string, unknown>[];
    const roleRows = rolesStmt.all(serverId) as Record<string, unknown>[];
    const countRow = memberCountStmt.get(serverId) as { cnt: number };
    const memRow = membershipStmt.get(serverId, userId) as { role_id: string | null } | undefined;

    const allCategories: ChannelCategory[] = categoryRows.map((cat) => ({
      id: String(cat.id),
      serverId,
      name: String(cat.name),
      position: Number(cat.position || 0),
      isPrivate: Boolean(Number(cat.is_private || 0)),
      roleOverrides: parseChannelOverrides(cat.role_overrides_json),
      createdAt: Number(cat.created_at),
    }));
    const categoryById = new Map(allCategories.map((c) => [c.id, c]));

    const roles: ServerRole[] = roleRows.map((r) => ({
      id: String(r.id),
      serverId,
      name: String(r.name),
      color: String(r.color || '#94A3B8'),
      iconId: r.icon_id ? String(r.icon_id) : null,
      position: Number(r.position),
      permissions: parseStoredPermissions(String(r.permissions_json)),
    }));

    const userRoleId = memRow?.role_id ? String(memRow.role_id) : null;
    const memberRoleIds = getMemberAllRoleIds(db, serverId, userId);
    const heldRolePerms = roles
      .filter((r) => memberRoleIds.includes(r.id))
      .map((r) => r.permissions);
    const mergedPerms = mergeRolePermissions(heldRolePerms);
    const basePermissions = resolveEffectivePermissions(
      globalRole,
      ownerId === userId,
      mergedPerms
    );

    const visibleCategories = allCategories.filter((cat) =>
      resolveCategoryAccess({
        globalRole,
        isServerOwner: ownerId === userId,
        roleId: userRoleId,
        memberRoleIds,
        basePermissions,
        isPrivate: cat.isPrivate,
        roleOverrides: cat.roleOverrides,
      }).canView
    );

    const channels: ChannelItem[] = channelRows
      .map((c) => ({
        id: String(c.id),
        serverId,
        categoryId: c.category_id ? String(c.category_id) : null,
        name: String(c.name),
        type: normalizeChannelType(c.type) as ChannelType,
        topic: String(c.topic || ''),
        position: Number(c.position),
        autoDeleteMinutes:
          c.auto_delete_minutes !== null && c.auto_delete_minutes !== undefined
            ? Number(c.auto_delete_minutes)
            : null,
        isPrivate: Boolean(Number(c.is_private || 0)),
        roleOverrides: parseChannelOverrides(c.role_overrides_json),
        createdAt: Number(c.created_at),
      }))
      .filter((ch) => {
        const parentCat = ch.categoryId ? categoryById.get(ch.categoryId) : undefined;
        return resolveChannelAccess({
          globalRole,
          isServerOwner: ownerId === userId,
          roleId: userRoleId,
          memberRoleIds,
          basePermissions,
          isPrivate: ch.isPrivate,
          roleOverrides: ch.roleOverrides,
          categoryIsPrivate: parentCat?.isPrivate ?? false,
          categoryRoleOverrides: parentCat?.roleOverrides ?? [],
        }).canView;
      });

    return {
      id: serverId,
      name: String(s.name),
      iconText: String(s.icon_text),
      iconId: s.icon_id ? String(s.icon_id) : null,
      description: String(s.description || ''),
      ownerId,
      autoDeleteMinutes:
        s.auto_delete_minutes !== null && s.auto_delete_minutes !== undefined
          ? Number(s.auto_delete_minutes)
          : null,
      inviteCode: String(s.invite_code),
      createdAt: Number(s.created_at),
      categories: visibleCategories,
      channels,
      roles,
      memberCount: Number(countRow?.cnt || 0),
      roomKeyWrapped: String(s.room_key_wrapped),
      themeConfig: parseStoredServerThemeConfig(s.theme_json),
    };
  });
}

export function getServerInvites(db: DatabaseSync, serverId: string): ServerInvite[] {
  const rows = db
    .prepare(
      `SELECT si.*, u.display_name AS created_by_name
       FROM server_invites si
       INNER JOIN users u ON u.id = si.created_by
       WHERE si.server_id = ?
       ORDER BY si.created_at DESC`
    )
    .all(serverId) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    serverId: String(r.server_id),
    code: String(r.code),
    createdBy: String(r.created_by),
    createdByName: String(r.created_by_name || 'Member'),
    maxUses: r.max_uses !== null && r.max_uses !== undefined ? Number(r.max_uses) : null,
    uses: Number(r.uses || 0),
    expiresAt: r.expires_at !== null && r.expires_at !== undefined ? Number(r.expires_at) : null,
    createdAt: Number(r.created_at),
  }));
}

export function getServerMembers(
  db: DatabaseSync,
  serverId: string,
  onlineUserIds: Set<string>
): ServerMember[] {
  const rows = db
    .prepare(
      `SELECT u.id AS user_id, u.username, u.display_name, u.global_role, u.avatar_color, u.icon_id,
              u.banner_id, u.banner_color, u.profile_font,
              u.key_fingerprint, u.presence_status, u.custom_status, u.is_bot,
              sm.role_id, sm.timed_out_until, sm.joined_at,
              sr.name AS role_name, sr.color AS role_color, sr.icon_id AS role_icon_id
       FROM server_members sm
       INNER JOIN users u ON u.id = sm.user_id
       LEFT JOIN server_roles sr ON sr.id = sm.role_id
       WHERE sm.server_id = ?
       ORDER BY COALESCE(sr.position, -1) DESC, u.display_name ASC`
    )
    .all(serverId) as Record<string, unknown>[];

  const extraRoleRows = db
    .prepare(
      `SELECT smr.user_id, sr.id AS role_id, sr.name, sr.color, sr.icon_id, sr.position
       FROM server_member_roles smr
       INNER JOIN server_roles sr ON sr.id = smr.role_id
       WHERE smr.server_id = ?
       ORDER BY sr.position DESC, sr.name ASC`
    )
    .all(serverId) as Array<{
    user_id: string;
    role_id: string;
    name: string;
    color: string;
    icon_id: string | null;
  }>;

  const extraByUser = new Map<string, MemberRoleBadge[]>();
  for (const er of extraRoleRows) {
    const uid = String(er.user_id);
    const list = extraByUser.get(uid) || [];
    list.push({
      id: String(er.role_id),
      name: String(er.name),
      color: String(er.color || '#94A3B8'),
      iconId: er.icon_id ? String(er.icon_id) : null,
    });
    extraByUser.set(uid, list);
  }

  const members: ServerMember[] = rows.map((r) => {
    const uid = String(r.user_id);
    const presenceStatus = normalizePresenceStatus(r.presence_status);
    const rawOnline = onlineUserIds.has(uid);
    const primaryRoleId = r.role_id ? String(r.role_id) : null;
    const extraRoles = (extraByUser.get(uid) || []).filter((er) => er.id !== primaryRoleId);
    return {
      userId: uid,
      username: String(r.username),
      displayName: String(r.display_name),
      globalRole: r.global_role as GlobalRole,
      avatarColor: String(r.avatar_color || '#0095D5'),
      iconId: r.icon_id ? String(r.icon_id) : null,
      bannerId: r.banner_id ? String(r.banner_id) : null,
      bannerColor: normalizeOptionalHexColor(r.banner_color),
      profileFont: normalizeProfileFont(r.profile_font),
      roleId: primaryRoleId,
      roleName: r.role_name ? String(r.role_name) : null,
      roleColor: r.role_color ? String(r.role_color) : null,
      roleIconId: r.role_icon_id ? String(r.role_icon_id) : null,
      extraRoles,
      timedOutUntil: r.timed_out_until ? Number(r.timed_out_until) : null,
      presenceStatus,
      customStatus: String(r.custom_status || ''),
      joinedAt: Number(r.joined_at),
      online: rawOnline && presenceStatus !== 'invisible',
      isBot: Boolean(Number(r.is_bot || 0)),
      keyFingerprint: r.key_fingerprint ? String(r.key_fingerprint) : null,
    };
  });

  // Include enabled server bot as an online server member
  const botRow = db
    .prepare(
      `SELECT sb.name AS bot_name, sb.avatar_color AS bot_avatar_color, sb.icon_id AS bot_icon_id,
              sb.prefix, sb.enabled,
              u.id AS user_id, u.username, u.display_name, u.avatar_color, u.icon_id AS user_icon_id,
              u.created_at
       FROM server_bots sb
       INNER JOIN users u ON u.id = sb.bot_user_id
       WHERE sb.server_id = ? AND sb.enabled = 1`
    )
    .get(serverId) as Record<string, unknown> | undefined;

  if (botRow && !members.some((m) => m.userId === String(botRow.user_id))) {
    const botUid = String(botRow.user_id);
    const botColor = String(botRow.bot_avatar_color || botRow.avatar_color || '#22A7E0');
    const botPrefix = String(botRow.prefix || '!');
    const botAssignedRoles = extraByUser.get(botUid) || [];
    const botPrimary = botAssignedRoles[0] || null;
    const botExtras = botPrimary ? botAssignedRoles.slice(1) : [];
    members.push({
      userId: botUid,
      username: String(botRow.username),
      displayName: String(botRow.bot_name || botRow.display_name || 'RelayBot'),
      globalRole: 'user',
      avatarColor: botColor,
      iconId: botRow.bot_icon_id
        ? String(botRow.bot_icon_id)
        : botRow.user_icon_id
          ? String(botRow.user_icon_id)
          : null,
      roleId: botPrimary ? botPrimary.id : null,
      roleName: botPrimary ? botPrimary.name : 'Server Bot',
      roleColor: botPrimary ? botPrimary.color : botColor,
      roleIconId: botPrimary ? botPrimary.iconId : null,
      extraRoles: botExtras,
      timedOutUntil: null,
      presenceStatus: 'online',
      customStatus: `Prefix ${botPrefix} · Server Bot`,
      joinedAt: Number(botRow.created_at || Date.now()),
      online: true,
      isBot: true,
      keyFingerprint: null,
    });
  }

  return members;
}

export function mapAttachmentRow(a: Record<string, unknown>): AttachmentMeta {
  return {
    id: String(a.id),
    channelId: a.channel_id ? String(a.channel_id) : null,
    dmThreadId: a.dm_thread_id ? String(a.dm_thread_id) : null,
    forumThreadId: a.forum_thread_id ? String(a.forum_thread_id) : null,
    messageId: a.message_id ? String(a.message_id) : null,
    uploaderId: String(a.uploader_id),
    originalName: String(a.original_name),
    mimeType: String(a.mime_type),
    originalSize: Number(a.original_size),
    compressedSize: Number(a.compressed_size),
    compressionRatio: Number(a.compression_ratio),
    sha256: String(a.sha256),
    createdAt: Number(a.created_at),
    uncompressed: String(a.stored_filename || '').endsWith('.raw'),
  };
}

export function groupReactions(
  rows: Array<{ emoji: string; user_id: string; username: string }>
): ReactionGroup[] {
  const reactionMap = new Map<string, ReactionGroup>();
  for (const rr of rows) {
    const emoji = String(rr.emoji);
    const existing = reactionMap.get(emoji) || {
      emoji,
      count: 0,
      userIds: [],
      usernames: [],
    };
    existing.count += 1;
    existing.userIds.push(String(rr.user_id));
    existing.usernames.push(String(rr.username));
    reactionMap.set(emoji, existing);
  }
  return Array.from(reactionMap.values());
}

export function getChannelMessages(
  ctx: DatabaseContext,
  channelId: string,
  limit = 120
): EncryptedMessage[] {
  const chRow = ctx.db
    .prepare(
      `SELECT c.id, c.server_id, c.auto_delete_minutes AS ch_ttl, s.auto_delete_minutes AS srv_ttl
       FROM channels c INNER JOIN servers s ON s.id = c.server_id
       WHERE c.id = ?`
    )
    .get(channelId) as Record<string, unknown> | undefined;

  if (!chRow) return [];

  const effectiveRetention = resolveEffectiveRetentionMinutes({
    channelAutoDeleteMinutes: chRow.ch_ttl !== null ? Number(chRow.ch_ttl) : null,
    serverAutoDeleteMinutes: chRow.srv_ttl !== null ? Number(chRow.srv_ttl) : null,
    globalAutoDeleteMinutes: ctx.config.globalAutoDeleteMinutes,
  });

  const rows = ctx.db
    .prepare(
      `SELECT m.*, u.username, u.display_name, u.avatar_color, u.icon_id AS author_icon_id,
              u.profile_font AS author_profile_font, u.global_role, u.is_bot,
              sr.name AS role_name, sr.color AS role_color, sr.icon_id AS role_icon_id
       FROM messages m
       INNER JOIN users u ON u.id = m.author_id
       LEFT JOIN server_members sm ON sm.server_id = m.server_id AND sm.user_id = m.author_id
       LEFT JOIN server_roles sr ON sr.id = sm.role_id
       WHERE m.channel_id = ?
       ORDER BY m.created_at ASC
       LIMIT ?`
    )
    .all(channelId, limit) as Record<string, unknown>[];

  const attachStmt = ctx.db.prepare('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at ASC');
  const reactStmt = ctx.db.prepare(
    `SELECT mr.emoji, mr.user_id, u.username
     FROM message_reactions mr
     INNER JOIN users u ON u.id = mr.user_id
     WHERE mr.message_id = ?
     ORDER BY mr.created_at ASC`
  );
  const editCountStmt = ctx.db.prepare(
    `SELECT COUNT(*) AS cnt FROM message_edit_history WHERE scope = 'channel' AND message_id = ?`
  );

  return rows.map((r) => {
    const msgId = String(r.id);
    const createdAt = Number(r.created_at);
    const attachRows = attachStmt.all(msgId) as Record<string, unknown>[];
    const reactRows = reactStmt.all(msgId) as Array<{ emoji: string; user_id: string; username: string }>;
    const editCountRow = editCountStmt.get(msgId) as { cnt: number } | undefined;

    return {
      id: msgId,
      channelId: String(r.channel_id),
      serverId: String(r.server_id),
      authorId: String(r.author_id),
      authorUsername: String(r.username),
      authorDisplayName: String(r.display_name),
      authorAvatarColor: String(r.avatar_color || '#0095D5'),
      authorIconId: r.author_icon_id ? String(r.author_icon_id) : null,
      authorProfileFont: normalizeProfileFont(r.author_profile_font),
      authorRoleName: r.role_name ? String(r.role_name) : null,
      authorRoleColor: r.role_color ? String(r.role_color) : null,
      authorRoleIconId: r.role_icon_id ? String(r.role_icon_id) : null,
      authorGlobalRole: r.global_role as GlobalRole,
      authorIsBot: Boolean(Number(r.is_bot || 0)),
      ciphertext: String(r.ciphertext),
      iv: String(r.iv),
      algorithm: String(r.algorithm || 'AES-256-GCM'),
      keyFingerprint: String(r.key_fingerprint),
      pinned: Boolean(Number(r.pinned || 0)),
      replyToMessageId: r.reply_to_message_id ? String(r.reply_to_message_id) : null,
      editedAt: r.edited_at ? Number(r.edited_at) : null,
      editCount: Number(editCountRow?.cnt || 0),
      attachments: attachRows.map(mapAttachmentRow),
      reactions: groupReactions(reactRows),
      createdAt,
      expiresAt: computeExpiresAt(createdAt, effectiveRetention),
    };
  });
}

export function recordMessageEditSnapshot(
  db: DatabaseSync,
  input: {
    messageId: string;
    scope: 'channel' | 'dm';
    ciphertext: string;
    iv: string;
    algorithm?: string;
    keyFingerprint: string;
    editedAt: number;
  }
): MessageEditRevision {
  const row = db
    .prepare(
      `SELECT COALESCE(MAX(version_number), 0) AS max_ver
       FROM message_edit_history
       WHERE scope = ? AND message_id = ?`
    )
    .get(input.scope, input.messageId) as { max_ver: number } | undefined;
  const nextVersion = Number(row?.max_ver || 0) + 1;
  const id = `rev_${crypto.randomUUID().slice(0, 14)}`;
  const algorithm = input.algorithm || 'AES-256-GCM';

  db.prepare(
    `INSERT INTO message_edit_history (
      id, message_id, scope, version_number, ciphertext, iv, algorithm, key_fingerprint, edited_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.messageId,
    input.scope,
    nextVersion,
    input.ciphertext,
    input.iv,
    algorithm,
    input.keyFingerprint,
    input.editedAt
  );

  return {
    id,
    messageId: input.messageId,
    scope: input.scope,
    versionNumber: nextVersion,
    ciphertext: input.ciphertext,
    iv: input.iv,
    algorithm,
    keyFingerprint: input.keyFingerprint,
    editedAt: input.editedAt,
  };
}

export function getMessageEditHistory(
  db: DatabaseSync,
  scope: 'channel' | 'dm',
  messageId: string
): MessageEditRevision[] {
  const rows = db
    .prepare(
      `SELECT id, message_id, scope, version_number, ciphertext, iv, algorithm, key_fingerprint, edited_at
       FROM message_edit_history
       WHERE scope = ? AND message_id = ?
       ORDER BY version_number ASC`
    )
    .all(scope, messageId) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    messageId: String(r.message_id),
    scope: (String(r.scope) === 'dm' ? 'dm' : 'channel') as 'channel' | 'dm',
    versionNumber: Number(r.version_number),
    ciphertext: String(r.ciphertext),
    iv: String(r.iv),
    algorithm: String(r.algorithm || 'AES-256-GCM'),
    keyFingerprint: String(r.key_fingerprint),
    editedAt: Number(r.edited_at),
  }));
}

// ============================================================================
// Forum Channels & Encrypted Threads
// ============================================================================

export function getForumThreadsForChannel(db: DatabaseSync, channelId: string): ForumThreadSummary[] {
  const rows = db
    .prepare(
      `SELECT ft.*,
              u.username, u.display_name, u.avatar_color, u.icon_id AS author_icon_id, u.global_role,
              sr.name AS role_name, sr.color AS role_color, sr.icon_id AS role_icon_id,
              (SELECT COUNT(*) FROM forum_posts fp WHERE fp.thread_id = ft.id AND fp.is_starter = 0) AS reply_count,
              (SELECT COUNT(*) FROM forum_post_reactions fpr
               INNER JOIN forum_posts fp2 ON fp2.id = fpr.post_id
               WHERE fp2.thread_id = ft.id) AS reaction_count,
              (SELECT fp.ciphertext FROM forum_posts fp WHERE fp.thread_id = ft.id AND fp.is_starter = 1 ORDER BY fp.created_at ASC LIMIT 1) AS starter_ciphertext,
              (SELECT fp.iv FROM forum_posts fp WHERE fp.thread_id = ft.id AND fp.is_starter = 1 ORDER BY fp.created_at ASC LIMIT 1) AS starter_iv,
              (SELECT a.id FROM attachments a
               WHERE a.forum_thread_id = ft.id AND a.mime_type LIKE 'image/%'
               ORDER BY CASE WHEN a.message_id = (SELECT fp3.id FROM forum_posts fp3 WHERE fp3.thread_id = ft.id AND fp3.is_starter = 1 ORDER BY fp3.created_at ASC LIMIT 1) THEN 0 ELSE 1 END,
                        a.created_at ASC
               LIMIT 1) AS cover_attachment_id,
              (SELECT a.mime_type FROM attachments a
               WHERE a.forum_thread_id = ft.id AND a.mime_type LIKE 'image/%'
               ORDER BY CASE WHEN a.message_id = (SELECT fp3.id FROM forum_posts fp3 WHERE fp3.thread_id = ft.id AND fp3.is_starter = 1 ORDER BY fp3.created_at ASC LIMIT 1) THEN 0 ELSE 1 END,
                        a.created_at ASC
               LIMIT 1) AS cover_mime_type
       FROM forum_threads ft
       INNER JOIN users u ON u.id = ft.author_id
       LEFT JOIN server_members sm ON sm.server_id = ft.server_id AND sm.user_id = ft.author_id
       LEFT JOIN server_roles sr ON sr.id = sm.role_id
       WHERE ft.channel_id = ?`
    )
    .all(channelId) as Record<string, unknown>[];

  const mapped: ForumThreadSummary[] = rows.map((r) => {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(r.tags_json || '[]'));
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t));
    } catch {
      tags = [];
    }
    return {
      id: String(r.id),
      channelId: String(r.channel_id),
      serverId: String(r.server_id),
      title: String(r.title),
      tags,
      authorId: String(r.author_id),
      authorUsername: String(r.username),
      authorDisplayName: String(r.display_name),
      authorAvatarColor: String(r.avatar_color || '#0095D5'),
      authorIconId: r.author_icon_id ? String(r.author_icon_id) : null,
      authorRoleName: r.role_name ? String(r.role_name) : null,
      authorRoleColor: r.role_color ? String(r.role_color) : null,
      authorRoleIconId: r.role_icon_id ? String(r.role_icon_id) : null,
      authorGlobalRole: r.global_role as GlobalRole,
      pinned: Boolean(Number(r.pinned || 0)),
      locked: Boolean(Number(r.locked || 0)),
      solved: Boolean(Number(r.solved || 0)),
      replyCount: Number(r.reply_count || 0),
      reactionCount: Number(r.reaction_count || 0),
      starterCiphertext: r.starter_ciphertext ? String(r.starter_ciphertext) : null,
      starterIv: r.starter_iv ? String(r.starter_iv) : null,
      coverAttachmentId: r.cover_attachment_id ? String(r.cover_attachment_id) : null,
      coverMimeType: r.cover_mime_type ? String(r.cover_mime_type) : null,
      createdAt: Number(r.created_at),
      lastActivityAt: Number(r.last_activity_at),
    };
  });

  return sortForumThreads(mapped);
}

function mapPollRow(db: DatabaseSync, r: Record<string, unknown>): ChannelPoll {
  const pollId = String(r.id);
  let options: string[] = [];
  try {
    const parsed = JSON.parse(String(r.options_json || '[]'));
    if (Array.isArray(parsed)) options = parsed.map((o) => String(o));
  } catch {
    options = [];
  }
  const voteRows = db
    .prepare('SELECT user_id, option_index FROM poll_votes WHERE poll_id = ?')
    .all(pollId) as Array<{ user_id: string; option_index: number }>;
  const votes: Record<number, string[]> = {};
  for (let i = 0; i < options.length; i++) {
    votes[i] = [];
  }
  let totalVotes = 0;
  for (const vr of voteRows) {
    const idx = Number(vr.option_index);
    if (idx >= 0 && idx < options.length) {
      votes[idx].push(String(vr.user_id));
      totalVotes += 1;
    }
  }
  const expiresAt =
    r.expires_at !== null && r.expires_at !== undefined ? Number(r.expires_at) : null;
  const isClosed =
    Boolean(Number(r.closed || 0)) || (expiresAt !== null && expiresAt <= Date.now());
  return {
    id: pollId,
    channelId: String(r.channel_id),
    serverId: String(r.server_id),
    authorId: String(r.author_id),
    authorDisplayName: String(r.author_display_name || 'Member'),
    question: String(r.question),
    options,
    allowMultiple: Boolean(Number(r.allow_multiple || 0)),
    closed: isClosed,
    expiresAt,
    votes,
    totalVotes,
    createdAt: Number(r.created_at),
  };
}

export function expireElapsedPolls(db: DatabaseSync, now = Date.now()): ChannelPoll[] {
  const dueRows = db
    .prepare(
      `SELECT id FROM channel_polls
       WHERE closed = 0 AND expires_at IS NOT NULL AND expires_at <= ?`
    )
    .all(now) as Array<{ id: string }>;
  if (dueRows.length === 0) return [];
  db.prepare(
    `UPDATE channel_polls SET closed = 1
     WHERE closed = 0 AND expires_at IS NOT NULL AND expires_at <= ?`
  ).run(now);
  const expired: ChannelPoll[] = [];
  for (const row of dueRows) {
    const poll = getPollById(db, String(row.id));
    if (poll) expired.push(poll);
  }
  return expired;
}

export function getChannelPolls(db: DatabaseSync, channelId: string): ChannelPoll[] {
  expireElapsedPolls(db);
  const rows = db
    .prepare(
      `SELECT cp.*, u.display_name AS author_display_name
       FROM channel_polls cp
       INNER JOIN users u ON u.id = cp.author_id
       WHERE cp.channel_id = ?
       ORDER BY cp.created_at ASC`
    )
    .all(channelId) as Record<string, unknown>[];
  return rows.map((r) => mapPollRow(db, r));
}

export function getPollById(db: DatabaseSync, pollId: string): ChannelPoll | null {
  const row = db
    .prepare(
      `SELECT cp.*, u.display_name AS author_display_name
       FROM channel_polls cp
       INNER JOIN users u ON u.id = cp.author_id
       WHERE cp.id = ?`
    )
    .get(pollId) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (
    !Number(row.closed || 0) &&
    row.expires_at !== null &&
    row.expires_at !== undefined &&
    Number(row.expires_at) <= Date.now()
  ) {
    db.prepare('UPDATE channel_polls SET closed = 1 WHERE id = ?').run(pollId);
    row.closed = 1;
  }
  return mapPollRow(db, row);
}

export function getForumThreadPosts(db: DatabaseSync, threadId: string, limit = 250): EncryptedForumPost[] {
  const rows = db
    .prepare(
      `SELECT fp.*, u.username, u.display_name, u.avatar_color, u.icon_id AS author_icon_id, u.global_role,
              sr.name AS role_name, sr.color AS role_color, sr.icon_id AS role_icon_id
       FROM forum_posts fp
       INNER JOIN users u ON u.id = fp.author_id
       LEFT JOIN server_members sm ON sm.server_id = fp.server_id AND sm.user_id = fp.author_id
       LEFT JOIN server_roles sr ON sr.id = sm.role_id
       WHERE fp.thread_id = ?
       ORDER BY fp.created_at ASC
       LIMIT ?`
    )
    .all(threadId, limit) as Record<string, unknown>[];

  const attachStmt = db.prepare('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at ASC');
  const reactStmt = db.prepare(
    `SELECT r.emoji, r.user_id, u.username
     FROM forum_post_reactions r
     INNER JOIN users u ON u.id = r.user_id
     WHERE r.post_id = ?
     ORDER BY r.created_at ASC`
  );

  return rows.map((r) => {
    const postId = String(r.id);
    const attachRows = attachStmt.all(postId) as Record<string, unknown>[];
    const reactRows = reactStmt.all(postId) as Array<{ emoji: string; user_id: string; username: string }>;
    return {
      id: postId,
      threadId: String(r.thread_id),
      channelId: String(r.channel_id),
      serverId: String(r.server_id),
      authorId: String(r.author_id),
      authorUsername: String(r.username),
      authorDisplayName: String(r.display_name),
      authorAvatarColor: String(r.avatar_color || '#0095D5'),
      authorIconId: r.author_icon_id ? String(r.author_icon_id) : null,
      authorRoleName: r.role_name ? String(r.role_name) : null,
      authorRoleColor: r.role_color ? String(r.role_color) : null,
      authorRoleIconId: r.role_icon_id ? String(r.role_icon_id) : null,
      authorGlobalRole: r.global_role as GlobalRole,
      ciphertext: String(r.ciphertext),
      iv: String(r.iv),
      algorithm: String(r.algorithm || 'AES-256-GCM'),
      keyFingerprint: String(r.key_fingerprint),
      isStarter: Boolean(Number(r.is_starter || 0)),
      attachments: attachRows.map(mapAttachmentRow),
      reactions: groupReactions(reactRows),
      createdAt: Number(r.created_at),
    };
  });
}

// ============================================================================
// Direct Messages (1-on-1 E2EE)
// ============================================================================

export function getDmThreadsForUser(
  db: DatabaseSync,
  userId: string,
  onlineUserIds: Set<string>
): DmThreadSummary[] {
  const rows = db
    .prepare(
      `SELECT t.*,
              (SELECT COUNT(*) FROM dm_messages dm WHERE dm.thread_id = t.id) AS message_count
       FROM dm_threads t
       WHERE t.user_a_id = ? OR t.user_b_id = ?
       ORDER BY t.last_message_at DESC`
    )
    .all(userId, userId) as Record<string, unknown>[];

  const userStmt = db.prepare('SELECT * FROM users WHERE id = ?');
  const results: DmThreadSummary[] = [];

  for (const r of rows) {
    const otherId = String(r.user_a_id) === userId ? String(r.user_b_id) : String(r.user_a_id);
    const otherRow = userStmt.get(otherId) as Record<string, unknown> | undefined;
    if (!otherRow) continue;

    results.push({
      id: String(r.id),
      title: String(r.title || ''),
      autoDeleteMinutes:
        r.auto_delete_minutes !== null && r.auto_delete_minutes !== undefined
          ? Number(r.auto_delete_minutes)
          : null,
      otherUser: mapUserRow(otherRow, onlineUserIds),
      roomKeyWrapped: String(r.room_key_wrapped),
      keySecret: String(r.key_secret),
      keyFingerprint: String(r.key_fingerprint),
      lastMessageAt: Number(r.last_message_at),
      messageCount: Number(r.message_count || 0),
      createdAt: Number(r.created_at),
    });
  }

  return results;
}

export function getOrCreateDmThread(
  db: DatabaseSync,
  userIdA: string,
  userIdB: string,
  onlineUserIds: Set<string>,
  options?: { createNew?: boolean; title?: string }
): DmThreadSummary {
  const [first, second] = userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
  const createNew = Boolean(options?.createNew);
  const cleanTitle = typeof options?.title === 'string' ? options.title.trim().slice(0, 60) : '';

  const existing = createNew
    ? undefined
    : (db
        .prepare(
          'SELECT * FROM dm_threads WHERE user_a_id = ? AND user_b_id = ? ORDER BY last_message_at DESC LIMIT 1'
        )
        .get(first, second) as Record<string, unknown> | undefined);

  let threadId: string;
  if (existing) {
    threadId = String(existing.id);
  } else {
    threadId = `dm_${crypto.randomUUID().slice(0, 14)}`;
    const now = Date.now();
    const keySecret = `DM-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    const roomKey = generateRoomKeyBase64();
    const wrapped = wrapRoomKeyWithInviteSecret(roomKey.keyBase64, keySecret, threadId);

    // Give subsequent threads with the same contact a clean auto-title if none was provided
    let finalTitle = cleanTitle;
    if (!finalTitle) {
      const priorCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM dm_threads WHERE user_a_id = ? AND user_b_id = ?')
        .get(first, second) as { cnt: number };
      const priorCount = Number(priorCountRow?.cnt || 0);
      if (priorCount > 0) {
        finalTitle = `Chat #${priorCount + 1}`;
      }
    }

    db.prepare(
      `INSERT INTO dm_threads (
        id, user_a_id, user_b_id, title, key_secret, room_key_wrapped, key_fingerprint, created_at, last_message_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(threadId, first, second, finalTitle, keySecret, wrapped, roomKey.fingerprint, now, now);
  }

  const all = getDmThreadsForUser(db, userIdA, onlineUserIds);
  const found = all.find((t) => t.id === threadId);
  if (!found) {
    throw new Error('Unable to load DM thread.');
  }
  return found;
}

export function isDmAllowedBetweenUsers(
  ctx: DatabaseContext,
  userA: { id: string; globalRole: GlobalRole },
  userB: { id: string; globalRole: GlobalRole }
): boolean {
  if (!ctx.config.dmRestricted) return true;
  if (userA.globalRole === 'admin' || userB.globalRole === 'admin') return true;
  const [first, second] = userA.id < userB.id ? [userA.id, userB.id] : [userB.id, userA.id];
  const row = ctx.db
    .prepare('SELECT 1 AS ok FROM dm_allowed_pairs WHERE user_a_id = ? AND user_b_id = ?')
    .get(first, second) as { ok: number } | undefined;
  return Boolean(row);
}

export function getDmAllowlist(db: DatabaseSync): DmAllowlistEntry[] {
  const rows = db
    .prepare(
      `SELECT p.user_a_id, p.user_b_id, p.created_at,
              ua.username AS user_a_username, ua.display_name AS user_a_display_name,
              ub.username AS user_b_username, ub.display_name AS user_b_display_name
       FROM dm_allowed_pairs p
       INNER JOIN users ua ON ua.id = p.user_a_id
       INNER JOIN users ub ON ub.id = p.user_b_id
       ORDER BY p.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    userAId: String(r.user_a_id),
    userAUsername: String(r.user_a_username),
    userADisplayName: String(r.user_a_display_name),
    userBId: String(r.user_b_id),
    userBUsername: String(r.user_b_username),
    userBDisplayName: String(r.user_b_display_name),
    createdAt: Number(r.created_at),
  }));
}

export function addDmAllowedPair(
  db: DatabaseSync,
  userIdA: string,
  userIdB: string,
  createdBy: string
): void {
  const [first, second] = userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
  db.prepare(
    `INSERT OR IGNORE INTO dm_allowed_pairs (user_a_id, user_b_id, created_by, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(first, second, createdBy, Date.now());
}

export function removeDmAllowedPair(db: DatabaseSync, userIdA: string, userIdB: string): void {
  const [first, second] = userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
  db.prepare('DELETE FROM dm_allowed_pairs WHERE user_a_id = ? AND user_b_id = ?').run(first, second);
}

export function getServerBans(db: DatabaseSync, serverId: string): ServerBanEntry[] {
  const rows = db
    .prepare(
      `SELECT sb.*, u.username, u.display_name, u.avatar_color, u.icon_id,
              b.display_name AS banned_by_name
       FROM server_bans sb
       INNER JOIN users u ON u.id = sb.user_id
       LEFT JOIN users b ON b.id = sb.banned_by
       WHERE sb.server_id = ?
       ORDER BY sb.created_at DESC`
    )
    .all(serverId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    serverId: String(r.server_id),
    userId: String(r.user_id),
    username: String(r.username),
    displayName: String(r.display_name),
    avatarColor: String(r.avatar_color || '#0095D5'),
    iconId: r.icon_id ? String(r.icon_id) : null,
    bannedBy: String(r.banned_by),
    bannedByName: String(r.banned_by_name || 'Moderator'),
    reason: String(r.reason || ''),
    createdAt: Number(r.created_at),
  }));
}

export function isUserBannedFromServer(db: DatabaseSync, serverId: string, userId: string): boolean {
  const row = db
    .prepare('SELECT 1 AS ok FROM server_bans WHERE server_id = ? AND user_id = ?')
    .get(serverId, userId) as { ok: number } | undefined;
  return Boolean(row);
}

export function getDmMessages(db: DatabaseSync, threadId: string, limit = 150): EncryptedDmMessage[] {
  const threadMeta = db
    .prepare('SELECT auto_delete_minutes FROM dm_threads WHERE id = ?')
    .get(threadId) as { auto_delete_minutes?: number | null } | undefined;
  const dmTtl =
    threadMeta &&
    threadMeta.auto_delete_minutes !== null &&
    threadMeta.auto_delete_minutes !== undefined &&
    Number(threadMeta.auto_delete_minutes) > 0
      ? Number(threadMeta.auto_delete_minutes)
      : null;

  const rows = db
    .prepare(
      `SELECT m.*, u.username, u.display_name, u.avatar_color, u.icon_id AS author_icon_id,
              u.profile_font AS author_profile_font, u.global_role
       FROM dm_messages m
       INNER JOIN users u ON u.id = m.author_id
       WHERE m.thread_id = ?
       ORDER BY m.created_at ASC
       LIMIT ?`
    )
    .all(threadId, limit) as Record<string, unknown>[];

  const attachStmt = db.prepare('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at ASC');
  const reactStmt = db.prepare(
    `SELECT r.emoji, r.user_id, u.username
     FROM dm_reactions r
     INNER JOIN users u ON u.id = r.user_id
     WHERE r.message_id = ?
     ORDER BY r.created_at ASC`
  );
  const editCountStmt = db.prepare(
    `SELECT COUNT(*) AS cnt FROM message_edit_history WHERE scope = 'dm' AND message_id = ?`
  );

  return rows.map((r) => {
    const msgId = String(r.id);
    const createdAt = Number(r.created_at);
    const attachRows = attachStmt.all(msgId) as Record<string, unknown>[];
    const reactRows = reactStmt.all(msgId) as Array<{ emoji: string; user_id: string; username: string }>;
    const editCountRow = editCountStmt.get(msgId) as { cnt: number } | undefined;

    return {
      id: msgId,
      threadId: String(r.thread_id),
      authorId: String(r.author_id),
      authorUsername: String(r.username),
      authorDisplayName: String(r.display_name),
      authorAvatarColor: String(r.avatar_color || '#0095D5'),
      authorIconId: r.author_icon_id ? String(r.author_icon_id) : null,
      authorProfileFont: normalizeProfileFont(r.author_profile_font),
      authorGlobalRole: r.global_role as GlobalRole,
      ciphertext: String(r.ciphertext),
      iv: String(r.iv),
      algorithm: String(r.algorithm || 'AES-256-GCM'),
      keyFingerprint: String(r.key_fingerprint),
      replyToMessageId: r.reply_to_message_id ? String(r.reply_to_message_id) : null,
      editedAt: r.edited_at ? Number(r.edited_at) : null,
      editCount: Number(editCountRow?.cnt || 0),
      attachments: attachRows.map(mapAttachmentRow),
      reactions: groupReactions(reactRows),
      createdAt,
      expiresAt: computeExpiresAt(createdAt, dmTtl),
    };
  });
}

export function deleteDmThreadAndAttachments(
  ctx: DatabaseContext,
  threadId: string
): { deleted: boolean; purgedAttachmentFiles: number } {
  const existing = ctx.db
    .prepare('SELECT id FROM dm_threads WHERE id = ?')
    .get(threadId) as { id: string } | undefined;
  if (!existing) {
    return { deleted: false, purgedAttachmentFiles: 0 };
  }

  let purgedAttachmentFiles = 0;
  const attachRows = ctx.db
    .prepare(
      `SELECT id, stored_filename
       FROM attachments
       WHERE dm_thread_id = ?
          OR message_id IN (SELECT id FROM dm_messages WHERE thread_id = ?)`
    )
    .all(threadId, threadId) as Array<{ id: string; stored_filename: string }>;

  for (const a of attachRows) {
    const removed = deleteAttachmentRecordAndFile(
      ctx.db,
      ctx.config.attachmentsDir,
      a.id,
      a.stored_filename
    );
    if (removed.unlinkedFile) {
      purgedAttachmentFiles += 1;
    }
  }

  ctx.db
    .prepare(
      `DELETE FROM message_edit_history
       WHERE scope = 'dm' AND message_id IN (SELECT id FROM dm_messages WHERE thread_id = ?)`
    )
    .run(threadId);

  ctx.db.prepare('DELETE FROM dm_threads WHERE id = ?').run(threadId);
  return { deleted: true, purgedAttachmentFiles };
}

// ============================================================================
// Custom Reactions & Audit Logs
// ============================================================================

export function getUserMemberServerIds(db: DatabaseSync, userId: string): Set<string> {
  const rows = db
    .prepare(
      `SELECT server_id AS sid FROM server_members WHERE user_id = ?
       UNION
       SELECT id AS sid FROM servers WHERE owner_id = ?`
    )
    .all(userId, userId) as Array<{ sid: string }>;
  return new Set(rows.map((r) => String(r.sid)));
}

export function getServerAudienceUserIds(db: DatabaseSync, serverId: string): Set<string> {
  const rows = db
    .prepare(
      `SELECT user_id AS uid FROM server_members WHERE server_id = ?
       UNION
       SELECT owner_id AS uid FROM servers WHERE id = ?
       UNION
       SELECT id AS uid FROM users WHERE global_role = 'admin'`
    )
    .all(serverId, serverId) as Array<{ uid: string }>;
  return new Set(rows.map((r) => String(r.uid)));
}

export function isCustomReactionUsedInUserDm(
  db: DatabaseSync,
  reactionId: string,
  userId: string
): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS found
       FROM dm_reactions dr
       INNER JOIN dm_messages dm ON dm.id = dr.message_id
       INNER JOIN dm_threads dt ON dt.id = dm.thread_id
       WHERE dr.emoji = ?
         AND (dt.user_a_id = ? OR dt.user_b_id = ?)
       LIMIT 1`
    )
    .get(`custom:${reactionId}`, userId, userId);
  return Boolean(row);
}

function mapCustomReactionRow(r: Record<string, unknown>): CustomReaction {
  return {
    id: String(r.id),
    serverId: r.server_id ? String(r.server_id) : null,
    name: String(r.name),
    uploaderId: String(r.uploader_id),
    mimeType: String(r.mime_type),
    mediaKind: r.media_kind as 'image' | 'gif' | 'video',
    originalSize: Number(r.original_size),
    compressedSize: Number(r.compressed_size),
    compressionRatio: Number(r.compression_ratio),
    createdAt: Number(r.created_at),
  };
}

export function getCustomReactions(db: DatabaseSync, serverId?: string | null): CustomReaction[] {
  const rows = (
    serverId
      ? db
          .prepare(
            `SELECT * FROM custom_reactions
             WHERE server_id IS NULL OR server_id = ?
             ORDER BY created_at DESC`
          )
          .all(serverId)
      : db.prepare('SELECT * FROM custom_reactions ORDER BY created_at DESC').all()
  ) as Record<string, unknown>[];

  return rows.map(mapCustomReactionRow);
}

export function getAccessibleCustomReactionsForUser(
  db: DatabaseSync,
  userId: string,
  globalRole: GlobalRole,
  serverId?: string | null
): CustomReaction[] {
  if (globalRole === 'admin') {
    return getCustomReactions(db, serverId);
  }
  if (serverId) {
    return getCustomReactions(db, serverId);
  }
  const rows = db
    .prepare(
      `SELECT cr.* FROM custom_reactions cr
       WHERE cr.server_id IS NULL
          OR cr.server_id IN (
            SELECT server_id FROM server_members WHERE user_id = ?
            UNION
            SELECT id FROM servers WHERE owner_id = ?
          )
       ORDER BY cr.created_at DESC`
    )
    .all(userId, userId) as Record<string, unknown>[];

  return rows.map(mapCustomReactionRow);
}

export function recordAuditLog(
  db: DatabaseSync,
  serverId: string,
  actorId: string,
  action: string,
  details: string
): void {
  const id = `aud_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT INTO audit_logs (id, server_id, actor_id, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, serverId, actorId, action, details.slice(0, 260), Date.now());
}

export function getAuditLogs(db: DatabaseSync, serverId: string, limit = 80): AuditLogEntry[] {
  const rows = db
    .prepare(
      `SELECT a.*, u.display_name AS actor_display_name
       FROM audit_logs a
       INNER JOIN users u ON u.id = a.actor_id
       WHERE a.server_id = ?
       ORDER BY a.created_at DESC
       LIMIT ?`
    )
    .all(serverId, limit) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    serverId: String(r.server_id),
    actorId: String(r.actor_id),
    actorDisplayName: String(r.actor_display_name),
    action: String(r.action),
    details: String(r.details || ''),
    createdAt: Number(r.created_at),
  }));
}

// ============================================================================
// Retention Sweep & Admin Storage Cleanup
// ============================================================================

export function runRetentionSweep(ctx: DatabaseContext): {
  purgedMessageIds: string[];
  affectedChannelIds: string[];
  purgedDmMessageIds: string[];
  affectedDmThreads: Array<{ threadId: string; userAId: string; userBId: string }>;
  purgedAttachmentFiles: number;
} {
  const now = Date.now();
  const channels = ctx.db
    .prepare(
      `SELECT c.id AS channel_id, c.type AS ch_type, c.auto_delete_minutes AS ch_ttl,
              s.auto_delete_minutes AS srv_ttl
       FROM channels c
       INNER JOIN servers s ON s.id = c.server_id`
    )
    .all() as Record<string, unknown>[];

  const purgedMessageIds: string[] = [];
  const affectedChannelIds = new Set<string>();
  const purgedDmMessageIds: string[] = [];
  const affectedDmThreadsMap = new Map<string, { threadId: string; userAId: string; userBId: string }>();
  let purgedAttachmentFiles = 0;

  const unlinkAttachments = (rows: Array<{ id: string; stored_filename: string }>) => {
    for (const a of rows) {
      const removed = deleteAttachmentRecordAndFile(
        ctx.db,
        ctx.config.attachmentsDir,
        a.id,
        a.stored_filename
      );
      if (removed.unlinkedFile) {
        purgedAttachmentFiles += 1;
      }
    }
  };

  for (const ch of channels) {
    const channelId = String(ch.channel_id);
    const channelType = String(ch.ch_type || 'text');
    const effective = resolveEffectiveRetentionMinutes({
      channelAutoDeleteMinutes: ch.ch_ttl !== null ? Number(ch.ch_ttl) : null,
      serverAutoDeleteMinutes: ch.srv_ttl !== null ? Number(ch.srv_ttl) : null,
      globalAutoDeleteMinutes: ctx.config.globalAutoDeleteMinutes,
    });

    if (effective === null) continue;
    const cutoff = now - effective * 60 * 1000;

    if (channelType === 'forum') {
      // Purge expired forum threads whose last activity is older than the channel cutoff
      const expiredThreads = ctx.db
        .prepare('SELECT id FROM forum_threads WHERE channel_id = ? AND last_activity_at <= ?')
        .all(channelId, cutoff) as Array<{ id: string }>;

      for (const thread of expiredThreads) {
        const threadAttach = ctx.db
          .prepare('SELECT id, stored_filename FROM attachments WHERE forum_thread_id = ?')
          .all(thread.id) as Array<{ id: string; stored_filename: string }>;
        unlinkAttachments(threadAttach);

        const threadPosts = ctx.db
          .prepare('SELECT id FROM forum_posts WHERE thread_id = ?')
          .all(thread.id) as Array<{ id: string }>;
        for (const p of threadPosts) {
          purgedMessageIds.push(p.id);
        }
        ctx.db.prepare('DELETE FROM forum_threads WHERE id = ?').run(thread.id);
        affectedChannelIds.add(channelId);
      }

      // Purge individual expired replies inside still-active forum threads
      const expiredReplies = ctx.db
        .prepare(
          'SELECT id FROM forum_posts WHERE channel_id = ? AND is_starter = 0 AND created_at <= ?'
        )
        .all(channelId, cutoff) as Array<{ id: string }>;

      for (const reply of expiredReplies) {
        const replyAttach = ctx.db
          .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
          .all(reply.id) as Array<{ id: string; stored_filename: string }>;
        unlinkAttachments(replyAttach);
        ctx.db.prepare('DELETE FROM forum_posts WHERE id = ?').run(reply.id);
        purgedMessageIds.push(reply.id);
        affectedChannelIds.add(channelId);
      }
      continue;
    }

    const expiredMessages = ctx.db
      .prepare('SELECT id FROM messages WHERE channel_id = ? AND created_at <= ?')
      .all(channelId, cutoff) as Array<{ id: string }>;

    if (expiredMessages.length === 0) continue;

    for (const msg of expiredMessages) {
      const attachRows = ctx.db
        .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
        .all(msg.id) as Array<{ id: string; stored_filename: string }>;
      unlinkAttachments(attachRows);

      ctx.db.prepare('DELETE FROM messages WHERE id = ?').run(msg.id);
      purgedMessageIds.push(msg.id);
      affectedChannelIds.add(channelId);
    }
  }

  // Sweep private DM conversations with an active cleanup timer
  const dmThreads = ctx.db
    .prepare(
      `SELECT id, user_a_id, user_b_id, auto_delete_minutes
       FROM dm_threads
       WHERE auto_delete_minutes IS NOT NULL AND auto_delete_minutes > 0`
    )
    .all() as Array<{ id: string; user_a_id: string; user_b_id: string; auto_delete_minutes: number }>;

  for (const dm of dmThreads) {
    const ttl = Number(dm.auto_delete_minutes);
    if (!Number.isFinite(ttl) || ttl <= 0) continue;
    const cutoff = now - ttl * 60 * 1000;
    const expiredDms = ctx.db
      .prepare('SELECT id FROM dm_messages WHERE thread_id = ? AND created_at <= ?')
      .all(dm.id, cutoff) as Array<{ id: string }>;

    if (expiredDms.length === 0) continue;

    for (const msg of expiredDms) {
      const attachRows = ctx.db
        .prepare('SELECT id, stored_filename FROM attachments WHERE message_id = ?')
        .all(msg.id) as Array<{ id: string; stored_filename: string }>;
      unlinkAttachments(attachRows);

      ctx.db
        .prepare(`DELETE FROM message_edit_history WHERE scope = 'dm' AND message_id = ?`)
        .run(msg.id);
      ctx.db.prepare('DELETE FROM dm_messages WHERE id = ?').run(msg.id);
      purgedDmMessageIds.push(msg.id);
      affectedDmThreadsMap.set(dm.id, {
        threadId: dm.id,
        userAId: String(dm.user_a_id),
        userBId: String(dm.user_b_id),
      });
    }
  }

  ctx.lastSweepAt = now;
  ctx.totalPurgedMessages += purgedMessageIds.length + purgedDmMessageIds.length;

  return {
    purgedMessageIds,
    affectedChannelIds: Array.from(affectedChannelIds),
    purgedDmMessageIds,
    affectedDmThreads: Array.from(affectedDmThreadsMap.values()),
    purgedAttachmentFiles,
  };
}

function listStrayFilesInDir(dir: string, trackedNames: Set<string>): Array<{ fullPath: string; size: number }> {
  if (!fs.existsSync(dir)) return [];
  const stray: Array<{ fullPath: string; size: number }> = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!trackedNames.has(entry.name)) {
      const fullPath = path.join(dir, entry.name);
      try {
        const st = fs.statSync(fullPath);
        stray.push({ fullPath, size: st.size });
      } catch {
        // ignore race
      }
    }
  }
  return stray;
}

function getDbFileTotalSize(dbPath: string): number {
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${dbPath}${suffix}`;
    try {
      if (fs.existsSync(p)) total += fs.statSync(p).size;
    } catch {
      // ignore
    }
  }
  return total;
}

export function getCleanupPreview(ctx: DatabaseContext, oldAttachmentsDays = 30): CleanupPreview {
  const now = Date.now();
  const safeDays = Math.max(0, Math.floor(oldAttachmentsDays));
  const orphanCutoff = now - 60 * 60 * 1000; // Unlinked attachments older than 1 hour (or message deleted)

  const orphanRows = ctx.db
    .prepare(
      `SELECT id, compressed_size, stored_filename FROM attachments
       WHERE (message_id IS NULL AND created_at <= ?)
          OR (message_id IS NOT NULL
              AND message_id NOT IN (SELECT id FROM messages)
              AND message_id NOT IN (SELECT id FROM dm_messages)
              AND message_id NOT IN (SELECT id FROM forum_posts))`
    )
    .all(orphanCutoff) as Array<{ id: string; compressed_size: number; stored_filename: string }>;

  const orphanedAttachmentsBytes = orphanRows.reduce((acc, r) => acc + Number(r.compressed_size || 0), 0);

  // Stray files on disk in attachmentsDir, icons/, reactions/
  const trackedAttachments = new Set(
    (ctx.db.prepare('SELECT stored_filename FROM attachments').all() as Array<{ stored_filename: string }>).map(
      (r) => r.stored_filename
    )
  );
  const trackedIcons = new Set(
    (ctx.db.prepare('SELECT stored_filename FROM icons').all() as Array<{ stored_filename: string }>).map(
      (r) => r.stored_filename
    )
  );
  const trackedReactions = new Set(
    (ctx.db.prepare('SELECT stored_filename FROM custom_reactions').all() as Array<{ stored_filename: string }>).map(
      (r) => r.stored_filename
    )
  );

  const strayFiles = [
    ...listStrayFilesInDir(ctx.config.attachmentsDir, trackedAttachments),
    ...listStrayFilesInDir(path.join(ctx.config.attachmentsDir, 'icons'), trackedIcons),
    ...listStrayFilesInDir(path.join(ctx.config.attachmentsDir, 'reactions'), trackedReactions),
  ];
  const strayDiskFilesBytes = strayFiles.reduce((acc, f) => acc + f.size, 0);

  // Old attachments by age
  let oldAttachmentsCount = 0;
  let oldAttachmentsBytes = 0;
  if (safeDays > 0) {
    const oldCutoff = now - safeDays * 86400_000;
    const oldAgg = ctx.db
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(compressed_size), 0) AS bytes FROM attachments WHERE created_at <= ?')
      .get(oldCutoff) as { cnt: number; bytes: number };
    oldAttachmentsCount = Number(oldAgg.cnt || 0);
    oldAttachmentsBytes = Number(oldAgg.bytes || 0);
  }

  // Unused custom reactions (not referenced by any message_reactions, dm_reactions, or forum_post_reactions)
  const unusedReactions = ctx.db
    .prepare(
      `SELECT id, compressed_size FROM custom_reactions
       WHERE ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM message_reactions)
         AND ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM dm_reactions)
         AND ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM forum_post_reactions)`
    )
    .all() as Array<{ id: string; compressed_size: number }>;
  const unusedCustomReactionsBytes = unusedReactions.reduce((acc, r) => acc + Number(r.compressed_size || 0), 0);

  // Expired sessions
  const expiredSessions = (
    ctx.db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE expires_at <= ?').get(now) as { cnt: number }
  ).cnt;

  const dbSizeBytes = getDbFileTotalSize(ctx.config.dbPath);

  return {
    orphanedAttachmentsCount: orphanRows.length,
    orphanedAttachmentsBytes,
    strayDiskFilesCount: strayFiles.length,
    strayDiskFilesBytes,
    oldAttachmentsCount,
    oldAttachmentsBytes,
    oldAttachmentsDays: safeDays,
    unusedCustomReactionsCount: unusedReactions.length,
    unusedCustomReactionsBytes,
    expiredSessionsCount: Number(expiredSessions || 0),
    dbSizeBytes,
    totalReclaimableBytes:
      orphanedAttachmentsBytes + strayDiskFilesBytes + oldAttachmentsBytes + unusedCustomReactionsBytes,
  };
}

export interface CleanupOptions {
  deleteOrphans?: boolean;
  deleteStrayFiles?: boolean;
  deleteOldAttachmentsDays?: number | null;
  deleteUnusedReactions?: boolean;
  deleteExpiredSessions?: boolean;
  runRetentionSweep?: boolean;
  vacuumDb?: boolean;
}

export function runStorageCleanup(
  ctx: DatabaseContext,
  options: CleanupOptions
): {
  result: CleanupRunResult;
  purgedMessageIds: string[];
  affectedChannelIds: string[];
} {
  const now = Date.now();
  const dbBytesBefore = getDbFileTotalSize(ctx.config.dbPath);
  let reclaimedDiskBytes = 0;
  let deletedOrphanAttachments = 0;
  let deletedStrayDiskFiles = 0;
  let deletedOldAttachments = 0;
  let deletedUnusedReactions = 0;
  let deletedExpiredSessions = 0;
  let purgedMessageIds: string[] = [];
  let affectedChannelIds: string[] = [];

  // 1. Retention sweep first if requested
  if (options.runRetentionSweep) {
    const sweep = runRetentionSweep(ctx);
    purgedMessageIds = sweep.purgedMessageIds;
    affectedChannelIds = sweep.affectedChannelIds;
  }

  // 2. Orphaned attachments in DB (message_id null > 1h or referencing deleted messages)
  if (options.deleteOrphans) {
    const orphanCutoff = now - 60 * 60 * 1000;
    const orphanRows = ctx.db
      .prepare(
        `SELECT id, stored_filename, compressed_size FROM attachments
         WHERE (message_id IS NULL AND created_at <= ?)
            OR (message_id IS NOT NULL
                AND message_id NOT IN (SELECT id FROM messages)
                AND message_id NOT IN (SELECT id FROM dm_messages)
                AND message_id NOT IN (SELECT id FROM forum_posts))`
      )
      .all(orphanCutoff) as Array<{ id: string; stored_filename: string; compressed_size: number }>;

    for (const a of orphanRows) {
      const removed = deleteAttachmentRecordAndFile(
        ctx.db,
        ctx.config.attachmentsDir,
        a.id,
        a.stored_filename
      );
      reclaimedDiskBytes += removed.reclaimedBytes;
      deletedOrphanAttachments += 1;
    }
  }

  // 3. Old attachments older than N days
  if (typeof options.deleteOldAttachmentsDays === 'number' && options.deleteOldAttachmentsDays > 0) {
    const oldCutoff = now - Math.floor(options.deleteOldAttachmentsDays) * 86400_000;
    const oldRows = ctx.db
      .prepare('SELECT id, stored_filename FROM attachments WHERE created_at <= ?')
      .all(oldCutoff) as Array<{ id: string; stored_filename: string }>;

    for (const a of oldRows) {
      const removed = deleteAttachmentRecordAndFile(
        ctx.db,
        ctx.config.attachmentsDir,
        a.id,
        a.stored_filename
      );
      reclaimedDiskBytes += removed.reclaimedBytes;
      deletedOldAttachments += 1;
    }
  }

  // 4. Unused custom reactions
  if (options.deleteUnusedReactions) {
    const unusedRows = ctx.db
      .prepare(
        `SELECT id, stored_filename FROM custom_reactions
         WHERE ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM message_reactions)
           AND ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM dm_reactions)
           AND ('custom:' || id) NOT IN (SELECT DISTINCT emoji FROM forum_post_reactions)`
      )
      .all() as Array<{ id: string; stored_filename: string }>;

    const reactionsDir = getReactionsDir(ctx.config);
    for (const r of unusedRows) {
      try {
        const target = resolveSafeChildPath(reactionsDir, r.stored_filename);
        if (fs.existsSync(target)) {
          reclaimedDiskBytes += fs.statSync(target).size;
          fs.unlinkSync(target);
        }
      } catch {
        // ignore
      }
      ctx.db.prepare('DELETE FROM custom_reactions WHERE id = ?').run(r.id);
      deletedUnusedReactions += 1;
    }
  }

  // 5. Stray files on disk (attachments, icons, reactions)
  if (options.deleteStrayFiles) {
    const trackedAttachments = new Set(
      (ctx.db.prepare('SELECT stored_filename FROM attachments').all() as Array<{ stored_filename: string }>).map(
        (r) => r.stored_filename
      )
    );
    const trackedIcons = new Set(
      (ctx.db.prepare('SELECT stored_filename FROM icons').all() as Array<{ stored_filename: string }>).map(
        (r) => r.stored_filename
      )
    );
    const trackedReactions = new Set(
      (ctx.db.prepare('SELECT stored_filename FROM custom_reactions').all() as Array<{ stored_filename: string }>).map(
        (r) => r.stored_filename
      )
    );

    const strayFiles = [
      ...listStrayFilesInDir(ctx.config.attachmentsDir, trackedAttachments),
      ...listStrayFilesInDir(path.join(ctx.config.attachmentsDir, 'icons'), trackedIcons),
      ...listStrayFilesInDir(path.join(ctx.config.attachmentsDir, 'reactions'), trackedReactions),
    ];

    for (const f of strayFiles) {
      try {
        fs.unlinkSync(f.fullPath);
        reclaimedDiskBytes += f.size;
        deletedStrayDiskFiles += 1;
      } catch {
        // ignore
      }
    }
  }

  // 6. Expired sessions
  if (options.deleteExpiredSessions) {
    const info = ctx.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    deletedExpiredSessions = Number(info.changes || 0);
  }

  // 7. SQLite WAL Checkpoint & VACUUM
  let vacuumed = false;
  if (options.vacuumDb) {
    try {
      ctx.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;');
      vacuumed = true;
    } catch {
      vacuumed = false;
    }
  }

  const dbBytesAfter = getDbFileTotalSize(ctx.config.dbPath);
  if (dbBytesBefore > dbBytesAfter) {
    reclaimedDiskBytes += dbBytesBefore - dbBytesAfter;
  }

  return {
    result: {
      deletedOrphanAttachments,
      deletedStrayDiskFiles,
      deletedOldAttachments,
      deletedUnusedReactions,
      deletedExpiredSessions,
      purgedExpiredMessages: purgedMessageIds.length,
      reclaimedDiskBytes,
      dbBytesBefore,
      dbBytesAfter,
      vacuumed,
    },
    purgedMessageIds,
    affectedChannelIds,
  };
}

export function getStorageStats(ctx: DatabaseContext, activeWsConnections: number): StorageStats {
  const dbSizeBytes = getDbFileTotalSize(ctx.config.dbPath);

  const attachAgg = ctx.db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(original_size), 0) AS orig_bytes,
              COALESCE(SUM(compressed_size), 0) AS comp_bytes
       FROM attachments`
    )
    .get() as { cnt: number; orig_bytes: number; comp_bytes: number };

  const uniqueAttachAgg = ctx.db
    .prepare(
      `SELECT COUNT(*) AS unique_cnt,
              COALESCE(SUM(comp), 0) AS unique_bytes
       FROM (
         SELECT stored_filename, MIN(compressed_size) AS comp
         FROM attachments
         GROUP BY stored_filename
       )`
    )
    .get() as { unique_cnt: number; unique_bytes: number };

  const reactAgg = ctx.db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(original_size), 0) AS orig_bytes,
              COALESCE(SUM(compressed_size), 0) AS comp_bytes
       FROM custom_reactions`
    )
    .get() as { cnt: number; orig_bytes: number; comp_bytes: number };

  const iconAgg = ctx.db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(original_size), 0) AS orig_bytes,
              COALESCE(SUM(compressed_size), 0) AS comp_bytes
       FROM icons`
    )
    .get() as { cnt: number; orig_bytes: number; comp_bytes: number };

  const msgCount = (ctx.db.prepare('SELECT COUNT(*) AS cnt FROM messages').get() as { cnt: number }).cnt;
  const dmMsgCount = (ctx.db.prepare('SELECT COUNT(*) AS cnt FROM dm_messages').get() as { cnt: number }).cnt;
  const userCount = (
    ctx.db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE COALESCE(is_bot, 0) = 0').get() as { cnt: number }
  ).cnt;
  const srvCount = (ctx.db.prepare('SELECT COUNT(*) AS cnt FROM servers').get() as { cnt: number }).cnt;
  const chCount = (ctx.db.prepare('SELECT COUNT(*) AS cnt FROM channels').get() as { cnt: number }).cnt;

  const uniqueAttachmentFilesCount = Number(uniqueAttachAgg.unique_cnt || 0);
  const uniqueAttachmentDiskBytes = Number(uniqueAttachAgg.unique_bytes || 0);
  const deduplicatedCount = Math.max(0, Number(attachAgg.cnt || 0) - uniqueAttachmentFilesCount);
  const deduplicatedSavedBytes = Math.max(
    0,
    Number(attachAgg.comp_bytes || 0) - uniqueAttachmentDiskBytes
  );

  const totalOrig =
    Number(attachAgg.orig_bytes || 0) +
    Number(reactAgg.orig_bytes || 0) +
    Number(iconAgg.orig_bytes || 0);
  const totalComp =
    uniqueAttachmentDiskBytes +
    Number(reactAgg.comp_bytes || 0) +
    Number(iconAgg.comp_bytes || 0);

  const compStats = calculateCompressionStats(totalOrig, totalComp);

  return {
    dataDir: ctx.config.dataDir,
    dbPath: ctx.config.dbPath,
    attachmentsDir: ctx.config.attachmentsDir,
    dbSizeBytes,
    attachmentsCount: Number(attachAgg.cnt || 0),
    attachmentsOriginalBytes: Number(attachAgg.orig_bytes || 0),
    attachmentsCompressedBytes: uniqueAttachmentDiskBytes,
    uniqueAttachmentFilesCount,
    uniqueAttachmentDiskBytes,
    deduplicatedCount,
    deduplicatedSavedBytes,
    customReactionsCount: Number(reactAgg.cnt || 0),
    customReactionsOriginalBytes: Number(reactAgg.orig_bytes || 0),
    customReactionsCompressedBytes: Number(reactAgg.comp_bytes || 0),
    iconsCount: Number(iconAgg.cnt || 0),
    iconsCompressedBytes: Number(iconAgg.comp_bytes || 0),
    savedBytes: compStats.savedBytes,
    compressionPercent: compStats.savingsPercent,
    totalMessages: Number(msgCount),
    totalDmMessages: Number(dmMsgCount),
    totalUsers: Number(userCount),
    totalServers: Number(srvCount),
    totalChannels: Number(chCount),
    activeWsConnections,
    lastSweepAt: ctx.lastSweepAt,
    totalPurgedMessages: ctx.totalPurgedMessages,
  };
}

// ============================================================================
// Server Bot, Auto-Moderation, Reaction Roles & Warnings
// ============================================================================

function mapServerBotRow(row: Record<string, unknown>): ServerBotConfig {
  let autoMod: BotAutoModConfig = { ...DEFAULT_BOT_AUTOMOD };
  try {
    autoMod = sanitizeAutoModConfig(JSON.parse(String(row.automod_json || '{}')));
  } catch {
    autoMod = { ...DEFAULT_BOT_AUTOMOD };
  }
  let customCommands: BotCustomCommand[] = [];
  try {
    customCommands = sanitizeCustomCommands(JSON.parse(String(row.custom_commands_json || '[]')));
  } catch {
    customCommands = [];
  }
  let commandRoleLocks: Record<string, string[]> = {};
  try {
    commandRoleLocks = sanitizeCommandRoleLocks(
      JSON.parse(String(row.command_role_locks_json || '{}'))
    );
  } catch {
    commandRoleLocks = {};
  }

  return {
    serverId: String(row.server_id),
    enabled: Boolean(Number(row.enabled || 0)),
    botUserId: String(row.bot_user_id),
    name: String(row.name || 'RelayBot'),
    avatarColor: String(row.avatar_color || '#22A7E0'),
    iconId: row.icon_id ? String(row.icon_id) : null,
    prefix: String(row.prefix || '!'),
    welcomeEnabled: Boolean(Number(row.welcome_enabled || 0)),
    welcomeChannelId: row.welcome_channel_id ? String(row.welcome_channel_id) : null,
    welcomeMessage: String(
      row.welcome_message || 'Welcome {user} to **{server}**! You are member #{memberCount}.'
    ),
    autoRoleId: row.auto_role_id ? String(row.auto_role_id) : null,
    modLogChannelId: row.mod_log_channel_id ? String(row.mod_log_channel_id) : null,
    autoMod,
    customCommands,
    commandRoleLocks,
    updatedAt: Number(row.updated_at || Date.now()),
  };
}

export function ensureServerBot(db: DatabaseSync, serverId: string): ServerBotConfig {
  const existing = db
    .prepare('SELECT * FROM server_bots WHERE server_id = ?')
    .get(serverId) as Record<string, unknown> | undefined;
  if (existing) {
    return mapServerBotRow(existing);
  }

  const now = Date.now();
  const botUserId = `bot_${serverId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const botUsername = `relaybot_${serverId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toLowerCase()}`;

  const existingBotUser = db.prepare('SELECT id FROM users WHERE id = ?').get(botUserId) as
    | { id: string }
    | undefined;
  if (!existingBotUser) {
    db.prepare(
      `INSERT INTO users (
        id, username, display_name, email, password_hash, global_role, avatar_color,
        bio, presence_status, custom_status, status, is_bot, created_at
      ) VALUES (?, ?, ?, NULL, '!bot-account-no-login!', 'user', '#22A7E0',
                'Built-in server automation, moderation & reaction roles bot', 'online',
                'Moderating server', 'active', 1, ?)`
    ).run(botUserId, botUsername, 'RelayBot', now);
  }

  db.prepare(
    `INSERT INTO server_bots (
      server_id, enabled, bot_user_id, name, avatar_color, prefix,
      welcome_enabled, welcome_channel_id, welcome_message, auto_role_id,
      mod_log_channel_id, automod_json, custom_commands_json, command_role_locks_json, updated_at
    ) VALUES (?, 0, ?, 'RelayBot', '#22A7E0', '!', 0, NULL, ?, NULL, NULL, ?, '[]', '{}', ?)`
  ).run(
    serverId,
    botUserId,
    'Welcome {user} to **{server}**! You are member #{memberCount}.',
    JSON.stringify(DEFAULT_BOT_AUTOMOD),
    now
  );

  const created = db
    .prepare('SELECT * FROM server_bots WHERE server_id = ?')
    .get(serverId) as Record<string, unknown>;
  return mapServerBotRow(created);
}

export function getServerBotConfig(db: DatabaseSync, serverId: string): ServerBotConfig | null {
  const row = db
    .prepare('SELECT * FROM server_bots WHERE server_id = ?')
    .get(serverId) as Record<string, unknown> | undefined;
  return row ? mapServerBotRow(row) : null;
}

export function updateServerBotConfig(
  db: DatabaseSync,
  serverId: string,
  patch: Partial<{
    enabled: boolean;
    name: string;
    avatarColor: string;
    iconId: string | null;
    prefix: string;
    welcomeEnabled: boolean;
    welcomeChannelId: string | null;
    welcomeMessage: string;
    autoRoleId: string | null;
    modLogChannelId: string | null;
    autoMod: BotAutoModConfig;
    customCommands: BotCustomCommand[];
    commandRoleLocks: Record<string, string[]>;
  }>
): ServerBotConfig {
  const current = ensureServerBot(db, serverId);
  const serverRoleRows = db
    .prepare('SELECT id FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string }>;
  const serverRoleIds = new Set(serverRoleRows.map((r) => String(r.id)));

  const nextEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled;
  const nextName =
    typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 32)
      : current.name;
  const nextAvatarColor =
    typeof patch.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.avatarColor.trim())
      ? patch.avatarColor.trim()
      : current.avatarColor;
  const nextIconId = patch.iconId !== undefined ? patch.iconId : current.iconId;
  const nextPrefix =
    typeof patch.prefix === 'string' &&
    (VALID_BOT_PREFIXES as readonly string[]).includes(patch.prefix.trim())
      ? patch.prefix.trim()
      : current.prefix;
  const nextWelcomeEnabled =
    patch.welcomeEnabled !== undefined ? Boolean(patch.welcomeEnabled) : current.welcomeEnabled;
  const nextWelcomeChannelId =
    patch.welcomeChannelId !== undefined ? patch.welcomeChannelId : current.welcomeChannelId;
  const nextWelcomeMessage =
    typeof patch.welcomeMessage === 'string'
      ? patch.welcomeMessage.trim().slice(0, 800) ||
        'Welcome {user} to **{server}**! You are member #{memberCount}.'
      : current.welcomeMessage;
  const nextAutoRoleId = patch.autoRoleId !== undefined ? patch.autoRoleId : current.autoRoleId;
  const nextModLogChannelId =
    patch.modLogChannelId !== undefined ? patch.modLogChannelId : current.modLogChannelId;
  const nextAutoMod =
    patch.autoMod !== undefined ? sanitizeAutoModConfig(patch.autoMod) : current.autoMod;
  const nextCustomCommands =
    patch.customCommands !== undefined
      ? sanitizeCustomCommands(patch.customCommands, serverRoleIds)
      : current.customCommands;
  const nextCommandRoleLocks =
    patch.commandRoleLocks !== undefined
      ? sanitizeCommandRoleLocks(patch.commandRoleLocks, serverRoleIds)
      : current.commandRoleLocks;
  const now = Date.now();

  db.prepare(
    `UPDATE server_bots
     SET enabled = ?, name = ?, avatar_color = ?, icon_id = ?, prefix = ?,
         welcome_enabled = ?, welcome_channel_id = ?, welcome_message = ?,
         auto_role_id = ?, mod_log_channel_id = ?, automod_json = ?,
         custom_commands_json = ?, command_role_locks_json = ?, updated_at = ?
     WHERE server_id = ?`
  ).run(
    nextEnabled ? 1 : 0,
    nextName,
    nextAvatarColor,
    nextIconId,
    nextPrefix,
    nextWelcomeEnabled ? 1 : 0,
    nextWelcomeChannelId,
    nextWelcomeMessage,
    nextAutoRoleId,
    nextModLogChannelId,
    JSON.stringify(nextAutoMod),
    JSON.stringify(nextCustomCommands),
    JSON.stringify(nextCommandRoleLocks),
    now,
    serverId
  );

  db.prepare(
    'UPDATE users SET display_name = ?, avatar_color = ?, icon_id = ?, custom_status = ? WHERE id = ?'
  ).run(
    nextName,
    nextAvatarColor,
    nextIconId,
    `Prefix ${nextPrefix} · Server Bot`,
    current.botUserId
  );

  return ensureServerBot(db, serverId);
}

export function pruneRoleFromServerBot(
  db: DatabaseSync,
  serverId: string,
  deletedRoleId: string
): void {
  const existing = getServerBotConfig(db, serverId);
  if (!existing) return;

  let changed = false;
  const nextLocks: Record<string, string[]> = {};
  for (const [cmd, roleIds] of Object.entries(existing.commandRoleLocks || {})) {
    const filtered = roleIds.filter((id) => id !== deletedRoleId);
    if (filtered.length !== roleIds.length) {
      changed = true;
    }
    if (filtered.length > 0) {
      nextLocks[cmd] = filtered;
    }
  }

  const nextCustomCommands = existing.customCommands.map((cmd) => {
    const reqRoles = cmd.requiredRoleIds || [];
    const filtered = reqRoles.filter((id) => id !== deletedRoleId);
    if (filtered.length !== reqRoles.length) {
      changed = true;
      return {
        ...cmd,
        requiredRoleIds: filtered.length > 0 ? filtered : undefined,
      };
    }
    return cmd;
  });

  if (changed) {
    db.prepare(
      `UPDATE server_bots
       SET custom_commands_json = ?, command_role_locks_json = ?, updated_at = ?
       WHERE server_id = ?`
    ).run(
      JSON.stringify(nextCustomCommands),
      JSON.stringify(nextLocks),
      Date.now(),
      serverId
    );
  }
}

export function getReactionRolePanels(db: DatabaseSync, serverId: string): ReactionRolePanel[] {
  const panels = db
    .prepare(
      `SELECT brr.*, c.name AS channel_name
       FROM bot_reaction_roles brr
       INNER JOIN channels c ON c.id = brr.channel_id
       WHERE brr.server_id = ?
       ORDER BY brr.created_at DESC`
    )
    .all(serverId) as Record<string, unknown>[];

  const itemsStmt = db.prepare(
    `SELECT brri.*, sr.name AS role_name, sr.color AS role_color
     FROM bot_reaction_role_items brri
     INNER JOIN server_roles sr ON sr.id = brri.role_id
     WHERE brri.panel_id = ?
     ORDER BY brri.rowid ASC`
  );

  return panels.map((p) => {
    const panelId = String(p.id);
    const items = itemsStmt.all(panelId) as Record<string, unknown>[];
    return {
      id: panelId,
      serverId: String(p.server_id),
      channelId: String(p.channel_id),
      channelName: String(p.channel_name || 'channel'),
      messageId: String(p.message_id),
      title: String(p.title),
      description: String(p.description || ''),
      mode: (String(p.mode) === 'single' ? 'single' : 'multiple') as ReactionRoleMode,
      items: items.map((it) => ({
        id: String(it.id),
        panelId,
        emoji: String(it.emoji),
        roleId: String(it.role_id),
        roleName: String(it.role_name),
        roleColor: String(it.role_color || '#94A3B8'),
        label: String(it.label || ''),
      })),
      createdAt: Number(p.created_at),
    };
  });
}

export function getReactionRolePanelByMessage(
  db: DatabaseSync,
  messageId: string
): ReactionRolePanel | null {
  const p = db
    .prepare(
      `SELECT brr.*, c.name AS channel_name
       FROM bot_reaction_roles brr
       INNER JOIN channels c ON c.id = brr.channel_id
       WHERE brr.message_id = ?`
    )
    .get(messageId) as Record<string, unknown> | undefined;
  if (!p) return null;

  const panelId = String(p.id);
  const items = db
    .prepare(
      `SELECT brri.*, sr.name AS role_name, sr.color AS role_color
       FROM bot_reaction_role_items brri
       INNER JOIN server_roles sr ON sr.id = brri.role_id
       WHERE brri.panel_id = ?
       ORDER BY brri.rowid ASC`
    )
    .all(panelId) as Record<string, unknown>[];

  return {
    id: panelId,
    serverId: String(p.server_id),
    channelId: String(p.channel_id),
    channelName: String(p.channel_name || 'channel'),
    messageId: String(p.message_id),
    title: String(p.title),
    description: String(p.description || ''),
    mode: (String(p.mode) === 'single' ? 'single' : 'multiple') as ReactionRoleMode,
    items: items.map((it) => ({
      id: String(it.id),
      panelId,
      emoji: String(it.emoji),
      roleId: String(it.role_id),
      roleName: String(it.role_name),
      roleColor: String(it.role_color || '#94A3B8'),
      label: String(it.label || ''),
    })),
    createdAt: Number(p.created_at),
  };
}

export function getServerWarnings(
  db: DatabaseSync,
  serverId: string,
  userId?: string
): BotWarningEntry[] {
  const rows = (
    userId
      ? db
          .prepare(
            `SELECT bw.*, u.username, u.display_name, m.display_name AS moderator_display_name
             FROM bot_warnings bw
             INNER JOIN users u ON u.id = bw.user_id
             INNER JOIN users m ON m.id = bw.moderator_id
             WHERE bw.server_id = ? AND bw.user_id = ?
             ORDER BY bw.created_at DESC
             LIMIT 100`
          )
          .all(serverId, userId)
      : db
          .prepare(
            `SELECT bw.*, u.username, u.display_name, m.display_name AS moderator_display_name
             FROM bot_warnings bw
             INNER JOIN users u ON u.id = bw.user_id
             INNER JOIN users m ON m.id = bw.moderator_id
             WHERE bw.server_id = ?
             ORDER BY bw.created_at DESC
             LIMIT 100`
          )
          .all(serverId)
  ) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    serverId: String(r.server_id),
    userId: String(r.user_id),
    username: String(r.username),
    displayName: String(r.display_name),
    moderatorId: String(r.moderator_id),
    moderatorDisplayName: String(r.moderator_display_name || 'RelayBot'),
    reason: String(r.reason),
    source: (String(r.source) === 'automod'
      ? 'automod'
      : String(r.source) === 'command'
        ? 'command'
        : 'manual') as 'command' | 'automod' | 'manual',
    createdAt: Number(r.created_at),
  }));
}

export function addServerWarning(
  db: DatabaseSync,
  input: {
    serverId: string;
    userId: string;
    moderatorId: string;
    reason: string;
    source: 'command' | 'automod' | 'manual';
  }
): { id: string; warningCount: number } {
  const id = `warn_${crypto.randomUUID().slice(0, 12)}`;
  db.prepare(
    `INSERT INTO bot_warnings (id, server_id, user_id, moderator_id, reason, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.serverId,
    input.userId,
    input.moderatorId,
    input.reason.trim().slice(0, 300) || 'No reason provided',
    input.source,
    Date.now()
  );
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM bot_warnings WHERE server_id = ? AND user_id = ?')
    .get(input.serverId, input.userId) as { cnt: number };
  return { id, warningCount: Number(countRow?.cnt || 1) };
}

export function clearUserWarnings(db: DatabaseSync, serverId: string, userId: string): number {
  const res = db
    .prepare('DELETE FROM bot_warnings WHERE server_id = ? AND user_id = ?')
    .run(serverId, userId);
  return Number(res.changes || 0);
}

/**
 * Retrieves all role IDs held by a member in a server (primary server_members.role_id + extra server_member_roles).
 */
export function getMemberAllRoleIds(db: DatabaseSync, serverId: string, userId: string): string[] {
  const set = new Set<string>();
  const primary = db
    .prepare('SELECT role_id FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(serverId, userId) as { role_id: string | null } | undefined;
  if (primary?.role_id) set.add(String(primary.role_id));

  const extras = db
    .prepare('SELECT role_id FROM server_member_roles WHERE server_id = ? AND user_id = ?')
    .all(serverId, userId) as Array<{ role_id: string }>;
  for (const row of extras) {
    set.add(String(row.role_id));
  }
  return Array.from(set);
}

/**
 * Syncs a member's reaction roles into server_member_roles and promotes/adjusts server_members.role_id
 * to their highest-position role without ever stripping privileged staff roles.
 */
export function syncMemberReactionRoles(
  db: DatabaseSync,
  serverId: string,
  userId: string,
  nextRoleIds: string[]
): void {
  const now = Date.now();
  const validRoleRows = db
    .prepare('SELECT id, name, position, permissions_json FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{
    id: string;
    name: string;
    position: number;
    permissions_json: string;
  }>;
  const roleById = new Map(validRoleRows.map((r) => [String(r.id), r]));
  const cleanIds = nextRoleIds.filter((id) => roleById.has(id));

  // Preserve member's existing primary role so reaction roles never demote staff or overwrite admin-assigned roles
  const existingMem = db
    .prepare('SELECT role_id FROM server_members WHERE server_id = ? AND user_id = ?')
    .get(serverId, userId) as { role_id: string | null } | undefined;
  const existingPrimary = existingMem?.role_id ? roleById.get(String(existingMem.role_id)) : undefined;
  let existingIsStaff = false;
  if (existingPrimary) {
    const perms = parseStoredPermissions(existingPrimary.permissions_json);
    existingIsStaff = Boolean(
      perms.manageServer || perms.manageRoles || perms.kickMembers || perms.timeoutMembers
    );
    if (existingIsStaff && !cleanIds.includes(existingPrimary.id)) {
      cleanIds.push(existingPrimary.id);
    }
  }

  // Keep existing primary role whenever it is staff or still assigned; otherwise pick highest-position remaining role
  let bestPrimaryId: string | null = null;
  if (existingPrimary && (existingIsStaff || cleanIds.includes(existingPrimary.id))) {
    bestPrimaryId = String(existingPrimary.id);
  } else {
    let bestPos = -Infinity;
    for (const rid of cleanIds) {
      const r = roleById.get(rid)!;
      const pos = Number(r.position || 0);
      if (pos > bestPos) {
        bestPos = pos;
        bestPrimaryId = rid;
      }
    }
  }
  if (!bestPrimaryId) {
    const fallbackMember = validRoleRows.find((r) => r.name.toLowerCase() === 'member');
    bestPrimaryId = fallbackMember ? String(fallbackMember.id) : null;
  }

  db.prepare('DELETE FROM server_member_roles WHERE server_id = ? AND user_id = ?').run(
    serverId,
    userId
  );
  const insertExtra = db.prepare(
    'INSERT OR IGNORE INTO server_member_roles (server_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, ?)'
  );
  for (const rid of cleanIds) {
    insertExtra.run(serverId, userId, rid, now);
  }
  db.prepare('UPDATE server_members SET role_id = ? WHERE server_id = ? AND user_id = ?').run(
    bestPrimaryId,
    serverId,
    userId
  );
}

/**
 * Sets the complete set of roles assigned to a server member (including the server bot).
 * Stores all roles in server_member_roles and sets server_members.role_id to the highest-position role.
 */
export function setMemberRoles(
  db: DatabaseSync,
  serverId: string,
  userId: string,
  roleIds: string[]
): { primaryRoleId: string | null; assignedRoleIds: string[] } {
  const now = Date.now();
  const validRows = db
    .prepare('SELECT id, position FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; position: number }>;
  const posById = new Map(validRows.map((r) => [String(r.id), Number(r.position || 0)]));
  const cleanIds = Array.from(new Set(roleIds.filter((id) => posById.has(id))));

  let primaryRoleId: string | null = null;
  let bestPos = -Infinity;
  for (const rid of cleanIds) {
    const pos = posById.get(rid) ?? 0;
    if (pos > bestPos) {
      bestPos = pos;
      primaryRoleId = rid;
    }
  }

  db.prepare('DELETE FROM server_member_roles WHERE server_id = ? AND user_id = ?').run(
    serverId,
    userId
  );
  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO server_member_roles (server_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, ?)'
  );
  for (const rid of cleanIds) {
    insertStmt.run(serverId, userId, rid, now);
  }

  // Update server_members primary role_id if the user has a membership row (bots may only be in server_member_roles)
  db.prepare('UPDATE server_members SET role_id = ? WHERE server_id = ? AND user_id = ?').run(
    primaryRoleId,
    serverId,
    userId
  );

  return { primaryRoleId, assignedRoleIds: cleanIds };
}

/**
 * Recomputes every member's primary role_id inside a server based on the highest-position
 * role they hold in server_member_roles (falling back to their existing role_id if valid).
 * Ensures higher roles immediately govern name color priority and primary badge display.
 */
export function recomputePrimaryRolesForServer(db: DatabaseSync, serverId: string): void {
  const rolePosRows = db
    .prepare('SELECT id, position FROM server_roles WHERE server_id = ?')
    .all(serverId) as Array<{ id: string; position: number }>;
  const posById = new Map(rolePosRows.map((r) => [String(r.id), Number(r.position || 0)]));

  const memberRows = db
    .prepare('SELECT user_id, role_id FROM server_members WHERE server_id = ?')
    .all(serverId) as Array<{ user_id: string; role_id: string | null }>;

  const assignedRows = db
    .prepare('SELECT user_id, role_id FROM server_member_roles WHERE server_id = ?')
    .all(serverId) as Array<{ user_id: string; role_id: string }>;

  const rolesByUser = new Map<string, Set<string>>();
  for (const row of assignedRows) {
    const uid = String(row.user_id);
    const set = rolesByUser.get(uid) || new Set<string>();
    if (posById.has(String(row.role_id))) {
      set.add(String(row.role_id));
    }
    rolesByUser.set(uid, set);
  }

  const updateStmt = db.prepare(
    'UPDATE server_members SET role_id = ? WHERE server_id = ? AND user_id = ?'
  );

  for (const member of memberRows) {
    const uid = String(member.user_id);
    const set = rolesByUser.get(uid) || new Set<string>();
    if (member.role_id && posById.has(String(member.role_id))) {
      set.add(String(member.role_id));
    }
    let bestRoleId: string | null = null;
    let bestPos = -Infinity;
    for (const rid of set) {
      const pos = posById.get(rid) ?? -Infinity;
      if (pos > bestPos) {
        bestPos = pos;
        bestRoleId = rid;
      }
    }
    updateStmt.run(bestRoleId, serverId, uid);
  }
}

/**
 * Applies new descending position values to server_roles and refreshes every member's
 * primary display role so higher roles automatically take color and hierarchy priority.
 */
export function reorderServerRoles(
  db: DatabaseSync,
  serverId: string,
  rankedRoles: ReadonlyArray<{ id: string; position: number }>
): void {
  const updatePos = db.prepare(
    'UPDATE server_roles SET position = ? WHERE id = ? AND server_id = ?'
  );
  for (const entry of rankedRoles) {
    updatePos.run(entry.position, entry.id, serverId);
  }
  recomputePrimaryRolesForServer(db, serverId);
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Revokes all sessions for a user EXCEPT `keepToken`, storing a short-lived notice per
 * revoked token hash so other devices/desktop windows receive a clear re-auth prompt
 * instead of silent decryption errors after a password/E2EE key rotation.
 */
export function revokeOtherSessionsOnPasswordChange(
  db: DatabaseSync,
  userId: string,
  keepToken: string,
  username: string,
  reason: string
): string[] {
  const now = Date.now();
  db.prepare('DELETE FROM revoked_session_notices WHERE expires_at <= ?').run(now);

  const otherRows = db
    .prepare('SELECT token FROM sessions WHERE user_id = ? AND token != ?')
    .all(userId, keepToken) as Array<{ token: string }>;

  const revokedTokens = otherRows.map((r) => String(r.token));
  if (revokedTokens.length === 0) return [];

  const expiresAt = now + 1000 * 60 * 60 * 24 * 7; // Keep notice 7 days for dormant laptops/desktops
  const insertNotice = db.prepare(
    `INSERT OR REPLACE INTO revoked_session_notices (token_hash, code, reason, username, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const tok of revokedTokens) {
    insertNotice.run(hashSessionToken(tok), 'PASSWORD_CHANGED', reason, username, expiresAt);
  }

  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, keepToken);
  return revokedTokens;
}

export function lookupRevokedSessionNotice(
  db: DatabaseSync,
  token: string
): { code: string; reason: string; username: string | null } | null {
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT code, reason, username, expires_at
       FROM revoked_session_notices
       WHERE token_hash = ?`
    )
    .get(hashSessionToken(token)) as
    | { code: string; reason: string; username: string | null; expires_at: number }
    | undefined;
  if (!row) return null;
  if (Number(row.expires_at) <= now) {
    db.prepare('DELETE FROM revoked_session_notices WHERE token_hash = ?').run(hashSessionToken(token));
    return null;
  }
  return {
    code: String(row.code),
    reason: String(row.reason),
    username: row.username ? String(row.username) : null,
  };
}

export function upsertReadState(
  db: DatabaseSync,
  userId: string,
  scope: 'channel' | 'dm',
  targetId: string,
  lastReadMessageId: string | null,
  lastReadAt: number
): { lastReadMessageId: string | null; lastReadAt: number } {
  const safeAt = Number.isFinite(lastReadAt) && lastReadAt > 0 ? Math.floor(lastReadAt) : Date.now();
  const now = Date.now();
  const existing = db
    .prepare(
      `SELECT last_read_message_id, last_read_at
       FROM read_states
       WHERE user_id = ? AND scope = ? AND target_id = ?`
    )
    .get(userId, scope, targetId) as { last_read_message_id: string | null; last_read_at: number } | undefined;

  // Never move the read cursor backwards unless explicitly higher
  const finalAt = existing ? Math.max(Number(existing.last_read_at || 0), safeAt) : safeAt;
  const finalMsgId =
    existing && Number(existing.last_read_at || 0) > safeAt
      ? existing.last_read_message_id
      : lastReadMessageId || existing?.last_read_message_id || null;

  db.prepare(
    `INSERT INTO read_states (user_id, scope, target_id, last_read_message_id, last_read_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, scope, target_id) DO UPDATE SET
       last_read_message_id = excluded.last_read_message_id,
       last_read_at = excluded.last_read_at,
       updated_at = excluded.updated_at`
  ).run(userId, scope, targetId, finalMsgId, finalAt, now);

  return { lastReadMessageId: finalMsgId, lastReadAt: finalAt };
}

export function getReadStateSnapshotForUser(db: DatabaseSync, userId: string): ReadStateSnapshot {
  const ownRows = db
    .prepare(
      `SELECT scope, target_id, last_read_message_id, last_read_at
       FROM read_states
       WHERE user_id = ?`
    )
    .all(userId) as Array<{
    scope: string;
    target_id: string;
    last_read_message_id: string | null;
    last_read_at: number;
  }>;

  const channels: ReadStateSnapshot['channels'] = {};
  const dms: ReadStateSnapshot['dms'] = {};

  for (const r of ownRows) {
    const entry = {
      lastReadMessageId: r.last_read_message_id ? String(r.last_read_message_id) : null,
      lastReadAt: Number(r.last_read_at || 0),
    };
    if (r.scope === 'channel') {
      channels[String(r.target_id)] = entry;
    } else if (r.scope === 'dm') {
      dms[String(r.target_id)] = entry;
    }
  }

  const dmPartnerReads: ReadStateSnapshot['dmPartnerReads'] = {};
  const partnerRows = db
    .prepare(
      `SELECT t.id AS thread_id,
              CASE WHEN t.user_a_id = ? THEN t.user_b_id ELSE t.user_a_id END AS other_id,
              COALESCE(u.dm_read_receipts, 1) AS other_enabled,
              rs.last_read_message_id,
              rs.last_read_at
       FROM dm_threads t
       INNER JOIN users u ON u.id = (CASE WHEN t.user_a_id = ? THEN t.user_b_id ELSE t.user_a_id END)
       LEFT JOIN read_states rs ON rs.user_id = u.id AND rs.scope = 'dm' AND rs.target_id = t.id
       WHERE t.user_a_id = ? OR t.user_b_id = ?`
    )
    .all(userId, userId, userId, userId) as Array<{
    thread_id: string;
    other_enabled: number;
    last_read_message_id: string | null;
    last_read_at: number | null;
  }>;

  for (const pr of partnerRows) {
    const enabled = Boolean(Number(pr.other_enabled));
    dmPartnerReads[String(pr.thread_id)] = {
      enabled,
      lastReadMessageId: enabled && pr.last_read_message_id ? String(pr.last_read_message_id) : null,
      lastReadAt: enabled && pr.last_read_at ? Number(pr.last_read_at) : 0,
    };
  }

  return { channels, dms, dmPartnerReads };
}




