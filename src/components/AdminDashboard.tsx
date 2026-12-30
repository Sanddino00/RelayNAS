import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  HardDrive,
  Gauge,
  Clock,
  Users,
  UserPlus,
  Sparkles,
  Package,
  Download,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  Server,
  AlertTriangle,
  Radio,
  Cpu,
  FolderOpen,
  SmilePlus,
  Upload,
  Globe,
} from 'lucide-react';
import { AdminFileBrowser } from './AdminFileBrowser';
import { CustomReactionMedia } from './MediaAsset';
import type {
  CleanupPreview,
  CleanupRunResult,
  CustomReaction,
  DmAllowlistEntry,
  GlobalRole,
  MemoryUsageInfo,
  NasRuntimeConfig,
  RetentionOverride,
  ServerSummary,
  StorageStats,
  UserProfile,
} from '../shared/types';
import {
  apiRequest,
  fetchAuthorizedBlob,
  formatBytesClient,
  formatRetentionClient,
  uploadCustomReaction,
} from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';
import {
  RETENTION_PRESETS,
  formatRetentionLong,
  isPresetRetention,
} from '../shared/retentionPresets';

export type AdminSection =
  | 'overview'
  | 'files'
  | 'reactions'
  | 'storage'
  | 'cleanup'
  | 'bandwidth'
  | 'turn'
  | 'users'
  | 'deploy';

interface AdminDashboardProps {
  token: string;
  currentUser: UserProfile;
  initialSection?: AdminSection;
  customReactions: CustomReaction[];
  onRefreshCustomReactions: () => Promise<void>;
  onReturnToChat: () => void;
  onServersChanged: () => Promise<void>;
}

interface AdminOverviewResponse {
  config: NasRuntimeConfig;
  stats: StorageStats;
  memory: MemoryUsageInfo;
  users: UserProfile[];
  servers: ServerSummary[];
  retentionOverrides: RetentionOverride[];
  dmAllowlist?: DmAllowlistEntry[];
}

interface TrueNasFilesResponse {
  autoUpdateComposeYaml: string;
  composeYaml: string;
  dockerfile: string;
  dockerignore: string;
  deployScript: string;
  envTemplate: string;
  readme: string;
}

interface AdminUpdateStatusResponse {
  serverVersion: string;
  buildSha: string;
  buildDate: string | null;
  desktopShellVersion: string;
  githubRepo: string;
  ghcrImage: string;
  autoUpdateWatchtower: boolean;
  latestCommitSha: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  serverUpdateAvailable: boolean;
  latestDesktopRelease: {
    version: string;
    tag: string;
    releaseUrl: string;
    publishedAt: string | null;
    assets: Array<{ platform: string; name: string; size: number; sha256: string | null }>;
  } | null;
  checkedAt: number;
  error: string | null;
}

