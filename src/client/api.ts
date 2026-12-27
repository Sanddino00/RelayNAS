import type { AttachmentMeta, ChannelMediaItem, CustomReaction } from '../shared/types';
import { computeUploadPercent, type UploadProgressInfo } from '../shared/clipboardFiles';
import { computeFileSha256 } from './cryptoClient';

export class ApiError extends Error {
  status: number;
  code?: string;
  username?: string | null;

  constructor(message: string, status: number, code?: string, username?: string | null) {
    super(message);
    this.status = status;
    this.code = code;
    this.username = username ?? null;
  }
}

export class UploadCancelledError extends Error {
  readonly cancelled = true;
  constructor() {
    super('Upload cancelled');
  }
}

export interface UploadProgressOptions {
  onProgress?: (info: UploadProgressInfo) => void;
  signal?: AbortSignal;
  sendUncompressed?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      String(data.error || `Request failed (${res.status})`),
      res.status,
      data.code ? String(data.code) : undefined,
      data.username ? String(data.username) : null
    );
  }

  return data as T;
}

function uploadFormWithXhr(
  uploadUrl: string,
  form: FormData,
  token: string,
  fallbackError: string,
  onBytesProgress?: (loaded: number, total: number, uploadComplete: boolean) => void,
  signal?: AbortSignal
): Promise<{ attachments?: AttachmentMeta[]; error?: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore abort errors
      }
      reject(new UploadCancelledError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onBytesProgress?.(ev.loaded, ev.total, false);
      }
    };

    xhr.upload.onload = () => {
      onBytesProgress?.(1, 1, true);
    };

    xhr.onload = () => {
      cleanup();
      let data: { attachments?: AttachmentMeta[]; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}') as {
          attachments?: AttachmentMeta[];
          error?: string;
        };
      } catch {
        data = { error: xhr.responseText || fallbackError };
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new ApiError(String(data.error || fallbackError), xhr.status));
        return;
      }
      resolve(data);
    };

    xhr.onerror = () => {
      cleanup();
      reject(new ApiError(fallbackError, xhr.status || 0));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new UploadCancelledError());
    };

    xhr.send(form);
  });
}

async function compressStaticImageIfSmaller(
  file: File
): Promise<{ file: File; originalSize: number }> {
  const originalSize = Math.max(0, file.size || 0);
  // Only compress static raster images >= 80 KB. NEVER touch animated GIFs, SVGs, WebP, videos, or small files.
  const compressibleTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/tiff']);
  if (
    typeof document === 'undefined' ||
    !compressibleTypes.has((file.type || '').toLowerCase()) ||
    originalSize < 80 * 1024
  ) {
    return { file, originalSize };
  }

  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource | null = null;
    let closeBitmap: (() => void) | null = null;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      closeBitmap = () => bitmap.close();
    } else {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = url;
        });
        width = img.naturalWidth || img.width;
        height = img.naturalHeight || img.height;
        drawSource = img;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (!drawSource || width <= 0 || height <= 0) {
      closeBitmap?.();
      return { file, originalSize };
    }

    const MAX_DIM = 2560;
    let targetW = width;
    let targetH = height;
    if (Math.max(width, height) > MAX_DIM) {
      const ratio = MAX_DIM / Math.max(width, height);
      targetW = Math.max(1, Math.round(width * ratio));
      targetH = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      closeBitmap?.();
      return { file, originalSize };
    }
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);
    closeBitmap?.();

    const compressedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.84)
    );

    if (!compressedBlob || compressedBlob.size >= originalSize * 0.94) {
      return { file, originalSize };
    }

    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
    const compressedFile = new File([compressedBlob], `${baseName}.webp`, {
      type: 'image/webp',
      lastModified: file.lastModified,
    });
    return { file: compressedFile, originalSize };
  } catch {
    return { file, originalSize };
  }
}

