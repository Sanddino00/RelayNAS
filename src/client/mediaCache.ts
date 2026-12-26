import { fetchAuthorizedBlob } from './api';

interface CachedMediaEntry {
  objectUrl: string;
  sizeBytes: number;
}

const blobUrlCache = new Map<string, CachedMediaEntry>();
const inFlight = new Map<string, Promise<string | null>>();

let maxCacheBytes = 64 * 1024 * 1024; // 64 MB default
let totalCachedBytes = 0;

function evictIfNeeded(): void {
  while (totalCachedBytes > maxCacheBytes && blobUrlCache.size > 1) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (!oldestKey) break;
    const entry = blobUrlCache.get(oldestKey);
    if (entry) {
      URL.revokeObjectURL(entry.objectUrl);
      totalCachedBytes = Math.max(0, totalCachedBytes - entry.sizeBytes);
    }
    blobUrlCache.delete(oldestKey);
  }
}

export function setMediaCacheMaxMb(maxMb: number): void {
  const safeMb = Math.max(8, Math.min(512, Math.round(maxMb || 64)));
  maxCacheBytes = safeMb * 1024 * 1024;
  evictIfNeeded();
}

export function getMediaCacheStats(): { entries: number; usedBytes: number; maxBytes: number } {
  return {
    entries: blobUrlCache.size,
    usedBytes: totalCachedBytes,
    maxBytes: maxCacheBytes,
  };
}

export function getCachedMediaUrl(cacheKey: string): string | null {
  const existing = blobUrlCache.get(cacheKey);
  if (!existing) return null;
  // Refresh LRU order
  blobUrlCache.delete(cacheKey);
  blobUrlCache.set(cacheKey, existing);
  return existing.objectUrl;
}

export function loadAuthorizedMediaUrl(url: string, token: string): Promise<string | null> {
  const existing = getCachedMediaUrl(url);
  if (existing) return Promise.resolve(existing);

  const pending = inFlight.get(url);
  if (pending) return pending;

  const promise = fetchAuthorizedBlob(url, token)
    .then((blob) => {
      const objUrl = URL.createObjectURL(blob);
      const sizeBytes = Math.max(1024, blob.size || 0);
      blobUrlCache.set(url, { objectUrl: objUrl, sizeBytes });
      totalCachedBytes += sizeBytes;
      evictIfNeeded();
      inFlight.delete(url);
      return objUrl;
    })
    .catch(() => {
      inFlight.delete(url);
      return null;
    });

  inFlight.set(url, promise);
  return promise;
}

export function clearMediaCache(): void {
  for (const entry of blobUrlCache.values()) {
    URL.revokeObjectURL(entry.objectUrl);
  }
  blobUrlCache.clear();
  inFlight.clear();
  totalCachedBytes = 0;
}
