import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Copy,
  Check,
  Shield,
  Upload,
  Clock,
  UserX,
  SmilePlus,
  History,
  Image as ImageIcon,
  Hash,
  MessagesSquare,
  Volume2,
  FolderPlus,
  Lock,
  Link2,
  Bot,
  Sliders,
  Users,
  Ban,
  AlertTriangle,
  Search,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Palette,
  Film,
} from 'lucide-react';
import {
  DEFAULT_MEMBER_PERMISSIONS,
  type AuditLogEntry,
  type ChannelCategory,
  type ChannelItem,
  type ChannelRoleOverride,
  type ChannelType,
  type CustomReaction,
  type ServerBanEntry,
  type ServerInvite,
  type ServerMember,
  type ServerPermissions,
  type ServerRole,
  type ServerSummary,
  type ServerThemeColors,
  type ServerThemeConfig,
  type UserProfile,
} from '../shared/types';
import {
  SERVER_BACKGROUND_MAX_BYTES,
  getBackgroundMediaKind,
} from '../shared/appearance';
import {
  buildInviteUrl,
  extractInviteCode,
  resolveInviteBaseUrl,
} from '../shared/inviteLinks';
import {
  apiRequest,
  deleteServerBackground,
  formatBytesClient,
  updateServerTheme,
  uploadCustomIcon,
  uploadCustomReaction,
  uploadServerBackground,
} from '../client/api';
import {
  copyTextToClipboard,
  generateAndWrapServerRoomKey,
  generateRandomId,
} from '../client/cryptoClient';
import { THEME_PRESETS, getDefaultTheme } from '../client/theme';
import { getOrFetchServerBackgroundUrl } from '../client/wallpaperStore';
import { BotTag, CustomIconImg, CustomReactionMedia, RoleIconInline } from './MediaAsset';
import { AvatarCropModal } from './AvatarCropModal';
import { RetentionSelector } from './RetentionSelector';
import { ServerBotPanel } from './ServerBotPanel';
import {
  describeChannelEffectiveRetention,
  formatRetentionLong,
} from '../shared/retentionPresets';

type OverrideTriState = 'inherit' | 'allow' | 'deny';

function triStateFromBool(val: boolean | null | undefined): OverrideTriState {
  if (val === true) return 'allow';
  if (val === false) return 'deny';
  return 'inherit';
}

function boolFromTriState(val: OverrideTriState): boolean | null {
  if (val === 'allow') return true;
  if (val === 'deny') return false;
  return null;
}

