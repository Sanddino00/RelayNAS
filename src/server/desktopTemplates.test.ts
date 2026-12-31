import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRelayNasIconPng, generateRelayNasIco } from './desktopIcon';
import {
  DESKTOP_SHELL_VERSION,
  generateDesktopArchiveEntries,
  generateDesktopBundleFiles,
  getDesktopZipFilename,
  isPrivateLanHttpUrl,
  normalizeDesktopEngine,
  normalizeDesktopPlatform,
  normalizeDesktopServerUrl,
} from './desktopTemplates';

test('normalizeDesktopServerUrl accepts http/https URLs and blocks unsafe schemes or injection chars', () => {
  assert.equal(
    normalizeDesktopServerUrl('https://chat.homelab.local/', 'http://localhost:3000'),
    'https://chat.homelab.local'
  );
  assert.equal(
    normalizeDesktopServerUrl('http://192.168.1.50:30008/relay/', 'http://localhost:3000'),
    'http://192.168.1.50:30008/relay'
  );
  assert.equal(
    normalizeDesktopServerUrl('', 'http://localhost:3000'),
    'http://localhost:3000'
  );

  assert.throws(() => normalizeDesktopServerUrl('javascript:alert(1)', 'http://localhost:3000'));
  assert.throws(() => normalizeDesktopServerUrl('file:///etc/passwd', 'http://localhost:3000'));
  assert.throws(() =>
    normalizeDesktopServerUrl('https://user:pass@chat.homelab.local', 'http://localhost:3000')
  );
  assert.throws(() =>
    normalizeDesktopServerUrl('https://chat.local";rm -rf /', 'http://localhost:3000')
  );
  assert.throws(() =>
    normalizeDesktopServerUrl('http://192.168.1.50:30008&calc.exe', 'http://localhost:3000')
  );
});

test('isPrivateLanHttpUrl enables LAN HTTP crypto only for private/local HTTP hosts', () => {
  assert.equal(isPrivateLanHttpUrl('http://192.168.1.50:30008'), true);
  assert.equal(isPrivateLanHttpUrl('http://10.0.0.15:3000'), true);
  assert.equal(isPrivateLanHttpUrl('http://172.16.4.2:3000'), true);
  assert.equal(isPrivateLanHttpUrl('http://100.88.12.5:3000'), true);
  assert.equal(isPrivateLanHttpUrl('http://truenas.local:30008'), true);
  assert.equal(isPrivateLanHttpUrl('http://localhost:3000'), true);

  // Never true for HTTPS or public internet HTTP
  assert.equal(isPrivateLanHttpUrl('https://192.168.1.50:30008'), false);
  assert.equal(isPrivateLanHttpUrl('https://chat.example.com'), false);
  assert.equal(isPrivateLanHttpUrl('http://example.com'), false);
  assert.equal(isPrivateLanHttpUrl('http://8.8.8.8:3000'), false);
});

test('generateRelayNasIconPng and generateRelayNasIco emit valid binary PNG and ICO headers', () => {
  const png = generateRelayNasIconPng(192);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 192);
  assert.equal(png.readUInt32BE(20), 192);

  const ico = generateRelayNasIco();
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // type = icon
  assert.ok(ico.readUInt16LE(4) >= 2); // multi-resolution ICO frames
  assert.ok(ico.length > 5000);
});

