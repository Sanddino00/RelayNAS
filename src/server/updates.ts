import type { DesktopPlatform } from './desktopTemplates';
import { DESKTOP_SHELL_VERSION } from './desktopTemplates';
import { ANDROID_APP_VERSION } from './androidTemplates';

export const DEFAULT_GITHUB_REPO = 'Sanddino00/RelayNAS';
export const RELAYNAS_SERVER_VERSION = '2.5.0';

const ALLOWED_GITHUB_EXACT_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'codeload.github.com',
  'uploads.github.com',
  'releaseassetproduction.blob.core.windows.net',
]);

const GITHUB_USERCONTENT_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.githubusercontent\.com$/;
const GITHUB_S3_RELEASE_HOST_RE = /^github-production-release-asset-[a-z0-9-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/;

export interface GithubReleaseAsset {
  name: string;
  url?: string;
  browser_download_url: string;
  size: number;
  content_type?: string;
}

export interface GithubReleaseRecord {
  tag_name: string;
  name?: string;
  html_url: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubReleaseAsset[];
}

export interface DesktopUpdateManifest {
  serverVersion: string;
  desktopShellVersion: string;
  githubRepo: string;
  platform: DesktopPlatform;
  currentVersion: string | null;
  latestVersion: string;
  updateAvailable: boolean;
  hasPrebuiltBinary: boolean;
  releaseTag: string | null;
  releaseUrl: string;
  downloadUrl: string | null;
  directGithubUrl: string | null;
  apiAssetUrl?: string | null;
  assetName: string | null;
  fileSize: number | null;
  sha256: string | null;
  publishedAt: string | null;
  checkedAt: number;
  error?: string | null;
}

export interface AndroidUpdateManifest {
  serverVersion: string;
  androidAppVersion: string;
  githubRepo: string;
  currentVersion: string | null;
  latestVersion: string;
  updateAvailable: boolean;
  hasPrebuiltApk: boolean;
  releaseTag: string | null;
  releaseUrl: string;
  downloadUrl: string | null;
  directGithubUrl: string | null;
  apiAssetUrl?: string | null;
  assetName: string | null;
  fileSize: number | null;
  sha256: string | null;
  publishedAt: string | null;
  checkedAt: number;
  error?: string | null;
}

export interface ServerUpdateStatus {
  serverVersion: string;
  buildSha: string;
  buildDate: string | null;
  desktopShellVersion: string;
  githubRepo: string;
  ghcrImage: string;
  autoUpdateWatchtower: boolean;
  latestCommitSha: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  serverUpdateAvailable: boolean;
  latestDesktopRelease: {
    version: string;
    tag: string;
    releaseUrl: string;
    publishedAt: string | null;
    assets: Array<{ platform: DesktopPlatform; name: string; size: number; sha256: string | null }>;
  } | null;
  checkedAt: number;
  error: string | null;
}

/**
 * Validates and normalizes a GitHub repository reference into canonical "owner/repo" form.
 * Accepts "owner/repo" or "https://github.com/owner/repo(.git)". Rejects anything else.
 */
export function normalizeGithubRepo(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('GitHub repository must be in the format owner/repo.');
  }
  let cleaned = raw.trim();
  if (!cleaned) {
    return DEFAULT_GITHUB_REPO;
  }
  if (/^https?:\/\//i.test(cleaned)) {
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      throw new Error('Invalid GitHub repository URL.');
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      throw new Error('Repository URL must point to github.com.');
    }
    cleaned = parsed.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  }
  cleaned = cleaned.replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error('GitHub repository must be in the format owner/repo.');
  }
  const [owner, repo] = parts;
  const segRegex = /^[A-Za-z0-9_.-]{1,100}$/;
  if (!segRegex.test(owner) || !segRegex.test(repo) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    throw new Error('GitHub repository contains invalid characters.');
  }
  return `${owner}/${repo}`;
}

export function getGhcrImageForRepo(repo: string): string {
  const normalized = normalizeGithubRepo(repo);
  return `ghcr.io/${normalized.toLowerCase()}:latest`;
}

/**
 * Strict SSRF guard for GitHub release binary downloads and redirects.
 * Only permits HTTPS URLs hosted on official GitHub release domains and their
 * signed release-asset storage CDNs (*.githubusercontent.com, GitHub Azure/S3 asset buckets).
 */