function RoleOverridesEditor({
  roles,
  channelType,
  scope = 'channel',
  isPrivate,
  roleOverrides,
  onChangePrivate,
  onChangeOverride,
}: {
  roles: ServerRole[];
  channelType: ChannelType;
  scope?: 'channel' | 'category';
  isPrivate: boolean;
  roleOverrides: Record<string, ChannelRoleOverride>;
  onChangePrivate: (next: boolean) => void;
  onChangeOverride: (roleId: string, field: 'allowView' | 'allowSend', next: OverrideTriState) => void;
}) {
  const isCategory = scope === 'category';
  return (
    <div className="pt-3 border-t border-[var(--rn-border)] space-y-3">
      <label className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] cursor-pointer">
        <div className="min-w-0">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--rn-text-primary)]">
            <Lock className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
            <span>{isCategory ? 'Private category' : 'Private channel'}</span>
          </span>
          <p className="mt-0.5 text-[11px] text-[var(--rn-text-muted)]">
            {isCategory
              ? 'Hide this category and all channels inside it from regular members unless their role is set to Allow View below.'
              : 'Hide from regular members unless their role is explicitly set to Allow View below.'}
          </p>
        </div>
        <input
          type="checkbox"
          checked={isPrivate}
          onChange={(e) => onChangePrivate(e.target.checked)}
          aria-label={isCategory ? 'Private category' : 'Private channel'}
          className="mt-0.5 rounded shrink-0"
        />
      </label>

      {roles.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--rn-text-secondary)]">
            {isCategory ? 'Per-role category permissions' : 'Per-role channel overrides'}
          </p>
          <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
            {roles.map((role) => {
              const ov = roleOverrides[role.id] || {};
              const viewVal = triStateFromBool(ov.allowView);
              const sendVal = triStateFromBool(ov.allowSend);
              return (
                <div
                  key={role.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: role.color }}
                    />
                    <span className="font-medium text-[var(--rn-text-primary)] truncate">
                      {role.name}
                    </span>
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="flex items-center gap-1 text-[11px] text-[var(--rn-text-muted)]">
                      <span>View</span>
                      <select
                        aria-label={`View override for ${role.name}`}
                        value={viewVal}
                        onChange={(e) =>
                          onChangeOverride(role.id, 'allowView', e.target.value as OverrideTriState)
                        }
                        className="px-1.5 py-1 rounded bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-primary)]"
                      >
                        <option value="inherit">Default</option>
                        <option value="allow">Allow</option>
                        <option value="deny">Deny</option>
                      </select>
                    </label>
                    {channelType !== 'voice' && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--rn-text-muted)]">
                        <span>Send</span>
                        <select
                          aria-label={`Send override for ${role.name}`}
                          value={sendVal}
                          onChange={(e) =>
                            onChangeOverride(
                              role.id,
                              'allowSend',
                              e.target.value as OverrideTriState
                            )
                          }
                          className="px-1.5 py-1 rounded bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-primary)]"
                        >
                          <option value="inherit">Default</option>
                          <option value="allow">Allow</option>
                          <option value="deny">Deny</option>
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const PERMISSION_GROUPS: Array<{
  title: string;
  items: Array<{
    key: keyof ServerPermissions;
    label: string;
    desc: string;
    danger?: boolean;
  }>;
}> = [
  {
    title: 'General & Server Management',
    items: [
      {
        key: 'administrator',
        label: 'Administrator',
        desc: 'Grants all permissions and bypasses private category & channel restrictions. Assign with care.',
        danger: true,
      },
      { key: 'viewChannels', label: 'View channels', desc: 'View public channels and categories in this server.' },
      { key: 'manageServer', label: 'Manage server', desc: 'Edit server name, description, icon, and default retention.' },
      { key: 'manageRoles', label: 'Manage roles', desc: 'Create, edit, delete roles, and assign roles to members and bots.' },
      { key: 'manageChannels', label: 'Manage channels & categories', desc: 'Create, edit, and remove categories, text, forum, and voice channels.' },
      { key: 'viewAuditLog', label: 'View audit log', desc: 'Inspect moderation and server configuration history.' },
      { key: 'createInvites', label: 'Create invites', desc: 'View, copy, generate, and revoke server invite codes.' },
      { key: 'manageBot', label: 'Manage server bot', desc: 'Configure bot identity, reaction roles, auto-mod, and commands.' },
      { key: 'manageCustomReactions', label: 'Manage custom reactions', desc: 'Upload or remove custom image, GIF, and video reactions (up to 100 MB).' },
    ],
  },
  {
    title: 'Text & Forum Channels',
    items: [
      { key: 'sendMessages', label: 'Send messages', desc: 'Post encrypted messages in text channels.' },
      { key: 'sendMessagesInThreads', label: 'Send messages in forum threads', desc: 'Post replies inside open forum discussions.' },
      { key: 'createForumThreads', label: 'Create forum threads', desc: 'Start new encrypted posts inside forum channels.' },
      { key: 'manageThreads', label: 'Manage forum threads', desc: 'Lock, unlock, pin, or delete any forum thread.' },
      { key: 'uploadAttachments', label: 'Attach files', desc: 'Upload and share compressed files and media attachments.' },
      { key: 'embedLinks', label: 'Embed links & previews', desc: 'Display link cards and media embeds in messages.' },
      { key: 'addReactions', label: 'Add reactions', desc: 'React to messages with Unicode emojis and custom reactions.' },
      { key: 'useExternalReactions', label: 'Use external / global reactions', desc: 'React using global custom reactions from outside this server.' },
      { key: 'createPolls', label: 'Create polls', desc: 'Start interactive polls inside text channels.' },
      { key: 'pinMessages', label: 'Pin messages', desc: 'Pin or unpin important messages in text channels.' },
      { key: 'mentionEveryone', label: 'Mention @everyone & roles', desc: 'Trigger highlight notifications for all members in a channel.' },
      { key: 'readMessageHistory', label: 'Read message history', desc: 'View previous messages posted before joining the channel.' },
    ],
  },
  {
    title: 'Voice Channels',
    items: [
      { key: 'connectVoice', label: 'Connect to voice', desc: 'Join peer-to-peer voice channels.' },
      { key: 'speakVoice', label: 'Speak in voice', desc: 'Transmit microphone audio in voice channels.' },
      { key: 'shareScreen', label: 'Share screen / stream', desc: 'Stream screen video and audio in voice channels.' },
      { key: 'muteMembers', label: 'Mute members', desc: 'Server-mute or unmute other participants in voice channels.' },
      { key: 'deafenMembers', label: 'Deafen members', desc: 'Server-deafen participants in voice channels.' },
      { key: 'moveMembers', label: 'Move members', desc: 'Move participants between voice channels.' },
    ],
  },
  {
    title: 'Moderation & Membership',
    items: [
      { key: 'deleteMessages', label: 'Manage & delete messages', desc: 'Remove other members’ messages, replies, or closed polls.' },
      { key: 'timeoutMembers', label: 'Timeout members', desc: 'Temporarily mute disruptive members from posting, reacting, or joining voice.' },
      { key: 'kickMembers', label: 'Kick members', desc: 'Remove non-admin members from this server.' },
      { key: 'banMembers', label: 'Ban members', desc: 'Permanently ban users from re-joining this server and manage the ban list.' },
    ],
  },
];

const ROLE_COLORS = ['#22A7E0', '#10B981', '#F59E0B', '#A855F7', '#EC4899', '#EF4444', '#14B8A6', '#94A3B8'];

interface CreateServerModalProps {
  token: string;
  onClose: () => void;
  onCreated: (server: ServerSummary) => void;
}

export function CreateServerModal({ token, onClose, onCreated }: CreateServerModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconId, setIconId] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [pendingIconFile, setPendingIconFile] = useState<File | null>(null);
  const [autoDeleteMinutes, setAutoDeleteMinutes] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);

  function handleIconSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPendingIconFile(file);
    if (iconInputRef.current) iconInputRef.current.value = '';
  }

  async function handleConfirmIconCrop(croppedFile: File) {
    setUploadingIcon(true);
    setError(null);
    try {
      const uploaded = await uploadCustomIcon(croppedFile, token);
      setIconId(uploaded.id);
      setPendingIconFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload server icon.');
      throw err;
    } finally {
      setUploadingIcon(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const serverId = `srv_${generateRandomId(12)}`;
      const inviteCode = `NAS-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const wrapped = await generateAndWrapServerRoomKey(serverId, inviteCode);

      const res = await apiRequest<{ server: ServerSummary }>('/api/servers', {
        method: 'POST',
        token,
        body: {
          id: serverId,
          name,
          description,
          iconId,
          inviteCode,
          roomKeyWrapped: wrapped.roomKeyWrapped,
          keyFingerprint: wrapped.keyFingerprint,
          autoDeleteMinutes,
        },
      });
      onCreated(res.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create server.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-server-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rn-border)]">
          <h2 id="create-server-title" className="text-base font-semibold text-[var(--rn-text-primary)]">
            Create Encrypted Server
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create server dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          {/* Optional Custom Server Icon */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
            <div className="flex items-center gap-3 min-w-0">
              <CustomIconImg
                iconId={iconId}
                token={token}
                alt={name || 'Server icon'}
                fallbackText={(name || 'SV').slice(0, 2).toUpperCase()}
                className="w-11 h-11 rounded-xl text-xs"
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--rn-text-primary)]">Custom Server Icon</p>
                <p className="text-[11px] text-[var(--rn-text-muted)]">Optional · PNG, JPG, WebP, GIF</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <input
                ref={iconInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                onChange={handleIconSelect}
                aria-label="Upload new server icon"
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingIcon}
                onClick={() => iconInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)]"
              >
                {uploadingIcon ? '...' : 'Upload'}
              </button>
              {iconId && (
                <button
                  type="button"
                  onClick={() => setIconId(null)}
                  aria-label="Clear server icon"
                  className="p-1.5 rounded-lg text-[#EF4444] hover:bg-[#DC2626]/10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="new-srv-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Server name
            </label>
            <input
              id="new-srv-name"
              type="text"
              required
              minLength={2}
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="HomeLab Ops"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div>
            <label htmlFor="new-srv-desc" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Description
            </label>
            <input
              id="new-srv-desc"
              type="text"
              maxLength={180}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose of this encrypted workspace"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div>
            <label htmlFor="new-srv-ttl" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Default message retention
            </label>
            <RetentionSelector
              id="new-srv-ttl"
              value={autoDeleteMinutes}
              onChange={setAutoDeleteMinutes}
              allowInherit={true}
              inheritLabel="Inherit global policy"
              neverLabel="Keep forever (never delete)"
            />
            <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
              You can set a different deletion time for each channel separately after creating the server.
            </p>
          </div>

          <p className="text-xs text-[var(--rn-text-muted)]">
            A fresh 256-bit AES-GCM room key is generated in your browser and wrapped before saving.
          </p>

          <div className="pt-2 flex justify-end gap-2">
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
              {saving ? 'Generating keys...' : 'Create Server'}
            </button>
          </div>
        </form>
      </div>
      {pendingIconFile && (
        <AvatarCropModal
          file={pendingIconFile}
          shape="rounded"
          title="Adjust Server Icon"
          onCancel={() => setPendingIconFile(null)}
          onConfirm={handleConfirmIconCrop}
        />
      )}
    </div>
  );
}

interface JoinServerModalProps {
  token: string;
  onClose: () => void;
  onJoined: (server: ServerSummary) => void;
}

export function JoinServerModal({ token, onClose, onJoined }: JoinServerModalProps) {
  const [inviteCode, setInviteCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const parsedCode = extractInviteCode(inviteCode);
    if (!parsedCode) {
      setError('Enter a valid invite link (e.g. https://chat.yourdomain.com/invite/CODE) or invite code.');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const res = await apiRequest<{ server: ServerSummary }>('/api/servers/join', {
        method: 'POST',
        token,
        body: { inviteCode: parsedCode },
      });
      onJoined(res.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join server.');
    } finally {
      setJoining(false);
    }
  }

  const parsedPreviewCode = extractInviteCode(inviteCode);
  const looksLikeUrl = inviteCode.trim().includes('/') || inviteCode.trim().includes('?');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-server-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rn-border)]">
          <h2 id="join-server-title" className="text-base font-semibold text-[var(--rn-text-primary)]">
            Join Server with Invite Link or Code
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close join server dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleJoin} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="join-code" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Invite link or code
            </label>
            <input
              id="join-code"
              type="text"
              required
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="https://chat.yourdomain.com/invite/8JZAB5E0 or NAS-CORE-8821"
              className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
            {looksLikeUrl && parsedPreviewCode && (
              <p className="mt-1.5 text-[11px] text-[var(--rn-text-muted)]">
                Detected invite code:{' '}
                <code className="font-mono font-semibold text-[var(--rn-text-primary)]">
                  {parsedPreviewCode}
                </code>
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={joining}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
            >
              {joining ? 'Joining...' : 'Join Server'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CreateChannelModalProps {
  server: ServerSummary;
  token: string;
  defaultType?: ChannelType;
  defaultCategoryId?: string | null;
  onClose: () => void;
  onCreated: () => void;
}

export function CreateChannelModal({
  server,
  token,
  defaultType = 'text',
  defaultCategoryId = null,
  onClose,
  onCreated,
}: CreateChannelModalProps) {
  const [channelType, setChannelType] = useState<ChannelType>(defaultType);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId ?? '');
  const [autoDeleteMinutes, setAutoDeleteMinutes] = useState<number | null>(null);
  const [isPrivate, setIsPrivate] = useState(false);
  const [roleOverrides, setRoleOverrides] = useState<Record<string, ChannelRoleOverride>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleChangeOverride(
    roleId: string,
    field: 'allowView' | 'allowSend',
    val: OverrideTriState
  ) {
    setRoleOverrides((prev) => {
      const nextEntry: ChannelRoleOverride = {
        ...(prev[roleId] || { roleId }),
        roleId,
        [field]: boolFromTriState(val),
      };
      if (
        (nextEntry.allowView === null || nextEntry.allowView === undefined) &&
        (nextEntry.allowSend === null || nextEntry.allowSend === undefined)
      ) {
        const copy = { ...prev };
        delete copy[roleId];
        return copy;
      }
      return { ...prev, [roleId]: nextEntry };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/channels`, {
        method: 'POST',
        token,
        body: {
          name,
          type: channelType,
          topic,
          categoryId: categoryId || null,
          autoDeleteMinutes: channelType === 'voice' ? null : autoDeleteMinutes,
          isPrivate,
          roleOverrides: Object.values(roleOverrides),
        },
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-channel-title"
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rn-border)] shrink-0">
          <h2 id="create-channel-title" className="text-base font-semibold text-[var(--rn-text-primary)]">
            Create Channel in {server.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create channel dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div>
            <span className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Channel type
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'text' as const, label: 'Text', desc: 'Encrypted chat', Icon: Hash },
                  { id: 'forum' as const, label: 'Forum', desc: 'Threaded posts', Icon: MessagesSquare },
                  { id: 'voice' as const, label: 'Voice', desc: 'Audio only', Icon: Volume2 },
                ] as const
              ).map(({ id, label, desc, Icon }) => {
                const active = channelType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setChannelType(id)}
                    aria-pressed={active}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/12 text-[var(--rn-text-primary)]'
                        : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mb-1.5 ${
                        active ? 'text-[var(--rn-accent)]' : 'text-[var(--rn-text-muted)]'
                      }`}
                    />
                    <div className="text-xs font-semibold">{label}</div>
                    <div className="text-[10px] text-[var(--rn-text-muted)]">{desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="ch-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Channel name
            </label>
            <input
              id="ch-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                channelType === 'voice'
                  ? 'Ops Lounge'
                  : channelType === 'forum'
                    ? 'homelab-guides'
                    : 'zfs-replication'
              }
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div>
            <label htmlFor="ch-topic" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Topic
            </label>
            <input
              id="ch-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                channelType === 'voice'
                  ? 'Audio-only room description'
                  : channelType === 'forum'
                    ? 'Guidelines or discussion focus'
                    : 'Channel description'
              }
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div>
            <label htmlFor="ch-category" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Category
            </label>
            <select
              id="ch-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            >
              <option value="">Uncategorized</option>
              {(server.categories || []).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
              Any category can hold a mix of text, forum, and voice channels.
            </p>
          </div>

          {channelType !== 'voice' && (
            <div>
              <label htmlFor="ch-ttl" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                Channel auto-delete time
              </label>
              <RetentionSelector
                id="ch-ttl"
                value={autoDeleteMinutes}
                onChange={setAutoDeleteMinutes}
                allowInherit={true}
                inheritLabel={
                  server.autoDeleteMinutes !== null && server.autoDeleteMinutes !== undefined
                    ? `Inherit server default (${formatRetentionLong(server.autoDeleteMinutes)})`
                    : 'Inherit server / global policy'
                }
              />
            </div>
          )}

          <RoleOverridesEditor
            roles={server.roles}
            channelType={channelType}
            isPrivate={isPrivate}
            roleOverrides={roleOverrides}
            onChangePrivate={setIsPrivate}
            onChangeOverride={handleChangeOverride}
          />

          <div className="pt-2 flex justify-end gap-2">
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
              {saving ? 'Creating...' : 'Create Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CategoryModalProps {
  server: ServerSummary;
  token: string;
  category?: ChannelCategory | null;
  onClose: () => void;
  onSaved: () => void;
}

export function CategoryModal({
  server,
  token,
  category = null,
  onClose,
  onSaved,
}: CategoryModalProps) {
  const isEdit = Boolean(category);
  const [name, setName] = useState(category?.name || '');
  const [isPrivate, setIsPrivate] = useState<boolean>(Boolean(category?.isPrivate));
  const [roleOverrides, setRoleOverrides] = useState<Record<string, ChannelRoleOverride>>(() => {
    const map: Record<string, ChannelRoleOverride> = {};
    for (const entry of category?.roleOverrides || []) {
      if (entry && entry.roleId) {
        map[entry.roleId] = entry;
      }
    }
    return map;
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleChangeOverride(
    roleId: string,
    field: 'allowView' | 'allowSend',
    val: OverrideTriState
  ) {
    setRoleOverrides((prev) => {
      const nextEntry: ChannelRoleOverride = {
        ...(prev[roleId] || { roleId }),
        roleId,
        [field]: boolFromTriState(val),
      };
      if (
        (nextEntry.allowView === null || nextEntry.allowView === undefined) &&
        (nextEntry.allowSend === null || nextEntry.allowSend === undefined)
      ) {
        const copy = { ...prev };
        delete copy[roleId];
        return copy;
      }
      return { ...prev, [roleId]: nextEntry };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name,
        isPrivate,
        roleOverrides: Object.values(roleOverrides),
      };
      if (category) {
        await apiRequest(`/api/servers/${server.id}/categories/${category.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
      } else {
        await apiRequest(`/api/servers/${server.id}/categories`, {
          method: 'POST',
          token,
          body: payload,
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save category.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!category) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/categories/${category.id}`, {
        method: 'DELETE',
        token,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete category.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="category-modal-title"
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rn-border)] shrink-0">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[var(--rn-accent)]" />
            <h2 id="category-modal-title" className="text-base font-semibold text-[var(--rn-text-primary)]">
              {isEdit ? 'Edit Category' : `Create Category in ${server.name}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close category dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="cat-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Category name
            </label>
            <input
              id="cat-name"
              type="text"
              required
              minLength={2}
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Projects & Ops"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
            <p className="mt-1.5 text-[11px] text-[var(--rn-text-muted)]">
              Categories can combine text, forum, and audio-only voice channels together.
            </p>
          </div>

          <RoleOverridesEditor
            roles={server.roles}
            channelType="text"
            scope="category"
            isPrivate={isPrivate}
            roleOverrides={roleOverrides}
            onChangePrivate={setIsPrivate}
            onChangeOverride={handleChangeOverride}
          />

          {isEdit && (
            <div className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-between gap-3">
              <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                Deleting this category keeps all of its channels and moves them to Uncategorized.
              </p>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting || saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 text-[#FCA5A5] text-xs font-medium shrink-0 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deleting ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || deleting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Category' : 'Create Category'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EditChannelModalProps {
  server: ServerSummary;
  channel: ChannelItem;
  token: string;
  onClose: () => void;
  onSaved: () => void;
}

export function EditChannelModal({
  server,
  channel,
  token,
  onClose,
  onSaved,
}: EditChannelModalProps) {
  const [name, setName] = useState(channel.name);
  const [topic, setTopic] = useState(channel.topic || '');
  const [categoryId, setCategoryId] = useState<string>(channel.categoryId ?? '');
  const [autoDeleteMinutes, setAutoDeleteMinutes] = useState<number | null>(
    channel.autoDeleteMinutes ?? null
  );
  const [isPrivate, setIsPrivate] = useState<boolean>(Boolean(channel.isPrivate));
  const [roleOverrides, setRoleOverrides] = useState<Record<string, ChannelRoleOverride>>(() => {
    const map: Record<string, ChannelRoleOverride> = {};
    for (const entry of channel.roleOverrides || []) {
      if (entry && entry.roleId) {
        map[entry.roleId] = entry;
      }
    }
    return map;
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typeLabel =
    channel.type === 'voice' ? 'Voice' : channel.type === 'forum' ? 'Forum' : 'Text';

  function handleChangeOverride(
    roleId: string,
    field: 'allowView' | 'allowSend',
    val: OverrideTriState
  ) {
    setRoleOverrides((prev) => {
      const nextEntry: ChannelRoleOverride = {
        ...(prev[roleId] || { roleId }),
        roleId,
        [field]: boolFromTriState(val),
      };
      if (
        (nextEntry.allowView === null || nextEntry.allowView === undefined) &&
        (nextEntry.allowSend === null || nextEntry.allowSend === undefined)
      ) {
        const copy = { ...prev };
        delete copy[roleId];
        return copy;
      }
      return { ...prev, [roleId]: nextEntry };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/channels/${channel.id}`, {
        method: 'PATCH',
        token,
        body: {
          name,
          topic,
          categoryId: categoryId || null,
          ...(channel.type !== 'voice' ? { autoDeleteMinutes } : {}),
          isPrivate,
          roleOverrides: Object.values(roleOverrides),
        },
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update channel.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/channels/${channel.id}`, {
        method: 'DELETE',
        token,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete channel.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-channel-title"
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rn-border)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {channel.type === 'voice' ? (
              <Volume2 className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
            ) : channel.type === 'forum' ? (
              <MessagesSquare className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
            ) : (
              <Hash className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
            )}
            <h2 id="edit-channel-title" className="text-base font-semibold text-[var(--rn-text-primary)] truncate">
              Edit {typeLabel} Channel
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit channel dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="edit-ch-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Channel name
            </label>
            <input
              id="edit-ch-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          <div>
            <label htmlFor="edit-ch-category" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Category
            </label>
            <select
              id="edit-ch-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            >
              <option value="">Uncategorized</option>
              {(server.categories || []).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="edit-ch-topic" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
              Topic
            </label>
            <input
              id="edit-ch-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Channel description"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
            />
          </div>

          {channel.type !== 'voice' && (
            <div>
              <label htmlFor="edit-ch-ttl" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                Message auto-delete time
              </label>
              <RetentionSelector
                id="edit-ch-ttl"
                value={autoDeleteMinutes}
                onChange={setAutoDeleteMinutes}
                allowInherit={true}
                inheritLabel={
                  server.autoDeleteMinutes !== null && server.autoDeleteMinutes !== undefined
                    ? `Inherit server default (${formatRetentionLong(server.autoDeleteMinutes)})`
                    : 'Inherit server / global policy'
                }
              />
              <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
                Overrides the server default for #{channel.name} only. Messages and files older than this timer are automatically purged.
              </p>
            </div>
          )}

          <RoleOverridesEditor
            roles={server.roles}
            channelType={channel.type}
            isPrivate={isPrivate}
            roleOverrides={roleOverrides}
            onChangePrivate={setIsPrivate}
            onChangeOverride={handleChangeOverride}
          />

          {server.channels.length > 1 && (
            <div className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-between gap-3">
              <p className="text-[11px] text-[var(--rn-text-muted)]">
                Permanently remove this channel from {server.name}.
              </p>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting || saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 text-[#FCA5A5] text-xs font-medium shrink-0 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deleting ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || deleting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

type ServerSettingsTab =
  | 'profile'
  | 'theme'
  | 'retention'
  | 'roles'
  | 'bot'
  | 'reactions'
  | 'members'
  | 'bans'
  | 'audit'
  | 'invite'
  | 'danger';

interface ServerSettingsModalProps {
  server: ServerSummary;
  members: ServerMember[];
  customReactions: CustomReaction[];
  currentUser: UserProfile;
  token: string;
  permissions: ServerPermissions;
  initialTab?: ServerSettingsTab;
  publicBaseUrl?: string;
  onClose: () => void;
  onRefresh: () => void;
  onRefreshCustomReactions: () => Promise<void>;
  onServerDeleted?: (serverId: string) => void;
}

export function ServerSettingsModal({
  server,
  members,
  customReactions,
  currentUser,
  token,
  permissions,
  initialTab = 'roles',
  publicBaseUrl = '',
  onClose,
  onRefresh,
  onRefreshCustomReactions,
  onServerDeleted,
}: ServerSettingsModalProps) {
  const inviteBaseUrl = resolveInviteBaseUrl({
    browserOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    configuredPublicUrl: publicBaseUrl,
  });
  const permanentInviteUrl = buildInviteUrl(server.inviteCode, inviteBaseUrl);
  const canDeleteServer =
    currentUser.id === server.ownerId || currentUser.globalRole === 'admin';
  const [tab, setTab] = useState<ServerSettingsTab>(initialTab);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(server.roles[0]?.id || null);

  // Role editing state (name & color + permission search)
  const [editRoleName, setEditRoleName] = useState(server.roles[0]?.name || '');
  const [editRoleColor, setEditRoleColor] = useState(server.roles[0]?.color || '#22A7E0');
  const [permQuery, setPermQuery] = useState('');

  // Server profile state
  const [srvName, setSrvName] = useState(server.name);
  const [srvDesc, setSrvDesc] = useState(server.description);
  const [srvIconText, setSrvIconText] = useState(server.iconText);
  const [srvIconId, setSrvIconId] = useState<string | null>(server.iconId);
  const [pendingSrvIconFile, setPendingSrvIconFile] = useState<File | null>(null);
  const [srvAutoDeleteMinutes, setSrvAutoDeleteMinutes] = useState<number | null>(
    server.autoDeleteMinutes ?? null
  );
  const [savingChannelRetentionId, setSavingChannelRetentionId] = useState<string | null>(null);

  // Server theme & background state
  const existingTheme = server.themeConfig || null;
  const fallbackThemeColors: ServerThemeColors = {
    bgMain: getDefaultTheme().bgMain,
    bgSidebar: getDefaultTheme().bgSidebar,
    bgRail: getDefaultTheme().bgRail,
    bgSurface: getDefaultTheme().bgSurface,
    bgElevated: getDefaultTheme().bgElevated,
    accent: getDefaultTheme().accent,
    accentHover: getDefaultTheme().accentHover,
    textPrimary: getDefaultTheme().textPrimary,
    textSecondary: getDefaultTheme().textSecondary,
    textMuted: getDefaultTheme().textMuted,
    borderSubtle: getDefaultTheme().borderSubtle,
    isLight: getDefaultTheme().isLight,
  };
  const [themeEnabled, setThemeEnabled] = useState<boolean>(Boolean(existingTheme?.enabled));
  const [useServerColors, setUseServerColors] = useState<boolean>(Boolean(existingTheme?.colors));
  const [serverColors, setServerColors] = useState<ServerThemeColors>(
    existingTheme?.colors || fallbackThemeColors
  );
  const [serverBgId, setServerBgId] = useState<string | null>(
    existingTheme?.backgroundId || null
  );
  const [serverBgMimeType, setServerBgMimeType] = useState<string | null>(
    existingTheme?.backgroundMimeType || null
  );
  const [serverBgPreviewUrl, setServerBgPreviewUrl] = useState<string | null>(null);
  const [serverBgDim, setServerBgDim] = useState<number>(existingTheme?.backgroundDim ?? 0.45);
  const [serverBgBlur, setServerBgBlur] = useState<number>(existingTheme?.backgroundBlur ?? 0);
  const [serverPanelOpacity, setServerPanelOpacity] = useState<number>(
    existingTheme?.panelOpacity ?? 0.78
  );
  const [uploadingServerBg, setUploadingServerBg] = useState(false);

  // New role state
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleColor, setNewRoleColor] = useState('#22A7E0');
  const [newRoleIconId, setNewRoleIconId] = useState<string | null>(null);

  // Custom reaction upload state
  const [reactionName, setReactionName] = useState('');
  const [reactionFile, setReactionFile] = useState<File | null>(null);
  const [reactionScopeGlobal, setReactionScopeGlobal] = useState(false);

  // Audit logs & Bans state
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [bans, setBans] = useState<ServerBanEntry[]>([]);
  const [banTarget, setBanTarget] = useState<{ userId: string; displayName: string } | null>(null);
  const [banReason, setBanReason] = useState('');

  // Delete server state
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  // Expirable & limited-use invite links state
  const [invites, setInvites] = useState<ServerInvite[]>([]);
  const [inviteExpiryMinutes, setInviteExpiryMinutes] = useState<string>('1440');
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('5');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [copiedInvite, setCopiedInvite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const srvIconInputRef = useRef<HTMLInputElement | null>(null);
  const srvBgInputRef = useRef<HTMLInputElement | null>(null);
  const roleIconInputRef = useRef<HTMLInputElement | null>(null);
  const newRoleIconInputRef = useRef<HTMLInputElement | null>(null);
  const reactionFileInputRef = useRef<HTMLInputElement | null>(null);

  const [orderedRoles, setOrderedRoles] = useState<ServerRole[]>(() =>
    [...server.roles].sort((a, b) => b.position - a.position)
  );
  const [draggingRoleId, setDraggingRoleId] = useState<string | null>(null);
  const [dragOverRoleId, setDragOverRoleId] = useState<string | null>(null);
  const [reorderingRoles, setReorderingRoles] = useState(false);

  useEffect(() => {
    setOrderedRoles([...server.roles].sort((a, b) => b.position - a.position));
  }, [server.roles]);

  const currentMemberRecord = members.find((m) => m.userId === currentUser.id);
  const currentUserRoleIds = new Set(
    [
      ...(currentMemberRecord?.roleId ? [currentMemberRecord.roleId] : []),
      ...(currentMemberRecord?.extraRoles || []).map((r) => r.id),
    ].filter(Boolean)
  );
  const isOwnerOrGlobalAdmin =
    currentUser.globalRole === 'admin' || server.ownerId === currentUser.id;
  const actorHighestRolePosition = orderedRoles.reduce(
    (best, r) => (currentUserRoleIds.has(r.id) && r.position > best ? r.position : best),
    -Infinity
  );
  const canManageRole = (role: ServerRole): boolean =>
    permissions.manageRoles &&
    (isOwnerOrGlobalAdmin || actorHighestRolePosition > role.position);

  const selectedRole: ServerRole | undefined = orderedRoles.find((r) => r.id === selectedRoleId);

  useEffect(() => {
    if (selectedRole) {
      setEditRoleName(selectedRole.name);
      setEditRoleColor(selectedRole.color);
    }
  }, [selectedRole?.id, selectedRole?.name, selectedRole?.color]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingSrvIconFile) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pendingSrvIconFile]);

  useEffect(() => {
    if (tab === 'audit' && permissions.viewAuditLog) {
      apiRequest<{ logs: AuditLogEntry[] }>(`/api/servers/${server.id}/audit-logs`, { token })
        .then((res) => setAuditLogs(res.logs))
        .catch(() => {
          // ignore
        });
    }
    if (tab === 'bans' && permissions.banMembers) {
      apiRequest<{ bans: ServerBanEntry[] }>(`/api/servers/${server.id}/bans`, { token })
        .then((res) => setBans(res.bans))
        .catch(() => {
          // ignore
        });
    }
    if (tab === 'invite' && permissions.createInvites) {
      apiRequest<{ invites: ServerInvite[] }>(`/api/servers/${server.id}/invites`, { token })
        .then((res) => setInvites(res.invites))
        .catch(() => {
          // ignore
        });
    }
  }, [tab, server.id, token, permissions.viewAuditLog, permissions.createInvites, permissions.banMembers]);

  useEffect(() => {
    let cancelled = false;
    if (!serverBgId) {
      setServerBgPreviewUrl(null);
      return;
    }
    getOrFetchServerBackgroundUrl(serverBgId, token)
      .then((url) => {
        if (!cancelled) setServerBgPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setServerBgPreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [serverBgId, token]);

  async function handleUploadServerBackground(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingServerBg(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadServerBackground(server.id, file, token);
      setServerBgId(uploaded.id);
      setServerBgMimeType(uploaded.mimeType);
      setThemeEnabled(true);
      const nextConfig: ServerThemeConfig = {
        enabled: true,
        colors: useServerColors ? serverColors : null,
        backgroundId: uploaded.id,
        backgroundMimeType: uploaded.mimeType,
        backgroundDim: serverBgDim,
        backgroundBlur: serverBgBlur,
        panelOpacity: serverPanelOpacity,
      };
      await updateServerTheme(server.id, nextConfig, token);
      onRefresh();
      setNotice(
        `Uploaded server background (${getBackgroundMediaKind(uploaded.mimeType)}, ${formatBytesClient(uploaded.fileSize)}) and applied live.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload server background.');
    } finally {
      setUploadingServerBg(false);
      if (srvBgInputRef.current) srvBgInputRef.current.value = '';
    }
  }

  async function handleRemoveServerBackground() {
    setUploadingServerBg(true);
    setError(null);
    setNotice(null);
    try {
      await deleteServerBackground(server.id, token);
      setServerBgId(null);
      setServerBgMimeType(null);
      setServerBgPreviewUrl(null);
      onRefresh();
      setNotice('Removed server background from NAS storage.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove server background.');
    } finally {
      setUploadingServerBg(false);
    }
  }

  async function handleSaveServerTheme(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload: ServerThemeConfig = {
        enabled: themeEnabled,
        colors: useServerColors ? serverColors : null,
        backgroundId: serverBgId,
        backgroundMimeType: serverBgMimeType,
        backgroundDim: serverBgDim,
        backgroundBlur: serverBgBlur,
        panelOpacity: serverPanelOpacity,
      };
      await updateServerTheme(server.id, payload, token);
      onRefresh();
      setNotice(
        themeEnabled
          ? 'Server theme saved and broadcast live to all connected members.'
          : 'Custom server theme disabled — members will see their own personal theme.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save server theme.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServerProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}`, {
        method: 'PATCH',
        token,
        body: {
          name: srvName,
          description: srvDesc,
          iconText: srvIconText,
          iconId: srvIconId,
          autoDeleteMinutes: srvAutoDeleteMinutes,
        },
      });
      onRefresh();
      setNotice('Server profile and default retention updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save server profile.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateServerDefaultRetention(nextMinutes: number | null) {
    setSrvAutoDeleteMinutes(nextMinutes);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}`, {
        method: 'PATCH',
        token,
        body: { autoDeleteMinutes: nextMinutes },
      });
      onRefresh();
      setNotice(
        `Server default auto-delete updated to ${
          nextMinutes === null ? 'inherit global policy' : formatRetentionLong(nextMinutes)
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update server default retention.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateChannelRetention(channel: ChannelItem, nextMinutes: number | null) {
    setSavingChannelRetentionId(channel.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}/channels/${channel.id}`, {
        method: 'PATCH',
        token,
        body: { autoDeleteMinutes: nextMinutes },
      });
      onRefresh();
      setNotice(
        `Updated #${channel.name} auto-delete to ${
          nextMinutes === null ? 'inherit server default' : formatRetentionLong(nextMinutes)
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to update retention for #${channel.name}.`);
    } finally {
      setSavingChannelRetentionId(null);
    }
  }

  function handleUploadServerIcon(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPendingSrvIconFile(file);
    if (srvIconInputRef.current) srvIconInputRef.current.value = '';
  }

  async function handleConfirmServerIconCrop(croppedFile: File) {
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadCustomIcon(croppedFile, token);
      setSrvIconId(uploaded.id);
      await apiRequest(`/api/servers/${server.id}`, {
        method: 'PATCH',
        token,
        body: { iconId: uploaded.id },
      });
      onRefresh();
      setPendingSrvIconFile(null);
      setNotice('Server icon adjusted, uploaded, and compressed on NAS.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload server icon.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadRoleIcon(role: ServerRole, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadCustomIcon(file, token);
      await apiRequest(`/api/servers/${server.id}/roles/${role.id}`, {
        method: 'PATCH',
        token,
        body: { iconId: uploaded.id },
      });
      onRefresh();
      setNotice(`Updated icon for role "${role.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload role icon.');
    } finally {
      setBusy(false);
      if (roleIconInputRef.current) roleIconInputRef.current.value = '';
    }
  }

  async function handleClearRoleIcon(role: ServerRole) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/roles/${role.id}`, {
        method: 'PATCH',
        token,
        body: { iconId: null },
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove role icon.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadNewRoleIcon(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadCustomIcon(file, token);
      setNewRoleIconId(uploaded.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload role icon.');
    } finally {
      setBusy(false);
      if (newRoleIconInputRef.current) newRoleIconInputRef.current.value = '';
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ role: ServerRole }>(`/api/servers/${server.id}/roles`, {
        method: 'POST',
        token,
        body: {
          name: newRoleName,
          color: newRoleColor,
          iconId: newRoleIconId,
          permissions: DEFAULT_MEMBER_PERMISSIONS,
        },
      });
      setNewRoleName('');
      setNewRoleIconId(null);
      setSelectedRoleId(res.role.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create role.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePermission(role: ServerRole, key: keyof ServerPermissions) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/roles/${role.id}`, {
        method: 'PATCH',
        token,
        body: {
          permissions: {
            ...role.permissions,
            [key]: !role.permissions[key],
          },
        },
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role permission.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePersistRoleOrder(nextRoles: ServerRole[]) {
    const previous = orderedRoles;
    setOrderedRoles(nextRoles);
    setReorderingRoles(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}/roles/reorder`, {
        method: 'PUT',
        token,
        body: { roleIds: nextRoles.map((r) => r.id) },
      });
      setNotice('Role hierarchy updated — display color priority and moderation ranks synced.');
      onRefresh();
    } catch (err) {
      setOrderedRoles(previous);
      setError(err instanceof Error ? err.message : 'Unable to reorder roles.');
    } finally {
      setReorderingRoles(false);
    }
  }

  function handleMoveRoleByOffset(roleId: string, delta: -1 | 1) {
    if (reorderingRoles) return;
    const fromIdx = orderedRoles.findIndex((r) => r.id === roleId);
    if (fromIdx === -1) return;
    const toIdx = fromIdx + delta;
    if (toIdx < 0 || toIdx >= orderedRoles.length) return;
    if (!canManageRole(orderedRoles[fromIdx]) || !canManageRole(orderedRoles[toIdx])) return;
    const next = [...orderedRoles];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void handlePersistRoleOrder(next);
  }

  function handleDropRoleOn(targetRoleId: string) {
    const sourceId = draggingRoleId;
    setDraggingRoleId(null);
    setDragOverRoleId(null);
    if (!sourceId || sourceId === targetRoleId || reorderingRoles) return;
    const fromIdx = orderedRoles.findIndex((r) => r.id === sourceId);
    const toIdx = orderedRoles.findIndex((r) => r.id === targetRoleId);
    if (fromIdx === -1 || toIdx === -1) return;
    if (!canManageRole(orderedRoles[fromIdx]) || !canManageRole(orderedRoles[toIdx])) {
      setError('You can only reorder roles positioned strictly below your highest role.');
      return;
    }
    const next = [...orderedRoles];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void handlePersistRoleOrder(next);
  }

  async function handleDeleteRole(roleId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/roles/${roleId}`, {
        method: 'DELETE',
        token,
      });
      setSelectedRoleId(orderedRoles.find((r) => r.id !== roleId)?.id || null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete role.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadCustomReaction(e: React.FormEvent) {
    e.preventDefault();
    if (!reactionFile) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await uploadCustomReaction(
        reactionFile,
        reactionName,
        currentUser.globalRole === 'admin' && reactionScopeGlobal ? null : server.id,
        token
      );
      setReactionName('');
      setReactionFile(null);
      if (reactionFileInputRef.current) reactionFileInputRef.current.value = '';
      await onRefreshCustomReactions();
      setNotice(
        `Added :${created.name}: (${created.mediaKind}) — stored compressed at ${formatBytesClient(
          created.compressedSize
        )} (from ${formatBytesClient(created.originalSize)}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload custom reaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCustomReaction(reactionId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/custom-reactions/${reactionId}`, { method: 'DELETE', token });
      await onRefreshCustomReactions();
      setNotice('Custom reaction deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete custom reaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRoleDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRole || !editRoleName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}/roles/${selectedRole.id}`, {
        method: 'PATCH',
        token,
        body: {
          name: editRoleName.trim(),
          color: editRoleColor,
        },
      });
      onRefresh();
      setNotice(`Updated role "${editRoleName.trim()}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role name or color.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleMemberRole(member: ServerMember, targetRoleId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const currentIds = Array.from(
        new Set(
          [
            ...(member.roleId ? [member.roleId] : []),
            ...(member.extraRoles || []).map((r) => r.id),
          ].filter(Boolean)
        )
      );
      const hasRole = currentIds.includes(targetRoleId);
      const nextIds = hasRole
        ? currentIds.filter((id) => id !== targetRoleId)
        : [...currentIds, targetRoleId];

      await apiRequest(`/api/servers/${server.id}/members/${member.userId}/role`, {
        method: 'PATCH',
        token,
        body: { roleIds: nextIds },
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member roles.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTimeoutMember(userId: string, durationMinutes: number | null) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/members/${userId}/timeout`, {
        method: 'PATCH',
        token,
        body: { durationMinutes },
      });
      onRefresh();
      setNotice(durationMinutes ? `Member timed out for ${durationMinutes} min.` : 'Member timeout cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member timeout.');
    } finally {
      setBusy(false);
    }
  }

  async function handleKickMember(userId: string, displayName: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/members/${userId}`, {
        method: 'DELETE',
        token,
      });
      onRefresh();
      setNotice(`Removed ${displayName} from ${server.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to kick member.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmBanMember(e: React.FormEvent) {
    e.preventDefault();
    if (!banTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}/bans`, {
        method: 'POST',
        token,
        body: { userId: banTarget.userId, reason: banReason.trim() },
      });
      setNotice(`Banned ${banTarget.displayName} from ${server.name}.`);
      setBanTarget(null);
      setBanReason('');
      onRefresh();
      if (permissions.banMembers) {
        const res = await apiRequest<{ bans: ServerBanEntry[] }>(`/api/servers/${server.id}/bans`, { token });
        setBans(res.bans);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to ban member.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnbanUser(userId: string, displayName: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/servers/${server.id}/bans/${userId}`, {
        method: 'DELETE',
        token,
      });
      setBans((prev) => prev.filter((b) => b.userId !== userId));
      setNotice(`Unbanned ${displayName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unban user.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteServerPermanently(e: React.FormEvent) {
    e.preventDefault();
    if (deleteConfirmName.trim() !== server.name.trim()) {
      setError(`Type "${server.name}" exactly to confirm deletion.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}`, {
        method: 'DELETE',
        token,
      });
      onServerDeleted?.(server.id);
      onRefresh();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete server.');
    } finally {
      setBusy(false);
    }
  }

  function handleCopyInvite(copyRawCode = false) {
    const value = copyRawCode ? server.inviteCode : permanentInviteUrl;
    void copyTextToClipboard(value);
    if (copyRawCode) {
      setCopiedCode('__permanent_code__');
      setTimeout(() => setCopiedCode((prev) => (prev === '__permanent_code__' ? null : prev)), 1800);
    } else {
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    }
  }

  async function handleCreateScopedInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ invite: ServerInvite }>(`/api/servers/${server.id}/invites`, {
        method: 'POST',
        token,
        body: {
          expiresInMinutes: inviteExpiryMinutes === '' ? null : Number(inviteExpiryMinutes),
          maxUses: inviteMaxUses === '' ? null : Number(inviteMaxUses),
        },
      });
      setInvites((prev) => [res.invite, ...prev]);
      const fullLink = buildInviteUrl(res.invite.code, inviteBaseUrl);
      setNotice(`Created invite link ${fullLink}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invite link.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite(inviteId: string, code: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/servers/${server.id}/invites/${inviteId}`, {
        method: 'DELETE',
        token,
      });
      setInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
      setNotice(`Revoked invite ${code}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invite.');
    } finally {
      setBusy(false);
    }
  }

  function handleCopyScopedCode(code: string, copyRawCode = false) {
    const key = copyRawCode ? `${code}:code` : code;
    const value = copyRawCode ? code : buildInviteUrl(code, inviteBaseUrl);
    void copyTextToClipboard(value);
    setCopiedCode(key);
    setTimeout(() => setCopiedCode((prev) => (prev === key ? null : prev)), 1800);
  }

  const tabs: Array<{
    id: ServerSettingsTab;
    label: string;
    subtitle: string;
    Icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
    danger?: boolean;
  }> = [
    {
      id: 'profile',
      label: 'Overview',
      subtitle: 'Server identity, icon, and default message retention',
      Icon: Sliders,
      visible: permissions.manageServer,
    },
    {
      id: 'theme',
      label: 'Theme & Background',
      subtitle: 'Server-wide color palette and custom image, GIF, or looping video backdrop',
      Icon: Palette,
      visible: permissions.manageServer,
    },
    {
      id: 'retention',
      label: 'Auto-Delete',
      subtitle: 'Per-channel automatic message & file expiration rules',
      Icon: Clock,
      visible: permissions.manageChannels || permissions.manageServer,
    },
    {
      id: 'roles',
      label: 'Roles & Permissions',
      subtitle: 'Customize role names, colors, icons, and 31 Discord permissions',
      Icon: Shield,
      visible: true,
    },
    {
      id: 'bot',
      label: 'Server Bot',
      subtitle: 'Bot identity, reaction roles, auto-moderation, and custom commands',
      Icon: Bot,
      visible:
        permissions.manageBot ||
        permissions.manageServer ||
        permissions.manageRoles ||
        permissions.timeoutMembers,
    },
    {
      id: 'reactions',
      label: 'Custom Reactions',
      subtitle: 'Server-scoped and global images, GIFs, and video reactions',
      Icon: SmilePlus,
      visible: true,
    },
    {
      id: 'members',
      label: 'Members',
      subtitle: 'Assign multiple roles to members & bots, timeout, kick, or ban',
      Icon: Users,
      visible: true,
    },
    {
      id: 'bans',
      label: 'Bans',
      subtitle: 'Manage banned users blocked from re-joining this server',
      Icon: Ban,
      visible: permissions.banMembers,
    },
    {
      id: 'audit',
      label: 'Audit Log',
      subtitle: 'Recent moderation and configuration activity',
      Icon: History,
      visible: permissions.viewAuditLog,
    },
    {
      id: 'invite',
      label: 'Invites & Keys',
      subtitle: 'Permanent invite code and expirable limited-use links',
      Icon: Link2,
      visible: permissions.createInvites,
    },
    {
      id: 'danger',
      label: 'Delete Server',
      subtitle: 'Permanently delete this server and all channels inside it',
      Icon: Trash2,
      visible: canDeleteServer,
      danger: true,
    },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);
  const activeTabMeta = visibleTabs.find((t) => t.id === tab) || visibleTabs[0];

  const serverAndGlobalReactions = customReactions.filter(
    (r) => r.serverId === null || r.serverId === server.id
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="server-settings-title"
    >
      <div className="w-full max-w-5xl h-[88vh] max-h-[820px] flex flex-col sm:flex-row rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden">
        {/* Left Discord-Style Settings Rail */}
        <aside className="w-full sm:w-56 bg-[var(--rn-bg-sidebar)] border-b sm:border-b-0 sm:border-r border-[var(--rn-border)] flex flex-col shrink-0">
          <div className="px-4 py-3.5 border-b border-[var(--rn-border)] flex items-center gap-2.5 shrink-0">
            <CustomIconImg
              iconId={server.iconId}
              token={token}
              alt={server.name}
              fallbackText={server.iconText}
              className="w-8 h-8 rounded-lg text-[11px] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--rn-text-primary)] truncate">
                {server.name}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                Server Settings
              </p>
            </div>
          </div>

          <nav
            aria-label="Server settings sections"
            className="px-2.5 py-2 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto flex-1"
          >
            {visibleTabs
              .filter((t) => !t.danger)
              .map(({ id, label, Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTab(id);
                      setError(null);
                      setNotice(null);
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

            {canDeleteServer && (
              <div className="sm:mt-auto sm:pt-2 sm:border-t sm:border-[var(--rn-border)] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setTab('danger');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 text-left ${
                    tab === 'danger'
                      ? 'bg-[#DC2626]/20 text-[#FCA5A5]'
                      : 'text-[#EF4444] hover:bg-[#DC2626]/12'
                  }`}
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Delete Server</span>
                </button>
              </div>
            )}
          </nav>
        </aside>

        {/* Right Scrollable Settings Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--rn-border)] shrink-0">
            <div className="min-w-0">
              <h2
                id="server-settings-title"
                className="text-base font-semibold text-[var(--rn-text-primary)] truncate"
              >
                {activeTabMeta?.label || 'Server Settings'}
              </h2>
              {activeTabMeta?.subtitle && (
                <p className="text-xs text-[var(--rn-text-muted)] mt-0.5 truncate">
                  {activeTabMeta.subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close server settings"
              title="Close (Esc)"
              className="flex items-center justify-center w-8 h-8 rounded-full border border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto flex-1">
            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]"
              >
                {error}
              </div>
            )}
            {notice && (
              <div className="mb-4 p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#4ADE80] flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

          {/* SERVER PROFILE & ICON */}
          {tab === 'profile' && permissions.manageServer && (
            <form onSubmit={handleSaveServerProfile} className="space-y-4 max-w-xl">
              <div className="flex items-center justify-between gap-4 p-4 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                <div className="flex items-center gap-3.5">
                  <CustomIconImg
                    iconId={srvIconId}
                    token={token}
                    alt={srvName}
                    fallbackText={srvIconText || srvName.slice(0, 2).toUpperCase()}
                    className="w-14 h-14 rounded-xl text-base"
                  />
                  <div>
                    <p className="text-xs font-medium text-[var(--rn-text-primary)]">Custom Server Icon</p>
                    <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                      PNG, JPEG, WebP, or GIF stored gzipped on your NAS
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={srvIconInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    onChange={handleUploadServerIcon}
                    aria-label="Upload server icon"
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => srvIconInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Icon</span>
                  </button>
                  {srvIconId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setSrvIconId(null)}
                      aria-label="Remove server icon"
                      className="p-1.5 rounded-lg text-[#EF4444] hover:bg-[#DC2626]/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="edit-srv-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                    Server Name
                  </label>
                  <input
                    id="edit-srv-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={48}
                    value={srvName}
                    onChange={(e) => setSrvName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-srv-initials" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                    Fallback Text
                  </label>
                  <input
                    id="edit-srv-initials"
                    type="text"
                    maxLength={3}
                    value={srvIconText}
                    onChange={(e) => setSrvIconText(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm uppercase font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-srv-desc" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                  Description
                </label>
                <textarea
                  id="edit-srv-desc"
                  rows={2}
                  maxLength={180}
                  value={srvDesc}
                  onChange={(e) => setSrvDesc(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                />
              </div>

              <div>
                <label htmlFor="edit-srv-ttl" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                  Default Message Retention
                </label>
                <RetentionSelector
                  id="edit-srv-ttl"
                  value={srvAutoDeleteMinutes}
                  onChange={setSrvAutoDeleteMinutes}
                  allowInherit={true}
                  inheritLabel="Inherit global policy"
                  neverLabel="Keep forever (never delete)"
                />
                <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
                  Applies to all channels set to inherit. Configure individual channels in the Auto-Delete tab or each channel&apos;s Edit menu.
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                >
                  {busy ? 'Saving...' : 'Save Server Profile'}
                </button>
              </div>
            </form>
          )}

          {/* SERVER THEME & BACKGROUND */}
          {tab === 'theme' && permissions.manageServer && (
            <form onSubmit={handleSaveServerTheme} className="space-y-5 max-w-2xl">
              <label className="flex items-start justify-between gap-3 p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] cursor-pointer">
                <div className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-[var(--rn-text-primary)]">
                    <Palette className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                    <span>Enable Custom Server Theme</span>
                  </span>
                  <p className="text-xs text-[var(--rn-text-muted)] mt-1 leading-relaxed">
                    Apply a custom color scheme and/or background to everyone viewing{' '}
                    <span className="text-[var(--rn-text-primary)] font-medium">{server.name}</span>.
                    Members can opt out in their own Appearance settings at any time.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={themeEnabled}
                  onChange={(e) => setThemeEnabled(e.target.checked)}
                  aria-label="Enable custom server theme"
                  className="mt-1 rounded shrink-0 accent-[var(--rn-accent)]"
                />
              </label>

              {/* Server Background Upload */}
              <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--rn-text-primary)] flex items-center gap-2">
                      {getBackgroundMediaKind(serverBgMimeType) === 'video' ? (
                        <Film className="w-4 h-4 text-[var(--rn-accent)]" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-[var(--rn-accent)]" />
                      )}
                      <span>Server Background Wallpaper</span>
                    </h3>
                    <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                      PNG, JPG, WebP, animated GIF, or silent looping MP4 / WebM up to{' '}
                      {formatBytesClient(SERVER_BACKGROUND_MAX_BYTES)} stored on your NAS.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={srvBgInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm"
                      onChange={(e) => void handleUploadServerBackground(e)}
                      aria-label="Upload server background image, GIF, or looping video"
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingServerBg}
                      onClick={() => srvBgInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white whitespace-nowrap disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingServerBg
                          ? 'Uploading...'
                          : serverBgId
                            ? 'Replace Background'
                            : 'Upload Background'}
                      </span>
                    </button>
                    {serverBgId && (
                      <button
                        type="button"
                        disabled={uploadingServerBg}
                        onClick={() => void handleRemoveServerBackground()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#DC2626]/12 hover:bg-[#DC2626]/20 text-xs font-medium text-[#EF4444] whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>

                {serverBgPreviewUrl && (
                  <div className="relative h-36 w-full rounded-lg overflow-hidden border border-[var(--rn-border)]">
                    {getBackgroundMediaKind(serverBgMimeType) === 'video' ? (
                      <video
                        src={serverBgPreviewUrl}
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                        style={{
                          filter: serverBgBlur > 0 ? `blur(${serverBgBlur}px)` : undefined,
                          transform: serverBgBlur > 0 ? 'scale(1.06)' : undefined,
                        }}
                      />
                    ) : (
                      <img
                        src={serverBgPreviewUrl}
                        alt={`${server.name} background preview`}
                        className="w-full h-full object-cover"
                        style={{
                          filter: serverBgBlur > 0 ? `blur(${serverBgBlur}px)` : undefined,
                          transform: serverBgBlur > 0 ? 'scale(1.06)' : undefined,
                        }}
                      />
                    )}
                    <div
                      className="absolute inset-0 flex items-center justify-center p-4"
                      style={{
                        backgroundColor: (useServerColors ? serverColors.isLight : false)
                          ? `rgba(255, 255, 255, ${serverBgDim})`
                          : `rgba(5, 8, 14, ${serverBgDim})`,
                      }}
                    >
                      <div
                        className="px-3.5 py-2 rounded-lg border text-xs"
                        style={{
                          backgroundColor: useServerColors
                            ? `${serverColors.bgSurface}cc`
                            : 'rgba(20, 25, 34, 0.8)',
                          borderColor: useServerColors
                            ? serverColors.borderSubtle
                            : 'rgba(255,255,255,0.12)',
                          color: useServerColors ? serverColors.textPrimary : '#E6EDF3',
                        }}
                      >
                        <span className="font-semibold">#{server.channels[0]?.name || 'general'}</span>
                        <span className="opacity-75"> · Live server backdrop preview</span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor="srv-bg-dim" className="text-[var(--rn-text-secondary)]">
                        Backdrop Dim
                      </label>
                      <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                        {Math.round(serverBgDim * 100)}%
                      </span>
                    </div>
                    <input
                      id="srv-bg-dim"
                      type="range"
                      min={0}
                      max={90}
                      step={2}
                      value={Math.round(serverBgDim * 100)}
                      onChange={(e) => setServerBgDim(Number(e.target.value) / 100)}
                      className="w-full accent-[var(--rn-accent)]"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor="srv-bg-blur" className="text-[var(--rn-text-secondary)]">
                        Backdrop Blur
                      </label>
                      <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                        {serverBgBlur}px
                      </span>
                    </div>
                    <input
                      id="srv-bg-blur"
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={serverBgBlur}
                      onChange={(e) => setServerBgBlur(Number(e.target.value))}
                      className="w-full accent-[var(--rn-accent)]"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor="srv-panel-op" className="text-[var(--rn-text-secondary)]">
                        Panel Opacity
                      </label>
                      <span className="font-mono text-[11px] text-[var(--rn-text-primary)] tabular-nums">
                        {Math.round(serverPanelOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="srv-panel-op"
                      type="range"
                      min={40}
                      max={100}
                      step={2}
                      value={Math.round(serverPanelOpacity * 100)}
                      onChange={(e) => setServerPanelOpacity(Number(e.target.value) / 100)}
                      className="w-full accent-[var(--rn-accent)]"
                    />
                  </div>
                </div>
              </div>

              {/* Server Color Palette */}
              <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-4">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-[var(--rn-text-primary)]">
                      Customize Server Color Palette
                    </span>
                    <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                      Leave unchecked if you only want a server background over each member&apos;s own colors.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={useServerColors}
                    onChange={(e) => setUseServerColors(e.target.checked)}
                    aria-label="Customize server color palette"
                    className="rounded shrink-0 accent-[var(--rn-accent)]"
                  />
                </label>

                {useServerColors && (
                  <>
                    <div>
                      <p className="text-[11px] font-medium text-[var(--rn-text-secondary)] mb-2">
                        Quick-start from a preset
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {THEME_PRESETS.map((preset) => {
                          const isSelected =
                            serverColors.accent.toLowerCase() === preset.accent.toLowerCase() &&
                            serverColors.bgMain.toLowerCase() === preset.bgMain.toLowerCase();
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                setServerColors({
                                  bgMain: preset.bgMain,
                                  bgSidebar: preset.bgSidebar,
                                  bgRail: preset.bgRail,
                                  bgSurface: preset.bgSurface,
                                  bgElevated: preset.bgElevated,
                                  accent: preset.accent,
                                  accentHover: preset.accentHover,
                                  textPrimary: preset.textPrimary,
                                  textSecondary: preset.textSecondary,
                                  textMuted: preset.textMuted,
                                  borderSubtle: preset.borderSubtle,
                                  isLight: preset.isLight,
                                });
                                setThemeEnabled(true);
                              }}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] text-[var(--rn-text-primary)] transition-colors ${
                                isSelected
                                  ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 font-medium'
                                  : 'border-[var(--rn-border)] bg-[var(--rn-bg-surface)] hover:border-[var(--rn-accent)]'
                              }`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                                style={{ backgroundColor: preset.accent }}
                              />
                              <span>{preset.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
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
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)] cursor-pointer"
                        >
                          <span>{item.label}</span>
                          <input
                            type="color"
                            aria-label={`Server ${item.label} color`}
                            value={String(serverColors[item.key])}
                            onChange={(e) =>
                              setServerColors((prev) => ({
                                ...prev,
                                [item.key]: e.target.value,
                                ...(item.key === 'accent' ? { accentHover: e.target.value } : {}),
                              }))
                            }
                            className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                          />
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={busy || uploadingServerBg}
                  data-testid="save-server-theme-btn"
                  className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-60"
                >
                  {busy ? 'Saving...' : 'Save Server Theme'}
                </button>
              </div>
            </form>
          )}

          {/* PER-CHANNEL AUTO-DELETE TIMERS */}
          {tab === 'retention' && (permissions.manageChannels || permissions.manageServer) && (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                    <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                      Server Default Retention
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--rn-text-muted)] mt-1">
                    Used by channels set to &ldquo;Inherit server default&rdquo;. Any channel below can override this with its own deletion timer.
                  </p>
                </div>
                <div className="shrink-0">
                  {permissions.manageServer ? (
                    <RetentionSelector
                      ariaLabel={`Default auto-delete time for ${server.name}`}
                      value={srvAutoDeleteMinutes}
                      onChange={(next) => void handleUpdateServerDefaultRetention(next)}
                      allowInherit={true}
                      inheritLabel="Inherit global policy"
                      neverLabel="Keep forever (never delete)"
                      compact={true}
                      disabled={busy}
                    />
                  ) : (
                    <span className="inline-block px-3 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-secondary)]">
                      {server.autoDeleteMinutes === null
                        ? 'Inherit global policy'
                        : formatRetentionLong(server.autoDeleteMinutes)}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--rn-border)] flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--rn-text-secondary)]">
                      Per-Channel Auto-Delete Rules
                    </h3>
                    <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                      Choose a separate message deletion timer for each text and forum channel on {server.name}.
                    </p>
                  </div>
                </div>

                {(() => {
                  const retentionChannels = server.channels.filter((c) => c.type !== 'voice');
                  if (retentionChannels.length === 0) {
                    return (
                      <div className="p-6 text-center text-xs text-[var(--rn-text-muted)]">
                        No text or forum channels on this server yet.
                      </div>
                    );
                  }
                  const inheritLabel =
                    srvAutoDeleteMinutes !== null && srvAutoDeleteMinutes !== undefined
                      ? `Inherit server (${formatRetentionLong(srvAutoDeleteMinutes)})`
                      : 'Inherit server / global';

                  return (
                    <div className="divide-y divide-[var(--rn-border)]">
                      {retentionChannels.map((ch) => {
                        const effective = describeChannelEffectiveRetention(
                          ch.autoDeleteMinutes,
                          srvAutoDeleteMinutes
                        );
                        const isSavingThis = savingChannelRetentionId === ch.id;
                        return (
                          <div
                            key={ch.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--rn-hover)]/40"
                          >
                            <div className="min-w-0 flex items-center gap-2.5">
                              {ch.type === 'forum' ? (
                                <MessagesSquare className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
                              ) : (
                                <Hash className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium text-[var(--rn-text-primary)] truncate">
                                    {ch.name}
                                  </span>
                                  {ch.autoDeleteMinutes !== null && (
                                    <span
                                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                        ch.autoDeleteMinutes > 0
                                          ? 'bg-[#D97706]/15 text-[#F59E0B]'
                                          : 'bg-[#16A34A]/15 text-[#4ADE80]'
                                      }`}
                                    >
                                      Custom: {effective.shortLabel}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                                  Effective: {effective.longLabel}
                                </p>
                              </div>
                            </div>

                            <div className="shrink-0">
                              <RetentionSelector
                                ariaLabel={`Auto-delete time for channel ${ch.name}`}
                                value={ch.autoDeleteMinutes ?? null}
                                onChange={(next) => void handleUpdateChannelRetention(ch, next)}
                                allowInherit={true}
                                inheritLabel={inheritLabel}
                                compact={true}
                                disabled={!permissions.manageChannels || isSavingThis}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* ROLES, DRAG-AND-DROP HIERARCHY & 31 GRANULAR PERMISSIONS */}
          {tab === 'roles' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-4 space-y-4">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
                    Hierarchy (highest first)
                  </span>
                  {reorderingRoles && (
                    <span className="text-[11px] text-[var(--rn-accent)]">Saving...</span>
                  )}
                </div>
                {permissions.manageRoles && orderedRoles.length > 1 && (
                  <p className="text-[11px] leading-relaxed text-[var(--rn-text-muted)] px-1 -mt-2">
                    Drag roles or use arrows to reorder. Higher roles govern display color priority and who can moderate or assign lower roles.
                  </p>
                )}
                <div className="space-y-1" data-testid="role-hierarchy-list">
                  {orderedRoles.map((role, idx) => {
                    const manageable = canManageRole(role);
                    const canMoveUp =
                      manageable && idx > 0 && canManageRole(orderedRoles[idx - 1]);
                    const canMoveDown =
                      manageable &&
                      idx < orderedRoles.length - 1 &&
                      canManageRole(orderedRoles[idx + 1]);
                    const isDragging = draggingRoleId === role.id;
                    const isDragOver = dragOverRoleId === role.id && draggingRoleId !== role.id;
                    return (
                      <div
                        key={role.id}
                        draggable={manageable && !reorderingRoles}
                        onDragStart={(e) => {
                          if (!manageable) {
                            e.preventDefault();
                            return;
                          }
                          setDraggingRoleId(role.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', role.id);
                        }}
                        onDragOver={(e) => {
                          if (!draggingRoleId || !manageable) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverRoleId !== role.id) setDragOverRoleId(role.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverRoleId === role.id) setDragOverRoleId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropRoleOn(role.id);
                        }}
                        onDragEnd={() => {
                          setDraggingRoleId(null);
                          setDragOverRoleId(null);
                        }}
                        data-testid={`role-row-${role.id}`}
                        className={`group flex items-center gap-1 px-2 py-1.5 rounded-lg transition-all border ${
                          isDragOver
                            ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/10'
                            : selectedRoleId === role.id
                              ? 'border-[var(--rn-border)] bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                              : 'border-transparent text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                        } ${isDragging ? 'opacity-45' : ''}`}
                      >
                        {manageable ? (
                          <span
                            title="Drag to reorder role hierarchy"
                            className="p-0.5 text-[var(--rn-text-muted)] cursor-grab active:cursor-grabbing shrink-0"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <span
                            title="Higher than or equal to your highest role"
                            className="p-0.5 text-[var(--rn-text-muted)]/60 shrink-0"
                          >
                            <Lock className="w-3 h-3" />
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => setSelectedRoleId(role.id)}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left text-sm py-0.5"
                        >
                          {role.iconId ? (
                            <RoleIconInline
                              iconId={role.iconId}
                              token={token}
                              roleName={role.name}
                              roleColor={role.color}
                            />
                          ) : (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: role.color }}
                            />
                          )}
                          <span className="truncate">{role.name}</span>
                        </button>

                        {manageable && orderedRoles.length > 1 && (
                          <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              disabled={!canMoveUp || reorderingRoles}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveRoleByOffset(role.id, -1);
                              }}
                              aria-label={`Move ${role.name} up in hierarchy`}
                              title="Move role higher"
                              className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-bg-main)] disabled:opacity-25 disabled:pointer-events-none"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown || reorderingRoles}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveRoleByOffset(role.id, 1);
                              }}
                              aria-label={`Move ${role.name} down in hierarchy`}
                              title="Move role lower"
                              className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-bg-main)] disabled:opacity-25 disabled:pointer-events-none"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {permissions.manageRoles && (
                  <form
                    onSubmit={handleCreateRole}
                    className="pt-4 border-t border-[var(--rn-border)] space-y-3"
                  >
                    <p className="text-xs font-medium text-[var(--rn-text-secondary)]">Create custom role</p>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="e.g. Storage Engineer"
                      aria-label="New role name"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    />
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ROLE_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setNewRoleColor(c)}
                            aria-label={`Role color ${c}`}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded-full transition-transform ${
                              newRoleColor === c
                                ? 'ring-2 ring-offset-2 ring-offset-[var(--rn-bg-panel)] ring-[var(--rn-text-primary)] scale-105'
                                : 'opacity-85 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                      <input
                        ref={newRoleIconInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                        onChange={handleUploadNewRoleIcon}
                        aria-label="Upload icon for new role"
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => newRoleIconInputRef.current?.click()}
                        title="Upload custom role icon"
                        className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] text-[11px] font-medium text-[var(--rn-text-primary)] transition-colors"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[var(--rn-text-muted)]" />
                        <span>{newRoleIconId ? 'Role icon attached' : 'Attach role icon (optional)'}</span>
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Role</span>
                    </button>
                  </form>
                )}
              </div>

              <div className="md:col-span-8">
                {selectedRole ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--rn-border)]">
                      <div className="flex items-center gap-2.5">
                        {selectedRole.iconId ? (
                          <RoleIconInline
                            iconId={selectedRole.iconId}
                            token={token}
                            roleName={selectedRole.name}
                            roleColor={selectedRole.color}
                          />
                        ) : (
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: selectedRole.color }}
                          />
                        )}
                        <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          {selectedRole.name}
                        </h3>
                      </div>

                      {permissions.manageRoles && (
                        <div className="flex items-center gap-2">
                          <input
                            ref={roleIconInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                            onChange={(e) => handleUploadRoleIcon(selectedRole, e)}
                            aria-label={`Upload icon for role ${selectedRole.name}`}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => roleIconInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]"
                          >
                            <Upload className="w-3 h-3" />
                            <span>{selectedRole.iconId ? 'Change Icon' : 'Role Icon'}</span>
                          </button>
                          {selectedRole.iconId && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleClearRoleIcon(selectedRole)}
                              className="px-2 py-1.5 text-xs rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                            >
                              Clear Icon
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteRole(selectedRole.id)}
                            disabled={busy}
                            aria-label={`Delete role ${selectedRole.name}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#EF4444] hover:bg-[#DC2626]/15 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Editable Role Name & Color */}
                    {permissions.manageRoles && (
                      <form
                        onSubmit={handleSaveRoleDetails}
                        className="p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-7">
                            <label
                              htmlFor="edit-role-name"
                              className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                            >
                              Role name
                            </label>
                            <input
                              id="edit-role-name"
                              type="text"
                              required
                              minLength={2}
                              maxLength={32}
                              value={editRoleName}
                              onChange={(e) => setEditRoleName(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                            />
                          </div>
                          <div className="sm:col-span-5 flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2 text-[11px] font-medium text-[var(--rn-text-secondary)]">
                              <span>Color</span>
                              <input
                                type="color"
                                aria-label="Role color picker"
                                value={editRoleColor}
                                onChange={(e) => setEditRoleColor(e.target.value)}
                                className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                              />
                              <span className="font-mono text-[11px] text-[var(--rn-text-muted)] uppercase">
                                {editRoleColor}
                              </span>
                            </label>
                            <button
                              type="submit"
                              disabled={
                                busy ||
                                (editRoleName.trim() === selectedRole.name &&
                                  editRoleColor.toLowerCase() === selectedRole.color.toLowerCase())
                              }
                              className="px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white shrink-0"
                            >
                              Save
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {ROLE_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setEditRoleColor(c)}
                              aria-label={`Set role color ${c}`}
                              style={{ backgroundColor: c }}
                              className={`w-5 h-5 rounded-full transition-transform ${
                                editRoleColor.toLowerCase() === c.toLowerCase()
                                  ? 'ring-2 ring-offset-2 ring-offset-[var(--rn-bg-main)] ring-[var(--rn-text-primary)] scale-105'
                                  : ''
                              }`}
                            />
                          ))}
                        </div>
                      </form>
                    )}

                    {/* Permission Search Filter */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--rn-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={permQuery}
                        onChange={(e) => setPermQuery(e.target.value)}
                        placeholder="Search permissions (e.g. ban, voice, polls, threads)..."
                        aria-label="Filter permissions"
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                      />
                    </div>

                    <div className="space-y-5">
                      {PERMISSION_GROUPS.map((group) => {
                        const q = permQuery.trim().toLowerCase();
                        const filteredItems = q
                          ? group.items.filter(
                              (item) =>
                                item.label.toLowerCase().includes(q) ||
                                item.desc.toLowerCase().includes(q) ||
                                item.key.toLowerCase().includes(q)
                            )
                          : group.items;
                        if (filteredItems.length === 0) return null;
                        return (
                          <div key={group.title}>
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-2">
                              {group.title}
                            </h4>
                            <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)] px-3.5">
                              {filteredItems.map((perm) => {
                                const enabled = Boolean(selectedRole.permissions[perm.key]);
                                return (
                                  <div
                                    key={perm.key}
                                    className="py-2.5 flex items-center justify-between gap-4"
                                  >
                                    <div>
                                      <p
                                        className={`text-xs font-medium ${
                                          perm.danger
                                            ? 'text-[#F59E0B]'
                                            : 'text-[var(--rn-text-primary)]'
                                        }`}
                                      >
                                        {perm.label}
                                      </p>
                                      <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                                        {perm.desc}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={enabled}
                                      aria-label={`${perm.label} for ${selectedRole.name}`}
                                      disabled={!permissions.manageRoles || busy}
                                      onClick={() => handleTogglePermission(selectedRole, perm.key)}
                                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                        enabled ? 'bg-[var(--rn-accent)]' : 'bg-[var(--rn-bg-elevated)]'
                                      } ${!permissions.manageRoles ? 'opacity-50 cursor-not-allowed' : ''}`}
                                    >
                                      <span
                                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                          enabled ? 'translate-x-4.5' : 'translate-x-1'
                                        }`}
                                      />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-[var(--rn-text-muted)]">Select a role to customize permissions.</p>
                )}
              </div>
            </div>
          )}

          {/* SERVER BOT (Automation, Reaction Roles, Auto-Mod, Custom Commands) */}
          {tab === 'bot' && (
            <ServerBotPanel
              server={server}
              members={members}
              customReactions={customReactions}
              currentUser={currentUser}
              token={token}
              permissions={permissions}
              onRefresh={onRefresh}
            />
          )}

          {/* CUSTOM REACTIONS (Images, GIFs & Videos up to 100 MB, gzipped on NAS) */}
          {tab === 'reactions' && (
            <div className="space-y-6">
              {(permissions.manageCustomReactions || currentUser.globalRole === 'admin') && (
                <form
                  onSubmit={handleUploadCustomReaction}
                  className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-3.5"
                >
                  <div className="flex items-center gap-2">
                    <SmilePlus className="w-4 h-4 text-[var(--rn-accent)]" />
                    <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                      Upload Custom Reaction Icon
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--rn-text-muted)]">
                    Supports images (PNG, JPG, WebP, AVIF), animated GIFs, and videos (MP4, WebM, MOV, OGG) up to{' '}
                    <span className="font-mono text-[var(--rn-text-primary)]">100 MB</span>. Files are
                    automatically gzip-compressed on your NAS dataset to save disk space.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label htmlFor="cr-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1">
                        Shortcode name
                      </label>
                      <input
                        id="cr-name"
                        type="text"
                        value={reactionName}
                        onChange={(e) => setReactionName(e.target.value)}
                        placeholder="e.g. zfs_party"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label htmlFor="cr-file" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1">
                        Media file (max 100 MB)
                      </label>
                      <input
                        ref={reactionFileInputRef}
                        id="cr-file"
                        type="file"
                        required
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,video/ogg"
                        onChange={(e) => setReactionFile(e.target.files?.[0] || null)}
                        className="w-full text-xs text-[var(--rn-text-secondary)] file:mr-2.5 file:px-3 file:py-1.5 file:rounded-md file:border-0 file:bg-[var(--rn-bg-elevated)] file:text-[var(--rn-text-primary)] file:text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={busy || !reactionFile}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{busy ? 'Compressing...' : 'Upload'}</span>
                      </button>
                    </div>
                  </div>

                  {currentUser.globalRole === 'admin' && (
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--rn-text-muted)]">
                      <input
                        type="checkbox"
                        checked={reactionScopeGlobal}
                        onChange={(e) => setReactionScopeGlobal(e.target.checked)}
                        className="rounded"
                      />
                      <span>Make available globally across all servers & private DMs</span>
                    </label>
                  )}
                </form>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-3">
                  Available Custom Reactions ({serverAndGlobalReactions.length})
                </h3>
                {serverAndGlobalReactions.length === 0 ? (
                  <p className="text-xs text-[var(--rn-text-muted)]">
                    No custom reaction icons uploaded yet. Add an image, GIF, or video clip above.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {serverAndGlobalReactions.map((r) => {
                      const canRemove =
                        currentUser.globalRole === 'admin' ||
                        r.uploaderId === currentUser.id ||
                        (r.serverId === server.id && permissions.manageCustomReactions);
                      return (
                        <div
                          key={r.id}
                          className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <CustomReactionMedia reaction={r} token={token} sizeClass="w-10 h-10" />
                            <div className="min-w-0">
                              <p className="text-xs font-mono font-medium text-[var(--rn-text-primary)] truncate">
                                :{r.name}:
                              </p>
                              <p className="text-[11px] text-[var(--rn-text-muted)] font-mono tabular-nums">
                                {r.mediaKind.toUpperCase()} · {formatBytesClient(r.compressedSize)} gz
                              </p>
                            </div>
                          </div>
                          {canRemove && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteCustomReaction(r.id)}
                              aria-label={`Delete custom reaction ${r.name}`}
                              className="p-1.5 rounded-md text-[#EF4444] hover:bg-[#DC2626]/15 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MEMBERS (Multi-role assignment for humans & bot, Timeout, Kick, Ban) */}
          {tab === 'members' && (
            <div className="space-y-4">
              {banTarget && (
                <form
                  onSubmit={handleConfirmBanMember}
                  className="p-4 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/35 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#FCA5A5] flex items-center gap-1.5">
                      <Ban className="w-3.5 h-3.5" />
                      <span>Ban {banTarget.displayName} from {server.name}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setBanTarget(null);
                        setBanReason('');
                      }}
                      className="text-xs text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder="Optional ban reason (logged in Bans & Audit Log)"
                      className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[#EF4444]"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-3.5 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-medium text-white"
                    >
                      {busy ? 'Banning...' : 'Confirm Ban'}
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-[var(--rn-border)] rounded-xl border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                {members.map((member) => {
                  const isSelf = member.userId === currentUser.id;
                  const isOwner = member.userId === server.ownerId;
                  const isTimedOut = Boolean(member.timedOutUntil && member.timedOutUntil > Date.now());
                  const heldRoleIds = new Set(
                    [
                      ...(member.roleId ? [member.roleId] : []),
                      ...(member.extraRoles || []).map((r) => r.id),
                    ].filter(Boolean)
                  );
                  return (
                    <div key={member.userId} className="p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CustomIconImg
                            iconId={member.iconId}
                            token={token}
                            alt={member.displayName}
                            fallbackText={member.displayName.slice(0, 2).toUpperCase()}
                            fallbackIcon={member.isBot ? <Bot className="w-4 h-4" /> : undefined}
                            fallbackBg={member.avatarColor}
                            className="w-8 h-8 rounded-full text-xs"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--rn-text-primary)] truncate flex items-center gap-1.5">
                              <span className="truncate">{member.displayName}</span>
                              {member.isBot && <BotTag />}
                              <span className="text-xs font-normal text-[var(--rn-text-muted)]">
                                @{member.username}
                              </span>
                            </p>
                            <p className="text-[11px] text-[var(--rn-text-muted)]">
                              {member.isBot
                                ? member.customStatus || 'Server Bot'
                                : isOwner
                                  ? 'Server Owner'
                                  : member.globalRole === 'admin'
                                    ? 'Global Admin'
                                    : heldRoleIds.size > 0
                                      ? `${heldRoleIds.size} role${heldRoleIds.size === 1 ? '' : 's'} assigned`
                                      : 'Default Member'}
                              {isTimedOut ? ' · Timed out' : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {member.isBot ? (
                            (permissions.manageBot ||
                              permissions.manageServer ||
                              permissions.manageRoles ||
                              permissions.timeoutMembers) && (
                              <button
                                type="button"
                                onClick={() => setTab('bot')}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                              >
                                <Bot className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                                <span>Bot Settings</span>
                              </button>
                            )
                          ) : (
                            <>
                              {permissions.timeoutMembers &&
                                !isSelf &&
                                !isOwner &&
                                member.globalRole !== 'admin' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleTimeoutMember(member.userId, isTimedOut ? null : 10)}
                                    title={isTimedOut ? 'Clear timeout' : 'Timeout member for 10 minutes'}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs text-[var(--rn-text-primary)]"
                                  >
                                    <Clock className="w-3.5 h-3.5 text-[#D97706]" />
                                    <span>{isTimedOut ? 'Unmute' : '10m'}</span>
                                  </button>
                                )}

                              {permissions.kickMembers &&
                                !isSelf &&
                                !isOwner &&
                                member.globalRole !== 'admin' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleKickMember(member.userId, member.displayName)}
                                    aria-label={`Kick ${member.displayName}`}
                                    title="Kick member"
                                    className="p-1.5 rounded-lg text-[#F59E0B] hover:bg-[#D97706]/15"
                                  >
                                    <UserX className="w-3.5 h-3.5" />
                                  </button>
                                )}

                              {permissions.banMembers &&
                                !isSelf &&
                                !isOwner &&
                                member.globalRole !== 'admin' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setBanTarget({
                                        userId: member.userId,
                                        displayName: member.displayName,
                                      });
                                      setBanReason('');
                                    }}
                                    aria-label={`Ban ${member.displayName}`}
                                    title="Ban member"
                                    className="p-1.5 rounded-lg text-[#EF4444] hover:bg-[#DC2626]/15"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Multi-role toggle chips (works for all members AND the Server Bot) */}
                      {server.roles.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-11">
                          {server.roles.map((role) => {
                            const active = heldRoleIds.has(role.id);
                            return (
                              <button
                                key={role.id}
                                type="button"
                                disabled={!permissions.manageRoles || busy}
                                onClick={() => void handleToggleMemberRole(member, role.id)}
                                aria-pressed={active}
                                aria-label={`Toggle role ${role.name} for ${member.displayName}`}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                                  active
                                    ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] border-[var(--rn-accent)]/70'
                                    : 'bg-transparent text-[var(--rn-text-muted)] border-[var(--rn-border)] hover:text-[var(--rn-text-primary)] hover:border-[var(--rn-text-muted)]'
                                } ${!permissions.manageRoles ? 'opacity-60 cursor-default' : ''}`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: role.color }}
                                />
                                <span>{role.name}</span>
                                {active && <Check className="w-3 h-3 text-[var(--rn-accent)]" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SERVER BANS */}
          {tab === 'bans' && permissions.banMembers && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-[var(--rn-text-muted)]">
                <Ban className="w-4 h-4 text-[#EF4444]" />
                <span>Banned users are blocked from re-joining {server.name} even with an invite code.</span>
              </div>
              {bans.length === 0 ? (
                <div className="p-6 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-center text-xs text-[var(--rn-text-muted)]">
                  No users are currently banned from this server.
                </div>
              ) : (
                <div className="divide-y divide-[var(--rn-border)] rounded-xl border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                  {bans.map((ban) => (
                    <div
                      key={ban.userId}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--rn-text-primary)]">
                          {ban.displayName}{' '}
                          <span className="font-normal text-[var(--rn-text-muted)]">
                            @{ban.username}
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                          {ban.reason ? `Reason: ${ban.reason} · ` : ''}
                          Banned by {ban.bannedByName} on {new Date(ban.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUnbanUser(ban.userId, ban.displayName)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] shrink-0"
                      >
                        Unban
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SERVER AUDIT LOG */}
          {tab === 'audit' && permissions.viewAuditLog && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-[var(--rn-text-muted)]">
                <History className="w-4 h-4 text-[var(--rn-accent)]" />
                <span>Recent moderation and server configuration events</span>
              </div>
              {auditLogs.length === 0 ? (
                <p className="text-xs text-[var(--rn-text-muted)] py-4">No audit events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--rn-text-primary)]">
                          {log.actorDisplayName}
                        </span>{' '}
                        <span className="text-[var(--rn-text-secondary)]">{log.details}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--rn-text-muted)] tabular-nums shrink-0">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* INVITE & KEYS */}
          {tab === 'invite' && permissions.createInvites && (
            <div className="space-y-6">
              <div>
                <p className="text-xs font-medium text-[var(--rn-text-secondary)]">
                  Permanent Server Invite Link
                </p>
                <p className="text-xs text-[var(--rn-text-muted)] mt-1">
                  Share this direct link or create expirable, limited-use links below so members can
                  join and unwrap the AES-256-GCM channel key locally in their browser.
                </p>
                <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <code
                    data-testid="permanent-invite-url"
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] font-mono text-xs sm:text-sm text-[var(--rn-text-primary)] truncate"
                    title={permanentInviteUrl}
                  >
                    {permanentInviteUrl}
                  </code>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyInvite(false)}
                      data-testid="copy-permanent-invite-link"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                    >
                      {copiedInvite ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedInvite ? 'Copied Link' : 'Copy Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyInvite(true)}
                      aria-label="Copy permanent invite code"
                      className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-mono text-[var(--rn-text-secondary)]"
                      title="Copy raw invite code only"
                    >
                      {copiedCode === '__permanent_code__' ? (
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode === '__permanent_code__' ? 'Copied' : server.inviteCode}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Expirable & Limited-Use Invite Generator */}
              <form
                onSubmit={handleCreateScopedInvite}
                className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-3.5"
              >
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[var(--rn-accent)]" />
                  <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                    Create Expirable / Limited-Use Invite
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label
                      htmlFor="invite-expiry"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                    >
                      Expires after
                    </label>
                    <select
                      id="invite-expiry"
                      value={inviteExpiryMinutes}
                      onChange={(e) => setInviteExpiryMinutes(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    >
                      <option value="30">30 minutes</option>
                      <option value="360">6 hours</option>
                      <option value="1440">24 hours</option>
                      <option value="10080">7 days</option>
                      <option value="">Never</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="invite-max-uses"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                    >
                      Max uses
                    </label>
                    <select
                      id="invite-max-uses"
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                    >
                      <option value="1">1 use</option>
                      <option value="5">5 uses</option>
                      <option value="10">10 uses</option>
                      <option value="25">25 uses</option>
                      <option value="">Unlimited</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Generate Invite</span>
                  </button>
                </div>
              </form>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-2.5">
                  Active Invite Links ({invites.length})
                </h3>
                {invites.length === 0 ? (
                  <p className="text-xs text-[var(--rn-text-muted)]">
                    No temporary or limited-use invites yet. Generate one above to share scoped
                    access.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                    {invites.map((inv) => {
                      const expired = Boolean(inv.expiresAt && inv.expiresAt <= Date.now());
                      const maxed = Boolean(inv.maxUses !== null && inv.uses >= inv.maxUses);
                      const inviteUrl = buildInviteUrl(inv.code, inviteBaseUrl);
                      return (
                        <div
                          key={inv.id}
                          data-testid={`invite-row-${inv.code}`}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 text-xs"
                        >
                          <div className="min-w-0 flex-1 w-full sm:w-auto">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <code
                                className="font-mono font-semibold text-[var(--rn-text-primary)] truncate max-w-full"
                                title={inviteUrl}
                              >
                                {inviteUrl}
                              </code>
                              {(expired || maxed) && (
                                <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/15 text-[#FCA5A5] text-[10px] font-medium shrink-0">
                                  {expired ? 'Expired' : 'Maxed'}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5 font-mono tabular-nums">
                              Code: {inv.code} · Uses: {inv.uses} / {inv.maxUses ?? '∞'} ·{' '}
                              {inv.expiresAt
                                ? `Expires ${new Date(inv.expiresAt).toLocaleString()}`
                                : 'No expiration'}{' '}
                              · by {inv.createdByName}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyScopedCode(inv.code, false)}
                              aria-label={`Copy invite link ${inv.code}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] text-xs text-[var(--rn-text-primary)]"
                            >
                              {copiedCode === inv.code ? (
                                <Check className="w-3 h-3 text-[#16A34A]" />
                              ) : (
                                <Link2 className="w-3 h-3" />
                              )}
                              <span>{copiedCode === inv.code ? 'Copied' : 'Copy Link'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyScopedCode(inv.code, true)}
                              aria-label={`Copy invite code ${inv.code}`}
                              title="Copy raw invite code only"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)]"
                            >
                              {copiedCode === `${inv.code}:code` ? (
                                <Check className="w-3 h-3 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevokeInvite(inv.id, inv.code)}
                              aria-label={`Revoke invite ${inv.code}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[#EF4444] hover:bg-[#DC2626]/15 text-xs"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* DELETE SERVER (DANGER ZONE) */}
          {tab === 'danger' && canDeleteServer && (
            <form
              onSubmit={handleDeleteServerPermanently}
              className="max-w-lg p-5 rounded-xl bg-[#DC2626]/8 border border-[#DC2626]/35 space-y-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#FCA5A5]">
                    Delete &ldquo;{server.name}&rdquo; Permanently
                  </h3>
                  <p className="mt-1 text-xs text-[var(--rn-text-secondary)] leading-relaxed">
                    This permanently deletes the server, all of its categories, text/forum/voice
                    channels, encrypted messages, polls, roles, bot settings, and unreferenced
                    attachments stored on disk. This action cannot be undone.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="delete-server-confirm"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                >
                  Type <span className="font-mono text-[var(--rn-text-primary)]">{server.name}</span> to confirm
                </label>
                <input
                  id="delete-server-confirm"
                  type="text"
                  required
                  value={deleteConfirmName}
                  onChange={(e) => setDeleteConfirmName(e.target.value)}
                  placeholder={server.name}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[#EF4444]"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy || deleteConfirmName.trim() !== server.name.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-xs font-medium text-white"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{busy ? 'Deleting Server...' : 'Delete Server Permanently'}</span>
                </button>
              </div>
            </form>
          )}
          </div>
        </div>
      </div>

      {pendingSrvIconFile && (
        <AvatarCropModal
          file={pendingSrvIconFile}
          shape="rounded"
          title="Adjust Server Icon"
          onCancel={() => setPendingSrvIconFile(null)}
          onConfirm={handleConfirmServerIconCrop}
        />
      )}
    </div>
  );
}
