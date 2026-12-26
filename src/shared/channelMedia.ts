import type { ChannelMediaItem } from './types';

export type ChannelMediaTab = 'all' | 'images' | 'media' | 'files';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.ogv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.opus', '.aac', '.weba']);

function getExtension(name: string): string {
  const lower = (name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot) : '';
}

export function classifyChannelMediaTab(
  mimeType: string,
  originalName: string
): Exclude<ChannelMediaTab, 'all'> {
  const mime = (mimeType || '').toLowerCase();
  const ext = getExtension(originalName);
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'images';
  if (mime.startsWith('video/') || mime.startsWith('audio/') || VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext)) {
    return 'media';
  }
  return 'files';
}

export function filterChannelMediaItems(
  items: ChannelMediaItem[],
  options: { tab: ChannelMediaTab; query: string }
): ChannelMediaItem[] {
  const q = options.query.trim().toLowerCase();
  return items.filter((item) => {
    if (options.tab !== 'all') {
      const kind = classifyChannelMediaTab(item.mimeType, item.originalName);
      if (kind !== options.tab) return false;
    }
    if (!q) return true;
    return (
      item.originalName.toLowerCase().includes(q) ||
      item.uploaderDisplayName.toLowerCase().includes(q) ||
      item.uploaderUsername.toLowerCase().includes(q) ||
      (item.threadTitle ? item.threadTitle.toLowerCase().includes(q) : false)
    );
  });
}

export interface ChannelMediaSummary {
  totalCount: number;
  imagesCount: number;
  mediaCount: number;
  filesCount: number;
  totalOriginalBytes: number;
  totalCompressedBytes: number;
}

export function summarizeChannelMedia(items: ChannelMediaItem[]): ChannelMediaSummary {
  let imagesCount = 0;
  let mediaCount = 0;
  let filesCount = 0;
  let totalOriginalBytes = 0;
  let totalCompressedBytes = 0;

  for (const item of items) {
    const kind = classifyChannelMediaTab(item.mimeType, item.originalName);
    if (kind === 'images') imagesCount += 1;
    else if (kind === 'media') mediaCount += 1;
    else filesCount += 1;
    totalOriginalBytes += Math.max(0, item.originalSize || 0);
    totalCompressedBytes += Math.max(0, item.compressedSize || 0);
  }

  return {
    totalCount: items.length,
    imagesCount,
    mediaCount,
    filesCount,
    totalOriginalBytes,
    totalCompressedBytes,
  };
}
