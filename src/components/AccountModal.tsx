import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  KeyRound,
  Check,
  Upload,
  Trash2,
  Palette,
  RotateCcw,
  FolderOpen,
  FileCode2,
  Monitor,
  User,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertTriangle,
  Image as ImageIcon,
  Film,
  LayoutList,
  Layers,
  Type,
  CheckCheck,
} from 'lucide-react';
import type { MessageLayoutMode, PresenceStatus, UserProfile } from '../shared/types';
import {
  BANNER_COLOR_PRESETS,
  PROFILE_FONTS,
  buildBannerGradient,
  getProfileFontFamily,
  normalizeProfileFont,
  type ProfileFontId,
} from '../shared/profileCustomization';
import {
  DEFAULT_APPEARANCE_PREFS,
  LOCAL_WALLPAPER_MAX_BYTES,
  type ClientAppearancePrefs,
} from '../shared/appearance';
import { apiRequest, formatBytesClient, uploadCustomIcon } from '../client/api';
import { generateIdentityKeyPair } from '../client/cryptoClient';
import {
  getRustDesktopHostInfo,
  openRustAppDirectory,
  openRustConfigLocation,
  openRustServerSettings,
} from '../client/desktopBridge';
import {
  THEME_PRESETS,
  filterThemePresets,
  getDefaultTheme,
  type ClientColorScheme,
  type ThemeFilterMode,
} from '../client/theme';
import { CustomIconImg, useAuthorizedMediaUrl } from './MediaAsset';
import { AvatarCropModal } from './AvatarCropModal';

interface AccountModalProps {
  user: UserProfile;
  token: string;
  activeSessions: number;
  theme: ClientColorScheme;
  onThemeChange: (next: ClientColorScheme) => void;
  appearancePrefs: ClientAppearancePrefs;
  onAppearancePrefsChange: (next: ClientAppearancePrefs) => void;
  localWallpaperPreviewUrl: string | null;
  onUploadLocalWallpaper: (file: File) => Promise<void>;
  onClearLocalWallpaper: () => Promise<void>;
  usingServerTheme?: boolean;
  activeServerName?: string | null;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
}

const AVATAR_SWATCHES = ['#0095D5', '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#14B8A6', '#EF4444', '#8B5CF6'];

const PRESENCE_OPTIONS: { value: PresenceStatus; label: string; dotClass: string }[] = [
  { value: 'online', label: 'Online', dotClass: 'bg-[#16A34A]' },
  { value: 'idle', label: 'Idle', dotClass: 'bg-[#F59E0B]' },
  { value: 'dnd', label: 'Do Not Disturb', dotClass: 'bg-[#EF4444]' },
  { value: 'invisible', label: 'Invisible', dotClass: 'bg-[#64748B]' },
];

