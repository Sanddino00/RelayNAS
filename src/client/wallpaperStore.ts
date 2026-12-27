import {
  ALLOWED_BACKGROUND_MIMES,
  LOCAL_WALLPAPER_MAX_BYTES,
  getBackgroundMediaKind,
} from '../shared/appearance';
import type { BackgroundMediaKind } from '../shared/types';
import { fetchAuthorizedBlob } from './api';

const IDB_NAME = 'relaynas_local_wallpapers_v1';
const IDB_STORE = 'wallpapers';
const LOCAL_WALLPAPER_KEY = 'primary_local_wallpaper';

export interface StoredLocalWallpaperRecord {
  blob: Blob;
  name: string;
  mimeType: string;
  kind: BackgroundMediaKind;
  size: number;
  updatedAt: number;
}

function openWallpaperDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local wallpaper database.'));
  });
}

export async function saveLocalWallpaperFile(file: File): Promise<StoredLocalWallpaperRecord> {
  const mimeType = (file.type || '').toLowerCase().split(';')[0].trim();
  const kind = getBackgroundMediaKind(mimeType);
  if (!ALLOWED_BACKGROUND_MIMES.has(mimeType) || !kind) {
    throw new Error('Unsupported format. Choose a PNG, JPEG, WebP, GIF, AVIF, MP4, or WebM file.');
  }
  if (file.size <= 0) {
    throw new Error('Selected wallpaper file is empty.');
  }
  if (file.size > LOCAL_WALLPAPER_MAX_BYTES) {
    throw new Error('Local wallpaper exceeds the 75 MB limit.');
  }

  const record: StoredLocalWallpaperRecord = {
    blob: file,
    name: file.name.slice(0, 120),
    mimeType,
    kind,
    size: file.size,
    updatedAt: Date.now(),
  };

  const db = await openWallpaperDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, LOCAL_WALLPAPER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Unable to save local wallpaper.'));
    });
  } finally {
    db.close();
  }

  return record;
}

export async function loadLocalWallpaperRecord(): Promise<StoredLocalWallpaperRecord | null> {
  try {
    const db = await openWallpaperDb();
    try {
      const record = await new Promise<StoredLocalWallpaperRecord | null>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(LOCAL_WALLPAPER_KEY);
        req.onsuccess = () => resolve((req.result as StoredLocalWallpaperRecord | undefined) || null);
        req.onerror = () => reject(req.error || new Error('Failed to read local wallpaper.'));
      });
      if (!record || !(record.blob instanceof Blob)) return null;
      return record;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearLocalWallpaperRecord(): Promise<void> {
  try {
    const db = await openWallpaperDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(LOCAL_WALLPAPER_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Unable to clear local wallpaper.'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

// In-memory cache of authenticated server background Blob URLs so switching servers is instant
const serverBgUrlCache = new Map<string, string>();
const serverBgInflight = new Map<string, Promise<string>>();

export async function getOrFetchServerBackgroundUrl(
  backgroundId: string,
  token: string
): Promise<string> {
  const cached = serverBgUrlCache.get(backgroundId);
  if (cached) return cached;

  const inflight = serverBgInflight.get(backgroundId);
  if (inflight) return inflight;

  const promise = (async () => {
    const blob = await fetchAuthorizedBlob(`/api/server-backgrounds/${encodeURIComponent(backgroundId)}`, token);
    const objectUrl = URL.createObjectURL(blob);
    serverBgUrlCache.set(backgroundId, objectUrl);
    return objectUrl;
  })().finally(() => {
    serverBgInflight.delete(backgroundId);
  });

  serverBgInflight.set(backgroundId, promise);
  return promise;
}

export function clearServerBackgroundUrlCache(): void {
  for (const url of serverBgUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  serverBgUrlCache.clear();
}
