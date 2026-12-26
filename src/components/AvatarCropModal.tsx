import React, { useEffect, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut, Maximize2, Square, RotateCcw, Check, Move } from 'lucide-react';
import {
  MIN_AVATAR_ZOOM,
  MAX_AVATAR_ZOOM,
  clampAvatarOffsets,
  computeAvatarDrawRect,
  computeFitZoom,
} from '../shared/avatarCrop';

interface AvatarCropModalProps {
  file: File;
  shape?: 'circle' | 'rounded';
  title?: string;
  onCancel: () => void;
  onConfirm: (fileToUpload: File) => void | Promise<void>;
}

const VIEWPORT_SIZE = 264;
const EXPORT_SIZE = 512;

type BackdropMode = 'transparent' | 'dark' | 'light';

export function AvatarCropModal({
  file,
  shape = 'circle',
  title = 'Adjust Picture',
  onCancel,
  onConfirm,
}: AvatarCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [backdrop, setBackdrop] = useState<BackdropMode>('transparent');
  const [dragging, setDragging] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragOriginRef = useRef<{
    pointerX: number;
    pointerY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  const isAnimatedGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function handleImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    setNaturalSize({ width: w, height: h });
    // Start with the entire image visible (no forced autocrop!) so the user decides whether to zoom in
    const initialZoom = w !== h ? computeFitZoom(w, h) : 1;
    setZoom(initialZoom);
    setOffsetX(0);
    setOffsetY(0);
  }

  function applyZoom(nextZoomRaw: number) {
    const nextZoom = Math.max(
      MIN_AVATAR_ZOOM,
      Math.min(MAX_AVATAR_ZOOM, Math.round(nextZoomRaw * 100) / 100)
    );
    setZoom(nextZoom);
    if (naturalSize) {
      const clamped = clampAvatarOffsets(
        naturalSize.width,
        naturalSize.height,
        VIEWPORT_SIZE,
        nextZoom,
        offsetX,
        offsetY
      );
      setOffsetX(clamped.offsetX);
      setOffsetY(clamped.offsetY);
    }
  }

  function handleFitFull() {
    if (!naturalSize) return;
    const fit = computeFitZoom(naturalSize.width, naturalSize.height);
    setZoom(fit);
    setOffsetX(0);
    setOffsetY(0);
  }

  function handleFillFrame() {
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  }

  function handleReset() {
    if (!naturalSize) {
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
      return;
    }
    const fit = naturalSize.width !== naturalSize.height
      ? computeFitZoom(naturalSize.width, naturalSize.height)
      : 1;
    setZoom(fit);
    setOffsetX(0);
    setOffsetY(0);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!naturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragOriginRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      startOffsetX: offsetX,
      startOffsetY: offsetY,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !dragOriginRef.current || !naturalSize) return;
    const dx = e.clientX - dragOriginRef.current.pointerX;
    const dy = e.clientY - dragOriginRef.current.pointerY;
    const clamped = clampAvatarOffsets(
      naturalSize.width,
      naturalSize.height,
      VIEWPORT_SIZE,
      zoom,
      dragOriginRef.current.startOffsetX + dx,
      dragOriginRef.current.startOffsetY + dy
    );
    setOffsetX(clamped.offsetX);
    setOffsetY(clamped.offsetY);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already released
      }
    }
    setDragging(false);
    dragOriginRef.current = null;
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    applyZoom(zoom + delta);
  }

  async function handleConfirmCrop() {
    if (!imgRef.current || !naturalSize) return;
    setSaving(true);
    setError(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize image canvas.');

      if (backdrop === 'dark') {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      } else if (backdrop === 'light') {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      }

      const rect = computeAvatarDrawRect(
        naturalSize.width,
        naturalSize.height,
        EXPORT_SIZE,
        { zoom, offsetX, offsetY },
        VIEWPORT_SIZE
      );
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(imgRef.current, rect.x, rect.y, rect.width, rect.height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png', 0.95)
      );
      if (!blob) throw new Error('Failed to encode adjusted image.');

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'avatar';
      const croppedFile = new File([blob], `${baseName}-cropped.png`, {
        type: 'image/png',
      });
      await onConfirm(croppedFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save cropped image.');
      setSaving(false);
    }
  }

  async function handleUseOriginalGif() {
    setSaving(true);
    setError(null);
    try {
      await onConfirm(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload GIF.');
      setSaving(false);
    }
  }

  const drawRect = naturalSize
    ? computeAvatarDrawRect(
        naturalSize.width,
        naturalSize.height,
        VIEWPORT_SIZE,
        { zoom, offsetX, offsetY },
        VIEWPORT_SIZE
      )
    : null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-crop-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--rn-border)]">
          <div>
            <h2
              id="avatar-crop-title"
              className="text-sm font-semibold text-[var(--rn-text-primary)]"
            >
              {title}
            </h2>
            <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5 flex items-center gap-1">
              <Move className="w-3 h-3" />
              <span>Drag to reposition · Scroll or slide to zoom in/out</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            aria-label="Close picture cropper"
            className="p-1.5 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          {/* Interactive crop canvas */}
          <div className="flex justify-center">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheel}
              style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
              className={`relative select-none touch-none overflow-hidden border-2 border-[var(--rn-accent)] ${
                shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
              } ${dragging ? 'cursor-grabbing' : 'cursor-grab'} ${
                backdrop === 'dark'
                  ? 'bg-[#0F172A]'
                  : backdrop === 'light'
                  ? 'bg-[#F8FAFC]'
                  : 'bg-[var(--rn-bg-rail)]'
              }`}
              data-testid="avatar-crop-viewport"
            >
              {imageUrl && (
                <img
                  ref={imgRef}
                  src={imageUrl}
                  alt="Crop preview"
                  onLoad={handleImageLoad}
                  draggable={false}
                  style={
                    drawRect
                      ? {
                          position: 'absolute',
                          left: `${drawRect.x}px`,
                          top: `${drawRect.y}px`,
                          width: `${drawRect.width}px`,
                          height: `${drawRect.height}px`,
                          maxWidth: 'none',
                          maxHeight: 'none',
                        }
                      : { opacity: 0 }
                  }
                />
              )}
              {/* Subtle center alignment crosshair while dragging */}
              {dragging && (
                <div className="pointer-events-none absolute inset-0 border border-white/25" />
              )}
            </div>
          </div>

          {/* Zoom slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--rn-text-muted)]">
              <label htmlFor="avatar-crop-zoom" className="font-medium text-[var(--rn-text-secondary)]">
                Zoom
              </label>
              <span className="font-mono tabular-nums">{Math.round(zoom * 100)}%</span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => applyZoom(zoom - 0.1)}
                aria-label="Zoom out"
                className="p-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                id="avatar-crop-zoom"
                type="range"
                min={MIN_AVATAR_ZOOM}
                max={MAX_AVATAR_ZOOM}
                step={0.01}
                value={zoom}
                onChange={(e) => applyZoom(Number(e.target.value))}
                className="flex-1 accent-[var(--rn-accent)]"
              />
              <button
                type="button"
                onClick={() => applyZoom(zoom + 0.1)}
                aria-label="Zoom in"
                className="p-1.5 rounded-lg bg-[var(--rn-bg-elevated)] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Fit / Fill / Reset + Backdrop fill selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleFitFull}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-[11px] font-medium text-[var(--rn-text-primary)]"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Fit Full</span>
              </button>
              <button
                type="button"
                onClick={handleFillFrame}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-[11px] font-medium text-[var(--rn-text-primary)]"
              >
                <Square className="w-3 h-3" />
                <span>Fill Frame</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset crop"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-[11px] font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="flex items-center gap-1 text-[11px]">
              <span className="text-[var(--rn-text-muted)] mr-0.5">Bg:</span>
              {(['transparent', 'dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setBackdrop(mode)}
                  className={`px-2 py-1 rounded text-[11px] capitalize border ${
                    backdrop === mode
                      ? 'border-[var(--rn-accent)] bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)]'
                      : 'border-[var(--rn-border)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                  }`}
                >
                  {mode === 'transparent' ? 'None' : mode}
                </button>
              ))}
            </div>
          </div>

          {isAnimatedGif && (
            <div className="p-2.5 rounded-lg bg-[var(--rn-accent)]/10 border border-[var(--rn-accent)]/30 text-[11px] text-[var(--rn-text-secondary)] leading-relaxed">
              <strong className="text-[var(--rn-text-primary)]">Animated GIF detected:</strong>{' '}
              Use <strong className="text-[var(--rn-text-primary)]">Keep Animated GIF</strong> to
              preserve animation across avatars and icons. Cropping converts it to a static PNG.
            </div>
          )}

          {/* Actions */}
          <div className="pt-2 border-t border-[var(--rn-border)] flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]"
            >
              Cancel
            </button>
            {isAnimatedGif ? (
              <>
                <button
                  type="button"
                  onClick={handleConfirmCrop}
                  disabled={saving || !naturalSize}
                  className="px-3.5 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--rn-text-primary)] disabled:opacity-50"
                >
                  Crop as Static PNG
                </button>
                <button
                  type="button"
                  onClick={handleUseOriginalGif}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Uploading...' : 'Keep Animated GIF'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConfirmCrop}
                disabled={saving || !naturalSize}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-xs font-medium text-white disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Uploading...' : 'Apply & Upload'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
