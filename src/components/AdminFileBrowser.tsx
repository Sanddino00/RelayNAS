import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileAudio,
  FileText,
  FileVideo,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  MessageSquare,
  RefreshCw,
  Search,
  Server,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, fetchAuthorizedBlob, formatBytesClient } from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';

type AttachmentCategory = 'image' | 'video' | 'audio' | 'document' | 'archive' | 'other';
type AttachmentScope = 'channel' | 'dm' | 'staged';
type AttachmentSort = 'newest' | 'oldest' | 'largest' | 'smallest' | 'name';

interface AdminAttachmentItem {
  id: string;
  originalName: string;
  mimeType: string;
  category: AttachmentCategory;
  canInlinePreview: boolean;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  sha256: string;
  storedFilename: string;
  storageMode: 'brotli' | 'gzip' | 'raw';
  createdAt: number;
  uploaderId: string;
  uploaderUsername: string;
  uploaderDisplayName: string;
  uploaderAvatarColor: string;
  scopeType: AttachmentScope;
  serverId: string | null;
  serverName: string | null;
  channelId: string | null;
  channelName: string | null;
  forumThreadId: string | null;
  forumThreadTitle: string | null;
  dmThreadId: string | null;
  dmParticipants: string | null;
  messageId: string | null;
  fileExistsOnDisk: boolean;
  sharedBlobCount: number;
}

interface AdminAttachmentsResponse {
  items: AdminAttachmentItem[];
  summary: {
    totalCount: number;
    filteredCount: number;
    totalOriginalBytes: number;
    totalCompressedBytes: number;
    uniqueDiskBytes: number;
    missingOnDiskCount: number;
    categoryCounts: Record<AttachmentCategory, number>;
  };
  facets: {
    servers: Array<{ id: string; name: string }>;
    uploaders: Array<{ id: string; username: string; displayName: string }>;
  };
  limit: number;
  offset: number;
}

interface AdminFileBrowserProps {
  token: string;
  onStorageMutated?: () => void;
}

const PAGE_SIZE = 48;

const CATEGORY_TABS: Array<{ id: 'all' | AttachmentCategory; label: string }> = [
  { id: 'all', label: 'All Files' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'audio', label: 'Audio' },
  { id: 'document', label: 'Documents' },
  { id: 'archive', label: 'Archives' },
  { id: 'other', label: 'Other' },
];

function CategoryIcon({
  category,
  className = 'w-5 h-5',
}: {
  category: AttachmentCategory;
  className?: string;
}) {
  switch (category) {
    case 'image':
      return <ImageIcon className={`${className} text-sky-400`} />;
    case 'video':
      return <FileVideo className={`${className} text-violet-400`} />;
    case 'audio':
      return <FileAudio className={`${className} text-emerald-400`} />;
    case 'document':
      return <FileText className={`${className} text-amber-400`} />;
    case 'archive':
      return <Archive className={`${className} text-orange-400`} />;
    default:
      return <FileIcon className={`${className} text-[var(--rn-text-muted)]`} />;
  }
}

