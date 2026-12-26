import {
  clampNoiseGateHoldMs,
  clampNoiseGateThreshold,
  clampPeerVolume,
  clampPttReleaseDelayMs,
  DEFAULT_NOISE_GATE_HOLD_MS,
  DEFAULT_NOISE_GATE_THRESHOLD,
  DEFAULT_PEER_VOLUME,
  DEFAULT_PTT_RELEASE_DELAY_MS,
  evaluateNoiseGateStep,
  parseStoredPeerVolumes,
  type NoiseGateState,
} from '../shared/voiceControls';
import {
  buildDisplayMediaConstraints,
  classifyIceCandidateTypes,
  getScreenSharePresetConfig,
  isPolitePeer,
  normalizeScreenSharePreset,
  type PeerTransportKind,
  type ScreenSharePreset,
} from '../shared/screenShare';

export type MicStatus = 'idle' | 'ready' | 'listen-only';

export type VoiceSignalPayload =
  | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit };

export interface PeerDiagnostics {
  transport: PeerTransportKind;
  rttMs: number | null;
  connectionState: RTCPeerConnectionState;
}

export interface VoiceAudioSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGateEnabled: boolean;
  noiseGateHoldMs: number;
  pushToTalk: boolean;
  pttKey: string;
  pttReleaseDelayMs: number;
  vadThreshold: number;
  muteOnJoin: boolean;
  p2pDirectOnly: boolean;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export const DEFAULT_VOICE_AUDIO_SETTINGS: VoiceAudioSettings = {
  inputDeviceId: '',
  outputDeviceId: '',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  noiseGateEnabled: false,
  noiseGateHoldMs: DEFAULT_NOISE_GATE_HOLD_MS,
  pushToTalk: false,
  pttKey: 'KeyV',
  pttReleaseDelayMs: DEFAULT_PTT_RELEASE_DELAY_MS,
  vadThreshold: DEFAULT_NOISE_GATE_THRESHOLD,
  muteOnJoin: false,
  p2pDirectOnly: true,
};

const VOICE_SETTINGS_STORAGE_KEY = 'relaynas_voice_audio_settings_v1';
const VOICE_PEER_VOLUMES_STORAGE_KEY = 'relaynas_voice_peer_volumes_v1';

export function loadStoredPeerVolumes(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    return parseStoredPeerVolumes(window.localStorage.getItem(VOICE_PEER_VOLUMES_STORAGE_KEY));
  } catch {
    return {};
  }
}

export function saveStoredPeerVolumes(volumes: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PEER_VOLUMES_STORAGE_KEY, JSON.stringify(volumes));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadVoiceAudioSettings(): VoiceAudioSettings {
  if (typeof window === 'undefined') return DEFAULT_VOICE_AUDIO_SETTINGS;
  try {
    const raw = window.localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_VOICE_AUDIO_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceAudioSettings>;
    const rawVad = clampNoiseGateThreshold(
      typeof parsed.vadThreshold === 'number' ? parsed.vadThreshold : DEFAULT_NOISE_GATE_THRESHOLD
    );
    return {
      inputDeviceId: typeof parsed.inputDeviceId === 'string' ? parsed.inputDeviceId : '',
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : '',
      noiseSuppression:
        typeof parsed.noiseSuppression === 'boolean' ? parsed.noiseSuppression : true,
      echoCancellation:
        typeof parsed.echoCancellation === 'boolean' ? parsed.echoCancellation : true,
      autoGainControl:
        typeof parsed.autoGainControl === 'boolean' ? parsed.autoGainControl : true,
      noiseGateEnabled:
        typeof parsed.noiseGateEnabled === 'boolean' ? parsed.noiseGateEnabled : false,
      noiseGateHoldMs: clampNoiseGateHoldMs(
        typeof parsed.noiseGateHoldMs === 'number'
          ? parsed.noiseGateHoldMs
          : DEFAULT_NOISE_GATE_HOLD_MS
      ),
      pushToTalk: typeof parsed.pushToTalk === 'boolean' ? parsed.pushToTalk : false,
      pttKey: typeof parsed.pttKey === 'string' && parsed.pttKey ? parsed.pttKey : 'KeyV',
      pttReleaseDelayMs: clampPttReleaseDelayMs(
        typeof parsed.pttReleaseDelayMs === 'number'
          ? parsed.pttReleaseDelayMs
          : DEFAULT_PTT_RELEASE_DELAY_MS
      ),
      vadThreshold: rawVad,
      muteOnJoin: typeof parsed.muteOnJoin === 'boolean' ? parsed.muteOnJoin : false,
      p2pDirectOnly: typeof parsed.p2pDirectOnly === 'boolean' ? parsed.p2pDirectOnly : true,
    };
  } catch {
    return DEFAULT_VOICE_AUDIO_SETTINGS;
  }
}

