import { UploadCloud, X, CheckCircle2 } from 'lucide-react';
import { describeUploadPhase, type UploadProgressInfo } from '../shared/clipboardFiles';
import { formatBytesClient } from '../client/api';

interface UploadProgressBarProps {
  progress: UploadProgressInfo;
  onCancel?: () => void;
  className?: string;
}

export function UploadProgressBar({ progress, onCancel, className = '' }: UploadProgressBarProps) {
  const isReusedOrDone = progress.phase === 'reused' || progress.phase === 'done';
  const label = describeUploadPhase(progress);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="upload-progress-bar"
      className={`p-2.5 rounded-lg bg-[var(--rn-bg-surface)] border border-[var(--rn-border)] space-y-1.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {isReusedOrDone ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
          ) : (
            <UploadCloud className="w-3.5 h-3.5 text-[var(--rn-accent)] shrink-0 animate-pulse" />
          )}
          <span className="truncate font-medium text-[var(--rn-text-primary)]">{label}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono tabular-nums text-[var(--rn-text-muted)]">
            {progress.totalBytes > 0
              ? `${formatBytesClient(Math.min(progress.loadedBytes, progress.totalBytes))} / ${formatBytesClient(progress.totalBytes)}`
              : `${progress.percent}%`}
          </span>
          {onCancel && !isReusedOrDone && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel attachment upload"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--rn-bg-main)] border border-[var(--rn-border)] text-[11px] text-[var(--rn-text-secondary)] hover:text-[#EF4444] hover:border-[#DC2626]/40 transition-colors"
            >
              <X className="w-3 h-3" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      <div className="h-1.5 w-full rounded-full bg-[var(--rn-bg-main)] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-150 ${
            isReusedOrDone ? 'bg-[#16A34A]' : 'bg-[var(--rn-accent)]'
          }`}
          style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
        />
      </div>
    </div>
  );
}
