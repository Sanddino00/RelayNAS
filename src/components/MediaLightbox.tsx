import { useEffect, useState } from 'react';
import { Copy, Download, Film, Image as ImageIcon, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { AttachmentMeta } from '../shared/types';
import { formatBytesClient } from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';
import {
  copyAttachmentImageToClipboard,
  downloadAttachmentFile,
} from '../client/imageClipboard';
import { AppContextMenu, type AppContextMenuState } from './AppContextMenu';
import { useAuthorizedMediaUrl } from './MediaAsset';

interface MediaLightboxProps {
  attachment: AttachmentMeta;
  token: string;
  onClose: () => void;
}

export function MediaLightbox({ attachment, token, onClose }: MediaLightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<AppContextMenuState | null>(null);
  const mediaUrl = useAuthorizedMediaUrl(`/api/attachments/${attachment.id}`, token);
  const isVideo = attachment.mimeType.startsWith('video/');

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, contextMenu]);

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadAttachmentFile(attachment.id, attachment.originalName, token);
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopyImage() {
    const ok = await copyAttachmentImageToClipboard(attachment.id, token);
    setCopyFeedback(ok ? 'Image copied to clipboard' : 'Clipboard image copy unavailable');
    setTimeout(() => setCopyFeedback(null), 2200);
  }

  function openMediaMenu(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const items: AppContextMenuState['items'] = [];
    if (!isVideo) {
      items.push({
        id: 'zoom',
        label: zoomed ? 'Fit to Screen' : 'Zoom In',
        icon: zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />,
        onSelect: () => setZoomed((z) => !z),
      });
      items.push({
        id: 'copy-image',
        label: 'Copy Image',
        icon: <Copy className="w-3.5 h-3.5" />,
        onSelect: () => void handleCopyImage(),
      });
    }
    items.push({
      id: 'download',
      label: 'Save File',
      icon: <Download className="w-3.5 h-3.5" />,
      onSelect: () => void handleDownload(),
    });
    items.push({
      id: 'copy-filename',
      label: 'Copy Filename',
      icon: <Copy className="w-3.5 h-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(attachment.originalName);
        setCopyFeedback('Filename copied');
        setTimeout(() => setCopyFeedback(null), 1800);
      },
    });
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      kind: 'media',
      title: attachment.originalName,
      subtitle: formatBytesClient(attachment.originalSize),
      ariaLabel: `Media actions for ${attachment.originalName}`,
      items,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${attachment.originalName}`}
      data-testid="media-lightbox"
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 pb-3 max-w-6xl w-full mx-auto text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {isVideo ? (
            <Film className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          ) : (
            <ImageIcon className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{attachment.originalName}</p>
            <p className="text-[11px] font-mono text-white/60 tabular-nums">
              {formatBytesClient(attachment.originalSize)} original ·{' '}
              {formatBytesClient(attachment.compressedSize)} gzipped on NAS
              {copyFeedback ? ` · ${copyFeedback}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isVideo && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? 'Zoom out image' : 'Zoom in image'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
              <span>{zoomed ? 'Fit' : 'Zoom'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Downloading...' : 'Download'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media lightbox"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Media Viewport */}
      <div
        className="flex-1 flex items-center justify-center overflow-auto max-w-6xl w-full mx-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {!mediaUrl ? (
          <div className="text-xs text-white/70 font-mono">
            Streaming &amp; decompressing media from TrueNAS...
          </div>
        ) : isVideo ? (
          <video
            src={mediaUrl}
            controls
            autoPlay
            playsInline
            onContextMenu={openMediaMenu}
            className="max-h-[80vh] max-w-full rounded-xl bg-black shadow-2xl"
          />
        ) : (
          <img
            src={mediaUrl}
            alt={attachment.originalName}
            referrerPolicy="no-referrer"
            onClick={() => setZoomed((z) => !z)}
            onContextMenu={openMediaMenu}
            className={`rounded-xl shadow-2xl transition-transform duration-200 cursor-zoom-in ${
              zoomed
                ? 'max-w-none w-auto scale-125 cursor-zoom-out'
                : 'max-h-[80vh] max-w-full object-contain'
            }`}
          />
        )}
      </div>

      {contextMenu && (
        <AppContextMenu {...contextMenu} onClose={() => setContextMenu(null)} />
      )}
    </div>
  );
}

