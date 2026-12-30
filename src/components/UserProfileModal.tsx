import React, { useEffect, useState } from 'react';
import {
  X,
  MessageSquare,
  Copy,
  Check,
  Shield,
  Crown,
  KeyRound,
  Calendar,
  Settings,
  Server,
  Bot,
} from 'lucide-react';
import type { PublicUserProfile, UserProfile } from '../shared/types';
import {
  buildBannerGradient,
  getProfileFontFamily,
} from '../shared/profileCustomization';
import { apiRequest } from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';
import { BotTag, CustomIconImg, useAuthorizedMediaUrl } from './MediaAsset';

interface UserProfileModalProps {
  userId: string;
  serverId?: string | null;
  token: string;
  currentUser: UserProfile;
  onClose: () => void;
  onStartDm?: (targetUserId: string) => void | Promise<void>;
  onOpenOwnAccount?: () => void;
}

function getPresenceMeta(profile: PublicUserProfile): { label: string; dotClass: string } {
  if (!profile.online) {
    return { label: 'Offline', dotClass: 'bg-[#64748B]' };
  }
  switch (profile.presenceStatus) {
    case 'idle':
      return { label: 'Idle', dotClass: 'bg-[#F59E0B]' };
    case 'dnd':
      return { label: 'Do Not Disturb', dotClass: 'bg-[#EF4444]' };
    case 'invisible':
      return { label: 'Offline', dotClass: 'bg-[#64748B]' };
    default:
      return { label: 'Online', dotClass: 'bg-[#16A34A]' };
  }
}

function formatMemberDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function UserProfileModal({
  userId,
  serverId,
  token,
  currentUser,
  onClose,
  onStartDm,
  onOpenOwnAccount,
}: UserProfileModalProps) {
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedUsername, setCopiedUsername] = useState(false);
  const [startingDm, setStartingDm] = useState(false);

  const isSelf = userId === currentUser.id;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const qs = serverId ? `?serverId=${encodeURIComponent(serverId)}` : '';
    apiRequest<{ profile: PublicUserProfile }>(
      `/api/users/${encodeURIComponent(userId)}/profile${qs}`,
      { token }
    )
      .then((res) => {
        if (active) setProfile(res.profile);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load user profile.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, serverId, token]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleCopyUsername() {
    if (!profile) return;
    await copyTextToClipboard(`@${profile.username}`);
    setCopiedUsername(true);
    setTimeout(() => setCopiedUsername(false), 1600);
  }

  async function handleMessageClick() {
    if (!profile || !onStartDm || isSelf) return;
    setStartingDm(true);
    try {
      await onStartDm(profile.id);
      onClose();
    } finally {
      setStartingDm(false);
    }
  }

  const presence = profile ? getPresenceMeta(profile) : null;
  const bannerUrl = useAuthorizedMediaUrl(
    profile?.bannerId ? `/api/icons/${profile.bannerId}` : null,
    token
  );
  const customFontFamily = getProfileFontFamily(profile?.profileFont);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-profile-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Custom Profile Banner (Image or Color Gradient) */}
        <div
          data-testid="user-profile-banner"
          className="h-28 relative overflow-hidden"
          style={{
            background: buildBannerGradient(
              profile?.bannerColor,
              profile?.avatarColor || '#0095D5'
            ),
          }}
        >
          {bannerUrl && (
            <img
              src={bannerUrl}
              alt={`${profile?.displayName || 'User'} profile banner`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/35 pointer-events-none" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user profile"
            className="absolute top-3 right-3 p-1.5 rounded-lg bg-black/45 hover:bg-black/65 text-white backdrop-blur-xs transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5">
          {loading ? (
            <div className="py-10 text-center text-xs text-[var(--rn-text-muted)]">
              Loading profile...
            </div>
          ) : error || !profile ? (
            <div className="py-6 space-y-3 text-center">
              <p className="text-xs text-[#FCA5A5]">{error || 'Profile unavailable.'}</p>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs text-[var(--rn-text-primary)]"
              >
                Close
              </button>
            </div>
          ) : (
            <>
              {/* Avatar overlapping banner + action buttons */}
              <div className="flex items-end justify-between gap-3 -mt-10 mb-3">
                <div className="relative">
                  <div className="p-1 rounded-full bg-[var(--rn-bg-surface)]">
                    <CustomIconImg
                      iconId={profile.iconId}
                      token={token}
                      alt={profile.displayName}
                      fallbackText={profile.displayName.slice(0, 2).toUpperCase()}
                      fallbackIcon={profile.isBot ? <Bot className="w-8 h-8" /> : undefined}
                      fallbackBg={profile.avatarColor}
                      className="w-18 h-18 rounded-full text-xl"
                    />
                  </div>
                  {presence && (
                    <span
                      title={presence.label}
                      className={`absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full border-2 border-[var(--rn-bg-surface)] ${presence.dotClass}`}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2 pb-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyUsername()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)]"
                  >
                    {copiedUsername ? (
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedUsername ? 'Copied' : 'Copy @'}</span>
                  </button>

                  {isSelf ? (
                    onOpenOwnAccount && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenOwnAccount();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Edit Profile</span>
                      </button>
                    )
                  ) : (
                    !profile.isBot && onStartDm && (
                      <button
                        type="button"
                        disabled={startingDm}
                        onClick={() => void handleMessageClick()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-xs font-medium text-white"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{startingDm ? 'Opening...' : 'Message'}</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Identity & Presence */}
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="user-profile-modal-title"
                    data-testid="user-profile-display-name"
                    style={customFontFamily ? { fontFamily: customFontFamily } : undefined}
                    className="text-lg font-semibold text-[var(--rn-text-primary)] leading-tight"
                  >
                    {profile.displayName}
                  </h2>
                  {profile.isBot && <BotTag />}
                  {!profile.isBot && profile.globalRole === 'admin' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] text-[10px] font-semibold uppercase tracking-wide">
                      <Shield className="w-3 h-3" />
                      Admin
                    </span>
                  )}
                  {!profile.isBot && profile.globalRole === 'user_plus' && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] text-[10px] font-semibold uppercase tracking-wide">
                      User+
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                  @{profile.username}
                  {presence && <span className="ml-2">· {presence.label}</span>}
                </p>
                {profile.customStatus && (
                  <p className="mt-2 text-xs text-[var(--rn-text-secondary)] bg-[var(--rn-bg-main)] border border-[var(--rn-border)] rounded-lg px-3 py-2">
                    {profile.customStatus}
                  </p>
                )}
              </div>

              {/* Bio */}
              <div className="mt-4 pt-4 border-t border-[var(--rn-border)] space-y-3.5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
                    About
                  </p>
                  <p className="mt-1 text-xs text-[var(--rn-text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {profile.bio?.trim() ? profile.bio : 'No bio set yet.'}
                  </p>
                </div>

                {/* Server Roles */}
                {profile.serverRole && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
                      Roles · {profile.serverRole.serverName}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {profile.serverRole.isOwner && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F59E0B]/15 text-[#F59E0B] text-xs font-medium">
                          <Crown className="w-3.5 h-3.5" />
                          Server Owner
                        </span>
                      )}
                      {profile.serverRole.roleName && (
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-xs font-medium"
                          style={{ color: profile.serverRole.roleColor || 'var(--rn-text-primary)' }}
                        >
                          {profile.serverRole.roleIconId ? (
                            <CustomIconImg
                              iconId={profile.serverRole.roleIconId}
                              token={token}
                              alt={profile.serverRole.roleName}
                              fallbackText=""
                              fallbackBg="transparent"
                              className="w-3.5 h-3.5 rounded-sm"
                            />
                          ) : (
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: profile.serverRole.roleColor || '#0095D5' }}
                            />
                          )}
                          <span>{profile.serverRole.roleName}</span>
                        </span>
                      )}
                      {(profile.serverRole.extraRoles || [])
                        .filter(
                          (extra) =>
                            !profile.serverRole?.roleName ||
                            extra.name !== profile.serverRole.roleName
                        )
                        .map((extra) => (
                          <span
                            key={extra.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-xs font-medium"
                            style={{ color: extra.color || 'var(--rn-text-primary)' }}
                          >
                            {extra.iconId ? (
                              <CustomIconImg
                                iconId={extra.iconId}
                                token={token}
                                alt={extra.name}
                                fallbackText=""
                                fallbackBg="transparent"
                                className="w-3.5 h-3.5 rounded-sm"
                              />
                            ) : (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: extra.color || '#0095D5' }}
                              />
                            )}
                            <span>{extra.name}</span>
                          </span>
                        ))}
                      {!profile.serverRole.isOwner &&
                        !profile.serverRole.roleName &&
                        !(profile.serverRole.extraRoles && profile.serverRole.extraRoles.length > 0) && (
                          <span className="text-xs text-[var(--rn-text-muted)]">Member</span>
                        )}
                    </div>
                  </div>
                )}

                {/* Shared Servers */}
                {!isSelf && profile.sharedServers.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] flex items-center gap-1.5">
                      <Server className="w-3 h-3" />
                      <span>
                        Mutual Servers ({profile.sharedServers.length})
                      </span>
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {profile.sharedServers.map((srv) => (
                        <span
                          key={srv.id}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)]"
                        >
                          <CustomIconImg
                            iconId={srv.iconId}
                            token={token}
                            alt={srv.name}
                            fallbackText={srv.iconText}
                            fallbackBg="#0095D5"
                            className="w-4 h-4 rounded text-[8px]"
                          />
                          <span className="truncate max-w-[140px]">{srv.name}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Metadata footer */}
                <div className="pt-2 border-t border-[var(--rn-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--rn-text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    Joined {formatMemberDate(profile.createdAt)}
                  </span>
                  {profile.keyFingerprint && (
                    <span
                      className="inline-flex items-center gap-1 font-mono"
                      title={`E2EE Identity Key: ${profile.keyFingerprint}`}
                    >
                      <KeyRound className="w-3 h-3 text-[var(--rn-accent)]" />
                      {profile.keyFingerprint.slice(0, 14)}
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
