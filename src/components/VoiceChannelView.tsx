import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  ShieldCheck,
  Volume2,
  VolumeX,
  AlertCircle,
  SlidersHorizontal,
  RefreshCw,
  Keyboard,
  Radio,
  ArrowRightLeft,
  ShieldAlert,
  Activity,
  RotateCcw,
  Monitor,
  MonitorOff,
  Maximize2,
  Minimize2,
  Eye,
  X,
  Wifi,
  PictureInPicture2,
  ExternalLink,
  MonitorSmartphone,
  Speaker,
} from 'lucide-react';
import type {
  ChannelItem,
  UserProfile,
  VoiceIceConfig,
  VoiceParticipant,
} from '../shared/types';
import {
  enumerateAudioDevices,
  type AudioDeviceOption,
  type MicStatus,
  type PeerDiagnostics,
  type VoiceAudioSettings,
} from '../client/voiceEngine';
import {
  clampStreamVolume,
  formatPeerVolumePercent,
  formatPttKeyCode,
  isBindablePttKeyCode,
  MAX_NOISE_GATE_HOLD_MS,
  MIN_NOISE_GATE_HOLD_MS,
  PRESET_PTT_KEYS,
} from '../shared/voiceControls';
import {
  formatPeerTransportLabel,
  formatStreamSpecs,
  SCREEN_SHARE_PRESETS,
  type ScreenSharePreset,
} from '../shared/screenShare';
import { isRustDesktopApp } from '../client/desktopBridge';
import { CustomIconImg } from './MediaAsset';

interface VoiceChannelViewProps {
  channel: ChannelItem;
  token: string;
  currentUser: UserProfile;
  participants: VoiceParticipant[];
  serverVoiceChannels: ChannelItem[];
  canModerateVoice: boolean;
  connectedChannelId: string | null;
  muted: boolean;
  deafened: boolean;
  micStatus: MicStatus;
  micNotice: string | null;
  canConnectVoice: boolean;
  isTimedOut: boolean;
  voiceError: string | null;
  audioPlaybackBlocked?: boolean;
  onUnlockAudioPlayback?: () => void | Promise<void>;
  iceConfig: VoiceIceConfig | null;
  audioSettings: VoiceAudioSettings;
  pttActive: boolean;
  voiceInputLevel: number;
  noiseGateOpen: boolean;
  micTestActive: boolean;
  localScreenStream: MediaStream | null;
  localScreenPreset: ScreenSharePreset;
  remoteScreenStreams: Record<string, MediaStream>;
  peerDiagnostics: Record<string, PeerDiagnostics>;
  streamVolume: number;
  streamAudioMuted: boolean;
  onStreamVolumeChange: (next: number) => void;
  onToggleStreamAudioMuted: () => void;
  onPopOutMiniPlayer: (userId: string) => void;
  onOpenDesktopApp?: () => void;
  onStartScreenShare: (preset: ScreenSharePreset, includeAudio: boolean) => void | Promise<void>;
  onStopScreenShare: () => void;
  onChangeScreenShareQuality: (preset: ScreenSharePreset) => void | Promise<void>;
  onToggleMicTest: () => void | Promise<void>;
  onTestSpeakerOutput: () => void | Promise<void>;
  onModerateVoice: (
    targetUserId: string,
    action: 'server_mute' | 'move',
    opts?: { serverMuted?: boolean; targetChannelId?: string }
  ) => void;
  onUpdateAudioSettings: (next: VoiceAudioSettings) => void;
  onJoinVoice: (channelId: string) => void;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onPeerVolumeChange: (peerUserId: string, volume: number) => void;
  getPeerVolume: (peerUserId: string) => number;
}

interface ActiveStageStream {
  userId: string;
  displayName: string;
  stream: MediaStream;
  isSelf: boolean;
  quality: ScreenSharePreset;
}

