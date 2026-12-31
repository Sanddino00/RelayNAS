import { useEffect, useState } from 'react';
import { ArrowDownToLine, CheckCircle2, RefreshCw, X, AlertTriangle } from 'lucide-react';
import type { DesktopUpdateState } from '../shared/desktopBridge';
import {
  getRustDesktopHostInfo,
  subscribeNativeDesktopEvents,
  triggerRustUpdateInstall,
} from '../client/desktopBridge';
import {
  getAndroidHostInfo,
  getLastAndroidUpdateEvent,
  subscribeAndroidNativeEvents,
  triggerAndroidUpdateInstall,
} from '../client/pwaInstall';

interface BannerState {
  host: 'desktop' | 'android';
  state: DesktopUpdateState;
  message: string;
  version?: string | null;
  releaseUrl?: string | null;
}

export function DesktopUpdateBanner() {
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const cleanups: Array<() => void> = [];

    const androidHost = getAndroidHostInfo();
    if (androidHost) {
      let receivedNativeEvent = false;
      const buffered = getLastAndroidUpdateEvent();
      if (buffered && buffered.state !== 'checking' && buffered.state !== 'up_to_date') {
        receivedNativeEvent = true;
        setDismissed(false);
        setBanner({
          host: 'android',
          state: buffered.state,
          message: buffered.message,
          version: buffered.version,
          releaseUrl: buffered.releaseUrl,
        });
      }

      cleanups.push(
        subscribeAndroidNativeEvents((ev) => {
          if (ev.type === 'update_status') {
            receivedNativeEvent = true;
            setDismissed(false);
            setBanner({
              host: 'android',
              state: ev.state,
              message: ev.message,
              version: ev.version,
              releaseUrl: ev.releaseUrl,
            });
          }
        })
      );

      // Fallback manifest check so already-installed APKs (e.g. v2.5.4–v2.5.6) whose native
      // startup check raced ahead of WebView hydration still show the update banner immediately.
      let cancelled = false;
      cleanups.push(() => {
        cancelled = true;
      });
      fetch(
        `/api/android/update-manifest?currentVersion=${encodeURIComponent(androidHost.version)}`
      )
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              updateAvailable?: boolean;
              hasPrebuiltApk?: boolean;
              latestVersion?: string;
              releaseUrl?: string;
            } | null
          ) => {
            if (cancelled || receivedNativeEvent) return;
            if (data?.updateAvailable && data.hasPrebuiltApk && data.latestVersion) {
              setDismissed(false);
              setBanner({
                host: 'android',
                state: 'available',
                message: `RelayNAS Android v${data.latestVersion} is ready to install.`,
                version: data.latestVersion,
                releaseUrl: data.releaseUrl || null,
              });
            }
          }
        )
        .catch(() => {
          // ignore network errors during background update check
        });
    }

    const hostInfo = getRustDesktopHostInfo();
    if (hostInfo) {
      cleanups.push(
        subscribeNativeDesktopEvents((ev) => {
          if (ev.type === 'update_status') {
            setDismissed(false);
            setBanner({
              host: 'desktop',
              state: ev.state,
              message: ev.message,
              version: ev.version,
              releaseUrl: ev.releaseUrl,
            });
          }
        })
      );

      // For older RelayNAS.exe builds (v2.3 and earlier without native autoUpdate),
      // still check the server manifest once so users see when a pre-built v2.4+ update is ready.
      if (!hostInfo.autoUpdate) {
        const ua = navigator.userAgent.toLowerCase();
        const platform = ua.includes('mac') ? 'macos' : ua.includes('linux') ? 'linux' : 'windows';
        fetch(
          `/api/desktop/update-manifest?platform=${platform}&currentVersion=${encodeURIComponent(hostInfo.version)}`
        )
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (
              data: {
                updateAvailable?: boolean;
                hasPrebuiltBinary?: boolean;
                latestVersion?: string;
                releaseUrl?: string;
              } | null
            ) => {
              if (data?.updateAvailable && data.hasPrebuiltBinary && data.latestVersion) {
                setBanner({
                  host: 'desktop',
                  state: 'available',
                  message: `RelayNAS Desktop v${data.latestVersion} is available (with built-in auto-updates).`,
                  version: data.latestVersion,
                  releaseUrl: data.releaseUrl || null,
                });
              }
            }
          )
          .catch(() => {
            // ignore network errors during background update check
          });
      }
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, []);

  // Safety recovery: older Android APK builds did not clear the "downloading" state after
  // opening Android's Unknown Sources settings or Package Installer sheet. Recover automatically
  // so the user is never left stuck with a non-dismissible spinner.
  useEffect(() => {
    if (!banner || banner.host !== 'android' || banner.state !== 'downloading') return;
    const timer = window.setTimeout(() => {
      setBanner((prev) => {
        if (!prev || prev.host !== 'android' || prev.state !== 'downloading') return prev;
        return {
          ...prev,
          state: 'available',
          message:
            'If the Android installer did not open or reported a package conflict, allow installing from RelayNAS in Settings or download the APK directly.',
        };
      });
    }, 25_000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  if (!banner || dismissed) return null;
  if (banner.state === 'checking') return null;

  const isAndroid = banner.host === 'android';
  const hostInfo = getRustDesktopHostInfo();
  const androidHost = getAndroidHostInfo();
  const canSelfUpdate = isAndroid
    ? Boolean(androidHost?.autoUpdate)
    : Boolean(hostInfo?.autoUpdate);
  const isBusy = banner.state === 'downloading' || banner.state === 'restarting';
  const isError = banner.state === 'error';
  const isUpToDate = banner.state === 'up_to_date';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const detectedPlatform = ua.includes('mac') ? 'macos' : ua.includes('linux') ? 'linux' : 'windows';
  const manualDownloadHref = isAndroid
    ? '/api/android/download-release'
    : `/api/desktop/download-release?platform=${detectedPlatform}`;
  const safeExternalReleaseUrl =
    banner.releaseUrl && /^https:\/\/github\.com\//i.test(banner.releaseUrl)
      ? banner.releaseUrl
      : null;

  const handleInstallNow = () => {
    if (isAndroid) {
      triggerAndroidUpdateInstall();
    } else {
      triggerRustUpdateInstall();
    }
  };

  return (
    <div
      role="status"
      data-testid="desktop-update-banner"
      className={`fixed bottom-4 right-4 left-4 sm:left-auto z-[70] sm:max-w-sm rounded-xl border shadow-2xl px-4 py-3 text-xs flex items-start gap-3 ${
        isError
          ? 'bg-[#1F1215] border-[#DC2626]/50 text-[#FCA5A5]'
          : isUpToDate
            ? 'bg-[var(--rn-bg-surface)] border-[#16A34A]/45 text-[var(--rn-text-primary)]'
            : 'bg-[var(--rn-bg-surface)] border-[var(--rn-accent)]/50 text-[var(--rn-text-primary)]'
      }`}
    >
      <div className="mt-0.5 shrink-0">
        {isError ? (
          <AlertTriangle className="w-4 h-4 text-[#F87171]" />
        ) : isUpToDate ? (
          <CheckCircle2 className="w-4 h-4 text-[#4ADE80]" />
        ) : isBusy ? (
          <RefreshCw className="w-4 h-4 text-[var(--rn-accent)] animate-spin" />
        ) : (
          <ArrowDownToLine className="w-4 h-4 text-[var(--rn-accent)]" />
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-2">
        <p className="font-medium leading-snug break-words">{banner.message}</p>
        {banner.state === 'available' && (
          <div className="flex items-center gap-2">
            {canSelfUpdate ? (
              <button
                type="button"
                onClick={handleInstallNow}
                className="px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white font-semibold text-[11px]"
              >
                {isAndroid ? 'Download & Install APK' : 'Update & Restart Now'}
              </button>
            ) : (
              <a
                href={manualDownloadHref}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white font-semibold text-[11px]"
              >
                Download v{banner.version}
              </a>
            )}
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="px-2 py-1.5 rounded-lg text-[11px] text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)]"
            >
              Later
            </button>
          </div>
        )}
        {isError && (
          <div className="flex flex-wrap items-center gap-2">
            {canSelfUpdate && (
              <button
                type="button"
                onClick={handleInstallNow}
                className="px-2.5 py-1 rounded-lg bg-[#DC2626]/25 hover:bg-[#DC2626]/35 border border-[#DC2626]/40 text-[#FECACA] font-semibold text-[11px]"
              >
                Retry Update
              </button>
            )}
            {isAndroid && (
              <a
                href={manualDownloadHref}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[#FECACA] font-medium text-[11px]"
              >
                Download APK
              </a>
            )}
            {safeExternalReleaseUrl && (
              <a
                href={safeExternalReleaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[#FECACA] font-medium text-[11px]"
              >
                Open GitHub Release
              </a>
            )}
          </div>
        )}
      </div>

      {!isBusy && (
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss app update notice"
          className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
