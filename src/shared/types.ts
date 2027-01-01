export type GlobalRole = 'admin' | 'user_plus' | 'user';

export interface ServerPermissions {
  // General & Server Management
  administrator: boolean;
  viewChannels: boolean;
  manageServer: boolean;
  manageRoles: boolean;
  manageChannels: boolean;
  viewAuditLog: boolean;
  createInvites: boolean;
  manageBot: boolean;
  manageCustomReactions: boolean;
  // Membership & Moderation
  kickMembers: boolean;
  banMembers: boolean;
  timeoutMembers: boolean;
  deleteMessages: boolean;
  manageThreads: boolean;
  // Text, Forums & Polls
  sendMessages: boolean;
  sendMessagesInThreads: boolean;
  createForumThreads: boolean;
  uploadAttachments: boolean;
  embedLinks: boolean;
  addReactions: boolean;
  useExternalReactions: boolean;
  createPolls: boolean;
  pinMessages: boolean;
  mentionEveryone: boolean;
  readMessageHistory: boolean;
  // Voice & Streaming
  connectVoice: boolean;
  speakVoice: boolean;
  shareScreen: boolean;
  muteMembers: boolean;
  deafenMembers: boolean;
  moveMembers: boolean;
}

export const DEFAULT_MEMBER_PERMISSIONS: ServerPermissions = {
  administrator: false,
  viewChannels: true,
  manageServer: false,
  manageRoles: false,
  manageChannels: false,
  viewAuditLog: false,
  createInvites: true,
  manageBot: false,
  manageCustomReactions: false,
  kickMembers: false,
  banMembers: false,
  timeoutMembers: false,
  deleteMessages: false,
  manageThreads: false,
  sendMessages: true,
  sendMessagesInThreads: true,
  createForumThreads: true,
  uploadAttachments: true,
  embedLinks: true,
  addReactions: true,
  useExternalReactions: true,
  createPolls: true,
  pinMessages: false,
  mentionEveryone: false,
  readMessageHistory: true,
  connectVoice: true,
  speakVoice: true,
  shareScreen: true,
  muteMembers: false,
  deafenMembers: false,
  moveMembers: false,
};

export const FULL_ADMIN_PERMISSIONS: ServerPermissions = {
  administrator: true,
  viewChannels: true,
  manageServer: true,
  manageRoles: true,
  manageChannels: true,
  viewAuditLog: true,
  createInvites: true,
  manageBot: true,
  manageCustomReactions: true,
  kickMembers: true,
  banMembers: true,
  timeoutMembers: true,
  deleteMessages: true,
  manageThreads: true,
  sendMessages: true,
  sendMessagesInThreads: true,
  createForumThreads: true,
  uploadAttachments: true,
  embedLinks: true,
  addReactions: true,
  useExternalReactions: true,
  createPolls: true,
  pinMessages: true,
  mentionEveryone: true,
  readMessageHistory: true,
  connectVoice: true,
  speakVoice: true,
  shareScreen: true,
  muteMembers: true,
  deafenMembers: true,
  moveMembers: true,
};

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  globalRole: GlobalRole;
  avatarColor: string;
  iconId: string | null;
  bannerId?: string | null;
  bannerColor?: string | null;
  profileFont?: string;
  dmReadReceipts?: boolean;
  serverOrder?: string[];
  bio: string;
  presenceStatus: PresenceStatus;
  customStatus: string;
  status: 'active' | 'suspended';
  publicKeyJwk: string | null;
  keyFingerprint: string | null;
  createdAt: number;
  online?: boolean;
  isBot?: boolean;
}

export interface PublicUserProfile {
  id: string;
  username: string;
  displayName: string;
  globalRole: GlobalRole;
  avatarColor: string;
  iconId: string | null;
  bannerId?: string | null;
  bannerColor?: string | null;
  profileFont?: string;
  bio: string;
  presenceStatus: PresenceStatus;
  customStatus: string;
  online: boolean;
  isBot?: boolean;
  keyFingerprint: string | null;
  createdAt: number;
  serverRole: {
    serverId: string;
    serverName: string;
    roleId: string | null;
    roleName: string | null;
    roleColor: string | null;
    roleIconId: string | null;
    extraRoles?: MemberRoleBadge[];
    isOwner: boolean;
    joinedAt: number;
    timedOutUntil: number | null;
  } | null;
  sharedServers: Array<{
    id: string;
    name: string;
    iconText: string;
    iconId: string | null;
  }>;
}

export interface ServerRole {
  id: string;
  serverId: string;
  name: string;
  color: string;
  iconId: string | null;
  position: number;
  permissions: ServerPermissions;
}

