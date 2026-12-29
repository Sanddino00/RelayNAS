import { useEffect, useState } from 'react';
import { ArrowDownToLine, CheckCircle2, RefreshCw, X, AlertTriangle } from 'lucide-react';
import type { DesktopUpdateState } from '../shared/desktopBridge';
import {
  getRustDesktopHostInfo,
  subscribeNativeDesktopEvents,
  triggerRustUpdateInstall,
} from '../client/desktopBridge';

interface BannerState {
  state: DesktopUpdateState;
  message: string;
  version?: string | null;
  releaseUrl?: string | null;
}

export function DesktopUpdateBanner() {
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const hostInfo = getRustDesktopHostInfo();
    if (!hostInfo) return;

    const unsubscribe = subscribeNativeDesktopEvents((ev) => {
      if (ev.type === 'update_status') {
        setDismissed(false);
        setBanner({
          state: ev.state,
          message: ev.message,
          version: ev.version,
          releaseUrl: ev.releaseUrl,
        });
      }
    });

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

    return unsubscribe;
  }, []);

  if (!banner || dismissed) return null;
  if (banner.state === 'checking') return null;

  const hostInfo = getRustDesktopHostInfo();
  const canSelfUpdate = Boolean(hostInfo?.autoUpdate);
  const isBusy = banner.state === 'downloading' || banner.state === 'restarting';
  const isError = banner.state === 'error';
  const isUpToDate = banner.state === 'up_to_date';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const detectedPlatform = ua.includes('mac') ? 'macos' : ua.includes('linux') ? 'linux' : 'windows';
  const manualDownloadHref = `/api/desktop/download-release?platform=${detectedPlatform}`;
  const safeExternalReleaseUrl =
    banner.releaseUrl && /^https:\/\/github\.com\//i.test(banner.releaseUrl)
      ? banner.releaseUrl
      : null;

  return (
    <div
      role="status"
      data-testid="desktop-update-banner"
      className={`fixed bottom-4 right-4 z-[70] max-w-sm rounded-xl border shadow-2xl px-4 py-3 text-xs flex items-start gap-3 ${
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
                onClick={() => triggerRustUpdateInstall()}
                className="px-3 py-1.5 rounded-lg bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white font-semibold text-[11px]"
              >
                Update &amp; Restart Now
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
                onClick={() => triggerRustUpdateInstall()}
                className="px-2.5 py-1 rounded-lg bg-[#DC2626]/25 hover:bg-[#DC2626]/35 border border-[#DC2626]/40 text-[#FECACA] font-semibold text-[11px]"
              >
                Retry Update
              </button>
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
          aria-label="Dismiss desktop update notice"
          className="p-1 rounded-md text-[var(--rn-text-muted)] hover:text-[var(--rn-text-primary)] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
