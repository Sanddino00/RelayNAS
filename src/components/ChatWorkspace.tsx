import React, { useEffect, useRef, useState } from 'react';
import {
  Hash,
  Plus,
  Lock,
  Paperclip,
  Send,
  Settings,
  Users,
  LogOut,
  Shield,
  SlidersHorizontal,
  Download,
  Trash2,
  SmilePlus,
  FileArchive,
  Clock,
  Compass,
  Menu,
  X,
  Eye,
  MessageSquare,
  MessagesSquare,
  Pin,
  Palette,
  Volume2,
  MicOff,
  HeadphoneOff,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Pencil,
  Reply,
  Search,
  CornerDownRight,
  GripVertical,
  Check,
  Monitor,
  Bell,
  BellOff,
  BarChart3,
  Film,
  Music,
  Maximize2,
  Upload,
  FolderOpen,
  FileCode2,
  History,
  Bot,
  Type,
  MessageSquarePlus,
  ArrowDown,
  AtSign,
  Copy,
  Image as ImageIcon,
  User,
  Smartphone,
  Forward,
  CheckCheck,
  ArrowUp,
} from 'lucide-react';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AttachmentMeta,
  type ChannelCategory,
  type ChannelItem,
  type ChannelPoll,
  type ChannelType,
  type CustomReaction,
  type DmThreadSummary,
  type EncryptedDmMessage,
  type EncryptedForumPost,
  type EncryptedMessage,
  type ForumThreadSummary,
  type PresenceStatus,
  type ReactionRoleToggleResult,
  type ReadStateSnapshot,
  type ServerMember,
  type ServerPermissions,
  type ServerSummary,
  type UserProfile,
  type VoiceIceConfig,
  type VoiceParticipant,
} from '../shared/types';
import {
  findFirstUnreadMessageId,
  getDmMessageReadStatus,
  moveServerIdByStep,
  parseForwardedPayload,
  reorderServerIds,
} from '../shared/chatFeatures';
import {
  buildBannerGradient,
  getProfileFontFamily,
} from '../shared/profileCustomization';
import { filterAccessibleCustomReactions } from '../shared/customReactionAccess';
import { isUserMentioned, messageMatchesSearch } from '../shared/markdown';
import {
  classifyAttachmentPreviewKind,
  getMessagePreviewText,
  resolveVisibleMessageText,
} from '../shared/chatEnhancements';
import {
  applyMentionSuggestion,
  buildMentionSuggestions,
  detectActiveMentionQuery,
  type ActiveMentionMatch,
  type MentionSuggestion,
} from '../shared/mentions';
import { resolveChannelAccess } from '../server/channelAccess';
import { mergeRolePermissions, resolveEffectivePermissions } from '../server/permissions';
import {
  apiRequest,
  deleteStagedAttachment,
  formatBytesClient,
  uploadAttachments,
  UploadCancelledError,
  uploadDmAttachments,
} from '../client/api';
import {
  describeChannelEffectiveRetention,
  formatRetentionLong,
  formatRetentionShort,
} from '../shared/retentionPresets';
import {
  copyTextToClipboard,
  decryptMessageText,
  encryptMessageText,
  type RoomCryptoKey,
} from '../client/cryptoClient';
import {
  requestDesktopNotificationPermission,
  type NotificationPreferences,
} from '../client/notifications';
import {
  getRustDesktopHostInfo,
  openRustAppDirectory,
  openRustConfigLocation,
} from '../client/desktopBridge';
import {
  getPwaInstallState,
  isAndroidDevice,
  isAndroidNativeApp,
  subscribePwaInstallState,
  triggerPwaInstall,
} from '../client/pwaInstall';
import type { ClientAppearancePrefs, ClientColorScheme } from '../client/theme';
import type { ResolvedWorkspaceAppearance } from '../shared/appearance';
import type { MicStatus, PeerDiagnostics, VoiceAudioSettings } from '../client/voiceEngine';
import type { ScreenSharePreset } from '../shared/screenShare';
import { groupChannelsByCategory } from '../server/forumHelpers';
import {
  BotTag,
  CustomIconImg,
  CustomReactionMedia,
  RoleIconInline,
  useAuthorizedMediaUrl,
} from './MediaAsset';
import { MessageMarkdown } from './MessageMarkdown';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MediaLightbox } from './MediaLightbox';
import { CreatePollModal, PollCard } from './PollCard';
import { DesktopAppModal } from './DesktopAppModal';
import { AccountModal } from './AccountModal';
import { WallpaperBackdrop } from './WallpaperBackdrop';
import {
  CategoryModal,
  CreateChannelModal,
  CreateServerModal,
  EditChannelModal,
  JoinServerModal,
  ServerSettingsModal,
} from './ServerModals';
import { VoiceChannelView, VoiceDockBar } from './VoiceChannelView';
import { ForumChannelView } from './ForumChannelView';
import { UserProfileModal } from './UserProfileModal';
import { ChannelMediaDrawer } from './ChannelMediaDrawer';
import { UploadProgressBar } from './UploadProgressBar';
import { FloatingStreamPlayer, type FloatingStreamEntry } from './FloatingStreamPlayer';
import { PinnedMessagesDrawer } from './PinnedMessagesDrawer';
import { MessageEditHistoryModal } from './MessageEditHistoryModal';
import { MessageContextMenu } from './MessageContextMenu';
import { ForwardMessageModal, type ForwardSourcePayload } from './ForwardMessageModal';
import { AppContextMenu, type AppContextMenuItem, type AppContextMenuState } from './AppContextMenu';
import { RetentionSelector } from './RetentionSelector';
import { classifyComposerKeyAction } from '../shared/composerKeys';
import { shouldIgnoreContextMenuTarget } from '../shared/contextMenu';
import {
  buildConversationScrollKey,
  computeRestoredScrollTop,
  isNearBottom,
  loadChatScrollSnapshot,
  saveChatScrollSnapshot,
  shouldAutoScrollOnNewMessages,
  type ChatScrollSnapshot,
} from '../client/chatScroll';
import {
  copyAttachmentImageToClipboard,
  downloadAttachmentFile,
} from '../client/imageClipboard';
import { extractClipboardFiles, type UploadProgressInfo } from '../shared/clipboardFiles';
import { buildInviteUrl, resolveInviteBaseUrl } from '../shared/inviteLinks';
import { clampStreamVolume, DEFAULT_STREAM_VOLUME } from '../shared/voiceControls';

const QUICK_EMOJIS = ['👍', '❤️', '🔥', '🚀', '🔒', '✅', '👀', '😂'];

const PRESENCE_META: Record<PresenceStatus, { label: string; dotClass: string }> = {
  online: { label: 'Online', dotClass: 'bg-[#16A34A]' },
  idle: { label: 'Idle', dotClass: 'bg-[#F59E0B]' },
  dnd: { label: 'Do Not Disturb', dotClass: 'bg-[#EF4444]' },
  invisible: { label: 'Invisible', dotClass: 'bg-[#64748B]' },
};

function presenceDotClass(status: PresenceStatus | undefined, online: boolean): string {
  if (!online || status === 'invisible') return 'bg-[#64748B]';
  return PRESENCE_META[status || 'online']?.dotClass || 'bg-[#16A34A]';
}

function StagedAttachmentThumb({
  attachmentId,
  token,
  alt,
}: {
  attachmentId: string;
  token: string;
  alt: string;
}) {
  const src = useAuthorizedMediaUrl(`/api/attachments/${encodeURIComponent(attachmentId)}`, token);
  if (!src) {
    return <div className="w-7 h-7 rounded bg-[var(--rn-bg-elevated)] animate-pulse shrink-0" />;
  }
  return (
    <img
      src={src}
      alt={alt}
      className="w-7 h-7 rounded object-contain bg-[var(--rn-bg-rail)] shrink-0"
    />
  );
}

interface ChatWorkspaceProps {
  token: string;
  user: UserProfile;
  activeSessions: number;
  publicBaseUrl?: string;
  theme: ClientColorScheme;
  onThemeChange: (next: ClientColorScheme) => void;
  appearancePrefs: ClientAppearancePrefs;
  onAppearancePrefsChange: (next: ClientAppearancePrefs) => void;
  localWallpaperPreviewUrl: string | null;
  onUploadLocalWallpaper: (file: File) => Promise<void>;
  onClearLocalWallpaper: () => Promise<void>;
  effectiveAppearance: ResolvedWorkspaceAppearance;
  activeWallpaperUrl: string | null;
  navMode: 'servers' | 'dms';
  onSelectNavMode: (mode: 'servers' | 'dms') => void;
  servers: ServerSummary[];
  activeServerId: string | null;
  activeChannelId: string | null;
  messages: EncryptedMessage[];
  polls: ChannelPoll[];
  onPollUpdated: (poll: ChannelPoll) => void;
  onPollDeleted: (pollId: string) => void;
  notificationPrefs: NotificationPreferences;
  onUpdateNotificationPrefs: (next: NotificationPreferences) => void;
  members: ServerMember[];
  forumThreads: ForumThreadSummary[];
  activeForumThreadId: string | null;
  forumPosts: EncryptedForumPost[];
  voiceStates: Record<string, VoiceParticipant[]>;
  connectedVoiceChannelId: string | null;
  voiceMuted: boolean;
  voiceDeafened: boolean;
  micStatus: MicStatus;
  micNotice: string | null;
  voiceError: string | null;
  voiceAudioBlocked: boolean;
  onUnlockVoiceAudio: () => void | Promise<void>;
  voiceIceConfig: VoiceIceConfig | null;
  voiceAudioSettings: VoiceAudioSettings;
  pttActive: boolean;
  voiceInputLevel: number;
  voiceNoiseGateOpen: boolean;
  micTestActive: boolean;
  onToggleMicTest: () => void | Promise<void>;
  onTestSpeakerOutput: () => void | Promise<void>;
  onModerateVoice: (
    targetUserId: string,
    action: 'server_mute' | 'move',
    opts?: { serverMuted?: boolean; targetChannelId?: string }
  ) => void;
  onUpdateVoiceAudioSettings: (next: VoiceAudioSettings) => void;
  unreadByChannel: Record<string, number>;
  mentionsByChannel: Record<string, number>;
  unreadByDm: Record<string, number>;
  readStates: ReadStateSnapshot;
  onMarkRead: (
    scope: 'channel' | 'dm',
    targetId: string,
    lastReadMessageId: string | null,
    lastReadAt: number
  ) => void | Promise<void>;
  onReorderServers: (orderedIds: string[]) => void | Promise<void>;
  dmThreads: DmThreadSummary[];
  activeDmThreadId: string | null;
  dmMessages: EncryptedDmMessage[];
  customReactions: CustomReaction[];
  roomKeys: Record<string, { key: RoomCryptoKey; fingerprint: string }>;
  dmKeys: Record<string, { key: RoomCryptoKey; fingerprint: string }>;
  onSelectServer: (serverId: string) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectForumThread: (threadId: string | null) => void;
  onRefreshForumThreads: () => Promise<void>;
  onRefreshForumPosts: () => Promise<void>;
  onJoinVoiceChannel: (channelId: string) => void | Promise<void>;
  onLeaveVoiceChannel: () => void;
  onToggleVoiceMute: () => void;
  onToggleVoiceDeafen: () => void;
  onSetPeerVolume: (peerUserId: string, volume: number) => void;
  onGetPeerVolume: (peerUserId: string) => number;
  localScreenStream: MediaStream | null;
  localScreenPreset: ScreenSharePreset;
  remoteScreenStreams: Record<string, MediaStream>;
  peerDiagnostics: Record<string, PeerDiagnostics>;
  onStartScreenShare: (preset: ScreenSharePreset, includeAudio: boolean) => void | Promise<void>;
  onStopScreenShare: () => void;
  onChangeScreenShareQuality: (preset: ScreenSharePreset) => void | Promise<void>;
  onFocusConnectedVoiceChannel: () => void;
  onSelectDmThread: (threadId: string) => void;
  onStartDmWithUser: (
    targetUserId: string,
    options?: { createNew?: boolean; title?: string }
  ) => Promise<void>;
  onDmThreadDeleted?: (threadId: string) => void;
  onServerDeleted?: (serverId: string) => void;
  onRefreshServers: () => Promise<void>;
  onRefreshMembers: () => Promise<void>;
  onRefreshMessages: () => Promise<void>;
  onRefreshDmThreads?: () => Promise<void>;
  onRefreshDmMessages: () => Promise<void>;
  onMessageCreated: (channelId: string, msg: EncryptedMessage) => void;
  onDmMessageCreated: (threadId: string, msg: EncryptedDmMessage) => void;
  onRefreshCustomReactions: () => Promise<void>;
  onUserUpdated: (user: UserProfile) => void;
  onOpenAdmin: () => void;
  onOpenAdminReactions?: () => void;
  onLogout: () => void;
}

interface AttachmentCardProps {
  att: AttachmentMeta;
  token: string;
  onOpenLightbox: (att: AttachmentMeta) => void;
  onMediaContextMenu?: (e: React.MouseEvent, att: AttachmentMeta) => void;
}