async function uploadScopedAttachmentsWithDedup<T>(
  scope: { channelId?: string; dmThreadId?: string },
  uploadUrl: string,
  files: File[],
  token: string,
  fallbackError: string,
  options: UploadProgressOptions = {}
): Promise<T> {
  if (files.length === 0) {
    return { attachments: [] } as T;
  }

  const { onProgress, signal, sendUncompressed = false } = options;
  const totalOriginalBytes = files.reduce((acc, f) => acc + Math.max(0, f.size || 0), 0);
  const fileNames = files.map((f) => f.name || 'attachment.bin');

  const emit = (
    phase: UploadProgressInfo['phase'],
    loadedBytes: number,
    totalBytes: number,
    deduplicatedCount = 0
  ) => {
    onProgress?.({
      phase,
      loadedBytes,
      totalBytes,
      percent: computeUploadPercent(loadedBytes, totalBytes, phase),
      fileCount: files.length,
      fileNames,
      deduplicatedCount,
    });
  };

  if (signal?.aborted) throw new UploadCancelledError();
  emit('hashing', 0, totalOriginalBytes);

  // Step 1: Optimize large static raster images (preserving animated GIFs), unless "Send uncompressed" is checked.
  const preparedFiles: Array<{ file: File; originalSize: number }> = [];
  for (let i = 0; i < files.length; i += 1) {
    if (signal?.aborted) throw new UploadCancelledError();
    if (sendUncompressed) {
      preparedFiles.push({
        file: files[i],
        originalSize: Math.max(0, files[i].size || 0),
      });
    } else {
      preparedFiles.push(await compressStaticImageIfSmaller(files[i]));
    }
  }

  const MAX_CLIENT_HASH_BYTES = 64 * 1024 * 1024;
  const dedupCandidates: Array<{
    index: number;
    sha256: string;
    originalName: string;
    mimeType: string;
    originalSize: number;
  }> = [];

  if (!sendUncompressed) {
    for (let i = 0; i < preparedFiles.length; i += 1) {
      if (signal?.aborted) throw new UploadCancelledError();
      const { file, originalSize } = preparedFiles[i];
      if (file.size > 0 && file.size <= MAX_CLIENT_HASH_BYTES) {
        try {
          const hash = await computeFileSha256(file);
          dedupCandidates.push({
            index: i,
            sha256: hash,
            originalName: file.name || 'attachment.bin',
            mimeType: file.type || 'application/octet-stream',
            originalSize,
          });
        } catch {
          // Fallback to standard upload if hashing fails
        }
      }
    }
  }

  const matchedByIndex = new Map<number, AttachmentMeta>();
  if (dedupCandidates.length > 0) {
    if (signal?.aborted) throw new UploadCancelledError();
    emit('dedup', 0, totalOriginalBytes);
    try {
      const dedupRes = await apiRequest<{
        matched: Array<{ index: number; attachment: AttachmentMeta }>;
      }>('/api/attachments/check-dedup', {
        method: 'POST',
        token,
        signal,
        body: {
          channelId: scope.channelId || null,
          dmThreadId: scope.dmThreadId || null,
          sendUncompressed: false,
          files: dedupCandidates,
        },
      });
      for (const item of dedupRes.matched || []) {
        matchedByIndex.set(item.index, item.attachment);
      }
    } catch (err) {
      if (signal?.aborted) throw new UploadCancelledError();
      // If pre-check fails (e.g. older server), gracefully fall back to full upload
      void err;
    }
  }

  // Step 2: Only upload files that were NOT already deduplicated on the NAS!
  const missingIndices: number[] = [];
  for (let i = 0; i < preparedFiles.length; i += 1) {
    if (!matchedByIndex.has(i)) {
      missingIndices.push(i);
    }
  }

  let newlyUploaded: AttachmentMeta[] = [];
  if (missingIndices.length === 0) {
    emit('reused', totalOriginalBytes, totalOriginalBytes, matchedByIndex.size);
  } else {
    if (signal?.aborted) throw new UploadCancelledError();
    const form = new FormData();
    const originalSizesMap: Record<string, number> = {};
    let uploadBatchBytes = 0;
    for (const idx of missingIndices) {
      const { file, originalSize } = preparedFiles[idx];
      originalSizesMap[file.name] = originalSize;
      uploadBatchBytes += Math.max(0, file.size || 0);
    }
    // IMPORTANT: Append metadata fields BEFORE 'files' so Busboy reads them before streaming file payloads.
    if (sendUncompressed) {
      form.append('sendUncompressed', '1');
    }
    form.append('originalSizes', JSON.stringify(originalSizesMap));
    for (const idx of missingIndices) {
      const { file } = preparedFiles[idx];
      form.append('files', file, file.name);
    }

    const effectiveUploadUrl = sendUncompressed
      ? `${uploadUrl}${uploadUrl.includes('?') ? '&' : '?'}uncompressed=1`
      : uploadUrl;
    emit('uploading', 0, uploadBatchBytes || totalOriginalBytes, matchedByIndex.size);
    const data = await uploadFormWithXhr(
      effectiveUploadUrl,
      form,
      token,
      fallbackError,
      (loaded, total, uploadComplete) => {
        if (uploadComplete) {
          emit('processing', uploadBatchBytes || total, uploadBatchBytes || total, matchedByIndex.size);
        } else {
          emit('uploading', loaded, total, matchedByIndex.size);
        }
      },
      signal
    );
    newlyUploaded = data.attachments || [];
    emit('done', uploadBatchBytes || totalOriginalBytes, uploadBatchBytes || totalOriginalBytes, matchedByIndex.size);
  }

  // Reassemble attachments in the exact original file order
  const ordered: AttachmentMeta[] = [];
  let uploadCursor = 0;
  for (let i = 0; i < files.length; i += 1) {
    const matched = matchedByIndex.get(i);
    if (matched) {
      ordered.push(matched);
    } else if (uploadCursor < newlyUploaded.length) {
      ordered.push(newlyUploaded[uploadCursor]);
      uploadCursor += 1;
    }
  }

  return { attachments: ordered } as T;
}

