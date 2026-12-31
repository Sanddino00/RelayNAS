import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Globe,
  Laptop,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest, formatBytesClient } from '../client/api';
import { copyTextToClipboard } from '../client/cryptoClient';
import { getRustDesktopHostInfo, triggerRustUpdateCheck } from '../client/desktopBridge';
import {
  detectClientPlatform,
  getAndroidHostInfo,
  getPwaInstallState,
  isIOSDevice,
  openAndroidServerSettings,
  subscribePwaInstallState,
  triggerAndroidUpdateCheck,
  triggerPwaInstall,
} from '../client/pwaInstall';

type DesktopEngine = 'rust' | 'ready' | 'electron' | 'tauri';
type DesktopPlatform = 'windows' | 'macos' | 'linux';
type ClientPlatformTab = DesktopPlatform | 'android';

interface BundleFile {
  path: string;
  content: string;
  executable?: boolean;
  isBinary?: boolean;
}

interface DesktopFilesResponse {
  engine: DesktopEngine;
  platform: DesktopPlatform;
  zipName: string;
  serverUrl: string;
  defaultTunnelUrl: string;
  files: BundleFile[];
}

interface AndroidFilesResponse {
  version: string;
  zipName: string;
  serverUrl: string;
  defaultTunnelUrl: string;
  files: BundleFile[];
}

interface DesktopReleaseManifest {
  desktopShellVersion: string;
  githubRepo: string;
  latestVersion: string;
  hasPrebuiltBinary: boolean;
  releaseTag: string | null;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  fileSize: number | null;
  sha256: string | null;
}

interface AndroidReleaseManifest {
  androidAppVersion: string;
  githubRepo: string;
  latestVersion: string;
  hasPrebuiltApk: boolean;
  releaseTag: string | null;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  fileSize: number | null;
  sha256: string | null;
}

interface DesktopAppModalProps {
  token: string;
  onClose: () => void;
}

const RUST_PLATFORM_META: Record<
  DesktopPlatform,
  {
    label: string;
    zipName: string;
    scriptName: string;
    binaryName: string;
    steps: [string, string, string];
  }
> = {
  windows: {
    label: 'Windows',
    zipName: 'RelayNAS-Rust-Windows.zip',
    scriptName: 'Build-and-Run.bat',
    binaryName: 'RelayNAS.exe (~4 MB)',
    steps: [
      'Unzip RelayNAS-Rust-Windows.zip anywhere on your PC.',
      'Double-click Build-and-Run.bat (compiles pure Rust RelayNAS.exe with LTO).',
      'Next time just double-click RelayNAS.exe directly — or use the included GitHub Actions CI to build with zero local setup.',
    ],
  },
  macos: {
    label: 'macOS',
    zipName: 'RelayNAS-Rust-macOS.zip',
    scriptName: 'Build-and-Run.command',
    binaryName: 'RelayNAS.app (~4 MB)',
    steps: [
      'Unzip RelayNAS-Rust-macOS.zip.',
      'Double-click Build-and-Run.command to compile native Rust RelayNAS.app.',
      'Drag RelayNAS.app into Applications — press Cmd+Shift+S anytime to switch server URLs.',
    ],
  },
  linux: {
    label: 'Linux',
    zipName: 'RelayNAS-Rust-Linux.zip',
    scriptName: './build-and-run.sh',
    binaryName: './RelayNAS (~4 MB)',
    steps: [
      'Unzip RelayNAS-Rust-Linux.zip.',
      'Run ./build-and-run.sh (pure Rust + WebKitGTK, zero Electron/Node.js).',
      'Launch ./RelayNAS anytime — press Ctrl+Shift+S to switch server URLs.',
    ],
  },
};

const INSTANT_PLATFORM_META: Record<
  DesktopPlatform,
  {
    label: string;
    zipName: string;
    launcherName: string;
  }
> = {
  windows: {
    label: 'Windows',
    zipName: 'RelayNAS-Windows-App.zip',
    launcherName: 'RelayNAS.hta',
  },
  macos: {
    label: 'macOS',
    zipName: 'RelayNAS-macOS-App.zip',
    launcherName: 'RelayNAS.app',
  },
  linux: {
    label: 'Linux',
    zipName: 'RelayNAS-Linux-App.zip',
    launcherName: 'RelayNAS.desktop',
  },
};

