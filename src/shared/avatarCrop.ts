export interface AvatarCropState {
  /** Relative zoom factor (1.0 = cover-fit square; < 1.0 = zoom out to fit whole image; up to 3.0 = zoom in) */
  zoom: number;
  /** Horizontal offset in viewport CSS pixels relative to center */
  offsetX: number;
  /** Vertical offset in viewport CSS pixels relative to center */
  offsetY: number;
}

export interface DrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_AVATAR_ZOOM = 0.4;
export const MAX_AVATAR_ZOOM = 3.0;

/**
 * Computes the zoom value that fits the entire image inside a square viewport without cropping.
 */
export function computeFitZoom(naturalWidth: number, naturalHeight: number): number {
  if (naturalWidth <= 0 || naturalHeight <= 0) return 1;
  const coverScale = Math.max(1 / naturalWidth, 1 / naturalHeight);
  const containScale = Math.min(1 / naturalWidth, 1 / naturalHeight);
  const ratio = containScale / coverScale;
  return Math.max(MIN_AVATAR_ZOOM, Math.min(1, Math.round(ratio * 100) / 100));
}

/**
 * Computes the drawn image rectangle inside a square viewport (or output canvas) of size `boxSize`.
 */
export function computeAvatarDrawRect(
  naturalWidth: number,
  naturalHeight: number,
  boxSize: number,
  state: AvatarCropState,
  viewportSize: number
): DrawRect {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const safeViewport = Math.max(1, viewportSize);
  const zoom = Math.max(MIN_AVATAR_ZOOM, Math.min(MAX_AVATAR_ZOOM, state.zoom));

  // Base cover scale fills the square box when zoom === 1
  const baseCoverScale = Math.max(boxSize / safeW, boxSize / safeH);
  const drawW = safeW * baseCoverScale * zoom;
  const drawH = safeH * baseCoverScale * zoom;

  const scaleToBox = boxSize / safeViewport;
  const x = (boxSize - drawW) / 2 + state.offsetX * scaleToBox;
  const y = (boxSize - drawH) / 2 + state.offsetY * scaleToBox;

  return { x, y, width: drawW, height: drawH };
}

/**
 * Clamps drag offsets so the image never gets lost completely outside the crop box.
 */
export function clampAvatarOffsets(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
  offsetX: number,
  offsetY: number
): { offsetX: number; offsetY: number } {
  const rect = computeAvatarDrawRect(
    naturalWidth,
    naturalHeight,
    viewportSize,
    { zoom, offsetX: 0, offsetY: 0 },
    viewportSize
  );
  // Allow panning up to half the overflow (when zoomed in) or half the remaining slack (when zoomed out)
  const maxX = Math.max(Math.abs(rect.width - viewportSize) / 2, viewportSize * 0.35);
  const maxY = Math.max(Math.abs(rect.height - viewportSize) / 2, viewportSize * 0.35);
  return {
    offsetX: Math.max(-maxX, Math.min(maxX, offsetX)),
    offsetY: Math.max(-maxY, Math.min(maxY, offsetY)),
  };
}