function formatDateShort(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatScopeLocation(item: AdminAttachmentItem): string {
  if (item.scopeType === 'channel') {
    const ch = item.channelName ? `#${item.channelName}` : 'Channel';
    if (item.forumThreadTitle) {
      return `${item.serverName || 'Server'} · ${ch} · ${item.forumThreadTitle}`;
    }
    return item.serverName ? `${item.serverName} · ${ch}` : ch;
  }
  if (item.scopeType === 'dm') {
    return item.dmParticipants ? `DM · ${item.dmParticipants}` : 'Direct Message';
  }
  return 'Staged / Unattached';
}

export function AdminFileBrowser({ token, onStorageMutated }: AdminFileBrowserProps) {
  const [response, setResponse] = useState<AdminAttachmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters & view state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState<'all' | AttachmentCategory>('all');
  const [scope, setScope] = useState<'all' | AttachmentScope>('all');
  const [serverId, setServerId] = useState('');
  const [uploaderId, setUploaderId] = useState('');
  const [sort, setSort] = useState<AttachmentSort>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [offset, setOffset] = useState(0);

  // Selection & delete confirmation
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Lazy-loaded image thumbnails keyed by attachment ID
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbsRef = useRef<Record<string, string>>({});

  // Inspector / Preview modal
  const [previewItem, setPreviewItem] = useState<AdminAttachmentItem | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewTextContent, setPreviewTextContent] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setOffset(0);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchAttachments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedQuery) qs.set('q', debouncedQuery);
      if (category !== 'all') qs.set('category', category);
      if (scope !== 'all') qs.set('scope', scope);
      if (serverId) qs.set('serverId', serverId);
      if (uploaderId) qs.set('uploaderId', uploaderId);
      qs.set('sort', sort);
      qs.set('limit', String(PAGE_SIZE));
      qs.set('offset', String(offset));

      const data = await apiRequest<AdminAttachmentsResponse>(
        `/api/admin/attachments?${qs.toString()}`,
        { token }
      );
      setResponse(data);
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attachments.');
    } finally {
      setLoading(false);
    }
  }, [token, debouncedQuery, category, scope, serverId, uploaderId, sort, offset]);

  useEffect(() => {
    void fetchAttachments();
  }, [fetchAttachments]);

  // Revoke all thumbnail object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of Object.values(thumbsRef.current)) {
        URL.revokeObjectURL(url);
      }
      thumbsRef.current = {};
    };
  }, []);

  // Load safe raster image thumbnails for the current page
  useEffect(() => {
    let cancelled = false;
    const items = response?.items || [];
    const imageItems = items.filter(
      (item) => item.category === 'image' && item.canInlinePreview && item.fileExistsOnDisk
    );

    const activeIds = new Set(imageItems.map((i) => i.id));
    // Revoke thumbnails not on current page to keep browser RAM tiny
    const nextThumbs: Record<string, string> = {};
    for (const [id, url] of Object.entries(thumbsRef.current)) {
      if (activeIds.has(id)) {
        nextThumbs[id] = url;
      } else {
        URL.revokeObjectURL(url);
      }
    }
    thumbsRef.current = nextThumbs;
    setThumbs({ ...nextThumbs });

    const missing = imageItems.filter((item) => !nextThumbs[item.id]);
    if (missing.length === 0) return;

    (async () => {
      for (const item of missing) {
        if (cancelled) break;
        try {
          const blob = await fetchAuthorizedBlob(
            `/api/admin/attachments/${encodeURIComponent(item.id)}/content?inline=1`,
            token
          );
          if (cancelled) break;
          const url = URL.createObjectURL(blob);
          thumbsRef.current[item.id] = url;
          setThumbs((prev) => ({ ...prev, [item.id]: url }));
        } catch {
          // ignore individual thumbnail errors
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [response, token]);

  // Load full preview when previewItem changes
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    setPreviewBlobUrl(null);
    setPreviewTextContent(null);
    setPreviewError(null);
    setCopiedHash(false);

    if (!previewItem || !previewItem.fileExistsOnDisk || !previewItem.canInlinePreview) {
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    (async () => {
      try {
        const blob = await fetchAuthorizedBlob(
          `/api/admin/attachments/${encodeURIComponent(previewItem.id)}/content?inline=1`,
          token
        );
        if (cancelled) return;
        const lowerMime = previewItem.mimeType.split(';')[0].trim().toLowerCase();
        if (lowerMime === 'text/plain') {
          const slice = blob.slice(0, 256 * 1024);
          const text = await slice.text();
          if (!cancelled) {
            setPreviewTextContent(
              blob.size > 256 * 1024
                ? `${text}\n\n... (Preview truncated at 256 KB — click Download for full file)`
                : text
            );
          }
        } else {
          createdUrl = URL.createObjectURL(blob);
          setPreviewBlobUrl(createdUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : 'Unable to load preview.');
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [previewItem, token]);

  async function handleDownload(item: AdminAttachmentItem) {
    setError(null);
    try {
      const blob = await fetchAuthorizedBlob(
        `/api/admin/attachments/${encodeURIComponent(item.id)}/content`,
        token
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.originalName || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  }

  async function handleDeleteSingle(item: AdminAttachmentItem) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        unlinkedFile: boolean;
        reclaimedBytes: number;
      }>(`/api/admin/attachments/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDeleteId(null);
      if (previewItem?.id === item.id) {
        setPreviewItem(null);
      }
      setNotice(
        res.unlinkedFile
          ? `Deleted "${item.originalName}" and reclaimed ${formatBytesClient(res.reclaimedBytes)} on NAS.`
          : `Removed "${item.originalName}" record (shared deduplicated blob is still used by another attachment).`
      );
      await fetchAttachments();
      onStorageMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete attachment.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkDelete() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        deletedCount: number;
        unlinkedFiles: number;
        reclaimedBytes: number;
      }>('/api/admin/attachments/bulk-delete', {
        method: 'POST',
        token,
        body: { ids },
      });
      setConfirmBulkDelete(false);
      setSelectedIds(new Set());
      if (previewItem && ids.includes(previewItem.id)) {
        setPreviewItem(null);
      }
      setNotice(
        `Deleted ${res.deletedCount} attachment(s), removed ${res.unlinkedFiles} NAS blob(s), reclaimed ${formatBytesClient(res.reclaimedBytes)}.`
      );
      await fetchAttachments();
      onStorageMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      setBusy(false);
    }
  }

  function toggleSelect(id: string) {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectPage() {
    const items = response?.items || [];
    setConfirmBulkDelete(false);
    if (items.length > 0 && items.every((i) => selectedIds.has(i.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  }

  const items = response?.items || [];
  const summary = response?.summary;
  const savingsPct =
    summary && summary.totalOriginalBytes > 0
      ? Math.max(
          0,
          Math.round((1 - summary.uniqueDiskBytes / summary.totalOriginalBytes) * 100)
        )
      : 0;
  const totalFiltered = summary?.filteredCount || 0;
  const pageStart = totalFiltered === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(totalFiltered, offset + items.length);
  const allOnPageSelected = items.length > 0 && items.every((i) => selectedIds.has(i.id));

  return (
    <div className="space-y-5" data-testid="admin-file-browser">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--rn-text-primary)] flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-[var(--rn-accent)]" />
            <span>Attachment File Browser</span>
          </h2>
          <p className="text-xs text-[var(--rn-text-muted)] mt-0.5">
            Inspect, preview, download, and manage every uploaded file across all servers, DMs, and staged uploads.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--rn-border)] bg-[var(--rn-bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--rn-accent)] text-white'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'list'
                  ? 'bg-[var(--rn-accent)] text-white'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => void fetchAttachments()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] hover:bg-[var(--rn-hover)] text-xs font-medium text-[var(--rn-text-primary)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#EF4444]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#16A34A]">
          {notice}
        </div>
      )}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4">
          <div className="text-[11px] text-[var(--rn-text-muted)] font-medium">Total Attachments</div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--rn-text-primary)]">
            {summary ? summary.totalCount.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
            {summary && summary.filteredCount !== summary.totalCount
              ? `${summary.filteredCount.toLocaleString()} matching filters`
              : 'Across all channels & DMs'}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4">
          <div className="text-[11px] text-[var(--rn-text-muted)] font-medium">Original Upload Size</div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--rn-text-primary)]">
            {summary ? formatBytesClient(summary.totalOriginalBytes) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-[var(--rn-text-muted)]">Uncompressed total</div>
        </div>

        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4">
          <div className="text-[11px] text-[var(--rn-text-muted)] font-medium flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
            <span>Actual NAS Disk Used</span>
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--rn-text-primary)]">
            {summary ? formatBytesClient(summary.uniqueDiskBytes) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-emerald-400">
            {savingsPct > 0 ? `${savingsPct}% saved via compression + dedup` : 'Compressed & deduplicated'}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4">
          <div className="text-[11px] text-[var(--rn-text-muted)] font-medium">Volume Integrity</div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--rn-text-primary)]">
            {summary
              ? summary.missingOnDiskCount === 0
                ? 'Healthy'
                : `${summary.missingOnDiskCount} missing`
              : '—'}
          </div>
          <div className="mt-1 text-[11px] text-[var(--rn-text-muted)]">
            {summary && summary.missingOnDiskCount > 0
              ? 'Files missing on disk can be deleted here'
              : 'All tracked blobs verified on disk'}
          </div>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--rn-border)] pb-3">
        {CATEGORY_TABS.map((tab) => {
          const count =
            tab.id === 'all'
              ? summary?.totalCount ?? 0
              : summary?.categoryCounts[tab.id] ?? 0;
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setCategory(tab.id);
                setOffset(0);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? 'bg-[var(--rn-accent)] text-white'
                  : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] border border-[var(--rn-border)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-muted)]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & facet filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-[var(--rn-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search filename, uploader, server, channel, or SHA-256..."
            aria-label="Search uploaded attachments"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] placeholder:text-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
          />
        </div>

        <select
          value={scope}
          onChange={(e) => {
            setScope(e.target.value as 'all' | AttachmentScope);
            setOffset(0);
          }}
          aria-label="Filter by upload location"
          className="px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
        >
          <option value="all">All Locations</option>
          <option value="channel">Server Channels</option>
          <option value="dm">Direct Messages</option>
          <option value="staged">Staged / Unattached</option>
        </select>

        <select
          value={serverId}
          onChange={(e) => {
            setServerId(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter by server"
          className="px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
        >
          <option value="">All Servers</option>
          {(response?.facets.servers || []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={uploaderId}
          onChange={(e) => {
            setUploaderId(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter by uploader"
          className="px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
        >
          <option value="">All Uploaders</option>
          {(response?.facets.uploaders || []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName} (@{u.username})
            </option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as AttachmentSort);
            setOffset(0);
          }}
          aria-label="Sort files"
          className="px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="largest">Largest</option>
          <option value="smallest">Smallest</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>

      {/* Selection & bulk action bar */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleSelectPage}
              className="inline-flex items-center gap-1.5 text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] font-medium"
            >
              {allOnPageSelected ? (
                <CheckSquare className="w-4 h-4 text-[var(--rn-accent)]" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>{allOnPageSelected ? 'Deselect page' : 'Select page'}</span>
            </button>
            <span className="text-[var(--rn-text-muted)]">
              Showing {pageStart}–{pageEnd} of {totalFiltered.toLocaleString()}
            </span>
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-[var(--rn-text-primary)] font-medium">
                {selectedIds.size} selected
              </span>
              {confirmBulkDelete ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBulkDelete()}
                    className="px-3 py-1 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold"
                  >
                    Confirm Delete ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-2.5 py-1 rounded-md bg-[var(--rn-bg-elevated)] text-[var(--rn-text-secondary)]"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#DC2626]/35 text-[#F87171] font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      {loading && !response ? (
        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-12 text-center text-xs text-[var(--rn-text-muted)]">
          Loading uploaded attachments...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-12 text-center space-y-2">
          <FolderOpen className="w-8 h-8 text-[var(--rn-text-muted)] mx-auto opacity-60" />
          <p className="text-sm font-medium text-[var(--rn-text-primary)]">No attachments found</p>
          <p className="text-xs text-[var(--rn-text-muted)]">
            {summary && summary.totalCount > 0
              ? 'Try clearing your search or changing the active category/location filters.'
              : 'Files uploaded in channels or direct messages will appear here automatically.'}
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {items.map((item) => {
            const checked = selectedIds.has(item.id);
            const thumbUrl = thumbs[item.id];
            return (
              <div
                key={item.id}
                className={`group rounded-xl bg-[var(--rn-bg-surface)] border overflow-hidden flex flex-col transition-colors ${
                  checked
                    ? 'border-[var(--rn-accent)] ring-1 ring-[var(--rn-accent)]/40'
                    : 'border-[var(--rn-border)] hover:border-[var(--rn-text-muted)]/50'
                }`}
              >
                {/* Visual thumbnail / preview trigger */}
                <div className="relative h-36 bg-[var(--rn-bg-main)] border-b border-[var(--rn-border)] flex items-center justify-center overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="w-full h-full flex items-center justify-center focus:outline-none"
                    title={`Inspect ${item.originalName}`}
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={item.originalName}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 px-3 text-center">
                        <CategoryIcon category={item.category} className="w-9 h-9" />
                        <span className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)] font-mono truncate max-w-[180px]">
                          {item.mimeType.split(';')[0]}
                        </span>
                      </div>
                    )}
                  </button>

                  {/* Select checkbox */}
                  <button
                    type="button"
                    onClick={() => toggleSelect(item.id)}
                    aria-label={`Select ${item.originalName}`}
                    className={`absolute top-2 left-2 p-1 rounded-md border backdrop-blur-sm transition-colors ${
                      checked
                        ? 'bg-[var(--rn-accent)] border-[var(--rn-accent)] text-white'
                        : 'bg-black/55 border-white/20 text-white/80 hover:text-white'
                    }`}
                  >
                    {checked ? <Check className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                  </button>

                  {/* Status / Dedup badge */}
                  <div className="absolute top-2 right-2 flex items-center gap-1">
                    {!item.fileExistsOnDisk && (
                      <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/90 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Missing
                      </span>
                    )}
                    {item.sharedBlobCount > 1 && (
                      <span
                        title={`Deduplicated: ${item.sharedBlobCount} records share one NAS blob`}
                        className="px-1.5 py-0.5 rounded bg-black/70 text-sky-300 border border-sky-400/30 text-[10px] font-mono"
                      >
                        ×{item.sharedBlobCount}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card metadata */}
                <div className="p-3 flex-1 flex flex-col gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="text-left text-xs font-semibold text-[var(--rn-text-primary)] hover:text-[var(--rn-accent)] truncate block w-full"
                      title={item.originalName}
                    >
                      {item.originalName}
                    </button>
                    <p
                      className="text-[11px] text-[var(--rn-text-muted)] truncate mt-0.5 flex items-center gap-1"
                      title={formatScopeLocation(item)}
                    >
                      {item.scopeType === 'channel' ? (
                        <Server className="w-3 h-3 shrink-0" />
                      ) : item.scopeType === 'dm' ? (
                        <MessageSquare className="w-3 h-3 shrink-0" />
                      ) : (
                        <FolderOpen className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{formatScopeLocation(item)}</span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[var(--rn-text-muted)]">
                    <span className="truncate">{item.uploaderDisplayName}</span>
                    <span className="font-mono shrink-0">
                      {formatBytesClient(item.originalSize)}
                    </span>
                  </div>

                  <div className="mt-auto pt-2 border-t border-[var(--rn-border)] flex items-center justify-between gap-1.5">
                    <span className="text-[10px] text-[var(--rn-text-muted)] truncate">
                      {formatDateShort(item.createdAt)}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        title="Preview & details"
                        className="p-1.5 rounded-md hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!item.fileExistsOnDisk}
                        onClick={() => void handleDownload(item)}
                        title="Download file"
                        className="p-1.5 rounded-md hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] disabled:opacity-35"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === item.id ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteSingle(item)}
                          className="px-2 py-1 rounded-md bg-[#DC2626] text-white text-[10px] font-semibold"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(item.id)}
                          title="Delete attachment"
                          className="p-1.5 rounded-md hover:bg-[#DC2626]/15 text-[var(--rn-text-muted)] hover:text-[#F87171]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rn-border)] text-[11px] text-[var(--rn-text-muted)]">
                <th className="py-2.5 px-3 w-8">
                  <button
                    type="button"
                    onClick={toggleSelectPage}
                    aria-label="Toggle select all on page"
                    className="text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                  >
                    {allOnPageSelected ? (
                      <CheckSquare className="w-4 h-4 text-[var(--rn-accent)]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium">File</th>
                <th className="py-2.5 px-3 font-medium">Location</th>
                <th className="py-2.5 px-3 font-medium">Uploader</th>
                <th className="py-2.5 px-3 font-medium">Size (Disk)</th>
                <th className="py-2.5 px-3 font-medium">Uploaded</th>
                <th className="py-2.5 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rn-border)]">
              {items.map((item) => {
                const checked = selectedIds.has(item.id);
                const thumbUrl = thumbs[item.id];
                return (
                  <tr
                    key={item.id}
                    className={
                      checked
                        ? 'bg-[var(--rn-accent)]/10'
                        : 'hover:bg-[var(--rn-hover)]/60 transition-colors'
                    }
                  >
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleSelect(item.id)}
                        aria-label={`Select ${item.originalName}`}
                        className="text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[var(--rn-accent)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="w-9 h-9 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] overflow-hidden flex items-center justify-center shrink-0"
                        >
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <CategoryIcon category={item.category} className="w-4 h-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="font-medium text-[var(--rn-text-primary)] hover:text-[var(--rn-accent)] truncate block max-w-[200px] text-left"
                            title={item.originalName}
                          >
                            {item.originalName}
                          </button>
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--rn-text-muted)]">
                            <span className="truncate max-w-[140px]">{item.mimeType.split(';')[0]}</span>
                            {!item.fileExistsOnDisk && (
                              <span className="text-[#F87171] font-semibold">· Missing</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[200px]">
                      <span
                        className="text-[var(--rn-text-secondary)] truncate block"
                        title={formatScopeLocation(item)}
                      >
                        {formatScopeLocation(item)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="text-[var(--rn-text-secondary)]">{item.uploaderDisplayName}</span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                      <div className="text-[var(--rn-text-primary)]">
                        {formatBytesClient(item.originalSize)}
                      </div>
                      <div className="text-[10px] text-[var(--rn-text-muted)]">
                        {formatBytesClient(item.compressedSize)}
                        {item.sharedBlobCount > 1 ? ` · ×${item.sharedBlobCount}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[var(--rn-text-muted)]">
                      {formatDateShort(item.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          title="Inspect"
                          className="p-1.5 rounded-md hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!item.fileExistsOnDisk}
                          onClick={() => void handleDownload(item)}
                          title="Download"
                          className="p-1.5 rounded-md hover:bg-[var(--rn-hover)] text-[var(--rn-text-secondary)] disabled:opacity-35"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === item.id ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteSingle(item)}
                            className="px-2 py-1 rounded-md bg-[#DC2626] text-white text-[10px] font-semibold"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Delete"
                            className="p-1.5 rounded-md hover:bg-[#DC2626]/15 text-[var(--rn-text-muted)] hover:text-[#F87171]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalFiltered > PAGE_SIZE && (
        <div className="flex items-center justify-between pt-1 text-xs">
          <span className="text-[var(--rn-text-muted)]">
            Page {Math.floor(offset / PAGE_SIZE) + 1} of {Math.ceil(totalFiltered / PAGE_SIZE)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={offset + PAGE_SIZE >= totalFiltered || loading}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Preview & Inspector Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${previewItem.originalName}`}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-[var(--rn-border)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CategoryIcon category={previewItem.category} className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                  {previewItem.originalName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close preview"
                className="p-1.5 rounded-lg hover:bg-[var(--rn-hover)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-3">
              {/* Preview Pane */}
              <div className="md:col-span-2 bg-[var(--rn-bg-main)] p-5 flex items-center justify-center min-h-[260px] border-b md:border-b-0 md:border-r border-[var(--rn-border)]">
                {!previewItem.fileExistsOnDisk ? (
                  <div className="text-center space-y-2 max-w-sm">
                    <AlertTriangle className="w-8 h-8 text-[#F87171] mx-auto" />
                    <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                      File missing on NAS volume
                    </p>
                    <p className="text-xs text-[var(--rn-text-muted)]">
                      The database entry exists, but <code className="font-mono">{previewItem.storedFilename}</code> was not found on disk.
                    </p>
                  </div>
                ) : !previewItem.canInlinePreview ? (
                  <div className="text-center space-y-3 max-w-sm">
                    <CategoryIcon category={previewItem.category} className="w-12 h-12 mx-auto" />
                    <p className="text-xs text-[var(--rn-text-secondary)]">
                      Inline preview is disabled for <span className="font-mono">{previewItem.mimeType}</span> for safety. Download the file to open it locally.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDownload(previewItem)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download File</span>
                    </button>
                  </div>
                ) : previewLoading ? (
                  <div className="text-xs text-[var(--rn-text-muted)] flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Decompressing preview from NAS...</span>
                  </div>
                ) : previewError ? (
                  <p className="text-xs text-[#F87171]">{previewError}</p>
                ) : previewTextContent !== null ? (
                  <pre className="w-full max-h-[55vh] overflow-auto rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] p-4 text-[11px] font-mono text-[var(--rn-text-primary)] whitespace-pre-wrap break-words">
                    {previewTextContent}
                  </pre>
                ) : previewBlobUrl && previewItem.category === 'image' ? (
                  <img
                    src={previewBlobUrl}
                    alt={previewItem.originalName}
                    className="max-w-full max-h-[58vh] rounded-lg object-contain"
                  />
                ) : previewBlobUrl && previewItem.category === 'video' ? (
                  <video
                    src={previewBlobUrl}
                    controls
                    className="max-w-full max-h-[58vh] rounded-lg"
                  />
                ) : previewBlobUrl && previewItem.category === 'audio' ? (
                  <audio src={previewBlobUrl} controls className="w-full max-w-md" />
                ) : previewBlobUrl && previewItem.mimeType.toLowerCase().startsWith('application/pdf') ? (
                  <iframe
                    src={previewBlobUrl}
                    title={previewItem.originalName}
                    className="w-full h-[58vh] rounded-lg border border-[var(--rn-border)] bg-white"
                  />
                ) : (
                  <CategoryIcon category={previewItem.category} className="w-12 h-12" />
                )}
              </div>

              {/* Metadata Pane */}
              <div className="p-4 space-y-3 text-xs flex flex-col">
                <div className="space-y-2.5">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                      Location
                    </div>
                    <div className="mt-0.5 text-[var(--rn-text-primary)] font-medium break-words">
                      {formatScopeLocation(previewItem)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                      Uploaded By
                    </div>
                    <div className="mt-0.5 text-[var(--rn-text-primary)]">
                      {previewItem.uploaderDisplayName}{' '}
                      <span className="text-[var(--rn-text-muted)]">@{previewItem.uploaderUsername}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                      Uploaded At
                    </div>
                    <div className="mt-0.5 text-[var(--rn-text-primary)]">
                      {formatDateShort(previewItem.createdAt)}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                        Original
                      </div>
                      <div className="mt-0.5 font-mono text-[var(--rn-text-primary)]">
                        {formatBytesClient(previewItem.originalSize)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                        On Disk ({previewItem.storageMode})
                      </div>
                      <div className="mt-0.5 font-mono text-[var(--rn-text-primary)]">
                        {formatBytesClient(previewItem.compressedSize)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)]">
                      Stored NAS Blob
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--rn-text-secondary)] break-all">
                      {previewItem.storedFilename}
                    </div>
                    {previewItem.sharedBlobCount > 1 && (
                      <div className="mt-0.5 text-[11px] text-sky-400">
                        Shared by {previewItem.sharedBlobCount} deduplicated records
                      </div>
                    )}
                  </div>
                  {previewItem.sha256 && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--rn-text-muted)] flex items-center justify-between">
                        <span>SHA-256</span>
                        <button
                          type="button"
                          onClick={() => {
                            void copyTextToClipboard(previewItem.sha256);
                            setCopiedHash(true);
                            setTimeout(() => setCopiedHash(false), 1500);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] text-[var(--rn-accent)] hover:underline"
                        >
                          {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--rn-text-muted)] break-all">
                        {previewItem.sha256}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-auto pt-4 border-t border-[var(--rn-border)] flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={!previewItem.fileExistsOnDisk}
                    onClick={() => void handleDownload(previewItem)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white font-semibold disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Original</span>
                  </button>
                  {confirmDeleteId === previewItem.id ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteSingle(previewItem)}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] text-[var(--rn-text-secondary)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(previewItem.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#DC2626]/35 text-[#F87171] font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Attachment</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
