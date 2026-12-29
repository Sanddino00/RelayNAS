import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GITHUB_REPO,
  compareSemver,
  extractSemverFromTag,
  fetchVerifiedGithubReleaseResponse,
  getGhcrImageForRepo,
  isAllowedGithubDownloadUrl,
  normalizeGithubRepo,
  parseSha256Sums,
  selectAndroidReleaseAsset,
  selectLatestReleaseWithAsset,
  selectReleaseAssetForPlatform,
} from './updates';
import { parseNativeDesktopEvent, serializeRustHostAction } from '../shared/desktopBridge';

test('normalizeGithubRepo accepts owner/repo and full GitHub URLs and rejects SSRF/invalid inputs', () => {
  assert.equal(normalizeGithubRepo('Sanddino00/RelayNAS'), 'Sanddino00/RelayNAS');
  assert.equal(normalizeGithubRepo('https://github.com/Sanddino00/RelayNAS'), 'Sanddino00/RelayNAS');
  assert.equal(normalizeGithubRepo('https://github.com/Sanddino00/RelayNAS.git/'), 'Sanddino00/RelayNAS');
  assert.equal(normalizeGithubRepo(''), DEFAULT_GITHUB_REPO);

  assert.equal(getGhcrImageForRepo('Sanddino00/RelayNAS'), 'ghcr.io/sanddino00/relaynas:latest');

  assert.throws(() => normalizeGithubRepo('https://evil.example.com/Sanddino00/RelayNAS'));
  assert.throws(() => normalizeGithubRepo('http://127.0.0.1/owner/repo'));
  assert.throws(() => normalizeGithubRepo('../etc/passwd'));
  assert.throws(() => normalizeGithubRepo('onlyonepart'));
  assert.throws(() => normalizeGithubRepo('a/b/c'));
});

test('isAllowedGithubDownloadUrl strictly allows only HTTPS official GitHub release hosts', () => {
  assert.equal(
    isAllowedGithubDownloadUrl(
      'https://github.com/Sanddino00/RelayNAS/releases/download/desktop-v2.5.1/RelayNAS-Windows-x64.exe'
    ),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://api.github.com/repos/Sanddino00/RelayNAS/releases/assets/12345'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset-2e65be/123'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://objects-origin.githubusercontent.com/github-production-release-asset-2e65be/123'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://release-assets.githubusercontent.com/asset/123'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://releaseassetproduction.blob.core.windows.net/github-production-release-asset-2e65be/123'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://github-production-release-asset-2e65be.s3.amazonaws.com/123/456'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://github-production-release-asset-2e65be.s3.us-east-1.amazonaws.com/123/456'),
    true
  );

  // Blocked schemes, private hosts, credential injection, arbitrary cloud buckets, and spoofed hosts
  assert.equal(isAllowedGithubDownloadUrl('http://github.com/Sanddino00/RelayNAS/releases/download/v1/a.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://user:pass@github.com/Sanddino00/RelayNAS'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://127.0.0.1/RelayNAS.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://evil-github.com/RelayNAS.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://evil.githubusercontent.com.attacker.com/RelayNAS.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://attacker.blob.core.windows.net/RelayNAS.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://attacker-bucket.s3.amazonaws.com/RelayNAS.exe'), false);
});

test('fetchVerifiedGithubReleaseResponse validates redirect hops, strips tokens across CDNs, retries transient 5xx, and blocks SSRF redirects', async () => {
  const seenCalls: Array<{ url: string; auth: string | null }> = [];
  const fakeRedirectFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    seenCalls.push({ url, auth: headers.Authorization || null });
    if (url.startsWith('https://api.github.com/')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://release-assets.githubusercontent.com/github-production-release-asset-1/bin?sig=abc' },
      });
    }
    if (url.startsWith('https://release-assets.githubusercontent.com/')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://releaseassetproduction.blob.core.windows.net/github-production-release-asset-1/bin?sig=def' },
      });
    }
    return new Response(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    });
  };

  const okRes = await fetchVerifiedGithubReleaseResponse({
    browserDownloadUrl: 'https://github.com/Sanddino00/RelayNAS/releases/download/desktop-v2.5.1/RelayNAS-Windows-x64.exe',
    apiAssetUrl: 'https://api.github.com/repos/Sanddino00/RelayNAS/releases/assets/999',
    userAgent: 'RelayNAS-Test/1.0',
    githubToken: 'ghp_secret_test_token',
    fetchImpl: fakeRedirectFetch,
  });

  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, 200);
  assert.equal(seenCalls.length, 3);
  assert.equal(seenCalls[0].auth, 'Bearer ghp_secret_test_token');
  assert.equal(seenCalls[1].auth, null);
  assert.equal(seenCalls[2].auth, null);

  // Transient 502 on first attempt succeeds on retry
  let retryCalls = 0;
  const flakyFetch: typeof fetch = async () => {
    retryCalls += 1;
    if (retryCalls === 1) {
      return new Response('Bad Gateway', { status: 502 });
    }
    return new Response('binary-ok', { status: 200 });
  };
  const retryRes = await fetchVerifiedGithubReleaseResponse({
    browserDownloadUrl: 'https://github.com/Sanddino00/RelayNAS/releases/download/desktop-v2.5.1/RelayNAS-Windows-x64.exe',
    userAgent: 'RelayNAS-Test/1.0',
    fetchImpl: flakyFetch,
  });
  assert.equal(retryRes.ok, true);
  assert.equal(retryCalls, 2);

  // Redirect to internal metadata IP is blocked immediately
  const ssrfFetch: typeof fetch = async () =>
    new Response(null, {
      status: 302,
      headers: { location: 'https://169.254.169.254/latest/meta-data' },
    });
  const blockedRes = await fetchVerifiedGithubReleaseResponse({
    browserDownloadUrl: 'https://github.com/Sanddino00/RelayNAS/releases/download/desktop-v2.5.1/RelayNAS-Windows-x64.exe',
    userAgent: 'RelayNAS-Test/1.0',
    fetchImpl: ssrfFetch,
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.blockedHost, '169.254.169.254');
  assert.match(blockedRes.error || '', /Blocked redirect to non-GitHub host/);
});

