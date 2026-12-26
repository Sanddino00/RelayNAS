import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  PictureInPicture2,
  Volume2,
  VolumeX,
  X,
  Monitor,
} from 'lucide-react';
import type { ScreenSharePreset } from '../shared/screenShare';
import { clampStreamVolume } from '../shared/voiceControls';

export interface FloatingStreamEntry {
  userId: string;
  displayName: string;
  stream: MediaStream;
  isSelf: boolean;
  quality: ScreenSharePreset;
}

interface FloatingStreamPlayerProps {
  streams: FloatingStreamEntry[];
  focusedUserId: string | null;
  onSelectStream: (userId: string) => void;
  volume: number;
  muted: boolean;
  deafened: boolean;
  outputDeviceId?: string;
  onVolumeChange: (next: number) => void;
  onToggleMute: () => void;
  onExpandToVoice: () => void;
  onDismiss: () => void;
}

export function FloatingStreamPlayer({
  streams,
  focusedUserId,
  onSelectStream,
  volume,
  muted,
  deafened,
  outputDeviceId,
  onVolumeChange,
  onToggleMute,
  onExpandToVoice,
  onDismiss,
}: FloatingStreamPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [inPip, setInPip] = useState(false);

  const active =
    streams.find((s) => s.userId === focusedUserId) ||
    streams.find((s) => !s.isSelf) ||
    streams[0] ||
    null;

  const hasAudio = Boolean(active && active.stream.getAudioTracks().length > 0);
  const effectiveVolume = clampStreamVolume(volume);
  const effectiveMuted = Boolean(active?.isSelf || muted || deafened || effectiveVolume === 0);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !active) return;
    if (el.srcObject !== active.stream) {
      el.srcObject = active.stream;
    }
    void el.play().catch(() => {
      // Autoplay fallback
    });
  }, [active]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = effectiveVolume;
    el.muted = effectiveMuted;
  }, [effectiveVolume, effectiveMuted, active]);

  useEffect(() => {
    const el = videoRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || typeof el.setSinkId !== 'function') return;
    void el.setSinkId(outputDeviceId || '').catch(() => {
      // Ignore unsupported sinkId
    });
  }, [outputDeviceId, active]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onEnter = () => setInPip(true);
    const onLeave = () => setInPip(false);
    el.addEventListener('enterpictureinpicture', onEnter);
    el.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      el.removeEventListener('enterpictureinpicture', onEnter);
      el.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [active]);

  const canUsePip =
    typeof document !== 'undefined' &&
    'pictureInPictureEnabled' in document &&
    Boolean(document.pictureInPictureEnabled);

  const handleTogglePip = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !canUsePip) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection
    }
  }, [canUsePip]);

  if (!active) return null;

  return (
    <aside
      aria-label="Floating screen share mini-player"
      data-testid="floating-stream-player"
      className="fixed bottom-20 right-5 z-40 w-[348px] max-w-[calc(100vw-2rem)] rounded-xl bg-[#0B111C] border border-[var(--rn-border)] shadow-2xl overflow-hidden text-white"
    >
      {/* Top Bar */}
      <div className="px-3 py-2 bg-[#0F172A] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#DC2626] text-[9px] font-bold uppercase tracking-wider shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            LIVE
          </span>
          <span className="text-xs font-semibold truncate">
            {active.isSelf ? 'Your Screen' : active.displayName}
          </span>
          <span className="text-[10px] font-mono text-[#94A3B8] shrink-0">
            {active.quality === '1080p30' ? '1080p' : '720p'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canUsePip && (
            <button
              type="button"
              onClick={() => void handleTogglePip()}
              title={inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
              aria-label={inPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
              className={`p-1 rounded hover:bg-white/10 transition-colors ${
                inPip ? 'text-[var(--rn-accent)]' : 'text-[#CBD5E1]'
              }`}
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onExpandToVoice}
            title="Expand to Voice Stage"
            aria-label="Expand to Voice Stage"
            className="p-1 rounded text-[#CBD5E1] hover:text-white hover:bg-white/10 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            title="Minimize stream player"
            aria-label="Minimize stream player"
            className="p-1 rounded text-[#CBD5E1] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Video Surface (Uncropped object-contain) */}
      <div
        onDoubleClick={onExpandToVoice}
        className="relative bg-black aspect-video flex items-center justify-center cursor-pointer"
      >
        <video
          ref={videoRef}
          data-testid="floating-stream-video"
          autoPlay
          playsInline
          muted={effectiveMuted}
          className="w-full h-full object-contain bg-black"
        />
        {inPip && (
          <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-1.5 text-xs text-[#CBD5E1]">
            <Monitor className="w-5 h-5 text-[var(--rn-accent)]" />
            <span>Playing in Picture-in-Picture</span>
          </div>
        )}
      </div>

      {/* Audio Controls & Multi-Stream Switcher */}
      <div className="px-3 py-2 bg-[#0F172A] border-t border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          {!active.isSelf && hasAudio ? (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute stream audio' : 'Mute stream audio'}
                className={`p-1 rounded transition-colors ${
                  muted || effectiveVolume === 0
                    ? 'text-[#FCA5A5] bg-[#DC2626]/20'
                    : 'text-[#CBD5E1] hover:bg-white/10'
                }`}
              >
                {muted || effectiveVolume === 0 ? (
                  <VolumeX className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={muted ? 0 : Math.round(effectiveVolume * 100)}
                aria-label="Floating stream volume"
                onChange={(e) => {
                  const next = Number(e.target.value) / 100;
                  if (muted && next > 0) onToggleMute();
                  onVolumeChange(next);
                }}
                className="flex-1 accent-[var(--rn-accent)]"
              />
              <span className="text-[10px] font-mono tabular-nums text-[#94A3B8] w-8 text-right">
                {muted ? '0%' : `${Math.round(effectiveVolume * 100)}%`}
              </span>
            </div>
          ) : (
            <span className="text-[10px] font-mono text-[#94A3B8]">
              {active.isSelf ? 'Broadcasting P2P preview' : 'Video-only stream'}
            </span>
          )}
        </div>

        {streams.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pt-1 border-t border-white/10">
            {streams.map((s) => (
              <button
                key={s.userId}
                type="button"
                onClick={() => onSelectStream(s.userId)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium shrink-0 transition-colors ${
                  active.userId === s.userId
                    ? 'bg-[var(--rn-accent)] text-white'
                    : 'bg-white/5 text-[#CBD5E1] hover:bg-white/15'
                }`}
              >
                {s.isSelf ? 'You' : s.displayName}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
