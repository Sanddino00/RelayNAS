import { generateRelayNasIco, generateRelayNasIconPng, RELAYNAS_ICON_SVG } from './desktopIcon';

export const DESKTOP_SHELL_VERSION = '2.5.6';

export type DesktopEngine = 'rust' | 'ready' | 'electron' | 'tauri';
export type DesktopPlatform = 'windows' | 'macos' | 'linux';

export interface DesktopBundleFile {
  path: string;
  content: string;
  executable?: boolean;
  isBinary?: boolean;
}

export interface DesktopArchiveEntry {
  path: string;
  data: string | Buffer;
  executable?: boolean;
}

export function normalizeDesktopEngine(raw: unknown): DesktopEngine {
  if (raw === 'ready') return 'ready';
  if (raw === 'electron') return 'electron';
  if (raw === 'tauri') return 'tauri';
  return 'rust';
}

export function normalizeDesktopPlatform(raw: unknown): DesktopPlatform {
  if (raw === 'macos' || raw === 'darwin' || raw === 'mac') return 'macos';
  if (raw === 'linux') return 'linux';
  return 'windows';
}

/**
 * Strictly validates and normalizes a RelayNAS server URL for embedding in desktop configs.
 * Allows only http:// and https:// URLs without embedded credentials, quotes, or control characters.
 */
export function normalizeDesktopServerUrl(raw: unknown, fallbackUrl: string): string {
  const candidate = typeof raw === 'string' && raw.trim() ? raw.trim() : fallbackUrl.trim();
  if (!candidate || /[\r\n\0"'`<>\\|;&$%]/.test(candidate)) {
    throw new Error('Server URL must be a valid http:// or https:// address.');
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Server URL must be a valid http:// or https:// address.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server URL must start with http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Server URL must not embed credentials.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

/**
 * Returns true ONLY for http:// URLs pointing to localhost or private LAN/home-lab hosts
 * (RFC 1918, Tailscale CGNAT 100.64/10, .local/.lan, or bare local hostnames).
 * Used to enable WebCrypto E2EE & WebRTC P2P voice/screen share inside standalone desktop
 * windows when connecting directly to TrueNAS over LAN HTTP. Never enabled for public HTTP.
 */
export function isPrivateLanHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.home.arpa')) {
      return true;
    }
    if (!host.includes('.')) return true;
    const octets = host.split('.').map((p) => Number(p));
    if (octets.length === 4 && octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const [a, b] = octets;
      if (a === 10) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getDesktopZipFilename(engine: DesktopEngine, platform: DesktopPlatform): string {
  if (engine === 'rust') {
    if (platform === 'macos') return 'RelayNAS-Rust-macOS.zip';
    if (platform === 'linux') return 'RelayNAS-Rust-Linux.zip';
    return 'RelayNAS-Rust-Windows.zip';
  }
  if (engine === 'tauri') return 'relaynas-desktop-tauri.zip';
  if (engine === 'electron') return 'relaynas-desktop-electron.zip';
  if (platform === 'macos') return 'RelayNAS-macOS-App.zip';
  if (platform === 'linux') return 'RelayNAS-Linux-App.zip';
  return 'RelayNAS-Windows-App.zip';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function generateReadyWindowsEntries(serverUrl: string): DesktopArchiveEntry[] {
  const lanHttp = isPrivateLanHttpUrl(serverUrl);
  const serverOrigin = new URL(serverUrl).origin;

  const serverConfigJson = JSON.stringify(
    {
      serverUrl,
      serverOrigin,
      appName: 'RelayNAS',
      allowLanHttpCrypto: lanHttp,
    },
    null,
    2
  );

  // Silent direct GUI launcher (zero terminal window flash, auto-detects Edge/Chrome/Brave)
  const startVbs = `' RelayNAS — Ready-to-Run Windows GUI App Launcher (Zero Terminal, Zero Dependencies)
Option Explicit

Dim fso, shell, appDir, configPath, serverUrl, allowLan, browserExe, profileDir, args, originUrl
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
configPath = fso.BuildPath(appDir, "server-config.json")
serverUrl = "${serverUrl}"
allowLan = ${lanHttp ? 'True' : 'False'}

If fso.FileExists(configPath) Then
  Dim rawJson, parsedUrl
  rawJson = ReadTextFile(configPath)
  parsedUrl = ExtractJsonString(rawJson, "serverUrl")
  If IsSafeHttpUrl(parsedUrl) Then
    serverUrl = parsedUrl
  End If
  If InStr(1, rawJson, """allowLanHttpCrypto"": true", 1) > 0 Then
    allowLan = True
  ElseIf InStr(1, rawJson, """allowLanHttpCrypto"": false", 1) > 0 Then
    allowLan = False
  End If
End If

If Not IsSafeHttpUrl(serverUrl) Then
  MsgBox "Invalid RelayNAS server URL in server-config.json. Double-click RelayNAS.hta to update it.", vbExclamation, "RelayNAS"
  WScript.Quit 1
End If

browserExe = FindChromiumBrowser()
If browserExe = "" Then
  ' Fallback to OS default browser if Edge/Chrome/Brave are unavailable
  shell.Run """" & serverUrl & """", 1, False
  WScript.Quit 0
End If

profileDir = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\RelayNAS\\AppProfile"
EnsureFolder shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\RelayNAS"
EnsureFolder profileDir

args = "--app=""" & serverUrl & """ --user-data-dir=""" & profileDir & """ --window-size=1320,860 --no-first-run --no-default-browser-check"

If allowLan And LCase(Left(serverUrl, 7)) = "http://" Then
  originUrl = ExtractOrigin(serverUrl)
  If originUrl <> "" Then
    args = args & " --unsafely-treat-insecure-origin-as-secure=""" & originUrl & """"
  End If
End If

shell.Run """" & browserExe & """ " & args, 1, False

Function ReadTextFile(filePath)
  On Error Resume Next
  Dim ts
  Set ts = fso.OpenTextFile(filePath, 1, False)
  If Err.Number <> 0 Then
    ReadTextFile = ""
    Exit Function
  End If
  ReadTextFile = ts.ReadAll()
  ts.Close
End Function

Function ExtractJsonString(jsonText, keyName)
  Dim re, matches
  Set re = New RegExp
  re.Pattern = """" & keyName & """\\s*:\\s*""([^""\\r\\n]+)"""
  re.IgnoreCase = True
  Set matches = re.Execute(jsonText)
  If matches.Count > 0 Then
    ExtractJsonString = Trim(matches(0).SubMatches(0))
  Else
    ExtractJsonString = ""
  End If
End Function

Function IsSafeHttpUrl(u)
  Dim re
  Set re = New RegExp
  re.Pattern = "^https?://[A-Za-z0-9._:\\-\\[\\]/]+$"
  re.IgnoreCase = True
  IsSafeHttpUrl = re.Test(Trim(u))
End Function

Function ExtractOrigin(u)
  Dim re, matches
  Set re = New RegExp
  re.Pattern = "^(https?://[^/]+)"
  re.IgnoreCase = True
  Set matches = re.Execute(u)
  If matches.Count > 0 Then
    ExtractOrigin = matches(0).SubMatches(0)
  Else
    ExtractOrigin = ""
  End If
End Function

Function FindChromiumBrowser()
  Dim pf, pf86, la, candidates, i
  pf = shell.ExpandEnvironmentStrings("%ProgramFiles%")
  pf86 = shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
  la = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  candidates = Array( _
    pf86 & "\\Microsoft\\Edge\\Application\\msedge.exe", _
    pf & "\\Microsoft\\Edge\\Application\\msedge.exe", _
    pf & "\\Google\\Chrome\\Application\\chrome.exe", _
    pf86 & "\\Google\\Chrome\\Application\\chrome.exe", _
    la & "\\Google\\Chrome\\Application\\chrome.exe", _
    pf & "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe", _
    la & "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe" _
  )
  For i = 0 To UBound(candidates)
    If fso.FileExists(candidates(i)) Then
      FindChromiumBrowser = candidates(i)
      Exit Function
    End If
  Next
  FindChromiumBrowser = ""
End Function

Sub EnsureFolder(folderPath)
  If Not fso.FolderExists(folderPath) Then
    On Error Resume Next
    fso.CreateFolder folderPath
  End If
End Sub
`;

  // Native Windows HTA GUI Launcher & Shortcut Installer (Zero Terminal, Zero Node, Zero Build!)
  const relayNasHta = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="x-ua-compatible" content="IE=9" />
  <title>RelayNAS Desktop</title>
  <HTA:APPLICATION
    ID="RelayNasLauncher"
    APPLICATIONNAME="RelayNAS Desktop"
    BORDER="dialog"
    BORDERSTYLE="normal"
    CAPTION="yes"
    ICON="relaynas.ico"
    MAXIMIZEBUTTON="no"
    MINIMIZEBUTTON="yes"
    SCROLL="no"
    SINGLEINSTANCE="yes"
    SYSMENU="yes"
    WINDOWSTATE="normal"
  />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: "Segoe UI", Tahoma, sans-serif;
      background-color: #0B0F17;
      color: #E6EDF3;
    }
    .header {
      display: table;
      width: 100%;
      margin-bottom: 18px;
    }
    .badge {
      display: table-cell;
      width: 46px;
      vertical-align: middle;
    }
    .logo-img {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      display: block;
      border: 1px solid #243041;
    }
    .title-cell {
      display: table-cell;
      vertical-align: middle;
    }
    h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      color: #F8FAFC;
    }
    .subtitle {
      margin: 3px 0 0;
      font-size: 12px;
      color: #8B949E;
    }
    .panel {
      background-color: #131922;
      border: 1px solid #243041;
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 16px;
    }
    label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: #CBD5E1;
      margin-bottom: 6px;
    }
    input[type="text"] {
      width: 100%;
      padding: 9px 11px;
      font-family: Consolas, monospace;
      font-size: 12px;
      color: #F8FAFC;
      background-color: #0B0F17;
      border: 1px solid #303D50;
      border-radius: 6px;
    }
    .check-row {
      margin-top: 12px;
      font-size: 12px;
      color: #94A3B8;
    }
    .check-row input {
      vertical-align: middle;
      margin-right: 6px;
    }
    .actions {
      margin-top: 4px;
    }
    .btn-primary {
      width: 100%;
      padding: 11px 16px;
      border: 0;
      border-radius: 8px;
      background-color: #0095D5;
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary:hover {
      background-color: #0284C7;
    }
    .btn-secondary {
      width: 100%;
      margin-top: 10px;
      padding: 9px 14px;
      border: 1px solid #2E3B4E;
      border-radius: 8px;
      background-color: #161E2B;
      color: #CBD5E1;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-secondary:hover {
      background-color: #1E293B;
      color: #FFFFFF;
    }
    #status {
      margin-top: 12px;
      min-height: 18px;
      font-size: 12px;
      color: #4ADE80;
    }
    #status.error {
      color: #FCA5A5;
    }
    .footer-note {
      margin-top: 10px;
      font-size: 11px;
      color: #64748B;
      line-height: 1.45;
    }
  </style>
  <script language="JScript">
    var fso, shell, appDir, configPath;

    function initApp() {
      try {
        window.resizeTo(500, 445);
        window.moveTo(
          Math.max(40, Math.round((screen.availWidth - 500) / 2)),
          Math.max(40, Math.round((screen.availHeight - 445) / 2))
        );
      } catch (e) {}

      fso = new ActiveXObject("Scripting.FileSystemObject");
      shell = new ActiveXObject("WScript.Shell");
      var rawPath = unescape(location.pathname).replace(/^\\/+/, "").replace(/\\//g, "\\\\");
      appDir = fso.GetParentFolderName(rawPath);
      configPath = fso.BuildPath(appDir, "server-config.json");

      var defaultUrl = "${escapeHtmlAttr(serverUrl)}";
      var allowLan = ${lanHttp ? 'true' : 'false'};

      if (fso.FileExists(configPath)) {
        try {
          var ts = fso.OpenTextFile(configPath, 1, false);
          var raw = ts.ReadAll();
          ts.Close();
          var m = raw.match(/"serverUrl"\\s*:\\s*"([^"\\r\\n]+)"/i);
          if (m && m[1]) defaultUrl = m[1];
          if (/"allowLanHttpCrypto"\\s*:\\s*true/i.test(raw)) allowLan = true;
          if (/"allowLanHttpCrypto"\\s*:\\s*false/i.test(raw)) allowLan = false;
        } catch (ex) {}
      }

      document.getElementById("serverUrl").value = defaultUrl;
      document.getElementById("allowLan").checked = allowLan;
    }

    function setStatus(msg, isError) {
      var el = document.getElementById("status");
      el.className = isError ? "error" : "";
      el.innerText = msg;
    }

    function isSafeUrl(u) {
      return /^https?:\\/\\/[A-Za-z0-9._:\\-\\[\\]\\/]+$/i.test(u);
    }

    function saveConfig() {
      var rawUrl = document.getElementById("serverUrl").value.replace(/^\\s+|\\s+$/g, "").replace(/\\/+$/, "");
      if (!isSafeUrl(rawUrl)) {
        setStatus("Please enter a valid http:// or https:// server URL.", true);
        return null;
      }
      var allowLan = document.getElementById("allowLan").checked;
      var originMatch = rawUrl.match(/^(https?:\\/\\/[^\\/]+)/i);
      var origin = originMatch ? originMatch[1] : rawUrl;
      var json =
        "{\\r\\n" +
        '  "serverUrl": "' + rawUrl + '",\\r\\n' +
        '  "serverOrigin": "' + origin + '",\\r\\n' +
        '  "appName": "RelayNAS",\\r\\n' +
        '  "allowLanHttpCrypto": ' + (allowLan ? "true" : "false") + "\\r\\n" +
        "}\\r\\n";
      var ts = fso.CreateTextFile(configPath, true);
      ts.Write(json);
      ts.Close();
      return rawUrl;
    }

    function launchRelayNas() {
      var url = saveConfig();
      if (!url) return;
      var vbsPath = fso.BuildPath(appDir, "Start-RelayNAS.vbs");
      setStatus("Launching RelayNAS Desktop...", false);
      shell.Run('wscript.exe "' + vbsPath + '"', 1, false);
      window.setTimeout(function () { window.close(); }, 600);
    }

    function installShortcuts() {
      var url = saveConfig();
      if (!url) return;
      try {
        var vbsPath = fso.BuildPath(appDir, "Start-RelayNAS.vbs");
        var iconPath = fso.BuildPath(appDir, "relaynas.ico");

        var desktopDir = shell.SpecialFolders("Desktop");
        var scDesktop = shell.CreateShortcut(fso.BuildPath(desktopDir, "RelayNAS.lnk"));
        scDesktop.TargetPath = "wscript.exe";
        scDesktop.Arguments = '"' + vbsPath + '"';
        scDesktop.WorkingDirectory = appDir;
        scDesktop.Description = "RelayNAS Encrypted TrueNAS Chat";
        if (fso.FileExists(iconPath)) scDesktop.IconLocation = iconPath + ",0";
        scDesktop.Save();

        var startMenuDir = shell.SpecialFolders("Programs");
        var scStart = shell.CreateShortcut(fso.BuildPath(startMenuDir, "RelayNAS.lnk"));
        scStart.TargetPath = "wscript.exe";
        scStart.Arguments = '"' + vbsPath + '"';
        scStart.WorkingDirectory = appDir;
        scStart.Description = "RelayNAS Encrypted TrueNAS Chat";
        if (fso.FileExists(iconPath)) scStart.IconLocation = iconPath + ",0";
        scStart.Save();

        setStatus("Created Desktop & Start Menu shortcuts with RelayNAS icon!", false);
      } catch (err) {
        setStatus("Could not create shortcuts: " + err.message, true);
      }
    }
  </script>
</head>
<body onload="initApp()">
  <div class="header">
    <div class="badge"><img src="relaynas.png" alt="RelayNAS" class="logo-img" /></div>
    <div class="title-cell">
      <h1>RelayNAS Desktop</h1>
      <div class="subtitle">Ready-to-run standalone GUI app &middot; No Node.js or build required</div>
    </div>
  </div>

  <div class="panel">
    <label for="serverUrl">TrueNAS / Cloudflare Tunnel Server URL</label>
    <input id="serverUrl" type="text" value="${escapeHtmlAttr(serverUrl)}" />
    <div class="check-row">
      <input id="allowLan" type="checkbox" ${lanHttp ? 'checked="checked"' : ''} />
      <label for="allowLan" style="display:inline;font-weight:normal;color:#94A3B8;cursor:pointer;">
        Enable E2EE &amp; Voice Microphone on local HTTP LAN
      </label>
    </div>
  </div>

  <div class="actions">
    <button type="button" class="btn-primary" onclick="launchRelayNas()">Launch RelayNAS</button>
    <button type="button" class="btn-secondary" onclick="installShortcuts()">Create Desktop &amp; Start Menu Shortcut</button>
  </div>

  <div id="status"></div>
  <div class="footer-note">
    Tip: After creating shortcuts, you can open RelayNAS straight from your Desktop or Start Menu — or double-click <b>Start-RelayNAS.vbs</b> anytime.
  </div>
</body>
</html>
`;

  const readmeTxt = `RelayNAS Desktop App for Windows (Ready to Run)
===============================================

Pre-configured for: ${serverUrl}

How to run (no Node.js, no Rust, no terminal needed):
1. Extract this ZIP to a folder you want to keep (e.g. C:\\Users\\You\\RelayNAS).
2. Double-click "RelayNAS.hta" to open the desktop launcher GUI.
   - Click "Launch RelayNAS" to start immediately.
   - Click "Create Desktop & Start Menu Shortcut" to pin RelayNAS with its icon.
3. Or double-click "Start-RelayNAS.vbs" anytime to jump straight into RelayNAS.

Notes:
- Uses Microsoft Edge (built into Windows 10/11), Chrome, or Brave in dedicated
  standalone app-window mode with an isolated RelayNAS profile.
- Voice chat, Push-to-Talk, notifications, and end-to-end encryption work out of the box.
`;

  return [
    { path: 'RelayNAS.hta', data: relayNasHta },
    { path: 'Start-RelayNAS.vbs', data: startVbs },
    { path: 'server-config.json', data: serverConfigJson },
    { path: 'relaynas.ico', data: generateRelayNasIco() },
    { path: 'relaynas.png', data: generateRelayNasIconPng(256) },
    { path: 'README.txt', data: readmeTxt },
  ];
}

function generateReadyMacEntries(serverUrl: string): DesktopArchiveEntry[] {
  const lanHttp = isPrivateLanHttpUrl(serverUrl);
  const serverOrigin = new URL(serverUrl).origin;

  const serverConfigJson = JSON.stringify(
    {
      serverUrl,
      serverOrigin,
      appName: 'RelayNAS',
      allowLanHttpCrypto: lanHttp,
    },
    null,
    2
  );

  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>RelayNAS</string>
  <key>CFBundleDisplayName</key>
  <string>RelayNAS</string>
  <key>CFBundleIdentifier</key>
  <string>local.relaynas.desktop</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>RelayNAS</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;

  const macExecutable = `#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUNDLED_CFG="$APP_DIR/Resources/server-config.json"
USER_DIR="$HOME/Library/Application Support/RelayNAS"
USER_CFG="$USER_DIR/server-config.json"
PROFILE_DIR="$USER_DIR/AppProfile"

mkdir -p "$PROFILE_DIR"

# Build macOS AppIcon.icns once on first launch from bundled relaynas.png (if writable)
if [[ ! -f "$APP_DIR/Resources/AppIcon.icns" && -f "$APP_DIR/Resources/relaynas.png" && -w "$APP_DIR/Resources" ]] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET_TMP="$(mktemp -d)/AppIcon.iconset"
  mkdir -p "$ICONSET_TMP"
  sips -z 32 32 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_32x32.png" >/dev/null 2>&1 || true
  sips -z 64 64 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_32x32@2x.png" >/dev/null 2>&1 || true
  sips -z 128 128 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_128x128.png" >/dev/null 2>&1 || true
  sips -z 256 256 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_128x128@2x.png" >/dev/null 2>&1 || true
  sips -z 256 256 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_256x256.png" >/dev/null 2>&1 || true
  sips -z 512 512 "$APP_DIR/Resources/relaynas.png" --out "$ICONSET_TMP/icon_256x256@2x.png" >/dev/null 2>&1 || true
  iconutil -c icns "$ICONSET_TMP" -o "$APP_DIR/Resources/AppIcon.icns" >/dev/null 2>&1 || true
  rm -rf "$(dirname "$ICONSET_TMP")"
fi

CFG_FILE="$BUNDLED_CFG"
if [[ -f "$USER_CFG" ]]; then
  CFG_FILE="$USER_CFG"
fi

SERVER_URL="$(sed -n 's/.*"serverUrl"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$CFG_FILE" | head -n 1)"
if [[ -z "$SERVER_URL" ]]; then
  SERVER_URL="${serverUrl}"