export function saveVoiceAudioSettings(settings: VoiceAudioSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export async function enumerateAudioDevices(): Promise<{
  inputs: AudioDeviceOption[];
  outputs: AudioDeviceOption[];
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [] };
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceOption[] = [];
    const outputs: AudioDeviceOption[] = [];
    let inIdx = 1;
    let outIdx = 1;
    for (const d of devices) {
      if (!d.deviceId) continue;
      if (d.kind === 'audioinput') {
        inputs.push({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${inIdx++}`,
        });
      } else if (d.kind === 'audiooutput') {
        outputs.push({
          deviceId: d.deviceId,
          label: d.label || `Speaker ${outIdx++}`,
        });
      }
    }
    return { inputs, outputs };
  } catch {
    return { inputs: [], outputs: [] };
  }
}

interface VoiceEngineCallbacks {
  sendSignal: (targetUserId: string, channelId: string, signal: VoiceSignalPayload) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onMicStatusChange: (status: MicStatus, notice: string | null) => void;
  onInputLevel?: (level: number) => void;
  onNoiseGateChange?: (isOpen: boolean) => void;
  onLocalScreenShareChange?: (stream: MediaStream | null, preset: ScreenSharePreset | null) => void;
  onRemoteScreenStreamsChange?: (streams: Record<string, MediaStream>) => void;
  onAudioPlaybackBlockedChange?: (blocked: boolean) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

type AudioElementWithSinkId = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

interface PeerSession {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  voiceAudioSender: RTCRtpSender | null;
  screenSenders: RTCRtpSender[];
}

function isTurnServerUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return lower.startsWith('turn:') || lower.startsWith('turns:');
}

/**
 * Direct P2P WebRTC Mesh engine for RelayNAS Voice & Screen Sharing.
 * Uses W3C Perfect Negotiation so voice audio and live 720p/1080p @ 30fps
 * P2P screen sharing renegotiate cleanly mid-call with zero media load on TrueNAS.
 */
export class VoiceAudioEngine {
  private selfUserId = '';
  private channelId: string | null = null;
  private rawMicStream: MediaStream | null = null;
  private localStream: MediaStream | null = null;
  private localScreenStream: MediaStream | null = null;
  private localScreenPreset: ScreenSharePreset = '720p30';

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gateGainNode: GainNode | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private lastSpeaking = false;
  private noiseGateState: NoiseGateState = { isOpen: false, lastAboveThresholdAt: 0 };

  private muted = false;
  private deafened = false;
  private iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
  private p2pDirectOnly = true;
  private inputDeviceId = '';
  private outputDeviceId = '';
  private noiseSuppression = true;
  private echoCancellation = true;
  private autoGainControl = true;
  private noiseGateEnabled = false;
  private noiseGateHoldMs = DEFAULT_NOISE_GATE_HOLD_MS;
  private pushToTalk = false;
  private vadThreshold = DEFAULT_NOISE_GATE_THRESHOLD;

  private micTestActive = false;
  private micTestStream: MediaStream | null = null;
  private micTestAudioEl: HTMLAudioElement | null = null;

  private peers = new Map<string, PeerSession>();
  private remoteAudioContainer: HTMLDivElement | null = null;
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  private remoteSinkEls = new Map<string, HTMLAudioElement>();
  private remoteStreams = new Map<string, MediaStream>();
  private remoteGainNodes = new Map<
    string,
    { ctx: AudioContext; gain: GainNode; source: MediaStreamAudioSourceNode }
  >();
  private remoteScreenStreams = new Map<string, MediaStream>();
  private remoteScreenStreamIds = new Map<string, string>();
  private peerVolumes = new Map<string, number>();
  private audioPlaybackBlocked = false;
  private gestureUnlockAttached = false;

  private readonly handleUserGestureUnlock = () => {
    if (!this.audioPlaybackBlocked) {
      this.detachGestureUnlockListeners();
      return;
    }
    void this.unlockAudioPlayback();
  };

  constructor(private readonly callbacks: VoiceEngineCallbacks) {
    const saved = loadStoredPeerVolumes();
    for (const [uid, vol] of Object.entries(saved)) {
      this.peerVolumes.set(uid, clampPeerVolume(vol));
    }
  }

  private setAudioPlaybackBlocked(blocked: boolean): void {
    if (this.audioPlaybackBlocked === blocked) return;
    this.audioPlaybackBlocked = blocked;
    if (blocked) {
      this.attachGestureUnlockListeners();
    } else {
      this.detachGestureUnlockListeners();
    }
    this.callbacks.onAudioPlaybackBlockedChange?.(blocked);
  }

  private attachGestureUnlockListeners(): void {
    if (this.gestureUnlockAttached || typeof window === 'undefined') return;
    this.gestureUnlockAttached = true;
    window.addEventListener('pointerdown', this.handleUserGestureUnlock, { passive: true });
    window.addEventListener('keydown', this.handleUserGestureUnlock, { passive: true });
  }

  private detachGestureUnlockListeners(): void {
    if (!this.gestureUnlockAttached || typeof window === 'undefined') return;
    this.gestureUnlockAttached = false;
    window.removeEventListener('pointerdown', this.handleUserGestureUnlock);
    window.removeEventListener('keydown', this.handleUserGestureUnlock);
  }

  isAudioPlaybackBlocked(): boolean {
    return this.audioPlaybackBlocked;
  }

  /**
   * Resumes any suspended WebAudio contexts and replays blocked remote peer <audio> elements
   * after a user click/tap when browser autoplay policy prevented audio playback on join/reload.
   */
  async unlockAudioPlayback(): Promise<boolean> {
    let anyFailed = false;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      try {
        await this.audioCtx.resume();
      } catch {
        anyFailed = true;
      }
    }
    for (const entry of this.remoteGainNodes.values()) {
      if (entry.ctx.state === 'suspended') {
        try {
          await entry.ctx.resume();
        } catch {
          anyFailed = true;
        }
      }
    }
    for (const sinkEl of this.remoteSinkEls.values()) {
      try {
        await sinkEl.play();
      } catch {
        // Muted sink rarely blocks, ignore if unavailable
      }
    }
    for (const audioEl of this.remoteAudioEls.values()) {
      try {
        await audioEl.play();
      } catch {
        anyFailed = true;
      }
    }
    this.setAudioPlaybackBlocked(anyFailed);
    return !anyFailed;
  }

  setSelfUserId(userId: string): void {
    this.selfUserId = userId;
  }

  setDirectP2pOnly(directOnly: boolean): void {
    this.p2pDirectOnly = Boolean(directOnly);
  }

  setIceServers(servers: RTCIceServer[]): void {
    if (Array.isArray(servers) && servers.length > 0) {
      this.iceServers = servers;
    } else {
      this.iceServers = DEFAULT_ICE_SERVERS;
    }
  }

  private getEffectiveIceServers(): RTCIceServer[] {
    if (!this.p2pDirectOnly) {
      return this.iceServers;
    }
    const filtered: RTCIceServer[] = [];
    for (const server of this.iceServers) {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      const stunUrls = urls.filter((u) => !isTurnServerUrl(u));
      if (stunUrls.length > 0) {
        filtered.push({
          ...server,
          urls: stunUrls.length === 1 ? stunUrls[0] : stunUrls,
        });
      }
    }
    return filtered.length > 0 ? filtered : DEFAULT_ICE_SERVERS;
  }

  async configureAudio(options: {
    inputDeviceId: string;
    outputDeviceId: string;
    noiseSuppression: boolean;
    echoCancellation?: boolean;
    autoGainControl?: boolean;
    noiseGateEnabled?: boolean;
    noiseGateHoldMs?: number;
    pushToTalk?: boolean;
    vadThreshold?: number;
    p2pDirectOnly?: boolean;
  }): Promise<void> {
    const nextEcho =
      typeof options.echoCancellation === 'boolean'
        ? options.echoCancellation
        : this.echoCancellation;
    const nextAgc =
      typeof options.autoGainControl === 'boolean'
        ? options.autoGainControl
        : this.autoGainControl;
    const inputChanged =
      options.inputDeviceId !== this.inputDeviceId ||
      options.noiseSuppression !== this.noiseSuppression ||
      nextEcho !== this.echoCancellation ||
      nextAgc !== this.autoGainControl;
    const outputChanged = options.outputDeviceId !== this.outputDeviceId;

    this.inputDeviceId = options.inputDeviceId;
    this.outputDeviceId = options.outputDeviceId;
    this.noiseSuppression = options.noiseSuppression;
    this.echoCancellation = nextEcho;
    this.autoGainControl = nextAgc;
    const prevUseGate = this.noiseGateEnabled && !this.pushToTalk;
    if (typeof options.noiseGateEnabled === 'boolean') {
      this.noiseGateEnabled = options.noiseGateEnabled;
    }
    if (typeof options.noiseGateHoldMs === 'number') {
      this.noiseGateHoldMs = clampNoiseGateHoldMs(options.noiseGateHoldMs);
    }
    if (typeof options.pushToTalk === 'boolean') {
      this.pushToTalk = options.pushToTalk;
    }
    if (typeof options.vadThreshold === 'number' && Number.isFinite(options.vadThreshold)) {
      this.vadThreshold = clampNoiseGateThreshold(options.vadThreshold);
    }
    if (typeof options.p2pDirectOnly === 'boolean') {
      this.p2pDirectOnly = options.p2pDirectOnly;
    }
    const nextUseGate = this.noiseGateEnabled && !this.pushToTalk;

    if (outputChanged) {
      await this.applyOutputDeviceToAll();
      if (this.micTestAudioEl) {
        await this.applyOutputDevice(this.micTestAudioEl);
      }
    }

    if (inputChanged && this.channelId) {
      await this.reacquireLocalMic();
    } else if (prevUseGate !== nextUseGate && this.rawMicStream && this.channelId) {
      const nextStream = this.setupLocalAudioPipeline(this.rawMicStream);
      await this.replaceLocalVoiceStream(nextStream);
    }
  }

  /**
   * Plays a brief two-note WebAudio chime routed to the selected output speaker
   * so users can immediately verify their speaker/headset selection.
   */
  async playSpeakerTestTone(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.42);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc1.frequency.setValueAtTime(659.25, ctx.currentTime + 0.16); // E5
      osc1.connect(gain);
      gain.connect(dest);

      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.srcObject = dest.stream;
      await this.applyOutputDevice(audioEl);
      await audioEl.play().catch(() => {});

      osc1.start();
      osc1.stop(ctx.currentTime + 0.45);
      osc1.onended = () => {
        audioEl.pause();
        audioEl.srcObject = null;
        ctx.close().catch(() => {});
      };
      return true;
    } catch {
      return false;
    }
  }

  async startMicTest(): Promise<boolean> {
    this.stopMicTest();
    let stream = this.localStream;
    if (!stream) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return false;
      }
      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          audio: this.buildAudioConstraints(),
          video: false,
        });
        this.micTestStream = raw;
        stream = this.setupLocalAudioPipeline(raw);
      } catch {
        return false;
      }
    }

    this.micTestActive = true;
    if (this.rawMicStream && stream === this.localStream) {
      this.setupLocalAudioPipeline(this.rawMicStream);
    }

    try {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.setAttribute('playsinline', 'true');
      el.srcObject = stream;
      el.volume = 0.85;
      this.micTestAudioEl = el;
      await this.applyOutputDevice(el);
      await el.play().catch(() => {});
    } catch {
      // Loopback audio optional; meter still updates
    }
    return true;
  }

  stopMicTest(): void {
    this.micTestActive = false;
    if (this.micTestAudioEl) {
      this.micTestAudioEl.pause();
      this.micTestAudioEl.srcObject = null;
      this.micTestAudioEl = null;
    }
    if (this.micTestStream) {
      for (const track of this.micTestStream.getTracks()) {
        track.stop();
      }
      this.micTestStream = null;
      if (!this.channelId) {
        this.stopVoiceActivityDetection();
      } else if (this.rawMicStream) {
        this.setupLocalAudioPipeline(this.rawMicStream);
      }
    }
    if (!this.channelId) {
      this.callbacks.onInputLevel?.(0);
    }
  }

  async start(channelId: string, initialMuted: boolean, initialDeafened: boolean): Promise<void> {
    if (this.channelId && this.channelId !== channelId) {
      this.stopScreenShare();
      this.cleanupPeers();
    }
    this.channelId = channelId;
    this.deafened = initialDeafened;
    this.muted = initialDeafened ? true : initialMuted;

    if (!this.localStream) {
      await this.initLocalMic();
    }
    this.applyLocalMute();
  }

  private buildAudioConstraints(): MediaTrackConstraints {
    const constraints: MediaTrackConstraints = {
      echoCancellation: this.echoCancellation,
      noiseSuppression: this.noiseSuppression,
      autoGainControl: this.autoGainControl,
    };
    if (this.inputDeviceId) {
      constraints.deviceId = { ideal: this.inputDeviceId };
    }
    return constraints;
  }

  private async initLocalMic(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onMicStatusChange(
        'listen-only',
        'Microphone API unavailable in this browser — connected in listen-only mode.'
      );
      return;
    }

    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: this.buildAudioConstraints(),
        video: false,
      });
      this.rawMicStream = rawStream;
      this.localStream = this.setupLocalAudioPipeline(rawStream);
      this.applyLocalMute();
      this.callbacks.onMicStatusChange('ready', null);
    } catch {
      this.rawMicStream = null;
      this.localStream = null;
      this.callbacks.onMicStatusChange(
        'listen-only',
        'Microphone permission not granted or no mic found — connected in listen-only mode.'
      );
    }
  }

  private async replaceLocalVoiceStream(nextStream: MediaStream): Promise<void> {
    const nextTrack = nextStream.getAudioTracks()[0];
    if (!nextTrack) return;

    this.localStream = nextStream;
    this.applyLocalMute();

    // Swap mic track live on all connected peers without touching screen-share audio
    for (const session of this.peers.values()) {
      if (session.voiceAudioSender) {
        await session.voiceAudioSender.replaceTrack(nextTrack).catch(() => {});
      } else {
        const audioTransceiver = session.pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === 'audio' && !session.screenSenders.includes(t.sender));
        if (audioTransceiver) {
          try {
            if (audioTransceiver.direction === 'recvonly' || audioTransceiver.direction === 'inactive') {
              audioTransceiver.direction = 'sendrecv';
            }
            await audioTransceiver.sender.replaceTrack(nextTrack);
            session.voiceAudioSender = audioTransceiver.sender;
            continue;
          } catch {
            // Fall through to addTrack
          }
        }
        try {
          session.voiceAudioSender = session.pc.addTrack(nextTrack, nextStream);
        } catch {
          // Ignore closed peer
        }
      }
    }
  }

  private async reacquireLocalMic(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const nextRawStream = await navigator.mediaDevices.getUserMedia({
        audio: this.buildAudioConstraints(),
        video: false,
      });
      const oldRaw = this.rawMicStream;
      this.rawMicStream = nextRawStream;
      const nextProcessedStream = this.setupLocalAudioPipeline(nextRawStream);
      await this.replaceLocalVoiceStream(nextProcessedStream);

      if (oldRaw) {
        for (const t of oldRaw.getTracks()) {
          t.stop();
        }
      }

      this.callbacks.onMicStatusChange('ready', null);
    } catch {
      // Keep existing track or listen-only state if device switch fails
    }
  }

  private async applyOutputDevice(audioEl: HTMLAudioElement): Promise<void> {
    const el = audioEl as AudioElementWithSinkId;
    if (typeof el.setSinkId === 'function' && this.outputDeviceId) {
      try {
        await el.setSinkId(this.outputDeviceId);
      } catch {
        // Browser may restrict setSinkId or device may be disconnected
      }
    }
  }

  private async applyOutputDeviceToAll(): Promise<void> {
    for (const el of this.remoteAudioEls.values()) {
      await this.applyOutputDevice(el);
    }
  }

  /**
   * Monitors mic level with time-domain RMS for accurate speaking detection.
   * By default (when Noise Gate is off or Push-to-Talk is on), transmits the raw
   * hardware microphone track directly over WebRTC so suspended AudioContexts or
   * WebAudio graph glitches can never silence outgoing voice.
   */
  private setupLocalAudioPipeline(rawStream: MediaStream): MediaStream {
    this.stopVoiceActivityDetection();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return rawStream;

      const audioCtx = new AudioCtx();
      void audioCtx.resume().catch(() => {});
      const source = audioCtx.createMediaStreamSource(rawStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.5;

      const useGatePipeline = this.noiseGateEnabled && !this.pushToTalk;
      let outgoingStream: MediaStream = rawStream;
      let gateGain: GainNode | null = null;

      source.connect(analyser);
      if (useGatePipeline) {
        gateGain = audioCtx.createGain();
        gateGain.gain.setValueAtTime(1, audioCtx.currentTime);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(gateGain);
        gateGain.connect(dest);
        outgoingStream = dest.stream;
      }

      this.audioCtx = audioCtx;
      this.analyser = analyser;
      this.gateGainNode = gateGain;
      this.noiseGateState = { isOpen: !useGatePipeline, lastAboveThresholdAt: 0 };
      this.callbacks.onNoiseGateChange?.(!useGatePipeline);

      const timeData = new Uint8Array(analyser.fftSize);
      this.vadTimer = setInterval(() => {
        if (!this.analyser || !this.audioCtx) return;
        if (this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume().catch(() => {});
        }
        const silenced = (this.muted || this.deafened) && !this.micTestActive;
        if (silenced) {
          this.callbacks.onInputLevel?.(0);
          if (this.gateGainNode && this.noiseGateEnabled && !this.pushToTalk) {
            this.gateGainNode.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.02);
          }
          if (this.noiseGateState.isOpen) {
            this.noiseGateState = { isOpen: false, lastAboveThresholdAt: 0 };
            this.callbacks.onNoiseGateChange?.(false);
          }
          if (this.lastSpeaking) {
            this.lastSpeaking = false;
            this.callbacks.onSpeakingChange(false);
          }
          return;
        }

        // Compute time-domain RMS for responsive voice activity detection
        this.analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i += 1) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const level = Math.min(100, Math.round(rms * 380));
        this.callbacks.onInputLevel?.(level);

        const useGate = this.noiseGateEnabled && !this.pushToTalk;
        if (useGate && this.gateGainNode) {
          const prevOpen = this.noiseGateState.isOpen;
          this.noiseGateState = evaluateNoiseGateStep(
            this.noiseGateState,
            level,
            this.vadThreshold,
            this.noiseGateHoldMs,
            Date.now()
          );
          if (this.noiseGateState.isOpen !== prevOpen) {
            this.callbacks.onNoiseGateChange?.(this.noiseGateState.isOpen);
            const target = this.noiseGateState.isOpen ? 1 : 0;
            const tau = this.noiseGateState.isOpen ? 0.012 : 0.06;
            this.gateGainNode.gain.setTargetAtTime(target, this.audioCtx.currentTime, tau);
          }
        } else {
          if (!this.noiseGateState.isOpen) {
            this.noiseGateState = { isOpen: true, lastAboveThresholdAt: Date.now() };
            this.callbacks.onNoiseGateChange?.(true);
          }
          if (this.gateGainNode) {
            this.gateGainNode.gain.setTargetAtTime(1, this.audioCtx.currentTime, 0.015);
          }
        }

        const speaking =
          Boolean(this.channelId) &&
          !this.muted &&
          !this.deafened &&
          (useGate ? this.noiseGateState.isOpen : level >= Math.max(4, this.vadThreshold));
        if (speaking !== this.lastSpeaking) {
          this.lastSpeaking = speaking;
          this.callbacks.onSpeakingChange(speaking);
        }
      }, 45);

      return outgoingStream;
    } catch {
      return rawStream;
    }
  }

  private stopVoiceActivityDetection(): void {
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.gateGainNode = null;
    this.noiseGateState = { isOpen: false, lastAboveThresholdAt: 0 };
    this.callbacks.onNoiseGateChange?.(false);
    this.callbacks.onInputLevel?.(0);
    if (this.lastSpeaking) {
      this.lastSpeaking = false;
      this.callbacks.onSpeakingChange(false);
    }
  }

  private resumeAudioPlayback(): void {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    for (const gainEntry of this.remoteGainNodes.values()) {
      if (gainEntry.ctx.state === 'suspended') {
        void gainEntry.ctx.resume().catch(() => {});
      }
    }
    for (const el of this.remoteAudioEls.values()) {
      if (el.paused) {
        void el.play().catch(() => {});
      }
    }
  }

  private applyLocalMute(): void {
    const enabled = !this.muted && !this.deafened;
    if (this.rawMicStream) {
      for (const track of this.rawMicStream.getAudioTracks()) {
        track.enabled = enabled;
      }
    }
    if (this.localStream && this.localStream !== this.rawMicStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = enabled;
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = this.deafened ? true : muted;
    this.applyLocalMute();
    this.resumeAudioPlayback();
    if (this.muted && this.lastSpeaking) {
      this.lastSpeaking = false;
      this.callbacks.onSpeakingChange(false);
    }
  }

  setDeafened(deafened: boolean): void {
    this.deafened = deafened;
    if (deafened) {
      this.muted = true;
    }
    this.applyLocalMute();
    for (const el of this.remoteAudioEls.values()) {
      el.muted = deafened;
    }
    if (!deafened) {
      this.resumeAudioPlayback();
    }
    if (deafened && this.lastSpeaking) {
      this.lastSpeaking = false;
      this.callbacks.onSpeakingChange(false);
    }
  }

  setPeerVolume(peerUserId: string, volume: number): void {
    const clamped = clampPeerVolume(volume);
    this.peerVolumes.set(peerUserId, clamped);
    const snapshot: Record<string, number> = {};
    for (const [uid, vol] of this.peerVolumes.entries()) {
      snapshot[uid] = vol;
    }
    saveStoredPeerVolumes(snapshot);

    const existingGain = this.remoteGainNodes.get(peerUserId);
    const remoteStream = this.remoteStreams.get(peerUserId);

    // Switch between direct <audio> (<=100%) and WebAudio GainNode (>100% boost) seamlessly
    if (clamped > 1 && !existingGain && remoteStream) {
      this.routeRemoteVoiceAudio(peerUserId, remoteStream);
      return;
    }
    if (clamped <= 1 && existingGain && remoteStream) {
      this.routeRemoteVoiceAudio(peerUserId, remoteStream);
      return;
    }

    if (existingGain) {
      try {
        existingGain.gain.gain.value = clamped;
        if (existingGain.ctx.state === 'suspended') {
          void existingGain.ctx.resume().catch(() => {});
        }
      } catch {
        // Ignore closed AudioContext
      }
      const el = this.remoteAudioEls.get(peerUserId);
      if (el) el.volume = 1;
      return;
    }

    const el = this.remoteAudioEls.get(peerUserId);
    if (el) {
      el.volume = Math.max(0, Math.min(1, clamped));
    }
  }

  getPeerVolume(peerUserId: string): number {
    return this.peerVolumes.get(peerUserId) ?? DEFAULT_PEER_VOLUME;
  }

  getLocalScreenStream(): MediaStream | null {
    return this.localScreenStream;
  }

  getLocalScreenPreset(): ScreenSharePreset {
    return this.localScreenPreset;
  }

  private emitRemoteScreenStreams(): void {
    const snapshot: Record<string, MediaStream> = {};
    for (const [uid, stream] of this.remoteScreenStreams.entries()) {
      snapshot[uid] = stream;
    }
    this.callbacks.onRemoteScreenStreamsChange?.(snapshot);
  }

  private async configureVideoSenderBitrate(
    sender: RTCRtpSender,
    preset: ScreenSharePreset
  ): Promise<void> {
    try {
      const cfg = getScreenSharePresetConfig(preset);
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = cfg.maxBitrateBps;
      params.encodings[0].maxFramerate = cfg.frameRate;
      params.degradationPreference = 'maintain-framerate';
      await sender.setParameters(params);
    } catch {
      // Some browsers restrict setParameters before initial negotiation completes
    }
  }

  private attachScreenStreamToPeer(
    session: PeerSession,
    stream: MediaStream,
    preset: ScreenSharePreset
  ): void {
    // Remove any stale screen senders first
    for (const sender of session.screenSenders) {
      try {
        session.pc.removeTrack(sender);
      } catch {
        // Ignore closed connection
      }
    }
    session.screenSenders = [];

    for (const track of stream.getTracks()) {
      try {
        const sender = session.pc.addTrack(track, stream);
        session.screenSenders.push(sender);
        if (track.kind === 'video') {
          void this.configureVideoSenderBitrate(sender, preset);
        }
      } catch {
        // Ignore closed connection
      }
    }
  }

  async startScreenShare(
    preset: ScreenSharePreset,
    includeAudio = true
  ): Promise<MediaStream> {
    if (!this.channelId) {
      throw new Error('Join a voice channel before sharing your screen.');
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      throw new Error(
        'Screen sharing requires a modern browser or the RelayNAS Desktop App (secure context).'
      );
    }

    const normalized = normalizeScreenSharePreset(preset);
    const constraints = buildDisplayMediaConstraints(normalized, includeAudio);
    const stream = await navigator.mediaDevices.getDisplayMedia(constraints);

    // Cleanly stop any previous screen share tracks without firing an intermediate null callback
    if (this.localScreenStream) {
      for (const t of this.localScreenStream.getTracks()) {
        t.onended = null;
        t.stop();
      }
    }

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      try {
        if ('contentHint' in videoTrack) {
          videoTrack.contentHint = 'detail';
        }
      } catch {
        // Ignore unsupported contentHint
      }
      videoTrack.onended = () => {
        if (this.localScreenStream === stream) {
          this.stopScreenShare();
        }
      };
    }

    this.localScreenStream = stream;
    this.localScreenPreset = normalized;

    for (const session of this.peers.values()) {
      this.attachScreenStreamToPeer(session, stream, normalized);
    }

    this.callbacks.onLocalScreenShareChange?.(stream, normalized);
    return stream;
  }

  async changeScreenShareQuality(preset: ScreenSharePreset): Promise<void> {
    const normalized = normalizeScreenSharePreset(preset);
    this.localScreenPreset = normalized;
    if (!this.localScreenStream) return;

    const cfg = getScreenSharePresetConfig(normalized);
    const videoTrack = this.localScreenStream.getVideoTracks()[0];
    if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
      try {
        await videoTrack.applyConstraints({
          width: { ideal: cfg.width, max: cfg.width },
          height: { ideal: cfg.height, max: cfg.height },
          frameRate: { ideal: cfg.frameRate, max: cfg.frameRate },
        });
      } catch {
        // Ignore constraint failure on fixed-resolution capture sources
      }
    }

    for (const session of this.peers.values()) {
      for (const sender of session.screenSenders) {
        if (sender.track?.kind === 'video') {
          await this.configureVideoSenderBitrate(sender, normalized);
        }
      }
    }

    this.callbacks.onLocalScreenShareChange?.(this.localScreenStream, normalized);
  }

  stopScreenShare(): void {
    const hadStream = Boolean(this.localScreenStream);
    for (const session of this.peers.values()) {
      for (const sender of session.screenSenders) {
        try {
          session.pc.removeTrack(sender);
        } catch {
          // Ignore closed connection
        }
      }
      session.screenSenders = [];
    }

    if (this.localScreenStream) {
      for (const track of this.localScreenStream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      this.localScreenStream = null;
    }

    if (hadStream) {
      this.callbacks.onLocalScreenShareChange?.(null, null);
    }
  }

  private async sendOffer(peerUserId: string, session: PeerSession): Promise<void> {
    if (!this.channelId || session.pc.signalingState === 'closed' || session.makingOffer) {
      return;
    }
    try {
      session.makingOffer = true;
      await session.pc.setLocalDescription();
      if (session.pc.localDescription && this.channelId) {
        this.callbacks.sendSignal(peerUserId, this.channelId, {
          kind: 'offer',
          sdp: session.pc.localDescription.toJSON(),
        });
      }
    } catch {
      try {
        if (session.pc.signalingState === 'stable') {
          const offer = await session.pc.createOffer();
          await session.pc.setLocalDescription(offer);
          if (session.pc.localDescription && this.channelId) {
            this.callbacks.sendSignal(peerUserId, this.channelId, {
              kind: 'offer',
              sdp: session.pc.localDescription.toJSON(),
            });
          }
        }
      } catch {
        // Ignore transient negotiation error
      }
    } finally {
      session.makingOffer = false;
    }
  }

  private async flushPendingIce(session: PeerSession): Promise<void> {
    if (!session.pc.remoteDescription || session.pendingIce.length === 0) return;
    const queued = session.pendingIce.splice(0, session.pendingIce.length);
    for (const candidate of queued) {
      try {
        await session.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate
      }
    }
  }

  private reconcileRemoteScreenStream(peerUserId: string, pc: RTCPeerConnection): void {
    const hasActiveVideoReceiver = pc.getTransceivers().some((t) => {
      const isVideo = t.receiver?.track?.kind === 'video';
      const receiving = t.currentDirection === 'recvonly' || t.currentDirection === 'sendrecv';
      const live = t.receiver?.track?.readyState === 'live';
      return isVideo && receiving && live;
    });

    if (!hasActiveVideoReceiver && this.remoteScreenStreams.has(peerUserId)) {
      this.remoteScreenStreams.delete(peerUserId);
      this.remoteScreenStreamIds.delete(peerUserId);
      this.emitRemoteScreenStreams();
    }
  }

  private ensureAudioContainer(): HTMLDivElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    if (!this.remoteAudioContainer || !document.body.contains(this.remoteAudioContainer)) {
      const container = document.createElement('div');
      container.setAttribute('data-relaynas-voice-audio', 'true');
      container.style.position = 'fixed';
      container.style.width = '0';
      container.style.height = '0';
      container.style.overflow = 'hidden';
      container.style.pointerEvents = 'none';
      container.style.opacity = '0';
      document.body.appendChild(container);
      this.remoteAudioContainer = container;
    }
    return this.remoteAudioContainer;
  }

  private routeRemoteVoiceAudio(peerUserId: string, remoteStream: MediaStream): void {
    this.remoteStreams.set(peerUserId, remoteStream);
    const container = this.ensureAudioContainer();

    let audioEl = this.remoteAudioEls.get(peerUserId);
    if (!audioEl) {
      audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      container?.appendChild(audioEl);
      this.remoteAudioEls.set(peerUserId, audioEl);
    } else if (container && !container.contains(audioEl)) {
      container.appendChild(audioEl);
    }

    const targetVol = this.peerVolumes.get(peerUserId) ?? DEFAULT_PEER_VOLUME;
    const prevGain = this.remoteGainNodes.get(peerUserId);
    if (prevGain) {
      prevGain.ctx.close().catch(() => {});
      this.remoteGainNodes.delete(peerUserId);
    }
    const prevSink = this.remoteSinkEls.get(peerUserId);
    if (prevSink) {
      prevSink.pause();
      prevSink.srcObject = null;
      prevSink.remove();
      this.remoteSinkEls.delete(peerUserId);
    }

    // For normal volumes (0%..100%), play remoteStream directly on a DOM-mounted <audio>.
    // This avoids suspended AudioContexts and Chromium bug 933677 (muted WebRTC MediaStreamSource).
    let routedStream: MediaStream = remoteStream;
    if (targetVol > 1) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          // Chromium bug 933677 workaround: keep a muted <audio> bound to the raw WebRTC stream
          // so WebAudio createMediaStreamSource actually pulls audio packets.
          const sinkEl = document.createElement('audio');
          sinkEl.autoplay = true;
          sinkEl.muted = true;
          sinkEl.setAttribute('playsinline', 'true');
          sinkEl.srcObject = remoteStream;
          container?.appendChild(sinkEl);
          void sinkEl.play().catch(() => {});
          this.remoteSinkEls.set(peerUserId, sinkEl);

          const ctx = new AudioCtx();
          void ctx.resume().catch(() => {});
          const source = ctx.createMediaStreamSource(remoteStream);
          const gain = ctx.createGain();
          gain.gain.value = targetVol;
          const dest = ctx.createMediaStreamDestination();
          source.connect(gain);
          gain.connect(dest);
          this.remoteGainNodes.set(peerUserId, { ctx, gain, source });
          routedStream = dest.stream;
          audioEl.volume = 1;
        } else {
          audioEl.volume = 1;
        }
      } catch {
        audioEl.volume = 1;
      }
    } else {
      audioEl.volume = Math.max(0, Math.min(1, targetVol));
    }

    audioEl.srcObject = routedStream;
    audioEl.muted = this.deafened;
    void this.applyOutputDevice(audioEl);
    audioEl
      .play()
      .then(() => {
        const gainEntry = this.remoteGainNodes.get(peerUserId);
        if (gainEntry && gainEntry.ctx.state === 'suspended') {
          this.setAudioPlaybackBlocked(true);
          return;
        }
        const stillPaused = Array.from(this.remoteAudioEls.values()).some((el) => el.paused);
        if (!stillPaused) {
          this.setAudioPlaybackBlocked(false);
        }
      })
      .catch(() => {
        // Browser autoplay policy suspended remote voice playback until user clicks/taps
        this.setAudioPlaybackBlocked(true);
      });
  }

  private getOrCreatePeerSession(
    peerUserId: string,
    opts?: { deferNegotiation?: boolean }
  ): PeerSession {
    const existing = this.peers.get(peerUserId);
    if (
      existing &&
      existing.pc.connectionState !== 'closed' &&
      existing.pc.connectionState !== 'failed'
    ) {
      return existing;
    }
    if (existing) {
      this.removePeer(peerUserId);
    }

    const pc = new RTCPeerConnection({ iceServers: this.getEffectiveIceServers() });
    const session: PeerSession = {
      pc,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      voiceAudioSender: null,
      screenSenders: [],
    };
    this.peers.set(peerUserId, session);

    if (this.localStream) {
      const audioTrack = this.localStream.getAudioTracks()[0];
      if (audioTrack) {
        session.voiceAudioSender = pc.addTrack(audioTrack, this.localStream);
      }
    } else {
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      } catch {
        // Ignore if unsupported
      }
    }

    // If we are already screen-sharing when a new peer joins, include our screen tracks immediately
    if (this.localScreenStream) {
      this.attachScreenStreamToPeer(session, this.localScreenStream, this.localScreenPreset);
    }

    const attachNegotiationHandler = () => {
      pc.onnegotiationneeded = () => {
        void this.sendOffer(peerUserId, session);
      };
    };

    if (!opts?.deferNegotiation) {
      attachNegotiationHandler();
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.channelId) {
        this.callbacks.sendSignal(peerUserId, this.channelId, {
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const primaryStream = ev.streams[0];
      if (ev.track.kind === 'video') {
        const screenStream = primaryStream || new MediaStream([ev.track]);
        this.remoteScreenStreamIds.set(peerUserId, screenStream.id);
        this.remoteScreenStreams.set(peerUserId, screenStream);
        this.emitRemoteScreenStreams();

        const handleVideoEnded = () => {
          const current = this.remoteScreenStreams.get(peerUserId);
          if (current === screenStream && current.getVideoTracks().every((t) => t.readyState === 'ended')) {
            this.remoteScreenStreams.delete(peerUserId);
            this.remoteScreenStreamIds.delete(peerUserId);
            this.emitRemoteScreenStreams();
          }
        };
        ev.track.onended = handleVideoEnded;
        screenStream.onremovetrack = () => {
          if (screenStream.getVideoTracks().length === 0) {
            this.remoteScreenStreams.delete(peerUserId);
            this.remoteScreenStreamIds.delete(peerUserId);
            this.emitRemoteScreenStreams();
          }
        };
        return;
      }

      if (ev.track.kind === 'audio') {
        // If this audio track belongs to the peer's screen-share stream (system/tab audio),
        // keep it attached to the screen-share MediaStream rather than overwriting voice mic audio.
        const knownScreenStreamId = this.remoteScreenStreamIds.get(peerUserId);
        const isScreenAudio =
          Boolean(primaryStream) &&
          (primaryStream.getVideoTracks().length > 0 ||
            (knownScreenStreamId !== undefined && primaryStream.id === knownScreenStreamId));

        if (isScreenAudio && primaryStream) {
          this.remoteScreenStreamIds.set(peerUserId, primaryStream.id);
          this.remoteScreenStreams.set(peerUserId, primaryStream);
          this.emitRemoteScreenStreams();
          return;
        }

        const voiceStream = primaryStream || new MediaStream([ev.track]);
        this.routeRemoteVoiceAudio(peerUserId, voiceStream);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.removePeer(peerUserId);
      }
    };

    return session;
  }

  async connectToPeer(peerUserId: string): Promise<void> {
    if (!this.channelId || typeof RTCPeerConnection === 'undefined') return;
    try {
      const session = this.getOrCreatePeerSession(peerUserId);
      if (
        session.pc.signalingState === 'stable' &&
        !session.makingOffer &&
        !session.pc.localDescription
      ) {
        await this.sendOffer(peerUserId, session);
      }
    } catch {
      // Ignore transient WebRTC errors
    }
  }

  async handleSignal(
    fromUserId: string,
    channelId: string,
    signal: VoiceSignalPayload
  ): Promise<void> {
    if (!this.channelId || this.channelId !== channelId || typeof RTCPeerConnection === 'undefined') {
      return;
    }

    try {
      const isInitialAnswer = signal.kind === 'offer' && !this.peers.has(fromUserId);
      const session = this.getOrCreatePeerSession(fromUserId, {
        deferNegotiation: isInitialAnswer,
      });
      const pc = session.pc;
      const polite = isPolitePeer(this.selfUserId, fromUserId);

      if (signal.kind === 'offer' || signal.kind === 'answer') {
        const offerCollision =
          signal.kind === 'offer' && (session.makingOffer || pc.signalingState !== 'stable');
        session.ignoreOffer = !polite && offerCollision;
        if (session.ignoreOffer) {
          return;
        }

        if (offerCollision && polite) {
          await Promise.all([
            pc.setLocalDescription({ type: 'rollback' }),
            pc.setRemoteDescription(new RTCSessionDescription(signal.sdp)),
          ]);
        } else {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        }

        await this.flushPendingIce(session);

        if (signal.kind === 'offer') {
          try {
            await pc.setLocalDescription();
          } catch {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
          }
          if (pc.localDescription && this.channelId) {
            this.callbacks.sendSignal(fromUserId, channelId, {
              kind: 'answer',
              sdp: pc.localDescription.toJSON(),
            });
          }
          if (isInitialAnswer && !pc.onnegotiationneeded) {
            pc.onnegotiationneeded = () => {
              void this.sendOffer(fromUserId, session);
            };
          }
        }

        // Reconcile bitrate for any active screen video senders after answer
        if (this.localScreenStream) {
          for (const sender of session.screenSenders) {
            if (sender.track?.kind === 'video') {
              void this.configureVideoSenderBitrate(sender, this.localScreenPreset);
            }
          }
        }
        this.reconcileRemoteScreenStream(fromUserId, pc);
      } else if (signal.kind === 'ice') {
        if (!signal.candidate) return;
        if (!pc.remoteDescription) {
          session.pendingIce.push(signal.candidate);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch {
          // Ignore stale ICE candidates during glare rollback
        }
      }
    } catch {
      // Ignore out-of-order signaling
    }
  }

  async getPeerDiagnostics(): Promise<Record<string, PeerDiagnostics>> {
    const result: Record<string, PeerDiagnostics> = {};
    for (const [peerUserId, session] of this.peers.entries()) {
      const pc = session.pc;
      let transport: PeerTransportKind = 'connecting';
      let rttMs: number | null = null;
      try {
        const stats = await pc.getStats();
        let activePair: {
          localCandidateId?: string;
          remoteCandidateId?: string;
          currentRoundTripTime?: number;
        } | null = null;
        const candidates = new Map<string, string>();

        for (const report of stats.values()) {
          const rec = report as Record<string, unknown>;
          if (rec.type === 'local-candidate' || rec.type === 'remote-candidate') {
            if (typeof rec.id === 'string' && typeof rec.candidateType === 'string') {
              candidates.set(rec.id, rec.candidateType);
            }
          } else if (rec.type === 'candidate-pair') {
            if (
              rec.nominated === true ||
              rec.selected === true ||
              (rec.state === 'succeeded' && !activePair)
            ) {
              activePair = {
                localCandidateId:
                  typeof rec.localCandidateId === 'string' ? rec.localCandidateId : undefined,
                remoteCandidateId:
                  typeof rec.remoteCandidateId === 'string' ? rec.remoteCandidateId : undefined,
                currentRoundTripTime:
                  typeof rec.currentRoundTripTime === 'number'
                    ? rec.currentRoundTripTime
                    : undefined,
              };
            }
          }
        }

        if (activePair) {
          const localType = activePair.localCandidateId
            ? candidates.get(activePair.localCandidateId)
            : null;
          const remoteType = activePair.remoteCandidateId
            ? candidates.get(activePair.remoteCandidateId)
            : null;
          transport = classifyIceCandidateTypes(localType, remoteType);
          if (
            typeof activePair.currentRoundTripTime === 'number' &&
            Number.isFinite(activePair.currentRoundTripTime)
          ) {
            rttMs = Math.max(1, Math.round(activePair.currentRoundTripTime * 1000));
          }
        }
      } catch {
        // Keep default connecting status
      }

      result[peerUserId] = {
        transport,
        rttMs,
        connectionState: pc.connectionState,
      };
    }
    return result;
  }

  removePeer(peerUserId: string): void {
    const session = this.peers.get(peerUserId);
    if (session) {
      session.pc.onnegotiationneeded = null;
      session.pc.onicecandidate = null;
      session.pc.ontrack = null;
      session.pc.onconnectionstatechange = null;
      session.pc.close();
      this.peers.delete(peerUserId);
    }
    const gainEntry = this.remoteGainNodes.get(peerUserId);
    if (gainEntry) {
      gainEntry.ctx.close().catch(() => {});
      this.remoteGainNodes.delete(peerUserId);
    }
    const sinkEl = this.remoteSinkEls.get(peerUserId);
    if (sinkEl) {
      sinkEl.pause();
      sinkEl.srcObject = null;
      sinkEl.remove();
      this.remoteSinkEls.delete(peerUserId);
    }
    const audioEl = this.remoteAudioEls.get(peerUserId);
    if (audioEl) {
      audioEl.pause();
      audioEl.srcObject = null;
      audioEl.remove();
      this.remoteAudioEls.delete(peerUserId);
    }
    this.remoteStreams.delete(peerUserId);
    if (this.remoteScreenStreams.has(peerUserId)) {
      this.remoteScreenStreams.delete(peerUserId);
      this.remoteScreenStreamIds.delete(peerUserId);
      this.emitRemoteScreenStreams();
    }
  }

  private cleanupPeers(): void {
    for (const uid of Array.from(this.peers.keys())) {
      this.removePeer(uid);
    }
  }

  disconnect(): void {
    this.stopMicTest();
    this.stopScreenShare();
    this.cleanupPeers();
    this.stopVoiceActivityDetection();
    if (this.rawMicStream) {
      for (const track of this.rawMicStream.getTracks()) {
        track.stop();
      }
      this.rawMicStream = null;
    }
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }
    if (this.remoteAudioContainer) {
      this.remoteAudioContainer.remove();
      this.remoteAudioContainer = null;
    }
    this.setAudioPlaybackBlocked(false);
    this.detachGestureUnlockListeners();
    this.channelId = null;
    this.callbacks.onInputLevel?.(0);
    this.callbacks.onMicStatusChange('idle', null);
  }
}