test('compareSemver and extractSemverFromTag order desktop release versions accurately', () => {
  assert.equal(extractSemverFromTag('desktop-v2.4.0'), '2.4.0');
  assert.equal(extractSemverFromTag('v2.10.1'), '2.10.1');

  assert.equal(compareSemver('2.4.0', '2.3.0'), 1);
  assert.equal(compareSemver('desktop-v2.10.0', '2.4.9'), 1);
  assert.equal(compareSemver('2.4.0', '2.4.0'), 0);
  assert.equal(compareSemver('2.3.0', '2.4.0'), -1);
});

test('parseSha256Sums and selectReleaseAssetForPlatform parse CI release artifacts accurately', () => {
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const parsed = parseSha256Sums(
    `${hashA}  RelayNAS-Windows-x64.exe\n${hashB} *RelayNAS-Linux-x64\ninvalid-line\n`
  );
  assert.equal(parsed['RelayNAS-Windows-x64.exe'], hashA);
  assert.equal(parsed['RelayNAS-Linux-x64'], hashB);

  assert.equal(extractSemverFromTag('android-v2.5.4'), '2.5.4');
  assert.equal(compareSemver('android-v2.6.0', '2.5.4'), 1);

  const assets = [
    { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/a', size: 200 },
    { name: 'RelayNAS-Windows-x64.exe', browser_download_url: 'https://github.com/win', size: 4_200_000 },
    { name: 'RelayNAS-macOS', browser_download_url: 'https://github.com/mac', size: 4_100_000 },
    { name: 'RelayNAS-Linux-x64', browser_download_url: 'https://github.com/lin', size: 4_000_000 },
    { name: 'RelayNAS-Android.apk', browser_download_url: 'https://github.com/apk', size: 5_100_000 },
  ];
  assert.equal(selectReleaseAssetForPlatform(assets, 'windows')?.name, 'RelayNAS-Windows-x64.exe');
  assert.equal(selectReleaseAssetForPlatform(assets, 'macos')?.name, 'RelayNAS-macOS');
  assert.equal(selectReleaseAssetForPlatform(assets, 'linux')?.name, 'RelayNAS-Linux-x64');
  assert.equal(selectAndroidReleaseAsset(assets)?.name, 'RelayNAS-Android.apk');
  assert.equal(
    selectAndroidReleaseAsset([
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/s', size: 120 },
      { name: 'custom-release.apk', browser_download_url: 'https://github.com/c', size: 3_000_000 },
    ])?.name,
    'custom-release.apk'
  );

  const releases = [
    {
      tag_name: 'desktop-v2.5.4',
      html_url: 'https://github.com/Sanddino00/RelayNAS/releases/tag/desktop-v2.5.4',
      published_at: '2026-12-29T16:50:00Z',
      assets: [{ name: 'RelayNAS-Windows-x64.exe', browser_download_url: 'https://github.com/w4', size: 4_000_000 }],
    },
    {
      tag_name: 'android-v2.5.4',
      html_url: 'https://github.com/Sanddino00/RelayNAS/releases/tag/android-v2.5.4',
      published_at: '2026-12-29T17:27:00Z',
      assets: [{ name: 'RelayNAS-Android.apk', browser_download_url: 'https://github.com/a4', size: 2_200_000 }],
    },
    {
      tag_name: 'v2.5.5',
      html_url: 'https://github.com/Sanddino00/RelayNAS/releases/tag/v2.5.5',
      published_at: '2026-12-29T17:35:00Z',
      assets: [
        { name: 'RelayNAS-Windows-x64.exe', browser_download_url: 'https://github.com/w5', size: 4_100_000 },
        { name: 'RelayNAS-Android.apk', browser_download_url: 'https://github.com/a5', size: 2_300_000 },
      ],
    },
  ];
  assert.equal(
    selectLatestReleaseWithAsset(releases, (a) => Boolean(selectReleaseAssetForPlatform(a, 'windows')))?.tag_name,
    'v2.5.5'
  );
  assert.equal(
    selectLatestReleaseWithAsset(releases, (a) => Boolean(selectAndroidReleaseAsset(a)))?.tag_name,
    'v2.5.5'
  );
});

test('desktopBridge parses update_status native events and serializes updater actions', () => {
  const parsed = parseNativeDesktopEvent({
    type: 'update_status',
    state: 'available',
    message: 'RelayNAS Desktop v2.5.1 is ready to install.',
    version: '2.5.1',
    releaseUrl: 'https://github.com/Sanddino00/RelayNAS/releases',
  });
  assert.deepEqual(parsed, {
    type: 'update_status',
    state: 'available',
    message: 'RelayNAS Desktop v2.5.1 is ready to install.',
    version: '2.5.1',
    releaseUrl: 'https://github.com/Sanddino00/RelayNAS/releases',
  });
  assert.equal(parseNativeDesktopEvent({ type: 'update_status', state: 'bogus' }), null);
  assert.equal(serializeRustHostAction('check_for_updates'), 'check_for_updates');
  assert.equal(serializeRustHostAction('install_update'), 'install_update');
});