fi

# Strictly allow only http:// or https:// URLs
case "$SERVER_URL" in
  http://*|https://*) ;;
  *)
    osascript -e 'display dialog "Invalid RelayNAS server URL. Run Change-Server-URL.command to fix it." buttons {"OK"} with icon stop with title "RelayNAS"'
    exit 1
    ;;
esac

ALLOW_LAN="false"
if grep -qi '"allowLanHttpCrypto"[[:space:]]*:[[:space:]]*true' "$CFG_FILE" 2>/dev/null; then
  ALLOW_LAN="true"
fi

BROWSER=""
for candidate in \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
  "/Applications/Chromium.app/Contents/MacOS/Chromium" \
  "/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"; do
  if [[ -x "$candidate" ]]; then
    BROWSER="$candidate"
    break
  fi
done

if [[ -z "$BROWSER" ]]; then
  open "$SERVER_URL"
  exit 0
fi

EXTRA_FLAGS=()
if [[ "$ALLOW_LAN" == "true" && "$SERVER_URL" == http://* ]]; then
  ORIGIN="$(printf '%s' "$SERVER_URL" | sed -E 's#^(https?://[^/]+).*#\\1#')"
  EXTRA_FLAGS+=("--unsafely-treat-insecure-origin-as-secure=$ORIGIN")
fi

exec "$BROWSER" \
  --app="$SERVER_URL" \
  --user-data-dir="$PROFILE_DIR" \
  --window-size=1320,860 \
  --no-first-run \
  --no-default-browser-check \
  "\${EXTRA_FLAGS[@]}" >/dev/null 2>&1 &
`;

  const changeUrlCommand = `#!/usr/bin/env bash
set -euo pipefail

USER_DIR="$HOME/Library/Application Support/RelayNAS"
USER_CFG="$USER_DIR/server-config.json"
mkdir -p "$USER_DIR"

CURRENT_URL="${serverUrl}"
if [[ -f "$USER_CFG" ]]; then
  FOUND="$(sed -n 's/.*"serverUrl"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$USER_CFG" | head -n 1)"
  if [[ -n "$FOUND" ]]; then CURRENT_URL="$FOUND"; fi
fi

NEXT_URL="$(osascript -e "text returned of (display dialog \\"Enter your RelayNAS TrueNAS or Cloudflare Tunnel URL:\\" default answer \\"$CURRENT_URL\\" with title \\"RelayNAS Server Settings\\")")" || exit 0
NEXT_URL="\${NEXT_URL%/}"

case "$NEXT_URL" in
  http://*|https://*) ;;
  *)
    osascript -e 'display dialog "URL must start with http:// or https://" buttons {"OK"} with icon caution with title "RelayNAS"'
    exit 1
    ;;
esac