export function isAllowedGithubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (ALLOWED_GITHUB_EXACT_HOSTS.has(host)) return true;
    if (GITHUB_USERCONTENT_HOST_RE.test(host)) return true;
    if (GITHUB_S3_RELEASE_HOST_RE.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

export interface GithubReleaseDownloadResult {
  ok: boolean;
  response?: globalThis.Response;
  finalUrl?: string;
  status: number;
  error?: string;
  blockedHost?: string;
}

/**
 * Fetches a GitHub Release binary while manually validating every redirect hop against
 * isAllowedGithubDownloadUrl. Only sends GITHUB_TOKEN to api.github.com on hop 0 and
 * strips credentials on every subsequent CDN redirect. Retries once on transient 5xx/network errors.
 */
export async function fetchVerifiedGithubReleaseResponse(opts: {
  browserDownloadUrl: string;
  apiAssetUrl?: string | null;
  userAgent: string;
  githubToken?: string | null;
  fetchImpl?: typeof fetch;
  maxHops?: number;
  timeoutMs?: number;
}): Promise<GithubReleaseDownloadResult> {
  const fetchFn = opts.fetchImpl || fetch;
  const maxHops = opts.maxHops ?? 8;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const cleanToken = opts.githubToken?.trim() || '';

  // Prefer GitHub API asset endpoint ONLY when a token is configured (needed for private repos);
  // never send Authorization: Bearer to github.com web download URLs or signed CDN URLs.
  const startUrls: Array<{ url: string; useToken: boolean }> = [];
  if (cleanToken && opts.apiAssetUrl && isAllowedGithubDownloadUrl(opts.apiAssetUrl)) {
    try {
      if (new URL(opts.apiAssetUrl).hostname.toLowerCase() === 'api.github.com') {
        startUrls.push({ url: opts.apiAssetUrl, useToken: true });
      }
    } catch {
      // ignore invalid apiAssetUrl
    }
  }
  if (isAllowedGithubDownloadUrl(opts.browserDownloadUrl)) {
    startUrls.push({ url: opts.browserDownloadUrl, useToken: false });
  }

  if (startUrls.length === 0) {
    return {
      ok: false,
      status: 502,
      error: 'Release binary URL is not an allowed GitHub HTTPS host.',
    };
  }

  let lastResult: GithubReleaseDownloadResult = {
    ok: false,
    status: 502,
    error: 'Unable to download release binary from GitHub.',
  };

  for (const candidate of startUrls) {
    for (let attemptNum = 0; attemptNum < 2; attemptNum += 1) {
      let currentUrl = candidate.url;
      let hopFailed = false;
      let shouldRetry = false;

      for (let hops = 0; hops < maxHops; hops += 1) {
        if (!isAllowedGithubDownloadUrl(currentUrl)) {
          let blockedHost = 'unknown';
          try {
            blockedHost = new URL(currentUrl).hostname;
          } catch {
            // ignore
          }
          return {
            ok: false,
            status: 502,
            blockedHost,
            error: `Blocked redirect to non-GitHub host (${blockedHost}).`,
          };
        }

        const headers: Record<string, string> = {
          'User-Agent': opts.userAgent,
        };
        if (hops === 0) {
          headers.Accept = 'application/octet-stream';
          if (candidate.useToken && cleanToken) {
            headers.Authorization = `Bearer ${cleanToken}`;
            headers['X-GitHub-Api-Version'] = '2022-11-28';
          }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let resp: globalThis.Response;
        try {
          resp = await fetchFn(currentUrl, {
            headers,
            redirect: 'manual',
            signal: controller.signal,
          });
        } catch (err) {
          clearTimeout(timer);
          const msg = err instanceof Error ? err.message : 'Network error contacting GitHub';
          lastResult = {
            ok: false,
            status: 502,
            error: `Failed to reach GitHub release CDN: ${msg}`,
          };
          hopFailed = true;
          shouldRetry = true;
          break;
        }
        clearTimeout(timer);

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            lastResult = {
              ok: false,
              status: 502,
              error: 'Invalid redirect (missing Location header) from GitHub release asset.',
            };
            hopFailed = true;
            break;
          }
          try {
            currentUrl = new URL(location, currentUrl).toString();
          } catch {
            lastResult = {
              ok: false,
              status: 502,
              error: 'Malformed redirect URL from GitHub release asset.',
            };
            hopFailed = true;
            break;
          }
          continue;
        }

        if (resp.ok && resp.body) {
          return {
            ok: true,
            response: resp,
            finalUrl: currentUrl,
            status: resp.status,
          };
        }

        let host = 'github';
        try {
          host = new URL(currentUrl).hostname;
        } catch {
          // ignore
        }
        lastResult = {
          ok: false,
          status: 502,
          error: `Unable to download release binary from ${host} (HTTP ${resp.status}).`,
        };
        hopFailed = true;
        shouldRetry = resp.status >= 500 || resp.status === 429;
        break;
      }

      if (!hopFailed) {
        lastResult = {
          ok: false,
          status: 502,
          error: 'Too many redirects while downloading release binary from GitHub.',
        };
      }
      if (!shouldRetry) break;
    }
  }

  return lastResult;
}

