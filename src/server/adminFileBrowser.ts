import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { resolveSafeChildPath } from './permissions';

export type AdminAttachmentCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'archive'
  | 'other';

export type AdminAttachmentScope = 'channel' | 'dm' | 'staged';

export type AdminAttachmentSort =
  | 'newest'
  | 'oldest'
  | 'largest'
  | 'smallest'
  | 'name';

export interface AdminAttachmentItem {
  id: string;
  originalName: string;
  mimeType: string;
  category: AdminAttachmentCategory;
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
  scopeType: AdminAttachmentScope;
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

export interface AdminAttachmentsSummary {
  totalCount: number;
  filteredCount: number;
  totalOriginalBytes: number;
  totalCompressedBytes: number;
  uniqueDiskBytes: number;
  missingOnDiskCount: number;
  categoryCounts: Record<AdminAttachmentCategory, number>;
}

export interface AdminAttachmentsResponse {
  items: AdminAttachmentItem[];
  summary: AdminAttachmentsSummary;
  facets: {
    servers: Array<{ id: string; name: string }>;
    uploaders: Array<{ id: string; username: string; displayName: string }>;
  };
  limit: number;
  offset: number;
}

export interface AdminAttachmentsQueryParams {
  q?: string;
  category?: string;
  scope?: string;
  serverId?: string;
  uploaderId?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}

const SAFE_INLINE_EXACT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
  'application/pdf',
  'text/plain',
]);

const DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.log',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.rtf',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
]);

const ARCHIVE_EXTENSIONS = new Set([
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.7z',
  '.rar',
  '.zst',
]);

/**
 * Only non-scripting media and plain-text/PDF types are permitted for inline preview.
 * Explicitly excludes HTML, SVG, XML, and JavaScript to eliminate active-content XSS.
 */
export function isSafeInlinePreviewMime(mimeType: string): boolean {
  const normalized = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return SAFE_INLINE_EXACT_MIMES.has(normalized);
}

export function classifyAttachmentCategory(
  mimeType: string,
  originalName: string
): AdminAttachmentCategory {
  const mime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = path.extname(String(originalName || '')).toLowerCase();

  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico', '.svg'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.ogv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.opus'].includes(ext)) {
    return 'audio';
  }
  if (
    ARCHIVE_EXTENSIONS.has(ext) ||
    mime === 'application/zip' ||
    mime === 'application/x-gzip' ||
    mime === 'application/x-tar' ||
    mime === 'application/x-7z-compressed' ||
    mime === 'application/x-rar-compressed' ||
    mime === 'application/vnd.rar'
  ) {
    return 'archive';
  }
  if (
    DOCUMENT_EXTENSIONS.has(ext) ||
    mime === 'application/pdf' ||
    mime === 'application/json' ||
    mime.startsWith('text/') ||
    mime.includes('wordprocessingml') ||
    mime.includes('spreadsheetml') ||
    mime.includes('presentationml')
  ) {
    return 'document';
  }
  return 'other';
}

export function normalizeAttachmentSort(raw?: string): AdminAttachmentSort {
  switch (String(raw || '').toLowerCase()) {
    case 'oldest':
      return 'oldest';
    case 'largest':
      return 'largest';
    case 'smallest':
      return 'smallest';
    case 'name':
      return 'name';
    default:
      return 'newest';
  }
}

