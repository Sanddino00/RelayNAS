import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileArchive,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  Music,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import type { AttachmentMeta, ChannelMediaItem } from '../shared/types';
import {
  classifyChannelMediaTab,
  filterChannelMediaItems,
  summarizeChannelMedia,
  type ChannelMediaTab,
} from '../shared/channelMedia';
import {
  fetchChannelMedia,
  fetchDmMedia,
  formatBytesClient,
} from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';
import {
  copyAttachmentImageToClipboard,
  downloadAttachmentFile,
} from '../client/imageClipboard';
import { AppContextMenu, type AppContextMenuItem, type AppContextMenuState } from './AppContextMenu';
import { useAuthorizedMediaUrl } from './MediaAsset';

interface ChannelMediaDrawerProps {
  scope: { kind: 'channel'; channelId: string; title: string } | { kind: 'dm'; threadId: string; title: string };
  token: string;
  refreshKey: number;
  onClose: () => void;
  onPreviewMedia: (att: AttachmentMeta) => void;
  onOpenUserProfile?: (userId: string) => void;
}

function formatShortDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function DrawerImageCard({
  item,
  token,
  onDownload,
  onPreview,
  onContextMenu,
}: {
  item: ChannelMediaItem;
  token: string;
  onDownload: () => void;
  onPreview: (url: string) => void;
  onContextMenu: (e: React.MouseEvent, item: ChannelMediaItem) => void;
}) {
  const url = useAuthorizedMediaUrl(`/api/attachments/${encodeURIComponent(item.id)}`, token);

  return (
    <div
      onContextMenu={(e) => onContextMenu(e, item)}
      className="rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden flex flex-col group"
    >
      <button
        type="button"
        onClick={() => {
          if (url) onPreview(url);
        }}
        disabled={!url}
        aria-label={`Preview ${item.originalName}`}
        className="w-full h-36 bg-[var(--rn-bg-rail)] flex items-center justify-center p-1.5 cursor-zoom-in disabled:cursor-default"
      >
        {url ? (
          <img
            src={url}
            alt={item.originalName}
            loading="lazy"
            className="max-w-full max-h-full w-auto h-auto object-contain rounded"
          />
        ) : (
          <div className="w-full h-full rounded bg-[var(--rn-bg-elevated)] animate-pulse flex items-center justify-center">
            <ImageIcon className="w-5 h-5 text-[var(--rn-text-muted)] opacity-50" />
          </div>
        )}
      </button>
      <div className="px-2 py-1.5 flex items-center justify-between gap-1.5 border-t border-[var(--rn-border)]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[var(--rn-text-primary)] truncate" title={item.originalName}>
            {item.originalName}
          </p>
          <p className="text-[10px] text-[var(--rn-text-muted)] truncate">
            {item.uploaderDisplayName} · {formatShortDate(item.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onDownload}
          aria-label={`Download ${item.originalName}`}
          title="Download"
          className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ChannelMediaDrawer({
  scope,
  token,
  refreshKey,
  onClose,
  onPreviewMedia,
  onOpenUserProfile,
}: ChannelMediaDrawerProps) {
  const [items, setItems] = useState<ChannelMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ChannelMediaTab>('all');
  const [query, setQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<AppContextMenuState | null>(null);

  const scopeKey = scope.kind === 'channel' ? `ch:${scope.channelId}` : `dm:${scope.threadId}`;

  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res =
        scope.kind === 'channel'
          ? await fetchChannelMedia(scope.channelId, token)
          : await fetchDmMedia(scope.threadId, token);
      setItems(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load channel files.');
    } finally {
      setLoading(false);
    }
  }, [scope, token]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia, scopeKey, refreshKey]);

  const summary = useMemo(() => summarizeChannelMedia(items), [items]);
  const filtered = useMemo(
    () => filterChannelMediaItems(items, { tab, query }),
    [items, tab, query]
  );

  const imageItems = useMemo(
    () => filtered.filter((i) => classifyChannelMediaTab(i.mimeType, i.originalName) === 'images'),
    [filtered]
  );
  const nonImageItems = useMemo(
    () => filtered.filter((i) => classifyChannelMediaTab(i.mimeType, i.originalName) !== 'images'),
    [filtered]
  );

  const triggerDownload = useCallback(
    async (item: ChannelMediaItem) => {
      setDownloadingId(item.id);
      try {
        await downloadAttachmentFile(item.id, item.originalName, token);
      } catch {
        // Ignore transient download error
      } finally {
        setDownloadingId(null);
      }
    },
    [token]
  );

  const openMediaLightbox = useCallback(
    (item: ChannelMediaItem) => {
      const ratio =
        item.originalSize > 0
          ? Math.round((1 - item.compressedSize / item.originalSize) * 100)
          : 0;
      onPreviewMedia({
        id: item.id,
        channelId: scope.kind === 'channel' ? scope.channelId : null,
        dmThreadId: scope.kind === 'dm' ? scope.threadId : null,
        forumThreadId: item.threadId,
        messageId: null,
        uploaderId: item.uploaderId,
        originalName: item.originalName,
        mimeType: item.mimeType,
        originalSize: item.originalSize,
        compressedSize: item.compressedSize,
        compressionRatio: ratio,
        sha256: '',
        createdAt: item.createdAt,
      });
    },
    [scope, onPreviewMedia]
  );

  const openItemContextMenu = useCallback(
    (e: React.MouseEvent, item: ChannelMediaItem) => {
      e.preventDefault();
      e.stopPropagation();
      const isImage = item.mimeType.startsWith('image/');
      const isVideo = item.mimeType.startsWith('video/');
      const menuItems: AppContextMenuItem[] = [];
      if (isImage || isVideo) {
        menuItems.push({
          id: 'preview',
          label: 'Open Fullscreen',
          icon: <Maximize2 className="w-3.5 h-3.5" />,
          onSelect: () => openMediaLightbox(item),
        });
      }
      if (isImage) {
        menuItems.push({
          id: 'copy-image',
          label: 'Copy Image',
          icon: <ImageIcon className="w-3.5 h-3.5" />,
          onSelect: () => void copyAttachmentImageToClipboard(item.id, token),
        });
      }
      menuItems.push({
        id: 'download',
        label: 'Save File',
        icon: <Download className="w-3.5 h-3.5" />,
        onSelect: () => void triggerDownload(item),
      });
      menuItems.push({
        id: 'copy-name',
        label: 'Copy Filename',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => void copyTextToClipboard(item.originalName),
      });
      if (onOpenUserProfile) {
        menuItems.push({ type: 'divider', id: 'div-uploader' });
        menuItems.push({
          id: 'view-uploader',
          label: `View ${item.uploaderDisplayName}'s Profile`,
          icon: <User className="w-3.5 h-3.5" />,
          onSelect: () => onOpenUserProfile(item.uploaderId),
        });
      }
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        kind: 'media',
        title: item.originalName,
        subtitle: formatBytesClient(item.originalSize),
        ariaLabel: `Media actions for ${item.originalName}`,
        items: menuItems,
      });
    },
    [openMediaLightbox, triggerDownload, token, onOpenUserProfile]
  );

  const tabs: Array<{ id: ChannelMediaTab; label: string; title: string; count: number }> = [
    { id: 'all', label: 'All', title: 'All shared files', count: summary.totalCount },
    { id: 'images', label: 'Images', title: 'Images', count: summary.imagesCount },
    { id: 'media', label: 'Media', title: 'Video & Audio', count: summary.mediaCount },
    { id: 'files', label: 'Files', title: 'Documents & Files', count: summary.filesCount },
  ];

  return (
    <aside
      aria-label="Channel Media and Files"
      data-testid="channel-media-drawer"
      className="fixed inset-y-0 right-0 z-30 w-full max-w-sm lg:static lg:inset-auto lg:w-80 xl:w-96 border-l border-[var(--rn-border)] bg-[var(--rn-bg-sidebar)] flex flex-col shrink-0 shadow-2xl lg:shadow-none"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--rn-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FolderOpen className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-[var(--rn-text-primary)] truncate">
              Media &amp; Files
            </h2>
            <p className="text-[10px] text-[var(--rn-text-muted)] truncate">{scope.title}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void loadMedia()}
            aria-label="Refresh channel media"
            title="Refresh"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media and files drawer"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="px-3 py-2.5 border-b border-[var(--rn-border)] space-y-2 shrink-0">
        <div className="grid grid-cols-4 gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              title={t.title}
              aria-pressed={tab === t.id}
              className={`px-1.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[var(--rn-accent)] text-white'
                  : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]'
              }`}
            >
              {t.label} <span className="opacity-75 font-mono">({t.count})</span>
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--rn-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by filename, uploader, or post…"
            aria-label="Search channel media and files"
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-primary)] placeholder-[var(--rn-text-muted)] focus:outline-none focus:border-[var(--rn-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear media search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-36 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <FolderOpen className="w-8 h-8 mx-auto text-[var(--rn-text-muted)] opacity-60" />
            <p className="text-xs font-medium text-[var(--rn-text-primary)]">
              {items.length === 0 ? 'No media or files shared here yet' : 'No matching files found'}
            </p>
            <p className="text-[11px] text-[var(--rn-text-muted)] max-w-[220px] mx-auto">
              {items.length === 0
                ? 'Drag & drop files or press Ctrl+V to paste screenshots directly into chat.'
                : 'Try clearing your search or switching category tabs.'}
            </p>
          </div>
        ) : (
          <>
            {imageItems.length > 0 && (
              <div className="space-y-2">
                {tab === 'all' && (
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] px-0.5">
                    Images ({imageItems.length})
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {imageItems.map((item) => (
                    <DrawerImageCard
                      key={item.id}
                      item={item}
                      token={token}
                      onDownload={() => void triggerDownload(item)}
                      onPreview={() => openMediaLightbox(item)}
                      onContextMenu={openItemContextMenu}
                    />
                  ))}
                </div>
              </div>
            )}

            {nonImageItems.length > 0 && (
              <div className="space-y-2">
                {tab === 'all' && (
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)] px-0.5">
                    Videos, Audio &amp; Files ({nonImageItems.length})
                  </p>
                )}
                <div className="space-y-1.5">
                  {nonImageItems.map((item) => {
                    const isVideo = item.mimeType.startsWith('video/');
                    const isAudio = item.mimeType.startsWith('audio/');
                    const Icon = isVideo
                      ? Film
                      : isAudio
                        ? Music
                        : item.mimeType.includes('zip') || item.mimeType.includes('tar')
                          ? FileArchive
                          : FileText;

                    return (
                      <div
                        key={item.id}
                        onContextMenu={(e) => openItemContextMenu(e, item)}
                        className="p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex items-center gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isVideo) {
                              openMediaLightbox(item);
                            } else {
                              void triggerDownload(item);
                            }
                          }}
                          aria-label={
                            isVideo
                              ? `Preview ${item.originalName}`
                              : `Download ${item.originalName}`
                          }
                          className="w-9 h-9 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-accent)] shrink-0 hover:border-[var(--rn-accent)]"
                        >
                          <Icon className="w-4 h-4" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-xs font-medium text-[var(--rn-text-primary)] truncate"
                            title={item.originalName}
                          >
                            {item.originalName}
                          </p>
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--rn-text-muted)] flex-wrap">
                            <span className="font-mono tabular-nums">
                              {formatBytesClient(item.originalSize)}
                            </span>
                            <span>·</span>
                            {onOpenUserProfile ? (
                              <button
                                type="button"
                                onClick={() => onOpenUserProfile(item.uploaderId)}
                                className="hover:underline text-[var(--rn-text-secondary)] truncate max-w-[100px]"
                              >
                                {item.uploaderDisplayName}
                              </button>
                            ) : (
                              <span className="truncate max-w-[100px]">{item.uploaderDisplayName}</span>
                            )}
                            <span>·</span>
                            <span>{formatShortDate(item.createdAt)}</span>
                          </div>
                          {item.threadTitle && (
                            <p className="text-[10px] text-[var(--rn-accent)] truncate mt-0.5">
                              Post: {item.threadTitle}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void triggerDownload(item)}
                          disabled={downloadingId === item.id}
                          aria-label={`Download ${item.originalName}`}
                          title="Download file"
                          className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] disabled:opacity-40 shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer Summary */}
      <div className="px-4 py-2.5 border-t border-[var(--rn-border)] bg-[var(--rn-bg-main)] flex items-center justify-between text-[10px] font-mono text-[var(--rn-text-muted)] shrink-0">
        <span>
          {summary.totalCount} {summary.totalCount === 1 ? 'file' : 'files'}
        </span>
        <span>
          {formatBytesClient(summary.totalOriginalBytes)} ({formatBytesClient(summary.totalCompressedBytes)} gz)
        </span>
      </div>
      {contextMenu && (
        <AppContextMenu {...contextMenu} onClose={() => setContextMenu(null)} />
      )}
    </aside>
  );
}