export interface MemberRoleBadge {
  id: string;
  name: string;
  color: string;
  iconId: string | null;
}

export interface ServerMember {
  userId: string;
  username: string;
  displayName: string;
  globalRole: GlobalRole;
  avatarColor: string;
  iconId: string | null;
  bannerId?: string | null;
  bannerColor?: string | null;
  profileFont?: string;
  roleId: string | null;
  roleName: string | null;
  roleColor: string | null;
  roleIconId: string | null;
  extraRoles?: MemberRoleBadge[];
  timedOutUntil: number | null;
  presenceStatus: PresenceStatus;
  customStatus: string;
  joinedAt: number;
  online: boolean;
  isBot?: boolean;
  keyFingerprint: string | null;
}

export type ChannelType = 'text' | 'voice' | 'forum';

export interface ChannelCategory {
  id: string;
  serverId: string;
  name: string;
  position: number;
  isPrivate: boolean;
  roleOverrides: ChannelRoleOverride[];
  createdAt: number;
}

export interface ServerBanEntry {
  serverId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  iconId: string | null;
  bannedBy: string;
  bannedByName: string;
  reason: string;
  createdAt: number;
}

export interface DmAllowlistEntry {
  userAId: string;
  userAUsername: string;
  userADisplayName: string;
  userBId: string;
  userBUsername: string;
  userBDisplayName: string;
  createdAt: number;
}

export interface ChannelRoleOverride {
  roleId: string;
  allowView?: boolean | null;
  allowSend?: boolean | null;
}

export interface ChannelItem {
  id: string;
  serverId: string;
  categoryId: string | null;
  name: string;
  type: ChannelType;
  topic: string;
  position: number;
  autoDeleteMinutes: number | null;
  isPrivate: boolean;
  roleOverrides: ChannelRoleOverride[];
  createdAt: number;
}

export interface ServerInvite {
  id: string;
  serverId: string;
  code: string;
  createdBy: string;
  createdByName: string;
  maxUses: number | null;
  uses: number;
  expiresAt: number | null;
  createdAt: number;
}

export interface VoiceParticipant {
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  iconId: string | null;
  serverId: string;
  channelId: string;
  muted: boolean;
  serverMuted?: boolean;
  deafened: boolean;
  speaking: boolean;
  screenSharing?: boolean;
  screenQuality?: '720p30' | '1080p30' | null;
  joinedAt: number;
}

export type MessageLayoutMode = 'classic' | 'glass' | 'compact';

export type BackgroundMediaKind = 'image' | 'video';

export interface ServerThemeColors {
  presetId?: string | null;
  bgMain: string;
  bgSidebar: string;
  bgRail: string;
  bgSurface: string;
  bgElevated: string;
  accent: string;
  accentHover: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  isLight?: boolean;
}

export interface ServerThemeConfig {
  enabled: boolean;
  colors: ServerThemeColors | null;
  backgroundId: string | null;
  backgroundMimeType: string | null;
  backgroundDim: number;
  backgroundBlur: number;
  panelOpacity: number;
}

export interface ServerSummary {
  id: string;
  name: string;
  iconText: string;
  iconId: string | null;
  description: string;
  ownerId: string;
  autoDeleteMinutes: number | null;
  inviteCode: string;
  createdAt: number;
  categories: ChannelCategory[];
  channels: ChannelItem[];
  roles: ServerRole[];
  memberCount: number;
  roomKeyWrapped?: string | null;
  themeConfig?: ServerThemeConfig | null;
}

export interface InvitePreview {
  code: string;
  serverName: string;
  serverIconText: string;
  serverIconId: string | null;
  serverDescription: string;
  memberCount: number;
  isPermanent: boolean;
  usable: boolean;
  reason: string | null;
  expiresAt: number | null;
  maxUses: number | null;
  uses: number;
  alreadyMember: boolean;
  serverId: string | null;
}

export interface AttachmentMeta {
  id: string;
  channelId: string | null;
  dmThreadId?: string | null;
  forumThreadId?: string | null;
  messageId: string | null;
  uploaderId: string;
  originalName: string;
  mimeType: string;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  sha256: string;
  createdAt: number;
  deduplicated?: boolean;
  uncompressed?: boolean;
}

export interface ChannelMediaItem {
  id: string;
  originalName: string;
  mimeType: string;
  originalSize: number;
  compressedSize: number;
  uploaderId: string;
  uploaderUsername: string;
  uploaderDisplayName: string;
  uploaderAvatarColor: string;
  uploaderIconId: string | null;
  createdAt: number;
  threadId: string | null;
  threadTitle: string | null;
}