export function queryAdminAttachments(
  db: DatabaseSync,
  attachmentsDir: string,
  params: AdminAttachmentsQueryParams = {}
): AdminAttachmentsResponse {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(params.limit) || 60)));
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const sort = normalizeAttachmentSort(params.sort);
  const q = String(params.q || '').trim().toLowerCase();
  const categoryFilter = String(params.category || 'all').trim().toLowerCase();
  const scopeFilter = String(params.scope || 'all').trim().toLowerCase();
  const serverIdFilter = String(params.serverId || '').trim();
  const uploaderIdFilter = String(params.uploaderId || '').trim();

  // Check whether forum_thread_id exists (it is added via migration on older DBs)
  const attCols = db.prepare('PRAGMA table_info(attachments)').all() as Array<{ name: string }>;
  const hasForumThreadId = attCols.some((c) => c.name === 'forum_thread_id');

  const rawRows = db
    .prepare(
      `SELECT
        a.id,
        a.original_name,
        a.mime_type,
        a.original_size,
        a.compressed_size,
        a.compression_ratio,
        a.sha256,
        a.stored_filename,
        a.created_at,
        a.channel_id,
        a.dm_thread_id,
        a.message_id,
        ${hasForumThreadId ? 'a.forum_thread_id' : 'NULL AS forum_thread_id'},
        a.uploader_id,
        u.username AS uploader_username,
        u.display_name AS uploader_display_name,
        u.avatar_color AS uploader_avatar_color,
        c.name AS channel_name,
        c.server_id AS server_id,
        s.name AS server_name,
        ${hasForumThreadId ? 'ft.title AS forum_thread_title' : 'NULL AS forum_thread_title'},
        ua.display_name AS dm_user_a_name,
        ub.display_name AS dm_user_b_name
      FROM attachments a
      LEFT JOIN users u ON u.id = a.uploader_id
      LEFT JOIN channels c ON c.id = a.channel_id
      LEFT JOIN servers s ON s.id = c.server_id
      ${hasForumThreadId ? 'LEFT JOIN forum_threads ft ON ft.id = a.forum_thread_id' : ''}
      LEFT JOIN dm_threads dt ON dt.id = a.dm_thread_id
      LEFT JOIN users ua ON ua.id = dt.user_a_id
      LEFT JOIN users ub ON ub.id = dt.user_b_id
      ORDER BY a.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  // Count how many DB records reference each stored_filename (deduplication refcount)
  const blobRefCounts = new Map<string, number>();
  for (const row of rawRows) {
    const fn = String(row.stored_filename || '');
    blobRefCounts.set(fn, (blobRefCounts.get(fn) || 0) + 1);
  }

  // Memoize filesystem checks per unique stored_filename so deduped files only stat once
  const blobDiskStatus = new Map<string, { exists: boolean; size: number }>();
  let uniqueDiskBytes = 0;
  for (const fn of blobRefCounts.keys()) {
    let exists = false;
    let size = 0;
    try {
      const safePath = resolveSafeChildPath(attachmentsDir, fn);
      if (fs.existsSync(safePath)) {
        const st = fs.statSync(safePath);
        if (st.isFile()) {
          exists = true;
          size = st.size;
          uniqueDiskBytes += size;
        }
      }
    } catch {
      exists = false;
    }
    blobDiskStatus.set(fn, { exists, size });
  }

  const categoryCounts: Record<AdminAttachmentCategory, number> = {
    image: 0,
    video: 0,
    audio: 0,
    document: 0,
    archive: 0,
    other: 0,
  };

  const serverFacetMap = new Map<string, string>();
  const uploaderFacetMap = new Map<string, { username: string; displayName: string }>();

  let totalOriginalBytes = 0;
  let totalCompressedBytes = 0;
  let missingOnDiskCount = 0;

  const allItems: AdminAttachmentItem[] = rawRows.map((r) => {
    const originalName = String(r.original_name || 'attachment');
    const mimeType = String(r.mime_type || 'application/octet-stream');
    const storedFilename = String(r.stored_filename || '');
    const originalSize = Number(r.original_size || 0);
    const compressedSize = Number(r.compressed_size || 0);
    const compressionRatio = Number(r.compression_ratio || 1);
    const category = classifyAttachmentCategory(mimeType, originalName);
    const disk = blobDiskStatus.get(storedFilename) || { exists: false, size: 0 };

    totalOriginalBytes += originalSize;
    totalCompressedBytes += compressedSize;
    categoryCounts[category] += 1;
    if (!disk.exists) {
      missingOnDiskCount += 1;
    }

    const serverId = r.server_id ? String(r.server_id) : null;
    const serverName = r.server_name ? String(r.server_name) : null;
    const channelId = r.channel_id ? String(r.channel_id) : null;
    const channelName = r.channel_name ? String(r.channel_name) : null;
    const dmThreadId = r.dm_thread_id ? String(r.dm_thread_id) : null;
    const messageId = r.message_id ? String(r.message_id) : null;
    const uploaderId = String(r.uploader_id || '');
    const uploaderUsername = String(r.uploader_username || 'unknown');
    const uploaderDisplayName = String(r.uploader_display_name || uploaderUsername);

    if (serverId && serverName) {
      serverFacetMap.set(serverId, serverName);
    }
    if (uploaderId) {
      uploaderFacetMap.set(uploaderId, {
        username: uploaderUsername,
        displayName: uploaderDisplayName,
      });
    }

    let scopeType: AdminAttachmentScope = 'staged';
    if (messageId) {
      if (dmThreadId) scopeType = 'dm';
      else if (channelId) scopeType = 'channel';
    }

    const dmUserA = r.dm_user_a_name ? String(r.dm_user_a_name) : null;
    const dmUserB = r.dm_user_b_name ? String(r.dm_user_b_name) : null;
    const dmParticipants = dmThreadId
      ? dmUserA && dmUserB
        ? `${dmUserA} ↔ ${dmUserB}`
        : 'Direct Message'
      : null;

    const storageMode: 'brotli' | 'gzip' | 'raw' = storedFilename.endsWith('.raw')
      ? 'raw'
      : storedFilename.endsWith('.br')
        ? 'brotli'
        : 'gzip';

    return {
      id: String(r.id),
      originalName,
      mimeType,
      category,
      canInlinePreview: disk.exists && isSafeInlinePreviewMime(mimeType),
      originalSize,
      compressedSize,
      compressionRatio,
      sha256: String(r.sha256 || ''),
      storedFilename,
      storageMode,
      createdAt: Number(r.created_at || 0),
      uploaderId,
      uploaderUsername,
      uploaderDisplayName,
      uploaderAvatarColor: String(r.uploader_avatar_color || '#0095D5'),
      scopeType,
      serverId,
      serverName,
      channelId,
      channelName,
      forumThreadId: r.forum_thread_id ? String(r.forum_thread_id) : null,
      forumThreadTitle: r.forum_thread_title ? String(r.forum_thread_title) : null,
      dmThreadId,
      dmParticipants,
      messageId,
      fileExistsOnDisk: disk.exists,
      sharedBlobCount: blobRefCounts.get(storedFilename) || 1,
    };
  });

  const filtered = allItems.filter((item) => {
    if (categoryFilter && categoryFilter !== 'all' && item.category !== categoryFilter) {
      return false;
    }
    if (scopeFilter && scopeFilter !== 'all' && item.scopeType !== scopeFilter) {
      return false;
    }
    if (serverIdFilter && item.serverId !== serverIdFilter) {
      return false;
    }
    if (uploaderIdFilter && item.uploaderId !== uploaderIdFilter) {
      return false;
    }
    if (q) {
      const haystack = [
        item.originalName,
        item.mimeType,
        item.uploaderUsername,
        item.uploaderDisplayName,
        item.serverName || '',
        item.channelName || '',
        item.forumThreadTitle || '',
        item.dmParticipants || '',
        item.sha256,
        item.id,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sort) {
      case 'oldest':
        return a.createdAt - b.createdAt;
      case 'largest':
        return b.originalSize - a.originalSize || b.createdAt - a.createdAt;
      case 'smallest':
        return a.originalSize - b.originalSize || b.createdAt - a.createdAt;
      case 'name':
        return a.originalName.localeCompare(b.originalName, undefined, { sensitivity: 'base' });
      case 'newest':
      default:
        return b.createdAt - a.createdAt;
    }
  });

  const paged = filtered.slice(offset, offset + limit);

  return {
    items: paged,
    summary: {
      totalCount: allItems.length,
      filteredCount: filtered.length,
      totalOriginalBytes,
      totalCompressedBytes,
      uniqueDiskBytes,
      missingOnDiskCount,
      categoryCounts,
    },
    facets: {
      servers: Array.from(serverFacetMap.entries())
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      uploaders: Array.from(uploaderFacetMap.entries())
        .map(([id, u]) => ({ id, username: u.username, displayName: u.displayName }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    },
    limit,
    offset,
  };
}