export function VoiceChannelView({
  channel,
  token,
  currentUser,
  participants,
  serverVoiceChannels,
  canModerateVoice,
  connectedChannelId,
  muted,
  deafened,
  micStatus,
  micNotice,
  canConnectVoice,
  isTimedOut,
  voiceError,
  audioPlaybackBlocked = false,
  onUnlockAudioPlayback,
  iceConfig,
  audioSettings,
  pttActive,
  voiceInputLevel,
  noiseGateOpen,
  micTestActive,
  localScreenStream,
  localScreenPreset,
  remoteScreenStreams,
  peerDiagnostics,
  streamVolume,
  streamAudioMuted,
  onStreamVolumeChange,
  onToggleStreamAudioMuted,
  onPopOutMiniPlayer,
  onOpenDesktopApp,
  onStartScreenShare,
  onStopScreenShare,
  onChangeScreenShareQuality,
  onToggleMicTest,
  onTestSpeakerOutput,
  onModerateVoice,
  onUpdateAudioSettings,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onPeerVolumeChange,
  getPeerVolume,
}: VoiceChannelViewProps) {
  const isConnectedHere = connectedChannelId === channel.id;
  const otherVoiceChannels = serverVoiceChannels.filter((c) => c.id !== channel.id);
  const [, setVolTick] = useState(0);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const [recordingPttKey, setRecordingPttKey] = useState(false);
  const [testingSpeaker, setTestingSpeaker] = useState(false);
  const [inputDevices, setInputDevices] = useState<AudioDeviceOption[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioDeviceOption[]>([]);
  const prevPeerVolumeRef = useRef<Record<string, number>>({});
  const rustDesktopActive = isRustDesktopApp();

  // Discord-style P2P screen share picker & stage state
  const [showSharePicker, setShowSharePicker] = useState(false);
  const [pickerPreset, setPickerPreset] = useState<ScreenSharePreset>(localScreenPreset || '720p30');
  const [pickerIncludeAudio, setPickerIncludeAudio] = useState(true);
  const [startingShare, setStartingShare] = useState(false);
  const [watchedStreamUserId, setWatchedStreamUserId] = useState<string | null>(null);
  const [stageDismissed, setStageDismissed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoDims, setVideoDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageVideoRef = useRef<HTMLVideoElement | null>(null);

  const activeStreams = useMemo<ActiveStageStream[]>(() => {
    if (!isConnectedHere) return [];
    const list: ActiveStageStream[] = [];
    if (localScreenStream) {
      list.push({
        userId: currentUser.id,
        displayName: currentUser.displayName,
        stream: localScreenStream,
        isSelf: true,
        quality: localScreenPreset,
      });
    }
    for (const p of participants) {
      if (p.userId === currentUser.id) continue;
      const remoteStream = remoteScreenStreams[p.userId];
      if (remoteStream && remoteStream.getVideoTracks().length > 0) {
        list.push({
          userId: p.userId,
          displayName: p.displayName,
          stream: remoteStream,
          isSelf: false,
          quality: p.screenQuality === '1080p30' ? '1080p30' : '720p30',
        });
      }
    }
    return list;
  }, [
    isConnectedHere,
    localScreenStream,
    localScreenPreset,
    currentUser.id,
    currentUser.displayName,
    participants,
    remoteScreenStreams,
  ]);

  const liveParticipantCount = useMemo(
    () =>
      participants.filter(
        (p) =>
          Boolean(p.screenSharing) ||
          (p.userId === currentUser.id && Boolean(localScreenStream)) ||
          Boolean(remoteScreenStreams[p.userId])
      ).length,
    [participants, currentUser.id, localScreenStream, remoteScreenStreams]
  );

  // Auto-focus newly arrived stream unless user explicitly dismissed
  useEffect(() => {
    if (activeStreams.length === 0) {
      setWatchedStreamUserId(null);
      setStageDismissed(false);
      return;
    }
    if (watchedStreamUserId && activeStreams.some((s) => s.userId === watchedStreamUserId)) {
      return;
    }
    if (!stageDismissed) {
      // Prefer watching a remote peer's stream first, otherwise own stream preview
      const remoteFirst = activeStreams.find((s) => !s.isSelf) || activeStreams[0];
      setWatchedStreamUserId(remoteFirst.userId);
    }
  }, [activeStreams, watchedStreamUserId, stageDismissed]);

  const focusedStream = useMemo(
    () =>
      stageDismissed
        ? null
        : activeStreams.find((s) => s.userId === watchedStreamUserId) || activeStreams[0] || null,
    [activeStreams, watchedStreamUserId, stageDismissed]
  );

  // Bind MediaStream to theater <video> element
  useEffect(() => {
    const el = stageVideoRef.current;
    if (!el) return;
    if (!focusedStream) {
      el.srcObject = null;
      setVideoDims({ width: 0, height: 0 });
      return;
    }
    if (el.srcObject !== focusedStream.stream) {
      el.srcObject = focusedStream.stream;
    }
    const updateDims = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setVideoDims({ width: el.videoWidth, height: el.videoHeight });
      }
    };
    el.addEventListener('loadedmetadata', updateDims);
    el.addEventListener('resize', updateDims);
    void el.play().catch(() => {
      // Browser autoplay gesture fallback
    });
    updateDims();
    return () => {
      el.removeEventListener('loadedmetadata', updateDims);
      el.removeEventListener('resize', updateDims);
    };
  }, [focusedStream]);

  // Apply independent stream volume & output speaker device to theater <video>
  useEffect(() => {
    const el = stageVideoRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el) return;
    el.volume = clampStreamVolume(streamVolume);
    if (typeof el.setSinkId === 'function') {
      void el.setSinkId(audioSettings.outputDeviceId || '').catch(() => {
        // Ignore unsupported sinkId
      });
    }
  }, [streamVolume, audioSettings.outputDeviceId, focusedStream]);

  // Track browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleStageFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageContainerRef.current?.requestFullscreen) {
        await stageContainerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  const canUseStagePip =
    typeof document !== 'undefined' &&
    'pictureInPictureEnabled' in document &&
    Boolean(document.pictureInPictureEnabled);

  const toggleStagePip = useCallback(async () => {
    const el = stageVideoRef.current;
    if (!el || !canUseStagePip) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection
    }
  }, [canUseStagePip]);

  const handleSpeakerTestClick = useCallback(async () => {
    setTestingSpeaker(true);
    try {
      await onTestSpeakerOutput();
    } finally {
      setTimeout(() => setTestingSpeaker(false), 650);
    }
  }, [onTestSpeakerOutput]);

  const refreshDevices = useCallback(async () => {
    const res = await enumerateAudioDevices();
    setInputDevices(res.inputs);
    setOutputDevices(res.outputs);
  }, []);

  useEffect(() => {
    if (showAudioSettings) {
      void refreshDevices();
    }
  }, [showAudioSettings, refreshDevices, micStatus]);

  // Capture any keyboard key while recording a custom Push-to-Talk hotkey
  useEffect(() => {
    if (!recordingPttKey) {
      delete document.body.dataset.pttRecording;
      return;
    }
    document.body.dataset.pttRecording = 'true';
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRecordingPttKey(false);
        return;
      }
      if (!isBindablePttKeyCode(e.code)) return;
      onUpdateAudioSettings({
        ...audioSettings,
        pushToTalk: true,
        pttKey: e.code,
      });
      setRecordingPttKey(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      delete document.body.dataset.pttRecording;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recordingPttKey, audioSettings, onUpdateAudioSettings]);

  const togglePeerMute = (peerUserId: string, currentVol: number) => {
    if (currentVol > 0) {
      prevPeerVolumeRef.current[peerUserId] = currentVol;
      onPeerVolumeChange(peerUserId, 0);
    } else {
      const restore = prevPeerVolumeRef.current[peerUserId] ?? 1;
      onPeerVolumeChange(peerUserId, restore > 0 ? restore : 1);
    }
    setVolTick((t) => t + 1);
  };

  const handleConfirmStartShare = async () => {
    setStartingShare(true);
    try {
      await onStartScreenShare(pickerPreset, pickerIncludeAudio);
      setShowSharePicker(false);
      setStageDismissed(false);
      setWatchedStreamUserId(currentUser.id);
    } finally {
      setStartingShare(false);
    }
  };

  const focusedDiag = focusedStream && !focusedStream.isSelf ? peerDiagnostics[focusedStream.userId] : null;
  const focusedHasAudio = Boolean(focusedStream && focusedStream.stream.getAudioTracks().length > 0);
  const usingTurnFallback = Boolean(iceConfig?.turnEnabled && !audioSettings.p2pDirectOnly);

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--rn-bg-main)] overflow-hidden relative">
      <div className="flex-1 overflow-y-auto px-6 py-6 flex flex-col">
        {voiceError && (
          <div
            role="alert"
            className="mb-4 max-w-5xl mx-auto w-full p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5] flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{voiceError}</span>
          </div>
        )}

        {isConnectedHere && audioPlaybackBlocked && (
          <div
            role="status"
            data-testid="voice-autoplay-banner"
            className="mb-4 max-w-5xl mx-auto w-full px-3.5 py-2.5 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-xs text-[#FCD34D] flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <VolumeX className="w-4 h-4 shrink-0 text-[#F59E0B]" />
              <span>
                Your browser paused remote voice audio until you interact with the page.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void onUnlockAudioPlayback?.()}
              data-testid="enable-voice-audio-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F59E0B] hover:bg-[#D97706] text-black font-semibold text-xs shrink-0 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Click to enable audio</span>
            </button>
          </div>
        )}

        {isConnectedHere && micNotice && (
          <div className="mb-4 max-w-5xl mx-auto w-full p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs text-[#F59E0B] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{micNotice}</span>
          </div>
        )}

        <div
          className={`max-w-5xl mx-auto w-full flex-1 flex flex-col ${
            focusedStream ? 'justify-start' : 'justify-center'
          }`}
        >
          {/* Room header summary */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[var(--rn-border)]">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                  isConnectedHere
                    ? 'bg-[#16A34A]/15 text-[#16A34A]'
                    : 'bg-[var(--rn-bg-surface)] text-[var(--rn-accent)] border border-[var(--rn-border)]'
                }`}
              >
                <Volume2 className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-[var(--rn-text-primary)] tracking-tight">
                    {channel.name}
                  </h2>
                  {liveParticipantCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold uppercase tracking-wider">
                      LIVE · {liveParticipantCount}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--rn-text-muted)]">
                  {channel.topic ||
                    'Direct P2P encrypted voice & 720p/1080p 30fps screen sharing (zero server media relay).'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                data-testid="voice-p2p-status-badge"
                className="flex items-center gap-2 text-xs text-[var(--rn-text-muted)] font-mono"
              >
                {usingTurnFallback ? (
                  <>
                    <Radio className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                    <span>P2P + TURN Fallback · {participants.length} connected</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Direct P2P Mesh · {participants.length} connected</span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAudioSettings((v) => !v)}
                aria-expanded={showAudioSettings}
                aria-label="Audio settings"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  showAudioSettings
                    ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                    : 'border-[var(--rn-border)] bg-[var(--rn-bg-surface)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Audio &amp; P2P</span>
              </button>
            </div>
          </div>

          {/* Audio Device Picker, Noise Suppression, Push-to-Talk & Direct P2P Settings */}
          {showAudioSettings && (
            <section
              aria-label="Voice audio settings"
              data-testid="voice-audio-settings-panel"
              className="mt-5 p-4 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-[var(--rn-text-primary)]">
                    Audio Devices, Push-to-Talk &amp; Direct P2P
                  </h3>
                  <p className="text-[11px] text-[var(--rn-text-muted)] mt-0.5">
                    Voice and screen-share preferences saved locally in your client.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshDevices()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--rn-bg-elevated)] text-[11px] text-[var(--rn-text-primary)]"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="voice-input-device"
                    className="block text-xs font-medium text-[var(--rn-text-secondary)] mb-1"
                  >
                    Microphone input
                  </label>
                  <select
                    id="voice-input-device"
                    value={audioSettings.inputDeviceId}
                    onChange={(e) =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        inputDeviceId: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                  >
                    <option value="">Default System Microphone</option>
                    {inputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="voice-output-device"
                      className="block text-xs font-medium text-[var(--rn-text-secondary)]"
                    >
                      Speaker output
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleSpeakerTestClick()}
                      data-testid="voice-test-speaker-btn"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--rn-bg-elevated)] text-[10px] font-medium text-[var(--rn-text-primary)] hover:opacity-90"
                    >
                      <Speaker className="w-3 h-3 text-[var(--rn-accent)]" />
                      <span>{testingSpeaker ? 'Playing chime…' : 'Test Speaker'}</span>
                    </button>
                  </div>
                  <select
                    id="voice-output-device"
                    value={audioSettings.outputDeviceId}
                    onChange={(e) =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        outputDeviceId: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
                  >
                    <option value="">Default System Speaker</option>
                    {outputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--rn-border)]">
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  <div>
                    <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                      Noise suppression
                    </p>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Filter fan and background hum via browser DSP
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioSettings.noiseSuppression}
                    aria-label="Toggle noise suppression"
                    onClick={() =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        noiseSuppression: !audioSettings.noiseSuppression,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      audioSettings.noiseSuppression
                        ? 'bg-[var(--rn-accent)]'
                        : 'bg-[var(--rn-bg-elevated)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        audioSettings.noiseSuppression ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  <div>
                    <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                      Echo cancellation
                    </p>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Prevent speaker audio from leaking back into your mic
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioSettings.echoCancellation}
                    aria-label="Toggle echo cancellation"
                    onClick={() =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        echoCancellation: !audioSettings.echoCancellation,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      audioSettings.echoCancellation
                        ? 'bg-[var(--rn-accent)]'
                        : 'bg-[var(--rn-bg-elevated)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        audioSettings.echoCancellation ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  <div>
                    <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                      Auto-gain control
                    </p>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Automatically balance microphone loudness
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioSettings.autoGainControl}
                    aria-label="Toggle auto gain control"
                    onClick={() =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        autoGainControl: !audioSettings.autoGainControl,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      audioSettings.autoGainControl
                        ? 'bg-[var(--rn-accent)]'
                        : 'bg-[var(--rn-bg-elevated)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        audioSettings.autoGainControl ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                  <div>
                    <p className="text-xs font-medium text-[var(--rn-text-primary)] flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Direct P2P Only (No Relay)</span>
                    </p>
                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Send voice &amp; screen share strictly peer-to-peer with zero NAS load
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioSettings.p2pDirectOnly}
                    aria-label="Toggle direct P2P only mode"
                    data-testid="voice-p2p-direct-toggle"
                    onClick={() =>
                      onUpdateAudioSettings({
                        ...audioSettings,
                        p2pDirectOnly: !audioSettings.p2pDirectOnly,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      audioSettings.p2pDirectOnly
                        ? 'bg-[#16A34A]'
                        : 'bg-[var(--rn-bg-elevated)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        audioSettings.p2pDirectOnly ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--rn-border)]">
                <div className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[var(--rn-text-primary)] flex items-center gap-1.5">
                        <Keyboard className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                        <span>Push-to-Talk</span>
                      </p>
                      <p className="text-[11px] text-[var(--rn-text-muted)]">
                        Hold hotkey to unmute while connected
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={audioSettings.pushToTalk}
                      aria-label="Toggle push to talk"
                      onClick={() =>
                        onUpdateAudioSettings({
                          ...audioSettings,
                          pushToTalk: !audioSettings.pushToTalk,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        audioSettings.pushToTalk
                          ? 'bg-[var(--rn-accent)]'
                          : 'bg-[var(--rn-bg-elevated)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          audioSettings.pushToTalk ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {audioSettings.pushToTalk && (
                    <div className="space-y-2.5 pt-2 border-t border-[var(--rn-border)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--rn-text-muted)]">Hotkey</span>
                        <button
                          type="button"
                          onClick={() => setRecordingPttKey((v) => !v)}
                          aria-label="Bind custom push to talk key"
                          data-testid="voice-ptt-bind-button"
                          className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                            recordingPttKey
                              ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] animate-pulse'
                              : 'border-[var(--rn-border)] bg-[var(--rn-input-bg)] text-[var(--rn-text-primary)] hover:border-[var(--rn-accent)]'
                          }`}
                        >
                          {recordingPttKey
                            ? 'Press any key… (Esc)'
                            : `${formatPttKeyCode(audioSettings.pttKey)} · Click to bind`}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {PRESET_PTT_KEYS.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => {
                              setRecordingPttKey(false);
                              onUpdateAudioSettings({
                                ...audioSettings,
                                pttKey: opt.code,
                              });
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                              audioSettings.pttKey === opt.code
                                ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                                : 'border-[var(--rn-border)] bg-[var(--rn-bg-surface)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label
                            htmlFor="voice-ptt-release-delay"
                            className="text-[var(--rn-text-muted)]"
                          >
                            Release tail delay
                          </label>
                          <span className="font-mono tabular-nums text-[var(--rn-text-secondary)]">
                            {audioSettings.pttReleaseDelayMs} ms
                          </span>
                        </div>
                        <input
                          id="voice-ptt-release-delay"
                          type="range"
                          min={0}
                          max={600}
                          step={20}
                          value={audioSettings.pttReleaseDelayMs}
                          aria-label="Push to talk release delay"
                          onChange={(e) =>
                            onUpdateAudioSettings({
                              ...audioSettings,
                              pttReleaseDelayMs: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[var(--rn-accent)]"
                        />
                      </div>

                      {rustDesktopActive ? (
                        <div
                          data-testid="rust-global-ptt-badge"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#16A34A]/15 border border-[#16A34A]/30 text-[11px] text-[#4ADE80]"
                        >
                          <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
                          <span>OS-level Global PTT active (works while gaming or in System Tray)</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-muted)]">
                          <span>Browser PTT requires tab focus.</span>
                          {onOpenDesktopApp && (
                            <button
                              type="button"
                              onClick={onOpenDesktopApp}
                              className="text-[var(--rn-accent)] hover:underline font-medium shrink-0"
                            >
                              Get Rust Desktop App
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)]">
                    <div>
                      <p className="text-xs font-medium text-[var(--rn-text-primary)]">
                        Start muted when joining voice
                      </p>
                      <p className="text-[11px] text-[var(--rn-text-muted)]">
                        Keep microphone muted until you unmute manually
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={audioSettings.muteOnJoin}
                      aria-label="Toggle mute on join"
                      onClick={() =>
                        onUpdateAudioSettings({
                          ...audioSettings,
                          muteOnJoin: !audioSettings.muteOnJoin,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        audioSettings.muteOnJoin
                          ? 'bg-[var(--rn-accent)]'
                          : 'bg-[var(--rn-bg-elevated)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          audioSettings.muteOnJoin ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <label
                          htmlFor="voice-vad-threshold"
                          className="text-xs font-medium text-[var(--rn-text-primary)] flex items-center gap-1.5"
                        >
                          <Activity className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                          <span>Voice Noise Gate</span>
                        </label>
                        {audioSettings.noiseGateEnabled && !audioSettings.pushToTalk && (
                          <span
                            data-testid="voice-noise-gate-status"
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase ${
                              noiseGateOpen
                                ? 'bg-[#16A34A]/20 text-[#4ADE80]'
                                : 'bg-[#F59E0B]/15 text-[#F59E0B]'
                            }`}
                          >
                            {noiseGateOpen ? 'GATE OPEN' : 'GATED'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onToggleMicTest()}
                          aria-label="Toggle microphone test"
                          aria-pressed={micTestActive}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                            micTestActive
                              ? 'bg-[#DC2626]/15 text-[#EF4444] border border-[#DC2626]/30'
                              : 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] hover:opacity-90'
                          }`}
                        >
                          <Mic className="w-3 h-3" />
                          <span>{micTestActive ? 'Stop Test' : 'Mic Test'}</span>
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={audioSettings.noiseGateEnabled}
                          aria-label="Toggle real-time voice noise gate"
                          data-testid="voice-noise-gate-toggle"
                          onClick={() =>
                            onUpdateAudioSettings({
                              ...audioSettings,
                              noiseGateEnabled: !audioSettings.noiseGateEnabled,
                            })
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            audioSettings.noiseGateEnabled
                              ? 'bg-[var(--rn-accent)]'
                              : 'bg-[var(--rn-bg-elevated)]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              audioSettings.noiseGateEnabled ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-[var(--rn-text-muted)]">
                      Silences keyboard clicks and room noise below the threshold before WebRTC transmits audio.
                    </p>

                    <div
                      data-testid="voice-input-meter"
                      className="relative h-2.5 w-full rounded-full bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden"
                    >
                      <div
                        className={`h-full transition-all duration-100 ${
                          voiceInputLevel >= audioSettings.vadThreshold
                            ? 'bg-[#16A34A]'
                            : 'bg-[#F59E0B]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, voiceInputLevel))}%` }}
                      />
                      <div
                        title={`Noise gate threshold: ${audioSettings.vadThreshold}%`}
                        className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                        style={{ left: `${audioSettings.vadThreshold}%` }}
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        id="voice-vad-threshold"
                        type="range"
                        min={0}
                        max={100}
                        value={audioSettings.vadThreshold}
                        aria-label="Voice noise gate threshold"
                        onChange={(e) =>
                          onUpdateAudioSettings({
                            ...audioSettings,
                            vadThreshold: Number(e.target.value),
                          })
                        }
                        className="flex-1 accent-[var(--rn-accent)]"
                      />
                      <span className="text-[10px] font-mono tabular-nums text-[var(--rn-text-muted)] w-12 text-right">
                        {audioSettings.vadThreshold}% thr
                      </span>
                    </div>

                    {audioSettings.noiseGateEnabled && (
                      <div className="space-y-1 pt-1 border-t border-[var(--rn-border)]/70">
                        <div className="flex items-center justify-between text-[11px]">
                          <label
                            htmlFor="voice-noise-gate-hold"
                            className="text-[var(--rn-text-muted)]"
                          >
                            Gate release hold
                          </label>
                          <span className="font-mono tabular-nums text-[var(--rn-text-secondary)]">
                            {audioSettings.noiseGateHoldMs} ms
                          </span>
                        </div>
                        <input
                          id="voice-noise-gate-hold"
                          type="range"
                          min={MIN_NOISE_GATE_HOLD_MS}
                          max={MAX_NOISE_GATE_HOLD_MS}
                          step={25}
                          value={audioSettings.noiseGateHoldMs}
                          aria-label="Voice noise gate hold duration"
                          onChange={(e) =>
                            onUpdateAudioSettings({
                              ...audioSettings,
                              noiseGateHoldMs: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[var(--rn-accent)]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Discord-Style P2P Screen Share Theater Stage */}
          {focusedStream && (
            <section
              ref={stageContainerRef}
              aria-label="P2P Screen Share Stage"
              data-testid="voice-screen-stage"
              className="mt-5 rounded-xl border border-[var(--rn-border)] bg-[#06090F] overflow-hidden shadow-lg"
            >
              {/* Stage Header Bar */}
              <div className="px-4 py-2.5 bg-[#0B111C] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    LIVE
                  </span>
                  <span className="text-xs font-semibold text-white truncate">
                    {focusedStream.isSelf
                      ? `${focusedStream.displayName} (Your Screen)`
                      : `${focusedStream.displayName}'s Screen`}
                  </span>
                  <span
                    data-testid="screen-stage-specs"
                    className="px-2 py-0.5 rounded bg-white/10 text-[11px] font-mono text-[#E2E8F0]"
                  >
                    {formatStreamSpecs(focusedStream.quality, videoDims.width, videoDims.height)}
                  </span>
                  <span
                    data-testid="screen-stage-transport"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#16A34A]/20 text-[#4ADE80] text-[10px] font-mono"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>
                      {focusedStream.isSelf
                        ? 'Direct P2P Broadcast'
                        : focusedDiag
                          ? `${formatPeerTransportLabel(focusedDiag.transport)}${
                              focusedDiag.rttMs !== null ? ` · ${focusedDiag.rttMs}ms` : ''
                            }`
                          : 'Direct P2P Stream'}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {focusedStream.isSelf && (
                    <div className="inline-flex rounded-lg border border-white/15 bg-black/40 p-0.5">
                      {(['720p30', '1080p30'] as ScreenSharePreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          data-testid={`stage-quality-${preset}`}
                          onClick={() => void onChangeScreenShareQuality(preset)}
                          className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                            localScreenPreset === preset
                              ? 'bg-[var(--rn-accent)] text-white font-semibold'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {preset === '1080p30' ? '1080p' : '720p'}
                        </button>
                      ))}
                    </div>
                  )}

                  {!focusedStream.isSelf && focusedHasAudio && (
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-white/10 bg-white/5">
                      <button
                        type="button"
                        onClick={onToggleStreamAudioMuted}
                        title={streamAudioMuted ? 'Unmute stream audio' : 'Mute stream audio'}
                        aria-label={streamAudioMuted ? 'Unmute stream audio' : 'Mute stream audio'}
                        className={`transition-colors ${
                          streamAudioMuted || streamVolume === 0
                            ? 'text-[#FCA5A5]'
                            : 'text-[#CBD5E1] hover:text-white'
                        }`}
                      >
                        {streamAudioMuted || streamVolume === 0 ? (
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
                        value={streamAudioMuted ? 0 : Math.round(clampStreamVolume(streamVolume) * 100)}
                        aria-label="Stream audio volume"
                        data-testid="stage-stream-volume-slider"
                        onChange={(e) => {
                          const next = Number(e.target.value) / 100;
                          if (streamAudioMuted && next > 0) onToggleStreamAudioMuted();
                          onStreamVolumeChange(next);
                        }}
                        className="w-20 accent-[var(--rn-accent)]"
                      />
                      <span className="text-[10px] font-mono tabular-nums text-[#94A3B8] w-7 text-right">
                        {streamAudioMuted ? '0%' : `${Math.round(clampStreamVolume(streamVolume) * 100)}%`}
                      </span>
                    </div>
                  )}

                  {focusedHasAudio && focusedStream.isSelf && (
                    <span className="px-2 py-0.5 rounded bg-[#16A34A]/15 text-[#4ADE80] text-[10px] font-mono">
                      Audio Shared
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onPopOutMiniPlayer(focusedStream.userId)}
                    title="Pop out floating mini-player"
                    aria-label="Pop out floating mini-player"
                    data-testid="stage-popout-mini-btn"
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[#CBD5E1] hover:bg-white/15 text-[11px] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Mini-Player</span>
                  </button>

                  {canUseStagePip && (
                    <button
                      type="button"
                      onClick={() => void toggleStagePip()}
                      title="Picture-in-Picture"
                      aria-label="Picture-in-Picture"
                      className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-[#CBD5E1] hover:bg-white/15 transition-colors"
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleStageFullscreen()}
                    title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen stream'}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen stream'}
                    className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-[#CBD5E1] hover:bg-white/15 transition-colors"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {focusedStream.isSelf ? (
                    <button
                      type="button"
                      onClick={onStopScreenShare}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-medium transition-colors"
                    >
                      <MonitorOff className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setStageDismissed(true)}
                      title="Hide stream stage"
                      aria-label="Hide stream stage"
                      className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-[#CBD5E1] hover:bg-white/15 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Uncropped Video Viewport (object-contain) */}
              <div className="relative bg-black flex items-center justify-center">
                <video
                  ref={stageVideoRef}
                  data-testid="voice-screen-video"
                  autoPlay
                  playsInline
                  muted={focusedStream.isSelf || streamAudioMuted || deafened}
                  className={`w-full object-contain bg-black ${
                    isFullscreen ? 'h-[calc(100vh-48px)]' : 'max-h-[56vh] min-h-[260px]'
                  }`}
                />
              </div>

              {/* Multi-Stream Switcher Bar when 2+ peers are sharing */}
              {activeStreams.length > 1 && (
                <div className="px-3 py-2 bg-[#0B111C] border-t border-white/10 flex items-center gap-2 overflow-x-auto">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] shrink-0">
                    Active Streams:
                  </span>
                  {activeStreams.map((s) => (
                    <button
                      key={s.userId}
                      type="button"
                      onClick={() => {
                        setStageDismissed(false);
                        setWatchedStreamUserId(s.userId);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium shrink-0 transition-colors ${
                        focusedStream.userId === s.userId
                          ? 'bg-[var(--rn-accent)] text-white'
                          : 'bg-white/5 text-[#CBD5E1] hover:bg-white/10'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                      <span>{s.isSelf ? 'Your Screen' : s.displayName}</span>
                      <span className="text-[10px] font-mono opacity-80">
                        {s.quality === '1080p30' ? '1080p' : '720p'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Participant Stage */}
          {participants.length === 0 ? (
            <div className="py-14 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] flex items-center justify-center text-[var(--rn-text-muted)] mb-4">
                <Headphones className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-[var(--rn-text-primary)]">
                No one is in {channel.name} yet
              </p>
              <p className="text-xs text-[var(--rn-text-muted)] mt-1 max-w-sm mx-auto">
                Join to start a direct peer-to-peer encrypted voice call with 720p/1080p 30fps P2P
                screen sharing.
              </p>
              {!isConnectedHere && (
                <button
                  type="button"
                  disabled={!canConnectVoice || isTimedOut}
                  onClick={() => onJoinVoice(channel.id)}
                  className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-sm font-medium text-white transition-colors"
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>
                    {isTimedOut
                      ? 'Timed Out'
                      : !canConnectVoice
                        ? 'Missing Voice Permission'
                        : 'Join Voice Channel'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="py-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {participants.map((p) => {
                  const isSelf = p.userId === currentUser.id;
                  const vol = getPeerVolume(p.userId);
                  const peerDiag = !isSelf ? peerDiagnostics[p.userId] : undefined;
                  const hasLiveStream =
                    Boolean(p.screenSharing) ||
                    (isSelf && Boolean(localScreenStream)) ||
                    Boolean(remoteScreenStreams[p.userId]);
                  const canWatchStream =
                    isConnectedHere &&
                    ((isSelf && Boolean(localScreenStream)) ||
                      Boolean(remoteScreenStreams[p.userId]));
                  const isWatchingThis = focusedStream?.userId === p.userId;
                  const liveQualityLabel =
                    (isSelf ? localScreenPreset : p.screenQuality) === '1080p30'
                      ? '1080p'
                      : '720p';

                  return (
                    <div
                      key={p.userId}
                      data-testid={`voice-participant-card-${p.username}`}
                      className={`p-5 rounded-xl bg-[var(--rn-bg-surface)] border flex flex-col items-center text-center transition-colors ${
                        p.speaking
                          ? 'border-[#16A34A] ring-2 ring-[#16A34A]/30'
                          : hasLiveStream
                            ? 'border-[#DC2626]/50'
                            : 'border-[var(--rn-border)]'
                      }`}
                    >
                      <div className="relative mb-3">
                        <div
                          className={`rounded-full p-0.5 ${
                            p.speaking ? 'ring-2 ring-[#16A34A]' : ''
                          }`}
                        >
                          <CustomIconImg
                            iconId={p.iconId}
                            token={token}
                            fallbackText={p.displayName.slice(0, 2).toUpperCase()}
                            fallbackBg={p.avatarColor}
                            alt={p.displayName}
                            className="w-16 h-16 rounded-full text-lg"
                          />
                        </div>
                        {(p.muted || p.deafened) && (
                          <span
                            title={p.deafened ? 'Deafened' : 'Muted'}
                            className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#DC2626] text-white flex items-center justify-center ring-2 ring-[var(--rn-bg-surface)]"
                          >
                            {p.deafened ? (
                              <HeadphoneOff className="w-3.5 h-3.5" />
                            ) : (
                              <MicOff className="w-3.5 h-3.5" />
                            )}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-center gap-1.5 max-w-full">
                        <p className="text-sm font-semibold text-[var(--rn-text-primary)] truncate">
                          {p.displayName} {isSelf ? '(You)' : ''}
                        </p>
                        {hasLiveStream && (
                          <span
                            data-testid="participant-live-badge"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[9px] font-bold uppercase tracking-wider shrink-0"
                          >
                            LIVE · {liveQualityLabel}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[var(--rn-text-muted)]">
                        {p.serverMuted
                          ? 'Server Muted'
                          : p.deafened
                            ? 'Deafened'
                            : p.muted
                              ? isSelf && audioSettings.pushToTalk
                                ? `Push-to-Talk (${formatPttKeyCode(audioSettings.pttKey)})`
                                : 'Muted'
                              : p.speaking || (isSelf && pttActive)
                                ? 'Speaking'
                                : isSelf && micStatus === 'listen-only'
                                  ? 'Listen-only'
                                  : 'Connected'}
                      </p>

                      {!isSelf && isConnectedHere && peerDiag && (
                        <span
                          data-testid="peer-p2p-badge"
                          className={`mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono ${
                            peerDiag.transport === 'relayed'
                              ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                              : peerDiag.transport === 'connecting'
                                ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-muted)]'
                                : 'bg-[#16A34A]/15 text-[#16A34A]'
                          }`}
                        >
                          <Wifi className="w-2.5 h-2.5" />
                          <span>
                            {formatPeerTransportLabel(peerDiag.transport)}
                            {peerDiag.rttMs !== null ? ` · ${peerDiag.rttMs}ms` : ''}
                          </span>
                        </span>
                      )}

                      {hasLiveStream && (
                        <div className="mt-2.5">
                          {canWatchStream ? (
                            <button
                              type="button"
                              data-testid="watch-stream-btn"
                              onClick={() => {
                                if (isWatchingThis) {
                                  setStageDismissed(true);
                                } else {
                                  setStageDismissed(false);
                                  setWatchedStreamUserId(p.userId);
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                                isWatchingThis
                                  ? 'bg-[var(--rn-bg-elevated)] text-[var(--rn-text-primary)] border border-[var(--rn-border)]'
                                  : 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isWatchingThis ? 'Hide Stream' : 'Watch Stream'}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--rn-text-muted)]">
                              <Monitor className="w-3 h-3 text-[#EF4444]" />
                              <span>
                                {isConnectedHere ? 'Connecting P2P video…' : 'Join voice to watch'}
                              </span>
                            </span>
                          )}
                        </div>
                      )}

                      {p.serverMuted && (
                        <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DC2626]/15 text-[#EF4444] text-[10px] font-medium">
                          <ShieldAlert className="w-3 h-3" />
                          <span>Muted by Moderator</span>
                        </span>
                      )}

                      {!isSelf && (
                        <div className="mt-3 w-full pt-3 border-t border-[var(--rn-border)] space-y-1.5">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => togglePeerMute(p.userId, vol)}
                              title={
                                vol === 0
                                  ? `Unmute ${p.displayName} locally`
                                  : `Mute ${p.displayName} locally`
                              }
                              aria-label={
                                vol === 0
                                  ? `Unmute ${p.displayName} locally`
                                  : `Mute ${p.displayName} locally`
                              }
                              className={`p-1 rounded transition-colors shrink-0 ${
                                vol === 0
                                  ? 'text-[#EF4444] bg-[#DC2626]/15'
                                  : vol > 1
                                    ? 'text-[#F59E0B] hover:bg-[var(--rn-hover)]'
                                    : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
                              }`}
                            >
                              {vol === 0 ? (
                                <VolumeX className="w-3.5 h-3.5" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <input
                              type="range"
                              min={0}
                              max={200}
                              step={5}
                              value={Math.round(vol * 100)}
                              aria-label={`Volume for ${p.displayName}`}
                              onChange={(e) => {
                                onPeerVolumeChange(p.userId, Number(e.target.value) / 100);
                                setVolTick((t) => t + 1);
                              }}
                              className="w-full accent-[var(--rn-accent)]"
                            />
                            <span
                              className={`text-[10px] font-mono tabular-nums w-10 text-right ${
                                vol === 0
                                  ? 'text-[#EF4444]'
                                  : vol > 1
                                    ? 'text-[#F59E0B]'
                                    : 'text-[var(--rn-text-muted)]'
                              }`}
                            >
                              {formatPeerVolumePercent(vol)}
                            </span>
                          </div>
                          {Math.round(vol * 100) !== 100 && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  onPeerVolumeChange(p.userId, 1);
                                  setVolTick((t) => t + 1);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                <span>Reset to 100%</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Server-wide Voice Moderator Controls (Server Mute & Move Member) */}
                      {!isSelf && canModerateVoice && (
                        <div className="mt-3 w-full pt-2.5 border-t border-[var(--rn-border)] flex flex-wrap items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onModerateVoice(p.userId, 'server_mute', {
                                serverMuted: !p.serverMuted,
                              })
                            }
                            aria-label={
                              p.serverMuted
                                ? `Lift server mute for ${p.displayName}`
                                : `Server mute ${p.displayName}`
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                              p.serverMuted
                                ? 'border-[#DC2626]/40 bg-[#DC2626]/15 text-[#EF4444]'
                                : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[var(--rn-text-secondary)] hover:text-[#EF4444]'
                            }`}
                          >
                            <MicOff className="w-3 h-3" />
                            <span>{p.serverMuted ? 'Unmute' : 'Server Mute'}</span>
                          </button>

                          {otherVoiceChannels.length > 0 && (
                            <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--rn-border)] bg-[var(--rn-bg-main)] text-[11px] text-[var(--rn-text-secondary)]">
                              <ArrowRightLeft className="w-3 h-3 shrink-0 text-[var(--rn-accent)]" />
                              <select
                                aria-label={`Move ${p.displayName} to voice channel`}
                                defaultValue=""
                                onChange={(e) => {
                                  const destId = e.target.value;
                                  if (!destId) return;
                                  onModerateVoice(p.userId, 'move', { targetChannelId: destId });
                                  e.target.value = '';
                                }}
                                className="bg-transparent text-[11px] text-[var(--rn-text-primary)] focus:outline-none max-w-[110px]"
                              >
                                <option value="">Move to...</option>
                                {otherVoiceChannels.map((vc) => (
                                  <option key={vc.id} value={vc.id}>
                                    {vc.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {!isConnectedHere && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    disabled={!canConnectVoice || isTimedOut}
                    onClick={() => onJoinVoice(channel.id)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 text-sm font-medium text-white transition-colors"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Join {channel.name}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Go Live / Screen Share Quality Picker Popover */}
      {isConnectedHere && showSharePicker && !localScreenStream && (
        <div
          data-testid="screen-share-picker"
          role="dialog"
          aria-label="Screen share quality settings"
          className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--rn-border)] bg-[var(--rn-bg-surface)] shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-[var(--rn-accent)]" />
              <h3 className="text-xs font-semibold text-[var(--rn-text-primary)]">
                Share Screen · Direct P2P
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowSharePicker(false)}
              aria-label="Close screen share picker"
              className="p-1 rounded text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['720p30', '1080p30'] as ScreenSharePreset[]).map((presetId) => {
              const cfg = SCREEN_SHARE_PRESETS[presetId];
              const selected = pickerPreset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  data-testid={`preset-${presetId}`}
                  onClick={() => setPickerPreset(presetId)}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    selected
                      ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15'
                      : 'border-[var(--rn-border)] bg-[var(--rn-bg-main)] hover:bg-[var(--rn-hover)]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[var(--rn-text-primary)]">{cfg.label}</p>
                  <p className="text-[10px] font-mono text-[var(--rn-text-muted)] mt-0.5">
                    {cfg.width}×{cfg.height} · ~{(cfg.maxBitrateBps / 1_000_000).toFixed(1)} Mbps
                  </p>
                </button>
              );
            })}
          </div>

          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)] cursor-pointer">
            <span>Share system / tab audio</span>
            <input
              type="checkbox"
              checked={pickerIncludeAudio}
              onChange={(e) => setPickerIncludeAudio(e.target.checked)}
              className="accent-[var(--rn-accent)]"
            />
          </label>

          <p className="text-[11px] text-[var(--rn-text-muted)]">
            Streams directly peer-to-peer to voice participants — zero TrueNAS server bandwidth.
          </p>

          <button
            type="button"
            disabled={startingShare}
            data-testid="voice-go-live-btn"
            onClick={() => void handleConfirmStartShare()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-xs font-semibold text-white transition-colors"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>{startingShare ? 'Starting P2P Stream…' : `Go Live (${SCREEN_SHARE_PRESETS[pickerPreset].shortLabel})`}</span>
          </button>
        </div>
      )}

      {/* Voice & P2P Screen Share Controls Dock */}
      {isConnectedHere && (
        <div className="px-6 py-4 border-t border-[var(--rn-border)] bg-[var(--rn-bg-sidebar)] flex flex-wrap items-center justify-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() =>
              onUpdateAudioSettings({
                ...audioSettings,
                pushToTalk: !audioSettings.pushToTalk,
              })
            }
            aria-pressed={audioSettings.pushToTalk}
            aria-label={audioSettings.pushToTalk ? 'Switch to Open Mic' : 'Enable Push-to-Talk'}
            data-testid="voice-dock-ptt-toggle"
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border transition-colors ${
              audioSettings.pushToTalk
                ? pttActive
                  ? 'bg-[#16A34A]/20 border-[#16A34A]/60 text-[#16A34A]'
                  : 'bg-[var(--rn-accent)]/15 border-[var(--rn-accent)]/40 text-[var(--rn-text-primary)]'
                : 'bg-[var(--rn-bg-surface)] border-[var(--rn-border)] text-[var(--rn-text-secondary)] hover:bg-[var(--rn-hover)]'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>
              {audioSettings.pushToTalk
                ? pttActive
                  ? 'Transmitting…'
                  : `PTT: Hold ${formatPttKeyCode(audioSettings.pttKey)}`
                : 'Push-to-Talk: Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium transition-colors ${
              muted
                ? 'bg-[#DC2626]/15 text-[#EF4444] border border-[#DC2626]/30'
                : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-primary)] border border-[var(--rn-border)] hover:bg-[var(--rn-hover)]'
            }`}
          >
            {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDeafen}
            aria-label={deafened ? 'Undeafen audio' : 'Deafen audio'}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium transition-colors ${
              deafened
                ? 'bg-[#DC2626]/15 text-[#EF4444] border border-[#DC2626]/30'
                : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-primary)] border border-[var(--rn-border)] hover:bg-[var(--rn-hover)]'
            }`}
          >
            {deafened ? <HeadphoneOff className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
            <span>{deafened ? 'Undeafen' : 'Deafen'}</span>
          </button>

          {localScreenStream ? (
            <button
              type="button"
              data-testid="voice-stop-screen-btn"
              onClick={onStopScreenShare}
              aria-label="Stop screen sharing"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium bg-[#DC2626]/15 text-[#EF4444] border border-[#DC2626]/40 hover:bg-[#DC2626]/25 transition-colors"
            >
              <MonitorOff className="w-4 h-4" />
              <span>Stop Sharing ({localScreenPreset === '1080p30' ? '1080p' : '720p'})</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="voice-share-screen-btn"
              onClick={() => setShowSharePicker((v) => !v)}
              aria-expanded={showSharePicker}
              aria-label="Share your screen"
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border transition-colors ${
                showSharePicker
                  ? 'bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)] border-[var(--rn-accent)]'
                  : 'bg-[var(--rn-bg-surface)] text-[var(--rn-text-primary)] border-[var(--rn-border)] hover:bg-[var(--rn-hover)]'
              }`}
            >
              <Monitor className="w-4 h-4 text-[var(--rn-accent)]" />
              <span>Share Screen</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveVoice}
            aria-label="Disconnect from voice channel"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-medium text-white transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            <span>Disconnect</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface VoiceDockBarProps {
  channelName: string;
  serverName: string;
  currentUserId: string;
  participants: VoiceParticipant[];
  muted: boolean;
  deafened: boolean;
  pushToTalk: boolean;
  pttKey: string;
  pttActive: boolean;
  isScreenSharing?: boolean;
  hasActiveStream?: boolean;
  miniPlayerHidden?: boolean;
  audioSettings?: VoiceAudioSettings;
  noiseGateOpen?: boolean;
  onUpdateAudioSettings?: (next: VoiceAudioSettings) => void;
  onTestSpeakerOutput?: () => void | Promise<void>;
  onRestoreMiniPlayer?: () => void;
  onStopScreenShare?: () => void;
  onPeerVolumeChange: (peerUserId: string, volume: number) => void;
  getPeerVolume: (peerUserId: string) => number;
  onFocusVoiceChannel: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onLeaveVoice: () => void;
}

export function VoiceDockBar({
  channelName,
  serverName,
  currentUserId,
  participants,
  muted,
  deafened,
  pushToTalk,
  pttKey,
  pttActive,
  isScreenSharing = false,
  hasActiveStream = false,
  miniPlayerHidden = false,
  audioSettings,
  noiseGateOpen = false,
  onUpdateAudioSettings,
  onTestSpeakerOutput,
  onRestoreMiniPlayer,
  onStopScreenShare,
  onPeerVolumeChange,
  getPeerVolume,
  onFocusVoiceChannel,
  onToggleMute,
  onToggleDeafen,
  onLeaveVoice,
}: VoiceDockBarProps) {
  const [showMixer, setShowMixer] = useState(false);
  const [showQuickDevices, setShowQuickDevices] = useState(false);
  const [quickInputs, setQuickInputs] = useState<AudioDeviceOption[]>([]);
  const [quickOutputs, setQuickOutputs] = useState<AudioDeviceOption[]>([]);
  const [, setVolTick] = useState(0);
  const remotePeers = participants.filter((p) => p.userId !== currentUserId);

  useEffect(() => {
    if (!showQuickDevices) return;
    void enumerateAudioDevices().then((res) => {
      setQuickInputs(res.inputs);
      setQuickOutputs(res.outputs);
    });
  }, [showQuickDevices]);

  return (
    <div className="px-3 py-2.5 border-t border-[var(--rn-border)] bg-[var(--rn-bg-surface)] space-y-2">
      {showQuickDevices && audioSettings && onUpdateAudioSettings && (
        <div
          aria-label="Quick voice devices and noise gate"
          data-testid="voice-dock-quick-audio"
          className="p-2.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
              Audio &amp; Noise Gate
            </p>
            {onTestSpeakerOutput && (
              <button
                type="button"
                onClick={() => void onTestSpeakerOutput()}
                className="text-[10px] font-medium text-[var(--rn-accent)] hover:underline"
              >
                Test Speaker
              </button>
            )}
          </div>
          <select
            aria-label="Quick microphone picker"
            value={audioSettings.inputDeviceId}
            onChange={(e) =>
              onUpdateAudioSettings({ ...audioSettings, inputDeviceId: e.target.value })
            }
            className="w-full px-2 py-1 text-[11px] rounded bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)]"
          >
            <option value="">Default Mic</option>
            {quickInputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Quick speaker picker"
            value={audioSettings.outputDeviceId}
            onChange={(e) =>
              onUpdateAudioSettings({ ...audioSettings, outputDeviceId: e.target.value })
            }
            className="w-full px-2 py-1 text-[11px] rounded bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)]"
          >
            <option value="">Default Speaker</option>
            {quickOutputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between text-[11px] pt-0.5">
            <span className="text-[var(--rn-text-secondary)] flex items-center gap-1.5">
              <span>Noise Gate</span>
              {audioSettings.noiseGateEnabled && !audioSettings.pushToTalk && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    noiseGateOpen ? 'bg-[#16A34A]' : 'bg-[#F59E0B]'
                  }`}
                />
              )}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={audioSettings.noiseGateEnabled}
              aria-label="Quick toggle noise gate"
              onClick={() =>
                onUpdateAudioSettings({
                  ...audioSettings,
                  noiseGateEnabled: !audioSettings.noiseGateEnabled,
                })
              }
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                audioSettings.noiseGateEnabled
                  ? 'bg-[var(--rn-accent)]'
                  : 'bg-[var(--rn-bg-elevated)]'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  audioSettings.noiseGateEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </div>
      )}

      {showMixer && remotePeers.length > 0 && (
        <div
          aria-label="Voice user volume mixer"
          className="p-2.5 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-2"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--rn-text-muted)]">
            User Volumes (0–200%)
          </p>
          <div className="space-y-2 max-h-36 overflow-y-auto pr-0.5">
            {remotePeers.map((peer) => {
              const vol = getPeerVolume(peer.userId);
              return (
                <div key={peer.userId} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="truncate text-[var(--rn-text-primary)]">{peer.displayName}</span>
                    <span
                      className={`font-mono tabular-nums text-[10px] ${
                        vol === 0
                          ? 'text-[#EF4444]'
                          : vol > 1
                            ? 'text-[#F59E0B]'
                            : 'text-[var(--rn-text-muted)]'
                      }`}
                    >
                      {formatPeerVolumePercent(vol)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={Math.round(vol * 100)}
                    aria-label={`Mixer volume for ${peer.displayName}`}
                    onChange={(e) => {
                      onPeerVolumeChange(peer.userId, Number(e.target.value) / 100);
                      setVolTick((t) => t + 1);
                    }}
                    className="w-full accent-[var(--rn-accent)]"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {hasActiveStream && miniPlayerHidden && onRestoreMiniPlayer && (
        <button
          type="button"
          onClick={onRestoreMiniPlayer}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/30 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#DC2626]/25 transition-colors"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>Show Live Stream Mini-Player</span>
        </button>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onFocusVoiceChannel}
          className="min-w-0 text-left hover:opacity-90"
        >
          <p className="text-[11px] font-semibold text-[#16A34A] flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isScreenSharing
                ? 'P2P Live · Screen'
                : pushToTalk
                  ? pttActive
                    ? 'PTT Transmitting'
                    : `PTT (${formatPttKeyCode(pttKey)})`
                  : 'P2P Voice Connected'}
            </span>
          </p>
          <p className="text-[11px] text-[var(--rn-text-muted)] truncate">
            {channelName} · {serverName}
          </p>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isScreenSharing && onStopScreenShare && (
            <button
              type="button"
              onClick={onStopScreenShare}
              title="Stop screen share"
              aria-label="Stop screen share"
              className="p-1.5 rounded-md text-[#EF4444] bg-[#DC2626]/15 hover:bg-[#DC2626]/25"
            >
              <MonitorOff className="w-3.5 h-3.5" />
            </button>
          )}
          {audioSettings && onUpdateAudioSettings && (
            <button
              type="button"
              onClick={() => {
                setShowQuickDevices((v) => !v);
                setShowMixer(false);
              }}
              title="Quick audio devices & noise gate"
              aria-label="Quick audio devices and noise gate"
              aria-pressed={showQuickDevices}
              className={`p-1.5 rounded-md ${
                showQuickDevices
                  ? 'text-[var(--rn-accent)] bg-[var(--rn-accent)]/15'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
              }`}
            >
              <Speaker className="w-3.5 h-3.5" />
            </button>
          )}
          {remotePeers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setShowMixer((v) => !v);
                setShowQuickDevices(false);
              }}
              title="Per-user voice volume mixer"
              aria-label="Toggle voice volume mixer"
              aria-pressed={showMixer}
              className={`p-1.5 rounded-md ${
                showMixer
                  ? 'text-[var(--rn-accent)] bg-[var(--rn-accent)]/15'
                  : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute mic' : 'Mute mic'}
            aria-label={muted ? 'Unmute mic' : 'Mute mic'}
            className={`p-1.5 rounded-md ${
              muted
                ? 'text-[#EF4444] bg-[#DC2626]/15'
                : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
            }`}
          >
            {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleDeafen}
            title={deafened ? 'Undeafen' : 'Deafen'}
            aria-label={deafened ? 'Undeafen' : 'Deafen'}
            className={`p-1.5 rounded-md ${
              deafened
                ? 'text-[#EF4444] bg-[#DC2626]/15'
                : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]'
            }`}
          >
            {deafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onLeaveVoice}
            title="Disconnect voice"
            aria-label="Disconnect voice"
            className="p-1.5 rounded-md text-[#EF4444] hover:bg-[#DC2626]/15"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
