import { Transform, type TransformCallback } from 'node:stream';

/**
 * Real token-bucket Transform stream that enforces bandwidth limits (KB/s)
 * on attachment uploads and downloads without buffering entire files in RAM.
 */
export class ThrottleStream extends Transform {
  private readonly bytesPerSecond: number;
  private tokens: number;
  private lastRefillMs: number;
  private totalBytesPassed = 0;

  constructor(kbps: number) {
    super();
    this.bytesPerSecond = kbps > 0 ? Math.max(1024, Math.floor(kbps * 1024)) : 0;
    this.tokens = this.bytesPerSecond;
    this.lastRefillMs = Date.now();
  }

  public getBytesPassed(): number {
    return this.totalBytesPassed;
  }

  private refillTokens(): void {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(
        this.bytesPerSecond,
        this.tokens + elapsedSec * this.bytesPerSecond
      );
      this.lastRefillMs = now;
    }
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: TransformCallback
  ): void {
    this.totalBytesPassed += chunk.length;

    if (this.bytesPerSecond <= 0) {
      this.push(chunk);
      callback();
      return;
    }

    const sendSlice = (offset: number): void => {
      if (offset >= chunk.length) {
        callback();
        return;
      }

      this.refillTokens();
      const maxChunk = Math.max(1024, Math.floor(this.bytesPerSecond / 10));
      const remaining = chunk.length - offset;
      const toSend = Math.min(remaining, maxChunk);

      if (this.tokens >= toSend) {
        this.tokens -= toSend;
        this.push(chunk.subarray(offset, offset + toSend));
        sendSlice(offset + toSend);
      } else {
        const deficit = toSend - this.tokens;
        const delayMs = Math.max(10, Math.ceil((deficit / this.bytesPerSecond) * 1000));
        setTimeout(() => sendSlice(offset), delayMs);
      }
    };

    sendSlice(0);
  }
}

export function computeEffectiveBandwidthKbps(
  globalKbps: number,
  perConnectionKbps: number,
  activeTransfers: number
): number {
  const safeActive = Math.max(1, activeTransfers);
  const globalShare = globalKbps > 0 ? Math.max(8, Math.floor(globalKbps / safeActive)) : 0;

  if (globalShare > 0 && perConnectionKbps > 0) {
    return Math.min(globalShare, perConnectionKbps);
  }
  return globalShare || perConnectionKbps || 0;
}

export function calculateCompressionStats(
  originalBytes: number,
  compressedBytes: number
): { savedBytes: number; compressionRatio: number; savingsPercent: number } {
  if (originalBytes <= 0) {
    return { savedBytes: 0, compressionRatio: 1, savingsPercent: 0 };
  }
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  const compressionRatio = Number((compressedBytes / originalBytes).toFixed(3));
  const savingsPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));
  return { savedBytes, compressionRatio, savingsPercent };
}

export function formatBytes(bytes: number): string {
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
