import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Lock,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  type BotAutoModAction,
  type BotAutoModConfig,
  type BotCustomCommand,
  type BotWarningEntry,
  type CustomReaction,
  type ReactionRoleMode,
  type ReactionRolePanel,
  type ServerBotConfig,
  type ServerMember,
  type ServerPermissions,
  type ServerSummary,
  type UserProfile,
} from '../shared/types';
import {
  DEFAULT_BOT_AUTOMOD,
  LOCKABLE_BUILTIN_COMMANDS,
  VALID_BOT_PREFIXES,
  normalizeBlockedWords,
} from '../shared/botEngine';
import { apiRequest, uploadCustomIcon } from '../client/api';
import { BotTag, CustomIconImg, CustomReactionMedia } from './MediaAsset';
import { AvatarCropModal } from './AvatarCropModal';

interface ServerBotPanelProps {
  server: ServerSummary;
  members: ServerMember[];
  customReactions: CustomReaction[];
  currentUser: UserProfile;
  token: string;
  permissions: ServerPermissions;
  onRefresh: () => void;
}

type BotSubTab = 'overview' | 'reaction-roles' | 'moderation' | 'commands';

interface DraftReactionMapping {
  id: string;
  emoji: string;
  roleId: string;
  label: string;
}

const BOT_AVATAR_COLORS = ['#22A7E0', '#10B981', '#F59E0B', '#A855F7', '#EC4899', '#64748B'];
const QUICK_EMOJIS = ['🎮', '💻', '🎵', '📢', '🎨', '⭐', '🔥', '📚', '🎬', '🛠️'];

function isAdminOnlyRole(perms: ServerSummary['roles'][number]['permissions']): boolean {
  return Boolean(perms.administrator);
}

