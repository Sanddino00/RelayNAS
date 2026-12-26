import { useEffect, useState } from 'react';
import { Download, Film, Image as ImageIcon, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { AttachmentMeta } from '../shared/types';
import { fetchAuthorizedBlob, formatBytesClient } from '../client/api';
import { useAuthorizedMediaUrl } from './MediaAsset';

interface MediaLightboxProps {
  attachment: AttachmentMeta;
  token: string;
  onClose: () => void;
}

export function MediaLightbox({ attachment, token, onClose }: MediaLightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const mediaUrl = useAuthorizedMediaUrl(`/api/attachments/${attachment.id}`, token);
  const isVideo = attachment.mimeType.startsWith('video/');

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  async function handleDownload() {
    setDownloading(true);
    try {
      const blob = await fetchAuthorizedBlob(`/api/attachments/${attachment.id}`, token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${attachment.originalName}`}
      data-testid="media-lightbox"
      onClick={onClose}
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
            className="max-h-[80vh] max-w-full rounded-xl bg-black shadow-2xl"
          />
        ) : (
          <img
            src={mediaUrl}
            alt={attachment.originalName}
            referrerPolicy="no-referrer"
            onClick={() => setZoomed((z) => !z)}
            className={`rounded-xl shadow-2xl transition-transform duration-200 cursor-zoom-in ${
              zoomed
                ? 'max-w-none w-auto scale-125 cursor-zoom-out'
                : 'max-h-[80vh] max-w-full object-contain'
            }`}
          />
        )}
      </div>
    </div>
  );
}