export function extractSemverFromTag(raw: string): string {
  const cleaned = raw.trim().replace(/^(?:desktop|android)-/i, '').replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : cleaned;
}

/**
 * Compares two semantic version strings (e.g., "2.4.0" vs "2.3.1").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parseParts = (v: string): [number, number, number] => {
    const cleaned = extractSemverFromTag(v);
    const segs = cleaned.split('.').map((p) => Number.parseInt(p, 10));
    return [
      Number.isFinite(segs[0]) ? segs[0] : 0,
      Number.isFinite(segs[1]) ? segs[1] : 0,
      Number.isFinite(segs[2]) ? segs[2] : 0,
    ];
  };
  const pa = parseParts(a);
  const pb = parseParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

/**
 * Parses standard sha256sum output ("<64-hex>  <filename>").
 */
export function parseSha256Sums(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match) {
      map[match[2].trim()] = match[1].toLowerCase();
    }
  }
  return map;
}

export function selectReleaseAssetForPlatform(
  assets: GithubReleaseAsset[],
  platform: DesktopPlatform
): GithubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const preferredNames: Record<DesktopPlatform, string[]> = {
    windows: ['RelayNAS-Windows-x64.exe', 'RelayNAS.exe', 'relaynas-desktop.exe'],
    macos: ['RelayNAS-macOS', 'RelayNAS-macOS-arm64', 'RelayNAS-macOS-x64'],
    linux: ['RelayNAS-Linux-x64', 'RelayNAS-Linux'],
  };
  for (const preferred of preferredNames[platform]) {
    const exact = assets.find((a) => a.name.toLowerCase() === preferred.toLowerCase());
    if (exact) return exact;
  }
  const fallbackMatch = assets.find((a) => {
    const lower = a.name.toLowerCase();
    if (lower.endsWith('.txt') || lower.endsWith('.json') || lower.endsWith('.sha256')) return false;
    if (platform === 'windows') return lower.endsWith('.exe') || lower.includes('windows');
    if (platform === 'macos') return lower.includes('macos') || lower.includes('darwin');
    return lower.includes('linux');
  });
  return fallbackMatch || null;
}

export function selectAndroidReleaseAsset(
  assets: GithubReleaseAsset[]
): GithubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const preferredNames = ['RelayNAS-Android.apk', 'RelayNAS.apk', 'app-release.apk'];
  for (const preferred of preferredNames) {
    const exact = assets.find((a) => a.name.toLowerCase() === preferred.toLowerCase());
    if (exact) return exact;
  }
  const fallbackMatch = assets.find((a) => {
    const lower = a.name.toLowerCase();
    return lower.endsWith('.apk');
  });
  return fallbackMatch || null;
}

/**
 * Picks the highest semantic-version non-draft release containing matching assets
 * (supports both unified "v2.5.5" releases and legacy "desktop-v*" / "android-v*" releases).
 */
export function selectLatestReleaseWithAsset(
  releases: GithubReleaseRecord[],
  matchesAssets: (assets: GithubReleaseAsset[]) => boolean
): GithubReleaseRecord | null {
  const candidates = releases.filter(
    (r) => !r.draft && Array.isArray(r.assets) && r.assets.length > 0 && matchesAssets(r.assets)
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const cmp = compareSemver(b.tag_name, a.tag_name);
    if (cmp !== 0) return cmp;
    const ta = a.published_at ? Date.parse(a.published_at) : 0;
    const tb = b.published_at ? Date.parse(b.published_at) : 0;
    return tb - ta;
  });
  return candidates[0] || null;
}