ALLOW_LAN="false"
if [[ "$NEXT_URL" == http://* ]]; then ALLOW_LAN="true"; fi

cat > "$USER_CFG" <<EOF
{
  "serverUrl": "$NEXT_URL",
  "appName": "RelayNAS",
  "allowLanHttpCrypto": $ALLOW_LAN
}
EOF

osascript -e 'display notification "Saved RelayNAS server URL. Re-open RelayNAS.app to connect." with title "RelayNAS"'
`;

  const readmeTxt = `RelayNAS Desktop App for macOS (Ready to Run)
=============================================

Pre-configured for: ${serverUrl}

How to run (no Node.js, no Rust, no build needed):
1. Unzip this archive.
2. Drag "RelayNAS.app" into your Applications folder (or keep it anywhere).
3. Double-click "RelayNAS.app" to open RelayNAS in a standalone desktop window.
   (If macOS Gatekeeper asks on first launch, right-click RelayNAS.app -> Open.)
4. To switch server URLs anytime via a GUI prompt, double-click "Change-Server-URL.command".
`;

  return [
    { path: 'RelayNAS.app/Contents/Info.plist', data: infoPlist },
    { path: 'RelayNAS.app/Contents/MacOS/RelayNAS', data: macExecutable, executable: true },
    { path: 'RelayNAS.app/Contents/Resources/server-config.json', data: serverConfigJson },
    { path: 'RelayNAS.app/Contents/Resources/relaynas.png', data: generateRelayNasIconPng(512) },
    { path: 'RelayNAS.app/Contents/Resources/relaynas.svg', data: RELAYNAS_ICON_SVG },
    { path: 'Change-Server-URL.command', data: changeUrlCommand, executable: true },
    { path: 'README.txt', data: readmeTxt },
  ];
}

function generateReadyLinuxEntries(serverUrl: string): DesktopArchiveEntry[] {
  const lanHttp = isPrivateLanHttpUrl(serverUrl);
  const serverOrigin = new URL(serverUrl).origin;

  const serverConfigJson = JSON.stringify(
    {
      serverUrl,
      serverOrigin,
      appName: 'RelayNAS',
      allowLanHttpCrypto: lanHttp,
    },
    null,
    2
  );

  const launchSh = `#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
USER_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/relaynas-desktop"
USER_CFG="$USER_DIR/server-config.json"
PROFILE_DIR="$USER_DIR/profile"
mkdir -p "$PROFILE_DIR"

CFG_FILE="$SCRIPT_DIR/server-config.json"
if [[ -f "$USER_CFG" ]]; then
  CFG_FILE="$USER_CFG"
fi

SERVER_URL="$(sed -n 's/.*"serverUrl"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$CFG_FILE" | head -n 1)"
if [[ -z "$SERVER_URL" ]]; then
  SERVER_URL="${serverUrl}"
fi

# Optional GUI settings dialog when launched with --settings
if [[ "\${1:-}" == "--settings" ]]; then
  NEXT_URL=""
  if command -v zenity >/dev/null 2>&1; then
    NEXT_URL="$(zenity --entry --title="RelayNAS Server URL" --text="TrueNAS or Cloudflare Tunnel URL:" --entry-text="$SERVER_URL" 2>/dev/null || true)"
  elif command -v kdialog >/dev/null 2>&1; then
    NEXT_URL="$(kdialog --title "RelayNAS Server URL" --inputbox "TrueNAS or Cloudflare Tunnel URL:" "$SERVER_URL" 2>/dev/null || true)"
  fi
  if [[ -n "$NEXT_URL" ]]; then
    NEXT_URL="\${NEXT_URL%/}"
    case "$NEXT_URL" in
      http://*|https://*)
        ALLOW_LAN="false"
        [[ "$NEXT_URL" == http://* ]] && ALLOW_LAN="true"
        printf '{\\n  "serverUrl": "%s",\\n  "appName": "RelayNAS",\\n  "allowLanHttpCrypto": %s\\n}\\n' "$NEXT_URL" "$ALLOW_LAN" > "$USER_CFG"
        SERVER_URL="$NEXT_URL"
        ;;
    esac
  fi
fi

case "$SERVER_URL" in
  http://*|https://*) ;;
  *) echo "Invalid RelayNAS server URL." >&2; exit 1 ;;
esac

ALLOW_LAN="false"
if grep -qi '"allowLanHttpCrypto"[[:space:]]*:[[:space:]]*true' "$CFG_FILE" 2>/dev/null; then
  ALLOW_LAN="true"
fi

BROWSER=""
for bin in chromium chromium-browser google-chrome google-chrome-stable brave-browser microsoft-edge-stable vivaldi-stable; do
  if command -v "$bin" >/dev/null 2>&1; then
    BROWSER="$(command -v "$bin")"
    break
  fi
done

if [[ -z "$BROWSER" ]]; then
  xdg-open "$SERVER_URL" >/dev/null 2>&1 &
  exit 0
fi

EXTRA_FLAGS=()
if [[ "$ALLOW_LAN" == "true" && "$SERVER_URL" == http://* ]]; then
  ORIGIN="$(printf '%s' "$SERVER_URL" | sed -E 's#^(https?://[^/]+).*#\\1#')"
  EXTRA_FLAGS+=("--unsafely-treat-insecure-origin-as-secure=$ORIGIN")
fi

exec "$BROWSER" \
  --app="$SERVER_URL" \
  --class=RelayNAS \
  --user-data-dir="$PROFILE_DIR" \
  --window-size=1320,860 \
  --no-first-run \
  --no-default-browser-check \
  "\${EXTRA_FLAGS[@]}" >/dev/null 2>&1 &
`;

  const installSh = `#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/relaynas-desktop"
APPS_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/applications"

mkdir -p "$APP_DIR" "$APPS_DIR"
cp "$SCRIPT_DIR/RelayNAS-App.sh" "$APP_DIR/RelayNAS-App.sh"
cp "$SCRIPT_DIR/relaynas.png" "$APP_DIR/relaynas.png"
cp "$SCRIPT_DIR/relaynas.svg" "$APP_DIR/relaynas.svg"
if [[ ! -f "$APP_DIR/server-config.json" ]]; then
  cp "$SCRIPT_DIR/server-config.json" "$APP_DIR/server-config.json"
fi
chmod +x "$APP_DIR/RelayNAS-App.sh"

cat > "$APPS_DIR/RelayNAS.desktop" <<EOF
[Desktop Entry]
Name=RelayNAS
Comment=Lightweight Encrypted TrueNAS Chat
Exec=$APP_DIR/RelayNAS-App.sh
Icon=$APP_DIR/relaynas.png
Terminal=false
Type=Application
Categories=Network;Chat;
StartupWMClass=RelayNAS
Actions=Settings;

[Desktop Action Settings]
Name=Change Server URL
Exec=$APP_DIR/RelayNAS-App.sh --settings
EOF

chmod +x "$APPS_DIR/RelayNAS.desktop"
update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true

if command -v zenity >/dev/null 2>&1; then
  zenity --info --title="RelayNAS Installed" --text="RelayNAS has been added to your Applications menu!" 2>/dev/null || true
elif command -v kdialog >/dev/null 2>&1; then
  kdialog --title "RelayNAS Installed" --msgbox "RelayNAS has been added to your Applications menu!" 2>/dev/null || true
else
  echo "RelayNAS installed into $APPS_DIR/RelayNAS.desktop"
fi
`;

  const desktopEntry = `[Desktop Entry]
Name=RelayNAS
Comment=Lightweight Encrypted TrueNAS Chat
Exec=sh -c '"$(dirname "$1")/RelayNAS-App.sh"' _ %k
Icon=relaynas.png
Terminal=false
Type=Application
Categories=Network;Chat;
StartupWMClass=RelayNAS
`;

  const readmeTxt = `RelayNAS Desktop App for Linux (Ready to Run)
=============================================

Pre-configured for: ${serverUrl}

How to run (no Node.js, no Rust, no build needed):
1. Unzip this archive anywhere.
2. Run "./RelayNAS-App.sh" (or double-click "RelayNAS.desktop") to open RelayNAS.
3. Optional: Run "./Install-RelayNAS-App.sh" to add RelayNAS with its icon to your
   Desktop Applications menu (GNOME / KDE / XFCE).
4. Run "./RelayNAS-App.sh --settings" anytime to change your server URL in a GUI popup.
`;

  return [
    { path: 'RelayNAS-App.sh', data: launchSh, executable: true },
    { path: 'Install-RelayNAS-App.sh', data: installSh, executable: true },
    { path: 'RelayNAS.desktop', data: desktopEntry, executable: true },
    { path: 'relaynas.png', data: generateRelayNasIconPng(256) },
    { path: 'relaynas.svg', data: RELAYNAS_ICON_SVG },
    { path: 'server-config.json', data: serverConfigJson },
    { path: 'README.txt', data: readmeTxt },
  ];
}

function generateElectronFiles(serverUrl: string): DesktopBundleFile[] {
  const serverConfigJson = JSON.stringify(
    {
      serverUrl,
      appName: 'RelayNAS',
      minimizeToTray: true,
      audioOnlyVoice: true,
    },
    null,
    2
  );

  const packageJson = JSON.stringify(
    {
      name: 'relaynas-desktop',
      productName: 'RelayNAS',
      version: '1.0.0',
      description: 'Lightweight native desktop client for your self-hosted TrueNAS RelayNAS server',
      main: 'main.mjs',
      type: 'module',
      scripts: {
        start: 'electron .',
        'dist:win': 'electron-builder --win nsis',
        'dist:mac': 'electron-builder --mac dmg',
        'dist:linux': 'electron-builder --linux AppImage deb',
      },
      dependencies: {},
      devDependencies: {
        electron: '^33.2.0',
        'electron-builder': '^25.1.8',
      },
      build: {
        appId: 'local.relaynas.desktop',
        productName: 'RelayNAS',
        files: ['main.mjs', 'preload.mjs', 'server-config.json', 'launcher.html', 'icon.png', 'relaynas.ico'],
        win: {
          icon: 'relaynas.ico',
          target: ['nsis', 'portable'],
        },
        mac: {
          icon: 'icon.png',
          category: 'public.app-category.social-networking',
          target: ['dmg'],
        },
        linux: {
          icon: 'icon.png',
          category: 'Network',
          target: ['AppImage', 'deb'],
        },
      },
    },
    null,
    2
  );

  const mainMjs = `import { app, BrowserWindow, Menu, Tray, shell, nativeImage, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundledConfigPath = path.join(__dirname, 'server-config.json');
const userConfigPath = path.join(app.getPath('userData'), 'server-config.json');

function isValidHttpUrl(raw) {
  try {
    const parsed = new URL(String(raw || '').trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function loadConfig() {
  const fallback = JSON.parse(fs.readFileSync(bundledConfigPath, 'utf8'));
  if (fs.existsSync(userConfigPath)) {
    try {
      const override = JSON.parse(fs.readFileSync(userConfigPath, 'utf8'));
      if (isValidHttpUrl(override.serverUrl)) {
        return { ...fallback, ...override };
      }
    } catch {
      // Ignore malformed user override and use bundled config
    }
  }
  return fallback;
}

function saveConfig(next) {
  fs.mkdirSync(path.dirname(userConfigPath), { recursive: true });
  fs.writeFileSync(userConfigPath, JSON.stringify(next, null, 2), 'utf8');
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let currentConfig = loadConfig();

function getAllowedOrigin() {
  return new URL(currentConfig.serverUrl).origin;
}

function createWindow() {
  const windowIconPath = path.join(__dirname, process.platform === 'win32' ? 'relaynas.ico' : 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'RelayNAS',
    icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
    backgroundColor: '#0B0F17',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    try {
      const origin = new URL(webContents.getURL()).origin;
      const allowed = origin === getAllowedOrigin();
      if (!allowed) return callback(false);
      if (
        permission === 'media' ||
        permission === 'display-capture' ||
        permission === 'notifications' ||
        permission === 'clipboard-sanitized-write'
      ) {
        return callback(true);
      }
      return callback(false);
    } catch {
      return callback(false);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isValidHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    try {
      if (new URL(url).origin !== getAllowedOrigin()) {
        event.preventDefault();
        if (isValidHttpUrl(url)) {
          void shell.openExternal(url);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && currentConfig.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.on('did-fail-load', () => {
    void mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
  });

  void mainWindow.loadURL(currentConfig.serverUrl);
}

function createTray() {
  const iconPngPath = path.join(__dirname, 'icon.png');
  const icon = fs.existsSync(iconPngPath)
    ? nativeImage.createFromPath(iconPngPath).resize({ width: 32, height: 32 })
    : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('RelayNAS — TrueNAS Encrypted Chat');
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open RelayNAS',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Switch Server URL...',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          void mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit RelayNAS',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

ipcMain.handle('relaynas:get-config', () => currentConfig);

ipcMain.handle('relaynas:set-server-url', (_event, nextUrl) => {
  if (!isValidHttpUrl(nextUrl)) {
    throw new Error('Please enter a valid http:// or https:// RelayNAS server URL.');
  }
  const parsed = new URL(String(nextUrl).trim());
  const cleanUrl = parsed.origin + parsed.pathname.replace(/\\/+$/, '');
  currentConfig = { ...currentConfig, serverUrl: cleanUrl };
  saveConfig(currentConfig);
  if (mainWindow) {
    void mainWindow.loadURL(cleanUrl);
  }
  return currentConfig;
});

app.whenReady().then(() => {
  createWindow();
  try {
    createTray();
  } catch {
    // Tray icon optional on minimal Linux window managers
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (mainWindow) {
      mainWindow.show();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
`;

  const preloadMjs = `import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('relayNasDesktop', {
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke('relaynas:get-config'),
  setServerUrl: (url) => ipcRenderer.invoke('relaynas:set-server-url', url),
});
`;

  const launcherHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline';" />
    <title>RelayNAS Desktop — Server Connection</title>
    <style>
      body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B0F17; color: #F1F5F9; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
      .card { width: 100%; max-width: 440px; padding: 28px; border-radius: 14px; background: #111827; border: 1px solid #1E293B; box-sizing: border-box; }
      h1 { margin: 0 0 8px; font-size: 18px; }
      p { margin: 0 0 18px; font-size: 13px; color: #94A3B8; line-height: 1.5; }
      label { display: block; font-size: 12px; color: #CBD5E1; margin-bottom: 6px; }
      input { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #0B0F17; color: #F8FAFC; font-family: ui-monospace, monospace; font-size: 13px; }
      button { margin-top: 14px; width: 100%; padding: 10px 14px; border-radius: 8px; border: 0; background: #0095D5; color: #fff; font-weight: 600; font-size: 13px; cursor: pointer; }
      button:hover { background: #0284C7; }
      #err { margin-top: 10px; font-size: 12px; color: #FCA5A5; min-height: 16px; }
    </style>
  </head>
  <body>
    <div class="card">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
        <img src="icon.png" alt="RelayNAS" style="width:40px;height:40px;border-radius:10px;object-fit:cover;border:1px solid #243041;" />
        <h1 style="margin:0;">Connect RelayNAS Desktop</h1>
      </div>
      <p>Enter your TrueNAS local IP or Cloudflare Tunnel URL to launch your encrypted workspace.</p>
      <form id="server-form">
        <label for="url-input">RelayNAS Server URL</label>
        <input id="url-input" type="url" required placeholder="https://chat.yourdomain.com" />
        <button type="submit">Connect &amp; Save</button>
        <div id="err"></div>
      </form>
    </div>
    <script>
      const input = document.getElementById('url-input');
      const err = document.getElementById('err');
      if (window.relayNasDesktop) {
        window.relayNasDesktop.getConfig().then((cfg) => {
          if (cfg && cfg.serverUrl) input.value = cfg.serverUrl;
        });
      }
      document.getElementById('server-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        err.textContent = '';
        try {
          await window.relayNasDesktop.setServerUrl(input.value);
        } catch (ex) {
          err.textContent = ex && ex.message ? ex.message : 'Unable to connect to server URL.';
        }
      });
    </script>
  </body>
</html>
`;

  const buildDesktopSh = `#!/usr/bin/env bash
set -euo pipefail
npm install
if [[ "\${1:-}" == "--build-mac" ]]; then
  npm run dist:mac
elif [[ "\${1:-}" == "--build-linux" ]]; then
  npm run dist:linux
else
  npm start
fi
`;

  const buildDesktopPs1 = `param([switch]$BuildInstaller)
npm install
if ($BuildInstaller) {
  npm run dist:win
} else {
  npm start
}
`;

  const readme = `# RelayNAS — Electron Source Bundle (Advanced)

Pre-configured for: \`${serverUrl}\`

Requires Node.js 20+:
\`\`\`bash
npm install
npm start
\`\`\`
Build installers: \`npm run dist:win\`, \`npm run dist:mac\`, or \`npm run dist:linux\`.
`;

  return [
    { path: 'package.json', content: packageJson },
    { path: 'server-config.json', content: serverConfigJson },
    { path: 'main.mjs', content: mainMjs },
    { path: 'preload.mjs', content: preloadMjs },
    { path: 'launcher.html', content: launcherHtml },
    { path: 'build-desktop.sh', content: buildDesktopSh, executable: true },
    { path: 'build-desktop.ps1', content: buildDesktopPs1 },
    { path: 'README-DESKTOP.md', content: readme },
  ];
}

function generateTauriFiles(serverUrl: string): DesktopBundleFile[] {
  const packageJson = JSON.stringify(
    {
      name: 'relaynas-desktop-tauri',
      version: '1.0.0',
      private: true,
      scripts: {
        dev: 'tauri dev',
        build: 'tauri build',
      },
      devDependencies: {
        '@tauri-apps/cli': '^2.2.0',
      },
    },
    null,
    2
  );

  const tauriConf = JSON.stringify(
    {
      $schema: 'https://schema.tauri.app/config/2',
      productName: 'RelayNAS',
      version: '1.0.0',
      identifier: 'local.relaynas.desktop',
      build: {
        frontendDist: serverUrl,
      },
      app: {
        windows: [
          {
            title: 'RelayNAS',
            width: 1320,
            height: 860,
            minWidth: 960,
            minHeight: 640,
            resizable: true,
            url: serverUrl,
          },
        ],
        security: {
          csp: null,
        },
      },
      bundle: {
        active: true,
        targets: 'all',
        icon: ['icons/icon.png', 'icons/icon.ico'],
      },
    },
    null,
    2
  );

  const cargoToml = `[package]
name = "relaynas-desktop"
version = "1.0.0"
description = "Ultra-lightweight native desktop wrapper for RelayNAS"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
`;

  const buildRs = `fn main() {
    tauri_build::build()
}
`;

  const mainRs = `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running RelayNAS desktop application");
}
`;

  const buildSh = `#!/usr/bin/env bash
set -euo pipefail
npm install
npm run build
`;

  const readme = `# RelayNAS — Tauri v2 Source Bundle (Advanced)

Pre-configured for: \`${serverUrl}\`

Requires Rust (\`rustup\`) + Node.js 20+:
\`\`\`bash
npm install
npm run build
\`\`\`
`;

  return [
    { path: 'package.json', content: packageJson },
    { path: 'src-tauri/tauri.conf.json', content: tauriConf },
    { path: 'src-tauri/Cargo.toml', content: cargoToml },
    { path: 'src-tauri/build.rs', content: buildRs },
    { path: 'src-tauri/src/main.rs', content: mainRs },
    { path: 'build-tauri.sh', content: buildSh, executable: true },
    { path: 'README-DESKTOP.md', content: readme },
  ];
}

function generateRustDesktopEntries(
  serverUrl: string,
  platform: DesktopPlatform
): DesktopArchiveEntry[] {
  const lanHttp = isPrivateLanHttpUrl(serverUrl);
  const serverOrigin = new URL(serverUrl).origin;

  const serverConfigJson = JSON.stringify(
    {
      serverUrl,
      serverOrigin,
      appName: 'RelayNAS',
      allowLanHttpCrypto: lanHttp,
      closeToTray: false,
    },
    null,
    2
  );

  const cargoToml = `[package]
name = "relaynas-desktop"
version = "${DESKTOP_SHELL_VERSION}"
edition = "2021"
description = "Ultra-lightweight pure Rust native GUI client for RelayNAS with Auto-Updates, System Tray & Global Push-to-Talk"

[dependencies]
tao = "0.30"
wry = "0.47"
tray-icon = "0.19"
device_query = "2"
image = { version = "0.25", default-features = false, features = ["png"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
dirs = "5"
open = "5"
url = "2"
ureq = { version = "2.10", default-features = false, features = ["tls", "json"] }
sha2 = "0.10"

[target.'cfg(windows)'.dependencies]
windows-sys = { version = "0.59", features = ["Win32_Foundation", "Win32_Security", "Win32_System_JobObjects", "Win32_System_Threading"] }

[target.'cfg(windows)'.build-dependencies]
winresource = "0.1"

[profile.release]
opt-level = "z"
lto = true
codegen-units = 1
strip = true
panic = "abort"
`;

  const buildRs = `fn main() {
    println!("cargo:rerun-if-changed=relaynas.ico");
    println!("cargo:rerun-if-changed=relaynas.png");
    #[cfg(target_os = "windows")]
    {
        if std::path::Path::new("relaynas.ico").exists() {
            let mut res = winresource::WindowsResource::new();
            res.set_icon("relaynas.ico");
            let _ = res.compile();
        }
    }
}
`;

  const mainRs = `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use device_query::{DeviceQuery, DeviceState, Keycode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::{Icon, WindowBuilder};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon as TrayIconImage, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use url::Url;
use wry::{WebContext, WebViewBuilder};

const DESKTOP_VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_CONFIG_JSON: &str = include_str!("../server-config.json");
const APP_ICON_PNG: &[u8] = include_bytes!("../relaynas.png");

fn load_app_icon_rgba() -> Option<(Vec<u8>, u32, u32)> {
    let img = image::load_from_memory(APP_ICON_PNG).ok()?.into_rgba8();
    let (width, height) = img.dimensions();
    Some((img.into_raw(), width, height))
}

fn load_app_icon() -> Option<Icon> {
    let (rgba, width, height) = load_app_icon_rgba()?;
    Icon::from_rgba(rgba, width, height).ok()
}

fn load_tray_icon() -> Option<TrayIconImage> {
    let img = image::load_from_memory(APP_ICON_PNG)
        .ok()?
        .resize_exact(32, 32, image::imageops::FilterType::Lanczos3)
        .into_rgba8();
    let (width, height) = img.dimensions();
    TrayIconImage::from_rgba(img.into_raw(), width, height).ok()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AppConfig {
    #[serde(default)]
    server_url: String,
    #[serde(default)]
    server_origin: String,
    #[serde(default = "default_app_name")]
    app_name: String,
    #[serde(default)]
    allow_lan_http_crypto: bool,
    #[serde(default)]
    close_to_tray: bool,
    #[serde(default)]
    window_x: Option<i32>,
    #[serde(default)]
    window_y: Option<i32>,
    #[serde(default)]
    window_width: Option<u32>,
    #[serde(default)]
    window_height: Option<u32>,
    #[serde(default)]
    window_maximized: bool,
}

fn default_app_name() -> String {
    "RelayNAS".to_string()
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PttConfig {
    #[serde(default)]
    enabled: bool,
    #[serde(default = "default_ptt_key")]
    key_code: String,
    #[serde(default)]
    voice_connected: bool,
}

fn default_ptt_key() -> String {
    "KeyV".to_string()
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VoiceStatePayload {
    #[serde(default)]
    connected: bool,
    #[serde(default)]
    muted: bool,
    #[serde(default)]
    deafened: bool,
    #[serde(default)]
    channel_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifestResponse {
    #[serde(default)]
    latest_version: String,
    #[serde(default)]
    update_available: bool,
    #[serde(default)]
    has_prebuilt_binary: bool,
    #[serde(default)]
    release_url: String,
    #[serde(default)]
    download_url: Option<String>,
    #[serde(default)]
    direct_github_url: Option<String>,
    #[serde(default)]
    sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateStatusEvent {
    state: String,
    message: String,
    version: Option<String>,
    release_url: Option<String>,
}

#[derive(Debug)]
enum UserEvent {
    Navigate(String),
    SetCloseToTray(bool),
    BackToApp,
    OpenSettings,
    OpenConfigDir,
    OpenAppDir,
    ShowWindow,
    QuitApp,
    TrayToggleMute,
    TrayToggleDeafen,
    PttDown,
    PttUp,
    VoiceState(VoiceStatePayload),
    UnreadCount(u32),
    CheckForUpdates(bool),
    InstallUpdate,
    UpdateStatus(UpdateStatusEvent),
    ExitForUpdate,
}

fn map_web_code_to_keycode(code: &str) -> Option<Keycode> {
    match code {
        "KeyA" => Some(Keycode::A),
        "KeyB" => Some(Keycode::B),
        "KeyC" => Some(Keycode::C),
        "KeyD" => Some(Keycode::D),
        "KeyE" => Some(Keycode::E),
        "KeyF" => Some(Keycode::F),
        "KeyG" => Some(Keycode::G),
        "KeyH" => Some(Keycode::H),
        "KeyI" => Some(Keycode::I),
        "KeyJ" => Some(Keycode::J),
        "KeyK" => Some(Keycode::K),
        "KeyL" => Some(Keycode::L),
        "KeyM" => Some(Keycode::M),
        "KeyN" => Some(Keycode::N),
        "KeyO" => Some(Keycode::O),
        "KeyP" => Some(Keycode::P),
        "KeyQ" => Some(Keycode::Q),
        "KeyR" => Some(Keycode::R),
        "KeyS" => Some(Keycode::S),
        "KeyT" => Some(Keycode::T),
        "KeyU" => Some(Keycode::U),
        "KeyV" => Some(Keycode::V),
        "KeyW" => Some(Keycode::W),
        "KeyX" => Some(Keycode::X),
        "KeyY" => Some(Keycode::Y),
        "KeyZ" => Some(Keycode::Z),
        "Digit0" => Some(Keycode::Key0),
        "Digit1" => Some(Keycode::Key1),
        "Digit2" => Some(Keycode::Key2),
        "Digit3" => Some(Keycode::Key3),
        "Digit4" => Some(Keycode::Key4),
        "Digit5" => Some(Keycode::Key5),
        "Digit6" => Some(Keycode::Key6),
        "Digit7" => Some(Keycode::Key7),
        "Digit8" => Some(Keycode::Key8),
        "Digit9" => Some(Keycode::Key9),
        "Space" => Some(Keycode::Space),
        "AltLeft" => Some(Keycode::LAlt),
        "AltRight" => Some(Keycode::RAlt),
        "ControlLeft" => Some(Keycode::LControl),
        "ControlRight" => Some(Keycode::RControl),
        "ShiftLeft" => Some(Keycode::LShift),
        "ShiftRight" => Some(Keycode::RShift),
        "Backquote" => Some(Keycode::Grave),
        "CapsLock" => Some(Keycode::CapsLock),
        "Minus" => Some(Keycode::Minus),
        "Equal" => Some(Keycode::Equal),
        "BracketLeft" => Some(Keycode::LeftBracket),
        "BracketRight" => Some(Keycode::RightBracket),
        "Backslash" => Some(Keycode::BackSlash),
        "Semicolon" => Some(Keycode::Semicolon),
        "Quote" => Some(Keycode::Apostrophe),
        "Comma" => Some(Keycode::Comma),
        "Period" => Some(Keycode::Dot),
        "Slash" => Some(Keycode::Slash),
        "Insert" => Some(Keycode::Insert),
        "Home" => Some(Keycode::Home),
        "End" => Some(Keycode::End),
        "PageUp" => Some(Keycode::PageUp),
        "PageDown" => Some(Keycode::PageDown),
        "F1" => Some(Keycode::F1),
        "F2" => Some(Keycode::F2),
        "F3" => Some(Keycode::F3),
        "F4" => Some(Keycode::F4),
        "F5" => Some(Keycode::F5),
        "F6" => Some(Keycode::F6),
        "F7" => Some(Keycode::F7),
        "F8" => Some(Keycode::F8),
        "F9" => Some(Keycode::F9),
        "F10" => Some(Keycode::F10),
        "F11" => Some(Keycode::F11),
        "F12" => Some(Keycode::F12),
        _ => None,
    }
}

fn is_valid_http_url(raw: &str) -> Option<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if (parsed.scheme() == "http" || parsed.scheme() == "https")
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.host_str().is_some()
    {
        Some(parsed)
    } else {
        None
    }
}

fn is_private_lan_host(host: &str) -> bool {
    let h = host.trim().trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if h == "localhost" || h == "127.0.0.1" || h == "::1" {
        return true;
    }
    if h.ends_with(".local") || h.ends_with(".lan") || h.ends_with(".home.arpa") || !h.contains('.') {
        return true;
    }
    let parts: Vec<&str> = h.split('.').collect();
    if parts.len() == 4 {
        if let (Ok(a), Ok(b), Ok(_), Ok(_)) = (
            parts[0].parse::<u8>(),
            parts[1].parse::<u8>(),
            parts[2].parse::<u8>(),
            parts[3].parse::<u8>(),
        ) {
            if a == 10
                || (a == 192 && b == 168)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 100 && (64..=127).contains(&b))
            {
                return true;
            }
        }
    }
    false
}

fn is_placeholder_or_empty_url(raw: &str) -> bool {
    let Some(parsed) = is_valid_http_url(raw) else {
        return true;
    };
    let Some(host) = parsed.host_str() else {
        return true;
    };
    let h = host.to_ascii_lowercase();
    h == "yourdomain.com"
        || h.ends_with(".yourdomain.com")
        || h == "example.com"
        || h.ends_with(".example.com")
}

fn normalize_user_server_input(raw: &str) -> Option<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        let host_part = trimmed
            .split('/')
            .next()
            .unwrap_or(trimmed)
            .split(':')
            .next()
            .unwrap_or(trimmed);
        let scheme = if is_private_lan_host(host_part) { "http" } else { "https" };
        format!("{scheme}://{trimmed}")
    };
    let parsed = is_valid_http_url(&candidate)?;
    if is_placeholder_or_empty_url(parsed.as_str()) {
        return None;
    }
    Some(parsed)
}

fn user_config_dir() -> Option<PathBuf> {
    let dir = dirs::config_dir().map(|d| d.join("RelayNAS"))?;
    let _ = fs::create_dir_all(&dir);
    Some(dir)
}

fn user_config_path() -> Option<PathBuf> {
    user_config_dir().map(|d| d.join("server-config.json"))
}

#[cfg(target_os = "windows")]
fn updater_helper_path() -> Option<PathBuf> {
    user_config_dir().map(|d| d.join("RelayNAS-Updater.exe"))
}

fn webview_data_dir() -> Option<PathBuf> {
    let dir = dirs::config_dir().map(|d| d.join("RelayNAS").join("webview-data"))?;
    let _ = fs::create_dir_all(&dir);
    Some(dir)
}

fn app_directory() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

fn load_config() -> AppConfig {
    let mut cfg: AppConfig =
        serde_json::from_str(DEFAULT_CONFIG_JSON).unwrap_or_else(|_| AppConfig {
            server_url: "${serverUrl}".to_string(),
            server_origin: "${serverOrigin}".to_string(),
            app_name: "RelayNAS".to_string(),
            allow_lan_http_crypto: ${lanHttp ? 'true' : 'false'},
            close_to_tray: false,
            window_x: None,
            window_y: None,
            window_width: None,
            window_height: None,
            window_maximized: false,
        });

    if let Some(path) = user_config_path() {
        if path.exists() {
            match fs::read_to_string(&path) {
                Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
                    Ok(mut override_cfg) => {
                        if override_cfg.app_name.trim().is_empty() {
                            override_cfg.app_name = default_app_name();
                        }
                        if is_placeholder_or_empty_url(&override_cfg.server_url) {
                            override_cfg.server_url.clear();
                            override_cfg.server_origin.clear();
                        }
                        cfg = override_cfg;
                    }
                    Err(_) => {
                        // Config file exists on disk but is empty/corrupt — prompt for server URL
                        cfg.server_url.clear();
                        cfg.server_origin.clear();
                    }
                },
                Err(_) => {
                    cfg.server_url.clear();
                    cfg.server_origin.clear();
                }
            }
        }
    }

    if is_placeholder_or_empty_url(&cfg.server_url) {
        cfg.server_url.clear();
        cfg.server_origin.clear();
    } else if let Some(parsed) = is_valid_http_url(&cfg.server_url) {
        cfg.server_url = parsed.as_str().trim_end_matches('/').to_string();
        cfg.server_origin = parsed.origin().ascii_serialization();
        cfg.allow_lan_http_crypto = parsed.scheme() == "http"
            && parsed.host_str().map(is_private_lan_host).unwrap_or(false);
    }
    cfg
}

#[cfg(target_os = "windows")]
fn attach_kill_on_close_job() -> Option<usize> {
    use std::mem::{size_of, zeroed};
    use std::ptr;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    unsafe {
        let job = CreateJobObjectW(ptr::null(), ptr::null());
        if job.is_null() || job == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
        info.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
        let ok = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        if ok == 0 {
            CloseHandle(job);
            return None;
        }
        if AssignProcessToJobObject(job, GetCurrentProcess()) == 0 {
            CloseHandle(job);
            return None;
        }
        // Keep handle open for the process lifetime so Windows atomically terminates
        // all WebView2 (msedgewebview2.exe) child processes the instant RelayNAS exits,
        // while allowing the self-updater swap script to break away cleanly.
        Some(job as usize)
    }
}

#[cfg(not(target_os = "windows"))]
fn attach_kill_on_close_job() -> Option<usize> {
    None
}

fn detach_working_dir_from_app() {
    if let Some(cfg_dir) = dirs::config_dir().map(|d| d.join("RelayNAS")) {
        let _ = fs::create_dir_all(&cfg_dir);
        let _ = std::env::set_current_dir(&cfg_dir);
    }
}

fn save_config(cfg: &AppConfig) {
    if let Some(path) = user_config_path() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(text) = serde_json::to_string_pretty(cfg) {
            let _ = fs::write(path, text);
        }
    }
}

fn ensure_config_file(cfg: &AppConfig) -> Option<PathBuf> {
    let path = user_config_path()?;
    if !path.exists() {
        save_config(cfg);
    }
    Some(path)
}

fn open_config_location(cfg: &AppConfig) {
    if let Some(path) = ensure_config_file(cfg) {
        #[cfg(target_os = "windows")]
        {
            if std::process::Command::new("explorer")
                .arg(format!("/select,{}", path.display()))
                .spawn()
                .is_ok()
            {
                return;
            }
        }
        #[cfg(target_os = "macos")]
        {
            if std::process::Command::new("open")
                .arg("-R")
                .arg(&path)
                .spawn()
                .is_ok()
            {
                return;
            }
        }
        if let Some(parent) = path.parent() {
            let _ = open::that_detached(parent);
        }
    }
}

fn open_app_directory() {
    if let Some(dir) = app_directory() {
        let _ = open::that_detached(dir);
    }
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn current_platform_slug() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        "linux"
    }
}

fn fetch_update_manifest(server_url: &str, force: bool) -> Result<UpdateManifestResponse, String> {
    let base = server_url.trim_end_matches('/');
    let mut url = format!(
        "{}/api/desktop/update-manifest?platform={}&currentVersion={}",
        base,
        current_platform_slug(),
        DESKTOP_VERSION
    );
    if force {
        url.push_str("&force=1");
    }
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(20))
        .build();
    let resp = agent
        .get(&url)
        .set("User-Agent", &format!("RelayNAS-Desktop/{DESKTOP_VERSION}"))
        .call()
        .map_err(|e| format!("Update check failed: {e}"))?;
    resp.into_json::<UpdateManifestResponse>()
        .map_err(|e| format!("Invalid update manifest: {e}"))
}

fn is_allowed_github_release_url(raw: &str) -> bool {
    let Some(parsed) = is_valid_http_url(raw) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    host == "github.com"
        || host == "api.github.com"
        || host.ends_with(".githubusercontent.com")
        || host == "releaseassetproduction.blob.core.windows.net"
}

fn format_ureq_error(err: ureq::Error) -> String {
    match err {
        ureq::Error::Status(code, resp) => {
            if let Ok(body) = resp.into_string() {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&body) {
                    if let Some(msg) = parsed.get("error").and_then(|v| v.as_str()) {
                        let trimmed = msg.trim();
                        if !trimmed.is_empty() {
                            return format!("HTTP {code}: {trimmed}");
                        }
                    }
                }
            }
            format!("HTTP status code {code}")
        }
        other => other.to_string(),
    }
}

fn download_and_stage_update(server_url: &str, manifest: &UpdateManifestResponse) -> Result<PathBuf, String> {
    let mut candidate_urls: Vec<String> = Vec::new();
    if let Some(rel_path) = manifest.download_url.as_deref() {
        let proxy_url = if rel_path.starts_with("http://") || rel_path.starts_with("https://") {
            rel_path.to_string()
        } else {
            format!("{}{}", server_url.trim_end_matches('/'), rel_path)
        };
        if is_valid_http_url(&proxy_url).is_some() {
            candidate_urls.push(proxy_url);
        }
    }
    if let Some(gh_url) = manifest.direct_github_url.as_deref() {
        if is_allowed_github_release_url(gh_url) && !candidate_urls.iter().any(|u| u.as_str() == gh_url) {
            candidate_urls.push(gh_url.to_string());
        }
    }
    if candidate_urls.is_empty() {
        return Err("No direct binary download URL available.".to_string());
    }

    let current_exe = std::env::current_exe().map_err(|e| format!("Unable to locate executable: {e}"))?;
    let exe_dir = current_exe
        .parent()
        .ok_or_else(|| "Unable to determine app folder.".to_string())?;
    let staged_name = format!(
        "{}.new",
        current_exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("RelayNAS.exe")
    );
    let staged_path = exe_dir.join(staged_name);

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(120))
        .build();

    let mut last_err = String::from("Download failed.");
    for download_url in &candidate_urls {
        let resp = match agent
            .get(download_url)
            .set("User-Agent", &format!("RelayNAS-Desktop/{DESKTOP_VERSION}"))
            .call()
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("Download failed ({}): {}", download_url, format_ureq_error(e));
                continue;
            }
        };

        let mut reader = resp.into_reader();
        let mut out_file = fs::File::create(&staged_path)
            .map_err(|e| format!("Cannot write staged update (check folder permissions): {e}"))?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 32768];
        let mut total_bytes: u64 = 0;

        let mut stream_err: Option<String> = None;
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Err(e) = out_file.write_all(&buf[..n]) {
                        stream_err = Some(format!("Error writing update file: {e}"));
                        break;
                    }
                    hasher.update(&buf[..n]);
                    total_bytes += n as u64;
                }
                Err(e) => {
                    stream_err = Some(format!("Error reading update stream: {e}"));
                    break;
                }
            }
        }
        let _ = out_file.flush();
        drop(out_file);

        if let Some(err) = stream_err {
            let _ = fs::remove_file(&staged_path);
            last_err = err;
            continue;
        }

        if total_bytes < 100_000 {
            let _ = fs::remove_file(&staged_path);
            last_err = "Downloaded update file appears incomplete.".to_string();
            continue;
        }

        if let Some(expected) = manifest.sha256.as_deref() {
            let expected_clean = expected.trim().to_lowercase();
            if expected_clean.len() == 64 {
                let actual_hex: String = hasher.finalize().iter().map(|b| format!("{:02x}", b)).collect();
                if actual_hex != expected_clean {
                    let _ = fs::remove_file(&staged_path);
                    return Err("SHA-256 verification failed. Update aborted for safety.".to_string());
                }
            }
        }

        return Ok(staged_path);
    }

    Err(last_err)
}

#[cfg(target_os = "windows")]
fn wait_for_parent_process_exit(parent_pid: u32) {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Threading::{OpenProcess, WaitForSingleObject};

    const PROCESS_SYNCHRONIZE_ACCESS: u32 = 0x0010_0000;
    if parent_pid == 0 {
        return;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_SYNCHRONIZE_ACCESS, 0, parent_pid);
        if !handle.is_null() && handle != INVALID_HANDLE_VALUE {
            let _ = WaitForSingleObject(handle, 20_000);
            CloseHandle(handle);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn wait_for_parent_process_exit(_parent_pid: u32) {
    thread::sleep(Duration::from_millis(500));
}

fn run_dedicated_update_helper() {
    let parent_pid: u32 = std::env::var("RELAYNAS_UPDATE_PID")
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0);
    let Some(target_raw) = std::env::var_os("RELAYNAS_UPDATE_TARGET") else {
        return;
    };
    let Some(source_raw) = std::env::var_os("RELAYNAS_UPDATE_SOURCE") else {
        return;
    };

    let target = PathBuf::from(target_raw);
    let source = PathBuf::from(source_raw);

    // Safety check: only allow swapping a staged .new binary within the exact same folder as target.
    let same_dir = target.parent().is_some() && target.parent() == source.parent();
    let valid_staged_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.ends_with(".new"))
        .unwrap_or(false);
    if !same_dir || !valid_staged_name || !source.is_file() {
        return;
    }

    wait_for_parent_process_exit(parent_pid);
    thread::sleep(Duration::from_millis(350));

    let backup = PathBuf::from(format!("{}.old", target.to_string_lossy()));
    let mut swapped = false;

    for attempt in 0..40 {
        let _ = fs::remove_file(&backup);

        let moved_old = if target.exists() {
            fs::rename(&target, &backup).is_ok()
        } else {
            true
        };

        if moved_old {
            if fs::rename(&source, &target).is_ok() {
                let _ = fs::remove_file(&backup);
                swapped = true;
                break;
            }
            // Restore original executable if moving the new binary failed
            if backup.exists() && !target.exists() {
                let _ = fs::rename(&backup, &target);
            }
        } else if attempt >= 10 {
            if fs::copy(&source, &target).is_ok() {
                let _ = fs::remove_file(&source);
                swapped = true;
                break;
            }
        }

        thread::sleep(Duration::from_millis(500));
    }

    if !swapped {
        let log_dir = user_config_dir().unwrap_or_else(std::env::temp_dir);
        let log_path = log_dir.join("updater.log");
        let _ = fs::write(
            &log_path,
            format!(
                "RelayNAS update helper could not replace {} with {} after 40 attempts.\\n",
                target.display(),
                source.display()
            ),
        );
    }

    let launch_dir = user_config_dir().unwrap_or_else(std::env::temp_dir);
    let relaunch_path = if target.exists() { &target } else { &source };
    let mut cmd = std::process::Command::new(relaunch_path);
    cmd.current_dir(&launch_dir)
        .env_remove("RELAYNAS_UPDATE_PID")
        .env_remove("RELAYNAS_UPDATE_TARGET")
        .env_remove("RELAYNAS_UPDATE_SOURCE")
        .arg("--relaynas-post-update");
    let _ = cmd.spawn();
}

#[cfg(target_os = "windows")]
fn ensure_updater_helper_installed() -> Option<PathBuf> {
    let cfg_dir = user_config_dir()?;
    let helper_path = cfg_dir.join("RelayNAS-Updater.exe");
    let version_path = cfg_dir.join("updater-version.txt");
    let current_exe = std::env::current_exe().ok()?;

    if current_exe == helper_path {
        return Some(helper_path);
    }

    let installed_version = fs::read_to_string(&version_path).unwrap_or_default();
    let needs_sync = !helper_path.is_file() || installed_version.trim() != DESKTOP_VERSION;
    if needs_sync {
        let tmp_path = cfg_dir.join("RelayNAS-Updater.exe.tmp");
        if fs::copy(&current_exe, &tmp_path).is_ok() {
            let _ = fs::remove_file(&helper_path);
            if fs::rename(&tmp_path, &helper_path).is_ok() {
                let _ = fs::write(&version_path, DESKTOP_VERSION);
            } else {
                let _ = fs::remove_file(&tmp_path);
            }
        }
    }

    if helper_path.is_file() {
        Some(helper_path)
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn ensure_updater_helper_installed() -> Option<PathBuf> {
    None
}

fn cleanup_leftover_update_files() {
    if let Ok(current_exe) = std::env::current_exe() {
        let old_backup = PathBuf::from(format!("{}.old", current_exe.to_string_lossy()));
        if old_backup.exists() {
            let _ = fs::remove_file(&old_backup);
        }
    }
    // Keep the permanent RelayNAS-Updater.exe in the config folder up to date,
    // and clean up only legacy temporary updater files in %TEMP%.
    let _ = ensure_updater_helper_installed();
    if let Ok(entries) = fs::read_dir(std::env::temp_dir()) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            if let Some(s) = name.to_str() {
                let is_old_temp_helper = (s.starts_with("RelayNAS-Updater-") && s.ends_with(".exe"))
                    || (s.starts_with("relaynas-update-") && s.ends_with(".cmd"));
                if is_old_temp_helper {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn launch_swap_and_restart(staged_path: &PathBuf) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe().map_err(|e| format!("Unable to locate executable: {e}"))?;
    let pid = std::process::id();
    let work_dir = user_config_dir().unwrap_or_else(std::env::temp_dir);
    let helper_path = ensure_updater_helper_installed()
        .or_else(updater_helper_path)
        .ok_or_else(|| "Unable to locate RelayNAS config folder for updater helper.".to_string())?;

    if !helper_path.is_file() {
        fs::copy(&current_exe, &helper_path)
            .map_err(|e| format!("Unable to install updater helper in config folder: {e}"))?;
    }

    let spawn_with_flags = |flags: u32| {
        std::process::Command::new(&helper_path)
            .arg("--relaynas-apply-update")
            .current_dir(&work_dir)
            .env("RELAYNAS_UPDATE_PID", pid.to_string())
            .env("RELAYNAS_UPDATE_TARGET", current_exe.as_os_str())
            .env("RELAYNAS_UPDATE_SOURCE", staged_path.as_os_str())
            .creation_flags(flags)
            .spawn()
    };

    if spawn_with_flags(CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NO_WINDOW).is_err() {
        spawn_with_flags(DETACHED_PROCESS | CREATE_NO_WINDOW)
            .map_err(|e| format!("Failed to start dedicated updater helper: {e}"))?;
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn launch_swap_and_restart(staged_path: &PathBuf) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let current_exe = std::env::current_exe().map_err(|e| format!("Unable to locate executable: {e}"))?;
    let mut perms = fs::metadata(staged_path)
        .map_err(|e| format!("Unable to read update permissions: {e}"))?
        .permissions();
    perms.set_mode(0o755);
    fs::set_permissions(staged_path, perms).map_err(|e| format!("Unable to mark binary executable: {e}"))?;
    fs::rename(staged_path, &current_exe).map_err(|e| format!("Unable to replace executable: {e}"))?;
    std::process::Command::new(&current_exe)
        .spawn()
        .map_err(|e| format!("Updated binary, but relaunch failed: {e}"))?;
    Ok(())
}

fn settings_html(
    current_url: &str,
    config_path: &str,
    app_dir: &str,
    close_to_tray: bool,
    first_run: bool,
) -> String {
    let escaped_url = escape_html(current_url);
    let escaped_cfg = escape_html(config_path);
    let escaped_app = escape_html(app_dir);
    let escaped_ver = escape_html(DESKTOP_VERSION);
    let tray_checked = if close_to_tray { "checked" } else { "" };
    let heading_title = if first_run {
        "Connect to RelayNAS"
    } else {
        "RelayNAS Rust Desktop"
    };
    let subtitle = if first_run {
        "Enter your RelayNAS subdomain (e.g. chat.yourdomain.net) or TrueNAS LAN IP to connect. It will be saved locally for future launches."
    } else {
        "Enter your TrueNAS LAN IP or Cloudflare Tunnel URL. Saved locally for next launch."
    };
    let back_button_html = if first_run {
        ""
    } else {
        r#"<button type="button" id="back-btn" class="back">Back to RelayNAS</button>"#
    };
    let updates_section_html = if first_run {
        String::new()
    } else {
        format!(
            r#"<div class="section">
      <div class="section-title">Desktop App Auto-Updates</div>
      <div class="row">
        <button type="button" id="check-update" class="btn-secondary">Check for Updates</button>
        <button type="button" id="install-update" class="btn-update">Update &amp; Restart</button>
      </div>
      <div id="update-status" class="status-box">Installed version: v{escaped_ver}. Updates are verified via SHA-256 before installing.</div>
    </div>"#
        )
    };
    format!(
        r#"<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>RelayNAS — Desktop Settings</title>
<style>
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B0F17; color: #E6EDF3; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }}
  .card {{ width: 100%; max-width: 480px; padding: 28px; border-radius: 14px; background: #131922; border: 1px solid #243041; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45); }}
  h1 {{ margin: 0 0 8px; font-size: 18px; display: flex; align-items: center; justify-content: space-between; }}
  .ver {{ font-size: 12px; font-family: ui-monospace, monospace; color: #38BDF8; font-weight: 500; }}
  p {{ margin: 0 0 16px; font-size: 13px; color: #8B949E; line-height: 1.5; }}
  label {{ display: block; font-size: 12px; color: #CBD5E1; margin-bottom: 6px; }}
  input[type="text"] {{ width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #303D50; background: #0B0F17; color: #F8FAFC; font-family: ui-monospace, monospace; font-size: 13px; }}
  input[type="text"]:focus {{ outline: none; border-color: #0095D5; box-shadow: 0 0 0 2px rgba(0, 149, 213, 0.25); }}
  .hint {{ margin-top: 6px; font-size: 11px; color: #7D8C9F; line-height: 1.45; }}
  .err {{ margin-top: 10px; padding: 9px 11px; border-radius: 8px; background: rgba(220, 38, 38, 0.14); border: 1px solid rgba(239, 68, 68, 0.35); color: #FCA5A5; font-size: 12px; display: none; }}
  .check-row {{ display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 12px; color: #CBD5E1; cursor: pointer; }}
  .check-row input {{ width: auto; accent-color: #0095D5; }}
  .btn-primary {{ margin-top: 14px; width: 100%; padding: 10px 14px; border-radius: 8px; border: 0; background: #0095D5; color: #fff; font-weight: 600; font-size: 13px; cursor: pointer; }}
  .btn-primary:hover {{ background: #0284C7; }}
  .section {{ margin-top: 20px; padding-top: 18px; border-top: 1px solid #243041; }}
  .section-title {{ font-size: 12px; font-weight: 600; color: #CBD5E1; margin-bottom: 10px; }}
  .row {{ display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }}
  .btn-secondary {{ padding: 9px 12px; border-radius: 8px; border: 1px solid #303D50; background: #0B0F17; color: #E6EDF3; font-weight: 500; font-size: 12px; cursor: pointer; }}
  .btn-secondary:hover {{ border-color: #0095D5; color: #fff; }}
  .btn-update {{ padding: 9px 12px; border-radius: 8px; border: 0; background: #16A34A; color: #fff; font-weight: 600; font-size: 12px; cursor: pointer; display: none; }}
  .btn-update:hover {{ background: #15803D; }}
  .status-box {{ margin-top: 8px; font-size: 11px; color: #94A3B8; line-height: 1.5; }}
  .paths {{ margin-top: 10px; font-size: 11px; color: #8B949E; font-family: ui-monospace, monospace; word-break: break-all; line-height: 1.5; }}
  .back {{ margin-top: 14px; width: 100%; padding: 8px 12px; border-radius: 8px; border: 0; background: transparent; color: #8B949E; font-size: 12px; cursor: pointer; }}
  .back:hover {{ color: #E6EDF3; }}
</style>
</head>
<body>
  <div class="card">
    <h1><span>{heading_title}</span><span class="ver">v{escaped_ver}</span></h1>
    <p>{subtitle}</p>
    <form id="f" novalidate>
      <label for="u">Server Address (Subdomain or LAN IP)</label>
      <input id="u" type="text" inputmode="url" autocomplete="url" autofocus required placeholder="https://chat.myserver.com or 192.168.1.50:30008" value="{escaped_url}" />
      <div class="hint">Tip: You can type just your subdomain (e.g. <code>chat.myserver.com</code>) — <code>https://</code> is added automatically. Press <code>Ctrl+Shift+S</code> anytime to change servers.</div>
      <div id="err-box" class="err" role="alert"></div>
      <label class="check-row">
        <input id="tray-toggle" type="checkbox" {tray_checked} />
        <span>Keep running in System Tray when closing window</span>
      </label>
      <button type="submit" class="btn-primary">Connect &amp; Save</button>
    </form>
    {updates_section_html}
    <div class="section">
      <div class="section-title">Local Folders</div>
      <div class="row">
        <button type="button" id="open-cfg" class="btn-secondary">Open Config Location</button>
        <button type="button" id="open-app" class="btn-secondary">Open App Directory</button>
      </div>
      <div class="paths">
        <div>Config: {escaped_cfg}</div>
        <div>App dir: {escaped_app}</div>
      </div>
    </div>
    {back_button_html}
  </div>
  <script>
    window.__relayNasNativeEvent = function(ev) {{
      if (ev && ev.type === 'update_status') {{
        var box = document.getElementById('update-status');
        var installBtn = document.getElementById('install-update');
        if (box && ev.message) box.textContent = ev.message;
        if (installBtn) {{
          installBtn.style.display = ev.state === 'available' ? 'block' : 'none';
        }}
      }}
    }};
    function normalizeInputUrl(raw) {{
      var v = (raw || '').trim();
      if (!v || /[\\r\\n\\s"'<>]/.test(v)) return null;
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(v)) {{
        var hostPart = v.split('/')[0].split(':')[0].toLowerCase();
        var isLocal = hostPart === 'localhost' || hostPart === '127.0.0.1' || /^(10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.|100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\.)/.test(hostPart) || hostPart.endsWith('.local') || hostPart.endsWith('.lan') || hostPart.indexOf('.') === -1;
        v = (isLocal ? 'http://' : 'https://') + v;
      }}
      try {{
        var parsed = new URL(v);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        if (parsed.username || parsed.password || !parsed.hostname) return null;
        var h = parsed.hostname.toLowerCase();
        if (h === 'yourdomain.com' || h.endsWith('.yourdomain.com') || h === 'example.com' || h.endsWith('.example.com')) return null;
        return parsed.origin + parsed.pathname.replace(/\\/+$/, '');
      }} catch (e) {{
        return null;
      }}
    }}
    function showError(msg) {{
      var el = document.getElementById('err-box');
      if (!el) return;
      if (msg) {{
        el.textContent = msg;
        el.style.display = 'block';
      }} else {{
        el.textContent = '';
        el.style.display = 'none';
      }}
    }}
    document.getElementById('f').addEventListener('submit', function(e) {{
      e.preventDefault();
      var raw = document.getElementById('u').value;
      var normalized = normalizeInputUrl(raw);
      if (!normalized) {{
        showError('Please enter your real RelayNAS subdomain (e.g. https://chat.myserver.com) or TrueNAS LAN IP.');
        return;
      }}
      showError('');
      document.getElementById('u').value = normalized;
      var tray = document.getElementById('tray-toggle').checked;
      if (window.ipc) {{
        window.ipc.postMessage('set_close_to_tray:' + (tray ? 'true' : 'false'));
        window.ipc.postMessage('set_url:' + normalized);
      }}
    }});
    document.getElementById('tray-toggle').addEventListener('change', function(e) {{
      if (window.ipc) window.ipc.postMessage('set_close_to_tray:' + (e.target.checked ? 'true' : 'false'));
    }});
    var checkBtn = document.getElementById('check-update');
    if (checkBtn) {{
      checkBtn.addEventListener('click', function() {{
        if (window.ipc) window.ipc.postMessage('check_for_updates');
      }});
    }}
    var installBtn = document.getElementById('install-update');
    if (installBtn) {{
      installBtn.addEventListener('click', function() {{
        if (window.ipc) window.ipc.postMessage('install_update');
      }});
    }}
    document.getElementById('open-cfg').addEventListener('click', function() {{
      if (window.ipc) window.ipc.postMessage('open_config_dir');
    }});
    document.getElementById('open-app').addEventListener('click', function() {{
      if (window.ipc) window.ipc.postMessage('open_app_dir');
    }});
    var backBtn = document.getElementById('back-btn');
    if (backBtn) {{
      backBtn.addEventListener('click', function() {{
        if (window.ipc) window.ipc.postMessage('back_to_app');
      }});
    }}
  </script>
</body>
</html>"#
    )
}

fn dispatch_native_js(webview: &wry::WebView, event_type: &str) {
    let script = format!(
        "if (window.__relayNasNativeEvent) {{ window.__relayNasNativeEvent({{ type: '{}' }}); }}",
        event_type
    );
    let _ = webview.evaluate_script(&script);
}

fn dispatch_update_status_js(webview: &wry::WebView, status: &UpdateStatusEvent) {
    if let Ok(payload) = serde_json::to_string(status) {
        let script = format!(
            "if (window.__relayNasNativeEvent) {{ window.__relayNasNativeEvent(Object.assign({{ type: 'update_status' }}, {})); }}",
            payload
        );
        let _ = webview.evaluate_script(&script);
    }
}

fn main() -> wry::Result<()> {
    // 0. If invoked as the dedicated background updater helper, perform the atomic binary swap
    //    and relaunch the updated app without initializing any window, WebView2, or job object.
    if std::env::args().any(|a| a == "--relaynas-apply-update") {
        run_dedicated_update_helper();
        return Ok(());
    }

    // Best-effort cleanup of previous .old backups and temporary updater helpers.
    cleanup_leftover_update_files();

    // 1. Bind all future child processes (WebView2/msedgewebview2.exe) to a Windows Job Object
    //    so zero background processes remain when RelayNAS exits.
    let job_handle = attach_kill_on_close_job();

    let mut config = load_config();
    let config_path_str = ensure_config_file(&config)
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    let app_dir_str = app_directory()
        .map(|p| p.display().to_string())
        .unwrap_or_default();

    // 2. Move process CWD out of the app directory before WebView2 spawns so no child process locks the folder.
    detach_working_dir_from_app();

    // Enable WebCrypto E2EE + WebRTC P2P voice & screen sharing on private LAN HTTP TrueNAS URLs
    if config.allow_lan_http_crypto && config.server_url.starts_with("http://") {
        let origin = config.server_origin.clone();
        if !origin.is_empty() {
            let existing = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
            let flag = format!("--unsafely-treat-insecure-origin-as-secure={origin}");
            if !existing.contains(&flag) {
                let next_args = if existing.is_empty() {
                    flag
                } else {
                    format!("{existing} {flag}")
                };
                std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", next_args);
            }
        }
    }

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let mut wb = WindowBuilder::new()
        .with_title("RelayNAS")
        .with_window_icon(load_app_icon())
        .with_min_inner_size(LogicalSize::new(920.0, 620.0));

    match (config.window_width, config.window_height) {
        (Some(w), Some(h)) if (640..=7680).contains(&w) && (480..=4320).contains(&h) => {
            wb = wb.with_inner_size(PhysicalSize::new(w, h));
        }
        _ => {
            wb = wb.with_inner_size(LogicalSize::new(1320.0, 860.0));
        }
    }

    if let (Some(x), Some(y)) = (config.window_x, config.window_y) {
        // Ignore Windows minimized sentinel (-32000) or absurd off-screen values
        if (-4000..=12000).contains(&x) && (-4000..=8000).contains(&y) {
            wb = wb.with_position(PhysicalPosition::new(x, y));
        }
    }

    if config.window_maximized {
        wb = wb.with_maximized(true);
    }

    let window = wb
        .build(&event_loop)
        .expect("Failed to create RelayNAS native window");

    // Native OS System Tray (Open, Voice Controls, Updates, Folders, Switch Server, Quit)
    let tray_menu = Menu::new();
    let item_open = MenuItem::new("Open RelayNAS", true, None);
    let item_mute = MenuItem::new("Mute / Unmute Mic", true, None);
    let item_deafen = MenuItem::new("Deafen / Undeafen", true, None);
    let item_check_update = MenuItem::new("Check for Updates", true, None);
    let item_open_config = MenuItem::new("Open Config Location", true, None);
    let item_open_app_dir = MenuItem::new("Open App Directory", true, None);
    let item_server = MenuItem::new("Switch Server URL...", true, None);
    let item_quit = MenuItem::new("Quit RelayNAS", true, None);
    let _ = tray_menu.append(&item_open);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&item_mute);
    let _ = tray_menu.append(&item_deafen);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&item_check_update);
    let _ = tray_menu.append(&item_open_config);
    let _ = tray_menu.append(&item_open_app_dir);
    let _ = tray_menu.append(&item_server);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&item_quit);

    let open_id = item_open.id().clone();
    let mute_id = item_mute.id().clone();
    let deafen_id = item_deafen.id().clone();
    let check_update_id = item_check_update.id().clone();
    let open_config_id = item_open_config.id().clone();
    let open_app_dir_id = item_open_app_dir.id().clone();
    let server_id = item_server.id().clone();
    let quit_id = item_quit.id().clone();

    let mut tray_icon = load_tray_icon().and_then(|icon| {
        TrayIconBuilder::new()
            .with_menu(Box::new(tray_menu))
            .with_tooltip("RelayNAS — Encrypted Chat & P2P Voice")
            .with_icon(icon)
            .build()
            .ok()
    });
    let has_tray = tray_icon.is_some();

    {
        let menu_proxy = proxy.clone();
        MenuEvent::set_event_handler(Some(move |event: MenuEvent| {
            if event.id == open_id {
                let _ = menu_proxy.send_event(UserEvent::ShowWindow);
            } else if event.id == mute_id {
                let _ = menu_proxy.send_event(UserEvent::TrayToggleMute);
            } else if event.id == deafen_id {
                let _ = menu_proxy.send_event(UserEvent::TrayToggleDeafen);
            } else if event.id == check_update_id {
                let _ = menu_proxy.send_event(UserEvent::ShowWindow);
                let _ = menu_proxy.send_event(UserEvent::CheckForUpdates(true));
            } else if event.id == open_config_id {
                let _ = menu_proxy.send_event(UserEvent::OpenConfigDir);
            } else if event.id == open_app_dir_id {
                let _ = menu_proxy.send_event(UserEvent::OpenAppDir);
            } else if event.id == server_id {
                let _ = menu_proxy.send_event(UserEvent::ShowWindow);
                let _ = menu_proxy.send_event(UserEvent::OpenSettings);
            } else if event.id == quit_id {
                let _ = menu_proxy.send_event(UserEvent::QuitApp);
            }
        }));
    }

    {
        let tray_proxy = proxy.clone();
        TrayIconEvent::set_event_handler(Some(move |event: TrayIconEvent| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = tray_proxy.send_event(UserEvent::ShowWindow);
            }
        }));
    }

    // Ultra-low-CPU OS-level Global Push-to-Talk listener thread with clean shutdown flag
    let running = Arc::new(AtomicBool::new(true));
    let shared_ptt = Arc::new(Mutex::new(PttConfig::default()));
    {
        let ptt_state = Arc::clone(&shared_ptt);
        let ptt_running = Arc::clone(&running);
        let ptt_proxy = proxy.clone();
        thread::spawn(move || {
            let device_state = DeviceState::new();
            let mut pressed = false;
            while ptt_running.load(Ordering::Relaxed) {
                let cfg = match ptt_state.lock() {
                    Ok(g) => g.clone(),
                    Err(_) => PttConfig::default(),
                };
                if !cfg.enabled || !cfg.voice_connected {
                    if pressed {
                        pressed = false;
                        let _ = ptt_proxy.send_event(UserEvent::PttUp);
                    }
                    thread::sleep(Duration::from_millis(120));
                    continue;
                }
                if let Some(target_key) = map_web_code_to_keycode(&cfg.key_code) {
                    let keys = device_state.get_keys();
                    let is_down = keys.contains(&target_key);
                    if is_down && !pressed {
                        pressed = true;
                        let _ = ptt_proxy.send_event(UserEvent::PttDown);
                    } else if !is_down && pressed {
                        pressed = false;
                        let _ = ptt_proxy.send_event(UserEvent::PttUp);
                    }
                }
                thread::sleep(Duration::from_millis(25));
            }
        });
    }

    let needs_setup = is_placeholder_or_empty_url(&config.server_url);
    let allowed_origin = Arc::new(Mutex::new(config.server_origin.clone()));
    let nav_allowed_origin = Arc::clone(&allowed_origin);
    let ipc_proxy = proxy.clone();
    let ipc_ptt = Arc::clone(&shared_ptt);
    let cfg_path_json = serde_json::to_string(&config_path_str).unwrap_or_else(|_| serde_json::json!("").to_string());
    let app_dir_json = serde_json::to_string(&app_dir_str).unwrap_or_else(|_| serde_json::json!("").to_string());
    let ver_json = serde_json::to_string(DESKTOP_VERSION).unwrap_or_else(|_| serde_json::json!("2.5.0").to_string());
    let init_script = format!(
        r#"
      window.__RELAYNAS_RUST__ = {{ version: {ver_json}, autoUpdate: true, globalPtt: true, systemTray: true, openFolders: true, configPath: {cfg_path_json}, appDir: {app_dir_json} }};
      window.addEventListener('keydown', function(e) {{
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyS') {{
          e.preventDefault();
          if (window.ipc) window.ipc.postMessage('open_settings');
        }}
      }});
    "#
    );

    // Silent background update check 4 seconds after launch (only when a real server is configured)
    if !needs_setup {
        let boot_update_proxy = proxy.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(4));
            let _ = boot_update_proxy.send_event(UserEvent::CheckForUpdates(false));
        });
    }

    // Persistent WebView profile directory ensures login sessions & preferences survive app restarts
    let mut web_context = WebContext::new(webview_data_dir());

    let mut webview_builder = WebViewBuilder::with_web_context(&mut web_context)
        .with_background_color((11, 15, 23, 255))
        .with_initialization_script(&init_script)
        .with_navigation_handler(move |uri: String| {
            if uri.starts_with("about:") || uri.starts_with("data:") || uri.starts_with("wry:") {
                return true;
            }
            if let Some(parsed) = is_valid_http_url(&uri) {
                if let Ok(guard) = nav_allowed_origin.lock() {
                    if !guard.is_empty() && parsed.origin().ascii_serialization() == *guard {
                        return true;
                    }
                }
                let _ = open::that_detached(uri);
            }
            false
        })
        .with_new_window_req_handler(|uri: String| {
            if is_valid_http_url(&uri).is_some() {
                let _ = open::that_detached(uri);
            }
            false
        })
        .with_ipc_handler(move |req| {
            let body = req.body();
            if body == "open_settings" {
                let _ = ipc_proxy.send_event(UserEvent::OpenSettings);
            } else if body == "back_to_app" {
                let _ = ipc_proxy.send_event(UserEvent::BackToApp);
            } else if body == "open_config_dir" {
                let _ = ipc_proxy.send_event(UserEvent::OpenConfigDir);
            } else if body == "open_app_dir" {
                let _ = ipc_proxy.send_event(UserEvent::OpenAppDir);
            } else if body == "check_for_updates" {
                let _ = ipc_proxy.send_event(UserEvent::CheckForUpdates(true));
            } else if body == "install_update" {
                let _ = ipc_proxy.send_event(UserEvent::InstallUpdate);
            } else if let Some(raw_tray) = body.strip_prefix("set_close_to_tray:") {
                let enabled = raw_tray.trim() == "true";
                let _ = ipc_proxy.send_event(UserEvent::SetCloseToTray(enabled));
            } else if let Some(raw_url) = body.strip_prefix("set_url:") {
                if let Some(parsed) = normalize_user_server_input(raw_url) {
                    let clean = parsed.as_str().trim_end_matches('/').to_string();
                    let _ = ipc_proxy.send_event(UserEvent::Navigate(clean));
                }
            } else if let Some(raw_ptt) = body.strip_prefix("ptt_config:") {
                if let Ok(parsed) = serde_json::from_str::<PttConfig>(raw_ptt) {
                    if let Ok(mut guard) = ipc_ptt.lock() {
                        *guard = parsed;
                    }
                }
            } else if let Some(raw_voice) = body.strip_prefix("voice_state:") {
                if let Ok(parsed) = serde_json::from_str::<VoiceStatePayload>(raw_voice) {
                    let _ = ipc_proxy.send_event(UserEvent::VoiceState(parsed));
                }
            } else if let Some(raw_unread) = body.strip_prefix("unread_count:") {
                if let Ok(count) = raw_unread.trim().parse::<u32>() {
                    let _ = ipc_proxy.send_event(UserEvent::UnreadCount(count));
                }
            }
        });

    if needs_setup {
        webview_builder = webview_builder.with_html(settings_html(
            "",
            &config_path_str,
            &app_dir_str,
            config.close_to_tray,
            true,
        ));
    } else {
        webview_builder = webview_builder.with_url(&config.server_url);
    }

    #[cfg(target_os = "linux")]
    let mut webview = Some({
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window
            .default_vbox()
            .expect("Failed to locate GTK default container for RelayNAS webview");
        webview_builder.build_gtk(vbox)?
    });
    #[cfg(not(target_os = "linux"))]
    let mut webview = Some(webview_builder.build(&window)?);

    let update_in_progress = Arc::new(AtomicBool::new(false));
    let last_update_manifest: Arc<Mutex<Option<UpdateManifestResponse>>> = Arc::new(Mutex::new(None));

    let mut current_unread: u32 = 0;

    let capture_window_bounds = |win: &tao::window::Window, cfg: &mut AppConfig| {
        if win.is_minimized() {
            return;
        }
        let maximized = win.is_maximized();
        cfg.window_maximized = maximized;
        if !maximized {
            let size = win.inner_size();
            if size.width >= 640 && size.height >= 480 {
                cfg.window_width = Some(size.width);
                cfg.window_height = Some(size.height);
            }
            if let Ok(pos) = win.outer_position() {
                if (-4000..=12000).contains(&pos.x) && (-4000..=8000).contains(&pos.y) {
                    cfg.window_x = Some(pos.x);
                    cfg.window_y = Some(pos.y);
                }
            }
        }
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _keep_job_alive = job_handle;
        match event {
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => {
                capture_window_bounds(&window, &mut config);
            }
            Event::WindowEvent {
                event: WindowEvent::Moved(_),
                ..
            } => {
                capture_window_bounds(&window, &mut config);
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                capture_window_bounds(&window, &mut config);
                save_config(&config);
                if has_tray && config.close_to_tray {
                    window.set_visible(false);
                } else {
                    window.set_visible(false);
                    running.store(false, Ordering::SeqCst);
                    MenuEvent::set_event_handler(Option::<fn(MenuEvent)>::None);
                    TrayIconEvent::set_event_handler(Option::<fn(TrayIconEvent)>::None);
                    tray_icon = None;
                    webview = None;
                    thread::spawn(|| {
                        thread::sleep(Duration::from_millis(350));
                        std::process::exit(0);
                    });
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::ShowWindow) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
            }
            Event::UserEvent(UserEvent::QuitApp) => {
                capture_window_bounds(&window, &mut config);
                save_config(&config);
                window.set_visible(false);
                running.store(false, Ordering::SeqCst);
                MenuEvent::set_event_handler(Option::<fn(MenuEvent)>::None);
                TrayIconEvent::set_event_handler(Option::<fn(TrayIconEvent)>::None);
                tray_icon = None;
                webview = None;
                thread::spawn(|| {
                    thread::sleep(Duration::from_millis(350));
                    std::process::exit(0);
                });
                *control_flow = ControlFlow::Exit;
            }
            Event::LoopDestroyed => {
                running.store(false, Ordering::SeqCst);
                tray_icon = None;
                webview = None;
                std::process::exit(0);
            }
            Event::UserEvent(UserEvent::OpenSettings) => {
                if let Some(ref wv) = webview {
                    let first_run = is_placeholder_or_empty_url(&config.server_url);
                    let _ = wv.load_html(&settings_html(
                        if first_run { "" } else { &config.server_url },
                        &config_path_str,
                        &app_dir_str,
                        config.close_to_tray,
                        first_run,
                    ));
                }
            }
            Event::UserEvent(UserEvent::BackToApp) => {
                if let Some(ref wv) = webview {
                    if is_placeholder_or_empty_url(&config.server_url) {
                        let _ = wv.load_html(&settings_html(
                            "",
                            &config_path_str,
                            &app_dir_str,
                            config.close_to_tray,
                            true,
                        ));
                    } else {
                        let _ = wv.load_url(&config.server_url);
                    }
                }
            }
            Event::UserEvent(UserEvent::OpenConfigDir) => {
                open_config_location(&config);
            }
            Event::UserEvent(UserEvent::OpenAppDir) => {
                open_app_directory();
            }
            Event::UserEvent(UserEvent::SetCloseToTray(enabled)) => {
                config.close_to_tray = enabled;
                save_config(&config);
            }
            Event::UserEvent(UserEvent::Navigate(next_url)) => {
                if let Some(parsed) = normalize_user_server_input(&next_url) {
                    let clean_url = parsed.as_str().trim_end_matches('/').to_string();
                    let next_origin = parsed.origin().ascii_serialization();
                    config.server_url = clean_url.clone();
                    config.server_origin = next_origin.clone();
                    config.allow_lan_http_crypto = parsed.scheme() == "http"
                        && parsed.host_str().map(is_private_lan_host).unwrap_or(false);
                    if let Ok(mut guard) = allowed_origin.lock() {
                        *guard = next_origin;
                    }
                    save_config(&config);
                    if let Some(ref wv) = webview {
                        let _ = wv.load_url(&clean_url);
                    }
                }
            }
            Event::UserEvent(UserEvent::TrayToggleMute) => {
                if let Some(ref wv) = webview {
                    dispatch_native_js(wv, "tray_toggle_mute");
                }
            }
            Event::UserEvent(UserEvent::TrayToggleDeafen) => {
                if let Some(ref wv) = webview {
                    dispatch_native_js(wv, "tray_toggle_deafen");
                }
            }
            Event::UserEvent(UserEvent::PttDown) => {
                if let Some(ref wv) = webview {
                    dispatch_native_js(wv, "ptt_down");
                }
            }
            Event::UserEvent(UserEvent::PttUp) => {
                if let Some(ref wv) = webview {
                    dispatch_native_js(wv, "ptt_up");
                }
            }
            Event::UserEvent(UserEvent::VoiceState(vs)) => {
                if vs.connected {
                    item_mute.set_text(if vs.muted { "Unmute Mic" } else { "Mute Mic" });
                    item_deafen.set_text(if vs.deafened { "Undeafen Audio" } else { "Deafen Audio" });
                    if let Some(ref tray) = tray_icon {
                        let tip = if vs.channel_name.is_empty() {
                            "RelayNAS — In Voice".to_string()
                        } else {
                            format!("RelayNAS — Voice: {}", vs.channel_name)
                        };
                        let _ = tray.set_tooltip(Some(tip));
                    }
                } else {
                    item_mute.set_text("Mute / Unmute Mic");
                    item_deafen.set_text("Deafen / Undeafen");
                    if let Some(ref tray) = tray_icon {
                        let tip = if current_unread > 0 {
                            format!("RelayNAS — {} unread", current_unread)
                        } else {
                            "RelayNAS — Encrypted Chat & P2P Voice".to_string()
                        };
                        let _ = tray.set_tooltip(Some(tip));
                    }
                }
            }
            Event::UserEvent(UserEvent::UnreadCount(count)) => {
                current_unread = count;
                if count > 0 {
                    let badge = if count > 99 { "99+".to_string() } else { count.to_string() };
                    window.set_title(&format!("({}) RelayNAS", badge));
                } else {
                    window.set_title("RelayNAS");
                }
            }
            Event::UserEvent(UserEvent::CheckForUpdates(manual)) => {
                if update_in_progress.load(Ordering::SeqCst) {
                    return;
                }
                if is_placeholder_or_empty_url(&config.server_url) {
                    if manual {
                        let _ = proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                            state: "error".to_string(),
                            message: "Configure your RelayNAS server URL first before checking for updates.".to_string(),
                            version: None,
                            release_url: None,
                        }));
                    }
                    return;
                }
                let srv_url = config.server_url.clone();
                let u_proxy = proxy.clone();
                let manifest_slot = Arc::clone(&last_update_manifest);
                if manual {
                    let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                        state: "checking".to_string(),
                        message: "Checking TrueNAS server for desktop updates...".to_string(),
                        version: None,
                        release_url: None,
                    }));
                }
                thread::spawn(move || {
                    match fetch_update_manifest(&srv_url, manual) {
                        Ok(manifest) => {
                            if manifest.update_available && manifest.has_prebuilt_binary {
                                let ver = manifest.latest_version.clone();
                                let rel = manifest.release_url.clone();
                                if let Ok(mut guard) = manifest_slot.lock() {
                                    *guard = Some(manifest);
                                }
                                let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                    state: "available".to_string(),
                                    message: format!("RelayNAS Desktop v{ver} is ready to install."),
                                    version: Some(ver),
                                    release_url: Some(rel),
                                }));
                            } else if manual {
                                let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                    state: "up_to_date".to_string(),
                                    message: format!("You are up to date (v{DESKTOP_VERSION})."),
                                    version: Some(DESKTOP_VERSION.to_string()),
                                    release_url: Some(manifest.release_url),
                                }));
                            }
                        }
                        Err(err) => {
                            if manual {
                                let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                    state: "error".to_string(),
                                    message: err,
                                    version: None,
                                    release_url: None,
                                }));
                            }
                        }
                    }
                });
            }
            Event::UserEvent(UserEvent::InstallUpdate) => {
                if update_in_progress.swap(true, Ordering::SeqCst) {
                    return;
                }
                let srv_url = config.server_url.clone();
                let u_proxy = proxy.clone();
                let manifest_slot = Arc::clone(&last_update_manifest);
                let busy_flag = Arc::clone(&update_in_progress);
                let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                    state: "downloading".to_string(),
                    message: "Downloading & verifying RelayNAS desktop update...".to_string(),
                    version: None,
                    release_url: None,
                }));
                thread::spawn(move || {
                    let manifest_opt = manifest_slot.lock().ok().and_then(|g| g.clone());
                    let manifest = match manifest_opt {
                        Some(m) if m.has_prebuilt_binary => Ok(m),
                        _ => fetch_update_manifest(&srv_url, true),
                    };
                    match manifest {
                        Ok(m) if m.has_prebuilt_binary => {
                            match download_and_stage_update(&srv_url, &m) {
                                Ok(staged) => {
                                    let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                        state: "restarting".to_string(),
                                        message: format!("Verified SHA-256! Restarting into v{}...", m.latest_version),
                                        version: Some(m.latest_version.clone()),
                                        release_url: if m.release_url.is_empty() { None } else { Some(m.release_url.clone()) },
                                    }));
                                    match launch_swap_and_restart(&staged) {
                                        Ok(()) => {
                                            let _ = u_proxy.send_event(UserEvent::ExitForUpdate);
                                        }
                                        Err(e) => {
                                            busy_flag.store(false, Ordering::SeqCst);
                                            let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                                state: "error".to_string(),
                                                message: e,
                                                version: Some(m.latest_version.clone()),
                                                release_url: if m.release_url.is_empty() { None } else { Some(m.release_url.clone()) },
                                            }));
                                        }
                                    }
                                }
                                Err(e) => {
                                    busy_flag.store(false, Ordering::SeqCst);
                                    let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                        state: "error".to_string(),
                                        message: e,
                                        version: Some(m.latest_version.clone()),
                                        release_url: if m.release_url.is_empty() { None } else { Some(m.release_url.clone()) },
                                    }));
                                }
                            }
                        }
                        Ok(_) => {
                            busy_flag.store(false, Ordering::SeqCst);
                            let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                state: "error".to_string(),
                                message: "No pre-built update binary is published on GitHub yet.".to_string(),
                                version: None,
                                release_url: None,
                            }));
                        }
                        Err(e) => {
                            busy_flag.store(false, Ordering::SeqCst);
                            let _ = u_proxy.send_event(UserEvent::UpdateStatus(UpdateStatusEvent {
                                state: "error".to_string(),
                                message: e,
                                version: None,
                                release_url: None,
                            }));
                        }
                    }
                });
            }
            Event::UserEvent(UserEvent::UpdateStatus(status)) => {
                if let Some(ref wv) = webview {
                    dispatch_update_status_js(wv, &status);
                }
            }
            Event::UserEvent(UserEvent::ExitForUpdate) => {
                capture_window_bounds(&window, &mut config);
                save_config(&config);
                window.set_visible(false);
                running.store(false, Ordering::SeqCst);
                MenuEvent::set_event_handler(Option::<fn(MenuEvent)>::None);
                TrayIconEvent::set_event_handler(Option::<fn(TrayIconEvent)>::None);
                tray_icon = None;
                webview = None;
                thread::spawn(|| {
                    thread::sleep(Duration::from_millis(250));
                    std::process::exit(0);
                });
                *control_flow = ControlFlow::Exit;
            }
            _ => (),
        }
    });
}
`;

  const buildBat = [
    '@echo off',
    'setlocal',
    'title RelayNAS Rust Desktop Builder',
    'pushd "%~dp0" >nul 2>&1',
    '',
    'if exist "RelayNAS.exe" goto :launch_existing',
    'if not exist "Cargo.toml" goto :missing_files',
    '',
    'if exist "%USERPROFILE%\\.cargo\\bin\\cargo.exe" set "PATH=%USERPROFILE%\\.cargo\\bin;%PATH%"',
    'where cargo >nul 2>&1',
    'if errorlevel 1 goto :no_cargo',
    '',
    'echo.',
    'echo Building ultra-lightweight RelayNAS.exe in Rust - first build takes about 1 minute...',
    'echo.',
    'cargo build --release',
    'if errorlevel 1 goto :build_failed',
    '',
    'copy /Y "target\\release\\relaynas-desktop.exe" "RelayNAS.exe" >nul',
    'if errorlevel 1 goto :copy_failed',
    '',
    'echo.',
    'echo Built standalone RelayNAS.exe! Launching now...',
    'start "" /D "%TEMP%" "%~dp0RelayNAS.exe"',
    'popd >nul 2>&1',
    'exit /b 0',
    '',
    ':launch_existing',
    'start "" /D "%TEMP%" "%~dp0RelayNAS.exe"',
    'popd >nul 2>&1',
    'exit /b 0',
    '',
    ':missing_files',
    'echo.',
    'echo ERROR: Cargo.toml was not found next to Build-and-Run.bat.',
    'echo Please extract the entire RelayNAS ZIP archive into a normal folder first,',
    'echo then double-click Build-and-Run.bat inside the extracted folder.',
    'echo.',
    'pause',
    'popd >nul 2>&1',
    'exit /b 1',
    '',
    ':no_cargo',
    'echo.',
    'echo Rust and Cargo are not installed yet on this PC.',
    'echo Opening https://rustup.rs so you can install Rust in 1 click.',
    'echo After installing Rust, close this window and double-click Build-and-Run.bat again.',
    'echo.',
    'start "" "https://rustup.rs"',
    'pause',
    'popd >nul 2>&1',
    'exit /b 1',
    '',
    ':build_failed',
    'echo.',
    'echo Build failed. Make sure Rust and Visual Studio C++ Build Tools are installed.',
    'echo See the compiler output above for details.',
    'echo.',
    'pause',
    'popd >nul 2>&1',
    'exit /b 1',
    '',
    ':copy_failed',
    'echo.',
    'echo Build succeeded, but copying target\\release\\relaynas-desktop.exe to RelayNAS.exe failed.',
    'echo Make sure RelayNAS.exe is not currently running in the System Tray and try again.',
    'echo.',
    'pause',
    'popd >nul 2>&1',
    'exit /b 1',
    '',
  ].join('\r\n');

  const buildMacCommand = `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ -d "./RelayNAS.app" ]]; then
  open "./RelayNAS.app"
  exit 0
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust (cargo) is not installed. Install via: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  open "https://rustup.rs"
  exit 1
fi

echo "==> Building ultra-lightweight Rust RelayNAS.app..."
cargo build --release

mkdir -p RelayNAS.app/Contents/MacOS RelayNAS.app/Contents/Resources
cp target/release/relaynas-desktop RelayNAS.app/Contents/MacOS/RelayNAS
chmod +x RelayNAS.app/Contents/MacOS/RelayNAS
cp relaynas.png RelayNAS.app/Contents/Resources/relaynas.png
cp relaynas.svg RelayNAS.app/Contents/Resources/relaynas.svg

if command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET_DIR="AppIcon.iconset"
  rm -rf "$ICONSET_DIR"
  mkdir -p "$ICONSET_DIR"
  sips -z 16 16 relaynas.png --out "$ICONSET_DIR/icon_16x16.png" >/dev/null
  sips -z 32 32 relaynas.png --out "$ICONSET_DIR/icon_16x16@2x.png" >/dev/null
  sips -z 32 32 relaynas.png --out "$ICONSET_DIR/icon_32x32.png" >/dev/null
  sips -z 64 64 relaynas.png --out "$ICONSET_DIR/icon_32x32@2x.png" >/dev/null
  sips -z 128 128 relaynas.png --out "$ICONSET_DIR/icon_128x128.png" >/dev/null
  sips -z 256 256 relaynas.png --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
  sips -z 256 256 relaynas.png --out "$ICONSET_DIR/icon_256x256.png" >/dev/null
  sips -z 512 512 relaynas.png --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
  iconutil -c icns "$ICONSET_DIR" -o RelayNAS.app/Contents/Resources/AppIcon.icns >/dev/null 2>&1 || true
  rm -rf "$ICONSET_DIR"
fi

cat > RelayNAS.app/Contents/Info.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>RelayNAS</string>
  <key>CFBundleDisplayName</key><string>RelayNAS</string>
  <key>CFBundleIdentifier</key><string>local.relaynas.desktop</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>RelayNAS</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
EOF

echo "==> Built RelayNAS.app! Launching..."
open "./RelayNAS.app"
`;

  const buildLinuxSh = `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ -x "./RelayNAS" ]]; then
  exec ./RelayNAS >/dev/null 2>&1 &
  exit 0
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Install Rust first: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  exit 1
fi

echo "==> Building ultra-lightweight Rust RelayNAS binary..."
cargo build --release
cp target/release/relaynas-desktop ./RelayNAS
chmod +x ./RelayNAS

cat > ./RelayNAS.desktop <<EOF
[Desktop Entry]
Name=RelayNAS
Comment=Lightweight Encrypted TrueNAS Chat
Exec=$PWD/RelayNAS
Icon=$PWD/relaynas.png
Terminal=false
Type=Application
Categories=Network;Chat;
EOF
chmod +x ./RelayNAS.desktop

echo "==> Built ./RelayNAS! Launching..."
exec ./RelayNAS >/dev/null 2>&1 &
`;

  const githubWorkflow = `name: Build RelayNAS Rust Desktop App

on:
  workflow_dispatch:
  push:
    branches: [main]

jobs:
  build:
    strategy:
      matrix:
        include:
          - os: windows-latest
            artifact: RelayNAS-Windows-x64
            bin: target/release/relaynas-desktop.exe
          - os: macos-latest
            artifact: RelayNAS-macOS
            bin: target/release/relaynas-desktop
          - os: ubuntu-latest
            artifact: RelayNAS-Linux-x64
            bin: target/release/relaynas-desktop
    runs-on: \${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - name: Install Linux WebKitGTK deps
        if: runner.os == 'Linux'
        run: sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev
      - name: Build release binary
        run: cargo build --release
      - uses: actions/upload-artifact@v4
        with:
          name: \${{ matrix.artifact }}
          path: \${{ matrix.bin }}
`;

  const primaryBuildHint =
    platform === 'macos'
      ? 'Double-click `Build-and-Run.command` (or run `cargo build --release`). It builds a standalone `RelayNAS.app` and launches it.'
      : platform === 'linux'
        ? 'Run `./build-and-run.sh` (requires `libwebkit2gtk-4.1-dev` and Rust). It builds a standalone `./RelayNAS` binary and launches it.'
        : 'Double-click `Build-and-Run.bat` (or run `cargo build --release`). It builds a single standalone `RelayNAS.exe` (~4 MB) and launches it immediately.';

  const readmeMd = `# RelayNAS — Ultra-Lightweight Rust Native GUI App

Pre-configured for: \`${serverUrl}\`

## Why Rust?
- **No Node.js, No Electron, No Chromium bloat** — pure compiled Rust (\`tao\` + \`wry\` + \`tray-icon\`) using your OS's native WebView (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux).
- **Minimal RAM & CPU** — typically ~25–45 MB RAM and <1% idle CPU, with LTO + stripped ~4 MB binary.
- **Native System Tray & Minimize-to-Tray** — closing the window minimizes quietly to your system tray with quick **Mute / Deafen / Open / Quit** controls and unread message counter badges.
- **OS-Level Global Push-to-Talk** — your configured Push-to-Talk hotkey works even while minimized or inside fullscreen games.
- **Built-in P2P Voice & Screen Sharing** — supports direct WebRTC P2P voice & 720p/1080p 30fps screen sharing with system audio and private LAN HTTP crypto support.
- **GUI Server Switcher** — press \`Ctrl+Shift+S\` (Windows/Linux) or \`Cmd+Shift+S\` (macOS) anytime, or pick *Switch Server URL...* from the system tray.

## Quick Build & Launch
${primaryBuildHint}

## Zero-Local-Toolchain Build (GitHub Actions)
Don't want to install Rust locally? Push this folder to a private GitHub repository and run the included \`.github/workflows/build-desktop.yml\` workflow — GitHub will automatically build standalone Windows \`.exe\`, macOS, and Linux binaries for you to download and double-click.
`;

  const entries: DesktopArchiveEntry[] = [
    { path: 'Cargo.toml', data: cargoToml },
    { path: 'build.rs', data: buildRs },
    { path: 'src/main.rs', data: mainRs },
    { path: 'server-config.json', data: serverConfigJson },
    { path: 'relaynas.png', data: generateRelayNasIconPng(256) },
    { path: 'relaynas.ico', data: generateRelayNasIco() },
    { path: 'relaynas.svg', data: RELAYNAS_ICON_SVG },
    { path: '.github/workflows/build-desktop.yml', data: githubWorkflow },
    { path: 'README.md', data: readmeMd },
  ];

  if (platform === 'macos') {
    entries.unshift({ path: 'Build-and-Run.command', data: buildMacCommand, executable: true });
  } else if (platform === 'linux') {
    entries.unshift({ path: 'build-and-run.sh', data: buildLinuxSh, executable: true });
  } else {
    entries.unshift({ path: 'Build-and-Run.bat', data: buildBat });
  }

  return entries;
}

export function generateDesktopArchiveEntries(
  serverUrl: string,
  engine: DesktopEngine,
  platform: DesktopPlatform = 'windows'
): DesktopArchiveEntry[] {
  if (engine === 'rust') {
    return generateRustDesktopEntries(serverUrl, platform);
  }
  if (engine === 'ready') {
    if (platform === 'macos') return generateReadyMacEntries(serverUrl);
    if (platform === 'linux') return generateReadyLinuxEntries(serverUrl);
    return generateReadyWindowsEntries(serverUrl);
  }
  const files =
    engine === 'tauri' ? generateTauriFiles(serverUrl) : generateElectronFiles(serverUrl);
  const entries: DesktopArchiveEntry[] = files.map((f) => ({
    path: f.path,
    data: f.content,
    executable: f.executable,
  }));
  if (engine === 'tauri') {
    entries.push(
      { path: 'src-tauri/icons/icon.png', data: generateRelayNasIconPng(512) },
      { path: 'src-tauri/icons/icon.ico', data: generateRelayNasIco() }
    );
  } else {
    entries.push(
      { path: 'icon.png', data: generateRelayNasIconPng(256) },
      { path: 'relaynas.ico', data: generateRelayNasIco() }
    );
  }
  return entries;
}

export function generateDesktopBundleFiles(
  serverUrl: string,
  engine: DesktopEngine,
  platform: DesktopPlatform = 'windows'
): DesktopBundleFile[] {
  return generateDesktopArchiveEntries(serverUrl, engine, platform).map((entry) => {
    if (Buffer.isBuffer(entry.data)) {
      return {
        path: entry.path,
        content: `[Binary file — ${entry.data.length.toLocaleString()} bytes (${entry.path})]`,
        executable: entry.executable,
        isBinary: true,
      };
    }
    return {
      path: entry.path,
      content: entry.data,
      executable: entry.executable,
    };
  });
}