export function AccountModal({
  user,
  token,
  activeSessions,
  theme,
  onThemeChange,
  appearancePrefs,
  onAppearancePrefsChange,
  localWallpaperPreviewUrl,
  onUploadLocalWallpaper,
  onClearLocalWallpaper,
  usingServerTheme = false,
  activeServerName = null,
  onClose,
  onUserUpdated,
}: AccountModalProps) {
  const rustHost = getRustDesktopHostInfo();
  const [tab, setTab] = useState<'profile' | 'appearance' | 'security' | 'desktop'>('profile');
  const [themeFilter, setThemeFilter] = useState<ThemeFilterMode>('all');
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email || '');
  const [bio, setBio] = useState(user.bio);
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>(
    user.presenceStatus || 'online'
  );
  const [customStatus, setCustomStatus] = useState(user.customStatus || '');
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [iconId, setIconId] = useState<string | null>(user.iconId);
  const [bannerId, setBannerId] = useState<string | null>(user.bannerId ?? null);
  const [bannerColor, setBannerColor] = useState<string | null>(user.bannerColor ?? null);
  const [profileFont, setProfileFont] = useState<ProfileFontId>(() =>
    normalizeProfileFont(user.profileFont)
  );
  const [dmReadReceipts, setDmReadReceipts] = useState<boolean>(user.dmReadReceipts !== false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);

  // Security / Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [confirmingPasswordChange, setConfirmingPasswordChange] = useState(false);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const bannerPreviewUrl = useAuthorizedMediaUrl(bannerId ? `/api/icons/${bannerId}` : null, token);
  const previewFontFamily = getProfileFontFamily(profileFont);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingCropFile) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pendingCropFile]);

  function handleIconSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    setPendingCropFile(file);
    if (iconInputRef.current) iconInputRef.current.value = '';
  }

  async function handleConfirmIconCrop(croppedFile: File) {
    setUploadingIcon(true);
    setError(null);
    setMessage(null);
    try {
      const uploaded = await uploadCustomIcon(croppedFile, token);
      setIconId(uploaded.id);
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: { iconId: uploaded.id },
      });
      onUserUpdated(res.user);
      setPendingCropFile(null);
      setMessage('Profile picture updated and saved on NAS.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload profile icon.');
      throw err;
    } finally {
      setUploadingIcon(false);
    }
  }

  async function handleRemoveIcon() {
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: { iconId: null },
      });
      setIconId(null);
      onUserUpdated(res.user);
      setMessage('Custom profile icon removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove profile icon.');
    } finally {
      setSaving(false);
    }
  }

  async function handleBannerSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    setError(null);
    setMessage(null);
    try {
      const uploaded = await uploadCustomIcon(file, token);
      setBannerId(uploaded.id);
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: { bannerId: uploaded.id },
      });
      onUserUpdated(res.user);
      setMessage('Profile banner uploaded and saved on NAS.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload profile banner.');
    } finally {
      setUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = '';
    }
  }

  async function handleRemoveBanner() {
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: { bannerId: null },
      });
      setBannerId(null);
      onUserUpdated(res.user);
      setMessage('Custom profile banner removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove profile banner.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: {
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
        },
      });
      onUserUpdated(res.user);
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  function handleRequestPasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!currentPassword) {
      setError('Enter your current password to continue.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setConfirmingPasswordChange(true);
  }

  async function handleConfirmPasswordChange() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (newPassword.length < 8) {
        throw new Error('New password must be at least 8 characters.');
      }
      if (newPassword !== confirmNewPassword) {
        throw new Error('New password and confirmation do not match.');
      }
      const rotated = await generateIdentityKeyPair(newPassword);
      const pwRes = await apiRequest<{
        ok: boolean;
        revokedOtherSessions?: number;
        notifiedSockets?: number;
      }>('/api/account/password', {
        method: 'POST',
        token,
        body: {
          currentPassword,
          newPassword,
          encryptedPrivateKey: rotated.encryptedPrivateKey,
        },
      });
      const res = await apiRequest<{ user: UserProfile }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: {
          publicKeyJwk: rotated.publicKeyJwk,
          keyFingerprint: rotated.keyFingerprint,
        },
      });
      // Notify other open browser tabs on this same machine to prompt re-auth cleanly
      const syncPayload = {
        type: 'password_changed',
        userId: user.id,
        username: user.username,
        originToken: token,
        ts: Date.now(),
        reason:
          'Your password and encryption key were updated in another window. Please sign in with your new password to re-sync encrypted messages.',
      };
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('relaynas_auth_sync');
          ch.postMessage(syncPayload);
          ch.close();
        }
      } catch {
        // Ignore BroadcastChannel errors
      }
      try {
        window.localStorage.setItem('relaynas_auth_sync_event', JSON.stringify(syncPayload));
      } catch {
        // Ignore storage errors
      }
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setConfirmingPasswordChange(false);
      const revokedCount = Number(pwRes.revokedOtherSessions || 0);
      setMessage(
        revokedCount > 0
          ? `Password updated, encryption key re-wrapped, and ${revokedCount} other signed-in ${revokedCount === 1 ? 'device' : 'devices'} prompted to sign in again.`
          : 'Password updated and E2EE identity key re-wrapped.'
      );
    } catch (err) {
      setConfirmingPasswordChange(false);
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setSaving(false);
    }
  }

  function updateCustomColor(field: keyof ClientColorScheme, value: string) {
    onThemeChange({
      ...theme,
      id: 'custom',
      name: 'Custom Theme',
      [field]: value,
      ...(field === 'accent' ? { accentHover: value } : {}),
    });
  }

  async function handleLocalWallpaperFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingWallpaper(true);
    setError(null);
    setMessage(null);
    try {
      await onUploadLocalWallpaper(file);
      setMessage(
        `Saved "${file.name}" locally on this PC (${formatBytesClient(file.size)}). Zero NAS storage used.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save local wallpaper.');
    } finally {
      setUploadingWallpaper(false);
      if (wallpaperInputRef.current) wallpaperInputRef.current.value = '';
    }
  }

  async function handleRemoveLocalWallpaper() {
    setUploadingWallpaper(true);
    setError(null);
    setMessage(null);
    try {
      await onClearLocalWallpaper();
      setMessage('Local custom wallpaper removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove local wallpaper.');
    } finally {
      setUploadingWallpaper(false);
    }
  }

  function updateAppearance(patch: Partial<ClientAppearancePrefs>) {
    onAppearancePrefsChange({
      ...appearancePrefs,
      ...patch,
    });
  }

  const navItems: Array<{
    id: 'profile' | 'appearance' | 'security' | 'desktop';
    label: string;
    subtitle: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'profile', label: 'My Profile', subtitle: 'Avatar, status, and bio', Icon: User },
    {
      id: 'appearance',
      label: 'Appearance',
      subtitle: 'Themes, wallpapers, glass cards & layout',
      Icon: Palette,
    },
    { id: 'security', label: 'Password & Keys', subtitle: 'Password rotation & E2EE key', Icon: ShieldCheck },
    ...(rustHost
      ? [{ id: 'desktop' as const, label: 'Desktop App', subtitle: 'Native config & server URL', Icon: Monitor }]
      : []),
  ];

  const activeNav = navItems.find((n) => n.id === tab) || navItems[0];
  const currentPresence = PRESENCE_OPTIONS.find((p) => p.value === presenceStatus) || PRESENCE_OPTIONS[0];
  const passwordsMismatch = Boolean(confirmNewPassword && newPassword !== confirmNewPassword);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-4xl h-[86vh] max-h-[720px] flex flex-col sm:flex-row rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden">
        {/* Left Settings Rail (Discord-style) */}
        <aside className="w-full sm:w-56 bg-[var(--rn-bg-sidebar)] border-b sm:border-b-0 sm:border-r border-[var(--rn-border)] flex flex-col shrink-0">
          <div className="px-4 pt-4 pb-2 hidden sm:block">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
              User Settings
            </p>
          </div>

          <nav
            aria-label="User settings sections"
            className="px-2.5 py-2 sm:py-1 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto flex-1"
          >
            {navItems.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setError(null);
                    setMessage(null);
                    setConfirmingPasswordChange(false);
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 text-left ${
                    active
                      ? 'bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                      : 'text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)] hover:text-[var(--rn-text-primary)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[var(--rn-accent)]' : 'text-[var(--rn-text-muted)]'
                    }`}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact signed-in summary footer */}
          <div className="hidden sm:flex items-center gap-2.5 px-3.5 py-3 border-t border-[var(--rn-border)] bg-[var(--rn-bg-rail)]/50">
            <div className="relative shrink-0">
              <CustomIconImg
                iconId={iconId}
                token={token}
                alt={displayName}
                fallbackText={displayName.slice(0, 2).toUpperCase()}
                fallbackBg={avatarColor}
                className="w-8 h-8 rounded-full text-[11px]"
              />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--rn-bg-sidebar)] ${currentPresence.dotClass}`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
                {displayName}
              </p>
              <p className="text-[11px] text-[var(--rn-text-muted)] truncate tabular-nums">
                @{user.username} · {activeSessions} session{activeSessions === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--rn-border)] shrink-0">
            <div className="min-w-0">
              <h2
                id="account-modal-title"
                className="text-base font-semibold text-[var(--rn-text-primary)] truncate"
              >
                {activeNav.label}
              </h2>
              <p className="text-xs text-[var(--rn-text-muted)] mt-0.5 truncate">
                {activeNav.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account settings"
              className="flex flex-col items-center justify-center w-8 h-8 rounded-full border border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors shrink-0"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto flex-1">
            {error && (
              <div
                role="alert"
                className={`mb-4 p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs ${
                  theme.isLight ? 'text-[#B91C1C]' : 'text-[#FCA5A5]'
                }`}
              >
                {error}
              </div>
            )}
            {message && (
              <div
                className={`mb-4 p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs flex items-center gap-2 ${
                  theme.isLight ? 'text-[#15803D]' : 'text-[#4ADE80]'
                }`}
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            {tab === 'profile' && (
              <form onSubmit={handleSaveProfile} className="space-y-5 max-w-2xl">
                {/* Live profile preview card with banner & custom font */}
                <div className="rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] overflow-hidden">
                  <div
                    className="h-28 w-full relative overflow-hidden"
                    style={{
                      background: buildBannerGradient(bannerColor, avatarColor),
                    }}
                  >
                    {bannerPreviewUrl && (
                      <img
                        src={bannerPreviewUrl}
                        alt="Profile banner preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/35 pointer-events-none" />
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <input
                        ref={bannerInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                        onChange={(e) => void handleBannerSelect(e)}
                        aria-label="Upload custom profile banner"
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingBanner}
                        data-testid="upload-profile-banner-btn"
                        onClick={() => bannerInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/55 hover:bg-black/75 text-[11px] font-medium text-white backdrop-blur-xs transition-colors"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>
                          {uploadingBanner
                            ? 'Uploading...'
                            : bannerId
                              ? 'Change Banner'
                              : 'Upload Banner'}
                        </span>
                      </button>
                      {bannerId && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleRemoveBanner()}
                          aria-label="Remove profile banner"
                          className="p-1.5 rounded-lg bg-black/55 hover:bg-[#DC2626]/80 text-white backdrop-blur-xs transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="px-4 pb-4">
                    <div className="flex flex-wrap items-end justify-between gap-3 -mt-8">
                      <div className="flex items-end gap-3 min-w-0">
                        <div className="relative shrink-0 rounded-full ring-4 ring-[var(--rn-bg-main)]">
                          <CustomIconImg
                            iconId={iconId}
                            token={token}
                            alt={displayName}
                            fallbackText={displayName.slice(0, 2).toUpperCase()}
                            fallbackBg={avatarColor}
                            className="w-16 h-16 rounded-full text-base"
                          />
                          <span
                            className={`absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-[var(--rn-bg-main)] ${currentPresence.dotClass}`}
                          />
                        </div>
                        <div className="pb-0.5 min-w-0">
                          <p
                            data-testid="account-preview-display-name"
                            style={previewFontFamily ? { fontFamily: previewFontFamily } : undefined}
                            className="text-base font-semibold text-[var(--rn-text-primary)] truncate"
                          >
                            {displayName || user.username}
                          </p>
                          <p className="text-xs text-[var(--rn-text-muted)] truncate">
                            @{user.username}
                            {customStatus.trim() ? ` · ${customStatus.trim()}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          ref={iconInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                          onChange={handleIconSelect}
                          aria-label="Upload custom profile icon"
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingIcon}
                          onClick={() => iconInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white whitespace-nowrap transition-colors"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingIcon ? 'Uploading...' : 'Change Avatar'}</span>
                        </button>
                        {iconId && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleRemoveIcon}
                            aria-label="Remove profile icon"
                            className="p-1.5 rounded-lg text-[#EF4444] hover:bg-[#DC2626]/15 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-2.5 text-[11px] text-[var(--rn-text-muted)]">
                      Supports PNG, JPG, WebP, and animated GIFs for both avatars and profile banners.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="acc-display"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                    >
                      Display name
                    </label>
                    <input
                      id="acc-display"
                      type="text"
                      required
                      minLength={2}
                      maxLength={48}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="acc-email"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                    >
                      Email address{' '}
                      <span className="text-[var(--rn-text-muted)] font-normal">(optional)</span>
                    </label>
                    <input
                      id="acc-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="acc-bio"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    About me
                  </label>
                  <textarea
                    id="acc-bio"
                    rows={2}
                    maxLength={180}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Role, hobbies, or workstation note"
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <span className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                      Presence status
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PRESENCE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPresenceStatus(opt.value)}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                            presenceStatus === opt.value
                              ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/12 text-[var(--rn-text-primary)] font-medium'
                              : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${opt.dotClass}`} />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="acc-custom-status"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                    >
                      Custom status text
                    </label>
                    <input
                      id="acc-custom-status"
                      type="text"
                      maxLength={80}
                      value={customStatus}
                      onChange={(e) => setCustomStatus(e.target.value)}
                      placeholder="e.g. Scrubbing tank01"
                      className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <span className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-2">
                      Fallback avatar accent
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {AVATAR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setAvatarColor(swatch)}
                          aria-label={`Select avatar color ${swatch}`}
                          style={{ backgroundColor: swatch }}
                          className={`w-6 h-6 rounded-full transition-transform ${
                            avatarColor === swatch
                              ? 'ring-2 ring-offset-2 ring-offset-[var(--rn-bg-surface)] ring-[var(--rn-text-primary)] scale-105'
                              : ''
                          }`}
                        />
                      ))}
                      <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-muted)] cursor-pointer">
                        <span>Custom</span>
                        <input
                          type="color"
                          aria-label="Custom profile accent color"
                          value={avatarColor}
                          onChange={(e) => setAvatarColor(e.target.value)}
                          className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-[var(--rn-text-secondary)]">
                        Profile banner color
                      </span>
                      {bannerColor && (
                        <button
                          type="button"
                          onClick={() => setBannerColor(null)}
                          className="text-[11px] text-[var(--rn-accent)] hover:underline"
                        >
                          Match avatar
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {BANNER_COLOR_PRESETS.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setBannerColor(swatch)}
                          aria-label={`Select banner color ${swatch}`}
                          style={{ backgroundColor: swatch }}
                          className={`w-6 h-6 rounded-full transition-transform ${
                            bannerColor?.toUpperCase() === swatch.toUpperCase()
                              ? 'ring-2 ring-offset-2 ring-offset-[var(--rn-bg-surface)] ring-[var(--rn-text-primary)] scale-105'
                              : ''
                          }`}
                        />
                      ))}
                      <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-muted)] cursor-pointer">
                        <span>Custom</span>
                        <input
                          type="color"
                          aria-label="Custom profile banner color"
                          value={bannerColor || avatarColor}
                          onChange={(e) => setBannerColor(e.target.value.toUpperCase())}
                          className="w-4 h-4 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Custom Profile Font Picker */}
                <div className="pt-2 border-t border-[var(--rn-border)]">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--rn-text-secondary)]">
                      <Type className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                      <span>Profile display font</span>
                    </span>
                    <span className="text-[11px] text-[var(--rn-text-muted)]">
                      Shown on your profile card, member list &amp; chat name
                    </span>
                  </div>
                  <div
                    data-testid="profile-font-grid"
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                  >
                    {PROFILE_FONTS.map((opt) => {
                      const active = profileFont === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`profile-font-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => setProfileFont(opt.id)}
                          className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/12 text-[var(--rn-text-primary)]'
                              : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-secondary)] hover:border-[var(--rn-accent)]/50'
                          }`}
                        >
                          <p
                            style={{ fontFamily: opt.fontFamily }}
                            className="text-sm font-semibold text-[var(--rn-text-primary)] truncate leading-snug"
                          >
                            {displayName || opt.sample}
                          </p>
                          <p className="text-[10px] text-[var(--rn-text-muted)] truncate mt-0.5">
                            {opt.label}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* DM Read Receipts Preference */}
                <div className="p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--rn-text-primary)] flex items-center gap-1.5">
                      <CheckCheck className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                      <span>Direct Message read checkmarks</span>
                    </p>
                    <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                      Show subtle sent/read checkmarks in private DMs when both people enable this setting.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={dmReadReceipts}
                    data-testid="toggle-dm-read-receipts"
                    onClick={() => setDmReadReceipts((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      dmReadReceipts ? 'bg-[var(--rn-accent)]' : 'bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        dmReadReceipts ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="pt-3 border-t border-[var(--rn-border)] flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>
            )}

            {tab === 'appearance' && (
              <div className="space-y-5 max-w-2xl">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] flex items-center gap-2">
                      <Palette className="w-4 h-4 text-[var(--rn-accent)]" />
                      <span>Theme Presets</span>
                    </h3>
                    <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                      Saved locally in your browser without affecting other users.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onThemeChange(getDefaultTheme());
                      setMessage('Reset to TrueNAS Slate default theme.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div
                    role="tablist"
                    aria-label="Filter themes by brightness"
                    className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${THEME_PRESETS.length})` },
                        { id: 'dark', label: `Dark (${filterThemePresets('dark').length})` },
                        { id: 'light', label: `Light (${filterThemePresets('light').length})` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={themeFilter === opt.id}
                        onClick={() => setThemeFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          themeFilter === opt.id
                            ? 'bg-[var(--rn-accent)] text-white'
                            : 'text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-[var(--rn-text-muted)]">
                    Active: <span className="font-medium text-[var(--rn-text-primary)]">{theme.name}</span>
                  </p>
                </div>

                <div data-testid="theme-presets-grid" className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {filterThemePresets(themeFilter).map((preset) => {
                    const selected = theme.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`theme-preset-${preset.id}`}
                        aria-pressed={selected}
                        onClick={() => {
                          onThemeChange(preset);
                          setMessage(`Applied "${preset.name}" theme locally.`);
                        }}
                        className={`group p-2.5 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rn-accent)] ${
                          selected
                            ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/12'
                            : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] hover:border-[var(--rn-accent)]/60'
                        }`}
                      >
                        {/* Miniature 3-pane RelayNAS workspace preview */}
                        <div
                          className="h-14 w-full rounded-lg overflow-hidden border flex mb-2.5"
                          style={{
                            backgroundColor: preset.bgMain,
                            borderColor: preset.borderSubtle,
                          }}
                        >
                          <div
                            className="w-3.5 h-full flex flex-col items-center justify-start gap-1 pt-1.5 shrink-0"
                            style={{ backgroundColor: preset.bgRail }}
                          >
                            <span
                              className="w-2 h-2 rounded-sm"
                              style={{ backgroundColor: preset.accent }}
                            />
                            <span
                              className="w-2 h-2 rounded-full opacity-45"
                              style={{ backgroundColor: preset.textMuted }}
                            />
                          </div>
                          <div
                            className="w-9 h-full p-1.5 flex flex-col gap-1 shrink-0"
                            style={{ backgroundColor: preset.bgSidebar }}
                          >
                            <span
                              className="h-1.5 w-full rounded-sm opacity-80"
                              style={{ backgroundColor: preset.bgElevated }}
                            />
                            <span
                              className="h-1 w-4/5 rounded-sm opacity-50"
                              style={{ backgroundColor: preset.textMuted }}
                            />
                            <span
                              className="h-1 w-3/5 rounded-sm opacity-40"
                              style={{ backgroundColor: preset.textMuted }}
                            />
                          </div>
                          <div className="flex-1 p-1.5 flex flex-col justify-between min-w-0">
                            <div className="space-y-1">
                              <span
                                className="block h-1.5 w-3/4 rounded-sm opacity-85"
                                style={{ backgroundColor: preset.textPrimary }}
                              />
                              <span
                                className="block h-1 w-1/2 rounded-sm opacity-45"
                                style={{ backgroundColor: preset.textSecondary }}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className="h-2 flex-1 rounded-sm"
                                style={{ backgroundColor: preset.bgSurface }}
                              />
                              <span
                                className="h-2 w-4 rounded-sm shrink-0"
                                style={{ backgroundColor: preset.accent }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1.5">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[var(--rn-text-primary)] truncate">
                              {preset.name}
                            </p>
                            <p className="text-[10px] text-[var(--rn-text-muted)]">
                              {preset.isLight ? 'Light' : 'Dark'}
                            </p>
                          </div>
                          {selected && (
                            <span
                              className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 text-white"
                              style={{ backgroundColor: preset.accent }}
                              aria-hidden="true"
                            >
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* LOCAL PC CUSTOM WALLPAPER (IMAGE, GIF, OR LOOPING VIDEO) */}
                <div className="pt-4 border-t border-[var(--rn-border)] space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] flex items-center gap-2">
                        {appearancePrefs.localWallpaperKind === 'video' ? (
                          <Film className="w-4 h-4 text-[var(--rn-accent)]" />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-[var(--rn-accent)]" />
                        )}
                        <span>Custom Background Wallpaper (This PC Only)</span>
                      </h3>
                      <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                        Pick any PNG, JPG, WebP, animated GIF, or silent looping MP4 / WebM video (up to{' '}
                        {formatBytesClient(LOCAL_WALLPAPER_MAX_BYTES)}). Stored locally on your PC — uses zero NAS space.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={wallpaperInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm"
                        onChange={(e) => void handleLocalWallpaperFileChange(e)}
                        aria-label="Choose local background image, GIF, or looping video"
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingWallpaper}
                        onClick={() => wallpaperInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white whitespace-nowrap transition-colors disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingWallpaper
                            ? 'Saving...'
                            : localWallpaperPreviewUrl
                              ? 'Change Wallpaper'
                              : 'Choose File'}
                        </span>
                      </button>
                      {localWallpaperPreviewUrl && (
                        <button
                          type="button"
                          disabled={uploadingWallpaper}
                          onClick={() => void handleRemoveLocalWallpaper()}
                          aria-label="Remove local wallpaper"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#DC2626]/12 hover:bg-[#DC2626]/20 text-xs font-medium text-[#EF4444] whitespace-nowrap transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {localWallpaperPreviewUrl && (
                    <div className="rounded-xl border border-[var(--rn-border)] overflow-hidden bg-[var(--rn-bg-main)]">
                      <div className="relative h-32 w-full overflow-hidden">
                        {appearancePrefs.localWallpaperKind === 'video' ? (
                          <video
                            src={localWallpaperPreviewUrl}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="w-full h-full object-cover"
                            style={{
                              filter:
                                appearancePrefs.backgroundBlur > 0
                                  ? `blur(${appearancePrefs.backgroundBlur}px)`
                                  : undefined,
                              transform:
                                appearancePrefs.backgroundBlur > 0 ? 'scale(1.06)' : undefined,
                            }}
                          />
                        ) : (
                          <img
                            src={localWallpaperPreviewUrl}
                            alt="Custom local background preview"
                            className="w-full h-full object-cover"
                            style={{
                              filter:
                                appearancePrefs.backgroundBlur > 0
                                  ? `blur(${appearancePrefs.backgroundBlur}px)`
                                  : undefined,
                              transform:
                                appearancePrefs.backgroundBlur > 0 ? 'scale(1.06)' : undefined,
                            }}
                          />
                        )}
                        <div
                          className="absolute inset-0 flex items-center justify-center p-4"
                          style={{
                            backgroundColor: theme.isLight
                              ? `rgba(255, 255, 255, ${appearancePrefs.backgroundDim})`
                              : `rgba(5, 8, 14, ${appearancePrefs.backgroundDim})`,
                          }}
                        >
                          <div
                            className="px-3.5 py-2 border text-xs max-w-xs"
                            style={{
                              borderRadius: `${appearancePrefs.cornerRadiusPx}px`,
                              backgroundColor: 'var(--rn-glass-msg-bg)',
                              borderColor: 'var(--rn-glass-msg-border)',
                              backdropFilter: 'blur(12px)',
                            }}
                          >
                            <p className="font-semibold text-[var(--rn-text-primary)]">
                              Message readability preview
                            </p>
                            <p className="text-[11px] text-[var(--rn-text-secondary)] mt-0.5">
                              {appearancePrefs.localWallpaperName || 'Local wallpaper active'}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <label htmlFor="wp-dim" className="font-medium text-[var(--rn-text-secondary)]">
                          Background Dim
                        </label>
                        <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                          {Math.round(appearancePrefs.backgroundDim * 100)}%
                        </span>
                      </div>
                      <input
                        id="wp-dim"
                        type="range"
                        min={0}
                        max={90}
                        step={2}
                        value={Math.round(appearancePrefs.backgroundDim * 100)}
                        onChange={(e) =>
                          updateAppearance({ backgroundDim: Number(e.target.value) / 100 })
                        }
                        className="w-full accent-[var(--rn-accent)]"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <label htmlFor="wp-blur" className="font-medium text-[var(--rn-text-secondary)]">
                          Background Blur
                        </label>
                        <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                          {appearancePrefs.backgroundBlur}px
                        </span>
                      </div>
                      <input
                        id="wp-blur"
                        type="range"
                        min={0}
                        max={24}
                        step={1}
                        value={appearancePrefs.backgroundBlur}
                        onChange={(e) =>
                          updateAppearance({ backgroundBlur: Number(e.target.value) })
                        }
                        className="w-full accent-[var(--rn-accent)]"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <label
                          htmlFor="wp-panel-opacity"
                          className="font-medium text-[var(--rn-text-secondary)]"
                        >
                          Frosted Panel Opacity
                        </label>
                        <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                          {Math.round(appearancePrefs.panelOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        id="wp-panel-opacity"
                        type="range"
                        min={40}
                        max={100}
                        step={2}
                        value={Math.round(appearancePrefs.panelOpacity * 100)}
                        onChange={(e) =>
                          updateAppearance({ panelOpacity: Number(e.target.value) / 100 })
                        }
                        className="w-full accent-[var(--rn-accent)]"
                      />
                    </div>
                  </div>

                  <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] cursor-pointer">
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                        Auto-pause looping video wallpapers when window is unfocused
                      </span>
                      <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                        Pauses background MP4 / WebM playback whenever RelayNAS is minimized or in the background to save CPU/GPU.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={appearancePrefs.pauseVideoWhenUnfocused}
                      onChange={(e) =>
                        updateAppearance({ pauseVideoWhenUnfocused: e.target.checked })
                      }
                      className="mt-0.5 rounded shrink-0 accent-[var(--rn-accent)]"
                    />
                  </label>
                </div>

                {/* MESSAGE LAYOUT & UI CORNER RADIUS */}
                <div className="pt-4 border-t border-[var(--rn-border)] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] flex items-center gap-2">
                        <LayoutList className="w-4 h-4 text-[var(--rn-accent)]" />
                        <span>Message Layout &amp; Corner Style</span>
                      </h3>
                      <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                        Choose how messages render in channels and DMs, plus adjust UI corner roundness.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        updateAppearance({
                          messageLayout: DEFAULT_APPEARANCE_PREFS.messageLayout,
                          cornerRadiusPx: DEFAULT_APPEARANCE_PREFS.cornerRadiusPx,
                          backgroundDim: DEFAULT_APPEARANCE_PREFS.backgroundDim,
                          backgroundBlur: DEFAULT_APPEARANCE_PREFS.backgroundBlur,
                          panelOpacity: DEFAULT_APPEARANCE_PREFS.panelOpacity,
                        });
                        setMessage('Reset layout, glass opacity, and corner radius to defaults.');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Style</span>
                    </button>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Message layout style"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                  >
                    {(
                      [
                        {
                          id: 'classic' as MessageLayoutMode,
                          title: 'Classic Discord',
                          desc: 'Full avatars and clean open message rows.',
                        },
                        {
                          id: 'glass' as MessageLayoutMode,
                          title: 'Frosted Glass Cards',
                          desc: 'Translucent message bubbles that stay legible over wallpapers.',
                        },
                        {
                          id: 'compact' as MessageLayoutMode,
                          title: 'Compact IRC',
                          desc: 'Dense single-flow rows with inline timestamps for high info density.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = appearancePrefs.messageLayout === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`message-layout-${opt.id}`}
                          onClick={() => updateAppearance({ messageLayout: opt.id })}
                          className={`p-3 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/12'
                              : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] hover:border-[var(--rn-accent)]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-semibold text-[var(--rn-text-primary)]">
                              {opt.title}
                            </span>
                            {active && (
                              <span className="w-4 h-4 rounded-full bg-[var(--rn-accent)] text-white flex items-center justify-center shrink-0">
                                <Check className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <label htmlFor="ui-corner-radius" className="font-medium text-[var(--rn-text-primary)]">
                        UI Corner Radius
                      </label>
                      <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                        {appearancePrefs.cornerRadiusPx}px (
                        {appearancePrefs.cornerRadiusPx <= 5
                          ? 'Sharp'
                          : appearancePrefs.cornerRadiusPx <= 12
                            ? 'Soft'
                            : 'Rounded'}
                        )
                      </span>
                    </div>
                    <input
                      id="ui-corner-radius"
                      type="range"
                      min={2}
                      max={20}
                      step={1}
                      value={appearancePrefs.cornerRadiusPx}
                      onChange={(e) =>
                        updateAppearance({ cornerRadiusPx: Number(e.target.value) })
                      }
                      className="w-full accent-[var(--rn-accent)]"
                    />
                    <div className="flex items-center justify-between text-[10px] text-[var(--rn-text-muted)] mt-1">
                      <span>Sharp (2px)</span>
                      <span>Soft (10px)</span>
                      <span>Rounded (20px)</span>
                    </div>
                  </div>
                </div>

                {/* SERVER THEMES OPT-IN / OPT-OUT */}
                <div className="pt-4 border-t border-[var(--rn-border)]">
                  <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] cursor-pointer">
                    <div className="min-w-0">
                      <span className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
                        <Layers className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                        <span>Show Server Custom Themes &amp; Backgrounds</span>
                      </span>
                      <p className="text-[11px] text-[var(--rn-text-muted)] mt-1 leading-relaxed">
                        Display server-defined color palettes and backgrounds when viewing servers that configure them. Turn this off to always keep your own personal theme and wallpaper.
                      </p>
                      {usingServerTheme && activeServerName && (
                        <p className="text-[11px] text-[var(--rn-accent)] mt-1.5 font-medium">
                          Currently viewing custom theme from &ldquo;{activeServerName}&rdquo;.
                        </p>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={appearancePrefs.allowServerThemes}
                      onChange={(e) =>
                        updateAppearance({ allowServerThemes: e.target.checked })
                      }
                      className="mt-0.5 rounded shrink-0 accent-[var(--rn-accent)]"
                    />
                  </label>
                </div>

                <div className="pt-4 border-t border-[var(--rn-border)] space-y-3">
                  <p className="text-xs font-semibold text-[var(--rn-text-secondary)]">
                    Custom Palette Overrides
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {(
                      [
                        { key: 'accent', label: 'Accent' },
                        { key: 'bgMain', label: 'Main Canvas' },
                        { key: 'bgSidebar', label: 'Sidebar' },
                        { key: 'bgRail', label: 'Server Rail' },
                        { key: 'bgSurface', label: 'Cards & Inputs' },
                        { key: 'textPrimary', label: 'Primary Text' },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)] cursor-pointer"
                      >
                        <span>{item.label}</span>
                        <input
                          type="color"
                          aria-label={`Choose ${item.label} color`}
                          value={String(theme[item.key])}
                          onChange={(e) => updateCustomColor(item.key, e.target.value)}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'security' && (
              <form onSubmit={handleRequestPasswordChange} className="space-y-4 max-w-lg">
                <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--rn-text-primary)]">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                    <span>Personal ECDH P-256 Key Fingerprint</span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs text-[var(--rn-text-muted)] tracking-wider tabular-nums">
                    {user.keyFingerprint || 'Generated on next key rotation'}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="acc-cur-pw"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    Current password
                  </label>
                  <div className="relative">
                    <input
                      id="acc-cur-pw"
                      type={showCurrentPw ? 'text' : 'password'}
                      required
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setConfirmingPasswordChange(false);
                      }}
                      className="w-full pl-3.5 pr-10 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="acc-new-pw"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    New password
                  </label>
                  <div className="relative">
                    <input
                      id="acc-new-pw"
                      type={showNewPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setConfirmingPasswordChange(false);
                      }}
                      placeholder="Minimum 8 characters"
                      className="w-full pl-3.5 pr-10 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="acc-confirm-pw"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    Confirm new password
                  </label>
                  <div className="relative">
                    <input
                      id="acc-confirm-pw"
                      type={showConfirmPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        setConfirmingPasswordChange(false);
                      }}
                      placeholder="Re-enter your new password"
                      className={`w-full pl-3.5 pr-10 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border text-[var(--rn-text-primary)] focus:outline-none ${
                        passwordsMismatch
                          ? 'border-[#EF4444]'
                          : 'border-[var(--rn-border)] focus:border-[var(--rn-accent)]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {passwordsMismatch && (
                    <p className="mt-1 text-[11px] text-[#FCA5A5]">
                      Passwords do not match.
                    </p>
                  )}
                </div>

                {confirmingPasswordChange ? (
                  <div
                    role="region"
                    aria-label="Confirm password change"
                    className="p-4 rounded-xl bg-[#D97706]/10 border border-[#D97706]/40 space-y-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--rn-text-primary)]">
                          Confirm Password Change
                        </p>
                        <p className="mt-1 text-[11px] text-[var(--rn-text-secondary)] leading-relaxed">
                          Updating your password will also re-wrap your personal encryption identity
                          key. Make sure you have saved your new password before continuing.
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setConfirmingPasswordChange(false)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleConfirmPasswordChange()}
                        className="px-4 py-1.5 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
                      >
                        {saving ? 'Updating...' : 'Yes, Change Password'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={saving || passwordsMismatch}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
                    >
                      Update Password
                    </button>
                  </div>
                )}
              </form>
            )}

            {tab === 'desktop' && rustHost && (
              <div className="space-y-4 max-w-2xl">
                <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-[var(--rn-text-primary)] flex items-center gap-1.5">
                        <FileCode2 className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                        <span>Config File Location</span>
                      </h3>
                      <p className="mt-1 text-[11px] font-mono text-[var(--rn-text-muted)] break-all">
                        {rustHost.configPath || 'server-config.json'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        openRustConfigLocation();
                        setMessage('Opened config file location.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                      <span>Open Config Location</span>
                    </button>
                  </div>

                  <div className="pt-3 border-t border-[var(--rn-border)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-[var(--rn-text-primary)] flex items-center gap-1.5">
                        <FolderOpen className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                        <span>App Directory</span>
                      </h3>
                      <p className="mt-1 text-[11px] font-mono text-[var(--rn-text-muted)] break-all">
                        {rustHost.appDir || 'RelayNAS application folder'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        openRustAppDirectory();
                        setMessage('Opened app directory.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                      <span>Open App Directory</span>
                    </button>
                  </div>

                  <div className="pt-3 border-t border-[var(--rn-border)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-[var(--rn-text-primary)] flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                        <span>Server Connection</span>
                      </h3>
                      <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
                        Switch your TrueNAS LAN IP or Cloudflare Tunnel URL (shortcut: Ctrl+Shift+S).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        openRustServerSettings();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white whitespace-nowrap shrink-0"
                    >
                      <span>Switch Server URL</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {pendingCropFile && (
        <AvatarCropModal
          file={pendingCropFile}
          shape="circle"
          title="Adjust Profile Picture"
          onCancel={() => setPendingCropFile(null)}
          onConfirm={handleConfirmIconCrop}
        />
      )}
    </div>
  );
}