function BotSwitch({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[var(--rn-accent)]' : 'bg-[var(--rn-bg-elevated)] border border-[var(--rn-border)]'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function ServerBotPanel({
  server,
  members,
  customReactions,
  currentUser,
  token,
  permissions,
  onRefresh,
}: ServerBotPanelProps) {
  const [subTab, setSubTab] = useState<BotSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [bot, setBot] = useState<ServerBotConfig | null>(null);
  const [panels, setPanels] = useState<ReactionRolePanel[]>([]);
  const [warnings, setWarnings] = useState<BotWarningEntry[]>([]);

  // Overview form state
  const [enabled, setEnabled] = useState(false);
  const [botName, setBotName] = useState('RelayBot');
  const [avatarColor, setAvatarColor] = useState('#22A7E0');
  const [iconId, setIconId] = useState<string | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const [prefix, setPrefix] = useState('!');
  const [welcomeEnabled, setWelcomeEnabled] = useState(false);
  const [welcomeChannelId, setWelcomeChannelId] = useState<string>('');
  const [welcomeMessage, setWelcomeMessage] = useState(
    'Welcome {user} to **{server}**! You are member #{memberCount}.'
  );
  const [autoRoleId, setAutoRoleId] = useState<string>('');
  const [modLogChannelId, setModLogChannelId] = useState<string>('');

  // Auto-Mod state
  const [autoMod, setAutoMod] = useState<BotAutoModConfig>({ ...DEFAULT_BOT_AUTOMOD });
  const [blockedWordsText, setBlockedWordsText] = useState('');

  // Custom commands & role-lock state
  const [customCommands, setCustomCommands] = useState<BotCustomCommand[]>([]);
  const [commandRoleLocks, setCommandRoleLocks] = useState<Record<string, string[]>>({});
  const [newCmdTrigger, setNewCmdTrigger] = useState('');
  const [newCmdDesc, setNewCmdDesc] = useState('');
  const [newCmdRoleIds, setNewCmdRoleIds] = useState<string[]>([]);
  const [newCmdResponse, setNewCmdResponse] = useState('');

  // Reaction role publisher state
  const textChannels = useMemo(
    () => server.channels.filter((c) => c.type === 'text'),
    [server.channels]
  );
  const canGrantAdminRoles =
    currentUser.globalRole === 'admin' ||
    server.ownerId === currentUser.id ||
    Boolean(permissions.administrator);
  const assignableRoles = useMemo(
    () =>
      canGrantAdminRoles
        ? server.roles
        : server.roles.filter((r) => !isAdminOnlyRole(r.permissions)),
    [server.roles, canGrantAdminRoles]
  );
  const roleById = useMemo(
    () => new Map(server.roles.map((r) => [r.id, r])),
    [server.roles]
  );
  const serverReactions = useMemo(
    () => customReactions.filter((r) => r.serverId === null || r.serverId === server.id),
    [customReactions, server.id]
  );

  const [rrChannelId, setRrChannelId] = useState<string>(textChannels[0]?.id || '');
  const [rrTitle, setRrTitle] = useState('Choose Your Roles');
  const [rrDescription, setRrDescription] = useState(
    'React with an emoji below to assign or remove your server roles.'
  );
  const [rrMode, setRrMode] = useState<ReactionRoleMode>('multiple');
  const [rrMappings, setRrMappings] = useState<DraftReactionMapping[]>([
    {
      id: 'map_1',
      emoji: '🎮',
      roleId: '',
      label: '',
    },
  ]);

  // Manual warning state
  const warnableMembers = useMemo(
    () =>
      members.filter(
        (m) => !m.isBot && m.userId !== server.ownerId && m.globalRole !== 'admin' && m.userId !== currentUser.id
      ),
    [members, server.ownerId, currentUser.id]
  );
  const [warnUserId, setWarnUserId] = useState<string>('');
  const [warnReason, setWarnReason] = useState('');

  const canConfigureBot = permissions.manageBot || permissions.manageServer || permissions.manageRoles;
  const canModerate = permissions.timeoutMembers || permissions.kickMembers || permissions.manageServer;

  const hydrateFromBot = useCallback((cfg: ServerBotConfig) => {
    setBot(cfg);
    setEnabled(cfg.enabled);
    setBotName(cfg.name);
    setAvatarColor(cfg.avatarColor);
    setIconId(cfg.iconId || null);
    setPrefix(cfg.prefix);
    setWelcomeEnabled(cfg.welcomeEnabled);
    setWelcomeChannelId(cfg.welcomeChannelId || '');
    setWelcomeMessage(cfg.welcomeMessage);
    setAutoRoleId(cfg.autoRoleId || '');
    setModLogChannelId(cfg.modLogChannelId || '');
    setAutoMod(cfg.autoMod);
    setBlockedWordsText(cfg.autoMod.blockedWords.join(', '));
    setCustomCommands(cfg.customCommands);
    setCommandRoleLocks(cfg.commandRoleLocks || {});
  }, []);

  const fetchBotState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        bot: ServerBotConfig;
        reactionRoles: ReactionRolePanel[];
        warnings: BotWarningEntry[];
      }>(`/api/servers/${server.id}/bot`, { token });
      hydrateFromBot(res.bot);
      setPanels(res.reactionRoles || []);
      setWarnings(res.warnings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load server bot configuration.');
    } finally {
      setLoading(false);
    }
  }, [server.id, token, hydrateFromBot]);

  useEffect(() => {
    void fetchBotState();
  }, [fetchBotState]);

  useEffect(() => {
    if (!rrChannelId && textChannels[0]) {
      setRrChannelId(textChannels[0].id);
    }
  }, [rrChannelId, textChannels]);

  useEffect(() => {
    if (assignableRoles.length > 0) {
      setRrMappings((prev) =>
        prev.map((m) => (m.roleId ? m : { ...m, roleId: assignableRoles[0].id }))
      );
    }
  }, [assignableRoles]);

  useEffect(() => {
    if (!warnUserId && warnableMembers[0]) {
      setWarnUserId(warnableMembers[0].userId);
    }
  }, [warnUserId, warnableMembers]);

  async function saveBotPatch(patch: Record<string, unknown>, successText: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ bot: ServerBotConfig }>(`/api/servers/${server.id}/bot`, {
        method: 'PATCH',
        token,
        body: patch,
      });
      hydrateFromBot(res.bot);
      setNotice(successText);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update bot settings.');
    } finally {
      setSaving(false);
    }
  }

  function handleIconSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setNotice(null);
    setPendingCropFile(file);
    if (iconInputRef.current) iconInputRef.current.value = '';
  }

  async function handleConfirmIconCrop(croppedFile: File) {
    setUploadingIcon(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadCustomIcon(croppedFile, token);
      const res = await apiRequest<{ bot: ServerBotConfig }>(`/api/servers/${server.id}/bot`, {
        method: 'PATCH',
        token,
        body: { iconId: uploaded.id },
      });
      hydrateFromBot(res.bot);
      setPendingCropFile(null);
      setNotice('Bot icon updated.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload bot icon.');
      throw err;
    } finally {
      setUploadingIcon(false);
    }
  }

  async function handleRemoveIcon() {
    await saveBotPatch({ iconId: null }, 'Custom bot icon removed.');
  }

  async function handleSaveOverview(e: React.FormEvent) {
    e.preventDefault();
    await saveBotPatch(
      {
        enabled,
        name: botName.trim() || 'RelayBot',
        avatarColor,
        iconId,
        prefix,
        welcomeEnabled,
        welcomeChannelId: welcomeChannelId || null,
        welcomeMessage,
        autoRoleId: autoRoleId || null,
        modLogChannelId: modLogChannelId || null,
      },
      'Server bot settings saved.'
    );
  }

  async function handleSaveAutoMod(e: React.FormEvent) {
    e.preventDefault();
    const nextAutoMod: BotAutoModConfig = {
      ...autoMod,
      blockedWords: normalizeBlockedWords(blockedWordsText),
    };
    await saveBotPatch(
      {
        enabled: enabled || nextAutoMod.enabled,
        autoMod: nextAutoMod,
        modLogChannelId: modLogChannelId || null,
      },
      'Auto-moderation rules saved.'
    );
  }

  async function handleAddCustomCommand(e: React.FormEvent) {
    e.preventDefault();
    const cleanTrigger = newCmdTrigger
      .trim()
      .toLowerCase()
      .replace(/^[^a-z0-9]+/, '')
      .replace(/[^a-z0-9_-]+/g, '');
    if (!cleanTrigger || !newCmdResponse.trim()) {
      setError('Enter both a command trigger (e.g. rules) and a response.');
      return;
    }
    const nextList: BotCustomCommand[] = [
      ...customCommands.filter((c) => c.trigger !== cleanTrigger),
      {
        id: `cmd_${cleanTrigger}_${Date.now().toString(36)}`,
        trigger: cleanTrigger,
        description: newCmdDesc.trim(),
        response: newCmdResponse.trim(),
        requiredRoleIds: newCmdRoleIds.length > 0 ? newCmdRoleIds : undefined,
      },
    ];
    await saveBotPatch(
      {
        enabled: true,
        customCommands: nextList,
      },
      `Saved custom command ${prefix}${cleanTrigger}.`
    );
    setNewCmdTrigger('');
    setNewCmdDesc('');
    setNewCmdRoleIds([]);
    setNewCmdResponse('');
  }

  async function handleRemoveCustomCommand(trigger: string) {
    const nextList = customCommands.filter((c) => c.trigger !== trigger);
    await saveBotPatch({ customCommands: nextList }, `Removed ${prefix}${trigger}.`);
  }

  async function handleToggleBuiltinRoleLock(cmdName: string, roleId: string) {
    const current = (commandRoleLocks[cmdName] || []).filter((id) => roleById.has(id));
    const nextIds = current.includes(roleId)
      ? current.filter((id) => id !== roleId)
      : [...current, roleId];
    const nextLocks: Record<string, string[]> = { ...commandRoleLocks };
    if (nextIds.length > 0) {
      nextLocks[cmdName] = nextIds;
    } else {
      delete nextLocks[cmdName];
    }
    await saveBotPatch(
      { commandRoleLocks: nextLocks },
      nextIds.length > 0
        ? `Updated allowed roles for ${prefix}${cmdName} (${nextIds.length} role${nextIds.length === 1 ? '' : 's'}).`
        : `Removed role lock on ${prefix}${cmdName}.`
    );
  }

  async function handleClearBuiltinRoleLock(cmdName: string) {
    const nextLocks: Record<string, string[]> = { ...commandRoleLocks };
    delete nextLocks[cmdName];
    await saveBotPatch({ commandRoleLocks: nextLocks }, `Removed role lock on ${prefix}${cmdName}.`);
  }

  async function handleToggleCustomCmdRoleLock(trigger: string, roleId: string) {
    let nextCount = 0;
    const nextList = customCommands.map((cmd) => {
      if (cmd.trigger !== trigger) return cmd;
      const current = (cmd.requiredRoleIds || []).filter((id) => roleById.has(id));
      const nextIds = current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId];
      nextCount = nextIds.length;
      return {
        ...cmd,
        requiredRoleIds: nextIds.length > 0 ? nextIds : undefined,
      };
    });
    await saveBotPatch(
      { customCommands: nextList },
      nextCount > 0
        ? `Updated allowed roles for ${prefix}${trigger} (${nextCount} role${nextCount === 1 ? '' : 's'}).`
        : `Removed role lock on ${prefix}${trigger}.`
    );
  }

  function handleAddMappingRow() {
    if (rrMappings.length >= 12) return;
    const used = new Set(rrMappings.map((m) => m.emoji));
    const nextEmoji = QUICK_EMOJIS.find((e) => !used.has(e)) || '✨';
    setRrMappings((prev) => [
      ...prev,
      {
        id: `map_${Date.now().toString(36)}_${prev.length}`,
        emoji: nextEmoji,
        roleId: assignableRoles[0]?.id || '',
        label: '',
      },
    ]);
  }

  async function handlePublishReactionPanel(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const validItems = rrMappings
        .filter((m) => m.emoji.trim() && m.roleId)
        .map((m) => ({
          emoji: m.emoji.trim(),
          roleId: m.roleId,
          label: m.label.trim(),
        }));
      if (validItems.length === 0) {
        setError('Add at least one emoji-to-role mapping before publishing.');
        setSaving(false);
        return;
      }

      const res = await apiRequest<{
        panel: ReactionRolePanel;
        panels: ReactionRolePanel[];
        bot: ServerBotConfig;
      }>(`/api/servers/${server.id}/bot/reaction-roles`, {
        method: 'POST',
        token,
        body: {
          channelId: rrChannelId,
          title: rrTitle,
          description: rrDescription,
          mode: rrMode,
          items: validItems,
        },
      });
      setPanels(res.panels || []);
      if (res.bot) hydrateFromBot(res.bot);
      setNotice(`Published reaction role panel "${rrTitle}" with pre-seeded reactions.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish reaction role panel.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePanel(panelId: string, deleteMessage: boolean) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ panels: ReactionRolePanel[] }>(
        `/api/servers/${server.id}/bot/reaction-roles/${panelId}${deleteMessage ? '?deleteMessage=1' : ''}`,
        { method: 'DELETE', token }
      );
      setPanels(res.panels || []);
      setNotice(
        deleteMessage
          ? 'Reaction role panel and message deleted.'
          : 'Reaction role rule removed.'
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove reaction role panel.');
    } finally {
      setSaving(false);
    }
  }

  async function handleIssueManualWarning(e: React.FormEvent) {
    e.preventDefault();
    if (!warnUserId || !warnReason.trim()) {
      setError('Select a member and enter a reason.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ warningCount: number; warnings: BotWarningEntry[] }>(
        `/api/servers/${server.id}/bot/warnings`,
        {
          method: 'POST',
          token,
          body: { userId: warnUserId, reason: warnReason.trim() },
        }
      );
      setWarnings(res.warnings || []);
      setWarnReason('');
      setNotice(`Warning #${res.warningCount} recorded.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue warning.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearWarnings(userId: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ warnings: BotWarningEntry[] }>(
        `/api/servers/${server.id}/bot/warnings/${userId}`,
        { method: 'DELETE', token }
      );
      setWarnings(res.warnings || []);
      setNotice('Member warnings cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear warnings.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-xs text-[var(--rn-text-muted)]">
        Loading server bot configuration…
      </div>
    );
  }

  const subTabs: Array<{ id: BotSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Bot & Welcome', icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'reaction-roles', label: 'Reaction Roles', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'moderation', label: 'Auto-Mod & Warnings', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
    { id: 'commands', label: 'Commands', icon: <Terminal className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      {/* Header summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--rn-border)]">
        <div className="flex items-center gap-3 min-w-0">
          <CustomIconImg
            iconId={iconId}
            token={token}
            alt={bot?.name || botName}
            fallbackText=""
            fallbackIcon={<Bot className="w-5 h-5" />}
            fallbackBg={avatarColor}
            className="w-10 h-10 rounded-full shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--rn-text-primary)]">
              <span className="truncate">{bot?.name || botName}</span>
              <BotTag />
              <span aria-hidden="true" className="text-[var(--rn-text-muted)]">·</span>
              <span
                className={`text-xs font-medium ${
                  enabled ? 'text-[#16A34A]' : 'text-[var(--rn-text-muted)]'
                }`}
              >
                {enabled ? 'Active' : 'Disabled'}
              </span>
            </div>
            <p className="text-xs text-[var(--rn-text-muted)] mt-0.5 tabular-nums">
              Prefix <span className="font-mono text-[var(--rn-text-primary)]">{prefix}</span>
              {' · '}
              {panels.length} reaction panel{panels.length === 1 ? '' : 's'}
              {' · '}
              {warnings.length} logged warning{warnings.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {/* Segmented sub-navigation */}
        <div
          role="tablist"
          aria-label="Bot configuration sections"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]"
        >
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              onClick={() => {
                setSubTab(t.id);
                setError(null);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-primary)] border border-[var(--rn-border)]'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#16A34A] flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 1. OVERVIEW & WELCOME */}
      {subTab === 'overview' && (
        <form onSubmit={handleSaveOverview} className="space-y-6">
          <div className="flex items-start justify-between gap-4 p-4 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                Enable Server Bot
              </p>
              <p className="text-xs text-[var(--rn-text-muted)] mt-1 leading-relaxed">
                Activates prefix commands, reaction-role panels, welcome greetings, and Auto-Mod
                checks for this server. Messages remain encrypted at rest in SQLite.
              </p>
            </div>
            <div className="mt-0.5">
              <BotSwitch
                checked={enabled}
                disabled={!canConfigureBot}
                onChange={setEnabled}
                label="Enable Server Bot"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="bot-name-input"
                className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
              >
                Bot display name
              </label>
              <input
                id="bot-name-input"
                type="text"
                maxLength={32}
                disabled={!canConfigureBot}
                value={botName}
                onChange={(e) => setBotName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)]"
              />
            </div>

            <div>
              <label
                htmlFor="bot-prefix-select"
                className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
              >
                Command prefix
              </label>
              <select
                id="bot-prefix-select"
                disabled={!canConfigureBot}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)] font-mono"
              >
                {VALID_BOT_PREFIXES.map((p) => (
                  <option key={p} value={p}>
                    {p} (e.g. {p}help, {p}warn)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Custom Bot Icon Upload */}
          <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
            <div className="flex items-center gap-3 min-w-0">
              <CustomIconImg
                iconId={iconId}
                token={token}
                alt={botName || 'Server Bot'}
                fallbackText=""
                fallbackIcon={<Bot className="w-6 h-6" />}
                fallbackBg={avatarColor}
                className="w-12 h-12 rounded-full"
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                  Bot Icon
                </p>
                <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                  PNG, JPG, WebP, or GIF — displayed in chat messages and the member list
                </p>
              </div>
            </div>
            {canConfigureBot && (
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={iconInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  onChange={handleIconSelect}
                  aria-label="Upload custom bot icon"
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingIcon || saving}
                  onClick={() => iconInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingIcon ? 'Uploading…' : 'Upload Icon'}</span>
                </button>
                {iconId && (
                  <button
                    type="button"
                    disabled={saving || uploadingIcon}
                    onClick={() => void handleRemoveIcon()}
                    aria-label="Remove bot icon"
                    className="p-1.5 rounded-lg text-[#EF4444] hover:bg-[#DC2626]/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-2">
              Fallback avatar & profile color
            </span>
            <div className="flex items-center gap-2.5">
              {BOT_AVATAR_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  disabled={!canConfigureBot}
                  onClick={() => setAvatarColor(hex)}
                  aria-label={`Set bot color ${hex}`}
                  className={`w-7 h-7 rounded-lg transition-transform ${
                    avatarColor === hex
                      ? 'ring-2 ring-offset-2 ring-offset-[var(--rn-bg-surface)] ring-[var(--rn-accent)] scale-105'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--rn-border)] space-y-4">
            <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
              Member onboarding & logging
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="bot-autorole-select"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                >
                  Auto-assign role on join
                </label>
                <select
                  id="bot-autorole-select"
                  disabled={!canConfigureBot}
                  value={autoRoleId}
                  onChange={(e) => setAutoRoleId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)]"
                >
                  <option value="">None (use default Member)</option>
                  {assignableRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bot-modlog-select"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                >
                  Moderation log channel
                </label>
                <select
                  id="bot-modlog-select"
                  disabled={!canConfigureBot}
                  value={modLogChannelId}
                  onChange={(e) => setModLogChannelId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)]"
                >
                  <option value="">Disabled (Audit Log only)</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 py-2">
              <div>
                <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                  Post welcome message when new members join
                </span>
                <p className="text-[11px] text-[var(--rn-text-muted)]">
                  Variables: {'{user}'}, {'{username}'}, {'{server}'}, {'{memberCount}'}
                </p>
              </div>
              <BotSwitch
                checked={welcomeEnabled}
                disabled={!canConfigureBot}
                onChange={setWelcomeEnabled}
                label="Post welcome message"
              />
            </div>

            {welcomeEnabled && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="bot-welcome-channel"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    Welcome channel
                  </label>
                  <select
                    id="bot-welcome-channel"
                    disabled={!canConfigureBot}
                    value={welcomeChannelId}
                    onChange={(e) => setWelcomeChannelId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)]"
                  >
                    <option value="">Select a text channel…</option>
                    {textChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="bot-welcome-template"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                  >
                    Welcome message template
                  </label>
                  <textarea
                    id="bot-welcome-template"
                    rows={3}
                    disabled={!canConfigureBot}
                    value={welcomeMessage}
                    onChange={(e) => setWelcomeMessage(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-sm text-[var(--rn-text-primary)]"
                  />
                </div>
              </div>
            )}
          </div>

          {canConfigureBot && (
            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Bot Settings'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* 2. REACTION ROLES */}
      {subTab === 'reaction-roles' && (
        <div className="space-y-6">
          {canConfigureBot && (
            <form
              onSubmit={handlePublishReactionPanel}
              className="space-y-4 p-4 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]"
            >
              <div>
                <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                  Create Reaction Role Panel
                </h3>
                <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                  Publishes a formatted message from {bot?.name || botName} with clickable emoji
                  reactions so members can assign or remove any configured server role.
                </p>
              </div>

              {assignableRoles.length === 0 ? (
                <p className="text-xs text-[#D97706]">
                  No assignable roles exist yet. Create a role in the Roles &amp; Permissions tab
                  first.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="rr-channel"
                        className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                      >
                        Target channel
                      </label>
                      <select
                        id="rr-channel"
                        value={rrChannelId}
                        onChange={(e) => setRrChannelId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                      >
                        {textChannels.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="rr-title"
                        className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                      >
                        Panel title
                      </label>
                      <input
                        id="rr-title"
                        type="text"
                        required
                        maxLength={80}
                        value={rrTitle}
                        onChange={(e) => setRrTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rr-mode"
                        className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                      >
                        Selection mode
                      </label>
                      <select
                        id="rr-mode"
                        value={rrMode}
                        onChange={(e) => setRrMode(e.target.value as ReactionRoleMode)}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                      >
                        <option value="multiple">Multiple roles (toggle each)</option>
                        <option value="single">Single choice (swap role)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rr-description"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                    >
                      Panel instructions
                    </label>
                    <input
                      id="rr-description"
                      type="text"
                      maxLength={400}
                      value={rrDescription}
                      onChange={(e) => setRrDescription(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--rn-text-secondary)]">
                        Emoji to role mappings
                      </span>
                      <button
                        type="button"
                        onClick={handleAddMappingRow}
                        disabled={rrMappings.length >= 12}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--rn-accent)] hover:underline disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add option</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {rrMappings.map((row, idx) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-1 sm:grid-cols-[120px_1fr_1fr_auto] gap-2 items-center"
                        >
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={row.emoji}
                              onChange={(e) =>
                                setRrMappings((prev) =>
                                  prev.map((m) =>
                                    m.id === row.id ? { ...m, emoji: e.target.value } : m
                                  )
                                )
                              }
                              aria-label={`Reaction emoji ${idx + 1}`}
                              placeholder="🎮"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] text-center"
                            />
                            {serverReactions.length > 0 && (
                              <select
                                aria-label={`Pick custom reaction ${idx + 1}`}
                                value={row.emoji.startsWith('custom:') ? row.emoji : ''}
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  setRrMappings((prev) =>
                                    prev.map((m) =>
                                      m.id === row.id ? { ...m, emoji: e.target.value } : m
                                    )
                                  );
                                }}
                                className="w-8 px-1 py-1.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)]"
                                title="Or choose a custom server reaction"
                              >
                                <option value="">+</option>
                                {serverReactions.map((cr) => (
                                  <option key={cr.id} value={`custom:${cr.id}`}>
                                    :{cr.name}:
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <select
                            aria-label={`Role for mapping ${idx + 1}`}
                            value={row.roleId}
                            onChange={(e) =>
                              setRrMappings((prev) =>
                                prev.map((m) =>
                                  m.id === row.id ? { ...m, roleId: e.target.value } : m
                                )
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            maxLength={80}
                            value={row.label}
                            onChange={(e) =>
                              setRrMappings((prev) =>
                                prev.map((m) =>
                                  m.id === row.id ? { ...m, label: e.target.value } : m
                                )
                              )
                            }
                            aria-label={`Optional description for mapping ${idx + 1}`}
                            placeholder="Optional short label (e.g. Game nights)"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                          />

                          <button
                            type="button"
                            disabled={rrMappings.length <= 1}
                            onClick={() =>
                              setRrMappings((prev) => prev.filter((m) => m.id !== row.id))
                            }
                            aria-label={`Remove mapping ${idx + 1}`}
                            className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 pt-1">
                      <span className="text-[11px] text-[var(--rn-text-muted)] mr-1">
                        Quick emojis for last row:
                      </span>
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() =>
                            setRrMappings((prev) =>
                              prev.map((m, i) => (i === prev.length - 1 ? { ...m, emoji: em } : m))
                            )
                          }
                          className="px-1.5 py-0.5 rounded hover:bg-[var(--rn-hover)] text-sm"
                          aria-label={`Use emoji ${em}`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-1 flex items-center justify-end">
                    <button
                      type="submit"
                      disabled={saving || textChannels.length === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{saving ? 'Publishing…' : 'Publish Reaction Role Panel'}</span>
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {/* Active panels list */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--rn-text-secondary)]">
              Active Reaction Role Panels ({panels.length})
            </h3>
            {panels.length === 0 ? (
              <p className="text-xs text-[var(--rn-text-muted)] py-4">
                No reaction role panels published yet. Create one above to let members self-assign
                roles by reacting to a bot message.
              </p>
            ) : (
              <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                {panels.map((panel) => (
                  <div key={panel.id} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          {panel.title}
                        </p>
                        <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                          #{panel.channelName}
                          {' · '}
                          {panel.mode === 'single' ? 'Single choice' : 'Multiple roles'}
                          {' · '}
                          <span className="tabular-nums">
                            {new Date(panel.createdAt).toLocaleDateString()}
                          </span>
                        </p>
                      </div>
                      {canConfigureBot && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeletePanel(panel.id, false)}
                            className="px-2.5 py-1 rounded-md border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
                          >
                            Unlink Rule
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeletePanel(panel.id, true)}
                            className="px-2.5 py-1 rounded-md text-xs text-[#EF4444] hover:bg-[#DC2626]/10"
                          >
                            Delete Panel & Message
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1">
                      {panel.items.map((item) => {
                        const customObj = item.emoji.startsWith('custom:')
                          ? customReactions.find((c) => `custom:${c.id}` === item.emoji)
                          : undefined;
                        return (
                          <span key={item.id} className="inline-flex items-center gap-1.5">
                            {customObj ? (
                              <CustomReactionMedia
                                reaction={customObj}
                                token={token}
                                sizeClass="w-4 h-4"
                              />
                            ) : (
                              <span>{item.emoji}</span>
                            )}
                            <span className="font-medium" style={{ color: item.roleColor }}>
                              {item.roleName}
                            </span>
                            {item.label && (
                              <span className="text-[var(--rn-text-muted)]">({item.label})</span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. AUTO-MODERATION & WARNINGS */}
      {subTab === 'moderation' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveAutoMod} className="space-y-4">
            <div className="flex items-start justify-between gap-4 p-4 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
              <div>
                <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                  Enable Auto-Moderation
                </p>
                <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                  Automatically filters blocked words, link spam, mass mentions, excess caps, and
                  rapid message bursts from regular members. Server owners and moderators are exempt.
                </p>
              </div>
              <div className="mt-0.5">
                <BotSwitch
                  checked={autoMod.enabled}
                  disabled={!canConfigureBot}
                  onChange={(next) => setAutoMod((prev) => ({ ...prev, enabled: next }))}
                  label="Enable Auto-Moderation"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="automod-words"
                className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
              >
                Blocked words & phrases (comma or newline separated)
              </label>
              <textarea
                id="automod-words"
                rows={3}
                disabled={!canConfigureBot}
                value={blockedWordsText}
                onChange={(e) => setBlockedWordsText(e.target.value)}
                placeholder="e.g. scam, free nitro, badword"
                className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="automod-action"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Violation action
                </label>
                <select
                  id="automod-action"
                  disabled={!canConfigureBot}
                  value={autoMod.action}
                  onChange={(e) =>
                    setAutoMod((prev) => ({ ...prev, action: e.target.value as BotAutoModAction }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                >
                  <option value="warn">Block message & record warning</option>
                  <option value="delete">Block message only</option>
                  <option value="timeout">Block, warn & auto-timeout</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="automod-timeout-mins"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Auto-timeout (minutes)
                </label>
                <input
                  id="automod-timeout-mins"
                  type="number"
                  min={1}
                  max={1440}
                  disabled={!canConfigureBot}
                  value={autoMod.timeoutMinutes}
                  onChange={(e) =>
                    setAutoMod((prev) => ({
                      ...prev,
                      timeoutMinutes: Number(e.target.value) || 5,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="automod-warn-threshold"
                  className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                >
                  Timeout after N warnings (0 = off)
                </label>
                <input
                  id="automod-warn-threshold"
                  type="number"
                  min={0}
                  max={20}
                  disabled={!canConfigureBot}
                  value={autoMod.warnThresholdForTimeout}
                  onChange={(e) =>
                    setAutoMod((prev) => ({
                      ...prev,
                      warnThresholdForTimeout: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] tabular-nums"
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                    Block external links
                  </span>
                  <p className="text-[11px] text-[var(--rn-text-muted)]">
                    Prevents regular members from posting http://, https://, or www. URLs.
                  </p>
                </div>
                <BotSwitch
                  checked={autoMod.blockLinks}
                  disabled={!canConfigureBot}
                  onChange={(next) => setAutoMod((prev) => ({ ...prev, blockLinks: next }))}
                  label="Block external links"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                    Maximum @mentions per message
                  </span>
                  <p className="text-[11px] text-[var(--rn-text-muted)]">
                    Set to 0 to disable mention-spam protection.
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={50}
                  disabled={!canConfigureBot}
                  aria-label="Maximum mentions per message"
                  value={autoMod.maxMentions}
                  onChange={(e) =>
                    setAutoMod((prev) => ({
                      ...prev,
                      maxMentions: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-20 px-2.5 py-1 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] text-right tabular-nums"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <BotSwitch
                    checked={autoMod.capsFilterEnabled}
                    disabled={!canConfigureBot}
                    onChange={(next) =>
                      setAutoMod((prev) => ({ ...prev, capsFilterEnabled: next }))
                    }
                    label="Excessive ALL-CAPS filter"
                  />
                  <div>
                    <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                      Excessive ALL-CAPS filter
                    </span>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Triggers on messages with 10+ letters exceeding threshold %.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)]">
                  <input
                    type="number"
                    min={50}
                    max={100}
                    disabled={!canConfigureBot || !autoMod.capsFilterEnabled}
                    aria-label="Uppercase threshold percent"
                    value={autoMod.capsThresholdPercent}
                    onChange={(e) =>
                      setAutoMod((prev) => ({
                        ...prev,
                        capsThresholdPercent: Number(e.target.value) || 75,
                      }))
                    }
                    className="w-16 px-2 py-1 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] text-right tabular-nums"
                  />
                  <span>%</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <BotSwitch
                    checked={autoMod.spamEnabled}
                    disabled={!canConfigureBot}
                    onChange={(next) => setAutoMod((prev) => ({ ...prev, spamEnabled: next }))}
                    label="Anti-spam burst limiter"
                  />
                  <div>
                    <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                      Anti-spam burst limiter
                    </span>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Limits rapid message floods per user.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-[var(--rn-text-muted)] tabular-nums">
                  <input
                    type="number"
                    min={2}
                    max={30}
                    disabled={!canConfigureBot || !autoMod.spamEnabled}
                    aria-label="Max messages per spam window"
                    value={autoMod.spamMaxMessages}
                    onChange={(e) =>
                      setAutoMod((prev) => ({
                        ...prev,
                        spamMaxMessages: Number(e.target.value) || 5,
                      }))
                    }
                    className="w-14 px-2 py-1 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] text-right"
                  />
                  <span>msgs /</span>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    disabled={!canConfigureBot || !autoMod.spamEnabled}
                    aria-label="Spam window seconds"
                    value={autoMod.spamWindowSeconds}
                    onChange={(e) =>
                      setAutoMod((prev) => ({
                        ...prev,
                        spamWindowSeconds: Number(e.target.value) || 8,
                      }))
                    }
                    className="w-14 px-2 py-1 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] text-right"
                  />
                  <span>sec</span>
                </div>
              </div>
            </div>

            {canConfigureBot && (
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Auto-Mod Rules'}
              </button>
            )}
          </form>

          {/* Member warnings */}
          <div className="pt-5 border-t border-[var(--rn-border)] space-y-4">
            <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
              Member Warnings ({warnings.length})
            </h3>

            {canModerate && warnableMembers.length > 0 && (
              <form
                onSubmit={handleIssueManualWarning}
                className="grid grid-cols-1 sm:grid-cols-[200px_1fr_auto] gap-2 items-center"
              >
                <select
                  aria-label="Select member to warn"
                  value={warnUserId}
                  onChange={(e) => setWarnUserId(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                >
                  {warnableMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName} (@{m.username})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={300}
                  value={warnReason}
                  onChange={(e) => setWarnReason(e.target.value)}
                  placeholder="Reason for warning…"
                  aria-label="Warning reason"
                  className="px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                />
                <button
                  type="submit"
                  disabled={saving || !warnReason.trim()}
                  className="px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-medium whitespace-nowrap disabled:opacity-50"
                >
                  Issue Warning
                </button>
              </form>
            )}

            {warnings.length === 0 ? (
              <p className="text-xs text-[var(--rn-text-muted)]">
                No moderation warnings recorded in this server.
              </p>
            ) : (
              <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                {warnings.map((w) => (
                  <div
                    key={w.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--rn-text-primary)]">
                        {w.displayName}{' '}
                        <span className="text-[var(--rn-text-muted)] font-normal">
                          @{w.username} · {w.source} · by {w.moderatorDisplayName}
                        </span>
                      </p>
                      <p className="text-[var(--rn-text-secondary)] mt-0.5">{w.reason}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <time className="text-[11px] font-mono tabular-nums text-[var(--rn-text-muted)]">
                        {new Date(w.createdAt).toLocaleString()}
                      </time>
                      {canModerate && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleClearWarnings(w.userId)}
                          className="text-[11px] text-[#EF4444] hover:underline"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. COMMANDS & CUSTOM TRIGGERS */}
      {subTab === 'commands' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                Built-in Bot Commands
              </h3>
              <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                Select one or more roles to restrict a command — members holding any selected role
                can run it. Leave all unselected for no role lock. Server owners and administrators
                always bypass role locks.
              </p>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--rn-border)] text-[var(--rn-text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Command</th>
                    <th className="px-4 py-2.5 font-medium">Description</th>
                    <th className="px-4 py-2.5 font-medium">Base Access</th>
                    <th className="px-4 py-2.5 font-medium">Allowed Roles (any selected)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rn-border)] text-[var(--rn-text-secondary)]">
                  {LOCKABLE_BUILTIN_COMMANDS.map((cmd) => {
                    const lockedIds = (commandRoleLocks[cmd.name] || []).filter((id) =>
                      roleById.has(id)
                    );
                    const lockedRoles = lockedIds
                      .map((id) => roleById.get(id))
                      .filter((r): r is NonNullable<typeof r> => Boolean(r));
                    return (
                      <tr key={cmd.name}>
                        <td className="px-4 py-2.5 font-mono text-[var(--rn-text-primary)] whitespace-nowrap align-top">
                          {prefix}
                          {cmd.usage}
                        </td>
                        <td className="px-4 py-2.5 align-top">{cmd.description}</td>
                        <td className="px-4 py-2.5 text-[var(--rn-text-muted)] whitespace-nowrap align-top">
                          {cmd.defaultAccess}
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          {canConfigureBot ? (
                            <div className="flex flex-wrap items-center gap-1.5 max-w-xs">
                              {server.roles.map((r) => {
                                const selected = lockedIds.includes(r.id);
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    disabled={saving}
                                    aria-pressed={selected}
                                    aria-label={`Toggle ${r.name} access for ${prefix}${cmd.name}`}
                                    onClick={() => void handleToggleBuiltinRoleLock(cmd.name, r.id)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                                      selected
                                        ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                                        : 'border-[var(--rn-border)] bg-[var(--rn-input-bg)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: r.color }}
                                    />
                                    <span>{r.name}</span>
                                  </button>
                                );
                              })}
                              {lockedIds.length > 0 && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleClearBuiltinRoleLock(cmd.name)}
                                  className="text-[11px] text-[var(--rn-text-muted)] hover:text-[#EF4444] underline ml-1"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          ) : lockedRoles.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {lockedRoles.map((role) => (
                                <span
                                  key={role.id}
                                  className="inline-flex items-center gap-1 text-[var(--rn-text-primary)]"
                                >
                                  <Lock className="w-3 h-3 text-[var(--rn-accent)]" />
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: role.color }}
                                  />
                                  <span>{role.name}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[var(--rn-text-muted)]">All members</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--rn-border)] space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                Custom Commands ({customCommands.length})
              </h3>
              <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                Create instant responder commands like {prefix}rules or {prefix}nas, and optionally
                restrict who can trigger them by role. Supports {'{user}'}, {'{server}'},{' '}
                {'{channel}'}, and {'{memberCount}'}.
              </p>
            </div>

            {canConfigureBot && (
              <form
                onSubmit={handleAddCustomCommand}
                className="space-y-3 p-4 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="custom-cmd-trigger"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                    >
                      Trigger (without prefix)
                    </label>
                    <input
                      id="custom-cmd-trigger"
                      type="text"
                      maxLength={28}
                      value={newCmdTrigger}
                      onChange={(e) => setNewCmdTrigger(e.target.value)}
                      placeholder="rules"
                      className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs font-mono text-[var(--rn-text-primary)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-cmd-desc"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                    >
                      Short description (for {prefix}help)
                    </label>
                    <input
                      id="custom-cmd-desc"
                      type="text"
                      maxLength={120}
                      value={newCmdDesc}
                      onChange={(e) => setNewCmdDesc(e.target.value)}
                      placeholder="Post server rules"
                      className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                    />
                  </div>
                </div>

                {server.roles.length > 0 && (
                  <div>
                    <span className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                      Allowed roles (optional — select multiple; anyone with any selected role can run it)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {server.roles.map((r) => {
                        const active = newCmdRoleIds.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setNewCmdRoleIds((prev) =>
                                prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                              active
                                ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                                : 'border-[var(--rn-border)] bg-[var(--rn-input-bg)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: r.color }}
                            />
                            <span>{r.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="custom-cmd-response"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                  >
                    Bot reply (supports Markdown)
                  </label>
                  <textarea
                    id="custom-cmd-response"
                    rows={3}
                    maxLength={1500}
                    value={newCmdResponse}
                    onChange={(e) => setNewCmdResponse(e.target.value)}
                    placeholder="## Server Rules&#10;1. Be respectful&#10;2. Keep uploads organized"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || !newCmdTrigger.trim() || !newCmdResponse.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-medium disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Custom Command</span>
                </button>
              </form>
            )}

            {customCommands.length > 0 && (
              <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                {customCommands.map((cmd) => {
                  const lockedIds = (cmd.requiredRoleIds || []).filter((id) => roleById.has(id));
                  const lockedRoles = lockedIds
                    .map((id) => roleById.get(id))
                    .filter((r): r is NonNullable<typeof r> => Boolean(r));
                  return (
                    <div
                      key={cmd.id}
                      className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono font-semibold text-[var(--rn-text-primary)]">
                          {prefix}
                          {cmd.trigger}
                          {cmd.description && (
                            <span className="font-sans font-normal text-[var(--rn-text-muted)]">
                              {' · '}
                              {cmd.description}
                            </span>
                          )}
                        </p>
                        {lockedRoles.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--rn-text-muted)]">
                            <Lock className="w-3 h-3 text-[var(--rn-accent)]" />
                            <span>Allowed roles:</span>
                            {lockedRoles.map((lr) => (
                              <span
                                key={lr.id}
                                className="inline-flex items-center gap-1 font-medium text-[var(--rn-text-primary)]"
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: lr.color }}
                                />
                                <span>{lr.name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="text-[var(--rn-text-secondary)] mt-1 whitespace-pre-wrap break-words">
                          {cmd.response}
                        </p>
                      </div>
                      {canConfigureBot && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-xs justify-end">
                          {server.roles.map((r) => {
                            const selected = lockedIds.includes(r.id);
                            return (
                              <button
                                key={r.id}
                                type="button"
                                disabled={saving}
                                aria-pressed={selected}
                                aria-label={`Toggle ${r.name} access for custom command ${prefix}${cmd.trigger}`}
                                onClick={() => void handleToggleCustomCmdRoleLock(cmd.trigger, r.id)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors ${
                                  selected
                                    ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                                    : 'border-[var(--rn-border)] bg-[var(--rn-input-bg)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                                }`}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: r.color }}
                                />
                                <span>{r.name}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRemoveCustomCommand(cmd.trigger)}
                            aria-label={`Delete custom command ${cmd.trigger}`}
                            className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {pendingCropFile && (
        <AvatarCropModal
          file={pendingCropFile}
          shape="circle"
          title="Adjust Bot Icon"
          onCancel={() => setPendingCropFile(null)}
          onConfirm={handleConfirmIconCrop}
        />
      )}
    </div>
  );
}