export function AdminDashboard({
  token,
  currentUser,
  initialSection = 'overview',
  customReactions,
  onRefreshCustomReactions,
  onReturnToChat,
  onServersChanged,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>(initialSection);
  const [globalReactionName, setGlobalReactionName] = useState('');
  const [globalReactionFile, setGlobalReactionFile] = useState<File | null>(null);
  const globalReactionFileRef = React.useRef<HTMLInputElement | null>(null);
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [truenasFiles, setTruenasFiles] = useState<TrueNasFilesResponse | null>(null);
  const [activeFileTab, setActiveFileTab] = useState<
    'autoUpdateComposeYaml' | 'composeYaml' | 'deployScript' | 'dockerfile' | 'dockerignore' | 'envTemplate'
  >('autoUpdateComposeYaml');
  const [updateStatus, setUpdateStatus] = useState<AdminUpdateStatusResponse | null>(null);
  const [githubRepo, setGithubRepo] = useState('Sanddino00/RelayNAS');
  const [autoUpdateWatchtower, setAutoUpdateWatchtower] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Storage form fields
  const [dataDir, setDataDir] = useState('');
  const [dbPath, setDbPath] = useState('');
  const [attachmentsDir, setAttachmentsDir] = useState('');
  const [truenasDatasetPath, setTruenasDatasetPath] = useState('/mnt/big/big/TruenasApps/ComDC');
  const [hostPort, setHostPort] = useState('3000');
  const [cloudflareTunnelUrl, setCloudflareTunnelUrl] = useState('');

  // Bandwidth, RAM limiter & global retention
  const [bandwidthLimitKbps, setBandwidthLimitKbps] = useState('0');
  const [perConnectionLimitKbps, setPerConnectionLimitKbps] = useState('0');
  const [memoryLimitMb, setMemoryLimitMb] = useState('512');
  const [globalAutoDeleteMinutes, setGlobalAutoDeleteMinutes] = useState('');

  // Voice TURN Relay (coturn) config
  const [turnEnabled, setTurnEnabled] = useState(false);
  const [turnUrls, setTurnUrls] = useState('');
  const [turnUsername, setTurnUsername] = useState('relaynas');
  const [turnCredential, setTurnCredential] = useState('');
  const [turnRealm, setTurnRealm] = useState('relaynas.local');

  // Storage cleanup state
  const [cleanupPreview, setCleanupPreview] = useState<CleanupPreview | null>(null);
  const [cleanupLastResult, setCleanupLastResult] = useState<CleanupRunResult | null>(null);
  const [oldDays, setOldDays] = useState('30');
  const [optOrphans, setOptOrphans] = useState(true);
  const [optStray, setOptStray] = useState(true);
  const [optOldAttachments, setOptOldAttachments] = useState(false);
  const [optUnusedReactions, setOptUnusedReactions] = useState(false);
  const [optExpiredSessions, setOptExpiredSessions] = useState(true);
  const [optRetentionSweep, setOptRetentionSweep] = useState(true);
  const [optVacuum, setOptVacuum] = useState(true);

  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedBuildCmd, setCopiedBuildCmd] = useState(false);

  // Admin-only Create Account form state
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newGlobalRole, setNewGlobalRole] = useState<GlobalRole>('user');

  // Direct Message Access Control state
  const [dmRestricted, setDmRestricted] = useState(false);
  const [dmAllowUserA, setDmAllowUserA] = useState('');
  const [dmAllowUserB, setDmAllowUserB] = useState('');

  async function loadCleanupPreview(daysVal: number) {
    try {
      const res = await apiRequest<{ preview: CleanupPreview }>(
        `/api/admin/cleanup/preview?oldDays=${encodeURIComponent(String(daysVal))}`,
        { token }
      );
      setCleanupPreview(res.preview);
    } catch {
      // ignore
    }
  }

  async function loadOverview() {
    setLoading(true);
    setLoadError(null);
    try {
      const [overview, files, previewRes] = await Promise.all([
        apiRequest<AdminOverviewResponse>('/api/admin/overview', { token }),
        apiRequest<TrueNasFilesResponse>('/api/admin/truenas-files', { token }),
        apiRequest<{ preview: CleanupPreview }>(
          `/api/admin/cleanup/preview?oldDays=${encodeURIComponent(oldDays || '30')}`,
          { token }
        ),
      ]);
      setData(overview);
      setTruenasFiles(files);
      setCleanupPreview(previewRes.preview);

      setDataDir(overview.config.dataDir);
      setDbPath(overview.config.dbPath);
      setAttachmentsDir(overview.config.attachmentsDir);
      setTruenasDatasetPath(overview.config.truenasDatasetPath);
      setHostPort(String(overview.config.hostPort));
      setCloudflareTunnelUrl(overview.config.cloudflareTunnelUrl);
      setBandwidthLimitKbps(String(overview.config.bandwidthLimitKbps));
      setPerConnectionLimitKbps(String(overview.config.perConnectionLimitKbps));
      setMemoryLimitMb(String(overview.config.memoryLimitMb ?? 512));
      setGlobalAutoDeleteMinutes(
        overview.config.globalAutoDeleteMinutes ? String(overview.config.globalAutoDeleteMinutes) : ''
      );
      setTurnEnabled(Boolean(overview.config.turnEnabled));
      setTurnUrls(overview.config.turnUrls || '');
      setTurnUsername(overview.config.turnUsername || 'relaynas');
      setTurnCredential(overview.config.turnCredential || '');
      setTurnRealm(overview.config.turnRealm || 'relaynas.local');
      setDmRestricted(Boolean(overview.config.dmRestricted));
      setGithubRepo(overview.config.githubRepo || 'Sanddino00/RelayNAS');
      setAutoUpdateWatchtower(Boolean(overview.config.autoUpdateWatchtower));

      // Non-blocking check of GitHub auto-update status
      apiRequest<AdminUpdateStatusResponse>('/api/admin/updates/status', { token })
        .then((st) => setUpdateStatus(st))
        .catch(() => {
          // ignore transient network errors on initial overview load
        });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Admin Console.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [token]);

  async function handleSaveStorage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/storage', {
        method: 'PATCH',
        token,
        body: {
          dataDir,
          dbPath,
          attachmentsDir,
          truenasDatasetPath,
          hostPort: Number(hostPort),
          cloudflareTunnelUrl,
        },
      });
      await loadOverview();
      setNotice('Storage paths and TrueNAS dataset configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save storage settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBandwidth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/bandwidth', {
        method: 'PATCH',
        token,
        body: {
          bandwidthLimitKbps: Number(bandwidthLimitKbps) || 0,
          perConnectionLimitKbps: Number(perConnectionLimitKbps) || 0,
        },
      });
      await loadOverview();
      setNotice('Bandwidth limits applied to active media and attachment streams.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bandwidth limits.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMemoryLimit(e: React.FormEvent, explicitMb?: number) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targetMb = explicitMb !== undefined ? explicitMb : Number(memoryLimitMb) || 0;
      const res = await apiRequest<{ config: NasRuntimeConfig; memory: MemoryUsageInfo }>(
        '/api/admin/memory',
        {
          method: 'PATCH',
          token,
          body: { memoryLimitMb: targetMb },
        }
      );
      setMemoryLimitMb(String(res.config.memoryLimitMb));
      await loadOverview();
      setNotice(
        res.config.memoryLimitMb > 0
          ? `RAM limit set to ${res.config.memoryLimitMb} MB (client media cache capped at ${res.memory.clientMediaCacheMaxMb} MB, TrueNAS YAML synced).`
          : 'RAM limiter set to Unlimited (client media cache capped at 128 MB).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update RAM limit.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTurn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/turn', {
        method: 'PATCH',
        token,
        body: {
          turnEnabled,
          turnUrls,
          turnUsername,
          turnCredential,
          turnRealm,
        },
      });
      await loadOverview();
      setNotice(
        turnEnabled
          ? 'Self-hosted TURN (coturn) relay saved and added to TrueNAS docker-compose YAML.'
          : 'TURN relay disabled (voice channels will use direct STUN P2P).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save TURN configuration.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveGlobalRetention(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/retention', {
        method: 'PATCH',
        token,
        body: {
          scope: 'global',
          autoDeleteMinutes: globalAutoDeleteMinutes === '' ? null : Number(globalAutoDeleteMinutes),
        },
      });
      await loadOverview();
      setNotice('Global auto-deletion retention policy updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save global retention.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateOverrideRetention(
    scope: 'server' | 'channel',
    targetId: string,
    rawVal: string
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/retention', {
        method: 'PATCH',
        token,
        body: {
          scope,
          targetId,
          autoDeleteMinutes: rawVal === '' ? null : Number(rawVal),
        },
      });
      await loadOverview();
      await onServersChanged();
      setNotice('Retention override updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update retention override.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunSweep() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        purgedMessageIds: string[];
        purgedAttachmentFiles: number;
      }>('/api/admin/retention/sweep', {
        method: 'POST',
        token,
      });
      await loadOverview();
      setNotice(
        `Retention sweep completed: ${res.purgedMessageIds.length} expired message${
          res.purgedMessageIds.length === 1 ? '' : 's'
        } and ${res.purgedAttachmentFiles} compressed file${
          res.purgedAttachmentFiles === 1 ? '' : 's'
        } purged.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retention sweep failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunCleanup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const parsedDays = Math.max(1, Number(oldDays) || 30);
      const res = await apiRequest<{
        result: CleanupRunResult;
        stats: StorageStats;
        preview: CleanupPreview;
      }>('/api/admin/cleanup/run', {
        method: 'POST',
        token,
        body: {
          deleteOrphans: optOrphans,
          deleteStrayFiles: optStray,
          deleteOldAttachmentsDays: optOldAttachments ? parsedDays : null,
          deleteUnusedReactions: optUnusedReactions,
          deleteExpiredSessions: optExpiredSessions,
          runRetentionSweep: optRetentionSweep,
          vacuumDb: optVacuum,
        },
      });
      setCleanupLastResult(res.result);
      setCleanupPreview(res.preview);
      setData((prev) => (prev ? { ...prev, stats: res.stats } : prev));
      setNotice(
        `Storage cleanup finished — reclaimed ${formatBytesClient(res.result.reclaimedDiskBytes)} of NAS space.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storage cleanup failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/admin/users', {
        method: 'POST',
        token,
        body: {
          username: newUsername,
          displayName: newDisplayName || newUsername,
          email: newEmail,
          password: newPassword,
          globalRole: newGlobalRole,
        },
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewEmail('');
      setNewPassword('');
      setNewGlobalRole('user');
      await loadOverview();
      const roleLabel =
        res.user.globalRole === 'admin'
          ? 'Administrator'
          : res.user.globalRole === 'user_plus'
            ? 'User+'
            : 'User';
      setNotice(`Created ${roleLabel} account @${res.user.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateUser(
    userId: string,
    patch: { globalRole?: GlobalRole; status?: 'active' | 'suspended' }
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        token,
        body: patch,
      });
      await loadOverview();
      setNotice('Account access policy updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteServer(serverId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/admin/servers/${serverId}`, {
        method: 'DELETE',
        token,
      });
      await loadOverview();
      await onServersChanged();
      setNotice('Server deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleDmRestricted(next: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/dm-policy', {
        method: 'PATCH',
        token,
        body: { dmRestricted: next },
      });
      setDmRestricted(next);
      await loadOverview();
      setNotice(
        next
          ? 'DM restriction enabled: regular users can now only message approved DM contacts.'
          : 'DM restriction disabled: users can message any member.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update DM policy.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddDmAllowPair(e: React.FormEvent) {
    e.preventDefault();
    if (!dmAllowUserA || !dmAllowUserB) return;
    if (dmAllowUserA === dmAllowUserB) {
      setError('Select two different users to allow direct messaging between them.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/dm-allowlist', {
        method: 'POST',
        token,
        body: { userAId: dmAllowUserA, userBId: dmAllowUserB },
      });
      setDmAllowUserA('');
      setDmAllowUserB('');
      await loadOverview();
      setNotice('Approved direct message pair added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add approved DM pair.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveDmAllowPair(userAId: string, userBId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/dm-allowlist', {
        method: 'DELETE',
        token,
        body: { userAId, userBId },
      });
      await loadOverview();
      setNotice('Removed approved direct message pair.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove approved DM pair.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadGlobalReaction(e: React.FormEvent) {
    e.preventDefault();
    if (!globalReactionFile) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await uploadCustomReaction(
        globalReactionFile,
        globalReactionName,
        null,
        token
      );
      setGlobalReactionName('');
      setGlobalReactionFile(null);
      if (globalReactionFileRef.current) globalReactionFileRef.current.value = '';
      await Promise.all([onRefreshCustomReactions(), loadOverview()]);
      setNotice(
        `Added global reaction :${created.name}: (${created.mediaKind}) — stored compressed at ${formatBytesClient(
          created.compressedSize
        )} (from ${formatBytesClient(created.originalSize)}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload global custom reaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCustomReaction(reactionId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/custom-reactions/${encodeURIComponent(reactionId)}`, {
        method: 'DELETE',
        token,
      });
      await Promise.all([onRefreshCustomReactions(), loadOverview()]);
      setNotice('Custom reaction deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete custom reaction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadBundle() {
    setBusy(true);
    setError(null);
    try {
      const blob = await fetchAuthorizedBlob('/api/admin/deploy-bundle', token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'relaynas-truenas-bundle.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(
        'Downloaded relaynas-truenas-bundle.zip (contains YAML, Dockerfile, one-command script, and source).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bundle download failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveUpdateSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        config: NasRuntimeConfig;
        status: AdminUpdateStatusResponse;
        autoUpdateComposeYaml: string;
      }>('/api/admin/updates', {
        method: 'PATCH',
        token,
        body: {
          githubRepo: githubRepo.trim(),
          autoUpdateWatchtower,
        },
      });
      setUpdateStatus(res.status);
      setGithubRepo(res.config.githubRepo || 'Sanddino00/RelayNAS');
      setAutoUpdateWatchtower(Boolean(res.config.autoUpdateWatchtower));
      setTruenasFiles((prev) =>
        prev ? { ...prev, autoUpdateComposeYaml: res.autoUpdateComposeYaml } : prev
      );
      setNotice('GitHub update settings saved and TrueNAS YAML refreshed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save GitHub update settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckUpdatesNow() {
    setCheckingUpdates(true);
    setError(null);
    try {
      const st = await apiRequest<AdminUpdateStatusResponse>('/api/admin/updates/status?force=1', {
        token,
      });
      setUpdateStatus(st);
      setNotice('Checked GitHub for the latest TrueNAS container and desktop builds.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check GitHub for updates.');
    } finally {
      setCheckingUpdates(false);
    }
  }

  function handleCopyActiveFile() {
    if (!truenasFiles) return;
    void copyTextToClipboard(truenasFiles[activeFileTab]);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 1800);
  }

  const navItems: Array<{
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Overview', icon: Server },
    { id: 'files', label: 'File Browser', icon: FolderOpen },
    { id: 'reactions', label: 'Global Reactions', icon: SmilePlus },
    { id: 'storage', label: 'Storage & NAS Paths', icon: HardDrive },
    { id: 'cleanup', label: 'Storage Cleanup', icon: Sparkles },
    { id: 'bandwidth', label: 'RAM, Bandwidth & Retention', icon: Gauge },
    { id: 'turn', label: 'Voice TURN Relay', icon: Radio },
    { id: 'users', label: 'Users & Servers', icon: Users },
    { id: 'deploy', label: 'TrueNAS & Updates', icon: Package },
  ];

  if (loadError) {
    return (
      <div className="min-h-screen bg-[var(--rn-bg-main)] text-[var(--rn-text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl bg-[var(--rn-bg-surface)] border border-[#DC2626]/40 p-6">
          <div className="flex items-center gap-2.5 text-[#EF4444]">
            <AlertTriangle className="w-5 h-5" />
            <h1 className="text-base font-semibold">Unable to Open Admin Console</h1>
          </div>
          <p className="mt-3 text-sm text-[var(--rn-text-secondary)] leading-relaxed">{loadError}</p>
          <button
            type="button"
            onClick={onReturnToChat}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Chat Workspace</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--rn-bg-main)] text-[var(--rn-text-primary)] flex flex-col md:flex-row">
      {/* Admin Sidebar */}
      <aside className="w-full md:w-64 bg-[var(--rn-bg-sidebar)] border-b md:border-b-0 md:border-r border-[var(--rn-border)] flex flex-col shrink-0">
        <div className="h-14 px-5 flex items-center justify-between border-b border-[var(--rn-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icons/icon-64.png"
              alt="RelayNAS"
              className="w-6 h-6 rounded-md object-cover ring-1 ring-[var(--rn-border)] shrink-0"
            />
            <span className="text-sm font-semibold text-[var(--rn-text-primary)] tracking-tight truncate">
              RelayNAS Admin
            </span>
          </div>
          <button
            type="button"
            onClick={onReturnToChat}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Chat App</span>
          </button>
        </div>

        <nav
          aria-label="Admin sections"
          className="p-3 flex md:flex-col gap-1 overflow-x-auto md:overflow-visible flex-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--rn-accent)] text-white'
                    : 'text-[var(--rn-text-muted)] hover:bg-[var(--rn-hover)] hover:text-[var(--rn-text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden md:block p-4 border-t border-[var(--rn-border)] text-xs text-[var(--rn-text-muted)]">
          <p className="text-[var(--rn-text-primary)] font-medium truncate">
            {currentUser.displayName}
          </p>
          <p className="mt-1 truncate">Administrator · Direct Access</p>
        </div>
      </aside>

      {/* Main Admin Viewport */}
      <main className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-6 border-b border-[var(--rn-border)] flex items-center justify-between gap-4 shrink-0">
          <div className="text-sm text-[var(--rn-text-muted)] flex items-center gap-2 min-w-0">
            <span className="truncate">TrueNAS Administration</span>
            <span aria-hidden="true">/</span>
            <span className="text-[var(--rn-text-primary)] font-medium truncate">
              {navItems.find((i) => i.id === section)?.label}
            </span>
          </div>

          {section !== 'deploy' && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadBundle}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download TrueNAS ZIP</span>
              </button>
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto p-6 max-w-6xl w-full space-y-6">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#EF4444]"
            >
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3.5 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#16A34A]">
              {notice}
            </div>
          )}

          {loading || !data ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* FILE BROWSER */}
              {section === 'files' && (
                <AdminFileBrowser
                  token={token}
                  onStorageMutated={() => void loadOverview()}
                />
              )}

              {/* OVERVIEW */}
              {section === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                      <p className="text-xs text-[var(--rn-text-muted)]">SQLite Database</p>
                      <p className="mt-2 text-2xl font-semibold text-[var(--rn-text-primary)] font-mono tabular-nums">
                        {formatBytesClient(data.stats.dbSizeBytes)}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--rn-text-muted)] font-mono truncate">
                        {data.stats.dbPath}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                      <p className="text-xs text-[var(--rn-text-muted)]">Compressed NAS Media</p>
                      <p className="mt-2 text-2xl font-semibold text-[var(--rn-text-primary)] font-mono tabular-nums">
                        {formatBytesClient(
                          data.stats.attachmentsCompressedBytes +
                            data.stats.customReactionsCompressedBytes +
                            data.stats.iconsCompressedBytes
                        )}
                      </p>
                      <p className="mt-1 text-[11px] text-[#16A34A] font-mono tabular-nums">
                        {data.stats.uniqueAttachmentFilesCount} unique file
                        {data.stats.uniqueAttachmentFilesCount === 1 ? '' : 's'} ·{' '}
                        {data.stats.deduplicatedCount > 0
                          ? `${data.stats.deduplicatedCount} deduped (${formatBytesClient(data.stats.deduplicatedSavedBytes)} saved) · `
                          : ''}
                        {data.stats.compressionPercent}% total savings
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                      <p className="text-xs text-[var(--rn-text-muted)]">Encrypted Messages</p>
                      <p className="mt-2 text-2xl font-semibold text-[var(--rn-text-primary)] font-mono tabular-nums">
                        {data.stats.totalMessages + data.stats.totalDmMessages}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                        {data.stats.totalMessages} channel · {data.stats.totalDmMessages} private DM
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)]">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-[var(--rn-text-muted)]">RAM Limiter & Usage</p>
                        <button
                          type="button"
                          onClick={() => setSection('bandwidth')}
                          className="text-[11px] font-medium text-[var(--rn-accent)] hover:underline"
                        >
                          Configure
                        </button>
                      </div>
                      <p className="mt-2 text-2xl font-semibold text-[var(--rn-text-primary)] font-mono tabular-nums">
                        {formatBytesClient(data.memory.rssBytes)}
                        <span className="text-xs font-normal text-[var(--rn-text-muted)]">
                          {' '}
                          / {data.memory.limitMb > 0 ? `${data.memory.limitMb} MB` : 'Unlimited'}
                        </span>
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                        Heap {formatBytesClient(data.memory.heapUsedBytes)} · Client cache{' '}
                        {data.memory.clientMediaCacheMaxMb} MB
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <section className="p-5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex flex-col justify-between space-y-4">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Disk Space & Cleanup Health
                        </h2>
                        <p className="mt-1.5 text-xs text-[var(--rn-text-secondary)] leading-relaxed">
                          Reclaim space on your TrueNAS dataset by purging orphaned uploads, stray
                          compressed files, unused reaction media, and compacting SQLite.
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-4 pt-3 border-t border-[var(--rn-border)]">
                        <span className="text-xs text-[var(--rn-text-muted)] font-mono tabular-nums">
                          Reclaimable now:{' '}
                          {formatBytesClient(cleanupPreview?.totalReclaimableBytes || 0)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSection('cleanup')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                          <span>Open Cleanup Tool</span>
                        </button>
                      </div>
                    </section>

                    <section className="p-5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex flex-col justify-between space-y-4">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Auto-Delete Retention Sweeper
                        </h2>
                        <p className="mt-1.5 text-xs text-[var(--rn-text-secondary)] leading-relaxed">
                          Global policy:{' '}
                          <span className="text-[var(--rn-text-primary)] font-medium">
                            {formatRetentionClient(data.config.globalAutoDeleteMinutes ?? 0)}
                          </span>
                          . Background sweeper runs every 30 seconds and deletes expired messages
                          along with their compressed NAS attachments.
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-4 pt-3 border-t border-[var(--rn-border)]">
                        <span className="text-xs text-[var(--rn-text-muted)] font-mono tabular-nums">
                          Purged this session: {data.stats.totalPurgedMessages}
                        </span>
                        <button
                          type="button"
                          onClick={handleRunSweep}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Run Retention Sweep</span>
                        </button>
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {/* STORAGE & NAS PATHS */}
              {section === 'storage' && (
                <form
                  onSubmit={handleSaveStorage}
                  className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-5 max-w-3xl"
                >
                  <div>
                    <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                      NAS Data Storage & Database Locations
                    </h2>
                    <p className="mt-1 text-xs text-[var(--rn-text-muted)]">
                      Configure exact file locations for the SQLite database and gzip-compressed
                      attachments, icons, and custom reactions folder.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="nas-zfs-path" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          TrueNAS App Directory
                        </label>
                        <input
                          id="nas-zfs-path"
                          type="text"
                          value={truenasDatasetPath}
                          onChange={(e) => setTruenasDatasetPath(e.target.value)}
                          placeholder="/mnt/big/big/TruenasApps/ComDC"
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="nas-port" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          TrueNAS Host Port
                        </label>
                        <input
                          id="nas-port"
                          type="number"
                          min={1024}
                          max={65535}
                          value={hostPort}
                          onChange={(e) => setHostPort(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>
                    </div>

                    {(() => {
                      const appRoot = (truenasDatasetPath || '/mnt/big/big/TruenasApps/ComDC')
                        .trim()
                        .replace(/\/+$/, '')
                        .replace(/\/data$/i, '') || '/mnt/big/big/TruenasApps/ComDC';
                      const hostDataRoot = `${appRoot}/data`;
                      return (
                        <div className="p-3 rounded-lg bg-[var(--rn-bg-primary)] border border-[var(--rn-border)] text-[11px] font-mono text-[var(--rn-text-secondary)] space-y-1">
                          <p className="font-sans text-[var(--rn-text-muted)]">
                            Folder layout on TrueNAS (app files in <code className="font-mono">{appRoot}</code>, persistent data inside <code className="font-mono">data/</code>):
                          </p>
                          <p className="truncate">Data Folder: {hostDataRoot}</p>
                          <p className="truncate">Database: {hostDataRoot}/db/relaynas.sqlite</p>
                          <p className="truncate">Attachments, Icons &amp; Reactions: {hostDataRoot}/attachments</p>
                          <p className="truncate">Config: {hostDataRoot}/config/.env</p>
                        </div>
                      );
                    })()}

                    <div className="pt-3 border-t border-[var(--rn-border)] space-y-4">
                      <p className="text-[11px] text-[var(--rn-text-muted)]">
                        Current server process paths (inside Docker on TrueNAS these automatically
                        resolve to <code className="font-mono">/data</code> mapped to your TrueNAS
                        host folder above; in cloud preview they point to this sandbox):
                      </p>

                      <div>
                        <label htmlFor="nas-data-dir" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Container Runtime Data Directory (DATA_DIR)
                        </label>
                        <input
                          id="nas-data-dir"
                          type="text"
                          required
                          value={dataDir}
                          onChange={(e) => setDataDir(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="nas-db-path" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Container SQLite Database Path (DB_PATH)
                        </label>
                        <input
                          id="nas-db-path"
                          type="text"
                          required
                          value={dbPath}
                          onChange={(e) => setDbPath(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="nas-att-dir" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Container Attachments &amp; Media Directory (ATTACHMENTS_DIR)
                        </label>
                        <input
                          id="nas-att-dir"
                          type="text"
                          required
                          value={attachmentsDir}
                          onChange={(e) => setAttachmentsDir(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                        <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
                          Attachments have no size or count limit. Custom reaction media supports
                          images, GIFs, and videos up to 100 MB, all stored gzip-compressed.
                        </p>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="nas-cf-url" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                        Cloudflare Tunnel Public URL (Optional)
                      </label>
                      <input
                        id="nas-cf-url"
                        type="text"
                        value={cloudflareTunnelUrl}
                        onChange={(e) => setCloudflareTunnelUrl(e.target.value)}
                        placeholder="https://chat.yourdomain.com"
                        className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-60"
                    >
                      {busy ? 'Saving...' : 'Save Storage Configuration'}
                    </button>
                  </div>
                </form>
              )}

              {/* ADMIN-ONLY STORAGE CLEANUP */}
              {section === 'cleanup' && (
                <div className="space-y-6 max-w-4xl">
                  <form
                    onSubmit={handleRunCleanup}
                    className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                          NAS Storage Cleanup & Database Compaction
                        </h2>
                        <p className="mt-1 text-xs text-[var(--rn-text-muted)]">
                          Free up disk space on your TrueNAS pool by clearing orphaned uploads,
                          stray compressed files, unused custom reactions, and vacuuming SQLite.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadCleanupPreview(Number(oldDays) || 30)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Rescan Disk</span>
                      </button>
                    </div>

                    {cleanupPreview && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                          <p className="text-[11px] text-[var(--rn-text-muted)]">Orphan Attachments</p>
                          <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[var(--rn-text-primary)]">
                            {formatBytesClient(cleanupPreview.orphanedAttachmentsBytes)}
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                            {cleanupPreview.orphanedAttachmentsCount} file{cleanupPreview.orphanedAttachmentsCount === 1 ? '' : 's'}
                          </p>
                        </div>

                        <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                          <p className="text-[11px] text-[var(--rn-text-muted)]">Stray Disk Files</p>
                          <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[var(--rn-text-primary)]">
                            {formatBytesClient(cleanupPreview.strayDiskFilesBytes)}
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                            {cleanupPreview.strayDiskFilesCount} untracked
                          </p>
                        </div>

                        <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                          <p className="text-[11px] text-[var(--rn-text-muted)]">Unused Reactions</p>
                          <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[var(--rn-text-primary)]">
                            {formatBytesClient(cleanupPreview.unusedCustomReactionsBytes)}
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                            {cleanupPreview.unusedCustomReactionsCount} unused
                          </p>
                        </div>

                        <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                          <p className="text-[11px] text-[var(--rn-text-muted)]">SQLite DB + WAL</p>
                          <p className="mt-1 text-base font-semibold font-mono tabular-nums text-[var(--rn-text-primary)]">
                            {formatBytesClient(cleanupPreview.dbSizeBytes)}
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] tabular-nums">
                            {cleanupPreview.expiredSessionsCount} expired session{cleanupPreview.expiredSessionsCount === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)] px-4">
                      <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Delete orphaned & unlinked attachments
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)]">
                            Removes uploaded files that were never attached to a message or whose message was deleted.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optOrphans}
                          onChange={(e) => setOptOrphans(e.target.checked)}
                          className="rounded"
                        />
                      </label>

                      <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Remove stray untracked files from NAS folders
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)]">
                            Deletes leftover `.gz` files in attachments, icons, and reactions directories not referenced in SQLite.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optStray}
                          onChange={(e) => setOptStray(e.target.checked)}
                          className="rounded"
                        />
                      </label>

                      <div className="py-3 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Prune attachments older than{' '}
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              aria-label="Attachment age threshold in days"
                              value={oldDays}
                              onChange={(e) => {
                                setOldDays(e.target.value);
                                void loadCleanupPreview(Number(e.target.value) || 30);
                              }}
                              className="w-16 mx-1 px-2 py-0.5 text-xs font-mono tabular-nums rounded bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)]"
                            />{' '}
                            days
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                            Currently matches {cleanupPreview?.oldAttachmentsCount || 0} attachment(s) (
                            {formatBytesClient(cleanupPreview?.oldAttachmentsBytes || 0)}).
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optOldAttachments}
                          onChange={(e) => setOptOldAttachments(e.target.checked)}
                          aria-label="Enable pruning old attachments"
                          className="rounded"
                        />
                      </div>

                      <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Purge unused custom reaction media
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)]">
                            Deletes custom image/GIF/video reactions that have zero uses on any channel or DM message.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optUnusedReactions}
                          onChange={(e) => setOptUnusedReactions(e.target.checked)}
                          className="rounded"
                        />
                      </label>

                      <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Run retention sweep & clear expired login sessions
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)]">
                            Purges expired messages per retention policy and removes expired session rows.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optRetentionSweep && optExpiredSessions}
                          onChange={(e) => {
                            setOptRetentionSweep(e.target.checked);
                            setOptExpiredSessions(e.target.checked);
                          }}
                          className="rounded"
                        />
                      </label>

                      <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                            Compact SQLite database (WAL truncate & VACUUM)
                          </p>
                          <p className="text-[11px] text-[var(--rn-text-muted)]">
                            Rebuilds the SQLite file to release empty pages back to the TrueNAS filesystem.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={optVacuum}
                          onChange={(e) => setOptVacuum(e.target.checked)}
                          className="rounded"
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-end gap-3">
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-xs font-medium text-white"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{busy ? 'Cleaning NAS Storage...' : 'Run Cleanup Now'}</span>
                      </button>
                    </div>
                  </form>

                  {cleanupLastResult && (
                    <section className="p-5 rounded-xl bg-[var(--rn-bg-surface)] border border-[#16A34A]/40 space-y-2 text-xs">
                      <h3 className="text-sm font-semibold text-[#16A34A]">
                        Last Cleanup Summary
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 font-mono tabular-nums">
                        <div>
                          <p className="text-[var(--rn-text-muted)] font-sans">Reclaimed Disk</p>
                          <p className="text-[var(--rn-text-primary)] font-semibold">
                            {formatBytesClient(cleanupLastResult.reclaimedDiskBytes)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[var(--rn-text-muted)] font-sans">Orphans / Stray</p>
                          <p className="text-[var(--rn-text-primary)] font-semibold">
                            {cleanupLastResult.deletedOrphanAttachments} / {cleanupLastResult.deletedStrayDiskFiles}
                          </p>
                        </div>
                        <div>
                          <p className="text-[var(--rn-text-muted)] font-sans">Reactions / Sessions</p>
                          <p className="text-[var(--rn-text-primary)] font-semibold">
                            {cleanupLastResult.deletedUnusedReactions} / {cleanupLastResult.deletedExpiredSessions}
                          </p>
                        </div>
                        <div>
                          <p className="text-[var(--rn-text-muted)] font-sans">DB Compacted</p>
                          <p className="text-[var(--rn-text-primary)] font-semibold">
                            {formatBytesClient(cleanupLastResult.dbBytesBefore)} →{' '}
                            {formatBytesClient(cleanupLastResult.dbBytesAfter)}
                          </p>
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* RAM LIMITER, BANDWIDTH & AUTO-DELETE RETENTION */}
              {section === 'bandwidth' && (
                <div className="space-y-6">
                  {/* In-App RAM Limiter */}
                  <form
                    onSubmit={(e) => handleSaveMemoryLimit(e)}
                    className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-[var(--rn-accent)]" />
                          <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                            In-App RAM Limiter
                          </h2>
                        </div>
                        <p className="mt-1 text-xs text-[var(--rn-text-muted)] max-w-2xl">
                          Caps RelayNAS memory pressure by shrinking SQLite caches, reducing stream
                          buffer sizes, pausing heavy uploads when near the limit, capping client
                          browser media cache, and syncing the Docker{' '}
                          <code className="font-mono text-[var(--rn-text-primary)]">
                            deploy.resources.limits.memory
                          </code>{' '}
                          value in your TrueNAS YAML.
                        </p>
                      </div>

                      <div className="text-right font-mono tabular-nums">
                        <p className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          {formatBytesClient(data.memory.rssBytes)}{' '}
                          <span className="text-xs font-normal text-[var(--rn-text-muted)]">
                            / {data.memory.limitMb > 0 ? `${data.memory.limitMb} MB` : 'Unlimited'}
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--rn-text-muted)]">
                          Heap {formatBytesClient(data.memory.heapUsedBytes)} · Client cache{' '}
                          {data.memory.clientMediaCacheMaxMb} MB
                        </p>
                      </div>
                    </div>

                    {/* Live RAM usage progress bar */}
                    {data.memory.limitMb > 0 && (
                      <div className="space-y-1.5">
                        <div className="h-2.5 w-full rounded-full bg-[var(--rn-bg-rail)] overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              data.memory.status === 'critical'
                                ? 'bg-[#EF4444]'
                                : data.memory.status === 'pressure'
                                ? 'bg-[#D97706]'
                                : 'bg-[var(--rn-accent)]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(2, data.memory.usagePercent))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--rn-text-muted)] font-mono tabular-nums">
                          <span>
                            {data.memory.usagePercent}% of {data.memory.limitMb} MB cap
                          </span>
                          <span>
                            Stream buffer: {Math.round(data.memory.recommendedStreamHighWaterMark / 1024)} KB · Status:{' '}
                            <span
                              className={
                                data.memory.status === 'critical'
                                  ? 'text-[#EF4444] font-semibold'
                                  : data.memory.status === 'pressure'
                                  ? 'text-[#D97706] font-semibold'
                                  : 'text-[#16A34A] font-semibold'
                              }
                            >
                              {data.memory.status}
                            </span>
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Quick RAM presets */}
                    <div className="flex flex-wrap items-center gap-2">
                      {[
                        { label: '256 MB', value: 256 },
                        { label: '512 MB', value: 512 },
                        { label: '1 GB', value: 1024 },
                        { label: '2 GB', value: 2048 },
                        { label: '4 GB', value: 4096 },
                        { label: 'Unlimited', value: 0 },
                      ].map((preset) => {
                        const active = Number(memoryLimitMb || 0) === preset.value;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setMemoryLimitMb(String(preset.value))}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              active
                                ? 'bg-[var(--rn-accent)] border-[var(--rn-accent)] text-white'
                                : 'bg-[var(--rn-bg-elevated)] border-[var(--rn-border)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div className="w-full sm:w-64">
                        <label
                          htmlFor="ram-limit-mb"
                          className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                        >
                          Custom RAM Limit (MB, 0 = Unlimited)
                        </label>
                        <input
                          id="ram-limit-mb"
                          type="number"
                          min={0}
                          max={65536}
                          step={64}
                          value={memoryLimitMb}
                          onChange={(e) => setMemoryLimitMb(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-xs font-medium text-white"
                      >
                        Apply RAM Limit
                      </button>
                    </div>
                  </form>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      onSubmit={handleSaveBandwidth}
                      className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-4"
                    >
                      <div className="flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-[var(--rn-accent)]" />
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Bandwidth Throttling
                        </h2>
                      </div>
                      <p className="text-xs text-[var(--rn-text-muted)]">
                        Protect your TrueNAS uplink and Cloudflare Tunnel bandwidth by throttling
                        attachment and custom reaction streams (0 = unlimited).
                      </p>

                      <div>
                        <label htmlFor="bw-global" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Global Bandwidth Cap (KB/s)
                        </label>
                        <input
                          id="bw-global"
                          type="number"
                          min={0}
                          max={1000000}
                          value={bandwidthLimitKbps}
                          onChange={(e) => setBandwidthLimitKbps(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="bw-per-conn" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Per-Connection Cap (KB/s)
                        </label>
                        <input
                          id="bw-per-conn"
                          type="number"
                          min={0}
                          max={1000000}
                          value={perConnectionLimitKbps}
                          onChange={(e) => setPerConnectionLimitKbps(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-mono tabular-nums rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                        >
                          Apply Bandwidth Limits
                        </button>
                      </div>
                    </form>

                    <form
                      onSubmit={handleSaveGlobalRetention}
                      className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-4"
                    >
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#D97706]" />
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Global Auto-Delete Policy
                        </h2>
                      </div>
                      <p className="text-xs text-[var(--rn-text-muted)]">
                        Automatically purge messages and compressed NAS files across all servers
                        unless overridden on a specific server or channel below.
                      </p>

                      <div>
                        <label htmlFor="ret-global" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5">
                          Default retention for all chats
                        </label>
                        <select
                          id="ret-global"
                          value={globalAutoDeleteMinutes}
                          onChange={(e) => setGlobalAutoDeleteMinutes(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        >
                          <option value="">Keep forever (disabled)</option>
                          {RETENTION_PRESETS.map((preset) => (
                            <option key={preset.minutes} value={String(preset.minutes)}>
                              {preset.label}
                            </option>
                          ))}
                          {globalAutoDeleteMinutes !== '' &&
                            Number(globalAutoDeleteMinutes) > 0 &&
                            !isPresetRetention(Number(globalAutoDeleteMinutes)) && (
                              <option value={globalAutoDeleteMinutes}>
                                Custom ({formatRetentionLong(Number(globalAutoDeleteMinutes))})
                              </option>
                            )}
                        </select>
                      </div>

                      <div className="flex items-center justify-between pt-2">
                        <button
                          type="button"
                          onClick={handleRunSweep}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] text-xs font-medium text-[var(--rn-text-primary)]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Sweep Now</span>
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white"
                        >
                          Save Global Policy
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Per-server & per-channel auto-deletion overrides */}
                  <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--rn-border)]">
                      <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                        Per-Server & Per-Channel Auto-Delete Rules
                      </h2>
                      <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                        Channel rules override server rules, which override the global policy.
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[var(--rn-border)] text-[var(--rn-text-muted)]">
                          <tr>
                            <th className="px-5 py-3 font-medium">Scope</th>
                            <th className="px-5 py-3 font-medium">Target</th>
                            <th className="px-5 py-3 font-medium text-right">Auto-Delete After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--rn-border)]">
                          {data.retentionOverrides.map((row) => (
                            <tr key={row.id} className="hover:bg-[var(--rn-hover)]">
                              <td className="px-5 py-3 text-[var(--rn-text-muted)] capitalize">
                                {row.scope}
                              </td>
                              <td className="px-5 py-3 text-[var(--rn-text-primary)] font-medium">
                                {row.serverName ? `${row.serverName} / ${row.targetName}` : row.targetName}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <select
                                  aria-label={`Auto-delete policy for ${row.targetName}`}
                                  value={row.autoDeleteMinutes === null ? '' : String(row.autoDeleteMinutes)}
                                  onChange={(e) =>
                                    handleUpdateOverrideRetention(row.scope, row.targetId, e.target.value)
                                  }
                                  className="px-2.5 py-1.5 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                                >
                                  <option value="">Inherit parent</option>
                                  <option value="0">Never delete</option>
                                  {RETENTION_PRESETS.map((preset) => (
                                    <option key={preset.minutes} value={String(preset.minutes)}>
                                      {preset.label}
                                    </option>
                                  ))}
                                  {row.autoDeleteMinutes !== null &&
                                    row.autoDeleteMinutes > 0 &&
                                    !isPresetRetention(row.autoDeleteMinutes) && (
                                      <option value={String(row.autoDeleteMinutes)}>
                                        Custom ({formatRetentionLong(row.autoDeleteMinutes)})
                                      </option>
                                    )}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {/* VOICE TURN RELAY (COTURN) */}
              {section === 'turn' && (
                <form
                  onSubmit={handleSaveTurn}
                  className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-5 max-w-3xl"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Radio className="w-4 h-4 text-[var(--rn-accent)]" />
                        <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                          Self-Hosted Voice TURN Relay (coturn)
                        </h2>
                      </div>
                      <p className="mt-1 text-xs text-[var(--rn-text-muted)] leading-relaxed">
                        Cloudflare Tunnels proxy HTTP/WebSocket traffic while WebRTC audio uses UDP.
                        Configuring a self-hosted TURN server ensures reliable audio-only voice
                        channels behind strict NATs or corporate firewalls, and appends a ready-to-run{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">coturn</code>{' '}
                        service to your TrueNAS YAML.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                      <input
                        id="turn-enabled"
                        type="checkbox"
                        checked={turnEnabled}
                        onChange={(e) => setTurnEnabled(e.target.checked)}
                        className="rounded"
                      />
                      <span className="text-xs font-medium text-[var(--rn-text-primary)]">
                        Enable TURN
                      </span>
                    </label>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="turn-urls"
                        className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                      >
                        TURN / TURNS Server URLs (comma-separated)
                      </label>
                      <input
                        id="turn-urls"
                        type="text"
                        value={turnUrls}
                        onChange={(e) => setTurnUrls(e.target.value)}
                        placeholder="turn:turn.yourdomain.com:3478,turns:turn.yourdomain.com:5349"
                        className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="turn-realm"
                          className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                        >
                          TURN Realm
                        </label>
                        <input
                          id="turn-realm"
                          type="text"
                          value={turnRealm}
                          onChange={(e) => setTurnRealm(e.target.value)}
                          placeholder="relaynas.local"
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="turn-username"
                          className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                        >
                          TURN Username
                        </label>
                        <input
                          id="turn-username"
                          type="text"
                          value={turnUsername}
                          onChange={(e) => setTurnUsername(e.target.value)}
                          placeholder="relaynas"
                          className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="turn-credential"
                        className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                      >
                        TURN Credential / Shared Secret
                      </label>
                      <input
                        id="turn-credential"
                        type="password"
                        value={turnCredential}
                        onChange={(e) => setTurnCredential(e.target.value)}
                        placeholder="Set strong TURN password (not embedded in exported YAML)"
                        className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                      />
                      <p className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
                        Exported{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">
                          docker-compose.truenas.yaml
                        </code>{' '}
                        uses{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">
                          ${'{RELAYNAS_TURN_SECRET:-}'}
                        </code>{' '}
                        so your secret stays in your local{' '}
                        <code className="font-mono">.env</code> file.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--rn-border)]">
                    <button
                      type="button"
                      onClick={() => setSection('deploy')}
                      className="text-xs text-[var(--rn-accent)] hover:underline"
                    >
                      Preview TrueNAS YAML →
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-60"
                    >
                      {busy ? 'Saving...' : 'Save TURN Configuration'}
                    </button>
                  </div>
                </form>
              )}

              {/* USERS & SERVERS RBAC */}
              {section === 'users' && (
                <div className="space-y-6">
                  {/* Admin-Only Account Provisioning */}
                  <form
                    onSubmit={handleCreateUser}
                    className="p-5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[var(--rn-accent)]" />
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Create Account (Admin Only)
                        </h2>
                        <p className="text-xs text-[var(--rn-text-muted)]">
                          Public registration is disabled. Provision new accounts here and assign{' '}
                          <strong className="text-[var(--rn-text-secondary)]">User</strong>,{' '}
                          <strong className="text-[var(--rn-text-secondary)]">User+</strong> (can
                          create servers), or{' '}
                          <strong className="text-[var(--rn-text-secondary)]">Administrator</strong>.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label
                          htmlFor="admin-create-username"
                          className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                        >
                          Username
                        </label>
                        <input
                          id="admin-create-username"
                          type="text"
                          required
                          minLength={3}
                          maxLength={32}
                          value={newUsername}
                          onChange={(e) => setNewUsername(e.target.value)}
                          placeholder="alex"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-create-displayname"
                          className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                        >
                          Display name
                        </label>
                        <input
                          id="admin-create-displayname"
                          type="text"
                          value={newDisplayName}
                          onChange={(e) => setNewDisplayName(e.target.value)}
                          placeholder="Alex Rivera"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-create-email"
                          className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                        >
                          Email <span className="text-[var(--rn-text-muted)] font-normal">(optional)</span>
                        </label>
                        <input
                          id="admin-create-email"
                          type="email"
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          placeholder="Optional"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-create-password"
                          className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                        >
                          Initial password
                        </label>
                        <input
                          id="admin-create-password"
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min 8 chars"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-create-role"
                          className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                        >
                          Global role
                        </label>
                        <select
                          id="admin-create-role"
                          value={newGlobalRole}
                          onChange={(e) => setNewGlobalRole(e.target.value as GlobalRole)}
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                        >
                          <option value="user">User</option>
                          <option value="user_plus">User+ (Create Servers)</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-60 text-xs font-medium text-white"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{busy ? 'Creating...' : 'Create Account'}</span>
                      </button>
                    </div>
                  </form>

                  <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--rn-border)]">
                      <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                        Accounts &amp; Global Roles
                      </h2>
                      <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                        Administrators manage accounts and this console. User+ accounts can create
                        and own encrypted servers. Standard Users join via invites and DM members.
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[var(--rn-border)] text-[var(--rn-text-muted)]">
                          <tr>
                            <th className="px-5 py-3 font-medium">User</th>
                            <th className="px-5 py-3 font-medium">E2EE Key Fingerprint</th>
                            <th className="px-5 py-3 font-medium">Global Role</th>
                            <th className="px-5 py-3 font-medium text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--rn-border)]">
                          {data.users.map((u) => {
                            const isSelf = u.id === currentUser.id;
                            return (
                              <tr key={u.id} className="hover:bg-[var(--rn-hover)]">
                                <td className="px-5 py-3">
                                  <p className="text-[var(--rn-text-primary)] font-medium">
                                    {u.displayName}
                                  </p>
                                  <p className="text-[var(--rn-text-muted)]">
                                    @{u.username}
                                    {u.email ? ` · ${u.email}` : ''}
                                  </p>
                                </td>
                                <td className="px-5 py-3 font-mono text-[var(--rn-text-muted)] tabular-nums">
                                  {u.keyFingerprint || 'Room-key ready'}
                                </td>
                                <td className="px-5 py-3">
                                  <select
                                    aria-label={`Global role for ${u.username}`}
                                    disabled={isSelf || busy}
                                    value={u.globalRole}
                                    onChange={(e) =>
                                      handleUpdateUser(u.id, {
                                        globalRole: e.target.value as GlobalRole,
                                      })
                                    }
                                    className="px-2.5 py-1.5 rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] disabled:opacity-50"
                                  >
                                    <option value="user">User</option>
                                    <option value="user_plus">User+ (Server Creator)</option>
                                    <option value="admin">Administrator</option>
                                  </select>
                                </td>
                                <td className="px-5 py-3 text-right">
                                  {isSelf ? (
                                    <span className="text-[#16A34A]">Current Admin</span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        handleUpdateUser(u.id, {
                                          status: u.status === 'active' ? 'suspended' : 'active',
                                        })
                                      }
                                      className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                                        u.status === 'active'
                                          ? 'text-[#EF4444] hover:bg-[#DC2626]/15'
                                          : 'text-[#16A34A] hover:bg-[#16A34A]/15'
                                      }`}
                                    >
                                      {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Direct Message Access Control */}
                  <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--rn-border)] flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                          Direct Message Access Control
                        </h2>
                        <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
                          When restricted, non-admin users can only open or send direct messages to
                          explicitly approved users below. Administrators can always DM anyone.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0">
                        <span className="text-xs font-medium text-[var(--rn-text-secondary)]">
                          {dmRestricted ? 'Restricted to allowlist' : 'Open to all users'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={dmRestricted}
                          aria-label="Restrict direct messages to approved pairs"
                          disabled={busy}
                          onClick={() => void handleToggleDmRestricted(!dmRestricted)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            dmRestricted ? 'bg-[var(--rn-accent)]' : 'bg-[var(--rn-bg-elevated)]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              dmRestricted ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </label>
                    </div>

                    <div className="p-5 space-y-4">
                      <form
                        onSubmit={handleAddDmAllowPair}
                        className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                      >
                        <div>
                          <label
                            htmlFor="dm-allow-user-a"
                            className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                          >
                            First user
                          </label>
                          <select
                            id="dm-allow-user-a"
                            value={dmAllowUserA}
                            onChange={(e) => setDmAllowUserA(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                          >
                            <option value="">Select user…</option>
                            {data.users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.displayName} (@{u.username})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="dm-allow-user-b"
                            className="block text-[11px] font-medium text-[var(--rn-text-secondary)] mb-1"
                          >
                            Second user
                          </label>
                          <select
                            id="dm-allow-user-b"
                            value={dmAllowUserB}
                            onChange={(e) => setDmAllowUserB(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                          >
                            <option value="">Select user…</option>
                            {data.users
                              .filter((u) => u.id !== dmAllowUserA)
                              .map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.displayName} (@{u.username})
                                </option>
                              ))}
                          </select>
                        </div>

                        <button
                          type="submit"
                          disabled={busy || !dmAllowUserA || !dmAllowUserB}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white"
                        >
                          <span>Allow DM Pair</span>
                        </button>
                      </form>

                      {(data.dmAllowlist || []).length === 0 ? (
                        <p className="text-xs text-[var(--rn-text-muted)]">
                          No approved DM pairs configured yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--rn-border)] rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-main)]">
                          {(data.dmAllowlist || []).map((pair) => (
                            <div
                              key={`${pair.userAId}:${pair.userBId}`}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-[var(--rn-text-primary)]">
                                  {pair.userADisplayName}
                                </span>{' '}
                                <span className="text-[var(--rn-text-muted)]">
                                  (@{pair.userAUsername})
                                </span>
                                <span className="mx-2 text-[var(--rn-text-muted)]">↔</span>
                                <span className="font-medium text-[var(--rn-text-primary)]">
                                  {pair.userBDisplayName}
                                </span>{' '}
                                <span className="text-[var(--rn-text-muted)]">
                                  (@{pair.userBUsername})
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRemoveDmAllowPair(pair.userAId, pair.userBId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[#EF4444] hover:bg-[#DC2626]/15 text-xs shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remove</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--rn-border)]">
                      <h2 className="text-sm font-semibold text-[var(--rn-text-primary)]">
                        Hosted Servers
                      </h2>
                    </div>
                    {data.servers.length === 0 ? (
                      <div className="px-5 py-6 text-xs text-[var(--rn-text-muted)]">
                        No servers have been created yet. Return to the Chat App and click{' '}
                        <strong className="text-[var(--rn-text-primary)]">+</strong> to create your
                        first encrypted server.
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--rn-border)]">
                        {data.servers.map((srv) => (
                          <div
                            key={srv.id}
                            className="px-5 py-3.5 flex items-center justify-between gap-4"
                          >
                            <div>
                              <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                                {srv.name}
                              </p>
                              <p className="text-xs text-[var(--rn-text-muted)] font-mono tabular-nums mt-0.5">
                                {srv.channels.length} channels · {srv.memberCount} members · Invite{' '}
                                {srv.inviteCode}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteServer(srv.id)}
                              aria-label={`Delete server ${srv.name}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-[#EF4444] hover:bg-[#DC2626]/15"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* TRUENAS DEPLOYMENT & GITHUB AUTO-UPDATES */}
              {section === 'deploy' && truenasFiles && (
                <div className="space-y-6">
                  {/* GitHub Auto-Update & Watchtower Control Center */}
                  <section
                    data-testid="admin-autoupdate-card"
                    className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/40 space-y-5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div>
                        <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                          GitHub Builds &amp; TrueNAS Updates (Zero Shell Commands)
                        </h2>
                        <p className="mt-1 text-xs text-[var(--rn-text-secondary)] max-w-2xl leading-relaxed">
                          Push changes to your GitHub repository and GitHub Actions compiles your{' '}
                          <strong className="text-[var(--rn-text-primary)]">TrueNAS Docker image</strong> (
                          <code className="font-mono text-[var(--rn-text-primary)]">
                            {updateStatus?.ghcrImage || `ghcr.io/${githubRepo.toLowerCase()}:latest`}
                          </code>
                          ) and{' '}
                          <strong className="text-[var(--rn-text-primary)]">Desktop App binaries</strong>. Paste{' '}
                          <code className="font-mono text-[var(--rn-text-primary)]">
                            docker-compose.truenas-github.yaml
                          </code>{' '}
                          below into TrueNAS <strong>Apps → Discover → Install via YAML</strong> once. Whenever you
                          want to apply a new build, update manually from the{' '}
                          <strong className="text-[var(--rn-text-primary)]">TrueNAS Apps screen</strong> (click{' '}
                          <strong>Update</strong> or <strong>Edit → Save</strong>) — no shell commands, no unexpected
                          background restarts, and{' '}
                          <code className="font-mono text-[var(--rn-text-primary)]">data/</code> stays untouched.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCheckUpdatesNow()}
                        disabled={checkingUpdates || busy}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`} />
                        <span>{checkingUpdates ? 'Checking...' : 'Check GitHub Now'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                        <p className="text-[11px] text-[var(--rn-text-muted)]">Running Server Build</p>
                        <p className="mt-1 text-sm font-semibold font-mono text-[var(--rn-text-primary)]">
                          v{updateStatus?.serverVersion || '2.5.0'}{' '}
                          <span className="text-xs font-normal text-[var(--rn-text-muted)]">
                            ({(updateStatus?.buildSha || 'local').slice(0, 7)})
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--rn-text-muted)] truncate">
                          {updateStatus?.serverUpdateAvailable
                            ? 'Newer GitHub commit available'
                            : updateStatus?.latestCommitSha
                              ? `GitHub main: ${updateStatus.latestCommitSha.slice(0, 7)}`
                              : 'Waiting for first GitHub push'}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                        <p className="text-[11px] text-[var(--rn-text-muted)]">Desktop App Shell</p>
                        <p className="mt-1 text-sm font-semibold font-mono text-[var(--rn-text-primary)]">
                          v{updateStatus?.desktopShellVersion || '2.5.5'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--rn-text-muted)] truncate">
                          {updateStatus?.latestDesktopRelease
                            ? `Published ${updateStatus.latestDesktopRelease.tag} (${updateStatus.latestDesktopRelease.assets.length} OS binaries)`
                            : 'Auto-builds on GitHub push'}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                        <p className="text-[11px] text-[var(--rn-text-muted)]">Container Image (GHCR)</p>
                        <p className="mt-1 text-xs font-semibold font-mono text-[var(--rn-text-primary)] truncate">
                          {updateStatus?.ghcrImage || `ghcr.io/${githubRepo.toLowerCase()}:latest`}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--rn-text-muted)]">
                          {autoUpdateWatchtower
                            ? 'Watchtower auto-updates every 5 min'
                            : 'Manual update via TrueNAS Apps screen'}
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleSaveUpdateSettings} className="space-y-4 pt-2 border-t border-[var(--rn-border)]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                        <div>
                          <label
                            htmlFor="admin-github-repo"
                            className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1.5"
                          >
                            GitHub Repository (owner/repo or URL)
                          </label>
                          <input
                            id="admin-github-repo"
                            type="text"
                            required
                            value={githubRepo}
                            onChange={(e) => setGithubRepo(e.target.value)}
                            placeholder="Sanddino00/RelayNAS"
                            className="w-full px-3.5 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                          />
                        </div>

                        <label className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] cursor-pointer">
                          <div>
                            <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                              Optional: Auto-Update in Background (Watchtower)
                            </p>
                            <p className="text-[11px] text-[var(--rn-text-muted)]">
                              Leave unchecked to update manually from the TrueNAS Apps screen
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoUpdateWatchtower}
                            onChange={(e) => setAutoUpdateWatchtower(e.target.checked)}
                            aria-label="Optional: Auto-Update in Background (Watchtower)"
                            className="rounded"
                          />
                        </label>
                      </div>

                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <a
                          href={`https://github.com/${githubRepo.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '')}/actions`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[var(--rn-accent)] hover:underline"
                        >
                          Open GitHub Actions Build Dashboard →
                        </a>
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-60"
                        >
                          {busy ? 'Saving...' : 'Save Update Settings'}
                        </button>
                      </div>
                    </form>
                  </section>

                  <section className="p-6 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                        Offline / Local TrueNAS Deployment ZIP (Fallback)
                      </h2>
                      <p className="mt-1 text-xs text-[var(--rn-text-secondary)] max-w-2xl leading-relaxed">
                        Prefer building locally without GitHub? Download the clean ZIP containing{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">
                          docker-compose.truenas-github.yaml
                        </code>
                        ,{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">
                          docker-compose.truenas.yaml
                        </code>
                        ,{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">Dockerfile</code>,{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">deploy-truenas.sh</code>,
                        and source code — with <strong>zero bundled databases or demo data</strong>.
                        All persistent data stays inside{' '}
                        <code className="font-mono text-[var(--rn-text-primary)]">
                          {(data.config.truenasDatasetPath || '/mnt/big/big/TruenasApps/ComDC').replace(/\/+$/, '').replace(/\/data$/i, '')}/data
                        </code>
                        .
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadBundle}
                      disabled={busy}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download TrueNAS ZIP</span>
                    </button>
                  </section>

                  {(() => {
                    const appRoot =
                      (data.config.truenasDatasetPath || '/mnt/big/big/TruenasApps/ComDC')
                        .trim()
                        .replace(/\/+$/, '')
                        .replace(/\/data$/i, '') || '/mnt/big/big/TruenasApps/ComDC';
                    const buildCommand = `sudo docker build -t relaynas:local ${appRoot}`;
                    const deployCommand = `cd ${appRoot} && sudo bash deploy-truenas.sh`;
                    return (
                      <section className="p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-[var(--rn-text-primary)]">
                                Local Build Fallback — TrueNAS Shell Commands (Not Needed When Using GitHub YAML Above)
                              </p>
                              <p className="text-[11px] text-[var(--rn-text-muted)]">
                                Only required if you build <code className="font-mono">relaynas:local</code> manually instead of pulling from GitHub Container Registry.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void copyTextToClipboard(buildCommand);
                                setCopiedBuildCmd(true);
                                setTimeout(() => setCopiedBuildCmd(false), 1800);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-elevated)] text-xs text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                            >
                              {copiedBuildCmd ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedBuildCmd ? 'Copied' : 'Copy Build Cmd'}</span>
                            </button>
                          </div>
                          <pre className="px-3.5 py-2.5 rounded-lg overflow-x-auto text-xs font-mono text-[var(--rn-text-primary)] bg-[var(--rn-bg-rail)] border border-[var(--rn-border)]">
                            <code>{buildCommand}</code>
                          </pre>
                        </div>

                        <div className="pt-3 border-t border-[var(--rn-border)] space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-[var(--rn-text-primary)]">
                                One-Command Local Shell Deploy
                              </p>
                              <p className="text-[11px] text-[var(--rn-text-muted)]">
                                Builds and restarts RelayNAS locally from <code className="font-mono">{appRoot}</code>.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void copyTextToClipboard(deployCommand);
                                setCopiedCmd(true);
                                setTimeout(() => setCopiedCmd(false), 1800);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-elevated)] text-xs text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                            >
                              {copiedCmd ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedCmd ? 'Copied' : 'Copy Shell Cmd'}</span>
                            </button>
                          </div>
                          <pre className="px-3.5 py-2.5 rounded-lg overflow-x-auto text-xs font-mono text-[var(--rn-text-primary)] bg-[var(--rn-bg-rail)] border border-[var(--rn-border)]">
                            <code>{deployCommand}</code>
                          </pre>
                        </div>
                      </section>
                    );
                  })()}

                  <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden">
                    <div className="px-4 pt-3 flex items-center justify-between gap-4 border-b border-[var(--rn-border)]">
                      <div className="flex items-center gap-4 overflow-x-auto">
                        {(
                          [
                            ['autoUpdateComposeYaml', 'docker-compose.truenas-github.yaml'],
                            ['composeYaml', 'docker-compose.truenas.yaml'],
                            ['deployScript', 'deploy-truenas.sh'],
                            ['dockerfile', 'Dockerfile'],
                            ['dockerignore', '.dockerignore'],
                            ['envTemplate', '.env.example'],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setActiveFileTab(key)}
                            className={`pb-2.5 text-xs font-mono border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                              activeFileTab === key
                                ? 'border-[var(--rn-accent)] text-[var(--rn-text-primary)]'
                                : 'border-transparent text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyActiveFile}
                        className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--rn-bg-elevated)] text-xs text-[var(--rn-text-primary)] whitespace-nowrap shrink-0"
                      >
                        {copiedFile ? (
                          <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedFile ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>

                    <pre
                      data-testid="truenas-yaml-preview"
                      className="p-5 overflow-x-auto text-xs font-mono leading-relaxed text-[var(--rn-text-secondary)] bg-[var(--rn-bg-rail)]"
                    >
                      <code>{truenasFiles[activeFileTab]}</code>
                    </pre>
                  </section>
                </div>
              )}

              {/* GLOBAL CUSTOM REACTIONS */}
              {section === 'reactions' && (() => {
                const globalReactions = customReactions.filter((r) => r.serverId === null);
                const serverReactions = customReactions.filter((r) => r.serverId !== null);
                const serverNameById = new Map((data?.servers || []).map((s) => [s.id, s.name]));
                return (
                  <div className="space-y-6" data-testid="admin-global-reactions-section">
                    <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-6">
                      <div className="flex items-center gap-2.5">
                        <Globe className="w-4 h-4 text-[var(--rn-accent)]" />
                        <h2 className="text-base font-semibold text-[var(--rn-text-primary)]">
                          Upload Global Custom Reaction
                        </h2>
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--rn-text-muted)] leading-relaxed">
                        Global reactions are available to every user across all servers, forums, and private messages. Supports PNG, JPG, WebP, AVIF, GIF, and MP4/WebM/MOV/OGG up to{' '}
                        <span className="font-mono text-[var(--rn-text-primary)]">100 MB</span> (gzip-compressed on NAS).
                      </p>

                      <form onSubmit={handleUploadGlobalReaction} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-4">
                          <label htmlFor="admin-global-cr-name" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1">
                            Shortcode name
                          </label>
                          <input
                            id="admin-global-cr-name"
                            data-testid="admin-global-reaction-name"
                            type="text"
                            value={globalReactionName}
                            onChange={(e) => setGlobalReactionName(e.target.value)}
                            placeholder="e.g. truenas_gg"
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label htmlFor="admin-global-cr-file" className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1">
                            Media file (max 100 MB)
                          </label>
                          <input
                            ref={globalReactionFileRef}
                            id="admin-global-cr-file"
                            data-testid="admin-global-reaction-file"
                            type="file"
                            required
                            accept="image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,video/ogg"
                            onChange={(e) => setGlobalReactionFile(e.target.files?.[0] || null)}
                            className="w-full text-xs text-[var(--rn-text-secondary)] file:mr-2.5 file:px-3 file:py-1.5 file:rounded-md file:border-0 file:bg-[var(--rn-bg-elevated)] file:text-[var(--rn-text-primary)] file:text-xs"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <button
                            type="submit"
                            data-testid="admin-global-reaction-submit"
                            disabled={busy || !globalReactionFile}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] disabled:opacity-50 text-xs font-medium text-white"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{busy ? 'Uploading...' : 'Upload Global'}</span>
                          </button>
                        </div>
                      </form>
                    </section>

                    <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-6">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-3">
                        Global Reactions ({globalReactions.length})
                      </h3>
                      {globalReactions.length === 0 ? (
                        <p className="text-xs text-[var(--rn-text-muted)]">
                          No global custom reactions uploaded yet. Upload an image, GIF, or video clip above to make it available everywhere.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {globalReactions.map((r) => (
                            <div
                              key={r.id}
                              data-testid={`admin-global-reaction-card-${r.name}`}
                              className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <CustomReactionMedia reaction={r} token={token} sizeClass="w-10 h-10" />
                                <div className="min-w-0">
                                  <p className="text-xs font-mono font-medium text-[var(--rn-text-primary)] truncate">
                                    :{r.name}:
                                  </p>
                                  <p className="text-[11px] text-[var(--rn-text-muted)] font-mono tabular-nums">
                                    GLOBAL · {r.mediaKind.toUpperCase()} · {formatBytesClient(r.compressedSize)} gz
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteCustomReaction(r.id)}
                                aria-label={`Delete global reaction ${r.name}`}
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/15 shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {serverReactions.length > 0 && (
                      <section className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-6">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] mb-3">
                          Server-Scoped Reactions ({serverReactions.length})
                        </h3>
                        <p className="text-xs text-[var(--rn-text-muted)] mb-3">
                          Server reactions are usable by members of that server and by administrators across all servers and DMs.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {serverReactions.map((r) => (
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
                                  <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
                                    {serverNameById.get(r.serverId || '') || 'Server'} · {formatBytesClient(r.compressedSize)} gz
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteCustomReaction(r.id)}
                                aria-label={`Delete custom reaction ${r.name}`}
                                className="p-1.5 rounded-md text-[var(--rn-text-muted)] hover:text-[#EF4444] hover:bg-[#DC2626]/15 shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