export interface CustomReaction {
  id: string;
  serverId: string | null;
  name: string;
  uploaderId: string;
  mimeType: string;
  mediaKind: 'image' | 'gif' | 'video';
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  createdAt: number;
}

export interface ReactionGroup {
  emoji: string; // Unicode emoji OR "custom:<customReactionId>"
  count: number;
  userIds: string[];
  usernames: string[];
}

export interface EncryptedMessage {
  id: string;
  channelId: string;
  serverId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  authorIconId: string | null;
  authorProfileFont?: string | null;
  authorRoleName: string | null;
  authorRoleColor: string | null;
  authorRoleIconId: string | null;
  authorGlobalRole: GlobalRole;
  authorIsBot?: boolean;
  ciphertext: string;
  iv: string;
  algorithm: string;
  keyFingerprint: string;
  pinned: boolean;
  replyToMessageId: string | null;
  editedAt: number | null;
  editCount?: number;
  attachments: AttachmentMeta[];
  reactions: ReactionGroup[];
  createdAt: number;
  expiresAt: number | null;
}

export interface MessageEditRevision {
  id: string;
  messageId: string;
  scope?: 'channel' | 'dm';
  versionNumber: number;
  ciphertext: string;
  iv: string;
  algorithm: string;
  keyFingerprint: string;
  editedAt: number;
}

export interface ForumThreadSummary {
  id: string;
  channelId: string;
  serverId: string;
  title: string;
  tags: string[];
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  authorIconId: string | null;
  authorRoleName: string | null;
  authorRoleColor: string | null;
  authorRoleIconId: string | null;
  authorGlobalRole: GlobalRole;
  pinned: boolean;
  locked: boolean;
  solved: boolean;
  replyCount: number;
  reactionCount: number;
  starterCiphertext: string | null;
  starterIv: string | null;
  coverAttachmentId: string | null;
  coverMimeType: string | null;
  createdAt: number;
  lastActivityAt: number;
}

export interface ChannelPoll {
  id: string;
  channelId: string;
  serverId: string;
  authorId: string;
  authorDisplayName: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
  closed: boolean;
  expiresAt: number | null;
  votes: Record<number, string[]>;
  totalVotes: number;
  createdAt: number;
}

export interface EncryptedForumPost {
  id: string;
  threadId: string;
  channelId: string;
  serverId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  authorIconId: string | null;
  authorRoleName: string | null;
  authorRoleColor: string | null;
  authorRoleIconId: string | null;
  authorGlobalRole: GlobalRole;
  ciphertext: string;
  iv: string;
  algorithm: string;
  keyFingerprint: string;
  isStarter: boolean;
  attachments: AttachmentMeta[];
  reactions: ReactionGroup[];
  createdAt: number;
}

export interface DmThreadSummary {
  id: string;
  title?: string;
  autoDeleteMinutes: number | null;
  otherUser: UserProfile;
  roomKeyWrapped: string;
  keySecret: string;
  keyFingerprint: string;
  lastMessageAt: number;
  messageCount: number;
  createdAt: number;
}

export interface EncryptedDmMessage {
  id: string;
  threadId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  authorIconId: string | null;
  authorProfileFont?: string | null;
  authorGlobalRole: GlobalRole;
  ciphertext: string;
  iv: string;
  algorithm: string;
  keyFingerprint: string;
  replyToMessageId: string | null;
  editedAt: number | null;
  editCount?: number;
  attachments: AttachmentMeta[];
  reactions: ReactionGroup[];
  createdAt: number;
  expiresAt?: number | null;
}

export interface ReadStateEntry {
  lastReadMessageId: string | null;
  lastReadAt: number;
}

export interface DmPartnerReadState {
  lastReadMessageId: string | null;
  lastReadAt: number;
  enabled: boolean;
}

export interface ReadStateSnapshot {
  channels: Record<string, ReadStateEntry>;
  dms: Record<string, ReadStateEntry>;
  dmPartnerReads: Record<string, DmPartnerReadState>;
}

export interface AuditLogEntry {
  id: string;
  serverId: string;
  actorId: string;
  actorDisplayName: string;
  action: string;
  details: string;
  createdAt: number;
}

export interface RetentionOverride {
  id: string;
  scope: 'server' | 'channel';
  targetId: string;
  targetName: string;
  serverName?: string;
  autoDeleteMinutes: number | null;
}