function AttachmentCard({
  att,
  token,
  onOpenLightbox,
  onMediaContextMenu,
}: AttachmentCardProps) {
  const [downloading, setDownloading] = useState(false);
  const kind = classifyAttachmentPreviewKind(att.mimeType);
  const shouldPreload = kind === 'image' || kind === 'video' || kind === 'audio';
  const mediaUrl = useAuthorizedMediaUrl(
    shouldPreload ? `/api/attachments/${att.id}` : null,
    token
  );

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadAttachmentFile(att.id, att.originalName, token);
    } finally {
      setDownloading(false);
    }
  }

  const savings =
    att.originalSize > 0
      ? Math.max(0, Math.round(((att.originalSize - att.compressedSize) / att.originalSize) * 100))
      : 0;

  return (
    <div
      onContextMenu={(e) => {
        if (!onMediaContextMenu) return;
        e.preventDefault();
        e.stopPropagation();
        onMediaContextMenu(e, att);
      }}
      data-testid={`attachment-card-${att.id}`}
      className="mt-2 max-w-lg rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden"
    >
      {kind === 'image' && mediaUrl && (
        <button
          type="button"
          onClick={() => onOpenLightbox(att)}
          aria-label={`Open full preview of ${att.originalName}`}
          className="group/img relative block w-full bg-[var(--rn-bg-rail)] p-1.5 cursor-zoom-in"
        >
          <img
            src={mediaUrl}
            alt={att.originalName}
            referrerPolicy="no-referrer"
            className="block mx-auto max-h-[420px] max-w-full w-auto h-auto object-contain"
          />
          <span className="absolute top-2 right-2 p-1.5 rounded-md bg-black/60 text-white opacity-0 group-hover/img:opacity-100 transition-opacity">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        </button>
      )}
      {kind === 'video' && mediaUrl && (
        <div className="relative bg-black max-h-64 overflow-hidden">
          <video
            src={mediaUrl}
            preload="metadata"
            controls
            playsInline
            className="max-h-64 w-full object-contain"
          />
          <button
            type="button"
            onClick={() => onOpenLightbox(att)}
            aria-label={`Open full-screen video ${att.originalName}`}
            title="Expand video in lightbox"
            className="absolute top-2 right-2 p-1.5 rounded-md bg-black/65 hover:bg-black/85 text-white"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {kind === 'audio' && (
        <div className="px-3.5 pt-3 pb-1 bg-[var(--rn-bg-rail)]/60">
          {mediaUrl ? (
            <audio
              src={mediaUrl}
              controls
              preload="metadata"
              aria-label={`Audio player for ${att.originalName}`}
              className="w-full h-9"
            />
          ) : (
            <p className="text-[11px] font-mono text-[var(--rn-text-muted)] py-1">
              Loading audio stream...
            </p>
          )}
        </div>
      )}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {kind === 'video' ? (
            <Film className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          ) : kind === 'audio' ? (
            <Music className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          ) : (
            <FileArchive className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
              {att.originalName}
            </p>
            <p className="text-[11px] text-[var(--rn-text-muted)] font-mono tabular-nums mt-0.5">
              {att.uncompressed ? (
                <>
                  {formatBytesClient(att.originalSize)} · Uncompressed
                </>
              ) : (
                <>
                  {formatBytesClient(att.originalSize)} · {formatBytesClient(att.compressedSize)} compressed
                  {savings > 0 ? ` (-${savings}%)` : ''}
                </>
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          aria-label={`Download ${att.originalName}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] shrink-0 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{downloading ? '...' : 'Download'}</span>
        </button>
      </div>
    </div>
  );
}

export function ChatWorkspace({
  token,
  user,
  activeSessions,
  publicBaseUrl = '',
  theme,
  onThemeChange,
  appearancePrefs,
  onAppearancePrefsChange,
  localWallpaperPreviewUrl,
  onUploadLocalWallpaper,
  onClearLocalWallpaper,
  effectiveAppearance,
  activeWallpaperUrl,
  navMode,
  onSelectNavMode,
  servers,
  activeServerId,
  activeChannelId,
  messages,
  polls,
  onPollUpdated,
  onPollDeleted,
  notificationPrefs,
  onUpdateNotificationPrefs,
  members,
  forumThreads,
  activeForumThreadId,
  forumPosts,
  voiceStates,
  connectedVoiceChannelId,
  voiceMuted,
  voiceDeafened,
  micStatus,
  micNotice,
  voiceError,
  voiceAudioBlocked,
  onUnlockVoiceAudio,
  voiceIceConfig,
  voiceAudioSettings,
  pttActive,
  voiceInputLevel,
  voiceNoiseGateOpen,
  micTestActive,
  onToggleMicTest,
  onTestSpeakerOutput,
  onModerateVoice,
  onUpdateVoiceAudioSettings,
  unreadByChannel,
  mentionsByChannel,
  unreadByDm,
  readStates,
  onMarkRead,
  onReorderServers,
  dmThreads,
  activeDmThreadId,
  dmMessages,
  customReactions,
  roomKeys,
  dmKeys,
  onSelectServer,
  onSelectChannel,
  onSelectForumThread,
  onRefreshForumThreads,
  onRefreshForumPosts,
  onJoinVoiceChannel,
  onLeaveVoiceChannel,
  onToggleVoiceMute,
  onToggleVoiceDeafen,
  onSetPeerVolume,
  onGetPeerVolume,
  localScreenStream,
  localScreenPreset,
  remoteScreenStreams,
  peerDiagnostics,
  onStartScreenShare,
  onStopScreenShare,
  onChangeScreenShareQuality,
  onFocusConnectedVoiceChannel,
  onSelectDmThread,
  onStartDmWithUser,
  onDmThreadDeleted,
  onServerDeleted,
  onRefreshServers,
  onRefreshMembers,
  onRefreshMessages,
  onRefreshDmThreads,
  onRefreshDmMessages,
  onMessageCreated,
  onDmMessageCreated,
  onRefreshCustomReactions,
  onUserUpdated,
  onOpenAdmin,
  onOpenAdminReactions,
  onLogout,
}: ChatWorkspaceProps) {
  const [composerText, setComposerText] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<AttachmentMeta[]>([]);
  const stagedOriginalsRef = useRef<Map<string, File>>(new Map());
  const [sendUncompressed, setSendUncompressed] = useState(false);
  const sendUncompressedRef = useRef(false);
  sendUncompressedRef.current = sendUncompressed;
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [lightboxAttachment, setLightboxAttachment] = useState<AttachmentMeta | null>(null);
  const [showCreatePoll, setShowCreatePoll] = useState(false);
  const [sending, setSending] = useState(false);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [decryptedDmMap, setDecryptedDmMap] = useState<Record<string, string>>({});
  const [inspectedMsgId, setInspectedMsgId] = useState<string | null>(null);
  const [pickerMsgId, setPickerMsgId] = useState<string | null>(null);
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [showPinnedDrawer, setShowPinnedDrawer] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline replies, message editing & encrypted edit history modal
  const [replyTarget, setReplyTarget] = useState<{
    id: string;
    authorDisplayName: string;
    preview: string;
  } | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [editHistoryTarget, setEditHistoryTarget] = useState<{
    scope: 'channel' | 'dm';
    parentId: string;
    messageId: string;
    authorDisplayName: string;
    currentPlaintext: string;
    currentEditedAt: number | null;
    createdAt: number;
  } | null>(null);
  const [messageContextMenu, setMessageContextMenu] = useState<{
    x: number;
    y: number;
    scope: 'channel' | 'dm';
    messageId: string;
    authorDisplayName: string;
    plaintext: string;
    attachments: AttachmentMeta[];
    createdAt: number;
    editedAt: number | null;
    isPinned: boolean;
    canReact: boolean;
    canReply: boolean;
    canEdit: boolean;
    canPin: boolean;
    canDelete: boolean;
  } | null>(null);
  const [forwardSource, setForwardSource] = useState<ForwardSourcePayload | null>(null);
  const [draggedServerId, setDraggedServerId] = useState<string | null>(null);
  const [dragOverServerId, setDragOverServerId] = useState<string | null>(null);
  const [unreadDividerSnapshot, setUnreadDividerSnapshot] = useState<{
    convKey: string;
    lastReadAt: number | null;
    dismissed: boolean;
  }>({ convKey: '', lastReadAt: null, dismissed: false });
  const readStatesRef = useRef<ReadStateSnapshot>(readStates);
  readStatesRef.current = readStates;
  const selfBannerUrl = useAuthorizedMediaUrl(
    user.bannerId ? `/api/icons/${user.bannerId}` : null,
    token
  );

  // Track "New Messages" unread divider snapshot per conversation visit & sync read cursor
  const activeReadScope: 'channel' | 'dm' = navMode === 'dms' ? 'dm' : 'channel';
  const activeReadTargetId = navMode === 'dms' ? activeDmThreadId : activeChannelId;
  const activeReadConvKey = activeReadTargetId ? `${activeReadScope}:${activeReadTargetId}` : '';

  useEffect(() => {
    if (!activeReadConvKey || !activeReadTargetId) {
      setUnreadDividerSnapshot({ convKey: '', lastReadAt: null, dismissed: false });
      return;
    }
    const storedEntry =
      activeReadScope === 'dm'
        ? readStatesRef.current.dms[activeReadTargetId]
        : readStatesRef.current.channels[activeReadTargetId];
    setUnreadDividerSnapshot({
      convKey: activeReadConvKey,
      lastReadAt: storedEntry?.lastReadAt ?? null,
      dismissed: false,
    });
  }, [activeReadConvKey, activeReadScope, activeReadTargetId]);

  // If readStates finishes hydrating after initial mount for the first open conversation, capture snapshot once
  useEffect(() => {
    if (!activeReadConvKey || !activeReadTargetId) return;
    if (unreadDividerSnapshot.convKey === activeReadConvKey && unreadDividerSnapshot.lastReadAt !== null) {
      return;
    }
    const storedEntry =
      activeReadScope === 'dm'
        ? readStates.dms[activeReadTargetId]
        : readStates.channels[activeReadTargetId];
    if (storedEntry && storedEntry.lastReadAt > 0) {
      setUnreadDividerSnapshot((prev) =>
        prev.convKey === activeReadConvKey && prev.lastReadAt === null
          ? { ...prev, lastReadAt: storedEntry.lastReadAt }
          : prev
      );
    }
  }, [activeReadConvKey, activeReadScope, activeReadTargetId, readStates, unreadDividerSnapshot.convKey, unreadDividerSnapshot.lastReadAt]);

  const activeConversationMessages = navMode === 'dms' ? dmMessages : messages;
  const firstUnreadDividerMsgId =
    !unreadDividerSnapshot.dismissed &&
    unreadDividerSnapshot.convKey === activeReadConvKey
      ? findFirstUnreadMessageId(
          activeConversationMessages,
          unreadDividerSnapshot.lastReadAt,
          user.id
        )
      : null;

  // Automatically advance persistent read state after viewing messages (keeps visual divider until dismissed or channel switch)
  useEffect(() => {
    if (!activeReadTargetId || activeConversationMessages.length === 0) return;
    const latest = activeConversationMessages[activeConversationMessages.length - 1];
    if (!latest) return;
    const currentStored =
      activeReadScope === 'dm'
        ? readStatesRef.current.dms[activeReadTargetId]
        : readStatesRef.current.channels[activeReadTargetId];
    if (currentStored && currentStored.lastReadAt >= latest.createdAt) return;

    const timer = window.setTimeout(() => {
      void onMarkRead(activeReadScope, activeReadTargetId, latest.id, latest.createdAt);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [activeReadScope, activeReadTargetId, activeConversationMessages, onMarkRead]);

  function handleDismissUnreadDivider() {
    setUnreadDividerSnapshot((prev) => ({ ...prev, dismissed: true }));
    if (activeReadTargetId && activeConversationMessages.length > 0) {
      const latest = activeConversationMessages[activeConversationMessages.length - 1];
      void onMarkRead(activeReadScope, activeReadTargetId, latest.id, latest.createdAt);
    }
  }

  // Floating screen-share mini-player & independent stream volume
  const [streamVolume, setStreamVolume] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('relaynas_stream_volume');
      if (saved !== null) return clampStreamVolume(Number(saved));
    } catch {
      // Ignore storage failures
    }
    return DEFAULT_STREAM_VOLUME;
  });
  const [streamAudioMuted, setStreamAudioMuted] = useState(false);
  const [miniPlayerDismissed, setMiniPlayerDismissed] = useState(false);
  const [miniPlayerForcedOpen, setMiniPlayerForcedOpen] = useState(false);
  const [miniPlayerFocusedUserId, setMiniPlayerFocusedUserId] = useState<string | null>(null);

  const handleStreamVolumeChange = (next: number) => {
    const clamped = clampStreamVolume(next);
    setStreamVolume(clamped);
    try {
      localStorage.setItem('relaynas_stream_volume', String(clamped));
    } catch {
      // Ignore
    }
  };

  // Escape cancels active inline reply or edit cleanly
  useEffect(() => {
    if (!replyTarget && !editingMsgId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingMsgId) {
          setEditingMsgId(null);
          setEditingDraft('');
        } else if (replyTarget) {
          setReplyTarget(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [replyTarget, editingMsgId]);

  // Presence popover in user dock
  const [showPresenceMenu, setShowPresenceMenu] = useState(false);
  const [statusTextDraft, setStatusTextDraft] = useState(user.customStatus || '');
  const [savingPresence, setSavingPresence] = useState(false);

  // Drag-and-drop reorder state for categories & channels
  const [dragItem, setDragItem] = useState<
    { kind: 'category'; id: string } | { kind: 'channel'; id: string } | null
  >(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const [showMembers, setShowMembers] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 1280
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1279px)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setShowMembers(false);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);
  const [showMediaDrawer, setShowMediaDrawer] = useState(false);
  const [mediaRefreshKey, setMediaRefreshKey] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);

  // DM User Directory Picker & Multi-DM state
  const [showNewDmPicker, setShowNewDmPicker] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [dmRestrictedByAdmin, setDmRestrictedByAdmin] = useState(false);
  const [newDmTitle, setNewDmTitle] = useState('');
  const [editingDmTitle, setEditingDmTitle] = useState(false);
  const [dmTitleDraft, setDmTitleDraft] = useState('');
  const [dmRetentionModalOpen, setDmRetentionModalOpen] = useState(false);
  const [dmRetentionDraft, setDmRetentionDraft] = useState<number | null>(0);
  const [savingDmRetention, setSavingDmRetention] = useState(false);
  const [confirmDeleteDmThread, setConfirmDeleteDmThread] = useState<DmThreadSummary | null>(null);
  const [deletingDmThread, setDeletingDmThread] = useState(false);

  // Close DM cleanup or delete confirmation modals on Escape
  useEffect(() => {
    if (!dmRetentionModalOpen && !confirmDeleteDmThread) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDeleteDmThread && !deletingDmThread) {
          setConfirmDeleteDmThread(null);
        } else if (dmRetentionModalOpen && !savingDmRetention) {
          setDmRetentionModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dmRetentionModalOpen, confirmDeleteDmThread, deletingDmThread, savingDmRetention]);

  // Interactive Markdown Formatting Helper popover
  const [showFormattingHelper, setShowFormattingHelper] = useState(false);

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showDesktopAppModal, setShowDesktopAppModal] = useState(false);
  const [pwaInstallState, setPwaInstallState] = useState(() => getPwaInstallState());

  useEffect(() => {
    return subscribePwaInstallState(() => {
      setPwaInstallState(getPwaInstallState());
    });
  }, []);
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(null);
  const [activeMention, setActiveMention] = useState<ActiveMentionMatch | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showJoinServer, setShowJoinServer] = useState(false);
  const [createChannelConfig, setCreateChannelConfig] = useState<{
    defaultType: ChannelType;
    defaultCategoryId: string | null;
  } | null>(null);
  const [categoryModalState, setCategoryModalState] = useState<
    { mode: 'create' } | { mode: 'edit'; category: ChannelCategory } | null
  >(null);
  const [editingChannel, setEditingChannel] = useState<ChannelItem | null>(null);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [serverSettingsTab, setServerSettingsTab] = useState<
    | 'profile'
    | 'retention'
    | 'roles'
    | 'bot'
    | 'reactions'
    | 'members'
    | 'bans'
    | 'audit'
    | 'invite'
    | 'danger'
    | null
  >(null);

  const [appContextMenu, setAppContextMenu] = useState<AppContextMenuState | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [unseenBelowCount, setUnseenBelowCount] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatContentRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const pinnedToBottomRef = useRef<boolean>(true);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const restoredConvKeyRef = useRef<string | null>(null);
  const restoredAtMsRef = useRef<number>(0);
  const latestScrollByConvRef = useRef<Map<string, ChatScrollSnapshot>>(new Map());
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingScrollPersistRef = useRef<{ key: string; snapshot: ChatScrollSnapshot } | null>(null);
  const lastMessageTailRef = useRef<{ convKey: string | null; lastId: string | null; count: number }>({
    convKey: null,
    lastId: null,
    count: 0,
  });
  const dragDepthRef = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const activeServer = servers.find((s) => s.id === activeServerId) || null;
  const activeChannel: ChannelItem | null =
    activeServer?.channels.find((c) => c.id === activeChannelId) || null;
  const activeRoomKey = activeServer ? roomKeys[activeServer.id] : undefined;

  const groupedChannels = groupChannelsByCategory(
    activeServer?.categories || [],
    activeServer?.channels || []
  );

  function toggleCategoryCollapsed(categoryId: string) {
    setCollapsedCategories((prev) => ({ ...prev, [categoryId]: !prev[categoryId] }));
  }

  let connectedVoiceMeta: { channelName: string; serverName: string } | null = null;
  if (connectedVoiceChannelId) {
    for (const s of servers) {
      const ch = s.channels.find((c) => c.id === connectedVoiceChannelId);
      if (ch) {
        connectedVoiceMeta = { channelName: ch.name, serverName: s.name };
        break;
      }
    }
  }

  const activeDmThread = dmThreads.find((t) => t.id === activeDmThreadId) || null;
  const activeDmKey = activeDmThread ? dmKeys[activeDmThread.id] : undefined;

  // Map custom reactions by id for quick rendering
  const customReactionMap = new Map<string, CustomReaction>();
  for (const r of customReactions) {
    customReactionMap.set(r.id, r);
  }
  const memberServerIdSet = new Set(servers.map((s) => s.id));
  const availableCustomReactions = filterAccessibleCustomReactions(customReactions, {
    userGlobalRole: user.globalRole,
    memberServerIds: memberServerIdSet,
    scope: navMode === 'dms' ? 'dm' : 'server',
    activeServerId,
  });

  // Effective 31 Discord permissions in active server (merging ALL assigned roles)
  const currentMembership = members.find((m) => m.userId === user.id);
  const currentMemberRoleIds = Array.from(
    new Set(
      [
        ...(currentMembership?.roleId ? [currentMembership.roleId] : []),
        ...(currentMembership?.extraRoles || []).map((r) => r.id),
      ].filter(Boolean)
    )
  );
  const currentRoleObjects = (activeServer?.roles || []).filter((r) =>
    currentMemberRoleIds.includes(r.id)
  );
  const isAdminOrOwner =
    user.globalRole === 'admin' || Boolean(activeServer && activeServer.ownerId === user.id);
  const canUserCreateServer = user.globalRole === 'admin' || user.globalRole === 'user_plus';
  const mergedRolePerms =
    currentRoleObjects.length > 0
      ? mergeRolePermissions(currentRoleObjects.map((r) => r.permissions))
      : null;
  const effectivePermissions: ServerPermissions = resolveEffectivePermissions(
    user.globalRole,
    Boolean(activeServer && activeServer.ownerId === user.id),
    mergedRolePerms
  );
  const isTimedOut = Boolean(
    !isAdminOrOwner &&
      !effectivePermissions.administrator &&
      currentMembership?.timedOutUntil &&
      currentMembership.timedOutUntil > Date.now()
  );

  const activeCategoryObj = activeChannel?.categoryId
    ? activeServer?.categories.find((c) => c.id === activeChannel.categoryId) || null
    : null;
  const activeChannelAccess = activeChannel
    ? resolveChannelAccess({
        globalRole: user.globalRole,
        isServerOwner: Boolean(activeServer && activeServer.ownerId === user.id),
        roleId: currentMembership?.roleId || null,
        memberRoleIds: currentMemberRoleIds,
        basePermissions: effectivePermissions,
        isPrivate: activeChannel.isPrivate,
        roleOverrides: activeChannel.roleOverrides,
        categoryIsPrivate: activeCategoryObj?.isPrivate ?? false,
        categoryRoleOverrides: activeCategoryObj?.roleOverrides ?? [],
      })
    : { canView: true, canSend: effectivePermissions.sendMessages };

  const canSendInActiveChannel = activeChannelAccess.canSend && !isTimedOut;
  const currentRoleNames = currentRoleObjects.map((r) => r.name);

  // Mention auto-suggestions (people, server roles, and @everyone/@here)
  const mentionSuggestions: MentionSuggestion[] = activeMention
    ? navMode === 'dms'
      ? buildMentionSuggestions({
          query: activeMention.query,
          members: activeDmThread
            ? [
                {
                  userId: activeDmThread.otherUser.id,
                  username: activeDmThread.otherUser.username,
                  displayName: activeDmThread.otherUser.displayName,
                  avatarColor: activeDmThread.otherUser.avatarColor,
                  iconId: activeDmThread.otherUser.iconId,
                  roleName: null,
                  online: Boolean(activeDmThread.otherUser.online),
                  presenceStatus: activeDmThread.otherUser.presenceStatus,
                },
              ]
            : [],
          roles: [],
          includeEveryone: false,
        })
      : buildMentionSuggestions({
          query: activeMention.query,
          members,
          roles: activeServer?.roles || [],
          includeEveryone: effectivePermissions.mentionEveryone,
        })
    : [];

  function updateMentionTrigger(text: string, caret: number) {
    const match = detectActiveMentionQuery(text, caret);
    setActiveMention(match);
    setMentionIndex(0);
  }

  function handleSelectMention(suggestion: MentionSuggestion) {
    if (!activeMention) return;
    const { text: nextText, caretPos } = applyMentionSuggestion(
      composerText,
      activeMention,
      suggestion.handle
    );
    setComposerText(nextText);
    setActiveMention(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      const el = composerInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(caretPos, caretPos);
      }
    });
  }

  // Keep presence draft in sync with user updates
  useEffect(() => {
    setStatusTextDraft(user.customStatus || '');
  }, [user.customStatus]);

  // Decrypt server channel messages client-side
  useEffect(() => {
    if (!activeRoomKey) return;
    let cancelled = false;

    async function decryptAll() {
      const next: Record<string, string> = {};
      for (const msg of messages) {
        try {
          next[msg.id] = await decryptMessageText(msg.ciphertext, msg.iv, activeRoomKey!.key);
        } catch {
          next[msg.id] = '[Unable to decrypt — key mismatch]';
        }
      }
      if (!cancelled) {
        setDecryptedMap((prev) => ({ ...prev, ...next }));
      }
    }

    void decryptAll();
    return () => {
      cancelled = true;
    };
  }, [messages, activeRoomKey]);

  // Decrypt private DM messages client-side
  useEffect(() => {
    if (!activeDmKey) return;
    let cancelled = false;

    async function decryptDms() {
      const next: Record<string, string> = {};
      for (const msg of dmMessages) {
        try {
          next[msg.id] = await decryptMessageText(msg.ciphertext, msg.iv, activeDmKey!.key);
        } catch {
          next[msg.id] = '[Unable to decrypt DM]';
        }
      }
      if (!cancelled) {
        setDecryptedDmMap((prev) => ({ ...prev, ...next }));
      }
    }

    void decryptDms();
    return () => {
      cancelled = true;
    };
  }, [dmMessages, activeDmKey]);

  useEffect(() => {
    setShowPinnedOnly(false);
    setStagedAttachments([]);
    setReplyTarget(null);
    setEditingMsgId(null);
    setEditingDraft('');
    setSearchQuery('');
    setShowSearchBar(false);
    setAppContextMenu(null);
    setMessageContextMenu(null);
  }, [activeChannelId, activeDmThreadId, navMode]);

  async function openDmDirectory() {
    setShowNewDmPicker(true);
    setNewDmTitle('');
    try {
      const res = await apiRequest<{ users: UserProfile[]; dmRestricted?: boolean }>(
        '/api/users/directory',
        { token }
      );
      setDirectoryUsers(res.users);
      setDmRestrictedByAdmin(Boolean(res.dmRestricted));
    } catch {
      // ignore
    }
  }

  async function handleSaveDmTitle(e: React.FormEvent) {
    e.preventDefault();
    if (!activeDmThread) return;
    try {
      await apiRequest(`/api/dms/${activeDmThread.id}`, {
        method: 'PATCH',
        token,
        body: { title: dmTitleDraft.trim() },
      });
      setEditingDmTitle(false);
      await onRefreshDmThreads?.();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to rename conversation.');
    }
  }

  function insertFormattingSnippet(prefix: string, suffix: string, placeholder: string, blockLine?: boolean) {
    const el = composerInputRef.current;
    const start = el?.selectionStart ?? composerText.length;
    const end = el?.selectionEnd ?? composerText.length;
    const selected = composerText.slice(start, end) || placeholder;
    const before = composerText.slice(0, start);
    const after = composerText.slice(end);
    const needsLeadingNewline = Boolean(blockLine && before.length > 0 && !before.endsWith('\n'));
    const insertion = `${needsLeadingNewline ? '\n' : ''}${prefix}${selected}${suffix}`;
    const nextText = `${before}${insertion}${after}`;
    setComposerText(nextText);
    setShowFormattingHelper(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const selStart = before.length + (needsLeadingNewline ? 1 : 0) + prefix.length;
      el.setSelectionRange(selStart, selStart + selected.length);
    });
  }

  async function uploadFilesToActiveTarget(
    files: File[],
    opts?: { overrideUncompressed?: boolean; replaceIds?: string[] }
  ) {
    if (!files.length) return;
    if (navMode === 'dms') {
      if (!activeDmThread) return;
    } else {
      if (!activeChannel || !effectivePermissions.uploadAttachments || !canSendInActiveChannel) {
        setChatError('You do not have permission to upload attachments here.');
        return;
      }
    }
    const useUncompressed =
      opts?.overrideUncompressed !== undefined
        ? opts.overrideUncompressed
        : sendUncompressedRef.current;
    const controller = new AbortController();
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = controller;
    setUploadingFiles(true);
    setChatError(null);
    try {
      let uploaded: AttachmentMeta[] = [];
      if (navMode === 'dms') {
        if (!activeDmThread) return;
        const res = await uploadDmAttachments<{ attachments: AttachmentMeta[] }>(
          activeDmThread.id,
          files,
          token,
          {
            signal: controller.signal,
            sendUncompressed: useUncompressed,
            onProgress: (info) => setUploadProgress(info),
          }
        );
        uploaded = res.attachments || [];
      } else {
        if (!activeChannel) return;
        const res = await uploadAttachments<{ attachments: AttachmentMeta[] }>(
          activeChannel.id,
          files,
          token,
          {
            signal: controller.signal,
            sendUncompressed: useUncompressed,
            onProgress: (info) => setUploadProgress(info),
          }
        );
        uploaded = res.attachments || [];
      }

      uploaded.forEach((att, idx) => {
        if (files[idx]) {
          stagedOriginalsRef.current.set(att.id, files[idx]);
        }
      });

      if (opts?.replaceIds && opts.replaceIds.length > 0) {
        const replaceSet = new Set(opts.replaceIds);
        for (const oldId of opts.replaceIds) {
          stagedOriginalsRef.current.delete(oldId);
          void deleteStagedAttachment(oldId, token);
        }
        setStagedAttachments((prev) => [
          ...prev.filter((item) => !replaceSet.has(item.id)),
          ...uploaded,
        ]);
      } else {
        setStagedAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch (err) {
      if (err instanceof UploadCancelledError) {
        setChatError(null);
      } else {
        setChatError(err instanceof Error ? err.message : 'Failed to upload attachment.');
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploadingFiles(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleToggleSendUncompressed(nextChecked: boolean) {
    setSendUncompressed(nextChecked);
    sendUncompressedRef.current = nextChecked;
    // If files are already staged in the composer, re-upload them with the new mode so
    // checking "Send uncompressed" after picking/dropping a file sends the true uncompressed original.
    if (stagedAttachments.length > 0 && !uploadingFiles) {
      const filesToReupload: File[] = [];
      const idsToReplace: string[] = [];
      for (const att of stagedAttachments) {
        const orig = stagedOriginalsRef.current.get(att.id);
        if (orig && Boolean(att.uncompressed) !== nextChecked) {
          filesToReupload.push(orig);
          idsToReplace.push(att.id);
        }
      }
      if (filesToReupload.length > 0) {
        void uploadFilesToActiveTarget(filesToReupload, {
          overrideUncompressed: nextChecked,
          replaceIds: idsToReplace,
        });
      }
    }
  }

  function handleCancelActiveUpload() {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadingFiles(false);
    setUploadProgress(null);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    await uploadFilesToActiveTarget(files);
  }

  function handleComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const dt = e.clipboardData;
    if (!dt) return;
    const pastedFiles = extractClipboardFiles(dt.items, dt.files);
    if (pastedFiles.length > 0) {
      const plainText = dt.getData('text/plain');
      if (!plainText) {
        e.preventDefault();
      }
      void uploadFilesToActiveTarget(pastedFiles);
    }
  }

  // Global Ctrl+V screenshot paste when browsing a text channel or DM (even if composer isn't focused)
  const uploadFilesRef = useRef(uploadFilesToActiveTarget);
  uploadFilesRef.current = uploadFilesToActiveTarget;

  useEffect(() => {
    const isTextOrDm =
      navMode === 'dms'
        ? Boolean(activeDmThread)
        : Boolean(
            activeChannel &&
              activeChannel.type === 'text' &&
              effectivePermissions.uploadAttachments &&
              canSendInActiveChannel
          );
    if (!isTextOrDm) return;

    const onWindowPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      // Composer handles its own onPaste; ignore other inputs/modals
      if (target && target === composerInputRef.current) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      const dt = e.clipboardData;
      if (!dt) return;
      const pastedFiles = extractClipboardFiles(dt.items, dt.files);
      if (pastedFiles.length > 0) {
        e.preventDefault();
        composerInputRef.current?.focus();
        void uploadFilesRef.current(pastedFiles);
      }
    };

    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [
    navMode,
    activeDmThread,
    activeChannel,
    effectivePermissions.uploadAttachments,
    canSendInActiveChannel,
  ]);

  function toggleMuteTarget(kind: 'channel' | 'dm', targetId: string) {
    if (kind === 'channel') {
      const muted = notificationPrefs.mutedChannelIds.includes(targetId);
      const nextIds = muted
        ? notificationPrefs.mutedChannelIds.filter((id) => id !== targetId)
        : [...notificationPrefs.mutedChannelIds, targetId];
      onUpdateNotificationPrefs({ ...notificationPrefs, mutedChannelIds: nextIds });
    } else {
      const muted = notificationPrefs.mutedDmIds.includes(targetId);
      const nextIds = muted
        ? notificationPrefs.mutedDmIds.filter((id) => id !== targetId)
        : [...notificationPrefs.mutedDmIds, targetId];
      onUpdateNotificationPrefs({ ...notificationPrefs, mutedDmIds: nextIds });
    }
  }

  async function submitComposerMessage() {
    if (sending || uploadingFiles) return;
    const trimmed = composerText.trim();
    if (!trimmed && stagedAttachments.length === 0) return;
    if (navMode === 'dms') {
      if (!activeDmThread) return;
    } else if (!canSendInActiveChannel || !activeChannel) {
      return;
    }

    setSending(true);
    setActiveMention(null);
    setChatError(null);
    try {
      const plaintext = trimmed;

      if (navMode === 'dms') {
        if (!activeDmThread) return;
        if (!activeDmKey) {
          setChatError('Private conversation encryption key is still loading. Please try again.');
          return;
        }
        const encrypted = await encryptMessageText(plaintext, activeDmKey.key);
        const res = await apiRequest<{ message?: EncryptedDmMessage }>(
          `/api/dms/${activeDmThread.id}/messages`,
          {
            method: 'POST',
            token,
            body: {
              ciphertext: encrypted.ciphertext,
              iv: encrypted.iv,
              algorithm: encrypted.algorithm,
              keyFingerprint: activeDmKey.fingerprint,
              attachmentIds: stagedAttachments.map((a) => a.id),
              replyToMessageId: replyTarget?.id || null,
            },
          }
        );
        if (res.message) {
          setDecryptedDmMap((prev) => ({ ...prev, [res.message!.id]: plaintext }));
          onDmMessageCreated(activeDmThread.id, res.message);
          setUnreadDividerSnapshot((prev) => ({ ...prev, dismissed: true }));
          void onMarkRead('dm', activeDmThread.id, res.message.id, res.message.createdAt);
        }
        const hadAttachments = stagedAttachments.length > 0;
        stagedOriginalsRef.current.clear();
        setComposerText('');
        setStagedAttachments([]);
        setReplyTarget(null);
        if (hadAttachments) setMediaRefreshKey((k) => k + 1);
        await onRefreshDmMessages();
      } else {
        if (!activeChannel) return;
        if (!activeRoomKey) {
          setChatError('Server encryption key is still loading. Please try again.');
          return;
        }
        const encrypted = await encryptMessageText(plaintext, activeRoomKey.key);
        const res = await apiRequest<{ message?: EncryptedMessage }>(
          `/api/channels/${activeChannel.id}/messages`,
          {
            method: 'POST',
            token,
            body: {
              ciphertext: encrypted.ciphertext,
              iv: encrypted.iv,
              algorithm: encrypted.algorithm,
              keyFingerprint: activeRoomKey.fingerprint,
              attachmentIds: stagedAttachments.map((a) => a.id),
              replyToMessageId: replyTarget?.id || null,
            },
          }
        );
        if (res.message) {
          setDecryptedMap((prev) => ({ ...prev, [res.message!.id]: plaintext }));
          onMessageCreated(activeChannel.id, res.message);
          setUnreadDividerSnapshot((prev) => ({ ...prev, dismissed: true }));
          void onMarkRead('channel', activeChannel.id, res.message.id, res.message.createdAt);
        }
        const hadAttachments = stagedAttachments.length > 0;
        stagedOriginalsRef.current.clear();
        setComposerText('');
        setStagedAttachments([]);
        setReplyTarget(null);
        if (hadAttachments) setMediaRefreshKey((k) => k + 1);
        await onRefreshMessages();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send encrypted message.');
    } finally {
      setSending(false);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    await submitComposerMessage();
  }

  async function handleSaveMessageEdit(messageId: string, isDm: boolean) {
    const trimmed = editingDraft.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    setChatError(null);
    try {
      if (isDm) {
        if (!activeDmThread || !activeDmKey) return;
        const encrypted = await encryptMessageText(trimmed, activeDmKey.key);
        await apiRequest(`/api/dms/${activeDmThread.id}/messages/${messageId}`, {
          method: 'PATCH',
          token,
          body: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            algorithm: encrypted.algorithm,
            keyFingerprint: activeDmKey.fingerprint,
          },
        });
        setEditingMsgId(null);
        setEditingDraft('');
        await onRefreshDmMessages();
      } else {
        if (!activeChannel || !activeRoomKey) return;
        const encrypted = await encryptMessageText(trimmed, activeRoomKey.key);
        await apiRequest(`/api/channels/${activeChannel.id}/messages/${messageId}`, {
          method: 'PATCH',
          token,
          body: {
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            algorithm: encrypted.algorithm,
            keyFingerprint: activeRoomKey.fingerprint,
          },
        });
        setEditingMsgId(null);
        setEditingDraft('');
        await onRefreshMessages();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to save edited message.');
    } finally {
      setSavingEdit(false);
    }
  }

  function jumpToMessage(targetId: string) {
    const el = document.getElementById(`msg-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(targetId);
      setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === targetId ? null : prev));
      }, 1800);
    }
  }

  async function handleSavePresence(nextStatus?: PresenceStatus, nextCustomText?: string) {
    setSavingPresence(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: {
          presenceStatus: nextStatus ?? user.presenceStatus,
          customStatus: nextCustomText !== undefined ? nextCustomText : statusTextDraft,
        },
      });
      onUserUpdated(res.user);
      if (nextCustomText !== undefined) {
        setStatusTextDraft(res.user.customStatus || '');
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to update presence status.');
    } finally {
      setSavingPresence(false);
    }
  }

  function openDmRetentionModal() {
    if (!activeDmThread) return;
    setDmRetentionDraft(activeDmThread.autoDeleteMinutes ?? 0);
    setDmRetentionModalOpen(true);
  }

  async function handleSaveDmRetention(e: React.FormEvent) {
    e.preventDefault();
    if (!activeDmThread || savingDmRetention) return;
    setSavingDmRetention(true);
    setChatError(null);
    try {
      const targetMinutes = dmRetentionDraft ?? 0;
      await apiRequest(`/api/dms/${activeDmThread.id}`, {
        method: 'PATCH',
        token,
        body: { autoDeleteMinutes: targetMinutes },
      });
      setDmRetentionModalOpen(false);
      await onRefreshDmThreads?.();
      await onRefreshDmMessages();
      setChatNotice(
        targetMinutes > 0
          ? `Private message cleanup set to ${formatRetentionLong(targetMinutes)}.`
          : 'Private message cleanup disabled — messages will be kept forever.'
      );
      setTimeout(() => setChatNotice(null), 3500);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to update DM cleanup timer.');
    } finally {
      setSavingDmRetention(false);
    }
  }

  async function handleConfirmDeleteDm() {
    if (!confirmDeleteDmThread || deletingDmThread) return;
    const target = confirmDeleteDmThread;
    setDeletingDmThread(true);
    setChatError(null);
    try {
      await apiRequest(`/api/dms/${target.id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDeleteDmThread(null);
      setDmRetentionModalOpen(false);
      onDmThreadDeleted?.(target.id);
      await onRefreshDmThreads?.();
      setChatNotice(`Deleted private message with ${target.otherUser.displayName}.`);
      setTimeout(() => setChatNotice(null), 3500);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to delete private message.');
    } finally {
      setDeletingDmThread(false);
    }
  }

  async function persistReorder(
    nextCategoryIds: string[],
    nextChannels: Array<{ id: string; categoryId: string | null; position: number }>
  ) {
    if (!activeServer) return;
    try {
      await apiRequest(`/api/servers/${activeServer.id}/reorder`, {
        method: 'POST',
        token,
        body: { categoryIds: nextCategoryIds, channels: nextChannels },
      });
      await onRefreshServers();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reorder sidebar items.');
    }
  }

  function handleDropOnCategory(targetCategoryId: string | null) {
    if (!activeServer || !dragItem || !effectivePermissions.manageChannels) return;
    setDropTargetKey(null);
    const currentDrag = dragItem;
    setDragItem(null);

    const catIds = (activeServer.categories || []).map((c) => c.id);

    if (currentDrag.kind === 'category') {
      if (!targetCategoryId || currentDrag.id === targetCategoryId) return;
      const filtered = catIds.filter((id) => id !== currentDrag.id);
      const targetIdx = filtered.indexOf(targetCategoryId);
      if (targetIdx === -1) return;
      filtered.splice(targetIdx, 0, currentDrag.id);
      const channelsPayload = activeServer.channels.map((ch, idx) => ({
        id: ch.id,
        categoryId: ch.categoryId,
        position: idx,
      }));
      void persistReorder(filtered, channelsPayload);
      return;
    }

    // Channel dropped onto a category header (or uncategorized zone) -> move to end of that group
    const moved = activeServer.channels.find((c) => c.id === currentDrag.id);
    if (!moved) return;
    const withoutMoved = activeServer.channels.filter((c) => c.id !== currentDrag.id);
    const updatedList = [...withoutMoved, { ...moved, categoryId: targetCategoryId }];
    const channelsPayload = updatedList.map((ch, idx) => ({
      id: ch.id,
      categoryId: ch.categoryId,
      position: idx,
    }));
    void persistReorder(catIds, channelsPayload);
  }

  function handleDropOnChannel(targetChannel: ChannelItem) {
    if (!activeServer || !dragItem || dragItem.kind !== 'channel' || !effectivePermissions.manageChannels) {
      return;
    }
    setDropTargetKey(null);
    const draggedId = dragItem.id;
    setDragItem(null);
    if (draggedId === targetChannel.id) return;

    const moved = activeServer.channels.find((c) => c.id === draggedId);
    if (!moved) return;
    const withoutMoved = activeServer.channels.filter((c) => c.id !== draggedId);
    const insertIdx = withoutMoved.findIndex((c) => c.id === targetChannel.id);
    const nextMoved: ChannelItem = { ...moved, categoryId: targetChannel.categoryId };
    if (insertIdx === -1) {
      withoutMoved.push(nextMoved);
    } else {
      withoutMoved.splice(insertIdx, 0, nextMoved);
    }
    const catIds = (activeServer.categories || []).map((c) => c.id);
    const channelsPayload = withoutMoved.map((ch, idx) => ({
      id: ch.id,
      categoryId: ch.categoryId,
      position: idx,
    }));
    void persistReorder(catIds, channelsPayload);
  }

  async function handleToggleReaction(messageId: string, emoji: string, isDm: boolean) {
    if (!isDm && !effectivePermissions.addReactions) return;
    setPickerMsgId(null);
    try {
      const endpoint = isDm
        ? `/api/dm-messages/${messageId}/reactions`
        : `/api/messages/${messageId}/reactions`;
      const res = await apiRequest<{ roleChange?: ReactionRoleToggleResult | null }>(endpoint, {
        method: 'POST',
        token,
        body: { emoji },
      });
      if (isDm) {
        await onRefreshDmMessages();
      } else {
        await onRefreshMessages();
        if (res.roleChange) {
          const msg =
            res.roleChange.action === 'added'
              ? `Role assigned: ${res.roleChange.roleName}`
              : `Role removed: ${res.roleChange.roleName}`;
          setChatNotice(msg);
          setTimeout(() => {
            setChatNotice((prev) => (prev === msg ? null : prev));
          }, 3500);
          await onRefreshMembers();
        }
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to update reaction.');
    }
  }

  async function handleTogglePin(messageId: string) {
    if (!activeChannel || !effectivePermissions.pinMessages) return;
    try {
      await apiRequest(`/api/channels/${activeChannel.id}/messages/${messageId}/pin`, {
        method: 'POST',
        token,
      });
      await onRefreshMessages();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to update pinned state.');
    }
  }

  async function handleDeleteMessage(messageId: string, isDm: boolean) {
    try {
      if (isDm) {
        if (!activeDmThread) return;
        await apiRequest(`/api/dms/${activeDmThread.id}/messages/${messageId}`, {
          method: 'DELETE',
          token,
        });
        await onRefreshDmMessages();
      } else {
        if (!activeChannel) return;
        await apiRequest(`/api/channels/${activeChannel.id}/messages/${messageId}`, {
          method: 'DELETE',
          token,
        });
        await onRefreshMessages();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  }

  const onlineMembers = members.filter((m) => m.online);
  const offlineMembers = members.filter((m) => !m.online);
  const pinnedCount = messages.filter((m) => m.pinned).length;
  const trimmedSearch = searchQuery.trim();
  const visibleChannelMessages = messages.filter((m) => {
    if (showPinnedOnly && !m.pinned) return false;
    if (!trimmedSearch) return true;
    const plain = decryptedMap[m.id] ?? '';
    return messageMatchesSearch(plain, m.authorDisplayName, m.authorUsername, trimmedSearch);
  });
  const visibleDmMessages = dmMessages.filter((m) => {
    if (!trimmedSearch) return true;
    const plain = decryptedDmMap[m.id] ?? '';
    return messageMatchesSearch(plain, m.authorDisplayName, m.authorUsername, trimmedSearch);
  });

  const channelMessageById = new Map<string, EncryptedMessage>();
  for (const m of messages) channelMessageById.set(m.id, m);
  const dmMessageById = new Map<string, EncryptedDmMessage>();
  for (const m of dmMessages) dmMessageById.set(m.id, m);

  const totalUnreadDms = Object.values(unreadByDm).reduce((sum, n) => sum + n, 0);

  // Persistent per-channel & per-DM chat scroll position tracking
  const activeConversationKey = buildConversationScrollKey(
    navMode,
    activeChannelId,
    activeDmThreadId,
    activeChannel?.type === 'text'
  );
  const messagesMatchActive =
    navMode === 'dms'
      ? dmMessages.length === 0 || dmMessages[0].threadId === activeDmThreadId
      : messages.length === 0 || messages[0].channelId === activeChannelId;
  const activeMessageList = navMode === 'dms' ? visibleDmMessages : visibleChannelMessages;
  const activeMessageCount = activeMessageList.length;
  const activeFirstMsgId = activeMessageList[0]?.id ?? null;
  const activeLastMsgId = activeMessageList[activeMessageCount - 1]?.id ?? null;
  const activeLastMsgAuthorId = activeMessageList[activeMessageCount - 1]?.authorId ?? null;

  function flushPendingScrollPersist() {
    if (scrollSaveTimerRef.current) {
      clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    const pending = pendingScrollPersistRef.current;
    if (pending) {
      pendingScrollPersistRef.current = null;
      saveChatScrollSnapshot(pending.key, pending.snapshot);
    }
  }

  function captureScrollSnapshotFromDom(container: HTMLDivElement): ChatScrollSnapshot {
    const atBottom = isNearBottom(container.scrollTop, container.clientHeight, container.scrollHeight);
    let anchorMessageId: string | null = null;
    let anchorOffset = 0;

    if (!atBottom) {
      const articles = container.querySelectorAll<HTMLElement>('article[id^="msg-"]');
      const threshold = container.scrollTop + 4;
      for (let i = 0; i < articles.length; i++) {
        const el = articles[i];
        if (el.offsetTop + el.offsetHeight >= threshold) {
          anchorMessageId = el.id.slice(4);
          anchorOffset = el.offsetTop - container.scrollTop;
          break;
        }
      }
    }

    return {
      atBottom,
      scrollTop: container.scrollTop,
      anchorMessageId,
      anchorOffset,
      updatedAt: Date.now(),
    };
  }

  function schedulePersistScroll(key: string, snapshot: ChatScrollSnapshot, immediate = false) {
    latestScrollByConvRef.current.set(key, snapshot);
    pendingScrollPersistRef.current = { key, snapshot };
    if (immediate) {
      flushPendingScrollPersist();
      return;
    }
    if (scrollSaveTimerRef.current) {
      clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = setTimeout(() => {
      flushPendingScrollPersist();
    }, 110);
  }

  function setContainerScrollTopProgrammatic(
    container: HTMLDivElement,
    targetTop: number,
    smooth = false
  ) {
    isProgrammaticScrollRef.current = true;
    if (smooth) {
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
      setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 360);
    } else {
      container.scrollTop = targetTop;
      requestAnimationFrame(() => {
        isProgrammaticScrollRef.current = false;
      });
    }
  }

  function handleChatViewportScroll() {
    const container = chatScrollRef.current;
    if (!container || isProgrammaticScrollRef.current) return;
    if (!activeConversationKey || restoredConvKeyRef.current !== activeConversationKey) return;
    if (trimmedSearch || showPinnedOnly) return;

    const snapshot = captureScrollSnapshotFromDom(container);
    pinnedToBottomRef.current = snapshot.atBottom;
    setShowJumpToLatest(!snapshot.atBottom);
    if (snapshot.atBottom) {
      setUnseenBelowCount(0);
    }
    schedulePersistScroll(activeConversationKey, snapshot, false);
  }

  function jumpToLatestMessages() {
    const container = chatScrollRef.current;
    if (!container) return;
    pinnedToBottomRef.current = true;
    setShowJumpToLatest(false);
    setUnseenBelowCount(0);
    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    setContainerScrollTopProgrammatic(container, maxTop, true);
    if (activeConversationKey) {
      schedulePersistScroll(
        activeConversationKey,
        {
          atBottom: true,
          scrollTop: maxTop,
          anchorMessageId: null,
          anchorOffset: 0,
          updatedAt: Date.now(),
        },
        true
      );
    }
  }

  // Flush pending scroll state on conversation switch, page unload, or unmount (e.g. switching to Admin Console)
  useEffect(() => {
    const handleUnload = () => flushPendingScrollPersist();
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      flushPendingScrollPersist();
    };
  }, []);

  // Reset restoration marker whenever active conversation changes
  useEffect(() => {
    flushPendingScrollPersist();
    restoredConvKeyRef.current = null;
    setUnseenBelowCount(0);
  }, [activeConversationKey]);

  // Restore saved scroll position (or default to bottom) when a conversation's messages load,
  // and handle incoming messages without yanking users who are reading earlier history.
  useEffect(() => {
    if (!activeConversationKey || !messagesMatchActive || trimmedSearch || showPinnedOnly) {
      return;
    }
    const container = chatScrollRef.current;
    if (!container) return;

    if (restoredConvKeyRef.current !== activeConversationKey) {
      if (activeMessageCount === 0) {
        pinnedToBottomRef.current = true;
        setShowJumpToLatest(false);
        return;
      }

      const saved =
        latestScrollByConvRef.current.get(activeConversationKey) ??
        loadChatScrollSnapshot(activeConversationKey);

      const rafId = requestAnimationFrame(() => {
        const el = chatScrollRef.current;
        if (!el) return;
        const anchorEl = saved?.anchorMessageId
          ? document.getElementById(`msg-${saved.anchorMessageId}`)
          : null;
        const restored = computeRestoredScrollTop({
          saved,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
          anchorElementOffsetTop: anchorEl ? anchorEl.offsetTop : null,
        });
        setContainerScrollTopProgrammatic(el, restored.scrollTop, false);
        pinnedToBottomRef.current = restored.pinnedToBottom;
        setShowJumpToLatest(!restored.pinnedToBottom);
        restoredConvKeyRef.current = activeConversationKey;
        restoredAtMsRef.current = Date.now();
        lastMessageTailRef.current = {
          convKey: activeConversationKey,
          lastId: activeLastMsgId,
          count: activeMessageCount,
        };
      });
      return () => cancelAnimationFrame(rafId);
    }

    // Already restored for this conversation: check if genuinely new messages arrived at the tail
    const prevTail = lastMessageTailRef.current;
    const isNewTail =
      prevTail.convKey === activeConversationKey &&
      activeLastMsgId !== null &&
      activeLastMsgId !== prevTail.lastId &&
      activeMessageCount > prevTail.count;

    if (isNewTail) {
      const addedCount = activeMessageCount - prevTail.count;
      const shouldScroll = shouldAutoScrollOnNewMessages({
        pinnedToBottom: pinnedToBottomRef.current,
        latestAuthorId: activeLastMsgAuthorId,
        currentUserId: user.id,
      });

      if (shouldScroll) {
        const rafId = requestAnimationFrame(() => {
          const el = chatScrollRef.current;
          if (!el) return;
          const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
          setContainerScrollTopProgrammatic(el, maxTop, true);
          pinnedToBottomRef.current = true;
          setShowJumpToLatest(false);
          setUnseenBelowCount(0);
          schedulePersistScroll(
            activeConversationKey,
            {
              atBottom: true,
              scrollTop: maxTop,
              anchorMessageId: null,
              anchorOffset: 0,
              updatedAt: Date.now(),
            },
            true
          );
        });
        lastMessageTailRef.current = {
          convKey: activeConversationKey,
          lastId: activeLastMsgId,
          count: activeMessageCount,
        };
        return () => cancelAnimationFrame(rafId);
      } else {
        setUnseenBelowCount((c) => c + addedCount);
        setShowJumpToLatest(true);
      }
    }

    lastMessageTailRef.current = {
      convKey: activeConversationKey,
      lastId: activeLastMsgId,
      count: activeMessageCount,
    };
  }, [
    activeConversationKey,
    messagesMatchActive,
    activeFirstMsgId,
    activeLastMsgId,
    activeLastMsgAuthorId,
    activeMessageCount,
    trimmedSearch,
    showPinnedOnly,
    user.id,
  ]);

  // Keep bottom pinned (or saved anchor locked) while decrypted text and async images finish expanding height
  useEffect(() => {
    const contentEl = chatContentRef.current;
    if (!contentEl || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      const container = chatScrollRef.current;
      if (!container || trimmedSearch || showPinnedOnly) return;
      if (!activeConversationKey) return;

      if (pinnedToBottomRef.current) {
        const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
        if (Math.abs(container.scrollTop - maxTop) > 2) {
          setContainerScrollTopProgrammatic(container, maxTop, false);
        }
        return;
      }

      // While media is settling right after restoring a scrolled-up conversation, keep the anchor message locked
      if (
        restoredConvKeyRef.current === activeConversationKey &&
        Date.now() - restoredAtMsRef.current < 2500
      ) {
        const saved =
          latestScrollByConvRef.current.get(activeConversationKey) ??
          loadChatScrollSnapshot(activeConversationKey);
        if (saved && !saved.atBottom && saved.anchorMessageId) {
          const anchorEl = document.getElementById(`msg-${saved.anchorMessageId}`);
          if (anchorEl) {
            const targetTop = Math.max(
              0,
              Math.min(
                Math.max(0, container.scrollHeight - container.clientHeight),
                anchorEl.offsetTop - saved.anchorOffset
              )
            );
            if (Math.abs(container.scrollTop - targetTop) > 2) {
              setContainerScrollTopProgrammatic(container, targetTop, false);
            }
          }
        }
      }
    });

    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [activeConversationKey, trimmedSearch, showPinnedOnly]);

  // Helper to show a brief non-intrusive notice
  function flashNotice(text: string) {
    setChatNotice(text);
    setTimeout(() => {
      setChatNotice((curr) => (curr === text ? null : curr));
    }, 2400);
  }

  function showCustomContextMenu(menu: AppContextMenuState) {
    setMessageContextMenu(null);
    setAppContextMenu(menu);
  }

  function openMediaContextMenu(e: React.MouseEvent, att: AttachmentMeta) {
    const kind = classifyAttachmentPreviewKind(att.mimeType);
    const items: AppContextMenuItem[] = [];
    if (kind === 'image' || kind === 'video') {
      items.push({
        id: 'open-lightbox',
        label: 'Open Fullscreen',
        icon: <Maximize2 className="w-3.5 h-3.5" />,
        onSelect: () => setLightboxAttachment(att),
      });
    }
    if (kind === 'image') {
      items.push({
        id: 'copy-image',
        label: 'Copy Image',
        icon: <ImageIcon className="w-3.5 h-3.5" />,
        onSelect: () => {
          void copyAttachmentImageToClipboard(att.id, token).then((ok) => {
            flashNotice(ok ? 'Image copied to clipboard.' : 'Could not copy image to clipboard.');
          });
        },
      });
    }
    items.push({
      id: 'forward-file',
      label: 'Forward File',
      icon: <Forward className="w-3.5 h-3.5" />,
      onSelect: () => {
        const scope: 'channel' | 'dm' = navMode === 'dms' ? 'dm' : 'channel';
        const targetId = scope === 'dm' ? activeDmThreadId || '' : activeChannelId || '';
        const sourceLabel =
          scope === 'dm'
            ? `DM with ${activeDmThread?.otherUser.displayName || 'Direct Message'}`
            : `#${activeChannel?.name || 'channel'}${activeServer ? ` · ${activeServer.name}` : ''}`;
        if (!targetId) return;
        setForwardSource({
          plaintext: '',
          sourceLabel,
          attachments: [att],
          currentTargetScope: scope,
          currentTargetId: targetId,
        });
      },
    });
    items.push({
      id: 'download-file',
      label: 'Save File',
      icon: <Download className="w-3.5 h-3.5" />,
      onSelect: () => {
        void downloadAttachmentFile(att.id, att.originalName, token);
      },
    });
    items.push({
      id: 'copy-filename',
      label: 'Copy Filename',
      icon: <Copy className="w-3.5 h-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(att.originalName);
        flashNotice(`Copied "${att.originalName}"`);
      },
    });
    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'media',
      title: att.originalName,
      subtitle: formatBytesClient(att.originalSize),
      ariaLabel: `Media actions for ${att.originalName}`,
      items,
    });
  }

  function openServerContextMenu(e: React.MouseEvent, srv: ServerSummary) {
    e.preventDefault();
    e.stopPropagation();
    const isActive = navMode === 'servers' && srv.id === activeServerId;
    const isOwnerOrAdmin = user.globalRole === 'admin' || srv.ownerId === user.id;
    const items: AppContextMenuItem[] = [];
    if (!isActive) {
      items.push({
        id: 'open-server',
        label: 'Open Server',
        icon: <Compass className="w-3.5 h-3.5" />,
        onSelect: () => {
          onSelectNavMode('servers');
          onSelectServer(srv.id);
          setMobileNavOpen(false);
        },
      });
    }
    if (srv.inviteCode) {
      const inviteBaseUrl = resolveInviteBaseUrl({
        browserOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        configuredPublicUrl: publicBaseUrl,
      });
      items.push({
        id: 'copy-invite',
        label: 'Copy Invite Link',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(buildInviteUrl(srv.inviteCode, inviteBaseUrl));
          flashNotice(`Copied invite link for ${srv.name}`);
        },
      });
    }
    items.push({
      id: 'server-settings',
      label: 'Server Settings & Roles',
      icon: <Settings className="w-3.5 h-3.5" />,
      onSelect: () => {
        if (!isActive) {
          onSelectNavMode('servers');
          onSelectServer(srv.id);
        }
        setServerSettingsTab('roles');
      },
    });
    items.push({
      id: 'server-theme',
      label: 'Server Profile & Theme',
      icon: <Palette className="w-3.5 h-3.5" />,
      onSelect: () => {
        if (!isActive) {
          onSelectNavMode('servers');
          onSelectServer(srv.id);
        }
        setServerSettingsTab('profile');
      },
    });
    if (isActive && effectivePermissions.manageChannels) {
      items.push({
        id: 'create-channel',
        label: 'Create Channel',
        icon: <Plus className="w-3.5 h-3.5" />,
        onSelect: () => setCreateChannelConfig({ defaultType: 'text', defaultCategoryId: null }),
      });
    }
    items.push({
      id: 'copy-server-name',
      label: 'Copy Server Name',
      icon: <Copy className="w-3.5 h-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(srv.name);
        flashNotice(`Copied "${srv.name}"`);
      },
    });
    const srvIdx = servers.findIndex((s) => s.id === srv.id);
    if (servers.length > 1 && srvIdx !== -1) {
      items.push({ type: 'divider', id: 'div-order' });
      if (srvIdx > 0) {
        items.push({
          id: 'move-server-up',
          label: 'Move Up in Rail',
          icon: <ArrowUp className="w-3.5 h-3.5" />,
          onSelect: () => {
            const nextOrder = moveServerIdByStep(
              servers.map((s) => s.id),
              srv.id,
              -1
            );
            void onReorderServers(nextOrder);
          },
        });
      }
      if (srvIdx < servers.length - 1) {
        items.push({
          id: 'move-server-down',
          label: 'Move Down in Rail',
          icon: <ArrowDown className="w-3.5 h-3.5" />,
          onSelect: () => {
            const nextOrder = moveServerIdByStep(
              servers.map((s) => s.id),
              srv.id,
              1
            );
            void onReorderServers(nextOrder);
          },
        });
      }
    }
    if (isOwnerOrAdmin) {
      items.push({ type: 'divider', id: 'div-danger' });
      items.push({
        id: 'server-danger',
        label: 'Danger Zone / Delete Server',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        onSelect: () => {
          if (!isActive) {
            onSelectNavMode('servers');
            onSelectServer(srv.id);
          }
          setServerSettingsTab('danger');
        },
      });
    }

    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'server',
      title: srv.name,
      subtitle: `${srv.memberCount} member${srv.memberCount === 1 ? '' : 's'} · ${srv.channels.length} channel${srv.channels.length === 1 ? '' : 's'}`,
      ariaLabel: `Server actions for ${srv.name}`,
      items,
    });
  }

  function openChannelContextMenu(e: React.MouseEvent, ch: ChannelItem) {
    e.preventDefault();
    e.stopPropagation();
    const isVoice = ch.type === 'voice';
    const connectedHere = isVoice && ch.id === connectedVoiceChannelId;
    const isMuted = notificationPrefs.mutedChannelIds.includes(ch.id);
    const items: AppContextMenuItem[] = [];

    if (isVoice) {
      if (connectedHere) {
        items.push({
          id: 'leave-voice',
          label: 'Disconnect from Voice',
          icon: <HeadphoneOff className="w-3.5 h-3.5" />,
          danger: true,
          onSelect: () => onLeaveVoiceChannel(),
        });
      } else if (effectivePermissions.connectVoice && !isTimedOut) {
        items.push({
          id: 'join-voice',
          label: 'Join Voice Channel',
          icon: <Volume2 className="w-3.5 h-3.5" />,
          onSelect: () => {
            onSelectChannel(ch.id);
            void onJoinVoiceChannel(ch.id);
          },
        });
      }
    } else if (ch.id !== activeChannelId) {
      items.push({
        id: 'open-channel',
        label: 'Open Channel',
        icon: ch.type === 'forum' ? <MessagesSquare className="w-3.5 h-3.5" /> : <Hash className="w-3.5 h-3.5" />,
        onSelect: () => {
          onSelectChannel(ch.id);
          setMobileNavOpen(false);
        },
      });
    }

    if (!isVoice) {
      items.push({
        id: 'toggle-mute',
        label: isMuted ? 'Unmute Channel' : 'Mute Channel',
        icon: isMuted ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />,
        onSelect: () => toggleMuteTarget('channel', ch.id),
      });
    }

    if (ch.type === 'text') {
      items.push({
        id: 'pinned-messages',
        label: 'View Pinned Messages',
        icon: <Pin className="w-3.5 h-3.5" />,
        onSelect: () => {
          if (ch.id !== activeChannelId) onSelectChannel(ch.id);
          setShowPinnedDrawer(true);
        },
      });
    }

    if (!isVoice) {
      items.push({
        id: 'channel-media',
        label: 'View Channel Media',
        icon: <FolderOpen className="w-3.5 h-3.5" />,
        onSelect: () => {
          if (ch.id !== activeChannelId) onSelectChannel(ch.id);
          setShowMediaDrawer(true);
        },
      });
    }

    items.push({
      id: 'copy-channel-name',
      label: 'Copy Channel Name',
      icon: <Copy className="w-3.5 h-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(`#${ch.name}`);
        flashNotice(`Copied #${ch.name}`);
      },
    });

    if (effectivePermissions.manageChannels) {
      items.push({ type: 'divider', id: 'div-manage' });
      items.push({
        id: 'edit-channel',
        label: 'Edit Channel & Permissions',
        icon: <Pencil className="w-3.5 h-3.5" />,
        onSelect: () => setEditingChannel(ch),
      });
    }

    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'channel',
      title: `${isVoice ? '' : '#'}${ch.name}`,
      subtitle:
        ch.type === 'voice'
          ? 'Voice Channel'
          : ch.type === 'forum'
            ? 'Forum Channel'
            : ch.isPrivate
              ? 'Private Text Channel'
              : 'Text Channel',
      ariaLabel: `Channel actions for ${ch.name}`,
      items,
    });
  }

  function openCategoryContextMenu(e: React.MouseEvent, category: ChannelCategory) {
    e.preventDefault();
    e.stopPropagation();
    const collapsed = Boolean(collapsedCategories[category.id]);
    const items: AppContextMenuItem[] = [
      {
        id: 'toggle-collapse',
        label: collapsed ? 'Expand Category' : 'Collapse Category',
        icon: collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />,
        onSelect: () => toggleCategoryCollapsed(category.id),
      },
    ];
    if (effectivePermissions.manageChannels) {
      items.push({
        id: 'add-channel',
        label: 'Create Channel Here',
        icon: <Plus className="w-3.5 h-3.5" />,
        onSelect: () =>
          setCreateChannelConfig({ defaultType: 'text', defaultCategoryId: category.id }),
      });
      items.push({
        id: 'edit-category',
        label: 'Edit Category',
        icon: <Pencil className="w-3.5 h-3.5" />,
        onSelect: () => setCategoryModalState({ mode: 'edit', category }),
      });
    }
    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'category',
      title: category.name,
      subtitle: category.isPrivate ? 'Private Category' : 'Category',
      ariaLabel: `Category actions for ${category.name}`,
      items,
    });
  }

  function openDmThreadContextMenu(e: React.MouseEvent, thread: DmThreadSummary) {
    e.preventDefault();
    e.stopPropagation();
    const isMuted = notificationPrefs.mutedDmIds.includes(thread.id);
    const items: AppContextMenuItem[] = [];
    if (thread.id !== activeDmThreadId) {
      items.push({
        id: 'open-dm',
        label: 'Open Conversation',
        icon: <MessageSquare className="w-3.5 h-3.5" />,
        onSelect: () => {
          onSelectDmThread(thread.id);
          setMobileNavOpen(false);
        },
      });
    }
    items.push({
      id: 'mute-dm',
      label: isMuted ? 'Unmute Conversation' : 'Mute Conversation',
      icon: isMuted ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />,
      onSelect: () => toggleMuteTarget('dm', thread.id),
    });
    items.push({
      id: 'rename-dm',
      label: 'Rename Conversation',
      icon: <Pencil className="w-3.5 h-3.5" />,
      onSelect: () => {
        if (thread.id !== activeDmThreadId) onSelectDmThread(thread.id);
        setDmTitleDraft(thread.title || '');
        setEditingDmTitle(true);
      },
    });
    items.push({
      id: 'retention-dm',
      label: 'Auto-Delete Timer',
      icon: <Clock className="w-3.5 h-3.5" />,
      onSelect: () => {
        if (thread.id !== activeDmThreadId) onSelectDmThread(thread.id);
        setDmRetentionDraft(thread.autoDeleteMinutes ?? 0);
        setDmRetentionModalOpen(true);
      },
    });
    items.push({
      id: 'media-dm',
      label: 'View Shared Media',
      icon: <FolderOpen className="w-3.5 h-3.5" />,
      onSelect: () => {
        if (thread.id !== activeDmThreadId) onSelectDmThread(thread.id);
        setShowMediaDrawer(true);
      },
    });
    items.push({
      id: 'profile-dm',
      label: 'View Profile',
      icon: <User className="w-3.5 h-3.5" />,
      onSelect: () => setProfileModalUserId(thread.otherUser.id),
    });
    items.push({
      id: 'copy-dm-handle',
      label: 'Copy Username',
      icon: <Copy className="w-3.5 h-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(`@${thread.otherUser.username}`);
        flashNotice(`Copied @${thread.otherUser.username}`);
      },
    });
    items.push({ type: 'divider', id: 'div-delete-dm' });
    items.push({
      id: 'delete-dm',
      label: 'Delete Conversation',
      icon: <Trash2 className="w-3.5 h-3.5" />,
      danger: true,
      onSelect: () => setConfirmDeleteDmThread(thread),
    });

    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'dm',
      title: thread.title?.trim() || thread.otherUser.displayName,
      subtitle: `@${thread.otherUser.username}`,
      ariaLabel: `Conversation actions for ${thread.otherUser.displayName}`,
      items,
    });
  }

  function openMemberContextMenu(
    e: React.MouseEvent,
    target: {
      userId: string;
      username: string;
      displayName: string;
      isBot?: boolean;
      roleLabel?: string | null;
    }
  ) {
    e.preventDefault();
    e.stopPropagation();
    const isSelf = target.userId === user.id;
    const canMentionInComposer =
      navMode === 'dms' ? Boolean(activeDmThread) : Boolean(activeChannel?.type === 'text' && canSendInActiveChannel);
    const canModerate =
      navMode === 'servers' &&
      !isSelf &&
      !target.isBot &&
      (effectivePermissions.manageRoles ||
        effectivePermissions.timeoutMembers ||
        effectivePermissions.kickMembers ||
        effectivePermissions.banMembers);

    const items: AppContextMenuItem[] = [
      {
        id: 'view-profile',
        label: 'View Profile',
        icon: <User className="w-3.5 h-3.5" />,
        onSelect: () => setProfileModalUserId(target.userId),
      },
    ];
    if (!isSelf && !target.isBot) {
      items.push({
        id: 'send-dm',
        label: 'Send Direct Message',
        icon: <MessageSquare className="w-3.5 h-3.5" />,
        onSelect: () => void onStartDmWithUser(target.userId),
      });
    }
    if (canMentionInComposer && target.username) {
      items.push({
        id: 'mention-user',
        label: `Mention @${target.username}`,
        icon: <AtSign className="w-3.5 h-3.5" />,
        onSelect: () => {
          const insertion = `@${target.username} `;
          setComposerText((prev) =>
            prev.length === 0 || prev.endsWith(' ') || prev.endsWith('\n')
              ? `${prev}${insertion}`
              : `${prev} ${insertion}`
          );
          requestAnimationFrame(() => composerInputRef.current?.focus());
        },
      });
    }
    if (target.username) {
      items.push({
        id: 'copy-username',
        label: 'Copy Username',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(`@${target.username}`);
          flashNotice(`Copied @${target.username}`);
        },
      });
    }
    if (canModerate) {
      items.push({ type: 'divider', id: 'div-mod' });
      items.push({
        id: 'manage-member',
        label: 'Roles & Moderation',
        icon: <Shield className="w-3.5 h-3.5" />,
        onSelect: () => setServerSettingsTab('members'),
      });
    }

    showCustomContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'member',
      title: target.displayName,
      subtitle: target.roleLabel
        ? `@${target.username} · ${target.roleLabel}`
        : `@${target.username}`,
      ariaLabel: `Member actions for ${target.displayName}`,
      items,
    });
  }

  function renderReactionEmoji(emoji: string) {
    if (emoji.startsWith('custom:')) {
      const id = emoji.slice(7);
      const custom = customReactionMap.get(id);
      if (custom) {
        return <CustomReactionMedia reaction={custom} token={token} sizeClass="w-5 h-5" />;
      }
      return <span className="text-[11px] font-mono">:custom:</span>;
    }
    return <span>{emoji}</span>;
  }

  function renderReactionPicker(msgId: string, isDm: boolean) {
    return (
      <div
        className="mt-2 p-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] max-w-md space-y-2"
        role="group"
        aria-label="Choose emoji or custom media reaction"
      >
        <div className="flex items-center flex-wrap gap-1">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleToggleReaction(msgId, emoji, isDm)}
              aria-label={`React with ${emoji}`}
              className="w-7 h-7 flex items-center justify-center rounded hover:bg-[var(--rn-hover)] text-sm"
            >
              {emoji}
            </button>
          ))}
        </div>

        <div className="pt-1.5 border-t border-[var(--rn-border)]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-medium text-[var(--rn-text-muted)]">
              Custom Media Reactions
            </span>
            <div className="flex items-center gap-2">
              {activeServer && (effectivePermissions.manageCustomReactions || user.globalRole === 'admin') && (
                <button
                  type="button"
                  onClick={() => {
                    setPickerMsgId(null);
                    setServerSettingsTab('reactions');
                  }}
                  className="text-[11px] text-[var(--rn-accent)] hover:underline"
                >
                  + Upload custom
                </button>
              )}
              {user.globalRole === 'admin' && onOpenAdminReactions && (
                <button
                  type="button"
                  onClick={() => {
                    setPickerMsgId(null);
                    onOpenAdminReactions();
                  }}
                  className="text-[11px] text-[var(--rn-accent)] hover:underline"
                >
                  + Global
                </button>
              )}
            </div>
          </div>
          {availableCustomReactions.length === 0 ? (
            <p className="text-[11px] text-[var(--rn-text-muted)]">
              No custom image/GIF/video reactions yet.
            </p>
          ) : (
            <div className="flex items-center flex-wrap gap-1.5">
              {availableCustomReactions.map((cr) => {
                const originServer = cr.serverId
                  ? servers.find((s) => s.id === cr.serverId)?.name
                  : null;
                const scopeLabel = cr.serverId === null ? 'Global' : originServer || 'Server';
                return (
                  <button
                    key={cr.id}
                    type="button"
                    onClick={() => handleToggleReaction(msgId, `custom:${cr.id}`, isDm)}
                    title={`:${cr.name}: · ${scopeLabel} (${cr.mediaKind})`}
                    aria-label={`React with custom ${cr.name}`}
                    className="p-1 rounded-md hover:bg-[var(--rn-hover)] border border-transparent hover:border-[var(--rn-border)] flex items-center gap-1"
                  >
                    <CustomReactionMedia reaction={cr} token={token} sizeClass="w-6 h-6" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const messageLayout = effectiveAppearance.messageLayout;

  return (
    <div
      data-message-layout={messageLayout}
      className="relative h-[100dvh] w-full flex bg-[var(--rn-bg-main)] text-[var(--rn-text-primary)] overflow-hidden"
    >
      <WallpaperBackdrop
        url={activeWallpaperUrl}
        kind={effectiveAppearance.wallpaperKind}
        dim={effectiveAppearance.backgroundDim}
        blurPx={effectiveAppearance.backgroundBlur}
        isLight={Boolean(effectiveAppearance.colors.isLight)}
        pauseVideoWhenUnfocused={effectiveAppearance.pauseVideoWhenUnfocused}
      />

      {/* Mobile drawer backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Server Rail + Sidebar */}
      <div
        className={`fixed md:relative inset-y-0 left-0 z-40 md:z-10 flex transition-transform duration-200 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        {/* Server & DM Rail (64px) */}
        <nav
          aria-label="Direct Messages and Servers"
          className="w-16 rn-panel-rail border-r border-[var(--rn-border)] flex flex-col items-center py-3 gap-2 shrink-0"
        >
          {/* Direct Messages Home Button */}
          <button
            type="button"
            onClick={() => {
              onSelectNavMode('dms');
              setMobileNavOpen(false);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              showCustomContextMenu({
                x: e.clientX,
                y: e.clientY,
                kind: 'dm',
                title: 'Direct Messages',
                subtitle: `${dmThreads.length} conversation${dmThreads.length === 1 ? '' : 's'}`,
                ariaLabel: 'Direct Messages actions',
                items: [
                  {
                    id: 'open-dms',
                    label: 'Open Direct Messages',
                    icon: <MessageSquare className="w-3.5 h-3.5" />,
                    onSelect: () => {
                      onSelectNavMode('dms');
                      setMobileNavOpen(false);
                    },
                  },
                  {
                    id: 'new-dm',
                    label: 'New Private Message',
                    icon: <Plus className="w-3.5 h-3.5" />,
                    onSelect: () => void openDmDirectory(),
                  },
                ],
              });
            }}
            title="RelayNAS — Direct Messages"
            aria-label="Direct Messages"
            aria-current={navMode === 'dms' ? 'page' : undefined}
            className={`relative w-11 h-11 rn-radius-lg flex items-center justify-center transition-all ${
              navMode === 'dms'
                ? 'ring-2 ring-[var(--rn-accent)] ring-offset-2 ring-offset-[var(--rn-bg-rail)]'
                : 'ring-1 ring-[var(--rn-border)] opacity-90 hover:opacity-100 hover:ring-[var(--rn-accent)]/60'
            }`}
          >
            <img
              src="/icons/icon-192.png"
              alt="RelayNAS"
              className="w-full h-full object-cover rn-radius-lg"
            />
            {totalUnreadDms > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono flex items-center justify-center ring-2 ring-[var(--rn-bg-rail)]">
                {totalUnreadDms > 99 ? '99+' : totalUnreadDms}
              </span>
            )}
          </button>

          <div className="w-7 h-px bg-[var(--rn-border)] my-0.5" />

          <div
            data-testid="server-rail-list"
            className="flex flex-col items-center gap-2 flex-1 overflow-y-auto w-full px-2"
          >
            {servers.map((srv) => {
              const isActive = navMode === 'servers' && srv.id === activeServerId;
              const isDragging = draggedServerId === srv.id;
              const isDragTarget = dragOverServerId === srv.id && draggedServerId && draggedServerId !== srv.id;
              const srvMentions = srv.channels.reduce(
                (acc, c) => acc + (mentionsByChannel[c.id] || 0),
                0
              );
              const srvUnread = srv.channels.reduce(
                (acc, c) => acc + (unreadByChannel[c.id] || 0),
                0
              );
              return (
                <div
                  key={srv.id}
                  data-testid={`server-rail-item-${srv.id}`}
                  draggable={servers.length > 1}
                  onDragStart={(e) => {
                    setDraggedServerId(srv.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', srv.id);
                  }}
                  onDragOver={(e) => {
                    if (!draggedServerId || draggedServerId === srv.id) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverServerId !== srv.id) setDragOverServerId(srv.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverServerId === srv.id) setDragOverServerId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromId = draggedServerId || e.dataTransfer.getData('text/plain');
                    setDraggedServerId(null);
                    setDragOverServerId(null);
                    if (!fromId || fromId === srv.id) return;
                    const nextOrder = reorderServerIds(
                      servers.map((s) => s.id),
                      fromId,
                      srv.id
                    );
                    void onReorderServers(nextOrder);
                  }}
                  onDragEnd={() => {
                    setDraggedServerId(null);
                    setDragOverServerId(null);
                  }}
                  className={`relative flex items-center justify-center transition-all ${
                    isDragging ? 'opacity-45 scale-95' : ''
                  }`}
                >
                  {isDragTarget && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1.5 left-0 right-0 h-0.5 rounded-full bg-[var(--rn-accent)]"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectNavMode('servers');
                      onSelectServer(srv.id);
                      setMobileNavOpen(false);
                    }}
                    onContextMenu={(e) => openServerContextMenu(e, srv)}
                    title={servers.length > 1 ? `${srv.name} (drag to reorder)` : srv.name}
                    aria-label={`Select server ${srv.name}`}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative w-11 h-11 rn-radius-lg flex items-center justify-center text-xs font-semibold tracking-wide transition-colors ${
                      isActive
                        ? 'ring-2 ring-[var(--rn-accent)] bg-[var(--rn-accent)] text-white'
                        : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-bg-elevated)]'
                    }`}
                  >
                    <span className="w-11 h-11 rn-radius-lg overflow-hidden flex items-center justify-center">
                      {srv.iconId ? (
                        <CustomIconImg
                          iconId={srv.iconId}
                          token={token}
                          alt={srv.name}
                          fallbackText={srv.iconText}
                          className="w-11 h-11 rn-radius-lg text-xs"
                        />
                      ) : (
                        srv.iconText
                      )}
                    </span>
                    {srvMentions > 0 ? (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono flex items-center justify-center ring-2 ring-[var(--rn-bg-rail)]">
                        {srvMentions > 99 ? '99+' : srvMentions}
                      </span>
                    ) : srvUnread > 0 ? (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--rn-accent)] ring-2 ring-[var(--rn-bg-rail)]" />
                    ) : null}
                  </button>
                </div>
              );
            })}

            <div className="w-7 h-px bg-[var(--rn-border)] my-1" />

            {/* Join Server via invite code */}
            <button
              type="button"
              onClick={() => setShowJoinServer(true)}
              title="Join server with invite code"
              aria-label="Join server with invite code"
              className="w-11 h-11 rn-radius-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] flex items-center justify-center transition-colors shrink-0"
            >
              <Compass className="w-4 h-4" />
            </button>

            {/* Admin & User+: Create Server */}
            {canUserCreateServer && (
              <button
                type="button"
                onClick={() => setShowCreateServer(true)}
                title={
                  user.globalRole === 'admin'
                    ? 'Create new server'
                    : 'Create new server (User+)'
                }
                aria-label="Create new server"
                className="w-11 h-11 rn-radius-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-accent)]/20 border border-dashed border-[var(--rn-border)] hover:border-[var(--rn-accent)] text-[var(--rn-accent)] flex items-center justify-center transition-colors shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Native Desktop & Android Apps Option (Available to all users) */}
          <button
            type="button"
            onClick={() => {
              setShowDesktopAppModal(true);
              setMobileNavOpen(false);
            }}
            title="Get RelayNAS Desktop & Android Apps (Windows, macOS, Linux, Android)"
            aria-label="Download Desktop or Android app"
            data-testid="open-apps-modal-btn"
            className="w-11 h-11 rn-radius-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] flex items-center justify-center transition-colors shrink-0"
          >
            {isAndroidDevice() ? (
              <Smartphone className="w-4 h-4" />
            ) : (
              <Monitor className="w-4 h-4" />
            )}
          </button>

          {/* Admin Console Switch (Always available to Admin users!) */}
          {user.globalRole === 'admin' && (
            <button
              type="button"
              onClick={onOpenAdmin}
              title="Switch to TrueNAS Admin Console"
              aria-label="Switch to Admin Console"
              className="w-11 h-11 rn-radius-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-accent)] border border-[var(--rn-accent)]/40 text-[var(--rn-accent)] hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}
        </nav>

        {/* Secondary Sidebar: Either DM Threads OR Server Channels */}
        <aside className="w-62 rn-panel-sidebar border-r border-[var(--rn-border)] flex flex-col shrink-0">
          {navMode === 'dms' ? (
            <>
              <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--rn-border)] shrink-0">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                    Direct Messages
                  </h2>
                  <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                    Private 1-on-1 E2EE threads
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={openDmDirectory}
                    aria-label="Start new direct message"
                    title="Start new direct message"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Close navigation drawer"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] md:hidden"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
                <button
                  type="button"
                  onClick={openDmDirectory}
                  className="w-full mb-2 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                  <span>New Private Message</span>
                </button>

                {dmThreads.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-[var(--rn-text-muted)] leading-relaxed">
                    No private messages yet. Start an end-to-end encrypted chat with any allowed member.
                  </p>
                ) : (
                  (() => {
                    const countByPeer = new Map<string, number>();
                    for (const thread of dmThreads) {
                      countByPeer.set(
                        thread.otherUser.id,
                        (countByPeer.get(thread.otherUser.id) || 0) + 1
                      );
                    }
                    const seenByPeer = new Map<string, number>();
                    return dmThreads.map((t) => {
                      const selected = t.id === activeDmThreadId;
                      const dmUnread = unreadByDm[t.id] || 0;
                      const peerCount = countByPeer.get(t.otherUser.id) || 1;
                      const idx = (seenByPeer.get(t.otherUser.id) || 0) + 1;
                      seenByPeer.set(t.otherUser.id, idx);
                      const subtitle =
                        t.title?.trim() ||
                        (peerCount > 1
                          ? `Chat #${idx} · @${t.otherUser.username}`
                          : t.otherUser.customStatus || `@${t.otherUser.username}`);
                      return (
                        <div
                          key={t.id}
                          onContextMenu={(e) => openDmThreadContextMenu(e, t)}
                          className={`group w-full flex items-center gap-1 rounded-lg transition-colors ${
                            selected
                              ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] font-medium'
                              : 'text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectDmThread(t.id);
                              setMobileNavOpen(false);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-left"
                          >
                            <div className="relative shrink-0">
                              <CustomIconImg
                                iconId={t.otherUser.iconId}
                                token={token}
                                alt={t.otherUser.displayName}
                                fallbackText={t.otherUser.displayName.slice(0, 2).toUpperCase()}
                                fallbackBg={t.otherUser.avatarColor}
                                className="w-8 h-8 rounded-full text-xs"
                              />
                              {t.otherUser.online && (
                                <span
                                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--rn-bg-sidebar)] ${presenceDotClass(
                                    t.otherUser.presenceStatus,
                                    t.otherUser.online
                                  )}`}
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
                                {t.otherUser.displayName}
                              </p>
                              <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                                {subtitle}
                              </p>
                            </div>
                            {t.autoDeleteMinutes && t.autoDeleteMinutes > 0 && (
                              <span
                                title={`Auto-delete: ${formatRetentionLong(t.autoDeleteMinutes)}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#D97706]/15 text-[#F59E0B] text-[10px] font-mono tabular-nums shrink-0"
                              >
                                <Clock className="w-2.5 h-2.5" />
                                <span>{formatRetentionShort(t.autoDeleteMinutes)}</span>
                              </span>
                            )}
                            {notificationPrefs.mutedDmIds.includes(t.id) && (
                              <BellOff
                                className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0"
                                aria-label="Muted conversation"
                              />
                            )}
                            {dmUnread > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
                                {dmUnread > 99 ? '99+' : dmUnread}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDmThread(t)}
                            aria-label={`Delete private message with ${t.otherUser.displayName}`}
                            title="Delete private message"
                            className="p-1.5 mr-1 rounded-md text-[var(--rn-text-muted)] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#EF4444] hover:bg-[#DC2626]/15 transition-opacity shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    });
                  })()
                )}
              </div>
            </>
          ) : (
            <>
              {/* Server header */}
              <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--rn-border)] shrink-0">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                    {activeServer ? activeServer.name : 'RelayNAS'}
                  </h2>
                  {activeServer && (
                    <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                      {activeServer.memberCount} member{activeServer.memberCount === 1 ? '' : 's'} · E2EE
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {activeServer &&
                    (effectivePermissions.manageBot ||
                      effectivePermissions.manageServer ||
                      effectivePermissions.manageRoles ||
                      effectivePermissions.timeoutMembers) && (
                      <button
                        type="button"
                        onClick={() => setServerSettingsTab('bot')}
                        aria-label="Server bot and automation"
                        title="Configure Server Bot, Auto-Mod & Reaction Roles"
                        className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-accent)] hover:bg-[var(--rn-hover)]"
                      >
                        <Bot className="w-4 h-4" />
                      </button>
                    )}
                  {activeServer && (
                    <button
                      type="button"
                      onClick={() => setServerSettingsTab('roles')}
                      aria-label="Server roles and settings"
                      title="Server settings, roles & custom reactions"
                      className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Close navigation drawer"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] md:hidden"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Mixed-Type Categories & Channels */}
              <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
                {!activeServer && (
                  <div className="px-2 py-4 space-y-3 text-xs text-[var(--rn-text-muted)]">
                    <p className="leading-relaxed">
                      {canUserCreateServer
                        ? 'No servers yet. Create an encrypted server or join one with an invite code.'
                        : 'No servers joined yet. Ask your administrator for an invite code or start a private DM.'}
                    </p>
                    {canUserCreateServer && (
                      <button
                        type="button"
                        onClick={() => setShowCreateServer(true)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Server</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowJoinServer(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Join with Invite</span>
                    </button>
                  </div>
                )}
                {activeServer && effectivePermissions.manageChannels && (
                  <div className="flex items-center gap-1.5 px-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCreateChannelConfig({ defaultType: 'text', defaultCategoryId: null })
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Channel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCategoryModalState({ mode: 'create' })}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] transition-colors"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>Category</span>
                    </button>
                  </div>
                )}

                {(() => {
                  const canReorder = effectivePermissions.manageChannels;

                  const renderChannelRow = (ch: ChannelItem) => {
                    const selected = ch.id === activeChannelId;
                    const isVoice = ch.type === 'voice';
                    const isForum = ch.type === 'forum';
                    const connectedHere = isVoice && ch.id === connectedVoiceChannelId;
                    const participants = isVoice ? voiceStates[ch.id] || [] : [];
                    const chUnread = unreadByChannel[ch.id] || 0;
                    const chMentions = mentionsByChannel[ch.id] || 0;
                    const isDropTarget = dropTargetKey === `ch:${ch.id}`;

                    return (
                      <div
                        key={ch.id}
                        draggable={canReorder}
                        onDragStart={(e) => {
                          if (!canReorder) return;
                          e.stopPropagation();
                          setDragItem({ kind: 'channel', id: ch.id });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', `channel:${ch.id}`);
                        }}
                        onDragOver={(e) => {
                          if (!canReorder || !dragItem || dragItem.kind !== 'channel') return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDropTargetKey(`ch:${ch.id}`);
                        }}
                        onDragLeave={() => {
                          if (dropTargetKey === `ch:${ch.id}`) setDropTargetKey(null);
                        }}
                        onDrop={(e) => {
                          if (!canReorder || !dragItem || dragItem.kind !== 'channel') return;
                          e.preventDefault();
                          e.stopPropagation();
                          handleDropOnChannel(ch);
                        }}
                        onDragEnd={() => {
                          setDragItem(null);
                          setDropTargetKey(null);
                        }}
                        data-testid={`channel-row-${ch.id}`}
                        onContextMenu={(e) => openChannelContextMenu(e, ch)}
                        className={`space-y-1 rounded-lg transition-colors ${
                          isDropTarget ? 'ring-1 ring-[var(--rn-accent)] bg-[var(--rn-accent)]/10' : ''
                        }`}
                      >
                        <div className="group/ch flex items-center gap-0.5">
                          {canReorder && (
                            <span
                              title="Drag to reorder channel"
                              className="p-0.5 text-[var(--rn-text-muted)] opacity-0 group-hover/ch:opacity-70 cursor-grab shrink-0"
                            >
                              <GripVertical className="w-3 h-3" />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onSelectChannel(ch.id);
                              if (
                                isVoice &&
                                !connectedHere &&
                                effectivePermissions.connectVoice &&
                                !isTimedOut
                              ) {
                                void onJoinVoiceChannel(ch.id);
                              }
                              setMobileNavOpen(false);
                            }}
                            className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2 py-2 rounded-lg text-sm transition-colors ${
                              selected
                                ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] font-medium'
                                : chUnread > 0
                                  ? 'text-[var(--rn-text-primary)] font-medium hover:bg-[var(--rn-hover)]'
                                  : 'text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {isVoice ? (
                                <Volume2
                                  className={`w-4 h-4 shrink-0 ${
                                    connectedHere
                                      ? 'text-[#16A34A]'
                                      : 'text-[var(--rn-text-muted)]'
                                  }`}
                                />
                              ) : isForum ? (
                                <MessagesSquare className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
                              ) : (
                                <Hash className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
                              )}
                              {ch.isPrivate && (
                                <Lock
                                  className="w-3 h-3 text-[#F59E0B] shrink-0"
                                  aria-label="Private channel"
                                />
                              )}
                              <span className="truncate">{ch.name}</span>
                            </span>

                            <span className="flex items-center gap-1.5 shrink-0">
                              {notificationPrefs.mutedChannelIds.includes(ch.id) && (
                                <BellOff
                                  className="w-3 h-3 text-[var(--rn-text-muted)]"
                                  aria-label="Muted channel"
                                />
                              )}
                              {chMentions > 0 ? (
                                <span
                                  aria-label={`${chMentions} unread mentions`}
                                  className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold font-mono flex items-center justify-center"
                                >
                                  @{chMentions}
                                </span>
                              ) : chUnread > 0 ? (
                                <span
                                  aria-label={`${chUnread} unread messages`}
                                  className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--rn-accent)]/25 text-[var(--rn-accent)] text-[10px] font-bold font-mono flex items-center justify-center"
                                >
                                  {chUnread > 99 ? '99+' : chUnread}
                                </span>
                              ) : isVoice && participants.length > 0 ? (
                                <span className="text-[11px] font-mono tabular-nums text-[var(--rn-text-muted)]">
                                  {participants.length}
                                </span>
                              ) : !isVoice && ch.autoDeleteMinutes && ch.autoDeleteMinutes > 0 ? (
                                <span
                                  title={`Auto-delete after ${formatRetentionLong(ch.autoDeleteMinutes)}`}
                                  className="inline-flex items-center gap-0.5 text-[11px] text-[#D97706] font-mono tabular-nums"
                                >
                                  <Clock className="w-2.5 h-2.5" />
                                  {formatRetentionShort(ch.autoDeleteMinutes)}
                                </span>
                              ) : !isVoice && ch.autoDeleteMinutes === 0 && activeServer?.autoDeleteMinutes && activeServer.autoDeleteMinutes > 0 ? (
                                <span
                                  title="Keep forever (overrides server auto-delete)"
                                  className="text-[10px] text-[#16A34A] font-mono"
                                >
                                  Keep
                                </span>
                              ) : null}
                            </span>
                          </button>

                          {effectivePermissions.manageChannels && (
                            <button
                              type="button"
                              onClick={() => setEditingChannel(ch)}
                              aria-label={`Edit channel ${ch.name}`}
                              title={`Edit ${ch.name}, auto-delete timer, privacy, or category`}
                              className="p-1.5 rounded-md text-[var(--rn-text-muted)] opacity-0 group-hover/ch:opacity-100 focus:opacity-100 hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-opacity shrink-0"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {isVoice && participants.length > 0 && (
                          <div className="pl-6 pr-2 space-y-1">
                            {participants.map((p) => (
                              <div
                                key={p.userId}
                                className="flex items-center justify-between gap-2 py-1 text-xs text-[var(--rn-text-secondary)]"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`rounded-full ${
                                      p.speaking ? 'ring-2 ring-[#16A34A]' : ''
                                    }`}
                                  >
                                    <CustomIconImg
                                      iconId={p.iconId}
                                      token={token}
                                      alt={p.displayName}
                                      fallbackText={p.displayName.slice(0, 2).toUpperCase()}
                                      fallbackBg={p.avatarColor}
                                      className="w-5 h-5 rounded-full text-[9px]"
                                    />
                                  </span>
                                  <span className="truncate">{p.displayName}</span>
                                </span>
                                <span className="flex items-center gap-1 shrink-0 text-[#EF4444]">
                                  {p.screenSharing && (
                                    <span
                                      data-testid="sidebar-voice-live-badge"
                                      className="px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[9px] font-bold uppercase tracking-wider leading-none"
                                    >
                                      LIVE
                                    </span>
                                  )}
                                  {p.deafened ? (
                                    <HeadphoneOff className="w-3 h-3" aria-label="Deafened" />
                                  ) : p.muted ? (
                                    <MicOff className="w-3 h-3" aria-label="Muted" />
                                  ) : null}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  };

                  return (
                    <>
                      {/* Uncategorized channels drop zone */}
                      {(groupedChannels.uncategorized.length > 0 || dragItem?.kind === 'channel') && (
                        <div
                          className={`space-y-1 rounded-lg transition-colors ${
                            dropTargetKey === 'cat:uncat'
                              ? 'ring-1 ring-[var(--rn-accent)] bg-[var(--rn-accent)]/10 p-1'
                              : ''
                          }`}
                          data-testid="category-uncategorized"
                          onDragOver={(e) => {
                            if (!canReorder || dragItem?.kind !== 'channel') return;
                            e.preventDefault();
                            setDropTargetKey('cat:uncat');
                          }}
                          onDragLeave={() => {
                            if (dropTargetKey === 'cat:uncat') setDropTargetKey(null);
                          }}
                          onDrop={(e) => {
                            if (!canReorder || dragItem?.kind !== 'channel') return;
                            e.preventDefault();
                            handleDropOnCategory(null);
                          }}
                        >
                          {groupedChannels.uncategorized.length === 0 && dragItem?.kind === 'channel' && (
                            <p className="px-2 py-1 text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                              Drop here for Uncategorized
                            </p>
                          )}
                          {groupedChannels.uncategorized.map((ch) => renderChannelRow(ch))}
                        </div>
                      )}

                      {/* Mixed-channel Categories */}
                      {groupedChannels.sections.map(({ category, channels }) => {
                        const collapsed = Boolean(collapsedCategories[category.id]);
                        const visibleChannels = collapsed
                          ? channels.filter(
                              (ch) => ch.id === activeChannelId || ch.id === connectedVoiceChannelId
                            )
                          : channels;
                        const isCatDropTarget = dropTargetKey === `cat:${category.id}`;

                        return (
                          <div
                            key={category.id}
                            draggable={canReorder}
                            onDragStart={(e) => {
                              if (!canReorder) return;
                              setDragItem({ kind: 'category', id: category.id });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', `category:${category.id}`);
                            }}
                            onDragOver={(e) => {
                              if (!canReorder || !dragItem) return;
                              e.preventDefault();
                              setDropTargetKey(`cat:${category.id}`);
                            }}
                            onDragLeave={() => {
                              if (dropTargetKey === `cat:${category.id}`) setDropTargetKey(null);
                            }}
                            onDrop={(e) => {
                              if (!canReorder || !dragItem) return;
                              e.preventDefault();
                              handleDropOnCategory(category.id);
                            }}
                            onDragEnd={() => {
                              setDragItem(null);
                              setDropTargetKey(null);
                            }}
                            className={`space-y-1 rounded-lg transition-colors ${
                              isCatDropTarget
                                ? 'ring-1 ring-[var(--rn-accent)] bg-[var(--rn-accent)]/10 p-1'
                                : ''
                            }`}
                            data-testid={`category-section-${category.id}`}
                          >
                            <div
                              onContextMenu={(e) => openCategoryContextMenu(e, category)}
                              className="group/cat px-1 pb-0.5 flex items-center justify-between gap-1"
                            >
                              <button
                                type="button"
                                onClick={() => toggleCategoryCollapsed(category.id)}
                                aria-expanded={!collapsed}
                                className="flex-1 min-w-0 flex items-center gap-1 py-1 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] transition-colors"
                              >
                                {collapsed ? (
                                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span className="truncate">{category.name}</span>
                              </button>

                              {activeServer && effectivePermissions.manageChannels && (
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCategoryModalState({ mode: 'edit', category })
                                    }
                                    aria-label={`Edit category ${category.name}`}
                                    title={`Rename or delete ${category.name}`}
                                    className="p-1 rounded text-[var(--rn-text-muted)] opacity-0 group-hover/cat:opacity-100 focus:opacity-100 hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-opacity"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCreateChannelConfig({
                                        defaultType: 'text',
                                        defaultCategoryId: category.id,
                                      })
                                    }
                                    aria-label={`Add channel to ${category.name}`}
                                    title={`Add text, forum, or voice channel to ${category.name}`}
                                    className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {!collapsed && channels.length === 0 ? (
                              <p className="px-2.5 py-1 text-[11px] text-[var(--rn-text-muted)]">
                                Empty category
                              </p>
                            ) : (
                              visibleChannels.map((ch) => renderChannelRow(ch))
                            )}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}

                {activeServer && (
                  <div className="pt-2 px-2">
                    <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                      E2EE text &amp; forums, Direct P2P voice &amp; screen share, custom reactions, and compressed NAS files.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Persistent Voice Connected Dock */}
          {connectedVoiceMeta && (() => {
            const connectedParticipants = connectedVoiceChannelId
              ? voiceStates[connectedVoiceChannelId] || []
              : [];
            const activeStreamCount =
              (localScreenStream ? 1 : 0) +
              connectedParticipants.filter(
                (p) =>
                  p.userId !== user.id &&
                  Boolean(remoteScreenStreams[p.userId]?.getVideoTracks().length)
              ).length;
            const viewingConnectedVoice =
              navMode === 'servers' &&
              activeChannel?.type === 'voice' &&
              activeChannel.id === connectedVoiceChannelId;
            return (
              <VoiceDockBar
                channelName={connectedVoiceMeta.channelName}
                serverName={connectedVoiceMeta.serverName}
                currentUserId={user.id}
                participants={connectedParticipants}
                muted={voiceMuted}
                deafened={voiceDeafened}
                pushToTalk={voiceAudioSettings.pushToTalk}
                pttKey={voiceAudioSettings.pttKey}
                pttActive={pttActive}
                isScreenSharing={Boolean(localScreenStream)}
                hasActiveStream={activeStreamCount > 0}
                miniPlayerHidden={
                  activeStreamCount > 0 && miniPlayerDismissed && !viewingConnectedVoice
                }
                audioSettings={voiceAudioSettings}
                noiseGateOpen={voiceNoiseGateOpen}
                onUpdateAudioSettings={onUpdateVoiceAudioSettings}
                onTestSpeakerOutput={onTestSpeakerOutput}
                onRestoreMiniPlayer={() => {
                  setMiniPlayerDismissed(false);
                  setMiniPlayerForcedOpen(true);
                }}
                onStopScreenShare={onStopScreenShare}
                onPeerVolumeChange={onSetPeerVolume}
                getPeerVolume={onGetPeerVolume}
                onFocusVoiceChannel={() => {
                  setMiniPlayerForcedOpen(false);
                  onFocusConnectedVoiceChannel();
                }}
                onToggleMute={onToggleVoiceMute}
                onToggleDeafen={onToggleVoiceDeafen}
                onLeaveVoice={onLeaveVoiceChannel}
              />
            );
          })()}

          {/* Admin Console shortcut banner (Always accessible to Admin!) */}
          {user.globalRole === 'admin' && (
            <div className="px-2.5 pb-2 pt-2">
              <button
                type="button"
                onClick={onOpenAdmin}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-accent)]/35 text-xs font-medium text-[var(--rn-accent)] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5" />
                  <span>Admin Console</span>
                </span>
                <span className="text-[11px] text-[var(--rn-text-muted)]">Open</span>
              </button>
            </div>
          )}

          {/* Desktop App quick folder buttons (visible when running inside the Rust Desktop App) */}
          {(() => {
            const rustHost = getRustDesktopHostInfo();
            if (!rustHost) return null;
            return (
              <div
                data-testid="desktop-folder-actions"
                className="px-2.5 pb-2 pt-1 grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    openRustConfigLocation();
                  }}
                  aria-label="Open config file location"
                  title={
                    rustHost.configPath
                      ? `Open config file location (${rustHost.configPath})`
                      : 'Open config file location'
                  }
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] transition-colors whitespace-nowrap"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                  <span>Config File</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openRustAppDirectory();
                  }}
                  aria-label="Open app directory"
                  title={
                    rustHost.appDir
                      ? `Open app directory (${rustHost.appDir})`
                      : 'Open app directory'
                  }
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] transition-colors whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                  <span>App Folder</span>
                </button>
              </div>
            );
          })()}

          {/* Self-service user dock with quick Presence & Custom Status popover */}
          <div className="relative px-3 py-3 border-t border-[var(--rn-border)] rn-panel-rail flex items-center justify-between gap-2 shrink-0">
            {showPresenceMenu && (
              <div
                role="dialog"
                aria-label="Set presence and custom status"
                className="absolute bottom-full left-2 right-2 mb-2 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-xl z-50 overflow-hidden"
              >
                <div
                  className="h-14 relative overflow-hidden"
                  style={{
                    background: buildBannerGradient(user.bannerColor, user.avatarColor),
                  }}
                >
                  {selfBannerUrl && (
                    <img
                      src={selfBannerUrl}
                      alt={`${user.displayName} banner`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-b from-black/10 to-black/50" />
                  <div className="absolute inset-x-3 bottom-2 flex items-center justify-between gap-2">
                    <span
                      style={
                        getProfileFontFamily(user.profileFont)
                          ? { fontFamily: getProfileFontFamily(user.profileFont) }
                          : undefined
                      }
                      className="text-xs font-semibold text-white drop-shadow truncate"
                    >
                      {user.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPresenceMenu(false)}
                      aria-label="Close presence menu"
                      className="p-1 rounded bg-black/40 text-white hover:bg-black/60"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="p-3 space-y-3">

                <div className="grid grid-cols-2 gap-1.5">
                  {(['online', 'idle', 'dnd', 'invisible'] as const).map((st) => {
                    const meta = PRESENCE_META[st];
                    const selected = (user.presenceStatus || 'online') === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={savingPresence}
                        onClick={() => void handleSavePresence(st)}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                          selected
                            ? 'border-[var(--rn-accent)] bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] font-medium'
                            : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                        <span className="truncate">{meta.label}</span>
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSavePresence(undefined, statusTextDraft);
                  }}
                  className="space-y-1.5"
                >
                  <label
                    htmlFor="dock-custom-status"
                    className="block text-[11px] text-[var(--rn-text-muted)]"
                  >
                    Custom status
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="dock-custom-status"
                      type="text"
                      maxLength={80}
                      value={statusTextDraft}
                      onChange={(e) => setStatusTextDraft(e.target.value)}
                      placeholder="Scrubbing tank01..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={savingPresence}
                      aria-label="Save custom status"
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </form>

                {/* Notification Preferences */}
                <div className="pt-2 border-t border-[var(--rn-border)] space-y-1.5">
                  <p className="text-[11px] font-medium text-[var(--rn-text-muted)]">
                    Alerts &amp; Sound (paused in Do Not Disturb)
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextEnabled = !notificationPrefs.desktopEnabled;
                        if (nextEnabled) {
                          await requestDesktopNotificationPermission();
                        }
                        onUpdateNotificationPrefs({
                          ...notificationPrefs,
                          desktopEnabled: nextEnabled,
                        });
                      }}
                      aria-pressed={notificationPrefs.desktopEnabled}
                      className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                        notificationPrefs.desktopEnabled
                          ? 'border-[var(--rn-accent)] bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                          : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-muted)]'
                      }`}
                    >
                      {notificationPrefs.desktopEnabled ? (
                        <Bell className="w-3 h-3 text-[var(--rn-accent)]" />
                      ) : (
                        <BellOff className="w-3 h-3" />
                      )}
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNotificationPrefs({
                          ...notificationPrefs,
                          soundEnabled: !notificationPrefs.soundEnabled,
                        })
                      }
                      aria-pressed={notificationPrefs.soundEnabled}
                      className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                        notificationPrefs.soundEnabled
                          ? 'border-[var(--rn-accent)] bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                          : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-muted)]'
                      }`}
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Chime</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPresenceMenu(false);
                      setShowAccountModal(true);
                    }}
                    className="w-full py-1.5 rounded-lg bg-[var(--rn-bg-main)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)]"
                  >
                    Full Account &amp; Theme Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPresenceMenu(false);
                      setShowDesktopAppModal(true);
                    }}
                    className="w-full py-1.5 rounded-lg bg-[var(--rn-bg-main)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-accent)] flex items-center justify-center gap-1.5"
                  >
                    {isAndroidDevice() ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <Monitor className="w-3.5 h-3.5" />
                    )}
                    <span>Get Desktop &amp; Android Apps</span>
                  </button>
                </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowPresenceMenu((v) => !v)}
              aria-label="Set presence and status"
              aria-expanded={showPresenceMenu}
              className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90"
            >
              <div className="relative shrink-0">
                <CustomIconImg
                  iconId={user.iconId}
                  token={token}
                  alt={user.displayName}
                  fallbackText={user.displayName.slice(0, 2).toUpperCase()}
                  fallbackBg={user.avatarColor}
                  className="w-8 h-8 rounded-full text-xs"
                />
                <span
                  title={PRESENCE_META[user.presenceStatus || 'online']?.label}
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--rn-bg-rail)] ${
                    PRESENCE_META[user.presenceStatus || 'online']?.dotClass || 'bg-[#16A34A]'
                  }`}
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
                  {user.displayName}
                </p>
                <p
                  data-testid="dock-status-label"
                  className="text-[11px] text-[var(--rn-text-muted)] truncate"
                >
                  {user.customStatus ||
                    PRESENCE_META[user.presenceStatus || 'online']?.label ||
                    (user.globalRole === 'admin'
                      ? 'Administrator'
                      : user.globalRole === 'user_plus'
                        ? 'User+'
                        : `@${user.username}`)}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowAccountModal(true)}
                aria-label="Account and color scheme settings"
                title="Profile, Custom Icon & Color Scheme"
                className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sign out"
                title="Sign out"
                className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[var(--rn-hover)]"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Main Chat Column */}
      <main className="relative z-10 flex-1 flex flex-col min-w-0 rn-panel-main">
        {/* Top Header */}
        <header className="min-h-14 rn-safe-top px-3 sm:px-6 border-b border-[var(--rn-border)] rn-panel-surface flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open server and channel menu"
              className="p-2 -ml-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] md:hidden shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            {navMode === 'dms' ? (
              <div className="flex items-center gap-2.5 min-w-0">
                {activeDmThread ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setProfileModalUserId(activeDmThread.otherUser.id)}
                      aria-label={`View profile of ${activeDmThread.otherUser.displayName}`}
                      className="flex items-center gap-2.5 min-w-0 hover:opacity-90 rounded-lg py-0.5 text-left"
                    >
                      <CustomIconImg
                        iconId={activeDmThread.otherUser.iconId}
                        token={token}
                        alt={activeDmThread.otherUser.displayName}
                        fallbackText={activeDmThread.otherUser.displayName.slice(0, 2).toUpperCase()}
                        fallbackBg={activeDmThread.otherUser.avatarColor}
                        className="w-6 h-6 rounded-full text-[10px]"
                      />
                      <h1 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate hover:underline">
                        {activeDmThread.otherUser.displayName}
                      </h1>
                      <span className="text-xs text-[var(--rn-text-muted)] hidden sm:inline">
                        @{activeDmThread.otherUser.username}
                      </span>
                    </button>

                    {editingDmTitle ? (
                      <form onSubmit={handleSaveDmTitle} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={dmTitleDraft}
                          onChange={(e) => setDmTitleDraft(e.target.value)}
                          placeholder="Chat topic..."
                          maxLength={60}
                          autoFocus
                          aria-label="Direct message conversation title"
                          className="w-32 sm:w-44 px-2 py-1 text-xs rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-accent)] text-[var(--rn-text-primary)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save conversation title"
                          className="p-1 rounded-md bg-[var(--rn-accent)] text-white"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDmTitle(false)}
                          aria-label="Cancel rename"
                          className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        {activeDmThread.title && (
                          <span className="text-xs text-[var(--rn-text-secondary)] truncate hidden md:inline">
                            · {activeDmThread.title}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setDmTitleDraft(activeDmThread.title || '');
                            setEditingDmTitle(true);
                          }}
                          title="Label / rename this DM conversation"
                          aria-label="Rename direct message conversation"
                          className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onStartDmWithUser(activeDmThread.otherUser.id, { createNew: true })
                          }
                          title={`Start another separate private chat with ${activeDmThread.otherUser.displayName}`}
                          aria-label={`Start another private chat with ${activeDmThread.otherUser.displayName}`}
                          data-testid="start-another-dm-btn"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] shrink-0 whitespace-nowrap"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                          <span className="hidden sm:inline">New Chat</span>
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <MessageSquare className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                    <h1 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                      Direct Messages
                    </h1>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  {activeChannel?.type === 'voice' ? (
                    <Volume2 className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                  ) : activeChannel?.type === 'forum' ? (
                    <MessagesSquare className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                  ) : (
                    <Hash className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
                  )}
                  <h1 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                    {activeChannel
                      ? activeChannel.name
                      : activeServer
                        ? 'Select a channel'
                        : 'RelayNAS Workspace'}
                  </h1>
                </div>
                {activeChannel?.topic && (
                  <>
                    <span className="hidden lg:inline text-[var(--rn-text-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <p className="hidden lg:block text-xs text-[var(--rn-text-muted)] truncate">
                      {activeChannel.topic}
                    </p>
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* In-App 1-Tap PWA Install button (auto-hides in standalone/native Android mode) */}
            {pwaInstallState.canInstall && !pwaInstallState.isInstalled && !isAndroidNativeApp() && (
              <button
                type="button"
                onClick={() => void triggerPwaInstall()}
                aria-label="Install RelayNAS app"
                data-testid="header-pwa-install-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {/* Client-side decrypted message search */}
            {(navMode === 'dms'
              ? Boolean(activeDmThread)
              : Boolean(activeServer && activeChannel && activeChannel.type === 'text')) && (
              <div className="flex items-center gap-1.5">
                {showSearchBar ? (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] focus-within:border-[var(--rn-accent)]">
                    <Search className="w-3.5 h-3.5 text-[var(--rn-text-muted)] shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search decrypted..."
                      aria-label="Search decrypted messages"
                      autoFocus
                      className="w-32 sm:w-44 bg-transparent text-xs text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none"
                    />
                    {trimmedSearch && (
                      <span className="text-[10px] font-mono tabular-nums text-[var(--rn-text-muted)] whitespace-nowrap">
                        {navMode === 'dms'
                          ? `${visibleDmMessages.length}/${dmMessages.length}`
                          : `${visibleChannelMessages.length}/${messages.length}`}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setShowSearchBar(false);
                      }}
                      aria-label="Close message search"
                      className="text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSearchBar(true)}
                    aria-label="Search decrypted messages"
                    title="Search decrypted messages in this conversation"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {/* Per-channel / per-DM mute toggle */}
            {((navMode === 'dms' && activeDmThread) || (navMode === 'servers' && activeChannel)) && (() => {
              const targetId = navMode === 'dms' ? activeDmThread!.id : activeChannel!.id;
              const isMuted =
                navMode === 'dms'
                  ? notificationPrefs.mutedDmIds.includes(targetId)
                  : notificationPrefs.mutedChannelIds.includes(targetId);
              return (
                <button
                  type="button"
                  onClick={() => toggleMuteTarget(navMode === 'dms' ? 'dm' : 'channel', targetId)}
                  aria-label={
                    isMuted
                      ? 'Unmute notifications for this conversation'
                      : 'Mute notifications for this conversation'
                  }
                  aria-pressed={isMuted}
                  data-testid="toggle-channel-mute"
                  title={
                    isMuted
                      ? 'Notifications muted — click to unmute'
                      : 'Mute notifications for this channel'
                  }
                  className={`p-2 rounded-lg transition-colors ${
                    isMuted
                      ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                      : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                  }`}
                >
                  {isMuted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                </button>
              );
            })()}

            {(navMode === 'dms' ? activeDmKey : activeChannel?.type !== 'voice' ? activeRoomKey : undefined) && (
              <div className="hidden md:flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)]">
                <Lock className="w-3.5 h-3.5 text-[#16A34A]" />
                <span className="whitespace-nowrap">AES-256-GCM</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {(navMode === 'dms' ? activeDmKey : activeRoomKey)!.fingerprint.slice(0, 8)}
                </span>
              </div>
            )}

            {navMode === 'servers' && activeServer && activeChannel && activeChannel.type !== 'voice' && (() => {
              const eff = describeChannelEffectiveRetention(
                activeChannel.autoDeleteMinutes,
                activeServer.autoDeleteMinutes
              );
              const isTimerActive = eff.effectiveMinutes !== null && eff.effectiveMinutes > 0;
              const badgeLabel = isTimerActive
                ? eff.shortLabel
                : eff.effectiveMinutes === 0
                  ? 'Keep'
                  : 'Default';
              if (effectivePermissions.manageChannels) {
                return (
                  <button
                    type="button"
                    onClick={() => setEditingChannel(activeChannel)}
                    aria-label={`Set auto-delete timer for ${activeChannel.name}`}
                    title={`Auto-delete: ${eff.longLabel} — click to change for #${activeChannel.name}`}
                    data-testid="channel-retention-button"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                      isTimerActive
                        ? 'bg-[#D97706]/15 text-[#F59E0B] hover:bg-[#D97706]/25'
                        : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono tabular-nums hidden sm:inline">{badgeLabel}</span>
                  </button>
                );
              }
              return isTimerActive ? (
                <div
                  title={`Auto-delete: ${eff.longLabel}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#D97706]/15 text-[#F59E0B] text-xs font-mono tabular-nums"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{badgeLabel}</span>
                </div>
              ) : null;
            })()}

            {navMode === 'dms' && activeDmThread && (() => {
              const dmMinutes = activeDmThread.autoDeleteMinutes;
              const isTimerActive = typeof dmMinutes === 'number' && dmMinutes > 0;
              const dmBadgeLabel = isTimerActive ? formatRetentionShort(dmMinutes) : 'Keep';
              return (
                <>
                  <button
                    type="button"
                    onClick={openDmRetentionModal}
                    aria-label="Set auto-delete cleanup time for this private message"
                    title={
                      isTimerActive
                        ? `Auto-delete: ${formatRetentionLong(dmMinutes)} — click to change`
                        : 'Set auto-delete cleanup timer for this private message'
                    }
                    data-testid="dm-retention-btn"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                      isTimerActive
                        ? 'bg-[#D97706]/15 text-[#F59E0B] hover:bg-[#D97706]/25'
                        : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono tabular-nums hidden sm:inline">{dmBadgeLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteDmThread(activeDmThread)}
                    aria-label="Delete private message conversation"
                    title="Delete private message conversation"
                    data-testid="dm-delete-btn"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/15 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              );
            })()}

            {/* Channel / DM Media & Files Drawer toggle */}
            {((navMode === 'dms' && activeDmThread) ||
              (navMode === 'servers' && activeChannel && activeChannel.type !== 'voice')) && (
              <button
                type="button"
                onClick={() => {
                  setShowMediaDrawer((prev) => {
                    const next = !prev;
                    if (next && typeof window !== 'undefined' && window.innerWidth < 1536) {
                      setShowMembers(false);
                    }
                    return next;
                  });
                }}
                aria-label={showMediaDrawer ? 'Hide media and files drawer' : 'Show media and files drawer'}
                aria-pressed={showMediaDrawer}
                title="Browse all shared images, videos, and files"
                data-testid="toggle-media-drawer-button"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  showMediaDrawer
                    ? 'bg-[var(--rn-accent)] text-white'
                    : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">Files</span>
              </button>
            )}

            {navMode === 'servers' && activeServer && (
              <>
                {(!activeChannel || activeChannel.type === 'text') && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPinnedOnly(false);
                      setShowPinnedDrawer((v) => !v);
                    }}
                    aria-label="Open pinned messages drawer"
                    aria-pressed={showPinnedDrawer}
                    data-testid="channel-pins-drawer-btn"
                    title="View pinned messages"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                      showPinnedDrawer
                        ? 'bg-[var(--rn-accent)] text-white'
                        : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span className="font-mono tabular-nums">{pinnedCount}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowMembers((v) => {
                      const next = !v;
                      if (next && typeof window !== 'undefined' && window.innerWidth < 1536) {
                        setShowMediaDrawer(false);
                      }
                      return next;
                    });
                  }}
                  aria-label={showMembers ? 'Hide member list' : 'Show member list'}
                  aria-pressed={showMembers}
                  className={`p-2 rounded-lg transition-colors ${
                    showMembers
                      ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                      : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                  }`}
                >
                  <Users className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </header>

        {connectedVoiceChannelId &&
          voiceAudioBlocked &&
          !(
            navMode === 'servers' &&
            activeChannel?.type === 'voice' &&
            activeChannel?.id === connectedVoiceChannelId
          ) && (
            <div
              role="status"
              data-testid="voice-autoplay-banner"
              className="px-4 py-2 bg-[#F59E0B]/15 border-b border-[#F59E0B]/35 text-xs text-[#FCD34D] flex flex-wrap items-center justify-between gap-2 shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Volume2 className="w-4 h-4 shrink-0 text-[#F59E0B]" />
                <span>Voice audio was paused by your browser autoplay policy.</span>
              </div>
              <button
                type="button"
                onClick={() => void onUnlockVoiceAudio()}
                data-testid="enable-voice-audio-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#F59E0B] hover:bg-[#D97706] text-black font-semibold text-xs shrink-0 transition-colors"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Click to enable audio</span>
              </button>
            </div>
          )}

        <div className="flex-1 flex min-h-0">
          {navMode === 'servers' && !activeServer ? (
            <div
              data-testid="empty-workspace-state"
              className="flex-1 flex items-center justify-center p-6"
            >
              <div className="max-w-lg w-full rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-8 space-y-5">
                <div className="w-11 h-11 rounded-xl bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-[var(--rn-text-primary)] tracking-tight">
                    Your RelayNAS workspace is empty
                  </h2>
                  <p className="mt-2 text-sm text-[var(--rn-text-secondary)] leading-relaxed">
                    {user.globalRole === 'admin'
                      ? 'This fresh TrueNAS deployment starts completely empty with zero demo data. Create your first encrypted server or open the Admin Console to provision User and User+ accounts.'
                      : user.globalRole === 'user_plus'
                        ? 'Your User+ role lets you create and own encrypted servers, or you can join an existing server with an invite code.'
                        : 'You are not in any servers yet. Join a server using an invite code from your administrator, or start a private end-to-end encrypted direct message.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {canUserCreateServer && (
                    <button
                      type="button"
                      onClick={() => setShowCreateServer(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Create First Server</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowJoinServer(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                  >
                    <Compass className="w-4 h-4" />
                    <span>Join with Invite Code</span>
                  </button>
                  {user.globalRole === 'admin' && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-bg-main)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      <span>Open Admin Console</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : navMode === 'servers' && activeChannel?.type === 'voice' ? (
            <VoiceChannelView
              channel={activeChannel}
              token={token}
              currentUser={user}
              participants={voiceStates[activeChannel.id] || []}
              serverVoiceChannels={(activeServer?.channels || []).filter(
                (c) => c.type === 'voice'
              )}
              canModerateVoice={
                isAdminOrOwner ||
                effectivePermissions.muteMembers ||
                effectivePermissions.deafenMembers ||
                effectivePermissions.moveMembers ||
                effectivePermissions.timeoutMembers ||
                effectivePermissions.kickMembers ||
                effectivePermissions.manageChannels
              }
              connectedChannelId={connectedVoiceChannelId}
              muted={voiceMuted}
              deafened={voiceDeafened}
              micStatus={micStatus}
              micNotice={micNotice}
              canConnectVoice={effectivePermissions.connectVoice}
              isTimedOut={isTimedOut}
              voiceError={voiceError}
              audioPlaybackBlocked={voiceAudioBlocked}
              onUnlockAudioPlayback={onUnlockVoiceAudio}
              iceConfig={voiceIceConfig}
              audioSettings={voiceAudioSettings}
              pttActive={pttActive}
              voiceInputLevel={voiceInputLevel}
              noiseGateOpen={voiceNoiseGateOpen}
              micTestActive={micTestActive}
              onToggleMicTest={onToggleMicTest}
              onTestSpeakerOutput={onTestSpeakerOutput}
              onModerateVoice={onModerateVoice}
              onUpdateAudioSettings={onUpdateVoiceAudioSettings}
              onJoinVoice={onJoinVoiceChannel}
              onLeaveVoice={onLeaveVoiceChannel}
              onToggleMute={onToggleVoiceMute}
              onToggleDeafen={onToggleVoiceDeafen}
              onPeerVolumeChange={onSetPeerVolume}
              getPeerVolume={onGetPeerVolume}
              localScreenStream={localScreenStream}
              localScreenPreset={localScreenPreset}
              remoteScreenStreams={remoteScreenStreams}
              peerDiagnostics={peerDiagnostics}
              streamVolume={streamVolume}
              streamAudioMuted={streamAudioMuted}
              onStreamVolumeChange={handleStreamVolumeChange}
              onToggleStreamAudioMuted={() => setStreamAudioMuted((m) => !m)}
              onPopOutMiniPlayer={(targetUserId) => {
                setMiniPlayerFocusedUserId(targetUserId);
                setMiniPlayerDismissed(false);
                setMiniPlayerForcedOpen(true);
              }}
              onOpenDesktopApp={() => setShowDesktopAppModal(true)}
              onStartScreenShare={onStartScreenShare}
              onStopScreenShare={onStopScreenShare}
              onChangeScreenShareQuality={onChangeScreenShareQuality}
            />
          ) : navMode === 'servers' && activeChannel?.type === 'forum' ? (
            <ForumChannelView
              channel={activeChannel}
              token={token}
              user={user}
              roomKey={activeRoomKey}
              effectivePermissions={effectivePermissions}
              isTimedOut={isTimedOut}
              members={members}
              roles={activeServer?.roles || []}
              threads={forumThreads}
              activeThreadId={activeForumThreadId}
              posts={forumPosts}
              customReactions={customReactions}
              onOpenLightbox={setLightboxAttachment}
              onOpenUserProfile={setProfileModalUserId}
              onSelectThread={onSelectForumThread}
              onRefreshThreads={onRefreshForumThreads}
              onRefreshPosts={onRefreshForumPosts}
              onMediaChanged={() => setMediaRefreshKey((k) => k + 1)}
            />
          ) : (
            /* Feed + Composer (Text channels & Direct Messages) with Drag-and-Drop upload */
            <div
              className="relative flex-1 flex flex-col min-w-0"
              onDragEnter={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                dragDepthRef.current += 1;
                setIsDraggingFiles(true);
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDragLeave={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                if (dragDepthRef.current === 0) {
                  setIsDraggingFiles(false);
                }
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                dragDepthRef.current = 0;
                setIsDraggingFiles(false);
                const dropped = Array.from(e.dataTransfer.files || []);
                if (dropped.length > 0) {
                  void uploadFilesToActiveTarget(dropped);
                }
              }}
            >
              {isDraggingFiles && (
                <div
                  data-testid="file-drop-overlay"
                  className="pointer-events-none absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-[var(--rn-accent)] bg-[var(--rn-bg-main)]/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-center p-6"
                >
                  <div className="w-12 h-12 rounded-xl bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-[var(--rn-text-primary)]">
                    Drop files to gzip-compress &amp; attach to NAS
                  </p>
                  <p className="text-xs text-[var(--rn-text-muted)]">
                    Images, videos, audio, and archives stream directly to your TrueNAS dataset.
                  </p>
                </div>
              )}
              <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                  ref={chatScrollRef}
                  onScroll={handleChatViewportScroll}
                  data-testid="chat-scroll-viewport"
                  className="flex-1 overflow-y-auto px-4 sm:px-6 py-5"
                >
                  <div
                    ref={chatContentRef}
                    className={
                      messageLayout === 'compact'
                        ? 'space-y-1.5'
                        : messageLayout === 'glass'
                          ? 'space-y-2.5'
                          : 'space-y-5'
                    }
                  >
              {navMode === 'dms' ? (
                !activeDmThread ? (
                  <div className="py-12 max-w-md">
                    <div className="w-10 h-10 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-accent)]">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <h2 className="mt-4 text-lg font-semibold text-[var(--rn-text-primary)]">
                      Private Direct Messages
                    </h2>
                    <p className="mt-1.5 text-sm text-[var(--rn-text-muted)] leading-relaxed">
                      Start a private 1-on-1 end-to-end encrypted conversation with any registered
                      member on your TrueNAS server.
                    </p>
                    <button
                      type="button"
                      onClick={openDmDirectory}
                      className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Start a Conversation</span>
                    </button>
                  </div>
                ) : visibleDmMessages.length === 0 ? (
                  <div className="py-12 max-w-md">
                    {trimmedSearch ? (
                      <>
                        <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                          No matching private messages
                        </h2>
                        <p className="mt-1 text-sm text-[var(--rn-text-muted)]">
                          No decrypted messages matched “{trimmedSearch}”.
                        </p>
                      </>
                    ) : (
                      <>
                        <CustomIconImg
                          iconId={activeDmThread.otherUser.iconId}
                          token={token}
                          alt={activeDmThread.otherUser.displayName}
                          fallbackText={activeDmThread.otherUser.displayName.slice(0, 2).toUpperCase()}
                          fallbackBg={activeDmThread.otherUser.avatarColor}
                          className="w-12 h-12 rounded-full text-sm"
                        />
                        <h2 className="mt-4 text-lg font-semibold text-[var(--rn-text-primary)]">
                          {activeDmThread.otherUser.displayName}
                        </h2>
                        <p className="mt-1.5 text-sm text-[var(--rn-text-muted)] leading-relaxed">
                          This is the beginning of your private AES-256-GCM encrypted conversation with{' '}
                          @{activeDmThread.otherUser.username}.
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  visibleDmMessages.map((msg) => {
                    const plaintext = decryptedDmMap[msg.id] ?? 'Decrypting...';
                    const visibleText = resolveVisibleMessageText(plaintext, msg.attachments.length);
                    const replyPreview = getMessagePreviewText(plaintext, msg.attachments.length);
                    const timeStr = new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const canEdit = msg.authorId === user.id;
                    const canDelete = msg.authorId === user.id || user.globalRole === 'admin';
                    const inspecting = inspectedMsgId === msg.id;
                    const isEditing = editingMsgId === msg.id;
                    const repliedMsg = msg.replyToMessageId
                      ? dmMessageById.get(msg.replyToMessageId)
                      : undefined;
                    const repliedPlain = msg.replyToMessageId
                      ? decryptedDmMap[msg.replyToMessageId] || ''
                      : '';
                    const repliedPreview = repliedMsg
                      ? getMessagePreviewText(repliedPlain, repliedMsg.attachments.length)
                      : '';
                    const parsedFwd = parseForwardedPayload(visibleText);
                    const authorFontFamily = getProfileFontFamily(msg.authorProfileFont);
                    const showUnreadDividerHere = msg.id === firstUnreadDividerMsgId;
                    const partnerReadInfo = activeDmThread
                      ? readStates.dmPartnerReads[activeDmThread.id]
                      : undefined;
                    const dmReadStatus = activeDmThread
                      ? getDmMessageReadStatus({
                          isOwnMessage: msg.authorId === user.id,
                          messageCreatedAt: msg.createdAt,
                          selfReadReceiptsEnabled: user.dmReadReceipts !== false,
                          otherReadReceiptsEnabled:
                            (partnerReadInfo?.enabled ?? activeDmThread.otherUser.dmReadReceipts) !== false,
                          otherLastReadAt: partnerReadInfo?.lastReadAt ?? null,
                        })
                      : null;

                    return (
                      <React.Fragment key={msg.id}>
                        {showUnreadDividerHere && (
                          <div
                            data-testid="unread-messages-divider"
                            role="separator"
                            aria-label="New unread messages"
                            className="flex items-center gap-3 my-3 select-none"
                          >
                            <div className="flex-1 h-px bg-[#EF4444]/70" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#EF4444]">
                              New Messages
                            </span>
                            <button
                              type="button"
                              onClick={handleDismissUnreadDivider}
                              className="text-[10px] font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] underline-offset-2 hover:underline"
                            >
                              Mark as read
                            </button>
                            <div className="flex-1 h-px bg-[#EF4444]/70" />
                          </div>
                        )}
                      <article
                        id={`msg-${msg.id}`}
                        onContextMenu={(e) => {
                          if (isEditing || shouldIgnoreContextMenuTarget(e.target as HTMLElement | null)) {
                            return;
                          }
                          e.preventDefault();
                          setAppContextMenu(null);
                          setMessageContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            scope: 'dm',
                            messageId: msg.id,
                            authorDisplayName: msg.authorDisplayName,
                            plaintext: visibleText,
                            attachments: msg.attachments,
                            createdAt: msg.createdAt,
                            editedAt: msg.editedAt ?? null,
                            isPinned: false,
                            canReact: true,
                            canReply: true,
                            canEdit,
                            canPin: false,
                            canDelete,
                          });
                        }}
                        className={`group flex items-start transition-colors rn-radius ${
                          messageLayout === 'glass'
                            ? 'gap-3.5 rn-msg-glass px-3.5 py-2.5 shadow-xs'
                            : messageLayout === 'compact'
                              ? 'gap-2 hover:bg-[var(--rn-hover)] -mx-2 px-2 py-0.5'
                              : 'gap-3.5 hover:bg-[var(--rn-hover)] -mx-2 px-2 py-1.5'
                        } ${
                          highlightedMsgId === msg.id || messageContextMenu?.messageId === msg.id
                            ? 'ring-1 ring-[var(--rn-accent)] bg-[var(--rn-accent)]/10'
                            : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setProfileModalUserId(msg.authorId)}
                          onContextMenu={(e) =>
                            openMemberContextMenu(e, {
                              userId: msg.authorId,
                              username: msg.authorUsername,
                              displayName: msg.authorDisplayName,
                            })
                          }
                          aria-label={`View profile of ${msg.authorDisplayName}`}
                          className="rounded-full shrink-0 mt-0.5 hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--rn-accent)]"
                        >
                          <CustomIconImg
                            iconId={msg.authorIconId}
                            token={token}
                            alt={msg.authorDisplayName}
                            fallbackText={msg.authorDisplayName.slice(0, 2).toUpperCase()}
                            fallbackBg={msg.authorAvatarColor}
                            className={
                              messageLayout === 'compact'
                                ? 'w-5 h-5 rounded-full text-[9px]'
                                : 'w-9 h-9 rounded-full text-xs'
                            }
                          />
                        </button>
                        <div className="flex-1 min-w-0">
                          {msg.replyToMessageId && (
                            <button
                              type="button"
                              onClick={() => jumpToMessage(msg.replyToMessageId!)}
                              className="mb-1 flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] max-w-full"
                            >
                              <CornerDownRight className="w-3.5 h-3.5 shrink-0 text-[var(--rn-accent)]" />
                              <span className="font-medium shrink-0">
                                {repliedMsg ? repliedMsg.authorDisplayName : 'Original message'}
                              </span>
                              <span className="truncate opacity-80">
                                {repliedMsg
                                  ? repliedPreview.slice(0, 90)
                                  : 'Deleted or unavailable'}
                              </span>
                            </button>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
                              <button
                                type="button"
                                onClick={() => setProfileModalUserId(msg.authorId)}
                                onContextMenu={(e) =>
                                  openMemberContextMenu(e, {
                                    userId: msg.authorId,
                                    username: msg.authorUsername,
                                    displayName: msg.authorDisplayName,
                                  })
                                }
                                style={authorFontFamily ? { fontFamily: authorFontFamily } : undefined}
                                className="font-semibold text-[var(--rn-text-primary)] text-sm hover:underline text-left"
                              >
                                {msg.authorDisplayName}
                              </button>
                              <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
                              <time className="text-[var(--rn-text-muted)] font-mono tabular-nums">
                                {timeStr}
                              </time>
                              {dmReadStatus && (
                                <span
                                  data-testid={`dm-read-receipt-${msg.id}`}
                                  data-read-status={dmReadStatus}
                                  title={dmReadStatus === 'read' ? 'Read' : 'Sent'}
                                  aria-label={dmReadStatus === 'read' ? 'Read' : 'Sent'}
                                  className={`inline-flex items-center ${
                                    dmReadStatus === 'read'
                                      ? 'text-[var(--rn-accent)]'
                                      : 'text-[var(--rn-text-muted)]'
                                  }`}
                                >
                                  {dmReadStatus === 'read' ? (
                                    <CheckCheck className="w-3.5 h-3.5" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              )}
                              {msg.editedAt && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    activeDmThread &&
                                    setEditHistoryTarget({
                                      scope: 'dm',
                                      parentId: activeDmThread.id,
                                      messageId: msg.id,
                                      authorDisplayName: msg.authorDisplayName,
                                      currentPlaintext: visibleText,
                                      currentEditedAt: msg.editedAt ?? null,
                                      createdAt: msg.createdAt,
                                    })
                                  }
                                  title={`Edited ${new Date(msg.editedAt).toLocaleString()} — click to view edit history`}
                                  aria-label="View private message edit history"
                                  className="text-[11px] text-[var(--rn-text-muted)] hover:text-[var(--rn-accent)] hover:underline cursor-pointer"
                                >
                                  (edited{msg.editCount && msg.editCount > 1 ? ` ×${msg.editCount}` : ''})
                                </button>
                              )}
                              {msg.expiresAt && (
                                <>
                                  <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
                                  <span
                                    className="inline-flex items-center gap-1 text-[#D97706] tabular-nums"
                                    title={`Auto-deletes ${new Date(msg.expiresAt).toLocaleString()}`}
                                  >
                                    <Clock className="w-3 h-3" />
                                    <span>Auto-delete</span>
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTarget({
                                    id: msg.id,
                                    authorDisplayName: msg.authorDisplayName,
                                    preview: replyPreview.slice(0, 80),
                                  });
                                  composerInputRef.current?.focus();
                                }}
                                aria-label="Reply to private message"
                                title="Reply"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                              {activeDmThread && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForwardSource({
                                      plaintext: visibleText,
                                      sourceLabel: `DM with ${activeDmThread.otherUser.displayName}`,
                                      attachments: msg.attachments,
                                      currentTargetScope: 'dm',
                                      currentTargetId: activeDmThread.id,
                                    })
                                  }
                                  aria-label="Forward private message"
                                  title="Forward message"
                                  className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                                >
                                  <Forward className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {msg.editedAt && activeDmThread && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditHistoryTarget({
                                      scope: 'dm',
                                      parentId: activeDmThread.id,
                                      messageId: msg.id,
                                      authorDisplayName: msg.authorDisplayName,
                                      currentPlaintext: visibleText,
                                      currentEditedAt: msg.editedAt ?? null,
                                      createdAt: msg.createdAt,
                                    })
                                  }
                                  aria-label="Open edit history"
                                  title="Edit history"
                                  className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                                >
                                  <History className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(msg.id);
                                    setEditingDraft(visibleText);
                                  }}
                                  aria-label="Edit private message"
                                  title="Edit message"
                                  className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPickerMsgId(pickerMsgId === msg.id ? null : msg.id)}
                                aria-label="Add reaction to private message"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <SmilePlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setInspectedMsgId(inspecting ? null : msg.id)}
                                aria-label="Inspect DM encryption"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMessage(msg.id, true)}
                                  aria-label="Delete private message"
                                  className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/15"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="mt-1.5 space-y-2">
                              <textarea
                                rows={Math.min(6, Math.max(2, editingDraft.split('\n').length))}
                                value={editingDraft}
                                onChange={(e) => setEditingDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    setEditingMsgId(null);
                                    setEditingDraft('');
                                    return;
                                  }
                                  const action = classifyComposerKeyAction({
                                    key: e.key,
                                    code: e.code,
                                    shiftKey: e.shiftKey,
                                    ctrlKey: e.ctrlKey,
                                    altKey: e.altKey,
                                    metaKey: e.metaKey,
                                    isComposing: e.nativeEvent.isComposing,
                                  });
                                  if (action === 'submit') {
                                    e.preventDefault();
                                    void handleSaveMessageEdit(msg.id, true);
                                  }
                                }}
                                aria-label="Edit message text"
                                className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-accent)] text-[var(--rn-text-primary)] focus:outline-none"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={savingEdit || !editingDraft.trim()}
                                  onClick={() => void handleSaveMessageEdit(msg.id, true)}
                                  className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{savingEdit ? 'Saving...' : 'Save'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(null);
                                    setEditingDraft('');
                                  }}
                                  className="px-2.5 py-1 rounded-md text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : parsedFwd.isForwarded ? (
                            <div className="mt-1 space-y-1.5" data-testid={`forwarded-message-${msg.id}`}>
                              {parsedFwd.note && (
                                <MessageMarkdown
                                  text={parsedFwd.note}
                                  currentUsername={user.username}
                                  searchQuery={trimmedSearch}
                                />
                              )}
                              <div className="rounded-lg border border-[var(--rn-border)] border-l-2 border-l-[var(--rn-accent)] bg-[var(--rn-bg-surface)]/75 px-3 py-2">
                                <p className="text-[11px] font-medium text-[var(--rn-text-muted)] flex items-center gap-1.5 mb-1">
                                  <Forward className="w-3 h-3 text-[var(--rn-accent)] shrink-0" />
                                  <span>
                                    {parsedFwd.sourceLabel
                                      ? `Forwarded from ${parsedFwd.sourceLabel}`
                                      : 'Forwarded'}
                                  </span>
                                </p>
                                {parsedFwd.body.trim().length > 0 && (
                                  <MessageMarkdown
                                    text={parsedFwd.body}
                                    currentUsername={user.username}
                                    searchQuery={trimmedSearch}
                                  />
                                )}
                              </div>
                            </div>
                          ) : visibleText.length > 0 ? (
                            <div className="mt-1">
                              <MessageMarkdown
                                text={visibleText}
                                currentUsername={user.username}
                                searchQuery={trimmedSearch}
                              />
                            </div>
                          ) : null}

                          {pickerMsgId === msg.id && renderReactionPicker(msg.id, true)}

                          {inspecting && (
                            <div className="mt-2.5 p-3 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] font-mono text-[11px] text-[var(--rn-text-muted)] space-y-1">
                              <p className="text-[#16A34A] font-sans font-medium text-xs">
                                Verified E2EE Private DM Payload (TrueNAS SQLite)
                              </p>
                              <p>Algorithm: {msg.algorithm} · Key Fingerprint: {msg.keyFingerprint}</p>
                              <p className="truncate">IV (96-bit): {msg.iv}</p>
                              <p className="truncate">Ciphertext: {msg.ciphertext}</p>
                            </div>
                          )}

                          {msg.attachments.map((att) => (
                            <AttachmentCard
                              key={att.id}
                              att={att}
                              token={token}
                              onOpenLightbox={setLightboxAttachment}
                              onMediaContextMenu={openMediaContextMenu}
                            />
                          ))}

                          {msg.reactions.length > 0 && (
                            <div className="mt-2 flex items-center flex-wrap gap-1.5">
                              {msg.reactions.map((r) => {
                                const userReacted = r.userIds.includes(user.id);
                                return (
                                  <button
                                    key={r.emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg.id, r.emoji, true)}
                                    title={`Reacted by ${r.usernames.join(', ')}`}
                                    aria-pressed={userReacted}
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs border transition-colors ${
                                      userReacted
                                        ? 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)]/60 text-[var(--rn-text-primary)]'
                                        : 'bg-[var(--rn-bg-surface)] border-[var(--rn-border)] text-[var(--rn-text-secondary)]'
                                    }`}
                                  >
                                    {renderReactionEmoji(r.emoji)}
                                    <span className="font-mono tabular-nums text-[11px]">{r.count}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </article>
                      </React.Fragment>
                    );
                  })
                )
              ) : visibleChannelMessages.length === 0 && (showPinnedOnly || trimmedSearch || polls.length === 0) ? (
                <div className="py-12 max-w-md">
                  <div className="w-10 h-10 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-accent)]">
                    {trimmedSearch ? (
                      <Search className="w-5 h-5" />
                    ) : showPinnedOnly ? (
                      <Pin className="w-5 h-5" />
                    ) : (
                      <Lock className="w-5 h-5" />
                    )}
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-[var(--rn-text-primary)]">
                    {trimmedSearch
                      ? `No messages match “${trimmedSearch}”`
                      : showPinnedOnly
                        ? `No pinned messages in #${activeChannel?.name || 'channel'}`
                        : `Welcome to #${activeChannel?.name || 'channel'}`}
                  </h2>
                  <p className="mt-1.5 text-sm text-[var(--rn-text-muted)] leading-relaxed">
                    {trimmedSearch
                      ? 'Search runs locally in your browser across decrypted messages.'
                      : showPinnedOnly
                        ? 'Pin key operational notes or guides from any message’s action menu.'
                        : 'Messages posted here are encrypted end-to-end in your browser using AES-256-GCM before reaching your TrueNAS server.'}
                  </p>
                </div>
              ) : (
                visibleChannelMessages.map((msg) => {
                  const plaintext = decryptedMap[msg.id] ?? 'Decrypting...';
                  const visibleText = resolveVisibleMessageText(plaintext, msg.attachments.length);
                  const replyPreview = getMessagePreviewText(plaintext, msg.attachments.length);
                  const timeStr = new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const canEdit = msg.authorId === user.id && canSendInActiveChannel;
                  const canDelete = msg.authorId === user.id || effectivePermissions.deleteMessages;
                  const inspecting = inspectedMsgId === msg.id;
                  const isEditing = editingMsgId === msg.id;
                  const mentionsCurrentUser = isUserMentioned(
                    visibleText,
                    user.username,
                    currentRoleNames
                  );
                  const repliedMsg = msg.replyToMessageId
                    ? channelMessageById.get(msg.replyToMessageId)
                    : undefined;
                  const repliedPlain = msg.replyToMessageId
                    ? decryptedMap[msg.replyToMessageId] || ''
                    : '';
                  const repliedPreview = repliedMsg
                    ? getMessagePreviewText(repliedPlain, repliedMsg.attachments.length)
                    : '';
                  const parsedFwd = parseForwardedPayload(visibleText);
                  const authorFontFamily = getProfileFontFamily(msg.authorProfileFont);
                  const showUnreadDividerHere = msg.id === firstUnreadDividerMsgId;

                  return (
                    <React.Fragment key={msg.id}>
                      {showUnreadDividerHere && (
                        <div
                          data-testid="unread-messages-divider"
                          role="separator"
                          aria-label="New unread messages"
                          className="flex items-center gap-3 my-3 select-none"
                        >
                          <div className="flex-1 h-px bg-[#EF4444]/70" />
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#EF4444]">
                            New Messages
                          </span>
                          <button
                            type="button"
                            onClick={handleDismissUnreadDivider}
                            className="text-[10px] font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] underline-offset-2 hover:underline"
                          >
                            Mark as read
                          </button>
                          <div className="flex-1 h-px bg-[#EF4444]/70" />
                        </div>
                      )}
                    <article
                      id={`msg-${msg.id}`}
                      data-mentioned={mentionsCurrentUser ? 'true' : undefined}
                      onContextMenu={(e) => {
                        if (isEditing || shouldIgnoreContextMenuTarget(e.target as HTMLElement | null)) {
                          return;
                        }
                        e.preventDefault();
                        setAppContextMenu(null);
                        setMessageContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          scope: 'channel',
                          messageId: msg.id,
                          authorDisplayName: msg.authorDisplayName,
                          plaintext: visibleText,
                          attachments: msg.attachments,
                          createdAt: msg.createdAt,
                          editedAt: msg.editedAt ?? null,
                          isPinned: msg.pinned,
                          canReact: effectivePermissions.addReactions && !isTimedOut,
                          canReply: canSendInActiveChannel,
                          canEdit,
                          canPin: effectivePermissions.pinMessages,
                          canDelete,
                        });
                      }}
                      className={`group flex items-start transition-colors rn-radius ${
                        messageLayout === 'glass'
                          ? 'gap-3.5 rn-msg-glass px-3.5 py-2.5 shadow-xs'
                          : messageLayout === 'compact'
                            ? 'gap-2 hover:bg-[var(--rn-hover)] -mx-2 px-2 py-0.5'
                            : 'gap-3.5 hover:bg-[var(--rn-hover)] -mx-2 px-2 py-1.5'
                      } ${
                        highlightedMsgId === msg.id || messageContextMenu?.messageId === msg.id
                          ? 'ring-1 ring-[var(--rn-accent)] bg-[var(--rn-accent)]/10'
                          : mentionsCurrentUser
                            ? 'bg-[#F59E0B]/8 border-l-2 border-[#F59E0B]'
                            : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setProfileModalUserId(msg.authorId)}
                        onContextMenu={(e) =>
                          openMemberContextMenu(e, {
                            userId: msg.authorId,
                            username: msg.authorUsername,
                            displayName: msg.authorDisplayName,
                            isBot: msg.authorIsBot,
                            roleLabel: msg.authorRoleName || (msg.authorGlobalRole === 'admin' ? 'Admin' : null),
                          })
                        }
                        aria-label={`View profile of ${msg.authorDisplayName}`}
                        className="rounded-full shrink-0 mt-0.5 hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--rn-accent)]"
                      >
                        <CustomIconImg
                          iconId={msg.authorIconId}
                          token={token}
                          alt={msg.authorDisplayName}
                          fallbackText={msg.authorDisplayName.slice(0, 2).toUpperCase()}
                          fallbackIcon={
                            msg.authorIsBot ? (
                              <Bot className={messageLayout === 'compact' ? 'w-3 h-3' : 'w-4 h-4'} />
                            ) : undefined
                          }
                          fallbackBg={msg.authorAvatarColor || '#22A7E0'}
                          className={
                            messageLayout === 'compact'
                              ? 'w-5 h-5 rounded-full text-[9px]'
                              : 'w-9 h-9 rounded-full text-xs'
                          }
                        />
                      </button>

                      <div className="flex-1 min-w-0">
                        {msg.replyToMessageId && (
                          <button
                            type="button"
                            onClick={() => jumpToMessage(msg.replyToMessageId!)}
                            data-testid={`reply-ref-${msg.id}`}
                            className="mb-1 flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] max-w-full"
                          >
                            <CornerDownRight className="w-3.5 h-3.5 shrink-0 text-[var(--rn-accent)]" />
                            <span className="font-medium shrink-0">
                              {repliedMsg ? repliedMsg.authorDisplayName : 'Original message'}
                            </span>
                            <span className="truncate opacity-80">
                              {repliedMsg ? repliedPreview.slice(0, 90) : 'Deleted or unavailable'}
                            </span>
                          </button>
                        )}

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setProfileModalUserId(msg.authorId)}
                              onContextMenu={(e) =>
                                openMemberContextMenu(e, {
                                  userId: msg.authorId,
                                  username: msg.authorUsername,
                                  displayName: msg.authorDisplayName,
                                  isBot: msg.authorIsBot,
                                  roleLabel:
                                    msg.authorRoleName ||
                                    (msg.authorGlobalRole === 'admin' ? 'Admin' : null),
                                })
                              }
                              style={authorFontFamily ? { fontFamily: authorFontFamily } : undefined}
                              className="font-semibold text-[var(--rn-text-primary)] text-sm hover:underline text-left"
                            >
                              {msg.authorDisplayName}
                            </button>
                            {msg.authorIsBot ? (
                              <BotTag />
                            ) : msg.authorGlobalRole === 'admin' ? (
                              <span className="font-medium text-[var(--rn-accent)]">Admin</span>
                            ) : msg.authorRoleName ? (
                              <span
                                className="inline-flex items-center gap-1 font-medium"
                                style={{ color: msg.authorRoleColor || 'var(--rn-text-muted)' }}
                              >
                                <RoleIconInline
                                  iconId={msg.authorRoleIconId}
                                  token={token}
                                  roleName={msg.authorRoleName}
                                  roleColor={msg.authorRoleColor}
                                />
                                <span>{msg.authorRoleName}</span>
                              </span>
                            ) : msg.authorGlobalRole === 'user_plus' ? (
                              <span className="font-medium text-[#10B981]">User+</span>
                            ) : null}
                            <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
                            <time className="text-[var(--rn-text-muted)] font-mono tabular-nums">
                              {timeStr}
                            </time>
                            {msg.editedAt && (
                              <button
                                type="button"
                                onClick={() =>
                                  activeChannel &&
                                  setEditHistoryTarget({
                                    scope: 'channel',
                                    parentId: activeChannel.id,
                                    messageId: msg.id,
                                    authorDisplayName: msg.authorDisplayName,
                                    currentPlaintext: visibleText,
                                    currentEditedAt: msg.editedAt ?? null,
                                    createdAt: msg.createdAt,
                                  })
                                }
                                data-testid={`msg-edited-btn-${msg.id}`}
                                title={`Edited ${new Date(msg.editedAt).toLocaleString()} — click to view edit history`}
                                aria-label="View message edit history"
                                className="text-[11px] text-[var(--rn-text-muted)] hover:text-[var(--rn-accent)] hover:underline cursor-pointer"
                              >
                                (edited{msg.editCount && msg.editCount > 1 ? ` ×${msg.editCount}` : ''})
                              </button>
                            )}
                            {msg.pinned && (
                              <>
                                <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
                                <span className="inline-flex items-center gap-1 text-[var(--rn-accent)]">
                                  <Pin className="w-3 h-3" />
                                  <span>Pinned</span>
                                </span>
                              </>
                            )}
                            {msg.expiresAt && (
                              <>
                                <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
                                <span
                                  className="inline-flex items-center gap-1 text-[#D97706] tabular-nums"
                                  title={`Auto-deletes ${new Date(msg.expiresAt).toLocaleString()}`}
                                >
                                  <Clock className="w-3 h-3" />
                                  <span>Auto-delete</span>
                                </span>
                              </>
                            )}
                          </div>

                          {/* Hover / focus message actions */}
                          <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                            {canSendInActiveChannel && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTarget({
                                    id: msg.id,
                                    authorDisplayName: msg.authorDisplayName,
                                    preview: replyPreview.slice(0, 80),
                                  });
                                  composerInputRef.current?.focus();
                                }}
                                aria-label={`Reply to message from ${msg.authorDisplayName}`}
                                title="Reply"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {plaintext !== 'Decrypting...' && activeChannel && activeServer && (
                              <button
                                type="button"
                                onClick={() =>
                                  setForwardSource({
                                    plaintext: visibleText,
                                    sourceLabel: `#${activeChannel.name} · ${activeServer.name}`,
                                    attachments: msg.attachments,
                                    currentTargetScope: 'channel',
                                    currentTargetId: activeChannel.id,
                                  })
                                }
                                aria-label={`Forward message from ${msg.authorDisplayName}`}
                                title="Forward message"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <Forward className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {msg.editedAt && activeChannel && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditHistoryTarget({
                                    scope: 'channel',
                                    parentId: activeChannel.id,
                                    messageId: msg.id,
                                    authorDisplayName: msg.authorDisplayName,
                                    currentPlaintext: visibleText,
                                    currentEditedAt: msg.editedAt ?? null,
                                    createdAt: msg.createdAt,
                                  })
                                }
                                aria-label={`Edit history for message from ${msg.authorDisplayName}`}
                                title="View edit history"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingDraft(visibleText);
                                }}
                                aria-label={`Edit message from ${msg.authorDisplayName}`}
                                title="Edit message"
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {effectivePermissions.addReactions && !isTimedOut && (
                              <button
                                type="button"
                                onClick={() => setPickerMsgId(pickerMsgId === msg.id ? null : msg.id)}
                                aria-label={`Add reaction to message from ${msg.authorDisplayName}`}
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                <SmilePlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {effectivePermissions.pinMessages && (
                              <button
                                type="button"
                                onClick={() => handleTogglePin(msg.id)}
                                aria-label={msg.pinned ? 'Unpin message' : 'Pin message'}
                                title={msg.pinned ? 'Unpin message' : 'Pin message'}
                                className={`p-1.5 rounded-md hover:bg-[var(--rn-hover)] ${
                                  msg.pinned
                                    ? 'text-[var(--rn-accent)]'
                                    : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                                }`}
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInspectedMsgId(inspecting ? null : msg.id)}
                              aria-label={`Inspect encryption for message ${msg.id}`}
                              title="Verify AES-256-GCM ciphertext stored on NAS"
                              className={`p-1.5 rounded-md hover:bg-[var(--rn-hover)] ${
                                inspecting
                                  ? 'text-[var(--rn-accent)]'
                                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id, false)}
                                aria-label={`Delete message ${msg.id}`}
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/15"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="mt-1.5 space-y-2">
                            <textarea
                              rows={Math.min(6, Math.max(2, editingDraft.split('\n').length))}
                              value={editingDraft}
                              onChange={(e) => setEditingDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setEditingMsgId(null);
                                  setEditingDraft('');
                                  return;
                                }
                                const action = classifyComposerKeyAction({
                                  key: e.key,
                                  code: e.code,
                                  shiftKey: e.shiftKey,
                                  ctrlKey: e.ctrlKey,
                                  altKey: e.altKey,
                                  metaKey: e.metaKey,
                                  isComposing: e.nativeEvent.isComposing,
                                });
                                if (action === 'submit') {
                                  e.preventDefault();
                                  void handleSaveMessageEdit(msg.id, false);
                                }
                              }}
                              aria-label="Edit message text"
                              className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-accent)] text-[var(--rn-text-primary)] focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingEdit || !editingDraft.trim()}
                                onClick={() => void handleSaveMessageEdit(msg.id, false)}
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{savingEdit ? 'Saving...' : 'Save'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(null);
                                  setEditingDraft('');
                                }}
                                className="px-2.5 py-1 rounded-md text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : parsedFwd.isForwarded ? (
                          <div className="mt-1 space-y-1.5" data-testid={`forwarded-message-${msg.id}`}>
                            {parsedFwd.note && (
                              <MessageMarkdown
                                text={parsedFwd.note}
                                currentUsername={user.username}
                                currentRoleNames={currentRoleNames}
                                roles={activeServer?.roles || []}
                                searchQuery={trimmedSearch}
                              />
                            )}
                            <div className="rounded-lg border border-[var(--rn-border)] border-l-2 border-l-[var(--rn-accent)] bg-[var(--rn-bg-surface)]/75 px-3 py-2">
                              <p className="text-[11px] font-medium text-[var(--rn-text-muted)] flex items-center gap-1.5 mb-1">
                                <Forward className="w-3 h-3 text-[var(--rn-accent)] shrink-0" />
                                <span>
                                  {parsedFwd.sourceLabel
                                    ? `Forwarded from ${parsedFwd.sourceLabel}`
                                    : 'Forwarded'}
                                </span>
                              </p>
                              {parsedFwd.body.trim().length > 0 && (
                                <MessageMarkdown
                                  text={parsedFwd.body}
                                  currentUsername={user.username}
                                  currentRoleNames={currentRoleNames}
                                  roles={activeServer?.roles || []}
                                  searchQuery={trimmedSearch}
                                />
                              )}
                            </div>
                          </div>
                        ) : visibleText.length > 0 ? (
                          <div className="mt-1">
                            <MessageMarkdown
                              text={visibleText}
                              currentUsername={user.username}
                              currentRoleNames={currentRoleNames}
                              roles={activeServer?.roles || []}
                              searchQuery={trimmedSearch}
                            />
                          </div>
                        ) : null}

                        {pickerMsgId === msg.id && renderReactionPicker(msg.id, false)}

                        {inspecting && (
                          <div className="mt-2.5 p-3 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] font-mono text-[11px] text-[var(--rn-text-muted)] space-y-1">
                            <p className="text-[#16A34A] font-sans font-medium text-xs">
                              Verified E2EE Payload (Stored in TrueNAS SQLite)
                            </p>
                            <p>Algorithm: {msg.algorithm} · Key Fingerprint: {msg.keyFingerprint}</p>
                            <p className="truncate">IV (96-bit): {msg.iv}</p>
                            <p className="truncate">Ciphertext: {msg.ciphertext}</p>
                          </div>
                        )}

                        {msg.attachments.map((att) => (
                          <AttachmentCard
                            key={att.id}
                            att={att}
                            token={token}
                            onOpenLightbox={setLightboxAttachment}
                            onMediaContextMenu={openMediaContextMenu}
                          />
                        ))}

                        {msg.reactions.length > 0 && (
                          <div className="mt-2 flex items-center flex-wrap gap-1.5">
                            {msg.reactions.map((r) => {
                              const userReacted = r.userIds.includes(user.id);
                              return (
                                <button
                                  key={r.emoji}
                                  type="button"
                                  onClick={() => handleToggleReaction(msg.id, r.emoji, false)}
                                  title={`Reacted by ${r.usernames.join(', ')}`}
                                  aria-label={`Reaction ${r.emoji}, count ${r.count}`}
                                  aria-pressed={userReacted}
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs border transition-colors ${
                                    userReacted
                                      ? 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)]/60 text-[var(--rn-text-primary)]'
                                      : 'bg-[var(--rn-bg-surface)] border-[var(--rn-border)] text-[var(--rn-text-secondary)] hover:border-[var(--rn-accent)]/50'
                                  }`}
                                >
                                  {renderReactionEmoji(r.emoji)}
                                  <span className="font-mono tabular-nums text-[11px]">
                                    {r.count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </article>
                    </React.Fragment>
                  );
                })
              )}

              {/* Lightweight Channel Polls */}
              {navMode === 'servers' &&
                !showPinnedOnly &&
                !trimmedSearch &&
                polls.length > 0 && (
                  <div className="pt-2 space-y-3" aria-label="Channel polls">
                    {polls.map((poll) => {
                      const canManagePoll =
                        poll.authorId === user.id ||
                        isAdminOrOwner ||
                        effectivePermissions.deleteMessages ||
                        effectivePermissions.manageChannels;
                      return (
                        <PollCard
                          key={poll.id}
                          poll={poll}
                          currentUserId={user.id}
                          canClose={canManagePoll}
                          canDelete={canManagePoll}
                          token={token}
                          onUpdated={onPollUpdated}
                          onDeleted={onPollDeleted}
                        />
                      );
                    })}
                  </div>
                )}

                  <div ref={bottomRef} />
                  </div>
                </div>

                {showJumpToLatest && !trimmedSearch && !showPinnedOnly && (
                  <button
                    type="button"
                    onClick={jumpToLatestMessages}
                    data-testid="jump-to-latest-btn"
                    className="absolute bottom-3 right-5 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)] shadow-lg text-xs font-medium text-[var(--rn-text-primary)] transition-all"
                  >
                    <ArrowDown className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                    <span>
                      {unseenBelowCount > 0
                        ? `${unseenBelowCount} new message${unseenBelowCount === 1 ? '' : 's'}`
                        : 'Jump to latest'}
                    </span>
                  </button>
                )}
              </div>

            {chatNotice && (
              <div
                role="status"
                className="mx-4 sm:mx-6 mb-2 px-3.5 py-2 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#16A34A] flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{chatNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setChatNotice(null)}
                  aria-label="Dismiss notice"
                  className="text-[#16A34A] hover:opacity-80"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {chatError && (
              <div className="mx-4 sm:mx-6 mb-2 px-3.5 py-2 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-center justify-between">
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  aria-label="Dismiss error"
                  className="text-[#FCA5A5] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {replyTarget && (
              <div
                data-testid="reply-composer-bar"
                className="mx-4 sm:mx-6 mb-2 px-3.5 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/40 text-xs flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Reply className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                  <span className="text-[var(--rn-text-muted)] shrink-0">
                    Replying to{' '}
                    <strong className="text-[var(--rn-text-primary)] font-medium">
                      {replyTarget.authorDisplayName}
                    </strong>
                  </span>
                  <span className="text-[var(--rn-text-muted)] truncate">
                    {replyTarget.preview}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Cancel reply"
                  className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {uploadProgress && (
              <UploadProgressBar
                progress={uploadProgress}
                onCancel={handleCancelActiveUpload}
                className="mx-4 sm:mx-6 mb-2"
              />
            )}

            {stagedAttachments.length > 0 && (
              <div className="mx-4 sm:mx-6 mb-2 p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex flex-wrap gap-2">
                {stagedAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs"
                  >
                    {att.mimeType.startsWith('image/') ? (
                      <StagedAttachmentThumb attachmentId={att.id} token={token} alt={att.originalName} />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                    )}
                    <span className="max-w-[160px] truncate text-[var(--rn-text-primary)]">
                      {att.originalName}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--rn-text-muted)] tabular-nums">
                      {att.uncompressed
                        ? att.deduplicated
                          ? 'Reused (raw)'
                          : `${formatBytesClient(att.originalSize)} raw`
                        : att.deduplicated
                          ? 'Reused'
                          : `${formatBytesClient(att.compressedSize)} comp`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        stagedOriginalsRef.current.delete(att.id);
                        setStagedAttachments((prev) => prev.filter((item) => item.id !== att.id));
                        void deleteStagedAttachment(att.id, token);
                      }}
                      aria-label={`Remove attachment ${att.originalName}`}
                      className="text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Encrypted Composer */}
            <form onSubmit={handleSendMessage} className="px-3 sm:px-6 rn-safe-bottom pt-1 shrink-0 relative">
              {activeMention && mentionSuggestions.length > 0 && (
                <MentionAutocomplete
                  suggestions={mentionSuggestions}
                  activeIndex={Math.min(mentionIndex, mentionSuggestions.length - 1)}
                  token={token}
                  query={activeMention.query}
                  onSelect={handleSelectMention}
                  onHoverIndex={setMentionIndex}
                />
              )}

              {/* Interactive Text Formatting Helper Popover */}
              {showFormattingHelper && (
                <div
                  role="dialog"
                  aria-label="Text formatting guide"
                  data-testid="formatting-helper-popover"
                  className="absolute bottom-full left-3 sm:left-6 mb-2 z-30 w-[calc(100vw-1.5rem)] max-w-sm sm:w-96 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 border-b border-[var(--rn-border)] flex items-center justify-between gap-2 bg-[var(--rn-bg-sidebar)]">
                    <span className="text-xs font-semibold text-[var(--rn-text-primary)] flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                      <span>Text Formatting Tools</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFormattingHelper(false)}
                      aria-label="Close formatting helper"
                      className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-2.5 grid grid-cols-2 gap-1.5 max-h-72 overflow-y-auto">
                    {(
                      [
                        { label: 'Heading 1', syntax: '# Title', prefix: '# ', suffix: '', placeholder: 'Heading', block: true },
                        { label: 'Heading 2', syntax: '## Section', prefix: '## ', suffix: '', placeholder: 'Subheading', block: true },
                        { label: 'Heading 3', syntax: '### Topic', prefix: '### ', suffix: '', placeholder: 'Small heading', block: true },
                        { label: 'Bold', syntax: '**bold**', prefix: '**', suffix: '**', placeholder: 'bold text' },
                        { label: 'Italic', syntax: '*italic*', prefix: '*', suffix: '*', placeholder: 'italic text' },
                        { label: 'Underline', syntax: '__text__', prefix: '__', suffix: '__', placeholder: 'underlined' },
                        { label: 'Strikethrough', syntax: '~~text~~', prefix: '~~', suffix: '~~', placeholder: 'crossed out' },
                        { label: 'Inline Code', syntax: '`code`', prefix: '`', suffix: '`', placeholder: 'code' },
                        { label: 'Code Block', syntax: '```code```', prefix: '```\n', suffix: '\n```', placeholder: 'code snippet', block: true },
                        { label: 'Blockquote', syntax: '> quote', prefix: '> ', suffix: '', placeholder: 'quoted line', block: true },
                        { label: 'Bullet List', syntax: '- item', prefix: '- ', suffix: '', placeholder: 'list item', block: true },
                        { label: 'Spoiler', syntax: '||secret||', prefix: '||', suffix: '||', placeholder: 'hidden text' },
                      ] as const
                    ).map((tool) => (
                      <button
                        key={tool.label}
                        type="button"
                        onClick={() =>
                          insertFormattingSnippet(
                            tool.prefix,
                            tool.suffix,
                            tool.placeholder,
                            'block' in tool ? tool.block : false
                          )
                        }
                        className="px-2.5 py-2 rounded-lg bg-[var(--rn-bg-main)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-left transition-colors"
                      >
                        <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                          {tool.label}
                        </p>
                        <p className="text-[11px] font-mono text-[var(--rn-text-muted)] truncate mt-0.5">
                          {tool.syntax}
                        </p>
                      </button>
                    ))}
                  </div>
                  <div className="px-3.5 py-2 border-t border-[var(--rn-border)] bg-[var(--rn-bg-main)]/60 text-[11px] text-[var(--rn-text-muted)]">
                    Click any option to insert or wrap selected text. Shift+Enter adds a new line.
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1.5 sm:gap-2 px-3 py-2 rn-radius-lg rn-panel-surface border border-[var(--rn-border)] focus-within:border-[var(--rn-accent)]">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileSelect}
                  aria-label="Attach files to compress on NAS"
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={
                    uploadingFiles ||
                    (navMode === 'dms'
                      ? !activeDmThread
                      : !effectivePermissions.uploadAttachments || !canSendInActiveChannel || !activeChannel)
                  }
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach files (or drag & drop / Ctrl+V paste images)"
                  aria-label="Attach files"
                  className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] disabled:opacity-40 shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  disabled={
                    navMode === 'dms'
                      ? !activeDmThread
                      : !canSendInActiveChannel || !activeChannel
                  }
                  onClick={() => setShowFormattingHelper((v) => !v)}
                  title="Text formatting help (# headings, ```code blocks```, **bold**, spoilers)"
                  aria-label="Text formatting help"
                  aria-expanded={showFormattingHelper}
                  data-testid="formatting-helper-btn"
                  className={`p-2 rounded-lg transition-colors disabled:opacity-40 shrink-0 ${
                    showFormattingHelper
                      ? 'bg-[var(--rn-accent)]/15 text-[var(--rn-accent)]'
                      : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                  }`}
                >
                  <Type className="w-4 h-4" />
                </button>

                {navMode === 'servers' && activeChannel && activeChannel.type === 'text' && (
                  <button
                    type="button"
                    disabled={!canSendInActiveChannel || !effectivePermissions.createPolls}
                    onClick={() => setShowCreatePoll(true)}
                    title={
                      effectivePermissions.createPolls
                        ? 'Create a poll in this channel'
                        : 'You do not have permission to create polls'
                    }
                    aria-label="Create poll"
                    className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] disabled:opacity-40 shrink-0"
                  >
                    <BarChart3 className="w-4 h-4" />
                  </button>
                )}

                <textarea
                  ref={composerInputRef}
                  rows={Math.min(6, Math.max(1, composerText.split('\n').length))}
                  value={composerText}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setComposerText(nextVal);
                    updateMentionTrigger(nextVal, e.target.selectionStart ?? nextVal.length);
                  }}
                  onPaste={handleComposerPaste}
                  onClick={(e) => {
                    updateMentionTrigger(
                      e.currentTarget.value,
                      e.currentTarget.selectionStart ?? e.currentTarget.value.length
                    );
                  }}
                  onBlur={() => {
                    // Close mention dropdown gently after mouseDown selection fires
                    setTimeout(() => setActiveMention(null), 120);
                  }}
                  onKeyDown={(e) => {
                    const hasMenu = Boolean(activeMention && mentionSuggestions.length > 0);
                    const action = classifyComposerKeyAction({
                      key: e.key,
                      code: e.code,
                      shiftKey: e.shiftKey,
                      ctrlKey: e.ctrlKey,
                      altKey: e.altKey,
                      metaKey: e.metaKey,
                      isComposing: e.nativeEvent.isComposing,
                      hasMentionMenu: hasMenu,
                    });
                    if (action === 'mention_next') {
                      e.preventDefault();
                      setMentionIndex((prev) => (prev + 1) % mentionSuggestions.length);
                      return;
                    }
                    if (action === 'mention_prev') {
                      e.preventDefault();
                      setMentionIndex(
                        (prev) => (prev - 1 + mentionSuggestions.length) % mentionSuggestions.length
                      );
                      return;
                    }
                    if (action === 'mention_select') {
                      e.preventDefault();
                      const chosen =
                        mentionSuggestions[Math.min(mentionIndex, mentionSuggestions.length - 1)];
                      if (chosen) handleSelectMention(chosen);
                      return;
                    }
                    if (action === 'mention_close') {
                      e.preventDefault();
                      setActiveMention(null);
                      return;
                    }
                    if (action === 'submit') {
                      e.preventDefault();
                      void submitComposerMessage();
                    }
                  }}
                  disabled={
                    navMode === 'dms'
                      ? !activeDmThread
                      : !canSendInActiveChannel || !activeChannel
                  }
                  placeholder={
                    navMode === 'dms'
                      ? activeDmThread
                        ? `Private encrypted message to ${activeDmThread.otherUser.displayName}...`
                        : 'Select or start a direct message...'
                      : isTimedOut
                        ? 'You are temporarily timed out in this server'
                        : !activeChannelAccess.canSend
                          ? 'Read-only channel for your role'
                          : uploadingFiles
                            ? 'Streaming & compressing attachments to NAS...'
                            : `Encrypted message to #${activeChannel?.name || 'channel'} (Type @ for people, roles, or everyone)...`
                  }
                  aria-label="Encrypted message input"
                  aria-autocomplete="list"
                  aria-expanded={Boolean(activeMention && mentionSuggestions.length > 0)}
                  className="flex-1 bg-transparent text-sm text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none min-w-0 resize-none leading-5 py-1 max-h-40 overflow-y-auto"
                />

                <button
                  type="submit"
                  disabled={
                    sending ||
                    uploadingFiles ||
                    (!composerText.trim() && stagedAttachments.length === 0) ||
                    (navMode === 'dms'
                      ? !activeDmThread
                      : !canSendInActiveChannel || !activeChannel)
                  }
                  aria-label="Send encrypted message"
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 sm:py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-40 text-xs font-medium text-white shrink-0 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </div>
              {(navMode === 'dms'
                ? Boolean(activeDmThread)
                : Boolean(activeChannel && effectivePermissions.uploadAttachments && canSendInActiveChannel)) && (
                <div className="mt-1.5 px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--rn-text-muted)]">
                  <label
                    className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[var(--rn-text-secondary)] transition-colors"
                    title="Skip lossy WebP image conversion and NAS compression to preserve exact pixel-art, transparent PNGs, and lossless files"
                  >
                    <input
                      type="checkbox"
                      checked={sendUncompressed}
                      disabled={uploadingFiles}
                      onChange={(e) => handleToggleSendUncompressed(e.target.checked)}
                      data-testid="send-uncompressed-checkbox"
                      className="rounded border-[var(--rn-border)] accent-[var(--rn-accent)]"
                    />
                    <span>Send uncompressed</span>
                    {sendUncompressed && (
                      <span className="text-[10px] font-medium text-[var(--rn-accent)]">
                        (Lossless original bytes)
                      </span>
                    )}
                  </label>
                  <span className="hidden sm:inline text-[10px]">
                    Drag &amp; drop or Ctrl+V to attach · Enter to send
                  </span>
                </div>
              )}
            </form>
          </div>
          )}

          {/* Channel / DM Media & Files Drawer */}
          {showMediaDrawer &&
            ((navMode === 'dms' && activeDmThread) ||
              (navMode === 'servers' && activeChannel && activeChannel.type !== 'voice')) && (
              <ChannelMediaDrawer
                scope={
                  navMode === 'dms' && activeDmThread
                    ? {
                        kind: 'dm',
                        threadId: activeDmThread.id,
                        title: `DM with ${activeDmThread.otherUser.displayName}`,
                      }
                    : {
                        kind: 'channel',
                        channelId: activeChannel!.id,
                        title: `#${activeChannel!.name}`,
                      }
                }
                token={token}
                refreshKey={mediaRefreshKey}
                onClose={() => setShowMediaDrawer(false)}
                onPreviewMedia={setLightboxAttachment}
                onOpenUserProfile={setProfileModalUserId}
              />
            )}

          {/* Right Member Rail (Server Mode only) */}
          {navMode === 'servers' && activeServer && showMembers && (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/60 xl:hidden"
                onClick={() => setShowMembers(false)}
              />
              <aside className="fixed xl:static inset-y-0 right-0 z-40 xl:z-10 flex w-64 xl:w-60 rn-panel-sidebar border-l border-[var(--rn-border)] flex-col p-4 overflow-y-auto shrink-0">
                <div className="flex items-center justify-between mb-3 xl:hidden">
                  <span className="text-xs font-semibold text-[var(--rn-text-primary)]">
                    Server Members
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowMembers(false)}
                    aria-label="Close member list"
                    className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-5">
                  <div>
                    <h3 className="text-xs font-medium text-[var(--rn-text-muted)] mb-2.5 tabular-nums">
                      Online · {onlineMembers.length}
                    </h3>
                    <div className="space-y-2">
                      {onlineMembers.map((m) => (
                        <div
                          key={m.userId}
                          onContextMenu={(e) =>
                            openMemberContextMenu(e, {
                              userId: m.userId,
                              username: m.username,
                              displayName: m.displayName,
                              isBot: m.isBot,
                              roleLabel: m.roleName || (m.globalRole === 'admin' ? 'Admin' : null),
                            })
                          }
                          className="group flex items-center justify-between gap-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => setProfileModalUserId(m.userId)}
                            aria-label={`View profile of ${m.displayName}`}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg px-1.5 py-1 -mx-1.5 hover:bg-[var(--rn-hover)] transition-colors"
                          >
                            <div className="relative shrink-0">
                              <CustomIconImg
                                iconId={m.iconId}
                                token={token}
                                alt={m.displayName}
                                fallbackText={m.displayName.slice(0, 2).toUpperCase()}
                                fallbackIcon={m.isBot ? <Bot className="w-3.5 h-3.5" /> : undefined}
                                fallbackBg={m.avatarColor}
                                className="w-7 h-7 rounded-full text-[11px]"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--rn-bg-sidebar)] ${presenceDotClass(
                                  m.presenceStatus,
                                  m.online
                                )}`}
                                title={PRESENCE_META[m.presenceStatus || 'online']?.label}
                                aria-label={PRESENCE_META[m.presenceStatus || 'online']?.label}
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[var(--rn-text-primary)] flex items-center gap-1.5 min-w-0">
                                <span
                                  className="truncate"
                                  style={
                                    getProfileFontFamily(m.profileFont)
                                      ? { fontFamily: getProfileFontFamily(m.profileFont) }
                                      : undefined
                                  }
                                >
                                  {m.displayName}
                                </span>
                                {m.isBot && <BotTag />}
                              </p>
                              <p
                                className="text-[11px] truncate flex items-center gap-1"
                                style={{
                                  color:
                                    m.roleColor ||
                                    (m.globalRole === 'admin'
                                      ? 'var(--rn-accent)'
                                      : m.globalRole === 'user_plus'
                                        ? '#10B981'
                                        : 'var(--rn-text-muted)'),
                                }}
                              >
                                {m.roleIconId && (
                                  <RoleIconInline
                                    iconId={m.roleIconId}
                                    token={token}
                                    roleName={m.roleName || 'Role'}
                                    roleColor={m.roleColor}
                                  />
                                )}
                                <span className="truncate">
                                  {(() => {
                                    const roleSegments: Array<{ key: string; name: string; color?: string | null }> = [];
                                    if (m.roleName) {
                                      roleSegments.push({
                                        key: m.roleId || 'primary',
                                        name: m.roleName,
                                        color: m.roleColor,
                                      });
                                    } else if (m.globalRole === 'admin') {
                                      roleSegments.push({
                                        key: 'global-admin',
                                        name: 'Admin',
                                        color: 'var(--rn-accent)',
                                      });
                                    } else if (m.isBot) {
                                      roleSegments.push({
                                        key: 'bot-default',
                                        name: 'Server Bot',
                                        color: 'var(--rn-text-muted)',
                                      });
                                    } else if (!m.extraRoles || m.extraRoles.length === 0) {
                                      roleSegments.push({
                                        key: 'member-default',
                                        name: m.globalRole === 'user_plus' ? 'User+' : 'Member',
                                        color: m.globalRole === 'user_plus' ? '#10B981' : 'var(--rn-text-muted)',
                                      });
                                    }
                                    for (const er of m.extraRoles || []) {
                                      if (!roleSegments.some((s) => s.key === er.id || s.name === er.name)) {
                                        roleSegments.push({
                                          key: er.id,
                                          name: er.name,
                                          color: er.color,
                                        });
                                      }
                                    }
                                    return roleSegments.map((seg, idx) => (
                                      <span key={seg.key}>
                                        {idx > 0 && <span className="text-[var(--rn-text-muted)]"> · </span>}
                                        <span style={seg.color ? { color: seg.color } : undefined}>
                                          {seg.name}
                                        </span>
                                      </span>
                                    ));
                                  })()}
                                </span>
                              </p>
                              {m.customStatus && (
                                <p className="text-[10px] text-[var(--rn-text-muted)] truncate">
                                  {m.customStatus}
                                </p>
                              )}
                            </div>
                          </button>
                          {!m.isBot && m.userId !== user.id && (
                            <button
                              type="button"
                              onClick={() => void onStartDmWithUser(m.userId)}
                              title={`Message ${m.displayName}`}
                              aria-label={`Direct message ${m.displayName}`}
                              className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-accent)] hover:bg-[var(--rn-hover)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 shrink-0"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {offlineMembers.length > 0 && (
                    <div>
                      <h3 className="text-xs font-medium text-[var(--rn-text-muted)] mb-2.5 tabular-nums">
                        Offline · {offlineMembers.length}
                      </h3>
                      <div className="space-y-2 opacity-75">
                        {offlineMembers.map((m) => (
                          <div
                            key={m.userId}
                            onContextMenu={(e) =>
                              openMemberContextMenu(e, {
                                userId: m.userId,
                                username: m.username,
                                displayName: m.displayName,
                                isBot: m.isBot,
                                roleLabel: m.roleName || (m.globalRole === 'admin' ? 'Admin' : null),
                              })
                            }
                            className="group flex items-center justify-between gap-1.5"
                          >
                            <button
                              type="button"
                              onClick={() => setProfileModalUserId(m.userId)}
                              aria-label={`View profile of ${m.displayName}`}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg px-1.5 py-1 -mx-1.5 hover:bg-[var(--rn-hover)] transition-colors"
                            >
                              <CustomIconImg
                                iconId={m.iconId}
                                token={token}
                                alt={m.displayName}
                                fallbackText={m.displayName.slice(0, 2).toUpperCase()}
                                fallbackIcon={m.isBot ? <Bot className="w-3.5 h-3.5" /> : undefined}
                                fallbackBg={m.avatarColor}
                                className="w-7 h-7 rounded-full text-[11px]"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--rn-text-secondary)] flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="truncate"
                                    style={
                                      getProfileFontFamily(m.profileFont)
                                        ? { fontFamily: getProfileFontFamily(m.profileFont) }
                                        : undefined
                                    }
                                  >
                                    {m.displayName}
                                  </span>
                                  {m.isBot && <BotTag />}
                                </p>
                                <p
                                  className="text-[11px] truncate flex items-center gap-1"
                                  style={{ color: m.roleColor || 'var(--rn-text-muted)' }}
                                >
                                  {m.roleIconId && (
                                    <RoleIconInline
                                      iconId={m.roleIconId}
                                      token={token}
                                      roleName={m.roleName || 'Role'}
                                      roleColor={m.roleColor}
                                    />
                                  )}
                                  <span className="truncate">
                                    {(() => {
                                      const roleSegments: Array<{ key: string; name: string; color?: string | null }> = [];
                                      if (m.roleName) {
                                        roleSegments.push({
                                          key: m.roleId || 'primary',
                                          name: m.roleName,
                                          color: m.roleColor,
                                        });
                                      } else if (m.globalRole === 'admin') {
                                        roleSegments.push({
                                          key: 'global-admin',
                                          name: 'Admin',
                                          color: 'var(--rn-accent)',
                                        });
                                      } else if (!m.extraRoles || m.extraRoles.length === 0) {
                                        roleSegments.push({
                                          key: 'member-default',
                                          name: 'Member',
                                          color: 'var(--rn-text-muted)',
                                        });
                                      }
                                      for (const er of m.extraRoles || []) {
                                        if (!roleSegments.some((s) => s.key === er.id || s.name === er.name)) {
                                          roleSegments.push({
                                            key: er.id,
                                            name: er.name,
                                            color: er.color,
                                          });
                                        }
                                      }
                                      return roleSegments.map((seg, idx) => (
                                        <span key={seg.key}>
                                          {idx > 0 && <span className="text-[var(--rn-text-muted)]"> · </span>}
                                          <span style={seg.color ? { color: seg.color } : undefined}>
                                            {seg.name}
                                          </span>
                                        </span>
                                      ));
                                    })()}
                                  </span>
                                </p>
                              </div>
                            </button>
                            {!m.isBot && m.userId !== user.id && (
                              <button
                                type="button"
                                onClick={() => void onStartDmWithUser(m.userId)}
                                title={`Message ${m.displayName}`}
                                aria-label={`Direct message ${m.displayName}`}
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-accent)] hover:bg-[var(--rn-hover)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 shrink-0"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </aside>
            </>
          )}
        </div>
      </main>

      {/* New DM User Picker Modal (Supports multiple separate conversations with the same person) */}
      {showNewDmPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-dm-title"
        >
          <div className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rn-border)]">
              <h2 id="new-dm-title" className="text-sm font-semibold text-[var(--rn-text-primary)]">
                Start Private Message
              </h2>
              <button
                type="button"
                onClick={() => setShowNewDmPicker(false)}
                aria-label="Close new DM dialog"
                className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 pt-3 pb-2 border-b border-[var(--rn-border)] space-y-2.5">
              {dmRestrictedByAdmin && (
                <div className="p-2.5 rounded-lg bg-[#D97706]/10 border border-[#D97706]/30 text-[11px] text-[#FCD34D]">
                  Direct messages are restricted by your administrator. Only approved contacts are
                  listed below.
                </div>
              )}
              <div>
                <label
                  htmlFor="new-dm-topic"
                  className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Conversation label{' '}
                  <span className="text-[var(--rn-text-muted)] font-normal">(optional — useful for multiple chats)</span>
                </label>
                <input
                  id="new-dm-topic"
                  type="text"
                  maxLength={60}
                  value={newDmTitle}
                  onChange={(e) => setNewDmTitle(e.target.value)}
                  placeholder="e.g. Server Maintenance, Gaming, Backup"
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>
            </div>

            <div className="p-3 max-h-80 overflow-y-auto space-y-1">
              {directoryUsers.length === 0 ? (
                <p className="p-3 text-xs text-[var(--rn-text-muted)]">
                  {dmRestrictedByAdmin
                    ? 'No approved DM contacts available. Ask an administrator to allow a DM pair.'
                    : 'No other active accounts found.'}
                </p>
              ) : (
                directoryUsers.map((u) => {
                  const existingCount = dmThreads.filter((t) => t.otherUser.id === u.id).length;
                  return (
                    <div
                      key={u.id}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-[var(--rn-hover)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CustomIconImg
                          iconId={u.iconId}
                          token={token}
                          alt={u.displayName}
                          fallbackText={u.displayName.slice(0, 2).toUpperCase()}
                          fallbackBg={u.avatarColor}
                          className="w-8 h-8 rounded-full text-xs shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
                            {u.displayName}
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                            @{u.username}
                            {existingCount > 0 ? ` · ${existingCount} active chat${existingCount === 1 ? '' : 's'}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {existingCount > 0 && !newDmTitle.trim() && (
                          <button
                            type="button"
                            onClick={async () => {
                              setShowNewDmPicker(false);
                              await onStartDmWithUser(u.id, { createNew: false });
                            }}
                            className="px-2.5 py-1 rounded-md bg-[var(--rn-bg-elevated)] hover:opacity-90 text-[11px] font-medium text-[var(--rn-text-secondary)]"
                          >
                            Open
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const title = newDmTitle.trim();
                            setShowNewDmPicker(false);
                            await onStartDmWithUser(u.id, {
                              createNew: existingCount > 0 || Boolean(title),
                              title,
                            });
                          }}
                          className="px-2.5 py-1 rounded-md bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-[11px] font-medium text-white"
                        >
                          {existingCount > 0 ? '+ New Chat' : 'Message'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Screen Share Mini-Player (persists across text channels, forums & DMs) */}
      {connectedVoiceChannelId && (() => {
        const connectedParticipants = voiceStates[connectedVoiceChannelId] || [];
        const floatingStreams: FloatingStreamEntry[] = [];
        if (localScreenStream) {
          floatingStreams.push({
            userId: user.id,
            displayName: user.displayName,
            stream: localScreenStream,
            isSelf: true,
            quality: localScreenPreset,
          });
        }
        for (const p of connectedParticipants) {
          if (p.userId === user.id) continue;
          const rs = remoteScreenStreams[p.userId];
          if (rs && rs.getVideoTracks().length > 0) {
            floatingStreams.push({
              userId: p.userId,
              displayName: p.displayName,
              stream: rs,
              isSelf: false,
              quality: p.screenQuality === '1080p30' ? '1080p30' : '720p30',
            });
          }
        }
        const viewingConnectedVoice =
          navMode === 'servers' &&
          activeChannel?.type === 'voice' &&
          activeChannel.id === connectedVoiceChannelId;
        if (
          floatingStreams.length === 0 ||
          miniPlayerDismissed ||
          (viewingConnectedVoice && !miniPlayerForcedOpen)
        ) {
          return null;
        }
        return (
          <FloatingStreamPlayer
            streams={floatingStreams}
            focusedUserId={miniPlayerFocusedUserId}
            onSelectStream={setMiniPlayerFocusedUserId}
            volume={streamVolume}
            muted={streamAudioMuted}
            deafened={voiceDeafened}
            outputDeviceId={voiceAudioSettings.outputDeviceId}
            onVolumeChange={handleStreamVolumeChange}
            onToggleMute={() => setStreamAudioMuted((m) => !m)}
            onExpandToVoice={() => {
              setMiniPlayerForcedOpen(false);
              onFocusConnectedVoiceChannel();
            }}
            onDismiss={() => {
              setMiniPlayerForcedOpen(false);
              setMiniPlayerDismissed(true);
            }}
          />
        );
      })()}

      {/* Pinned Messages Slide-Over Drawer */}
      {showPinnedDrawer && navMode === 'servers' && activeChannel && (
        <PinnedMessagesDrawer
          channelName={activeChannel.name}
          token={token}
          pinnedMessages={messages.filter((m) => m.pinned)}
          decryptedMap={decryptedMap}
          canPin={effectivePermissions.pinMessages}
          onJumpToMessage={jumpToMessage}
          onUnpinMessage={(msgId) => void handleTogglePin(msgId)}
          onClose={() => setShowPinnedDrawer(false)}
        />
      )}

      {/* Encrypted Message Edit History Modal */}
      {editHistoryTarget && (
        <MessageEditHistoryModal
          scope={editHistoryTarget.scope}
          parentId={editHistoryTarget.parentId}
          messageId={editHistoryTarget.messageId}
          authorDisplayName={editHistoryTarget.authorDisplayName}
          currentPlaintext={editHistoryTarget.currentPlaintext}
          currentEditedAt={editHistoryTarget.currentEditedAt}
          createdAt={editHistoryTarget.createdAt}
          token={token}
          roomKey={
            editHistoryTarget.scope === 'dm'
              ? activeDmKey?.key || null
              : activeRoomKey?.key || null
          }
          onClose={() => setEditHistoryTarget(null)}
        />
      )}

      {/* Modals */}
      {showAccountModal && (
        <AccountModal
          user={user}
          token={token}
          activeSessions={activeSessions}
          theme={theme}
          onThemeChange={onThemeChange}
          appearancePrefs={appearancePrefs}
          onAppearancePrefsChange={onAppearancePrefsChange}
          localWallpaperPreviewUrl={localWallpaperPreviewUrl}
          onUploadLocalWallpaper={onUploadLocalWallpaper}
          onClearLocalWallpaper={onClearLocalWallpaper}
          usingServerTheme={effectiveAppearance.usingServerTheme}
          activeServerName={activeServer?.name || null}
          onClose={() => setShowAccountModal(false)}
          onUserUpdated={onUserUpdated}
        />
      )}

      {showDesktopAppModal && (
        <DesktopAppModal
          token={token}
          onClose={() => setShowDesktopAppModal(false)}
        />
      )}

      {showCreateServer && canUserCreateServer && (
        <CreateServerModal
          token={token}
          onClose={() => setShowCreateServer(false)}
          onCreated={async (srv) => {
            setShowCreateServer(false);
            await onRefreshServers();
            onSelectNavMode('servers');
            onSelectServer(srv.id);
          }}
        />
      )}

      {showJoinServer && (
        <JoinServerModal
          token={token}
          onClose={() => setShowJoinServer(false)}
          onJoined={async (srv) => {
            setShowJoinServer(false);
            await onRefreshServers();
            onSelectNavMode('servers');
            onSelectServer(srv.id);
          }}
        />
      )}

      {createChannelConfig && activeServer && (
        <CreateChannelModal
          server={activeServer}
          token={token}
          defaultType={createChannelConfig.defaultType}
          defaultCategoryId={createChannelConfig.defaultCategoryId}
          onClose={() => setCreateChannelConfig(null)}
          onCreated={async () => {
            setCreateChannelConfig(null);
            await onRefreshServers();
          }}
        />
      )}

      {categoryModalState && activeServer && (
        <CategoryModal
          server={activeServer}
          token={token}
          category={categoryModalState.mode === 'edit' ? categoryModalState.category : null}
          onClose={() => setCategoryModalState(null)}
          onSaved={async () => {
            setCategoryModalState(null);
            await onRefreshServers();
          }}
        />
      )}

      {editingChannel && activeServer && (
        <EditChannelModal
          server={activeServer}
          channel={editingChannel}
          token={token}
          onClose={() => setEditingChannel(null)}
          onSaved={async () => {
            setEditingChannel(null);
            await onRefreshServers();
            await onRefreshMessages();
          }}
        />
      )}

      {showCreatePoll && activeChannel && (
        <CreatePollModal
          channelId={activeChannel.id}
          channelName={activeChannel.name}
          token={token}
          onClose={() => setShowCreatePoll(false)}
          onCreated={onPollUpdated}
        />
      )}

      {lightboxAttachment && (
        <MediaLightbox
          attachment={lightboxAttachment}
          token={token}
          onClose={() => setLightboxAttachment(null)}
        />
      )}

      {profileModalUserId && (
        <UserProfileModal
          userId={profileModalUserId}
          serverId={navMode === 'servers' ? activeServer?.id || null : null}
          token={token}
          currentUser={user}
          onClose={() => setProfileModalUserId(null)}
          onStartDm={onStartDmWithUser}
          onOpenOwnAccount={() => setShowAccountModal(true)}
        />
      )}

      {serverSettingsTab && activeServer && (
        <ServerSettingsModal
          server={activeServer}
          members={members}
          customReactions={customReactions}
          currentUser={user}
          token={token}
          permissions={effectivePermissions}
          initialTab={serverSettingsTab}
          publicBaseUrl={publicBaseUrl}
          onClose={() => setServerSettingsTab(null)}
          onServerDeleted={(deletedId) => {
            setServerSettingsTab(null);
            onServerDeleted?.(deletedId);
          }}
          onRefresh={async () => {
            await onRefreshServers();
            await onRefreshMembers();
            await onRefreshMessages();
          }}
          onRefreshCustomReactions={onRefreshCustomReactions}
        />
      )}
      {messageContextMenu && (
        <MessageContextMenu
          x={messageContextMenu.x}
          y={messageContextMenu.y}
          isPinned={messageContextMenu.isPinned}
          canReact={messageContextMenu.canReact}
          canReply={messageContextMenu.canReply}
          canEdit={messageContextMenu.canEdit}
          hasEditHistory={Boolean(messageContextMenu.editedAt)}
          canPin={messageContextMenu.canPin}
          canForward={messageContextMenu.plaintext !== 'Decrypting...'}
          canCopy={Boolean(messageContextMenu.plaintext && messageContextMenu.plaintext !== 'Decrypting...')}
          canDelete={messageContextMenu.canDelete}
          onClose={() => setMessageContextMenu(null)}
          onQuickReact={(emoji) => {
            void handleToggleReaction(
              messageContextMenu.messageId,
              emoji,
              messageContextMenu.scope === 'dm'
            );
          }}
          onOpenReactionPicker={() => {
            setPickerMsgId(messageContextMenu.messageId);
          }}
          onReply={() => {
            setReplyTarget({
              id: messageContextMenu.messageId,
              authorDisplayName: messageContextMenu.authorDisplayName,
              preview: messageContextMenu.plaintext.slice(0, 80),
            });
            composerInputRef.current?.focus();
          }}
          onForward={() => {
            const sourceLabel =
              messageContextMenu.scope === 'dm'
                ? `DM with ${activeDmThread?.otherUser.displayName || 'member'}`
                : `#${activeChannel?.name || 'channel'}${activeServer ? ` · ${activeServer.name}` : ''}`;
            const currentTargetId =
              messageContextMenu.scope === 'dm'
                ? activeDmThread?.id || ''
                : activeChannel?.id || '';
            setForwardSource({
              plaintext: messageContextMenu.plaintext,
              sourceLabel,
              attachments: messageContextMenu.attachments || [],
              currentTargetScope: messageContextMenu.scope,
              currentTargetId,
            });
          }}
          onEdit={() => {
            setEditingMsgId(messageContextMenu.messageId);
            setEditingDraft(messageContextMenu.plaintext);
          }}
          onViewEditHistory={() => {
            const parentId =
              messageContextMenu.scope === 'dm'
                ? activeDmThread?.id || ''
                : activeChannel?.id || '';
            if (!parentId) return;
            setEditHistoryTarget({
              scope: messageContextMenu.scope,
              parentId,
              messageId: messageContextMenu.messageId,
              authorDisplayName: messageContextMenu.authorDisplayName,
              currentPlaintext: messageContextMenu.plaintext,
              currentEditedAt: messageContextMenu.editedAt,
              createdAt: messageContextMenu.createdAt,
            });
          }}
          onTogglePin={() => {
            if (messageContextMenu.scope === 'channel') {
              void handleTogglePin(messageContextMenu.messageId);
            }
          }}
          onCopyText={() => {
            void copyTextToClipboard(messageContextMenu.plaintext);
          }}
          onInspectEncryption={() => {
            setInspectedMsgId((prev) =>
              prev === messageContextMenu.messageId ? null : messageContextMenu.messageId
            );
          }}
          onDelete={() => {
            void handleDeleteMessage(
              messageContextMenu.messageId,
              messageContextMenu.scope === 'dm'
            );
          }}
        />
      )}
      {forwardSource && (
        <ForwardMessageModal
          source={forwardSource}
          servers={servers}
          dmThreads={dmThreads}
          roomKeys={roomKeys}
          dmKeys={dmKeys}
          token={token}
          onClose={() => setForwardSource(null)}
          onForwarded={(dest) => {
            flashNotice(`Forwarded to ${dest.label}`);
          }}
        />
      )}
      {appContextMenu && (
        <AppContextMenu {...appContextMenu} onClose={() => setAppContextMenu(null)} />
      )}
      {dmRetentionModalOpen && activeDmThread && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!savingDmRetention) setDmRetentionModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="dm-retention-modal-title"
            data-testid="dm-retention-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--rn-border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#D97706]/15 text-[#F59E0B] flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="dm-retention-modal-title"
                    className="text-sm font-semibold text-[var(--rn-text-primary)] truncate"
                  >
                    Private Message Cleanup Timer
                  </h2>
                  <p className="text-xs text-[var(--rn-text-muted)] truncate">
                    {activeDmThread.title?.trim() || activeDmThread.otherUser.displayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDmRetentionModalOpen(false)}
                disabled={savingDmRetention}
                aria-label="Close cleanup timer dialog"
                className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDmRetention} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="dm-retention-select"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)]"
                >
                  Automatically delete messages older than
                </label>
                <RetentionSelector
                  id="dm-retention-select"
                  ariaLabel="Private message auto-delete cleanup time"
                  allowInherit={false}
                  neverLabel="Keep forever (never delete)"
                  value={dmRetentionDraft ?? 0}
                  onChange={setDmRetentionDraft}
                  disabled={savingDmRetention}
                />
                <p className="text-xs text-[var(--rn-text-muted)] leading-relaxed pt-1">
                  Expired messages and any files only used in this private conversation are automatically cleaned up for both participants.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDmRetentionModalOpen(false)}
                  disabled={savingDmRetention}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDmRetention}
                  data-testid="dm-retention-save-btn"
                  className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {savingDmRetention ? 'Saving...' : 'Save Timer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteDmThread && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingDmThread) setConfirmDeleteDmThread(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-dm-title"
            data-testid="confirm-delete-dm-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[var(--rn-bg-surface)] border border-[#DC2626]/40 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--rn-border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#DC2626]/15 text-[#EF4444] flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="confirm-delete-dm-title"
                    className="text-sm font-semibold text-[var(--rn-text-primary)]"
                  >
                    Delete Private Message?
                  </h2>
                  <p className="text-xs text-[var(--rn-text-muted)] truncate">
                    {confirmDeleteDmThread.title?.trim()
                      ? `${confirmDeleteDmThread.otherUser.displayName} · ${confirmDeleteDmThread.title}`
                      : confirmDeleteDmThread.otherUser.displayName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteDmThread(null)}
                disabled={deletingDmThread}
                aria-label="Close delete confirmation"
                className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[var(--rn-text-secondary)] leading-relaxed">
                This permanently removes the entire private conversation, all messages, and any unreferenced attachments stored on your NAS for both participants. This action cannot be undone.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDmThread(null)}
                  disabled={deletingDmThread}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDeleteDm()}
                  disabled={deletingDmThread}
                  data-testid="confirm-delete-dm-btn"
                  className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {deletingDmThread ? 'Deleting...' : 'Delete Conversation'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
