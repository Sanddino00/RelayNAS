export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) {
    fn();
  }
}

export function initPwaInstallSupport(): void {
  if (typeof window === 'undefined') return;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isStandalone) {
    installed = true;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    emit();
  });

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Optional on self-signed LAN certificates; ready-to-run download handles those cleanly
    });
  }
}

export function getPwaInstallState(): { canInstall: boolean; isInstalled: boolean } {
  return {
    canInstall: deferredPrompt !== null,
    isInstalled: installed,
  };
}

export function subscribePwaInstallState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  emit();
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    installed = true;
    emit();
  }
  return choice.outcome;
}

export function detectClientOs(): 'windows' | 'macos' | 'linux' {
  if (typeof navigator === 'undefined') return 'windows';
  const raw = `${navigator.userAgent || ''} ${navigator.platform || ''}`.toLowerCase();
  if (raw.includes('mac')) return 'macos';
  if (raw.includes('linux') && !raw.includes('android')) return 'linux';
  return 'windows';
}