interface CachedReleaseState {
  repo: string;
  fetchedAt: number;
  release: GithubReleaseRecord | null;
  shaMap: Record<string, string>;
  androidRelease: GithubReleaseRecord | null;
  androidShaMap: Record<string, string>;
  latestCommitSha: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  error: string | null;
}

const RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;
let releaseCache: CachedReleaseState | null = null;

function buildGithubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `RelayNAS-Server/${RELAYNAS_SERVER_VERSION}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const envToken = process.env.GITHUB_TOKEN?.trim();
  if (envToken) {
    headers.Authorization = `Bearer ${envToken}`;
  }
  return headers;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: buildGithubHeaders(),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(
  url: string,
  apiAssetUrl?: string | null,
  timeoutMs = 8000
): Promise<string | null> {
  const result = await fetchVerifiedGithubReleaseResponse({
    browserDownloadUrl: url,
    apiAssetUrl,
    userAgent: `RelayNAS-Server/${RELAYNAS_SERVER_VERSION}`,
    githubToken: process.env.GITHUB_TOKEN,
    timeoutMs,
  });
  if (!result.ok || !result.response) return null;
  try {
    return await result.response.text();
  } catch {
    return null;
  }
}

export async function getCachedGithubRepoState(
  rawRepo: string,
  forceRefresh = false
): Promise<CachedReleaseState> {
  const repo = normalizeGithubRepo(rawRepo);
  const now = Date.now();
  if (
    !forceRefresh &&
    releaseCache &&
    releaseCache.repo === repo &&
    now - releaseCache.fetchedAt < RELEASE_CACHE_TTL_MS
  ) {
    return releaseCache;
  }

  let release: GithubReleaseRecord | null = null;
  let shaMap: Record<string, string> = {};
  let androidRelease: GithubReleaseRecord | null = null;
  let androidShaMap: Record<string, string> = {};
  let latestCommitSha: string | null = null;
  let latestCommitMessage: string | null = null;
  let latestCommitDate: string | null = null;
  let error: string | null = null;

  const loadReleaseShaMap = async (
    targetRelease: GithubReleaseRecord,
    manifestFilename: string
  ): Promise<Record<string, string>> => {
    const map: Record<string, string> = {};
    if (!targetRelease.assets) return map;
    const manifestAsset = targetRelease.assets.find((a) => a.name === manifestFilename);
    const sumsAsset = targetRelease.assets.find((a) => a.name === 'SHA256SUMS.txt');

    if (manifestAsset && isAllowedGithubDownloadUrl(manifestAsset.browser_download_url)) {
      const text = await fetchTextWithTimeout(manifestAsset.browser_download_url, manifestAsset.url);
      if (text) {
        try {
          const parsed = JSON.parse(text) as {
            assets?: Record<string, { name?: string; sha256?: string }>;
          };
          if (parsed.assets) {
            for (const item of Object.values(parsed.assets)) {
              if (item?.name && item?.sha256 && /^[a-fA-F0-9]{64}$/.test(item.sha256)) {
                map[item.name] = item.sha256.toLowerCase();
              }
            }
          }
        } catch {
          // fall back to SHA256SUMS.txt
        }
      }
    }
    if (
      Object.keys(map).length === 0 &&
      sumsAsset &&
      isAllowedGithubDownloadUrl(sumsAsset.browser_download_url)
    ) {
      const sumsText = await fetchTextWithTimeout(sumsAsset.browser_download_url, sumsAsset.url);
      if (sumsText) {
        return parseSha256Sums(sumsText);
      }
    }
    return map;
  };

  try {
    const [releasesRes, commitRes] = await Promise.all([
      fetchJsonWithTimeout<GithubReleaseRecord[]>(
        `https://api.github.com/repos/${repo}/releases?per_page=15`
      ),
      fetchJsonWithTimeout<{
        sha?: string;
        commit?: { message?: string; committer?: { date?: string } };
      }>(`https://api.github.com/repos/${repo}/commits/main`).catch(() => ({
        ok: false,
        status: 0,
        data: null,
      })),
    ]);

    if (releasesRes.ok && Array.isArray(releasesRes.data)) {
      const published = releasesRes.data.filter((r) => !r.draft);
      const hasDesktopAsset = (assets: GithubReleaseAsset[]) =>
        Boolean(
          selectReleaseAssetForPlatform(assets, 'windows') ||
            selectReleaseAssetForPlatform(assets, 'macos') ||
            selectReleaseAssetForPlatform(assets, 'linux')
        );
      const hasAndroidAsset = (assets: GithubReleaseAsset[]) =>
        Boolean(selectAndroidReleaseAsset(assets));

      release =
        selectLatestReleaseWithAsset(published, hasDesktopAsset) ||
        published.find((r) => !/^android-v/i.test(r.tag_name)) ||
        published[0] ||
        null;

      androidRelease =
        selectLatestReleaseWithAsset(published, hasAndroidAsset) ||
        published.find((r) => /^android-v/i.test(r.tag_name)) ||
        release;

      if (release) {
        shaMap = await loadReleaseShaMap(release, 'desktop-manifest.json');
      }
      if (androidRelease) {
        if (release && androidRelease.tag_name === release.tag_name) {
          androidShaMap = shaMap;
          if (Object.keys(androidShaMap).length === 0) {
            androidShaMap = await loadReleaseShaMap(androidRelease, 'android-manifest.json');
          }
        } else {
          androidShaMap = await loadReleaseShaMap(androidRelease, 'android-manifest.json');
        }
      }
    } else if (releasesRes.status === 404) {
      error = null; // Repository exists without releases yet or hasn't been pushed yet
    } else if (releasesRes.status === 403) {
      error = 'GitHub API rate limit reached. Try again in a few minutes.';
    } else {
      error = `Unable to reach GitHub Releases (HTTP ${releasesRes.status}).`;
    }

    if (commitRes.ok && commitRes.data?.sha) {
      latestCommitSha = commitRes.data.sha;
      latestCommitMessage = (commitRes.data.commit?.message || '').split('\n')[0].slice(0, 140) || null;
      latestCommitDate = commitRes.data.commit?.committer?.date || null;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : 'Unable to check GitHub for updates.';
  }

  releaseCache = {
    repo,
    fetchedAt: now,
    release,
    shaMap,
    androidRelease,
    androidShaMap,
    latestCommitSha,
    latestCommitMessage,
    latestCommitDate,
    error,
  };
  return releaseCache;
}

