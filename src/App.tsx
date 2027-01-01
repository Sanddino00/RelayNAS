/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChannelPoll,
  CustomReaction,
  DmThreadSummary,
  EncryptedDmMessage,
  EncryptedForumPost,
  EncryptedMessage,
  ForumThreadSummary,
  InvitePreview,
  ReadStateSnapshot,
  ServerMember,
  ServerSummary,
  UserProfile,
  VoiceIceConfig,
  VoiceParticipant,
} from './shared/types';
import { extractInviteCodeFromLocation } from './shared/inviteLinks';
import { isUserMentioned } from './shared/markdown';
import { getMessagePreviewText, shouldDispatchNotification } from './shared/chatEnhancements';
import { applyServerOrder, sanitizeServerOrderIds } from './shared/chatFeatures';
import { reconcileFetchedMessages, upsertMessageInList } from './shared/messageSync';
import { ApiError, apiRequest } from './client/api';
import {
  clearStoredSessionToken,
  loadLastNavState,
  loadStoredSessionToken,
  saveLastNavState,
  saveStoredSessionToken,
} from './client/authSession';
import { decryptMessageText, unwrapServerRoomKey, type RoomCryptoKey } from './client/cryptoClient';
import { clearMediaCache, setMediaCacheMaxMb } from './client/mediaCache';
import {
  dispatchNativeAlert,
  loadNotificationPrefs,
  saveNotificationPrefs,
  type NotificationPreferences,
} from './client/notifications';
import {
  applyClientTheme,
  loadAppearancePrefs,
  loadClientTheme,
  saveAppearancePrefs,
  saveClientTheme,
  type ClientAppearancePrefs,
  type ClientColorScheme,
} from './client/theme';
import {
  resolveEffectiveAppearance,
  type ResolvedWorkspaceAppearance,
} from './shared/appearance';
import {
  clearLocalWallpaperRecord,
  clearServerBackgroundUrlCache,
  getOrFetchServerBackgroundUrl,
  loadLocalWallpaperRecord,
  saveLocalWallpaperFile,
} from './client/wallpaperStore';
import {
  loadVoiceAudioSettings,
  saveVoiceAudioSettings,
  VoiceAudioEngine,
  type MicStatus,
  type PeerDiagnostics,
  type VoiceAudioSettings,
  type VoiceSignalPayload,
} from './client/voiceEngine';
import type { ScreenSharePreset } from './shared/screenShare';
import { formatWindowTitleBadge } from './shared/desktopBridge';
import {
  isRustDesktopApp,
  subscribeNativeDesktopEvents,
  syncRustPttConfig,
  syncRustUnreadCount,
  syncRustVoiceState,
} from './client/desktopBridge';
import { AuthScreen, type ReauthNotice } from './components/AuthScreen';
import { ChatWorkspace } from './components/ChatWorkspace';
import { AdminDashboard, type AdminSection } from './components/AdminDashboard';
import { DesktopUpdateBanner } from './components/DesktopUpdateBanner';
import { InviteAcceptModal } from './components/InviteAcceptModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { shouldAllowNativeContextMenu } from './shared/contextMenu';

