export type UploadProgressPhase =
  | 'hashing'
  | 'dedup'
  | 'uploading'
  | 'processing'
  | 'reused'
  | 'done';

export interface UploadProgressInfo {
  phase: UploadProgressPhase;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  fileCount: number;
  fileNames: string[];
  deduplicatedCount: number;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
};

const GENERIC_CLIPBOARD_NAMES = new Set([
  '',
  'image.png',
  'image.jpg',
  'image.jpeg',
  'image.webp',
  'image.gif',
  'blob',
]);

export function buildScreenshotFilename(mimeType: string, timestampMs: number, index = 0): string {
  const d = new Date(timestampMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}-${pad(
    d.getUTCHours()
  )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const ext = MIME_TO_EXT[mimeType.toLowerCase()] || 'png';
  const suffix = index > 0 ? `-${index + 1}` : '';
  return `screenshot-${stamp}${suffix}.${ext}`;
}

export interface ClipboardItemLike {
  kind: string;
  type: string;
  getAsFile: () => File | null;
}

export function normalizeClipboardFile(file: File, timestampMs: number, index: number): File {
  const rawName = (file.name || '').trim();
  const isImage = (file.type || '').toLowerCase().startsWith('image/');
  if (isImage && GENERIC_CLIPBOARD_NAMES.has(rawName.toLowerCase())) {
    const renamed = buildScreenshotFilename(file.type || 'image/png', timestampMs, index);
    try {
      return new File([file], renamed, {
        type: file.type || 'image/png',
        lastModified: file.lastModified || timestampMs,
      });
    } catch {
      return file;
    }
  }
  return file;
}

export function extractClipboardFiles(
  items: ArrayLike<ClipboardItemLike> | null | undefined,
  files: ArrayLike<File> | null | undefined,
  timestampMs = Date.now()
): File[] {
  const collected: File[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (f: File | null) => {
    if (!f) return;
    const dedupKey = `${f.name}:${f.size}:${f.type}:${f.lastModified}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    collected.push(normalizeClipboardFile(f, timestampMs, collected.length));
  };

  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item && item.kind === 'file') {
        pushUnique(item.getAsFile());
      }
    }
  }

  if (collected.length === 0 && files && files.length > 0) {
    for (let i = 0; i < files.length; i += 1) {
      pushUnique(files[i] || null);
    }
  }

  return collected;
}

export function computeUploadPercent(loadedBytes: number, totalBytes: number, phase: UploadProgressPhase): number {
  if (phase === 'done' || phase === 'reused') return 100;
  if (phase === 'processing') return 96;
  if (phase === 'hashing') return 6;
  if (phase === 'dedup') return 12;
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return 15;
  const ratio = Math.max(0, Math.min(1, loadedBytes / totalBytes));
  // Reserve 12%..95% for byte transfer so dedup check & server gzip finalization feel continuous
  return Math.round(12 + ratio * 83);
}

export function describeUploadPhase(info: UploadProgressInfo): string {
  switch (info.phase) {
    case 'hashing':
      return 'Checking local file fingerprint…';
    case 'dedup':
      return 'Checking NAS for existing file…';
    case 'reused':
      return info.deduplicatedCount > 1
        ? `Reused ${info.deduplicatedCount} existing NAS files`
        : 'Reused existing NAS file (0 B uploaded)';
    case 'uploading':
      return info.fileCount > 1
        ? `Uploading ${info.fileCount} files (${info.percent}%)`
        : `Uploading ${info.fileNames[0] || 'file'} (${info.percent}%)`;
    case 'processing':
      return 'Compressing & saving to NAS…';
    case 'done':
      return 'Upload complete';
  }
}