export interface NasRuntimeConfig {
  dataDir: string;
  dbPath: string;
  attachmentsDir: string;
  bandwidthLimitKbps: number;
  perConnectionLimitKbps: number;
  memoryLimitMb: number;
  globalAutoDeleteMinutes: number | null;
  cloudflareTunnelUrl: string;
  hostPort: number;
  truenasDatasetPath: string;
  turnEnabled: boolean;
  turnUrls: string;
  turnUsername: string;
  turnCredential: string;
  turnRealm: string;
  dmRestricted?: boolean;
  githubRepo?: string;
  autoUpdateWatchtower?: boolean;
}

export interface MemoryUsageInfo {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  limitMb: number;
  usagePercent: number;
  status: 'unlimited' | 'ok' | 'pressure' | 'critical';
  recommendedStreamHighWaterMark: number;
  clientMediaCacheMaxMb: number;
}

export interface VoiceIceConfig {
  iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
  turnEnabled: boolean;
}

export interface StorageStats {
  dataDir: string;
  dbPath: string;
  attachmentsDir: string;
  dbSizeBytes: number;
  attachmentsCount: number;
  attachmentsOriginalBytes: number;
  attachmentsCompressedBytes: number;
  uniqueAttachmentFilesCount: number;
  uniqueAttachmentDiskBytes: number;
  deduplicatedCount: number;
  deduplicatedSavedBytes: number;
  customReactionsCount: number;
  customReactionsOriginalBytes: number;
  customReactionsCompressedBytes: number;
  iconsCount: number;
  iconsCompressedBytes: number;
  savedBytes: number;
  compressionPercent: number;
  totalMessages: number;
  totalDmMessages: number;
  totalUsers: number;
  totalServers: number;
  totalChannels: number;
  activeWsConnections: number;
  lastSweepAt: number | null;
  totalPurgedMessages: number;
}

export interface CleanupPreview {
  orphanedAttachmentsCount: number;
  orphanedAttachmentsBytes: number;
  strayDiskFilesCount: number;
  strayDiskFilesBytes: number;
  oldAttachmentsCount: number;
  oldAttachmentsBytes: number;
  oldAttachmentsDays: number;
  unusedCustomReactionsCount: number;
  unusedCustomReactionsBytes: number;
  expiredSessionsCount: number;
  dbSizeBytes: number;
  totalReclaimableBytes: number;
}

export interface CleanupRunResult {
  deletedOrphanAttachments: number;
  deletedStrayDiskFiles: number;
  deletedOldAttachments: number;
  deletedUnusedReactions: number;
  deletedExpiredSessions: number;
  purgedExpiredMessages: number;
  reclaimedDiskBytes: number;
  dbBytesBefore: number;
  dbBytesAfter: number;
  vacuumed: boolean;
}

// ============================================================================
// Server Bot, Auto-Moderation, Reaction Roles & Warnings
// ============================================================================

export type BotAutoModAction = 'delete' | 'warn' | 'timeout';

export interface BotAutoModConfig {
  enabled: boolean;
  blockedWords: string[];
  blockLinks: boolean;
  maxMentions: number;
  capsFilterEnabled: boolean;
  capsThresholdPercent: number;
  spamEnabled: boolean;
  spamMaxMessages: number;
  spamWindowSeconds: number;
  action: BotAutoModAction;
  timeoutMinutes: number;
  warnThresholdForTimeout: number;
}

export interface BotCustomCommand {
  id: string;
  trigger: string;
  response: string;
  description: string;
  requiredRoleIds?: string[];
}

export interface ServerBotConfig {
  serverId: string;
  enabled: boolean;
  botUserId: string;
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
  updatedAt: number;
}

export type ReactionRoleMode = 'multiple' | 'single';

export interface ReactionRoleMappingItem {
  id: string;
  panelId: string;
  emoji: string;
  roleId: string;
  roleName: string;
  roleColor: string;
  label: string;
}

export interface ReactionRolePanel {
  id: string;
  serverId: string;
  channelId: string;
  channelName: string;
  messageId: string;
  title: string;
  description: string;
  mode: ReactionRoleMode;
  items: ReactionRoleMappingItem[];
  createdAt: number;
}

export interface BotWarningEntry {
  id: string;
  serverId: string;
  userId: string;
  username: string;
  displayName: string;
  moderatorId: string;
  moderatorDisplayName: string;
  reason: string;
  source: 'command' | 'automod' | 'manual';
  createdAt: number;
}

export interface ReactionRoleToggleResult {
  action: 'added' | 'removed';
  roleId: string;
  roleName: string;
  roleColor: string;
}