export function clearUpdateCache(): void {
  releaseCache = null;
}

export async function buildDesktopUpdateManifest(
  rawRepo: string,
  platform: DesktopPlatform,
  currentVersion: string | null,
  forceRefresh = false
): Promise<DesktopUpdateManifest> {
  const repo = normalizeGithubRepo(rawRepo);
  const state = await getCachedGithubRepoState(repo, forceRefresh);
  const release = state.release;
  const asset = release?.assets ? selectReleaseAssetForPlatform(release.assets, platform) : null;
  const hasDirectBinary = Boolean(asset && isAllowedGithubDownloadUrl(asset.browser_download_url));
  const releaseVersion = release ? extractSemverFromTag(release.tag_name) : DESKTOP_SHELL_VERSION;
  const latestVersion = hasDirectBinary
    ? releaseVersion
    : compareSemver(releaseVersion, DESKTOP_SHELL_VERSION) >= 0
      ? releaseVersion
      : DESKTOP_SHELL_VERSION;

  const updateAvailable = Boolean(
    currentVersion &&
      hasDirectBinary &&
      compareSemver(releaseVersion, currentVersion) > 0
  );

  return {
    serverVersion: RELAYNAS_SERVER_VERSION,
    desktopShellVersion: DESKTOP_SHELL_VERSION,
    githubRepo: repo,
    platform,
    currentVersion,
    latestVersion,
    updateAvailable,
    hasPrebuiltBinary: hasDirectBinary,
    releaseTag: release?.tag_name || null,
    releaseUrl: release?.html_url || `https://github.com/${repo}/releases`,
    downloadUrl: hasDirectBinary ? `/api/desktop/download-release?platform=${platform}` : null,
    directGithubUrl: hasDirectBinary && asset ? asset.browser_download_url : null,
    apiAssetUrl: hasDirectBinary && asset?.url ? asset.url : null,
    assetName: asset?.name || null,
    fileSize: asset?.size || null,
    sha256: asset ? state.shaMap[asset.name] || null : null,
    publishedAt: release?.published_at || null,
    checkedAt: state.fetchedAt,
    error: state.error,
  };
}

