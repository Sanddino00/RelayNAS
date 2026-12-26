import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GITHUB_REPO,
  compareSemver,
  extractSemverFromTag,
  getGhcrImageForRepo,
  isAllowedGithubDownloadUrl,
  normalizeGithubRepo,
  parseSha256Sums,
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
      'https://github.com/Sanddino00/RelayNAS/releases/download/desktop-v2.4.0/RelayNAS-Windows-x64.exe'
    ),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset-2e65be/123'),
    true
  );
  assert.equal(
    isAllowedGithubDownloadUrl('https://release-assets.githubusercontent.com/asset/123'),
    true
  );

  // Blocked schemes, private hosts, credential injection, and non-GitHub hosts
  assert.equal(isAllowedGithubDownloadUrl('http://github.com/Sanddino00/RelayNAS/releases/download/v1/a.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://user:pass@github.com/Sanddino00/RelayNAS'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://127.0.0.1/RelayNAS.exe'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isAllowedGithubDownloadUrl('https://evil-github.com/RelayNAS.exe'), false);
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

  const assets = [
    { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/a', size: 200 },
    { name: 'RelayNAS-Windows-x64.exe', browser_download_url: 'https://github.com/win', size: 4_200_000 },
    { name: 'RelayNAS-macOS', browser_download_url: 'https://github.com/mac', size: 4_100_000 },
    { name: 'RelayNAS-Linux-x64', browser_download_url: 'https://github.com/lin', size: 4_000_000 },
  ];
  assert.equal(selectReleaseAssetForPlatform(assets, 'windows')?.name, 'RelayNAS-Windows-x64.exe');
  assert.equal(selectReleaseAssetForPlatform(assets, 'macos')?.name, 'RelayNAS-macOS');
  assert.equal(selectReleaseAssetForPlatform(assets, 'linux')?.name, 'RelayNAS-Linux-x64');
});

test('desktopBridge parses update_status native events and serializes updater actions', () => {
  const parsed = parseNativeDesktopEvent({
    type: 'update_status',
    state: 'available',
    message: 'RelayNAS Desktop v2.5.0 is ready to install.',
    version: '2.5.0',
    releaseUrl: 'https://github.com/Sanddino00/RelayNAS/releases',
  });
  assert.deepEqual(parsed, {
    type: 'update_status',
    state: 'available',
    message: 'RelayNAS Desktop v2.5.0 is ready to install.',
    version: '2.5.0',
    releaseUrl: 'https://github.com/Sanddino00/RelayNAS/releases',
  });
  assert.equal(parseNativeDesktopEvent({ type: 'update_status', state: 'bogus' }), null);
  assert.equal(serializeRustHostAction('check_for_updates'), 'check_for_updates');
  assert.equal(serializeRustHostAction('install_update'), 'install_update');
});