const PLATFORM_TABS: Array<{ id: ClientPlatformTab; label: string }> = [
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
  { id: 'android', label: 'Android' },
];

export function DesktopAppModal({ token, onClose }: DesktopAppModalProps) {
  const defaultOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';

  const [serverUrl, setServerUrl] = useState(defaultOrigin);
  const [appliedUrl, setAppliedUrl] = useState(defaultOrigin);
  const [platformTab, setPlatformTab] = useState<ClientPlatformTab>(() => detectClientPlatform());
  const [engine, setEngine] = useState<DesktopEngine>('rust');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [previewData, setPreviewData] = useState<DesktopFilesResponse | null>(null);
  const [androidPreviewData, setAndroidPreviewData] = useState<AndroidFilesResponse | null>(null);
  const [releaseManifest, setReleaseManifest] = useState<DesktopReleaseManifest | null>(null);
  const [androidManifest, setAndroidManifest] = useState<AndroidReleaseManifest | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string>('src/main.rs');
  const [loading, setLoading] = useState(false);
  const [downloadingTarget, setDownloadingTarget] = useState<DesktopEngine | 'android' | null>(null);
  const [installingPwa, setInstallingPwa] = useState(false);
  const [pwaState, setPwaState] = useState(() => getPwaInstallState());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const rustHostInfo = getRustDesktopHostInfo();
  const androidHostInfo = getAndroidHostInfo();
  const isIOS = isIOSDevice();
  const isAndroidTab = platformTab === 'android';
  const desktopPlatform: DesktopPlatform = isAndroidTab ? 'windows' : platformTab;

  useEffect(() => {
    return subscribePwaInstallState(() => {
      setPwaState(getPwaInstallState());
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (isAndroidTab) {
      fetch('/api/android/update-manifest')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: AndroidReleaseManifest | null) => {
          if (!cancelled && data) {
            setAndroidManifest(data);
          }
        })
        .catch(() => {
          // non-blocking
        });
      return () => {
        cancelled = true;
      };
    }

    fetch(`/api/desktop/update-manifest?platform=${encodeURIComponent(desktopPlatform)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DesktopReleaseManifest | null) => {
        if (!cancelled && data) {
          setReleaseManifest(data);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [isAndroidTab, desktopPlatform]);

  useEffect(() => {
    let cancelled = false;
    async function loadPreview() {
      setLoading(true);
      setError(null);
      try {
        if (isAndroidTab) {
          const params = new URLSearchParams({ serverUrl: appliedUrl });
          const data = await apiRequest<AndroidFilesResponse>(
            `/api/android/files?${params.toString()}`,
            { token }
          );
          if (cancelled) return;
          setAndroidPreviewData(data);
          const preferred = 'app/src/main/java/com/relaynas/app/MainActivity.kt';
          const match = data.files.find((f) => f.path === preferred) || data.files[0];
          if (match) {
            setActiveFilePath(match.path);
          }
          return;
        }

        const params = new URLSearchParams({
          engine,
          os: desktopPlatform,
          serverUrl: appliedUrl,
        });
        const data = await apiRequest<DesktopFilesResponse>(
          `/api/desktop/files?${params.toString()}`,
          { token }
        );
        if (cancelled) return;
        setPreviewData(data);
        const preferred =
          engine === 'rust'
            ? 'src/main.rs'
            : engine === 'ready'
              ? desktopPlatform === 'windows'
                ? 'RelayNAS.hta'
                : desktopPlatform === 'macos'
                  ? 'RelayNAS.app/Contents/Info.plist'
                  : 'RelayNAS.desktop'
              : engine === 'tauri'
                ? 'src-tauri/tauri.conf.json'
                : 'main.mjs';
        const match = data.files.find((f) => f.path === preferred) || data.files[0];
        if (match) {
          setActiveFilePath(match.path);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : isAndroidTab
                ? 'Unable to prepare Android project files.'
                : 'Unable to prepare desktop app package.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, [isAndroidTab, engine, desktopPlatform, appliedUrl, token]);

  async function handleDownloadDesktopZip(targetEngine: DesktopEngine) {
    setDownloadingTarget(targetEngine);
    setError(null);
    setNotice(null);
    try {
      const cleanInput = serverUrl.trim() || appliedUrl;
      const params = new URLSearchParams({
        engine: targetEngine,
        os: desktopPlatform,
        serverUrl: cleanInput,
      });
      const res = await fetch(`/api/desktop/bundle.zip?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error || `Download failed (${res.status})`
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const fileName =
        targetEngine === 'rust'
          ? RUST_PLATFORM_META[desktopPlatform].zipName
          : targetEngine === 'ready'
            ? INSTANT_PLATFORM_META[desktopPlatform].zipName
            : targetEngine === 'tauri'
              ? 'relaynas-desktop-tauri.zip'
              : 'relaynas-desktop-electron.zip';
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAppliedUrl(cleanInput);
      setNotice(
        targetEngine === 'rust'
          ? `Downloaded ${fileName} — unzip and run ${RUST_PLATFORM_META[desktopPlatform].scriptName} to build ${RUST_PLATFORM_META[desktopPlatform].binaryName}.`
          : targetEngine === 'ready'
            ? `Downloaded ${fileName} — unzip and double-click ${INSTANT_PLATFORM_META[desktopPlatform].launcherName} immediately.`
            : `Downloaded ${fileName} pre-configured for ${cleanInput}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download desktop app.');
    } finally {
      setDownloadingTarget(null);
    }
  }

  async function handleDownloadAndroidZip() {
    setDownloadingTarget('android');
    setError(null);
    setNotice(null);
    try {
      const cleanInput = serverUrl.trim() || appliedUrl;
      const params = new URLSearchParams({ serverUrl: cleanInput });
      const res = await fetch(`/api/android/bundle.zip?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error || `Download failed (${res.status})`
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const fileName = androidPreviewData?.zipName || 'RelayNAS-Android-Project.zip';
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAppliedUrl(cleanInput);
      setNotice(
        `Downloaded ${fileName} pre-configured for ${cleanInput} — open in Android Studio or build with Gradle.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download Android project.');
    } finally {
      setDownloadingTarget(null);
    }
  }

  async function handleDirectPwaInstall() {
    setInstallingPwa(true);
    setError(null);
    try {
      const outcome = await triggerPwaInstall();
      if (outcome === 'accepted') {
        setNotice(
          'RelayNAS app installed! Look for the RelayNAS icon on your home screen or desktop.'
        );
      } else if (outcome === 'unavailable') {
        setNotice(
          isAndroidTab
            ? 'In Chrome on Android, tap the ⋮ browser menu and choose "Add to Home screen" or "Install app".'
            : 'Use the Install icon in your browser address bar, or download one of the native packages below.'
        );
      }
    } finally {
      setInstallingPwa(false);
    }
  }

  async function handleCopyText(id: string, text: string) {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  }

  const rustMeta = RUST_PLATFORM_META[desktopPlatform];
  const instantMeta = INSTANT_PLATFORM_META[desktopPlatform];
  const currentFiles = isAndroidTab ? androidPreviewData?.files || [] : previewData?.files || [];
  const defaultTunnelUrl = isAndroidTab
    ? androidPreviewData?.defaultTunnelUrl || ''
    : previewData?.defaultTunnelUrl || '';
  const activeFile =
    currentFiles.find((f) => f.path === activeFilePath) || currentFiles[0] || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-app-title"
    >
      <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--rn-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icons/icon-192.png"
              alt="RelayNAS"
              className="w-10 h-10 rounded-xl object-cover ring-1 ring-[var(--rn-border)] shrink-0"
            />
            <div className="min-w-0">
              <h2
                id="desktop-app-title"
                className="text-base font-semibold text-[var(--rn-text-primary)] truncate"
              >
                RelayNAS Desktop &amp; Android Apps
              </h2>
              <p className="text-xs text-[var(--rn-text-muted)] truncate">
                {isAndroidTab
                  ? 'Native Android APK + instant home-screen mobile install with full E2EE chat, media, and voice.'
                  : 'Pure Rust native GUI (~30 MB RAM) with OS System Tray, Global Push-to-Talk, and P2P voice/screen share.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close apps dialog"
            className="p-2 rounded-lg text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/30 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
          {notice && (
            <div
              data-testid="desktop-download-notice"
              className="p-3 rounded-lg bg-[#16A34A]/10 border border-[#16A34A]/30 text-xs text-[#4ADE80] flex items-center gap-2"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* 1-Click Direct Browser / Android Home Screen Install (when supported) */}
          {androidHostInfo ? (
            <div className="px-4 py-3 rounded-xl bg-[#16A34A]/10 border border-[#16A34A]/30 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4ADE80]">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>Running inside RelayNAS Android v{androidHostInfo.version}.</span>
              </div>
              <button
                type="button"
                onClick={() => openAndroidServerSettings()}
                className="px-2.5 py-1 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] text-[11px] font-medium hover:bg-[var(--rn-hover)]"
              >
                Switch Server URL
              </button>
            </div>
          ) : pwaState.isInstalled ? (
            <div className="px-4 py-3 rounded-xl bg-[#16A34A]/10 border border-[#16A34A]/30 flex items-center gap-2.5 text-xs text-[#4ADE80]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Running in standalone app mode.</span>
            </div>
          ) : pwaState.canInstall ? (
            <div className="p-3.5 rounded-xl bg-[var(--rn-accent)]/10 border border-[var(--rn-accent)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--rn-text-primary)]">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0" />
                  <span>1-Tap Direct App Install Available</span>
                </div>
                <p className="text-[11px] text-[var(--rn-text-secondary)]">
                  Install RelayNAS directly to your home screen or taskbar as a standalone fullscreen app.
                </p>
              </div>
              <button
                type="button"
                data-testid="pwa-install-btn"
                disabled={installingPwa}
                onClick={() => void handleDirectPwaInstall()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{installingPwa ? 'Installing...' : 'Install Now'}</span>
              </button>
            </div>
          ) : isIOS ? (
            <div className="p-3.5 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-xs text-[var(--rn-text-secondary)]">
              <span className="font-semibold text-[var(--rn-text-primary)]">Install on iPhone / iPad:</span>{' '}
              Tap the Safari <strong>Share</strong> button, then tap <strong>Add to Home Screen</strong>.
            </div>
          ) : null}

          {/* Platform Switcher Card */}
          <div className="rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--rn-border)] bg-[var(--rn-bg-rail)] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
                {isAndroidTab ? (
                  <>
                    <Smartphone className="w-4 h-4 text-[var(--rn-accent)]" />
                    <span>Android Mobile App (Native APK &amp; PWA)</span>
                  </>
                ) : (
                  <>
                    <Cpu className="w-4 h-4 text-[var(--rn-accent)]" />
                    <span>Pure Rust Native GUI (Lowest RAM &amp; CPU)</span>
                  </>
                )}
              </div>
              <div
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] max-w-full overflow-x-auto"
                role="tablist"
                aria-label="Choose platform"
              >
                {PLATFORM_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={`platform-tab-${tab.id}`}
                    aria-selected={platformTab === tab.id}
                    onClick={() => setPlatformTab(tab.id)}
                    className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      platformTab === tab.id
                        ? 'bg-[var(--rn-accent)] text-white'
                        : 'text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {isAndroidTab ? (
              <div className="p-4 sm:p-5 space-y-4" data-testid="android-app-panel">
                {/* Pre-Built Auto-Updating Android APK */}
                <div
                  data-testid="android-prebuilt-section"
                  className="p-3.5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
                      <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0" />
                      <span>
                        {androidManifest?.hasPrebuiltApk
                          ? `Pre-Built Android APK (v${androidManifest.latestVersion})`
                          : `Native Android APK (v${androidManifest?.androidAppVersion || '2.5.6'})`}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                      {androidManifest?.hasPrebuiltApk
                        ? `Built automatically by GitHub Actions (${androidManifest.assetName}${androidManifest.fileSize ? ` · ${formatBytesClient(androidManifest.fileSize)}` : ''}). Works over TrueNAS LAN HTTP and Cloudflare HTTPS with built-in SHA-256 APK updates.`
                        : `Includes built-in SHA-256 APK updates, multi-file uploads, WebRTC voice permissions, and Server URL switching. Push to GitHub to publish pre-built APKs alongside the Desktop binaries in a single unified release.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {androidHostInfo?.autoUpdate && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerAndroidUpdateCheck();
                          setNotice('Checking TrueNAS server for Android APK updates...');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Check Now</span>
                      </button>
                    )}
                    {androidManifest?.hasPrebuiltApk && androidManifest.downloadUrl ? (
                      <a
                        href={androidManifest.downloadUrl}
                        data-testid="download-prebuilt-android-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download APK</span>
                      </a>
                    ) : (
                      <a
                        href={
                          androidManifest?.releaseUrl ||
                          'https://github.com/Sanddino00/RelayNAS/releases'
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                      >
                        <span>GitHub Releases</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Instant Home Screen App (Android Chrome PWA — Zero Sideloading) */}
                <div className="p-3.5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
                        <Globe className="w-4 h-4 text-[var(--rn-accent)] shrink-0" />
                        <span>Instant Install via Android Chrome (No Sideloading)</span>
                      </div>
                      <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                        Open your RelayNAS URL in Chrome on Android and install it as a fullscreen standalone app with your custom app icon and instant updates.
                      </p>
                    </div>
                    {pwaState.canInstall && !pwaState.isInstalled && (
                      <button
                        type="button"
                        disabled={installingPwa}
                        onClick={() => void handleDirectPwaInstall()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>{installingPwa ? 'Installing...' : 'Add to Home Screen'}</span>
                      </button>
                    )}
                  </div>

                  <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {[
                      'Open your Cloudflare Tunnel HTTPS URL (or LAN URL) in Chrome on your Android phone.',
                      'Tap the ⋮ menu in the top-right corner of Chrome and tap "Add to Home screen" → "Install".',
                      'Launch RelayNAS from your home screen — runs fullscreen with native keyboard resizing and zero browser bars.',
                    ].map((step, idx) => (
                      <li
                        key={step}
                        className="p-3 rounded-lg bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)] leading-relaxed"
                      >
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] font-mono font-semibold text-[11px] mr-1.5 mb-1">
                          {idx + 1}
                        </span>
                        <span className="block">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Android Studio / Gradle Source Bundle */}
                <div className="pt-2 border-t border-[var(--rn-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-[var(--rn-text-primary)]">
                      Android Studio / Gradle Source Project (v{androidManifest?.androidAppVersion || '2.5.6'})
                    </div>
                    <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                      Lightweight native Kotlin WebView project (<code className="font-mono text-[11px] text-[var(--rn-text-secondary)]">com.relaynas.app</code>) pre-configured with your server URL and custom launcher icons.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="download-android-zip-btn"
                    disabled={downloadingTarget !== null}
                    onClick={() => void handleDownloadAndroidZip()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {downloadingTarget === 'android'
                        ? 'Preparing ZIP...'
                        : 'Download Android Project (.zip)'}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 space-y-4">
                {/* Pre-Built Auto-Updating Release Binary Banner (Zero Rust Needed) */}
                {releaseManifest && (
                  <div
                    data-testid="desktop-prebuilt-section"
                    className="p-3.5 rounded-xl bg-[var(--rn-bg-surface)] border border-[var(--rn-accent)]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rn-text-primary)]">
                        <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0" />
                        <span>
                          {releaseManifest.hasPrebuiltBinary
                            ? `Pre-Built Auto-Updating Binary (v${releaseManifest.latestVersion})`
                            : `Auto-Updating Desktop App (v${releaseManifest.desktopShellVersion})`}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                        {releaseManifest.hasPrebuiltBinary
                          ? `Compiled by GitHub Actions (${releaseManifest.assetName}${releaseManifest.fileSize ? ` · ${formatBytesClient(releaseManifest.fileSize)}` : ''}). No Rust required — updates itself automatically with SHA-256 verification.`
                          : `Includes built-in SHA-256 auto-updates from ${releaseManifest.githubRepo}. Once pushed to GitHub, pre-built binaries appear here automatically with zero local compilation.`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {rustHostInfo?.autoUpdate && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerRustUpdateCheck();
                            setNotice('Checking TrueNAS server for desktop app updates...');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Check Now</span>
                        </button>
                      )}
                      {releaseManifest.hasPrebuiltBinary && releaseManifest.downloadUrl ? (
                        <a
                          href={releaseManifest.downloadUrl}
                          data-testid="download-prebuilt-desktop-btn"
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            Download {desktopPlatform === 'windows' ? 'RelayNAS.exe' : rustMeta.label}
                          </span>
                        </a>
                      ) : (
                        <a
                          href={releaseManifest.releaseUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)]"
                        >
                          <span>GitHub Releases</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-semibold text-[var(--rn-text-primary)]">
                      RelayNAS Rust Source Bundle for {rustMeta.label} (v{releaseManifest?.desktopShellVersion || '2.5.6'})
                    </div>
                    <p className="text-xs text-[var(--rn-text-muted)] leading-relaxed">
                      Zero Node.js or Electron — compiled Rust (<code className="font-mono text-[11px] text-[var(--rn-text-secondary)]">tao</code> +{' '}
                      <code className="font-mono text-[11px] text-[var(--rn-text-secondary)]">wry</code> +{' '}
                      <code className="font-mono text-[11px] text-[var(--rn-text-secondary)]">tray-icon</code>) with built-in auto-updates, minimize-to-tray Mute/Deafen controls, OS-level Global Push-to-Talk, and ~30 MB RAM.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="download-rust-desktop-btn"
                    disabled={downloadingTarget !== null}
                    onClick={() => {
                      setEngine('rust');
                      void handleDownloadDesktopZip('rust');
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {downloadingTarget === 'rust'
                        ? 'Preparing ZIP...'
                        : `Download Rust Source (${rustMeta.label})`}
                    </span>
                  </button>
                </div>

                <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  {rustMeta.steps.map((step, idx) => (
                    <li
                      key={step}
                      className="p-3 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)] leading-relaxed"
                    >
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[var(--rn-accent)]/15 text-[var(--rn-accent)] font-mono font-semibold text-[11px] mr-1.5 mb-1">
                        {idx + 1}
                      </span>
                      <span className="block">{step}</span>
                    </li>
                  ))}
                </ol>

                {/* Zero-compile Instant Launcher alternative bar */}
                <div className="pt-3 border-t border-[var(--rn-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-[11px] text-[var(--rn-text-muted)] leading-relaxed">
                    <span className="font-medium text-[var(--rn-text-primary)]">
                      Need to run right now without installing Rust?
                    </span>{' '}
                    Grab the instant zero-build {instantMeta.label} GUI launcher ({instantMeta.launcherName}).
                  </div>
                  <button
                    type="button"
                    data-testid="download-ready-desktop-btn"
                    disabled={downloadingTarget !== null}
                    onClick={() => {
                      setEngine('ready');
                      void handleDownloadDesktopZip('ready');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-surface)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] shrink-0 disabled:opacity-60"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[var(--rn-accent)]" />
                    <span>
                      {downloadingTarget === 'ready' ? 'Preparing...' : 'Instant Zero-Build Launcher'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Server URL (pre-filled, editable) */}
          <div className="p-4 rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] space-y-2">
            <label
              htmlFor="desktop-server-url"
              className="block text-xs font-medium text-[var(--rn-text-secondary)]"
            >
              Server Address Baked Into the {isAndroidTab ? 'Android App' : 'App'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="desktop-server-url"
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://chat.yourdomain.com or http://192.168.1.50:30008"
                className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]"
              />
              <button
                type="button"
                onClick={() => setAppliedUrl(serverUrl.trim())}
                className="px-3.5 py-2 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-xs font-medium text-[var(--rn-text-primary)] shrink-0"
              >
                Update URL
              </button>
            </div>
            {defaultTunnelUrl && defaultTunnelUrl !== serverUrl && (
              <button
                type="button"
                onClick={() => {
                  setServerUrl(defaultTunnelUrl);
                  setAppliedUrl(defaultTunnelUrl);
                }}
                className="text-[11px] text-[var(--rn-accent)] hover:underline"
              >
                Use Cloudflare Tunnel URL ({defaultTunnelUrl})
              </button>
            )}
          </div>

          {/* Collapsible Advanced / File Preview */}
          <div className="rounded-xl bg-[var(--rn-bg-main)] border border-[var(--rn-border)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-medium text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] hover:bg-[var(--rn-hover)]/40 transition-colors"
            >
              <span className="flex items-center gap-2">
                <FileCode2 className="w-3.5 h-3.5 text-[var(--rn-text-muted)]" />
                <span>
                  {isAndroidTab
                    ? 'Inspect Android Kotlin & Gradle Source Files'
                    : 'Inspect Rust Source Files, Tauri v2 & Electron Bundles'}
                </span>
              </span>
              {showAdvanced ? (
                <ChevronDown className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[var(--rn-text-muted)] shrink-0" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-[var(--rn-border)] p-4 space-y-4">
                {!isAndroidTab && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'rust', label: 'Pure Rust (wry/tao)', icon: Cpu },
                          { id: 'ready', label: `Instant (${instantMeta.label})`, icon: FolderOpen },
                          { id: 'tauri', label: 'Tauri v2', icon: Laptop },
                          { id: 'electron', label: 'Electron', icon: Monitor },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setEngine(opt.id)}
                            aria-pressed={engine === opt.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                              engine === opt.id
                                ? 'border-[var(--rn-accent)] bg-[var(--rn-accent)]/15 text-[var(--rn-text-primary)]'
                                : 'border-[var(--rn-border)] bg-[var(--rn-bg-surface)] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {(engine === 'tauri' || engine === 'electron') && (
                      <button
                        type="button"
                        disabled={downloadingTarget !== null}
                        onClick={() => void handleDownloadDesktopZip(engine)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rn-bg-elevated)] hover:bg-[var(--rn-hover)] border border-[var(--rn-border)] text-[11px] font-medium text-[var(--rn-text-primary)] disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download {engine === 'tauri' ? 'Tauri' : 'Electron'} (.zip)</span>
                      </button>
                    )}
                  </div>
                )}

                {/* File Preview Tabs */}
                <div className="rounded-lg border border-[var(--rn-border)] overflow-hidden bg-[var(--rn-bg-rail)]">
                  <div className="px-3 pt-2 border-b border-[var(--rn-border)] flex items-center justify-between gap-2 bg-[var(--rn-bg-surface)]">
                    <div className="flex items-center gap-1 overflow-x-auto">
                      {currentFiles.map((file) => {
                        const selected = file.path === activeFile?.path;
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => setActiveFilePath(file.path)}
                            className={`px-2.5 py-1.5 text-[11px] font-mono border-b-2 whitespace-nowrap transition-colors ${
                              selected
                                ? 'border-[var(--rn-accent)] text-[var(--rn-text-primary)] font-medium'
                                : 'border-transparent text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]'
                            }`}
                          >
                            {file.path}
                          </button>
                        );
                      })}
                    </div>
                    {activeFile && !activeFile.isBinary && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText('file-preview', activeFile.content)}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--rn-text-secondary)] hover:text-[var(--rn-text-primary)] pb-1.5 shrink-0"
                      >
                        {copiedId === 'file-preview' ? (
                          <>
                            <Check className="w-3 h-3 text-[#16A34A]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <pre
                    data-testid="desktop-file-preview"
                    className="p-3 text-[11px] font-mono text-[var(--rn-text-secondary)] max-h-48 overflow-auto leading-relaxed whitespace-pre"
                  >
                    {loading
                      ? 'Preparing preview...'
                      : activeFile?.content || 'No preview available.'}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