export async function buildAndroidUpdateManifest(
  rawRepo: string,
  currentVersion: string | null,
  forceRefresh = false
): Promise<AndroidUpdateManifest> {
  const repo = normalizeGithubRepo(rawRepo);
  const state = await getCachedGithubRepoState(repo, forceRefresh);
  const release = state.androidRelease;
  const asset = release?.assets ? selectAndroidReleaseAsset(release.assets) : null;
  const hasDirectApk = Boolean(asset && isAllowedGithubDownloadUrl(asset.browser_download_url));
  const releaseVersion = release ? extractSemverFromTag(release.tag_name) : ANDROID_APP_VERSION;
  const latestVersion = hasDirectApk
    ? releaseVersion
    : compareSemver(releaseVersion, ANDROID_APP_VERSION) >= 0
      ? releaseVersion
      : ANDROID_APP_VERSION;

  const updateAvailable = Boolean(
    currentVersion &&
      hasDirectApk &&
      compareSemver(releaseVersion, currentVersion) > 0
  );

  return {
    serverVersion: RELAYNAS_SERVER_VERSION,
    androidAppVersion: ANDROID_APP_VERSION,
    githubRepo: repo,
    currentVersion,
    latestVersion,
    updateAvailable,
    hasPrebuiltApk: hasDirectApk,
    releaseTag: release?.tag_name || null,
    releaseUrl: release?.html_url || `https://github.com/${repo}/releases`,
    downloadUrl: hasDirectApk ? '/api/android/download-release' : null,
    directGithubUrl: hasDirectApk && asset ? asset.browser_download_url : null,
    apiAssetUrl: hasDirectApk && asset?.url ? asset.url : null,
    assetName: asset?.name || null,
    fileSize: asset?.size || null,
    sha256: asset ? state.androidShaMap[asset.name] || null : null,
    publishedAt: release?.published_at || null,
    checkedAt: state.fetchedAt,
    error: state.error,
  };
}

export async function buildServerUpdateStatus(
  rawRepo: string,
  autoUpdateWatchtower: boolean,
  forceRefresh = false
): Promise<ServerUpdateStatus> {
  const repo = normalizeGithubRepo(rawRepo);
  const state = await getCachedGithubRepoState(repo, forceRefresh);
  const buildSha = (process.env.RELAYNAS_BUILD_SHA || 'local').trim();
  const buildDate = process.env.RELAYNAS_BUILD_DATE?.trim() || null;

  const serverUpdateAvailable = Boolean(
    state.latestCommitSha &&
      buildSha &&
      buildSha !== 'local' &&
      !state.latestCommitSha.toLowerCase().startsWith(buildSha.toLowerCase()) &&
      !buildSha.toLowerCase().startsWith(state.latestCommitSha.toLowerCase())
  );

  const releaseAssets: Array<{ platform: DesktopPlatform; name: string; size: number; sha256: string | null }> = [];
  if (state.release?.assets) {
    for (const p of ['windows', 'macos', 'linux'] as const) {
      const a = selectReleaseAssetForPlatform(state.release.assets, p);
      if (a) {
        releaseAssets.push({
          platform: p,
          name: a.name,
          size: a.size,
          sha256: state.shaMap[a.name] || null,
        });
      }
    }
  }

  return {
    serverVersion: RELAYNAS_SERVER_VERSION,
    buildSha,
    buildDate,
    desktopShellVersion: DESKTOP_SHELL_VERSION,
    githubRepo: repo,
    ghcrImage: getGhcrImageForRepo(repo),
    autoUpdateWatchtower,
    latestCommitSha: state.latestCommitSha,
    latestCommitMessage: state.latestCommitMessage,
    latestCommitDate: state.latestCommitDate,
    serverUpdateAvailable,
    latestDesktopRelease: state.release
      ? {
          version: extractSemverFromTag(state.release.tag_name),
          tag: state.release.tag_name,
          releaseUrl: state.release.html_url,
          publishedAt: state.release.published_at || null,
          assets: releaseAssets,
        }
      : null,
    checkedAt: state.fetchedAt,
    error: state.error,
  };
}