test('generateDesktopArchiveEntries builds pure Rust native GUI apps by default and supports ready-to-run launchers', () => {
  assert.equal(normalizeDesktopEngine('rust'), 'rust');
  assert.equal(normalizeDesktopEngine('unknown'), 'rust');
  assert.equal(normalizeDesktopEngine('ready'), 'ready');
  assert.equal(normalizeDesktopEngine('electron'), 'electron');
  assert.equal(normalizeDesktopEngine('tauri'), 'tauri');

  assert.equal(normalizeDesktopPlatform('windows'), 'windows');
  assert.equal(normalizeDesktopPlatform('macos'), 'macos');
  assert.equal(normalizeDesktopPlatform('linux'), 'linux');

  // Pure Rust native GUI app (Windows) — zero Node.js, minimal RAM & CPU
  assert.equal(getDesktopZipFilename('rust', 'windows'), 'RelayNAS-Rust-Windows.zip');
  const rustWin = generateDesktopArchiveEntries('http://192.168.1.50:30008', 'rust', 'windows');
  const cargo = rustWin.find((e) => e.path === 'Cargo.toml');
  const buildRs = rustWin.find((e) => e.path === 'build.rs');
  const mainRs = rustWin.find((e) => e.path === 'src/main.rs');
  const rustPng = rustWin.find((e) => e.path === 'relaynas.png');
  const rustIco = rustWin.find((e) => e.path === 'relaynas.ico');
  const buildBat = rustWin.find((e) => e.path === 'Build-and-Run.bat');
  const workflow = rustWin.find((e) => e.path === '.github/workflows/build-desktop.yml');
  assert.ok(
    cargo &&
      typeof cargo.data === 'string' &&
      cargo.data.includes('wry') &&
      cargo.data.includes('tray-icon') &&
      cargo.data.includes('device_query') &&
      cargo.data.includes('windows-sys') &&
      cargo.data.includes('Win32_Security') &&
      cargo.data.includes('Win32_System_JobObjects') &&
      cargo.data.includes('winresource') &&
      cargo.data.includes('ureq') &&
      cargo.data.includes('sha2') &&
      cargo.data.includes('lto = true')
  );
  assert.ok(buildRs && typeof buildRs.data === 'string' && buildRs.data.includes('set_icon("relaynas.ico")'));
  const serverCfg = rustWin.find((e) => e.path === 'server-config.json');
  assert.ok(serverCfg && typeof serverCfg.data === 'string' && JSON.parse(serverCfg.data).closeToTray === false);
  assert.ok(
    mainRs &&
      typeof mainRs.data === 'string' &&
      mainRs.data.includes('WebViewBuilder::with_web_context') &&
      mainRs.data.includes('WebContext::new(webview_data_dir())') &&
      mainRs.data.includes('with_window_icon(load_app_icon())') &&
      mainRs.data.includes('TrayIconBuilder') &&
      mainRs.data.includes('DeviceState') &&
      mainRs.data.includes('AtomicBool') &&
      mainRs.data.includes('JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE') &&
      mainRs.data.includes('JOB_OBJECT_LIMIT_BREAKAWAY_OK') &&
      mainRs.data.includes('CREATE_BREAKAWAY_FROM_JOB') &&
      mainRs.data.includes('attach_kill_on_close_job') &&
      mainRs.data.includes('detach_working_dir_from_app') &&
      mainRs.data.includes('tray_icon = None;') &&
      mainRs.data.includes('webview = None;') &&
      mainRs.data.includes('Event::LoopDestroyed') &&
      mainRs.data.includes('std::process::exit(0)') &&
      mainRs.data.includes('MenuEvent::set_event_handler(Option::<fn(MenuEvent)>::None)') &&
      mainRs.data.includes('TrayIconEvent::set_event_handler(Option::<fn(TrayIconEvent)>::None)') &&
      !mainRs.data.includes('set_event_handler(None)') &&
      mainRs.data.includes('close_to_tray: false') &&
      !mainRs.data.includes('default_true') &&
      mainRs.data.includes('ptt_down') &&
      mainRs.data.includes('tray_toggle_mute') &&
      mainRs.data.includes('open_config_dir') &&
      mainRs.data.includes('open_app_dir') &&
      mainRs.data.includes('Open Config Location') &&
      mainRs.data.includes('Open App Directory') &&
      mainRs.data.includes('Check for Updates') &&
      mainRs.data.includes('check_for_updates') &&
      mainRs.data.includes('install_update') &&
      mainRs.data.includes('/api/desktop/update-manifest') &&
      mainRs.data.includes('Sha256::new()') &&
      mainRs.data.includes('launch_swap_and_restart') &&
      mainRs.data.includes('__RELAYNAS_RUST__') &&
      mainRs.data.includes('windows_subsystem = "windows"') &&
      mainRs.data.includes('window_x') &&
      mainRs.data.includes('window_y') &&
      mainRs.data.includes('window_width') &&
      mainRs.data.includes('window_height') &&
      mainRs.data.includes('window_maximized') &&
      mainRs.data.includes('WindowEvent::Resized') &&
      mainRs.data.includes('WindowEvent::Moved') &&
      mainRs.data.includes('capture_window_bounds') &&
      !mainRs.data.includes('\r') &&
      mainRs.data.includes('--relaynas-apply-update') &&
      mainRs.data.includes('fn run_dedicated_update_helper()') &&
      mainRs.data.includes('fn wait_for_parent_process_exit(parent_pid: u32)') &&
      mainRs.data.includes('fn cleanup_leftover_update_files()') &&
      mainRs.data.includes('fn ensure_updater_helper_installed() -> Option<PathBuf>') &&
      mainRs.data.includes('cfg_dir.join("RelayNAS-Updater.exe")') &&
      mainRs.data.includes('DETACHED_PROCESS') &&
      mainRs.data.includes('webview_builder.build_gtk(vbox)?') &&
      mainRs.data.includes('webview_builder.build(&window)?')
  );
  assert.ok(rustPng && Buffer.isBuffer(rustPng.data) && rustPng.data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  assert.ok(rustIco && Buffer.isBuffer(rustIco.data) && rustIco.data.readUInt16LE(2) === 1);
  assert.ok(buildBat && typeof buildBat.data === 'string' && buildBat.data.includes('cargo build --release'));
  assert.ok(buildBat.data.includes('\r\n'), 'Build-and-Run.bat must use Windows CRLF line endings');
  assert.ok(buildBat.data.includes('pushd "%~dp0"'), 'Build-and-Run.bat must switch to script directory');
  assert.ok(buildBat.data.includes('if not exist "Cargo.toml"'), 'Build-and-Run.bat must detect unextracted zip runs');
  assert.ok(buildBat.data.includes('.cargo\\bin'), 'Build-and-Run.bat must check default rustup PATH');
  assert.ok(!/if\s+[^(\r\n]*\(/i.test(buildBat.data), 'Build-and-Run.bat must not use parenthesized if-blocks that break on echo text');
  assert.ok(workflow && typeof workflow.data === 'string' && workflow.data.includes('windows-latest'));

  // Pure Rust native GUI app (macOS + Linux)
  assert.equal(getDesktopZipFilename('rust', 'macos'), 'RelayNAS-Rust-macOS.zip');
  assert.equal(getDesktopZipFilename('rust', 'linux'), 'RelayNAS-Rust-Linux.zip');
  const rustMac = generateDesktopArchiveEntries('https://chat.homelab.local', 'rust', 'macos');
  assert.ok(rustMac.some((e) => e.path === 'Build-and-Run.command' && e.executable === true));
  const rustLinux = generateDesktopArchiveEntries('https://chat.homelab.local', 'rust', 'linux');
  assert.ok(rustLinux.some((e) => e.path === 'build-and-run.sh' && e.executable === true));

  // Instant Zero-Install GUI Launcher (Windows LAN HTTP)
  assert.equal(getDesktopZipFilename('ready', 'windows'), 'RelayNAS-Windows-App.zip');
  const winEntries = generateDesktopArchiveEntries('http://192.168.1.50:30008', 'ready', 'windows');
  const hta = winEntries.find((e) => e.path === 'RelayNAS.hta');
  const vbs = winEntries.find((e) => e.path === 'Start-RelayNAS.vbs');
  const ico = winEntries.find((e) => e.path === 'relaynas.ico');
  const cfg = winEntries.find((e) => e.path === 'server-config.json');
  assert.ok(hta && typeof hta.data === 'string' && hta.data.includes('HTA:APPLICATION'));
  assert.ok(vbs && typeof vbs.data === 'string' && vbs.data.includes('msedge.exe'));
  assert.ok(ico && Buffer.isBuffer(ico.data) && ico.data.readUInt16LE(2) === 1);
  assert.ok(cfg && typeof cfg.data === 'string');
  assert.equal(JSON.parse(cfg.data).allowLanHttpCrypto, true);

  // macOS ready-to-run .app bundle (HTTPS)
  assert.equal(getDesktopZipFilename('ready', 'macos'), 'RelayNAS-macOS-App.zip');
  const macEntries = generateDesktopArchiveEntries('https://chat.homelab.local', 'ready', 'macos');
  const macBin = macEntries.find((e) => e.path === 'RelayNAS.app/Contents/MacOS/RelayNAS');
  const macPlist = macEntries.find((e) => e.path === 'RelayNAS.app/Contents/Info.plist');
  assert.ok(macBin && macBin.executable === true);
  assert.ok(macPlist && typeof macPlist.data === 'string' && macPlist.data.includes('CFBundleExecutable'));

  // Linux ready-to-run .desktop bundle
  assert.equal(getDesktopZipFilename('ready', 'linux'), 'RelayNAS-Linux-App.zip');
  const linuxEntries = generateDesktopArchiveEntries('https://chat.homelab.local', 'ready', 'linux');
  const linuxDesktop = linuxEntries.find((e) => e.path === 'RelayNAS.desktop');
  const linuxApp = linuxEntries.find((e) => e.path === 'RelayNAS-App.sh');
  assert.ok(linuxDesktop && linuxDesktop.executable === true);
  assert.ok(linuxApp && linuxApp.executable === true);
});

test('generateDesktopBundleFiles preserves hardened Electron and Tauri v2 source bundles', () => {
  const electronFiles = generateDesktopBundleFiles('https://chat.homelab.local', 'electron');
  const mainFile = electronFiles.find((f) => f.path === 'main.mjs');
  const configFile = electronFiles.find((f) => f.path === 'server-config.json');
  assert.ok(mainFile && configFile);
  assert.ok(mainFile.content.includes('contextIsolation: true'));
  assert.ok(mainFile.content.includes('nodeIntegration: false'));
  assert.ok(mainFile.content.includes('sandbox: true'));
  assert.ok(electronFiles.some((f) => f.path === 'icon.png' && f.isBinary));
  assert.ok(electronFiles.some((f) => f.path === 'relaynas.ico' && f.isBinary));
  assert.equal(JSON.parse(configFile.content).serverUrl, 'https://chat.homelab.local');

  const tauriFiles = generateDesktopBundleFiles('https://chat.homelab.local', 'tauri');
  const tauriConf = tauriFiles.find((f) => f.path === 'src-tauri/tauri.conf.json');
  assert.ok(tauriConf);
  assert.ok(tauriFiles.some((f) => f.path === 'src-tauri/icons/icon.png' && f.isBinary));
  assert.ok(tauriFiles.some((f) => f.path === 'src-tauri/icons/icon.ico' && f.isBinary));
  assert.equal(JSON.parse(tauriConf.content).app.windows[0].url, 'https://chat.homelab.local');
});

test('Rust desktop app opens first-run setup when serverUrl is placeholder, missing, or deleted and updates allowed origin dynamically', () => {
  assert.equal(DESKTOP_SHELL_VERSION, '2.5.8');

  const rustPlaceholder = generateDesktopArchiveEntries('https://chat.yourdomain.com', 'rust', 'windows');
  const mainRsEntry = rustPlaceholder.find((e) => e.path === 'src/main.rs');
  assert.ok(mainRsEntry && typeof mainRsEntry.data === 'string');
  const mainRs = mainRsEntry.data;

  // Config resilience: deleting serverUrl from server-config.json must deserialize cleanly
  assert.ok(mainRs.includes('#[derive(Debug, Clone, Serialize, Deserialize, Default)]'));
  assert.ok(mainRs.includes('#[serde(default)]\n    server_url: String,'));

  // Updater resilience: direct GitHub HTTPS fallback + JSON error extraction + no move-after-use
  assert.ok(mainRs.includes('direct_github_url: Option<String>'));
  assert.ok(mainRs.includes('fn is_allowed_github_release_url(raw: &str) -> bool'));
  assert.ok(mainRs.includes('fn format_ureq_error(err: ureq::Error) -> String'));
  assert.ok(!mainRs.includes('version: Some(m.latest_version),'));
  assert.ok(!mainRs.includes('release_url: Some(m.release_url),'));

  // Placeholder & empty URL detection + bare subdomain normalization
  assert.ok(mainRs.includes('fn is_placeholder_or_empty_url(raw: &str) -> bool'));
  assert.ok(mainRs.includes('fn normalize_user_server_input(raw: &str) -> Option<Url>'));
  assert.ok(mainRs.includes('h == "yourdomain.com"'));
  assert.ok(mainRs.includes('let needs_setup = is_placeholder_or_empty_url(&config.server_url);'));

  // Owned String passed to wry::WebViewBuilder::with_html (wry 0.47 requires impl Into<String>)
  assert.ok(mainRs.includes('webview_builder = webview_builder.with_html(settings_html('));
  assert.ok(!mainRs.includes('webview_builder.with_html(&settings_html('));

  // Dynamic allowed_origin updated before navigating so new subdomains load inside the app window
  assert.ok(mainRs.includes('let allowed_origin = Arc::new(Mutex::new(config.server_origin.clone()));'));
  assert.ok(mainRs.includes('if let Ok(mut guard) = allowed_origin.lock() {\n                        *guard = next_origin;\n                    }'));
  assert.ok(mainRs.includes('uri.starts_with("about:") || uri.starts_with("data:") || uri.starts_with("wry:")'));

  // No raw CR bytes in src/main.rs
  assert.ok(!mainRs.includes('\r'));

  // Verify Rust format!(r#"..."#) brace escaping inside settings_html
  const htmlMatch = mainRs.match(/fn settings_html[\s\S]*?format!\(\s*r#"(<!doctype html>[\s\S]*?<\/html>)"#/);
  assert.ok(htmlMatch, 'settings_html format! template must be present');
  const formatTemplate = htmlMatch[1];

  // Strip doubled {{ and }} and verify every remaining single {name} is a valid Rust placeholder
  const allowedPlaceholders = new Set([
    'heading_title',
    'escaped_ver',
    'subtitle',
    'escaped_url',
    'tray_checked',
    'updates_section_html',
    'escaped_cfg',
    'escaped_app',
    'back_button_html',
  ]);
  const withoutEscapedBraces = formatTemplate.replace(/\{\{|\}\}/g, '');
  const singleBraces = withoutEscapedBraces.match(/\{[^}]*\}|[{}]/g) || [];
  assert.ok(singleBraces.length > 0);
  for (const token of singleBraces) {
    assert.ok(
      token.startsWith('{') && token.endsWith('}') && allowedPlaceholders.has(token.slice(1, -1)),
      `Unexpected unescaped Rust format brace token in settings_html: ${token}`
    );
  }

  // Extract the rendered inline <script> and verify syntax + normalizeInputUrl behavior
  const unescapedHtml = formatTemplate.replace(/\{\{/g, '{').replace(/\}\}/g, '}');
  const scriptMatch = unescapedHtml.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'settings_html must contain inline script');
  const scriptCode = scriptMatch[1];

  // Syntax check full script (without running DOM bindings)
  assert.doesNotThrow(() => new Function(scriptCode));

  // Extract and execute normalizeInputUrl directly
  const fnMatch = scriptCode.match(/function normalizeInputUrl\(raw\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(fnMatch, 'normalizeInputUrl helper must exist in settings_html script');
  const normalizeInputUrl = new Function(`${fnMatch[0]}; return normalizeInputUrl;`)() as (
    raw: string
  ) => string | null;

  assert.equal(normalizeInputUrl('chat.myhomelab.net'), 'https://chat.myhomelab.net');
  assert.equal(normalizeInputUrl('https://chat.myhomelab.net/'), 'https://chat.myhomelab.net');
  assert.equal(normalizeInputUrl('192.168.1.50:30008'), 'http://192.168.1.50:30008');
  assert.equal(normalizeInputUrl('100.88.12.5:3000'), 'http://100.88.12.5:3000');
  assert.equal(normalizeInputUrl('truenas.local:30008'), 'http://truenas.local:30008');
  assert.equal(normalizeInputUrl('http://localhost:3000/'), 'http://localhost:3000');

  assert.equal(normalizeInputUrl(''), null);
  assert.equal(normalizeInputUrl('chat.yourdomain.com'), null);
  assert.equal(normalizeInputUrl('https://chat.yourdomain.com'), null);
  assert.equal(normalizeInputUrl('https://example.com'), null);
  assert.equal(normalizeInputUrl('javascript:alert(1)'), null);
  assert.equal(normalizeInputUrl('file:///etc/passwd'), null);
  assert.equal(normalizeInputUrl('https://user:pass@chat.myhomelab.net'), null);
  assert.equal(normalizeInputUrl('chat.myhomelab.net bad'), null);
});

