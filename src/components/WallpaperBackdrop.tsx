import { useEffect, useRef } from 'react';
import type { BackgroundMediaKind } from '../shared/types';

interface WallpaperBackdropProps {
  url: string | null;
  kind: BackgroundMediaKind | null;
  dim: number;
  blurPx: number;
  isLight?: boolean;
  pauseVideoWhenUnfocused?: boolean;
}

/**
 * GPU-composited full-bleed wallpaper layer supporting Images, animated GIFs,
 * and silent looping MP4/WebM videos that automatically pause when the window
 * is unfocused or hidden to conserve CPU/GPU resources.
 */
export function WallpaperBackdrop({
  url,
  kind,
  dim,
  blurPx,
  isLight = false,
  pauseVideoWhenUnfocused = true,
}: WallpaperBackdropProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (kind !== 'video' || !url) return;
    const video = videoRef.current;
    if (!video) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const syncPlayback = () => {
      const el = videoRef.current;
      if (!el) return;
      if (prefersReducedMotion) {
        el.pause();
        return;
      }
      const hidden = document.visibilityState !== 'visible';
      const unfocused = pauseVideoWhenUnfocused && !document.hasFocus();
      if (hidden || unfocused) {
        el.pause();
      } else {
        void el.play().catch(() => {
          // Ignore browser autoplay restrictions until first interaction
        });
      }
    };

    const onBlur = () => {
      if (pauseVideoWhenUnfocused) {
        videoRef.current?.pause();
      }
    };
    const onFocus = () => syncPlayback();
    const onVisibility = () => syncPlayback();

    syncPlayback();
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [kind, url, pauseVideoWhenUnfocused]);

  if (!url || !kind) return null;

  const clampedBlur = Math.max(0, Math.min(24, blurPx));
  const clampedDim = Math.max(0, Math.min(0.9, dim));
  const mediaStyle = {
    filter: clampedBlur > 0 ? `blur(${clampedBlur}px)` : undefined,
    transform: clampedBlur > 0 ? 'scale(1.06)' : undefined,
  } as const;

  const scrimColor = isLight
    ? `rgba(255, 255, 255, ${clampedDim.toFixed(2)})`
    : `rgba(6, 9, 14, ${clampedDim.toFixed(2)})`;

  return (
    <div
      data-testid="wallpaper-backdrop"
      data-wallpaper-kind={kind}
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none"
    >
      {kind === 'video' ? (
        <video
          ref={videoRef}
          src={url}
          autoPlay
          loop
          muted
          playsInline
          style={mediaStyle}
          className="w-full h-full object-cover"
        />
      ) : (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          style={mediaStyle}
          className="w-full h-full object-cover"
        />
      )}
      <div
        className="absolute inset-0"
        style={{ backgroundColor: scrimColor }}
      />
    </div>
  );
}