export default function App() {
  // Suppress native browser / WebView2 context menu everywhere except editable text inputs
  useEffect(() => {
    const handleGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      if (shouldAllowNativeContextMenu(e.target as HTMLElement | null)) return;
      e.preventDefault();
    };
    document.addEventListener('contextmenu', handleGlobalContextMenu);
    return () => document.removeEventListener('contextmenu', handleGlobalContextMenu);
  }, []);

  // Client-based color scheme & appearance preferences stored locally on this PC
  const [theme, setTheme] = useState<ClientColorScheme>(() => loadClientTheme());
  const [appearancePrefs, setAppearancePrefs] = useState<ClientAppearancePrefs>(() =>
    loadAppearancePrefs()
  );
  const [localWallpaperUrl, setLocalWallpaperUrl] = useState<string | null>(null);
  const [serverBackgroundUrl, setServerBackgroundUrl] = useState<string | null>(null);
  const localWallpaperUrlRef = useRef<string | null>(null);

  // Auth session token (persisted via authSession helper so reloads & app restarts stay signed in)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeSessions, setActiveSessions] = useState<number>(1);
  const [needsAdminSetup, setNeedsAdminSetup] = useState<boolean>(false);
  const [publicBaseUrl, setPublicBaseUrl] = useState<string>('');
  const [bootLoading, setBootLoading] = useState<boolean>(true);
  const [reauthNotice, setReauthNotice] = useState<ReauthNotice | null>(null);

  // Shareable /invite/:code landing state (works both before and after sign-in)
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? extractInviteCodeFromLocation(window.location.pathname, window.location.search)
      : null
  );
  const [pendingInvitePreview, setPendingInvitePreview] = useState<InvitePreview | null>(null);
  const [pendingInviteLoading, setPendingInviteLoading] = useState<boolean>(false);
  const [pendingInviteError, setPendingInviteError] = useState<string | null>(null);

  const [view, setView] = useState<'chat' | 'admin'>('chat');
  const [adminInitialSection, setAdminInitialSection] = useState<AdminSection>('overview');
  const [navMode, setNavMode] = useState<'servers' | 'dms'>('servers');

  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<EncryptedMessage[]>([]);
  const [polls, setPolls] = useState<ChannelPoll[]>([]);
  const [members, setMembers] = useState<ServerMember[]>([]);

  // Notification preferences (desktop alerts, chime sound, per-channel & per-DM mutes)
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(() =>
    loadNotificationPrefs()
  );

  // Forum state
  const [forumThreads, setForumThreads] = useState<ForumThreadSummary[]>([]);
  const [activeForumThreadId, setActiveForumThreadId] = useState<string | null>(null);
  const [forumPosts, setForumPosts] = useState<EncryptedForumPost[]>([]);

  // Voice & P2P screen share state (Direct P2P WebRTC Mesh + WS signaling)
  const [voiceStates, setVoiceStates] = useState<Record<string, VoiceParticipant[]>>({});
  const [connectedVoiceChannelId, setConnectedVoiceChannelId] = useState<string | null>(null);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [voiceDeafened, setVoiceDeafened] = useState<boolean>(false);
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceIceConfig, setVoiceIceConfig] = useState<VoiceIceConfig | null>(null);
  const [voiceAudioSettings, setVoiceAudioSettings] = useState<VoiceAudioSettings>(() =>
    loadVoiceAudioSettings()
  );
  const [pttActive, setPttActive] = useState<boolean>(false);
  const [voiceInputLevel, setVoiceInputLevel] = useState<number>(0);
  const [voiceNoiseGateOpen, setVoiceNoiseGateOpen] = useState<boolean>(false);
  const [micTestActive, setMicTestActive] = useState<boolean>(false);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [localScreenPreset, setLocalScreenPreset] = useState<ScreenSharePreset>('720p30');
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Record<string, MediaStream>>({});
  const [peerDiagnostics, setPeerDiagnostics] = useState<Record<string, PeerDiagnostics>>({});
  const [voiceAudioBlocked, setVoiceAudioBlocked] = useState<boolean>(false);

  // Unread & @mention counters (cleared when opening channel or DM)
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [mentionsByChannel, setMentionsByChannel] = useState<Record<string, number>>({});
  const [unreadByDm, setUnreadByDm] = useState<Record<string, number>>({});
  const [readStates, setReadStates] = useState<ReadStateSnapshot>({
    channels: {},
    dms: {},
    dmPartnerReads: {},
  });
  const serverOrderRef = useRef<string[]>(
    (() => {
      try {
        const raw = window.localStorage.getItem('relaynas_server_order_v1');
        return raw ? sanitizeServerOrderIds(JSON.parse(raw)) : [];
      } catch {
        return [];
      }
    })()
  );

  const [dmThreads, setDmThreads] = useState<DmThreadSummary[]>([]);
  const [activeDmThreadId, setActiveDmThreadId] = useState<string | null>(null);
  const [dmMessages, setDmMessages] = useState<EncryptedDmMessage[]>([]);

  const [customReactions, setCustomReactions] = useState<CustomReaction[]>([]);

  const [roomKeys, setRoomKeys] = useState<
    Record<string, { key: RoomCryptoKey; fingerprint: string }>
  >({});
  const [dmKeys, setDmKeys] = useState<
    Record<string, { key: RoomCryptoKey; fingerprint: string }>
  >({});

  const wsRef = useRef<WebSocket | null>(null);
  const voiceEngineRef = useRef<VoiceAudioEngine | null>(null);
  const serversRef = useRef<ServerSummary[]>([]);
  const navModeRef = useRef<'servers' | 'dms'>('servers');
  const activeChannelRef = useRef<string | null>(null);
  const activeServerRef = useRef<string | null>(null);
  const activeForumThreadRef = useRef<string | null>(null);
  const dmThreadsRef = useRef<DmThreadSummary[]>([]);
  const activeDmThreadRef = useRef<string | null>(null);
  const connectedVoiceChannelRef = useRef<string | null>(null);
  const voiceMutedRef = useRef<boolean>(false);
  const voiceDeafenedRef = useRef<boolean>(false);
  const voiceAudioSettingsRef = useRef<VoiceAudioSettings>(voiceAudioSettings);
  const notificationPrefsRef = useRef<NotificationPreferences>(notificationPrefs);
  const roomKeysRef = useRef<Record<string, { key: RoomCryptoKey; fingerprint: string }>>({});
  const dmKeysRef = useRef<Record<string, { key: RoomCryptoKey; fingerprint: string }>>({});
  const userRef = useRef<UserProfile | null>(null);
  const membersRef = useRef<ServerMember[]>([]);
  const channelFetchSeqRef = useRef<number>(0);
  const dmFetchSeqRef = useRef<number>(0);
  const channelCreatedDuringFetchRef = useRef<Map<string, EncryptedMessage[]>>(new Map());
  const dmCreatedDuringFetchRef = useRef<Map<string, EncryptedDmMessage[]>>(new Map());

  serversRef.current = servers;
  navModeRef.current = navMode;
  activeChannelRef.current = activeChannelId;
  activeServerRef.current = activeServerId;
  activeForumThreadRef.current = activeForumThreadId;
  dmThreadsRef.current = dmThreads;
  activeDmThreadRef.current = activeDmThreadId;
  connectedVoiceChannelRef.current = connectedVoiceChannelId;
  voiceMutedRef.current = voiceMuted;
  voiceDeafenedRef.current = voiceDeafened;
  voiceAudioSettingsRef.current = voiceAudioSettings;
  notificationPrefsRef.current = notificationPrefs;
  roomKeysRef.current = roomKeys;
  dmKeysRef.current = dmKeys;
  userRef.current = user;
  membersRef.current = members;

  const handleUpdateNotificationPrefs = useCallback((next: NotificationPreferences) => {
    setNotificationPrefs(next);
    notificationPrefsRef.current = next;
    saveNotificationPrefs(next);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>): boolean => {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  // Lazily create Direct P2P WebRTC Voice + Screen Share engine
  const getVoiceEngine = useCallback((): VoiceAudioEngine => {
    if (!voiceEngineRef.current) {
      voiceEngineRef.current = new VoiceAudioEngine({
        sendSignal: (targetUserId, channelId, signal) => {
          sendWs({ type: 'voice:signal', targetUserId, channelId, signal });
        },
        onSpeakingChange: (speaking) => {
          if (connectedVoiceChannelRef.current) {
            sendWs({ type: 'voice:update', speaking });
          }
        },
        onMicStatusChange: (status, notice) => {
          setMicStatus(status);
          setMicNotice(notice);
        },
        onInputLevel: (level) => {
          setVoiceInputLevel(level);
        },
        onNoiseGateChange: (open) => {
          setVoiceNoiseGateOpen(open);
        },
        onLocalScreenShareChange: (stream, preset) => {
          setLocalScreenStream(stream);
          if (preset) {
            setLocalScreenPreset(preset);
          }
          if (connectedVoiceChannelRef.current) {
            sendWs({
              type: 'voice:update',
              screenSharing: Boolean(stream),
              screenQuality: stream ? preset || '720p30' : null,
            });
          }
        },
        onRemoteScreenStreamsChange: (streams) => {
          setRemoteScreenStreams(streams);
        },
        onAudioPlaybackBlockedChange: (blocked) => {
          setVoiceAudioBlocked(blocked);
        },
      });
    }
    if (userRef.current?.id) {
      voiceEngineRef.current.setSelfUserId(userRef.current.id);
    }
    voiceEngineRef.current.setDirectP2pOnly(voiceAudioSettingsRef.current.p2pDirectOnly);
    return voiceEngineRef.current;
  }, [sendWs]);

  // Ensure voice engine cleans up on app unmount
  useEffect(() => {
    return () => {
      voiceEngineRef.current?.disconnect();
    };
  }, []);

  const activeServerSummary =
    servers.find((s) => s.id === activeServerId) || null;
  const effectiveAppearance: ResolvedWorkspaceAppearance = resolveEffectiveAppearance(
    theme,
    appearancePrefs,
    activeServerSummary?.themeConfig || null,
    Boolean(token && user && view === 'chat' && navMode === 'servers')
  );
  const activeWallpaperUrl =
    effectiveAppearance.wallpaperSource === 'server'
      ? serverBackgroundUrl
      : effectiveAppearance.wallpaperSource === 'local'
        ? localWallpaperUrl
        : null;

  // Load any saved local PC wallpaper (image/GIF/video) from IndexedDB on boot
  useEffect(() => {
    let cancelled = false;
    loadLocalWallpaperRecord()
      .then((rec) => {
        if (cancelled) return;
        if (rec) {
          const url = URL.createObjectURL(rec.blob);
          if (localWallpaperUrlRef.current) {
            URL.revokeObjectURL(localWallpaperUrlRef.current);
          }
          localWallpaperUrlRef.current = url;
          setLocalWallpaperUrl(url);
          setAppearancePrefs((prev) => {
            if (
              prev.hasLocalWallpaper &&
              prev.localWallpaperKind === rec.kind &&
              prev.localWallpaperName === rec.name
            ) {
              return prev;
            }
            const next: ClientAppearancePrefs = {
              ...prev,
              hasLocalWallpaper: true,
              localWallpaperKind: rec.kind,
              localWallpaperName: rec.name,
            };
            saveAppearancePrefs(next);
            return next;
          });
        } else {
          setLocalWallpaperUrl(null);
          setAppearancePrefs((prev) => {
            if (!prev.hasLocalWallpaper) return prev;
            const next: ClientAppearancePrefs = {
              ...prev,
              hasLocalWallpaper: false,
              localWallpaperKind: null,
              localWallpaperName: null,
            };
            saveAppearancePrefs(next);
            return next;
          });
        }
      })
      .catch(() => {
        // Ignore IndexedDB unavailability
      });
    return () => {
      cancelled = true;
      if (localWallpaperUrlRef.current) {
        URL.revokeObjectURL(localWallpaperUrlRef.current);
        localWallpaperUrlRef.current = null;
      }
    };
  }, []);

  // Fetch authenticated server background Blob URL when viewing a themed server
  useEffect(() => {
    let cancelled = false;
    if (
      !token ||
      effectiveAppearance.wallpaperSource !== 'server' ||
      !effectiveAppearance.serverBackgroundId
    ) {
      setServerBackgroundUrl(null);
      return;
    }
    getOrFetchServerBackgroundUrl(effectiveAppearance.serverBackgroundId, token)
      .then((url) => {
        if (!cancelled) setServerBackgroundUrl(url);
      })
      .catch(() => {
        if (!cancelled) setServerBackgroundUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, effectiveAppearance.wallpaperSource, effectiveAppearance.serverBackgroundId]);

  // Apply effective theme colors, frosted glass panel variables, and corner radius
  useEffect(() => {
    const showWallpaper = Boolean(token && user && view === 'chat' && activeWallpaperUrl);
    applyClientTheme(effectiveAppearance.colors, {
      hasWallpaper: showWallpaper,
      panelOpacity: effectiveAppearance.panelOpacity,
      cornerRadiusPx: effectiveAppearance.cornerRadiusPx,
    });
  }, [
    token,
    user,
    view,
    activeWallpaperUrl,
    effectiveAppearance.colors,
    effectiveAppearance.panelOpacity,
    effectiveAppearance.cornerRadiusPx,
  ]);

  const handleThemeChange = useCallback((next: ClientColorScheme) => {
    setTheme(next);
    saveClientTheme(next);
  }, []);

  const handleAppearancePrefsChange = useCallback((next: ClientAppearancePrefs) => {
    setAppearancePrefs(next);
    saveAppearancePrefs(next);
  }, []);

  const handleUploadLocalWallpaper = useCallback(async (file: File) => {
    const saved = await saveLocalWallpaperFile(file);
    const url = URL.createObjectURL(saved.blob);
    if (localWallpaperUrlRef.current) {
      URL.revokeObjectURL(localWallpaperUrlRef.current);
    }
    localWallpaperUrlRef.current = url;
    setLocalWallpaperUrl(url);
    setAppearancePrefs((prev) => {
      const next: ClientAppearancePrefs = {
        ...prev,
        hasLocalWallpaper: true,
        localWallpaperKind: saved.kind,
        localWallpaperName: saved.name,
      };
      saveAppearancePrefs(next);
      return next;
    });
  }, []);

  const handleClearLocalWallpaper = useCallback(async () => {
    await clearLocalWallpaperRecord();
    if (localWallpaperUrlRef.current) {
      URL.revokeObjectURL(localWallpaperUrlRef.current);
      localWallpaperUrlRef.current = null;
    }
    setLocalWallpaperUrl(null);
    setAppearancePrefs((prev) => {
      const next: ClientAppearancePrefs = {
        ...prev,
        hasLocalWallpaper: false,
        localWallpaperKind: null,
        localWallpaperName: null,
      };
      saveAppearancePrefs(next);
      return next;
    });
  }, []);

  // Initial auth status check + automatic session restoration across refreshes & app restarts
  const clearPendingInvite = useCallback(() => {
    setPendingInviteCode(null);
    setPendingInvitePreview(null);
    setPendingInviteError(null);
    setPendingInviteLoading(false);
    if (typeof window !== 'undefined') {
      const hasInviteInUrl = Boolean(
        extractInviteCodeFromLocation(window.location.pathname, window.location.search)
      );
      if (hasInviteInUrl) {
        window.history.replaceState(null, '', '/');
      }
    }
  }, []);

  // Listen for browser navigation & in-app clicks on same-origin /invite/:code links
  useEffect(() => {
    const syncFromLocation = () => {
      const code = extractInviteCodeFromLocation(window.location.pathname, window.location.search);
      if (code) {
        setPendingInviteCode(code);
      }
    };
    const handleDocumentLinkClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      try {
        const parsed = new URL(anchor.href, window.location.origin);
        if (parsed.origin !== window.location.origin) return;
        const code = extractInviteCodeFromLocation(parsed.pathname, parsed.search);
        if (code) {
          e.preventDefault();
          setPendingInviteCode(code);
          window.history.replaceState(null, '', `/invite/${encodeURIComponent(code)}`);
        }
      } catch {
        // ignore invalid hrefs
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    document.addEventListener('click', handleDocumentLinkClick);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      document.removeEventListener('click', handleDocumentLinkClick);
    };
  }, []);

  // Fetch invite preview whenever a /invite/:code URL is active (both signed out & signed in)
  useEffect(() => {
    if (!pendingInviteCode) {
      setPendingInvitePreview(null);
      setPendingInviteError(null);
      setPendingInviteLoading(false);
      return;
    }
    let cancelled = false;
    setPendingInviteLoading(true);
    setPendingInviteError(null);
    apiRequest<{ invite: InvitePreview }>(`/api/invites/${encodeURIComponent(pendingInviteCode)}`, {
      token: token || undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setPendingInvitePreview(res.invite);
        setPendingInviteError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPendingInvitePreview(null);
        setPendingInviteError(
          err instanceof Error ? err.message : 'This invite link is invalid or has expired.'
        );
      })
      .finally(() => {
        if (!cancelled) setPendingInviteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pendingInviteCode, token]);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<{ needsAdminSetup: boolean; publicBaseUrl?: string }>(
        '/api/auth/status'
      );
      setNeedsAdminSetup(status.needsAdminSetup);
      if (typeof status.publicBaseUrl === 'string') {
        setPublicBaseUrl(status.publicBaseUrl);
      }
    } catch {
      // Keep default auth status on transient error
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession() {
      try {
        const statusPromise = apiRequest<{ needsAdminSetup: boolean; publicBaseUrl?: string }>(
          '/api/auth/status'
        ).catch(() => ({ needsAdminSetup: false, publicBaseUrl: '' }));
        const stored = loadStoredSessionToken();

        if (stored?.token) {
          try {
            const [status, me] = await Promise.all([
              statusPromise,
              apiRequest<{
                user: UserProfile;
                activeSessions: number;
                memoryLimitMb?: number;
                clientMediaCacheMaxMb?: number;
              }>('/api/auth/me', { token: stored.token }),
            ]);
            if (cancelled) return;
            setNeedsAdminSetup(status.needsAdminSetup);
            if (typeof status.publicBaseUrl === 'string') {
              setPublicBaseUrl(status.publicBaseUrl);
            }
            setToken(stored.token);
            setUser(me.user);
            setActiveSessions(me.activeSessions);
            if (typeof me.clientMediaCacheMaxMb === 'number') {
              setMediaCacheMaxMb(me.clientMediaCacheMaxMb);
            }
            const lastNav = loadLastNavState();
            if (lastNav) {
              navModeRef.current = lastNav.navMode;
              activeServerRef.current = lastNav.activeServerId;
              activeChannelRef.current = lastNav.activeChannelId;
              activeDmThreadRef.current = lastNav.activeDmThreadId;
              setNavMode(lastNav.navMode);
              setActiveServerId(lastNav.activeServerId);
              setActiveChannelId(lastNav.activeChannelId);
              setActiveDmThreadId(lastNav.activeDmThreadId);
            }
            return;
          } catch (err) {
            if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
              if (err.code === 'PASSWORD_CHANGED') {
                setReauthNotice({
                  reason:
                    err.message ||
                    'Your password was changed on another device. Please sign in again to unlock your encryption key.',
                  username: err.username || null,
                });
              }
              clearStoredSessionToken();
            }
          }
        }

        const status = await statusPromise;
        if (!cancelled) {
          setNeedsAdminSetup(status.needsAdminSetup);
          if (typeof status.publicBaseUrl === 'string') {
            setPublicBaseUrl(status.publicBaseUrl);
          }
        }
      } finally {
        if (!cancelled) {
          setBootLoading(false);
        }
      }
    }

    void bootstrapSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist last active server/channel/DM so reloads land right back where the user left off
  useEffect(() => {
    if (!token || !user) return;
    saveLastNavState({
      navMode,
      activeServerId,
      activeChannelId,
      activeDmThreadId,
    });
  }, [token, user, navMode, activeServerId, activeChannelId, activeDmThreadId]);

  // Unwrap AES-256-GCM room keys locally in browser for each server
  const ensureRoomKeys = useCallback(async (serverList: ServerSummary[]) => {
    const unlocked: Record<string, { key: RoomCryptoKey; fingerprint: string }> = {};
    for (const srv of serverList) {
      if (!srv.roomKeyWrapped) continue;
      try {
        const res = await unwrapServerRoomKey(srv.roomKeyWrapped, srv.inviteCode, srv.id);
        unlocked[srv.id] = { key: res.roomKey, fingerprint: res.keyFingerprint };
      } catch {
        // Ignore unwrap failures
      }
    }
    roomKeysRef.current = { ...roomKeysRef.current, ...unlocked };
    setRoomKeys((prev) => ({ ...prev, ...unlocked }));
  }, []);

  // Unwrap AES-256-GCM keys locally for each private DM thread
  const ensureDmKeys = useCallback(async (threads: DmThreadSummary[]) => {
    const unlocked: Record<string, { key: RoomCryptoKey; fingerprint: string }> = {};
    for (const t of threads) {
      if (!t.roomKeyWrapped || !t.keySecret) continue;
      try {
        const res = await unwrapServerRoomKey(t.roomKeyWrapped, t.keySecret, t.id);
        unlocked[t.id] = { key: res.roomKey, fingerprint: res.keyFingerprint };
      } catch {
        // Ignore
      }
    }
    dmKeysRef.current = { ...dmKeysRef.current, ...unlocked };
    setDmKeys((prev) => ({ ...prev, ...unlocked }));
  }, []);

  const fetchServers = useCallback(async () => {
    if (!token) return;
    const res = await apiRequest<{ servers: ServerSummary[] }>('/api/servers', { token });
    const ordered = applyServerOrder(res.servers, serverOrderRef.current);
    serversRef.current = ordered;
    setServers(ordered);
    await ensureRoomKeys(ordered);

    if (ordered.length > 0) {
      const currentSrv =
        ordered.find((s) => s.id === activeServerRef.current) || ordered[0];
      activeServerRef.current = currentSrv.id;
      setActiveServerId(currentSrv.id);
      const currentCh =
        currentSrv.channels.find((c) => c.id === activeChannelRef.current) ||
        currentSrv.channels.find((c) => c.type === 'text') ||
        currentSrv.channels[0];
      activeChannelRef.current = currentCh?.id || null;
      setActiveChannelId(currentCh?.id || null);
    } else {
      activeServerRef.current = null;
      activeChannelRef.current = null;
      setActiveServerId(null);
      setActiveChannelId(null);
    }
  }, [token, ensureRoomKeys]);

  const fetchReadStates = useCallback(async () => {
    if (!token) return;
    try {
      const snapshot = await apiRequest<ReadStateSnapshot>('/api/read-states', { token });
      setReadStates(snapshot);
    } catch {
      // Non-fatal
    }
  }, [token]);

  const handleMarkRead = useCallback(
    async (
      scope: 'channel' | 'dm',
      targetId: string,
      lastReadMessageId: string | null,
      lastReadAt: number
    ) => {
      if (!token || !targetId) return;
      const safeAt = Number.isFinite(lastReadAt) && lastReadAt > 0 ? Math.floor(lastReadAt) : Date.now();
      setReadStates((prev) => {
        const bucketKey = scope === 'channel' ? 'channels' : 'dms';
        const existing = prev[bucketKey][targetId];
        if (existing && existing.lastReadAt >= safeAt) {
          return prev;
        }
        return {
          ...prev,
          [bucketKey]: {
            ...prev[bucketKey],
            [targetId]: {
              lastReadMessageId: lastReadMessageId || existing?.lastReadMessageId || null,
              lastReadAt: safeAt,
            },
          },
        };
      });
      try {
        await apiRequest('/api/read-states', {
          method: 'POST',
          token,
          body: { scope, targetId, lastReadMessageId, lastReadAt: safeAt },
        });
      } catch {
        // Ignore transient network errors
      }
    },
    [token]
  );

  const handleReorderServers = useCallback(
    async (orderedIds: string[]) => {
      const clean = sanitizeServerOrderIds(orderedIds);
      serverOrderRef.current = clean;
      try {
        window.localStorage.setItem('relaynas_server_order_v1', JSON.stringify(clean));
      } catch {
        // Ignore storage errors
      }
      setServers((prev) => {
        const next = applyServerOrder(prev, clean);
        serversRef.current = next;
        return next;
      });
      if (!token) return;
      try {
        await apiRequest('/api/users/me/server-order', {
          method: 'PUT',
          token,
          body: { serverOrder: clean },
        });
      } catch {
        // Local mirror still keeps the order until next sync
      }
    },
    [token]
  );

  const fetchMembers = useCallback(async () => {
    if (!token || !activeServerRef.current) return;
    const res = await apiRequest<{ members: ServerMember[] }>(
      `/api/servers/${activeServerRef.current}/members`,
      { token }
    );
    setMembers(res.members);
  }, [token]);

  const handleMessageCreated = useCallback((channelId: string, msg: EncryptedMessage) => {
    const pending = channelCreatedDuringFetchRef.current.get(channelId) || [];
    channelCreatedDuringFetchRef.current.set(channelId, upsertMessageInList(pending, msg));
    if (channelId === activeChannelRef.current && navModeRef.current === 'servers') {
      setMessages((prev) => upsertMessageInList(prev, msg));
    }
  }, []);

  const handleDmMessageCreated = useCallback((threadId: string, msg: EncryptedDmMessage) => {
    const pending = dmCreatedDuringFetchRef.current.get(threadId) || [];
    dmCreatedDuringFetchRef.current.set(threadId, upsertMessageInList(pending, msg));
    if (threadId === activeDmThreadRef.current && navModeRef.current === 'dms') {
      setDmMessages((prev) => upsertMessageInList(prev, msg));
    }
  }, []);

  const fetchMessages = useCallback(
    async (explicitChannelId?: string) => {
      const targetChannelId = explicitChannelId ?? activeChannelRef.current;
      if (!token || !targetChannelId) {
        setMessages([]);
        return;
      }
      const srv = serversRef.current.find((s) => s.id === activeServerRef.current);
      const ch = srv?.channels.find((c) => c.id === targetChannelId);
      if (ch && ch.type !== 'text') {
        setMessages([]);
        return;
      }
      const reqSeq = ++channelFetchSeqRef.current;
      channelCreatedDuringFetchRef.current.set(targetChannelId, []);
      const res = await apiRequest<{ messages: EncryptedMessage[] }>(
        `/api/channels/${targetChannelId}/messages`,
        { token }
      );
      if (reqSeq !== channelFetchSeqRef.current || activeChannelRef.current !== targetChannelId) {
        return;
      }
      const createdDuringFetch = channelCreatedDuringFetchRef.current.get(targetChannelId) || [];
      channelCreatedDuringFetchRef.current.delete(targetChannelId);
      setMessages(reconcileFetchedMessages(res.messages, createdDuringFetch));
    },
    [token]
  );

  const fetchPolls = useCallback(async () => {
    if (!token || !activeChannelRef.current) {
      setPolls([]);
      return;
    }
    const srv = serversRef.current.find((s) => s.id === activeServerRef.current);
    const ch = srv?.channels.find((c) => c.id === activeChannelRef.current);
    if (ch && ch.type !== 'text') {
      setPolls([]);
      return;
    }
    try {
      const res = await apiRequest<{ polls: ChannelPoll[] }>(
        `/api/channels/${activeChannelRef.current}/polls`,
        { token }
      );
      setPolls(res.polls);
    } catch {
      setPolls([]);
    }
  }, [token]);

  const handlePollUpdated = useCallback((poll: ChannelPoll) => {
    setPolls((prev) => {
      const idx = prev.findIndex((p) => p.id === poll.id);
      if (idx === -1) return [...prev, poll];
      const next = [...prev];
      next[idx] = poll;
      return next;
    });
  }, []);

  const handlePollDeleted = useCallback((pollId: string) => {
    setPolls((prev) => prev.filter((p) => p.id !== pollId));
  }, []);

  const fetchForumThreads = useCallback(async () => {
    if (!token || !activeChannelRef.current) {
      setForumThreads([]);
      return;
    }
    const srv = serversRef.current.find((s) => s.id === activeServerRef.current);
    const ch = srv?.channels.find((c) => c.id === activeChannelRef.current);
    if (!ch || ch.type !== 'forum') {
      setForumThreads([]);
      return;
    }
    const res = await apiRequest<{ threads: ForumThreadSummary[] }>(
      `/api/forums/${ch.id}/threads`,
      { token }
    );
    setForumThreads(res.threads);
  }, [token]);

  const fetchForumPosts = useCallback(async () => {
    if (!token || !activeForumThreadRef.current) {
      setForumPosts([]);
      return;
    }
    const res = await apiRequest<{ posts: EncryptedForumPost[] }>(
      `/api/forum-threads/${activeForumThreadRef.current}/posts`,
      { token }
    );
    setForumPosts(res.posts);
  }, [token]);

  const fetchDmThreads = useCallback(async () => {
    if (!token) return;
    const res = await apiRequest<{ threads: DmThreadSummary[] }>('/api/dms', { token });
    dmThreadsRef.current = res.threads;
    setDmThreads(res.threads);
    await ensureDmKeys(res.threads);
    if (
      activeDmThreadRef.current &&
      !res.threads.some((t) => t.id === activeDmThreadRef.current)
    ) {
      const nextId = res.threads[0]?.id || null;
      activeDmThreadRef.current = nextId;
      setActiveDmThreadId(nextId);
      setDmMessages([]);
    } else if (!activeDmThreadRef.current && res.threads.length > 0) {
      activeDmThreadRef.current = res.threads[0].id;
      setActiveDmThreadId(res.threads[0].id);
    }
  }, [token, ensureDmKeys]);

  const handleDmThreadDeleted = useCallback((deletedThreadId: string) => {
    if (!deletedThreadId) return;
    const remaining = dmThreadsRef.current.filter((t) => t.id !== deletedThreadId);
    dmThreadsRef.current = remaining;
    setDmThreads(remaining);
    setUnreadByDm((prev) => {
      if (!prev[deletedThreadId]) return prev;
      const next = { ...prev };
      delete next[deletedThreadId];
      return next;
    });
    if (activeDmThreadRef.current === deletedThreadId) {
      const nextThread = remaining[0] || null;
      activeDmThreadRef.current = nextThread?.id || null;
      setActiveDmThreadId(nextThread?.id || null);
      setDmMessages([]);
    }
  }, []);

  const fetchDmMessages = useCallback(
    async (explicitThreadId?: string) => {
      const targetThreadId = explicitThreadId ?? activeDmThreadRef.current;
      if (!token || !targetThreadId) {
        setDmMessages([]);
        return;
      }
      const reqSeq = ++dmFetchSeqRef.current;
      dmCreatedDuringFetchRef.current.set(targetThreadId, []);
      const res = await apiRequest<{ messages: EncryptedDmMessage[] }>(
        `/api/dms/${targetThreadId}/messages`,
        { token }
      );
      if (reqSeq !== dmFetchSeqRef.current || activeDmThreadRef.current !== targetThreadId) {
        return;
      }
      const createdDuringFetch = dmCreatedDuringFetchRef.current.get(targetThreadId) || [];
      dmCreatedDuringFetchRef.current.delete(targetThreadId);
      setDmMessages(reconcileFetchedMessages(res.messages, createdDuringFetch));
    },
    [token]
  );

  const fetchCustomReactions = useCallback(async () => {
    if (!token) return;
    const res = await apiRequest<{ customReactions: CustomReaction[] }>('/api/custom-reactions', {
      token,
    });
    setCustomReactions(res.customReactions);
  }, [token]);

  const fetchVoiceIceConfig = useCallback(async () => {
    if (!token) return;
    try {
      const cfg = await apiRequest<VoiceIceConfig>('/api/voice/ice-config', { token });
      setVoiceIceConfig(cfg);
      voiceEngineRef.current?.setIceServers(cfg.iceServers);
    } catch {
      // Fall back to default STUN servers
    }
  }, [token]);

  const handleUpdateVoiceAudioSettings = useCallback(
    (next: VoiceAudioSettings) => {
      const prev = voiceAudioSettingsRef.current;
      setVoiceAudioSettings(next);
      voiceAudioSettingsRef.current = next;
      saveVoiceAudioSettings(next);

      void voiceEngineRef.current?.configureAudio({
        inputDeviceId: next.inputDeviceId,
        outputDeviceId: next.outputDeviceId,
        noiseSuppression: next.noiseSuppression,
        echoCancellation: next.echoCancellation,
        autoGainControl: next.autoGainControl,
        noiseGateEnabled: next.noiseGateEnabled,
        noiseGateHoldMs: next.noiseGateHoldMs,
        pushToTalk: next.pushToTalk,
        vadThreshold: next.vadThreshold,
        p2pDirectOnly: next.p2pDirectOnly,
      });

      // When enabling Push-to-Talk while connected, mute mic until PTT key is held
      if (next.pushToTalk && !prev.pushToTalk && connectedVoiceChannelRef.current) {
        setPttActive(false);
        setVoiceMuted(true);
        voiceMutedRef.current = true;
        voiceEngineRef.current?.setMuted(true);
        sendWs({
          type: 'voice:update',
          muted: true,
          deafened: voiceDeafenedRef.current,
        });
      }
      if (!next.pushToTalk && prev.pushToTalk) {
        setPttActive(false);
      }
    },
    [sendWs]
  );

  // Voice actions
  const handleJoinVoiceChannel = useCallback(
    async (channelId: string) => {
      setVoiceError(null);
      const engine = getVoiceEngine();
      if (userRef.current?.id) {
        engine.setSelfUserId(userRef.current.id);
      }
      if (voiceIceConfig?.iceServers) {
        engine.setIceServers(voiceIceConfig.iceServers);
      }
      await engine.configureAudio({
        inputDeviceId: voiceAudioSettingsRef.current.inputDeviceId,
        outputDeviceId: voiceAudioSettingsRef.current.outputDeviceId,
        noiseSuppression: voiceAudioSettingsRef.current.noiseSuppression,
        echoCancellation: voiceAudioSettingsRef.current.echoCancellation,
        autoGainControl: voiceAudioSettingsRef.current.autoGainControl,
        noiseGateEnabled: voiceAudioSettingsRef.current.noiseGateEnabled,
        noiseGateHoldMs: voiceAudioSettingsRef.current.noiseGateHoldMs,
        pushToTalk: voiceAudioSettingsRef.current.pushToTalk,
        vadThreshold: voiceAudioSettingsRef.current.vadThreshold,
        p2pDirectOnly: voiceAudioSettingsRef.current.p2pDirectOnly,
      });
      const shouldStartMuted =
        voiceAudioSettingsRef.current.pushToTalk || voiceAudioSettingsRef.current.muteOnJoin;
      const initialMuted = shouldStartMuted ? true : voiceMutedRef.current;
      if (shouldStartMuted) {
        setVoiceMuted(true);
        voiceMutedRef.current = true;
        setPttActive(false);
      }
      await engine.start(channelId, initialMuted, voiceDeafenedRef.current);
      setConnectedVoiceChannelId(channelId);
      connectedVoiceChannelRef.current = channelId;
      sendWs({
        type: 'voice:join',
        channelId,
        muted: initialMuted,
        deafened: voiceDeafenedRef.current,
      });
    },
    [getVoiceEngine, sendWs, voiceIceConfig]
  );

  const handleLeaveVoiceChannel = useCallback(() => {
    setVoiceError(null);
    setVoiceAudioBlocked(false);
    setPttActive(false);
    setMicTestActive(false);
    setVoiceInputLevel(0);
    setVoiceNoiseGateOpen(false);
    setLocalScreenStream(null);
    setRemoteScreenStreams({});
    setPeerDiagnostics({});
    voiceEngineRef.current?.disconnect();
    setConnectedVoiceChannelId(null);
    connectedVoiceChannelRef.current = null;
    sendWs({ type: 'voice:leave' });
  }, [sendWs]);

  const handleUnlockVoiceAudio = useCallback(async () => {
    await voiceEngineRef.current?.unlockAudioPlayback();
  }, []);

  const forceReauthSignOut = useCallback(
    (notice: ReauthNotice) => {
      handleLeaveVoiceChannel();
      clearStoredSessionToken();
      clearMediaCache();
      serversRef.current = [];
      activeServerRef.current = null;
      activeChannelRef.current = null;
      activeDmThreadRef.current = null;
      setToken(null);
      setUser(null);
      setServers([]);
      setActiveServerId(null);
      setActiveChannelId(null);
      setMessages([]);
      setPolls([]);
      setMembers([]);
      setForumThreads([]);
      setActiveForumThreadId(null);
      setForumPosts([]);
      setVoiceStates({});
      setVoiceError(null);
      setVoiceIceConfig(null);
      setVoiceInputLevel(0);
      setMicTestActive(false);
      setUnreadByChannel({});
      setMentionsByChannel({});
      setUnreadByDm({});
      setDmThreads([]);
      setActiveDmThreadId(null);
      setDmMessages([]);
      setCustomReactions([]);
      setRoomKeys({});
      setDmKeys({});
      setView('chat');
      setNavMode('servers');
      setReauthNotice(notice);
      void loadAuthStatus();
    },
    [handleLeaveVoiceChannel, loadAuthStatus]
  );

  const handleStartScreenShare = useCallback(
    async (preset: ScreenSharePreset, includeAudio: boolean) => {
      if (!connectedVoiceChannelRef.current) {
        setVoiceError('Join a voice channel before starting a P2P screen share.');
        return;
      }
      try {
        setVoiceError(null);
        const engine = getVoiceEngine();
        await engine.startScreenShare(preset, includeAudio);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start screen sharing.';
        // Don't show a scary error when user simply cancelled the browser screen picker
        if (!/cancel|abort|notallowederror|permission denied/i.test(msg)) {
          setVoiceError(msg);
        }
      }
    },
    [getVoiceEngine]
  );

  const handleStopScreenShare = useCallback(() => {
    voiceEngineRef.current?.stopScreenShare();
  }, []);

  const handleChangeScreenShareQuality = useCallback(
    async (preset: ScreenSharePreset) => {
      setLocalScreenPreset(preset);
      await voiceEngineRef.current?.changeScreenShareQuality(preset);
    },
    []
  );

  // Poll WebRTC peer diagnostics (Direct LAN P2P / Direct P2P / Relayed + RTT) while in voice
  useEffect(() => {
    if (!connectedVoiceChannelId) {
      setPeerDiagnostics({});
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const engine = voiceEngineRef.current;
      if (!engine || cancelled) return;
      const diag = await engine.getPeerDiagnostics();
      if (!cancelled) {
        setPeerDiagnostics(diag);
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [connectedVoiceChannelId]);

  const handleToggleMicTest = useCallback(async () => {
    const engine = getVoiceEngine();
    if (micTestActive) {
      engine.stopMicTest();
      setMicTestActive(false);
      return;
    }
    await engine.configureAudio({
      inputDeviceId: voiceAudioSettingsRef.current.inputDeviceId,
      outputDeviceId: voiceAudioSettingsRef.current.outputDeviceId,
      noiseSuppression: voiceAudioSettingsRef.current.noiseSuppression,
      echoCancellation: voiceAudioSettingsRef.current.echoCancellation,
      autoGainControl: voiceAudioSettingsRef.current.autoGainControl,
      noiseGateEnabled: voiceAudioSettingsRef.current.noiseGateEnabled,
      noiseGateHoldMs: voiceAudioSettingsRef.current.noiseGateHoldMs,
      pushToTalk: voiceAudioSettingsRef.current.pushToTalk,
      vadThreshold: voiceAudioSettingsRef.current.vadThreshold,
      p2pDirectOnly: voiceAudioSettingsRef.current.p2pDirectOnly,
    });
    const started = await engine.startMicTest();
    if (started) {
      setVoiceError(null);
      setMicTestActive(true);
    } else {
      setMicTestActive(false);
      setVoiceError('Microphone access is unavailable in this browser for Mic Test.');
    }
  }, [getVoiceEngine, micTestActive]);

  const handleTestSpeakerOutput = useCallback(async () => {
    const engine = getVoiceEngine();
    await engine.configureAudio({
      inputDeviceId: voiceAudioSettingsRef.current.inputDeviceId,
      outputDeviceId: voiceAudioSettingsRef.current.outputDeviceId,
      noiseSuppression: voiceAudioSettingsRef.current.noiseSuppression,
    });
    await engine.playSpeakerTestTone();
  }, [getVoiceEngine]);

  const handleModerateVoice = useCallback(
    (
      targetUserId: string,
      action: 'server_mute' | 'move',
      opts?: { serverMuted?: boolean; targetChannelId?: string }
    ) => {
      sendWs({
        type: 'voice:moderate',
        targetUserId,
        action,
        ...(opts?.serverMuted !== undefined ? { serverMuted: opts.serverMuted } : {}),
        ...(opts?.targetChannelId ? { targetChannelId: opts.targetChannelId } : {}),
      });
    },
    [sendWs]
  );

  // Global Push-to-Talk keydown / keyup listener while connected to voice
  useEffect(() => {
    if (!connectedVoiceChannelId || !voiceAudioSettings.pushToTalk) {
      setPttActive(false);
      return;
    }

    let releaseTimer: ReturnType<typeof setTimeout> | null = null;

    const clearReleaseTimer = () => {
      if (releaseTimer) {
        clearTimeout(releaseTimer);
        releaseTimer = null;
      }
    };

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.body.dataset.pttRecording === 'true') return;
      if (e.repeat || e.code !== voiceAudioSettingsRef.current.pttKey) return;
      if (isEditableTarget(e.target)) return;
      if (voiceDeafenedRef.current) return;
      if (e.code === 'Space') e.preventDefault();
      clearReleaseTimer();
      setPttActive(true);
      setVoiceMuted(false);
      voiceMutedRef.current = false;
      voiceEngineRef.current?.setMuted(false);
      sendWs({ type: 'voice:update', muted: false, deafened: false });
    };

    const finalizeRelease = () => {
      clearReleaseTimer();
      if (!voiceAudioSettingsRef.current.pushToTalk) return;
      setPttActive(false);
      setVoiceMuted(true);
      voiceMutedRef.current = true;
      voiceEngineRef.current?.setMuted(true);
      if (connectedVoiceChannelRef.current) {
        sendWs({
          type: 'voice:update',
          muted: true,
          deafened: voiceDeafenedRef.current,
        });
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (document.body.dataset.pttRecording === 'true') return;
      if (e.code !== voiceAudioSettingsRef.current.pttKey) return;
      clearReleaseTimer();
      const delay = Math.max(0, Math.min(600, voiceAudioSettingsRef.current.pttReleaseDelayMs || 0));
      if (delay > 0) {
        releaseTimer = setTimeout(finalizeRelease, delay);
      } else {
        finalizeRelease();
      }
    };

    const rustDesktop = isRustDesktopApp();
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    if (!rustDesktop) {
      window.addEventListener('blur', finalizeRelease);
    }
    return () => {
      clearReleaseTimer();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      if (!rustDesktop) {
        window.removeEventListener('blur', finalizeRelease);
      }
    };
  }, [
    connectedVoiceChannelId,
    voiceAudioSettings.pushToTalk,
    voiceAudioSettings.pttKey,
    voiceAudioSettings.pttReleaseDelayMs,
    sendWs,
  ]);

  const handleToggleVoiceMute = useCallback(() => {
    const nextMuted = !voiceMutedRef.current;
    // Unmuting while deafened also undeafens so the user can participate normally
    if (!nextMuted && voiceDeafenedRef.current) {
      setVoiceDeafened(false);
      voiceDeafenedRef.current = false;
      voiceEngineRef.current?.setDeafened(false);
    }
    setVoiceMuted(nextMuted);
    voiceMutedRef.current = nextMuted;
    voiceEngineRef.current?.setMuted(nextMuted);
    if (connectedVoiceChannelRef.current) {
      sendWs({
        type: 'voice:update',
        muted: nextMuted,
        deafened: voiceDeafenedRef.current,
      });
    }
  }, [sendWs]);

  const handleToggleVoiceDeafen = useCallback(() => {
    const nextDeafened = !voiceDeafenedRef.current;
    const nextMuted = nextDeafened ? true : false;
    setVoiceDeafened(nextDeafened);
    voiceDeafenedRef.current = nextDeafened;
    setVoiceMuted(nextMuted);
    voiceMutedRef.current = nextMuted;
    voiceEngineRef.current?.setDeafened(nextDeafened);
    voiceEngineRef.current?.setMuted(nextMuted);
    if (connectedVoiceChannelRef.current) {
      sendWs({
        type: 'voice:update',
        deafened: nextDeafened,
        muted: nextMuted,
      });
    }
  }, [sendWs]);

  const handleSetPeerVolume = useCallback((peerUserId: string, volume: number) => {
    getVoiceEngine().setPeerVolume(peerUserId, volume);
  }, [getVoiceEngine]);

  const handleGetPeerVolume = useCallback((peerUserId: string): number => {
    return getVoiceEngine().getPeerVolume(peerUserId);
  }, [getVoiceEngine]);

  // Sync Global Push-to-Talk config to Rust Desktop App host
  useEffect(() => {
    syncRustPttConfig({
      enabled: voiceAudioSettings.pushToTalk,
      keyCode: voiceAudioSettings.pttKey,
      releaseDelayMs: voiceAudioSettings.pttReleaseDelayMs,
      voiceConnected: Boolean(connectedVoiceChannelId),
    });
  }, [
    connectedVoiceChannelId,
    voiceAudioSettings.pushToTalk,
    voiceAudioSettings.pttKey,
    voiceAudioSettings.pttReleaseDelayMs,
  ]);

  // Sync Voice status to Rust Desktop App System Tray
  useEffect(() => {
    let channelName = '';
    if (connectedVoiceChannelId) {
      for (const s of servers) {
        const ch = s.channels.find((c) => c.id === connectedVoiceChannelId);
        if (ch) {
          channelName = ch.name;
          break;
        }
      }
    }
    syncRustVoiceState({
      connected: Boolean(connectedVoiceChannelId),
      muted: voiceMuted,
      deafened: voiceDeafened,
      channelName,
    });
  }, [connectedVoiceChannelId, voiceMuted, voiceDeafened, servers]);

  // Sync unread badge to window title & Rust System Tray tooltip
  useEffect(() => {
    const channelUnread = Object.values(unreadByChannel).reduce((sum, n) => sum + (n || 0), 0);
    const dmUnread = Object.values(unreadByDm).reduce((sum, n) => sum + (n || 0), 0);
    const totalUnread = channelUnread + dmUnread;
    document.title = formatWindowTitleBadge('RelayNAS — Lightweight Encrypted Chat for TrueNAS', totalUnread);
    syncRustUnreadCount(totalUnread);
  }, [unreadByChannel, unreadByDm]);

  // Listen for OS-level Global PTT & System Tray actions dispatched by the Rust Desktop App
  useEffect(() => {
    let nativeReleaseTimer: ReturnType<typeof setTimeout> | null = null;
    const clearNativeTimer = () => {
      if (nativeReleaseTimer) {
        clearTimeout(nativeReleaseTimer);
        nativeReleaseTimer = null;
      }
    };

    const unsubscribe = subscribeNativeDesktopEvents((event) => {
      if (event.type === 'ptt_down') {
        if (!connectedVoiceChannelRef.current || !voiceAudioSettingsRef.current.pushToTalk) return;
        if (voiceDeafenedRef.current) return;
        clearNativeTimer();
        setPttActive(true);
        setVoiceMuted(false);
        voiceMutedRef.current = false;
        voiceEngineRef.current?.setMuted(false);
        sendWs({ type: 'voice:update', muted: false, deafened: false });
      } else if (event.type === 'ptt_up') {
        if (!voiceAudioSettingsRef.current.pushToTalk) return;
        clearNativeTimer();
        const finalize = () => {
          setPttActive(false);
          setVoiceMuted(true);
          voiceMutedRef.current = true;
          voiceEngineRef.current?.setMuted(true);
          if (connectedVoiceChannelRef.current) {
            sendWs({
              type: 'voice:update',
              muted: true,
              deafened: voiceDeafenedRef.current,
            });
          }
        };
        const delay = Math.max(0, Math.min(600, voiceAudioSettingsRef.current.pttReleaseDelayMs || 0));
        if (delay > 0) {
          nativeReleaseTimer = setTimeout(finalize, delay);
        } else {
          finalize();
        }
      } else if (event.type === 'tray_toggle_mute') {
        handleToggleVoiceMute();
      } else if (event.type === 'tray_toggle_deafen') {
        handleToggleVoiceDeafen();
      } else if (event.type === 'tray_leave_voice') {
        if (connectedVoiceChannelRef.current) {
          handleLeaveVoiceChannel();
        }
      }
    });

    return () => {
      clearNativeTimer();
      unsubscribe();
    };
  }, [sendWs, handleToggleVoiceMute, handleToggleVoiceDeafen, handleLeaveVoiceChannel]);

  useEffect(() => {
    if (!token) return;
    void fetchServers();
    void fetchDmThreads();
    void fetchCustomReactions();
    void fetchVoiceIceConfig();
    void fetchReadStates();
    apiRequest<{
      user: UserProfile;
      activeSessions: number;
      memoryLimitMb?: number;
      clientMediaCacheMaxMb?: number;
    }>('/api/auth/me', { token })
      .then((me) => {
        setUser(me.user);
        setActiveSessions(me.activeSessions);
        if (Array.isArray(me.user.serverOrder) && me.user.serverOrder.length > 0) {
          const cleanOrder = sanitizeServerOrderIds(me.user.serverOrder);
          serverOrderRef.current = cleanOrder;
          try {
            window.localStorage.setItem('relaynas_server_order_v1', JSON.stringify(cleanOrder));
          } catch {
            // ignore
          }
          setServers((prev) => {
            const next = applyServerOrder(prev, cleanOrder);
            serversRef.current = next;
            return next;
          });
        }
        if (typeof me.clientMediaCacheMaxMb === 'number') {
          setMediaCacheMaxMb(me.clientMediaCacheMaxMb);
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          if (err.code === 'PASSWORD_CHANGED') {
            forceReauthSignOut({
              reason:
                err.message ||
                'Your password was changed on another device. Please sign in again to unlock your encryption key.',
              username: err.username || userRef.current?.username || null,
            });
          } else {
            clearStoredSessionToken();
            setToken(null);
            setUser(null);
          }
        }
      });
  }, [token, fetchServers, fetchDmThreads, fetchCustomReactions, fetchVoiceIceConfig, fetchReadStates, forceReauthSignOut]);

  // Multi-window / multi-tab re-auth sync when password is changed in another window on the same device
  useEffect(() => {
    if (!token || !user) return;
    const handleSyncPayload = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const payload = raw as {
        type?: string;
        userId?: string;
        username?: string;
        reason?: string;
        originToken?: string;
      };
      if (payload.type !== 'password_changed') return;
      if (payload.originToken && payload.originToken === token) return;
      if (payload.userId && payload.userId !== user.id) return;
      forceReauthSignOut({
        reason:
          payload.reason ||
          'Your password was changed in another window. Please sign in again to refresh your encryption key.',
        username: payload.username || user.username,
      });
    };

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('relaynas_auth_sync');
        bc.onmessage = (ev) => handleSyncPayload(ev.data);
      } catch {
        bc = null;
      }
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== 'relaynas_auth_sync_event' || !ev.newValue) return;
      try {
        handleSyncPayload(JSON.parse(ev.newValue));
      } catch {
        // ignore malformed storage payload
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      try {
        bc?.close();
      } catch {
        // ignore
      }
    };
  }, [token, user, forceReauthSignOut]);

  const activeServerLoaded = Boolean(
    activeServerId && servers.some((s) => s.id === activeServerId)
  );

  useEffect(() => {
    if (!token || !activeServerId || !activeServerLoaded) return;
    activeServerRef.current = activeServerId;
    void fetchMembers();
    apiRequest<{ voiceStates: Record<string, VoiceParticipant[]> }>(
      `/api/servers/${activeServerId}/voice-state`,
      { token }
    )
      .then((res) => {
        setVoiceStates((prev) => ({ ...prev, ...res.voiceStates }));
      })
      .catch(() => {
        // Ignore
      });
  }, [token, activeServerId, activeServerLoaded, fetchMembers]);

  // Fetch data matching the active channel's type (text vs forum vs voice)
  const activeChannelObj =
    servers
      .find((s) => s.id === activeServerId)
      ?.channels.find((c) => c.id === activeChannelId) || null;
  const activeChannelType = activeChannelObj?.type || 'text';

  useEffect(() => {
    if (!token || !activeChannelId) return;
    setActiveForumThreadId(null);
    setForumPosts([]);
    if (activeChannelType === 'forum') {
      setMessages([]);
      setPolls([]);
      void fetchForumThreads();
    } else if (activeChannelType === 'text') {
      setForumThreads([]);
      void fetchMessages();
      void fetchPolls();
    } else {
      setMessages([]);
      setPolls([]);
      setForumThreads([]);
    }
  }, [token, activeChannelId, activeChannelType, fetchMessages, fetchPolls, fetchForumThreads]);

  useEffect(() => {
    if (!token || !activeForumThreadId) {
      setForumPosts([]);
      return;
    }
    void fetchForumPosts();
  }, [token, activeForumThreadId, fetchForumPosts]);

  useEffect(() => {
    if (!token || !activeDmThreadId) return;
    void fetchDmMessages();
  }, [token, activeDmThreadId, fetchDmMessages]);

  // Real-time WebSocket connection (chat + DMs + forums + voice signaling)
  useEffect(() => {
    if (!token) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (ev) => {
        try {
          const event = JSON.parse(String(ev.data)) as Record<string, unknown>;
          switch (event.type) {
            case 'auth:password_changed': {
              disposed = true;
              try {
                ws?.close();
              } catch {
                // ignore
              }
              forceReauthSignOut({
                reason: String(
                  event.reason ||
                    'Your password was changed on another device. Please sign in again to unlock your encryption key.'
                ),
                username: event.username
                  ? String(event.username)
                  : userRef.current?.username || null,
              });
              break;
            }
            case 'auth:error': {
              if (event.code === 'PASSWORD_CHANGED') {
                disposed = true;
                forceReauthSignOut({
                  reason: String(
                    event.error ||
                      'Your password was changed on another device. Please sign in again to unlock your encryption key.'
                  ),
                  username: event.username
                    ? String(event.username)
                    : userRef.current?.username || null,
                });
              } else {
                clearStoredSessionToken();
                setToken(null);
                setUser(null);
              }
              break;
            }
            case 'auth:ok': {
              const initialVoice = event.voiceStates as
                | Record<string, VoiceParticipant[]>
                | undefined;
              if (initialVoice && typeof initialVoice === 'object') {
                setVoiceStates(initialVoice);
              }
              // Re-announce voice room if socket reconnected while user stayed in voice
              if (connectedVoiceChannelRef.current) {
                ws?.send(
                  JSON.stringify({
                    type: 'voice:join',
                    channelId: connectedVoiceChannelRef.current,
                    muted: voiceMutedRef.current,
                    deafened: voiceDeafenedRef.current,
                  })
                );
              }
              break;
            }
            case 'voice:state:update': {
              const chId = String(event.channelId || '');
              const participants = (event.participants as VoiceParticipant[]) || [];
              if (chId) {
                setVoiceStates((prev) => ({ ...prev, [chId]: participants }));
                // If current user was evicted/removed from their connected channel
                if (
                  connectedVoiceChannelRef.current === chId &&
                  userRef.current &&
                  !participants.some((p) => p.userId === userRef.current?.id)
                ) {
                  voiceEngineRef.current?.disconnect();
                  setConnectedVoiceChannelId(null);
                  connectedVoiceChannelRef.current = null;
                }
              }
              break;
            }
            case 'voice:peer:joined': {
              const chId = String(event.channelId || '');
              const peerUserId = String(event.userId || '');
              if (
                chId &&
                peerUserId &&
                chId === connectedVoiceChannelRef.current &&
                peerUserId !== userRef.current?.id
              ) {
                void voiceEngineRef.current?.connectToPeer(peerUserId);
              }
              break;
            }
            case 'voice:peer:left': {
              const peerUserId = String(event.userId || '');
              if (peerUserId) {
                voiceEngineRef.current?.removePeer(peerUserId);
              }
              break;
            }
            case 'voice:signal': {
              const fromUserId = String(event.fromUserId || '');
              const chId = String(event.channelId || '');
              const signal = event.signal as VoiceSignalPayload | undefined;
              if (fromUserId && chId && signal) {
                void voiceEngineRef.current?.handleSignal(fromUserId, chId, signal);
              }
              break;
            }
            case 'voice:error': {
              setVoiceError(String(event.error || 'Voice channel error.'));
              voiceEngineRef.current?.disconnect();
              setConnectedVoiceChannelId(null);
              connectedVoiceChannelRef.current = null;
              break;
            }
            case 'voice:moderated': {
              const action = String(event.action || '');
              const byName = String(event.byDisplayName || 'Moderator');
              if (action === 'server_mute') {
                const srvMuted = Boolean(event.serverMuted);
                setVoiceMuted(srvMuted);
                voiceMutedRef.current = srvMuted;
                voiceEngineRef.current?.setMuted(srvMuted);
                setMicNotice(
                  srvMuted
                    ? `You were server-muted by ${byName}.`
                    : `Your server mute was lifted by ${byName}.`
                );
              } else if (action === 'move' && typeof event.targetChannelId === 'string') {
                const targetChId = event.targetChannelId;
                const prevVoiceId = connectedVoiceChannelRef.current;
                if (activeChannelRef.current === prevVoiceId) {
                  setActiveChannelId(targetChId);
                }
                void handleJoinVoiceChannel(targetChId);
                setMicNotice(`You were moved to another voice channel by ${byName}.`);
              }
              break;
            }
            case 'poll:created':
            case 'poll:updated': {
              const chId = String(event.channelId || '');
              const poll = event.poll as ChannelPoll | undefined;
              if (chId === activeChannelRef.current && poll) {
                setPolls((prev) => {
                  const idx = prev.findIndex((p) => p.id === poll.id);
                  if (idx === -1) return [...prev, poll];
                  const next = [...prev];
                  next[idx] = poll;
                  return next;
                });
              }
              break;
            }
            case 'poll:deleted': {
              const chId = String(event.channelId || '');
              const pollId = String(event.pollId || '');
              if (chId === activeChannelRef.current && pollId) {
                setPolls((prev) => prev.filter((p) => p.id !== pollId));
              }
              break;
            }
            case 'message:created': {
              const chId = String(event.channelId);
              const msg = event.message as EncryptedMessage | undefined;
              const isViewingChannel =
                chId === activeChannelRef.current && navModeRef.current === 'servers';
              if (msg) {
                handleMessageCreated(chId, msg);
              }
              if (msg && msg.authorId !== userRef.current?.id) {
                if (!isViewingChannel) {
                  setUnreadByChannel((prev) => ({ ...prev, [chId]: (prev[chId] || 0) + 1 }));
                }
                const srv = serversRef.current.find((s) =>
                  s.channels.some((c) => c.id === chId)
                );
                const chObj = srv?.channels.find((c) => c.id === chId);
                const rk = srv ? roomKeysRef.current[srv.id] : undefined;
                const meUsername = userRef.current?.username;
                const meId = userRef.current?.id;
                const myMember = membersRef.current.find((m) => m.userId === meId);
                const myRoleNames = myMember?.roleName ? [myMember.roleName] : [];
                if (rk && meUsername) {
                  void decryptMessageText(msg.ciphertext, msg.iv, rk.key)
                    .then((plain) => {
                      if (isUserMentioned(plain, meUsername, myRoleNames)) {
                        if (!isViewingChannel) {
                          setMentionsByChannel((prev) => ({
                            ...prev,
                            [chId]: (prev[chId] || 0) + 1,
                          }));
                        }
                        const prefs = notificationPrefsRef.current;
                        const isVisible =
                          typeof document !== 'undefined' &&
                          document.visibilityState === 'visible' &&
                          document.hasFocus();
                        if (
                          shouldDispatchNotification({
                            notificationsEnabled: prefs.desktopEnabled || prefs.soundEnabled,
                            presenceStatus: userRef.current?.presenceStatus || 'online',
                            isMutedTarget: prefs.mutedChannelIds.includes(chId),
                            isActiveVisibleTarget: isViewingChannel && isVisible,
                          })
                        ) {
                          dispatchNativeAlert(
                            `${msg.authorDisplayName} mentioned you in #${chObj?.name || 'channel'}`,
                            plain,
                            prefs
                          );
                        }
                      }
                    })
                    .catch(() => {});
                }
              }
              break;
            }
            case 'message:updated': {
              const chId = String(event.channelId || '');
              const msg = event.message as EncryptedMessage | undefined;
              if (chId === activeChannelRef.current && msg) {
                setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
              }
              break;
            }
            case 'message:deleted': {
              const msgId = String(event.messageId);
              setMessages((prev) => prev.filter((m) => m.id !== msgId));
              break;
            }
            case 'message:pinned': {
              const msgId = String(event.messageId);
              const pinned = Boolean(event.pinned);
              setMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, pinned } : m))
              );
              break;
            }
            case 'messages:purged': {
              const purgedIds = new Set((event.purgedMessageIds as string[]) || []);
              if (purgedIds.size > 0) {
                setMessages((prev) => prev.filter((m) => !purgedIds.has(m.id)));
              }
              break;
            }
            case 'reaction:updated': {
              const msgId = String(event.messageId);
              const reactions = event.reactions as EncryptedMessage['reactions'];
              setMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, reactions } : m))
              );
              break;
            }
            case 'forum:thread:created':
            case 'forum:thread:updated': {
              const chId = String(event.channelId || '');
              if (chId === activeChannelRef.current) {
                void fetchForumThreads();
              }
              break;
            }
            case 'forum:thread:deleted': {
              const chId = String(event.channelId || '');
              const threadId = String(event.threadId || '');
              if (threadId && threadId === activeForumThreadRef.current) {
                setActiveForumThreadId(null);
                setForumPosts([]);
              }
              if (chId === activeChannelRef.current) {
                void fetchForumThreads();
              }
              break;
            }
            case 'forum:post:created':
            case 'forum:post:deleted':
            case 'forum:reaction:updated': {
              const chId = String(event.channelId || '');
              const threadId = String(event.threadId || '');
              if (threadId && threadId === activeForumThreadRef.current) {
                void fetchForumPosts();
              }
              if (chId === activeChannelRef.current) {
                void fetchForumThreads();
              }
              break;
            }
            case 'dm:created': {
              const tId = String(event.threadId);
              const msg = event.message as EncryptedDmMessage | undefined;
              const isViewingDm =
                tId === activeDmThreadRef.current && navModeRef.current === 'dms';
              if (msg) {
                handleDmMessageCreated(tId, msg);
              }
              if (msg && msg.authorId !== userRef.current?.id) {
                if (!isViewingDm) {
                  setUnreadByDm((prev) => ({ ...prev, [tId]: (prev[tId] || 0) + 1 }));
                }
                const prefs = notificationPrefsRef.current;
                const isVisible =
                  typeof document !== 'undefined' &&
                  document.visibilityState === 'visible' &&
                  document.hasFocus();
                if (
                  shouldDispatchNotification({
                    notificationsEnabled: prefs.desktopEnabled || prefs.soundEnabled,
                    presenceStatus: userRef.current?.presenceStatus || 'online',
                    isMutedTarget: prefs.mutedDmIds.includes(tId),
                    isActiveVisibleTarget: isViewingDm && isVisible,
                  })
                ) {
                  const dk = dmKeysRef.current[tId];
                  if (dk) {
                    void decryptMessageText(msg.ciphertext, msg.iv, dk.key)
                      .then((plain) => {
                        const preview =
                          getMessagePreviewText(plain, msg.attachments.length) ||
                          'New encrypted direct message';
                        dispatchNativeAlert(`DM from ${msg.authorDisplayName}`, preview, prefs);
                      })
                      .catch(() => {
                        dispatchNativeAlert(
                          `New DM from ${msg.authorDisplayName}`,
                          'New encrypted direct message',
                          prefs
                        );
                      });
                  } else {
                    dispatchNativeAlert(
                      `New DM from ${msg.authorDisplayName}`,
                      'New encrypted direct message',
                      prefs
                    );
                  }
                }
              }
              void fetchDmThreads();
              break;
            }
            case 'runtime:limits': {
              const maxMb = Number(event.clientMediaCacheMaxMb);
              if (Number.isFinite(maxMb) && maxMb > 0) {
                setMediaCacheMaxMb(maxMb);
              }
              break;
            }
            case 'dm:updated': {
              const tId = String(event.threadId || '');
              const msg = event.message as EncryptedDmMessage | undefined;
              if (tId === activeDmThreadRef.current && msg) {
                setDmMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
              }
              break;
            }
            case 'dm:deleted': {
              const msgId = String(event.messageId);
              setDmMessages((prev) => prev.filter((m) => m.id !== msgId));
              break;
            }
            case 'dm:reaction:updated': {
              const msgId = String(event.messageId);
              const reactions = event.reactions as EncryptedDmMessage['reactions'];
              setDmMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, reactions } : m))
              );
              break;
            }
            case 'dm:thread:updated': {
              void fetchDmThreads();
              const updatedThreadId = event.threadId ? String(event.threadId) : '';
              if (!updatedThreadId || updatedThreadId === activeDmThreadRef.current) {
                void fetchDmMessages();
              }
              break;
            }
            case 'dm:thread:deleted': {
              handleDmThreadDeleted(String(event.threadId || ''));
              break;
            }
            case 'dm:messages:purged': {
              const purgedIds = new Set((event.purgedMessageIds as string[]) || []);
              if (purgedIds.size > 0) {
                setDmMessages((prev) => prev.filter((m) => !purgedIds.has(m.id)));
              }
              void fetchDmThreads();
              break;
            }
            case 'dm:read': {
              const tId = String(event.threadId || '');
              const readAt = Number(event.lastReadAt || 0);
              const readMsgId = event.lastReadMessageId ? String(event.lastReadMessageId) : null;
              if (tId && readAt > 0) {
                setReadStates((prev) => {
                  const current = prev.dmPartnerReads[tId];
                  const nextAt = Math.max(current?.lastReadAt || 0, readAt);
                  return {
                    ...prev,
                    dmPartnerReads: {
                      ...prev.dmPartnerReads,
                      [tId]: {
                        enabled: event.enabled !== false,
                        lastReadMessageId: readMsgId || current?.lastReadMessageId || null,
                        lastReadAt: nextAt,
                      },
                    },
                  };
                });
              }
              break;
            }
            case 'custom-reaction:created':
            case 'custom-reaction:deleted': {
              void fetchCustomReactions();
              break;
            }
            case 'presence:update': {
              const onlineSet = new Set((event.onlineUserIds as string[]) || []);
              setMembers((prev) =>
                prev.map((m) => ({
                  ...m,
                  online: m.isBot
                    ? m.online
                    : onlineSet.has(m.userId) && m.presenceStatus !== 'invisible',
                }))
              );
              setDmThreads((prev) =>
                prev.map((t) => ({
                  ...t,
                  otherUser: {
                    ...t.otherUser,
                    online: onlineSet.has(t.otherUser.id) && t.otherUser.presenceStatus !== 'invisible',
                  },
                }))
              );
              break;
            }
            case 'server:created':
            case 'server:updated':
            case 'server:deleted':
            case 'category:created':
            case 'category:updated':
            case 'category:deleted':
            case 'channel:created':
            case 'channel:updated':
            case 'channel:deleted':
            case 'roles:updated':
            case 'member:updated':
            case 'user:updated': {
              void fetchServers();
              void fetchMembers();
              void fetchDmThreads();
              if (
                event.type === 'server:created' ||
                event.type === 'server:deleted' ||
                event.type === 'member:updated' ||
                event.type === 'user:updated'
              ) {
                void fetchCustomReactions();
              }
              if (
                event.botUpdated ||
                event.type === 'user:updated' ||
                (event.retentionChanged &&
                  (!event.channelId || event.channelId === activeChannelRef.current))
              ) {
                void fetchMessages();
                if (event.type === 'user:updated') {
                  void fetchReadStates();
                }
                if (event.retentionChanged) {
                  void fetchForumThreads();
                }
              }
              break;
            }
            default:
              break;
          }
        } catch {
          // Ignore malformed ws event
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current === ws) wsRef.current = null;
      ws?.close();
    };
  }, [
    token,
    fetchServers,
    fetchMembers,
    fetchDmThreads,
    fetchDmMessages,
    fetchCustomReactions,
    fetchForumThreads,
    fetchForumPosts,
    handleJoinVoiceChannel,
    handleMessageCreated,
    handleDmMessageCreated,
    handleDmThreadDeleted,
    forceReauthSignOut,
  ]);

  function clearChannelUnread(channelId: string | null) {
    if (!channelId) return;
    setUnreadByChannel((prev) => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
    setMentionsByChannel((prev) => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
  }

  function clearDmUnread(threadId: string | null) {
    if (!threadId) return;
    setUnreadByDm((prev) => {
      if (!prev[threadId]) return prev;
      const next = { ...prev };
      delete next[threadId];
      return next;
    });
  }

  function handleSelectNavMode(mode: 'servers' | 'dms') {
    navModeRef.current = mode;
    setNavMode(mode);
    if (mode === 'dms') {
      clearDmUnread(activeDmThreadRef.current);
    } else {
      clearChannelUnread(activeChannelRef.current);
    }
  }

  function handleSelectServer(serverId: string) {
    activeServerRef.current = serverId;
    setActiveServerId(serverId);
    const srv = serversRef.current.find((s) => s.id === serverId);
    const defaultCh = srv?.channels.find((c) => c.type === 'text') || srv?.channels[0];
    const nextChId = defaultCh?.id || null;
    if (nextChId !== activeChannelRef.current) {
      setMessages([]);
    }
    activeChannelRef.current = nextChId;
    setActiveChannelId(nextChId);
    clearChannelUnread(nextChId);
  }

  function handleSelectChannel(channelId: string) {
    if (channelId !== activeChannelRef.current) {
      setMessages([]);
    }
    activeChannelRef.current = channelId;
    setActiveChannelId(channelId);
    clearChannelUnread(channelId);
  }

  function handleSelectDmThread(threadId: string) {
    if (threadId !== activeDmThreadRef.current) {
      setDmMessages([]);
    }
    activeDmThreadRef.current = threadId;
    setActiveDmThreadId(threadId);
    clearDmUnread(threadId);
  }

  function handleFocusConnectedVoiceChannel() {
    if (!connectedVoiceChannelId) return;
    for (const srv of servers) {
      const ch = srv.channels.find((c) => c.id === connectedVoiceChannelId);
      if (ch) {
        navModeRef.current = 'servers';
        activeServerRef.current = srv.id;
        activeChannelRef.current = ch.id;
        setNavMode('servers');
        setActiveServerId(srv.id);
        setActiveChannelId(ch.id);
        clearChannelUnread(ch.id);
        return;
      }
    }
  }

  async function handleStartDmWithUser(
    targetUserId: string,
    options?: { createNew?: boolean; title?: string }
  ) {
    if (!token) return;
    const res = await apiRequest<{ thread: DmThreadSummary }>('/api/dms', {
      method: 'POST',
      token,
      body: {
        targetUserId,
        createNew: Boolean(options?.createNew),
        ...(options?.title ? { title: options.title } : {}),
      },
    });
    await ensureDmKeys([res.thread]);
    setDmThreads((prev) =>
      prev.some((t) => t.id === res.thread.id) ? prev : [res.thread, ...prev]
    );
    const switchedThread = activeDmThreadRef.current !== res.thread.id;
    navModeRef.current = 'dms';
    activeDmThreadRef.current = res.thread.id;
    if (switchedThread) {
      setDmMessages([]);
    }
    setNavMode('dms');
    setActiveDmThreadId(res.thread.id);
    clearDmUnread(res.thread.id);
    await fetchDmMessages(res.thread.id);
  }

  function handleServerDeleted(deletedServerId: string) {
    const remaining = serversRef.current.filter((s) => s.id !== deletedServerId);
    serversRef.current = remaining;
    setServers(remaining);
    if (activeServerRef.current === deletedServerId) {
      const nextSrv = remaining[0] || null;
      const nextCh =
        nextSrv?.channels.find((c) => c.type === 'text') || nextSrv?.channels[0] || null;
      activeServerRef.current = nextSrv?.id || null;
      activeChannelRef.current = nextCh?.id || null;
      setActiveServerId(nextSrv?.id || null);
      setActiveChannelId(nextCh?.id || null);
      setMessages([]);
      setMembers([]);
      setPolls([]);
      setForumThreads([]);
      setForumPosts([]);
    }
  }

  async function handleLogout() {
    handleLeaveVoiceChannel();
    if (token) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token });
      } catch {
        // ignore
      }
    }
    clearStoredSessionToken();
    clearMediaCache();
    clearServerBackgroundUrlCache();
    setServerBackgroundUrl(null);
    serversRef.current = [];
    activeServerRef.current = null;
    activeChannelRef.current = null;
    activeDmThreadRef.current = null;
    setToken(null);
    setUser(null);
    setServers([]);
    setActiveServerId(null);
    setActiveChannelId(null);
    setMessages([]);
    setPolls([]);
    setMembers([]);
    setForumThreads([]);
    setActiveForumThreadId(null);
    setForumPosts([]);
    setVoiceStates({});
    setVoiceError(null);
    setVoiceIceConfig(null);
    setVoiceInputLevel(0);
    setMicTestActive(false);
    setUnreadByChannel({});
    setMentionsByChannel({});
    setUnreadByDm({});
    setDmThreads([]);
    setActiveDmThreadId(null);
    setDmMessages([]);
    setCustomReactions([]);
    setRoomKeys({});
    setDmKeys({});
    setView('chat');
    setNavMode('servers');
    await loadAuthStatus();
  }

  if (bootLoading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--rn-bg-main)] flex items-center justify-center text-sm text-[var(--rn-text-muted)]">
        Connecting to RelayNAS...
      </div>
    );
  }

  if (!token || !user) {
    return (
      <>
        <AuthScreen
          needsAdminSetup={needsAdminSetup}
          reauthNotice={reauthNotice}
          onDismissReauthNotice={() => setReauthNotice(null)}
          pendingInvite={pendingInvitePreview}
          pendingInviteError={pendingInviteError}
          onDismissPendingInvite={clearPendingInvite}
          onAuthenticated={(newToken, newUser, rememberMe) => {
            setReauthNotice(null);
            saveStoredSessionToken(newToken, rememberMe);
            setToken(newToken);
            setUser(newUser);
            setNeedsAdminSetup(false);
            setView('chat');
          }}
        />
        <DesktopUpdateBanner />
        <OfflineIndicator />
      </>
    );
  }

  if (view === 'admin' && user.globalRole === 'admin') {
    return (
      <>
        <AdminDashboard
          token={token}
          currentUser={user}
          initialSection={adminInitialSection}
          customReactions={customReactions}
          onRefreshCustomReactions={fetchCustomReactions}
          onReturnToChat={() => {
            setView('chat');
            void fetchVoiceIceConfig();
            void loadAuthStatus();
          }}
          onServersChanged={fetchServers}
        />
        <DesktopUpdateBanner />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <ChatWorkspace
        token={token}
        user={user}
        activeSessions={activeSessions}
        publicBaseUrl={publicBaseUrl}
        theme={theme}
        onThemeChange={handleThemeChange}
        appearancePrefs={appearancePrefs}
        onAppearancePrefsChange={handleAppearancePrefsChange}
        localWallpaperPreviewUrl={localWallpaperUrl}
        onUploadLocalWallpaper={handleUploadLocalWallpaper}
        onClearLocalWallpaper={handleClearLocalWallpaper}
        effectiveAppearance={effectiveAppearance}
        activeWallpaperUrl={activeWallpaperUrl}
        navMode={navMode}
        onSelectNavMode={handleSelectNavMode}
        servers={servers}
        activeServerId={activeServerId}
        activeChannelId={activeChannelId}
        messages={messages}
        polls={polls}
        onPollUpdated={handlePollUpdated}
        onPollDeleted={handlePollDeleted}
        notificationPrefs={notificationPrefs}
        onUpdateNotificationPrefs={handleUpdateNotificationPrefs}
        members={members}
        forumThreads={forumThreads}
        activeForumThreadId={activeForumThreadId}
        forumPosts={forumPosts}
        voiceStates={voiceStates}
        connectedVoiceChannelId={connectedVoiceChannelId}
        voiceMuted={voiceMuted}
        voiceDeafened={voiceDeafened}
        micStatus={micStatus}
        micNotice={micNotice}
        voiceError={voiceError}
        voiceAudioBlocked={voiceAudioBlocked}
        onUnlockVoiceAudio={handleUnlockVoiceAudio}
        voiceIceConfig={voiceIceConfig}
        voiceAudioSettings={voiceAudioSettings}
        pttActive={pttActive}
        voiceInputLevel={voiceInputLevel}
        voiceNoiseGateOpen={voiceNoiseGateOpen}
        micTestActive={micTestActive}
        onToggleMicTest={handleToggleMicTest}
        onTestSpeakerOutput={handleTestSpeakerOutput}
        onModerateVoice={handleModerateVoice}
        onUpdateVoiceAudioSettings={handleUpdateVoiceAudioSettings}
        unreadByChannel={unreadByChannel}
        mentionsByChannel={mentionsByChannel}
        unreadByDm={unreadByDm}
        readStates={readStates}
        onMarkRead={handleMarkRead}
        onReorderServers={handleReorderServers}
        dmThreads={dmThreads}
        activeDmThreadId={activeDmThreadId}
        dmMessages={dmMessages}
        customReactions={customReactions}
        roomKeys={roomKeys}
        dmKeys={dmKeys}
        onSelectServer={handleSelectServer}
        onSelectChannel={handleSelectChannel}
        onSelectForumThread={setActiveForumThreadId}
        onRefreshForumThreads={fetchForumThreads}
        onRefreshForumPosts={fetchForumPosts}
        onJoinVoiceChannel={handleJoinVoiceChannel}
        onLeaveVoiceChannel={handleLeaveVoiceChannel}
        onToggleVoiceMute={handleToggleVoiceMute}
        onToggleVoiceDeafen={handleToggleVoiceDeafen}
        onSetPeerVolume={handleSetPeerVolume}
        onGetPeerVolume={handleGetPeerVolume}
        localScreenStream={localScreenStream}
        localScreenPreset={localScreenPreset}
        remoteScreenStreams={remoteScreenStreams}
        peerDiagnostics={peerDiagnostics}
        onStartScreenShare={handleStartScreenShare}
        onStopScreenShare={handleStopScreenShare}
        onChangeScreenShareQuality={handleChangeScreenShareQuality}
        onFocusConnectedVoiceChannel={handleFocusConnectedVoiceChannel}
        onSelectDmThread={handleSelectDmThread}
        onStartDmWithUser={handleStartDmWithUser}
        onDmThreadDeleted={handleDmThreadDeleted}
        onServerDeleted={handleServerDeleted}
        onRefreshServers={fetchServers}
        onRefreshMembers={fetchMembers}
        onRefreshMessages={fetchMessages}
        onRefreshDmThreads={fetchDmThreads}
        onRefreshDmMessages={fetchDmMessages}
        onMessageCreated={handleMessageCreated}
        onDmMessageCreated={handleDmMessageCreated}
        onRefreshCustomReactions={fetchCustomReactions}
        onUserUpdated={setUser}
        onOpenAdmin={() => {
          setAdminInitialSection('overview');
          setView('admin');
        }}
        onOpenAdminReactions={() => {
          setAdminInitialSection('reactions');
          setView('admin');
        }}
        onLogout={handleLogout}
      />
      {pendingInviteCode && (
        <InviteAcceptModal
          token={token}
          inviteCode={pendingInviteCode}
          preview={pendingInvitePreview}
          loading={pendingInviteLoading}
          loadError={pendingInviteError}
          onClose={clearPendingInvite}
          onOpenExistingServer={(serverId) => {
            setNavMode('servers');
            handleSelectServer(serverId);
            clearPendingInvite();
          }}
          onJoined={async (joinedServer) => {
            clearPendingInvite();
            await fetchServers();
            setNavMode('servers');
            handleSelectServer(joinedServer.id);
          }}
        />
      )}
      <DesktopUpdateBanner />
      <OfflineIndicator />
    </>
  );
}
