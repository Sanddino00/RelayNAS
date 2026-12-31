import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_APP_VERSION,
  ANDROID_PACKAGE_ID,
  ANDROID_VERSION_CODE,
  generateAndroidArchiveEntries,
  generateAndroidBundleFiles,
  getAndroidZipFilename,
  semverToAndroidVersionCode,
} from './androidTemplates';

test('semverToAndroidVersionCode converts semver to monotonic Android integer codes', () => {
  assert.equal(semverToAndroidVersionCode('2.5.5'), 20505);
  assert.equal(semverToAndroidVersionCode('v3.0.1'), 30001);
  assert.equal(semverToAndroidVersionCode('2.10.12'), 21012);
  assert.equal(ANDROID_VERSION_CODE, semverToAndroidVersionCode(ANDROID_APP_VERSION));
  assert.equal(getAndroidZipFilename(), 'RelayNAS-Android-Project.zip');
});

test('generateAndroidArchiveEntries creates a complete Kotlin/Gradle Android project with baked server URL and icons', () => {
  const entries = generateAndroidArchiveEntries('https://chat.nas.example.com/');
  const byPath = new Map(entries.map((e) => [e.path, e]));

  const mainKt = byPath.get('app/src/main/java/com/relaynas/app/MainActivity.kt')?.data.toString('utf8');
  assert.ok(mainKt, 'MainActivity.kt must exist');
  assert.ok(mainKt.includes('DEFAULT_SERVER_URL = "https://chat.nas.example.com"'));
  assert.ok(mainKt.includes(`APP_VERSION = "${ANDROID_APP_VERSION}"`));
  assert.ok(mainKt.includes('/api/android/update-manifest'));
  assert.ok(mainKt.includes('/api/android/download-release'));
  assert.ok(mainKt.includes('RelayNasAndroidBridge'));
  assert.ok(mainKt.includes('onShowFileChooser'));
  assert.ok(mainKt.includes('onPermissionRequest'));
  assert.ok(mainKt.includes('MessageDigest.getInstance("SHA-256")'));
  assert.ok(mainKt.includes('FileProvider.getUriForFile'));
  assert.ok(mainKt.includes('unknownSourcesLauncher'));
  assert.ok(mainKt.includes('pendingInstallApkFile'));
  assert.ok(mainKt.includes('getLastUpdateEvent'));
  assert.ok(mainKt.includes('openConnectionFollowingRedirects'));
  assert.ok(mainKt.includes('isAllowedGithubApkUrl'));
  assert.ok(mainKt.includes('isValidApkArchive'));
  assert.ok(mainKt.includes('ClipData.newRawUri'));
  assert.ok(mainKt.includes('&force=1'));
  assert.ok(mainKt.includes('Blocked insecure HTTPS-to-HTTP redirect.'));

  const manifest = byPath.get('app/src/main/AndroidManifest.xml')?.data.toString('utf8');
  assert.ok(manifest, 'AndroidManifest.xml must exist');
  assert.ok(manifest.includes('android.permission.INTERNET'));
  assert.ok(manifest.includes('android.permission.RECORD_AUDIO'));
  assert.ok(manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES'));
  assert.ok(manifest.includes('android:usesCleartextTraffic="true"'));
  assert.ok(manifest.includes('androidx.core.content.FileProvider'));
  assert.ok(manifest.includes('android:windowSoftInputMode="adjustResize"'));

  const appGradle = byPath.get('app/build.gradle.kts')?.data.toString('utf8');
  assert.ok(appGradle, 'app/build.gradle.kts must exist');
  assert.ok(appGradle.includes(`applicationId = "${ANDROID_PACKAGE_ID}"`));
  assert.ok(appGradle.includes(`versionName = "${ANDROID_APP_VERSION}"`));
  assert.ok(appGradle.includes(`versionCode = ${ANDROID_VERSION_CODE}`));

  const xxxhdpi = byPath.get('app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')?.data;
  assert.ok(xxxhdpi && xxxhdpi.length > 100, 'mipmap-xxxhdpi icon must be a valid PNG');
  assert.equal(xxxhdpi.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('generateAndroidBundleFiles rejects non-HTTP(S) URLs and marks PNG icons as binary', () => {
  assert.throws(() => generateAndroidBundleFiles('javascript:alert(1)'));
  assert.throws(() => generateAndroidBundleFiles('file:///etc/passwd'));

  const files = generateAndroidBundleFiles('http://192.168.1.50:30008');
  const mainKt = files.find((f) => f.path.endsWith('MainActivity.kt'));
  assert.ok(mainKt && !mainKt.isBinary);
  assert.ok(mainKt.content.includes('http://192.168.1.50:30008'));

  const pngFiles = files.filter((f) => f.path.endsWith('.png'));
  assert.equal(pngFiles.length, 5);
  assert.ok(pngFiles.every((f) => f.isBinary === true));
});

test('MainActivity.kt updater waits for onPageFinished and replays buffered update events', () => {
  const entries = generateAndroidArchiveEntries('https://chat.nas.example.com');
  const mainKt = entries
    .find((e) => e.path.endsWith('MainActivity.kt'))
    ?.data.toString('utf8');
  assert.ok(mainKt);
  const loadFnStart = mainKt.indexOf('private fun loadRelayNasUrl');
  const loadFnEnd = mainKt.indexOf('private fun showSetupScreen', loadFnStart);
  const loadFnBody = mainKt.slice(loadFnStart, loadFnEnd);
  assert.ok(!loadFnBody.includes('checkForUpdatesAsync'), 'loadRelayNasUrl must not race update check before onPageFinished');
  assert.ok(mainKt.includes('window.__RELAYNAS_ANDROID_LAST_EVENT__ = detail;'));
});

