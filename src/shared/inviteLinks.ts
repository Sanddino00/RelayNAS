export interface ResolveInviteBaseUrlOptions {
  browserOrigin?: string | null;
  configuredPublicUrl?: string | null;
}

const VALID_INVITE_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/;

function parseHttpOrigin(raw: string | null | undefined): URL | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isLocalOrLanHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') {
    return true;
  }
  if (host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.internal')) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = Number.parseInt(match172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isPlaceholderHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'yourdomain.com' ||
    host.endsWith('.yourdomain.com') ||
    host === 'example.com' ||
    host.endsWith('.example.com') ||
    host === 'truenas_ip'
  );
}

/**
 * Resolves the canonical origin (scheme + host/subdomain + optional port) used to build
 * shareable server invite URLs.
 *
 * Priority:
 * 1. The active browser subdomain/origin whenever it is a real non-local hostname.
 * 2. The configured public tunnel/subdomain URL (e.g. Cloudflare Tunnel) when accessed over
 *    localhost or a private LAN IP.
 * 3. Fallback to the active browser origin (or configured URL) so LAN-only setups still work.
 */
export function resolveInviteBaseUrl(options: ResolveInviteBaseUrlOptions): string {
  const browserUrl = parseHttpOrigin(options.browserOrigin);
  const configuredUrl = parseHttpOrigin(options.configuredPublicUrl);

  if (browserUrl && !isLocalOrLanHostname(browserUrl.hostname)) {
    return browserUrl.origin;
  }

  if (
    configuredUrl &&
    !isLocalOrLanHostname(configuredUrl.hostname) &&
    !isPlaceholderHostname(configuredUrl.hostname)
  ) {
    return configuredUrl.origin;
  }

  if (browserUrl) {
    return browserUrl.origin;
  }

  if (configuredUrl && !isPlaceholderHostname(configuredUrl.hostname)) {
    return configuredUrl.origin;
  }

  return '';
}

export function normalizeInviteCode(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!VALID_INVITE_CODE_RE.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

/**
 * Builds a full clickable invite link like `https://chat.example.com/invite/8JZAB5E0`.
 * Falls back to `/invite/<CODE>` if no valid origin is available.
 */
export function buildInviteUrl(code: string, baseUrl?: string | null): string {
  const normalizedCode = normalizeInviteCode(code) || code.trim().toUpperCase();
  const safePath = `/invite/${encodeURIComponent(normalizedCode)}`;
  const parsedBase = parseHttpOrigin(baseUrl);
  if (!parsedBase) {
    return safePath;
  }
  return `${parsedBase.origin}${safePath}`;
}

/**
 * Extracts and normalizes an invite code from either a raw code (`8JZAB5E0`, `NAS-HSOE-9992`),
 * a relative invite path (`/invite/8JZAB5E0`), or a full invite URL
 * (`https://chat.yourdomain.com/invite/8JZAB5E0` or `https://chat.yourdomain.com/?invite=8JZAB5E0`).
 */
export function extractInviteCode(input: string | null | undefined): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct raw invite code
  const direct = normalizeInviteCode(trimmed);
  if (direct) return direct;

  // Relative path like /invite/CODE or invite/CODE
  const relMatch = trimmed.match(/^\/?invite\/([^/?#\s]+)/i);
  if (relMatch) {
    try {
      return normalizeInviteCode(decodeURIComponent(relMatch[1]));
    } catch {
      return normalizeInviteCode(relMatch[1]);
    }
  }

  // Full URL (with or without explicit scheme)
  const candidateUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('/invite/') || trimmed.includes('?invite=')
      ? `https://${trimmed}`
      : null;

  if (candidateUrl) {
    try {
      const parsed = new URL(candidateUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const pathMatch = parsed.pathname.match(/^\/invite\/([^/?#\s]+)/i);
        if (pathMatch) {
          return normalizeInviteCode(decodeURIComponent(pathMatch[1]));
        }
        const queryInvite = parsed.searchParams.get('invite');
        if (queryInvite) {
          return normalizeInviteCode(queryInvite);
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts an invite code from `window.location.pathname` and `window.location.search`.
 */
export function extractInviteCodeFromLocation(pathname: string, search = ''): string | null {
  const pathMatch = pathname.match(/^\/invite\/([^/?#\s]+)\/?$/i);
  if (pathMatch) {
    try {
      return normalizeInviteCode(decodeURIComponent(pathMatch[1]));
    } catch {
      return normalizeInviteCode(pathMatch[1]);
    }
  }

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const fromQuery = params.get('invite');
      if (fromQuery) {
        return normalizeInviteCode(fromQuery);
      }
    } catch {
      return null;
    }
  }

  return null;
}