export async function uploadAttachments<T>(
  channelId: string,
  files: File[],
  token: string,
  options?: UploadProgressOptions
): Promise<T> {
  return uploadScopedAttachmentsWithDedup<T>(
    { channelId },
    `/api/channels/${encodeURIComponent(channelId)}/attachments`,
    files,
    token,
    'Attachment upload failed',
    options
  );
}

export async function uploadDmAttachments<T>(
  threadId: string,
  files: File[],
  token: string,
  options?: UploadProgressOptions
): Promise<T> {
  return uploadScopedAttachmentsWithDedup<T>(
    { dmThreadId: threadId },
    `/api/dms/${encodeURIComponent(threadId)}/attachments`,
    files,
    token,
    'DM attachment upload failed',
    options
  );
}

export async function deleteStagedAttachment(attachmentId: string, token: string): Promise<void> {
  try {
    await apiRequest(`/api/attachments/staged/${encodeURIComponent(attachmentId)}`, {
      method: 'DELETE',
      token,
    });
  } catch {
    // Ignore best-effort staged attachment cleanup errors
  }
}

export async function fetchChannelMedia(
  channelId: string,
  token: string
): Promise<{ items: ChannelMediaItem[] }> {
  return apiRequest<{ items: ChannelMediaItem[] }>(
    `/api/channels/${encodeURIComponent(channelId)}/media`,
    { token }
  );
}

export async function fetchDmMedia(
  threadId: string,
  token: string
): Promise<{ items: ChannelMediaItem[] }> {
  return apiRequest<{ items: ChannelMediaItem[] }>(
    `/api/dms/${encodeURIComponent(threadId)}/media`,
    { token }
  );
}

export async function uploadCustomIcon(
  file: File,
  token: string
): Promise<{ id: string; mimeType: string; originalSize: number; compressedSize: number }> {
  const form = new FormData();
  form.append('icon', file, file.name);

  const res = await fetch('/api/icons', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Icon upload failed'), res.status);
  }
  return data.icon as { id: string; mimeType: string; originalSize: number; compressedSize: number };
}

export async function uploadCustomReaction(
  file: File,
  name: string,
  serverId: string | null,
  token: string
): Promise<CustomReaction> {
  const form = new FormData();
  if (name.trim()) form.append('name', name.trim());
  if (serverId) form.append('serverId', serverId);
  form.append('media', file, file.name);

  const res = await fetch('/api/custom-reactions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Custom reaction upload failed'), res.status);
  }
  return data.customReaction as CustomReaction;
}

export async function fetchAuthorizedBlob(url: string, token: string): Promise<Blob> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new ApiError(`Download failed (${res.status})`, res.status);
  }
  return res.blob();
}

export async function uploadServerBackground(
  serverId: string,
  file: File,
  token: string
): Promise<{ id: string; mimeType: string; fileSize: number }> {
  const form = new FormData();
  form.append('background', file, file.name);
  const res = await fetch(`/api/servers/${encodeURIComponent(serverId)}/background`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Server background upload failed'), res.status);
  }
  return data.background as { id: string; mimeType: string; fileSize: number };
}

export async function updateServerTheme(
  serverId: string,
  themeConfig: import('../shared/types').ServerThemeConfig | null,
  token: string
): Promise<{ server: import('../shared/types').ServerSummary }> {
  return apiRequest<{ server: import('../shared/types').ServerSummary }>(
    `/api/servers/${encodeURIComponent(serverId)}/theme`,
    {
      method: 'PATCH',
      token,
      body: { themeConfig },
    }
  );
}

export async function deleteServerBackground(
  serverId: string,
  token: string
): Promise<{ server: import('../shared/types').ServerSummary }> {
  return apiRequest<{ server: import('../shared/types').ServerSummary }>(
    `/api/servers/${encodeURIComponent(serverId)}/background`,
    {
      method: 'DELETE',
      token,
    }
  );
}

export function formatBytesClient(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatRetentionClient(minutes: number | null): string {
  if (minutes === null || minutes === undefined) return 'Inherit';
  if (minutes <= 0) return 'Keep forever';
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 day' : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${minutes} min`;
}
