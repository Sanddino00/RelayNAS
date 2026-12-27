import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APPEARANCE_PREFS,
  detectAllowedBackgroundMimeFromBytes,
  hexToRgba,
  resolveEffectiveAppearance,
  sanitizeClientAppearancePrefs,
  sanitizeServerThemeConfig,
} from './appearance';
import type { ServerThemeColors, ServerThemeConfig } from './types';

const SAMPLE_LOCAL_COLORS: ServerThemeColors = {
  bgMain: '#0E1116',
  bgSidebar: '#12161E',
  bgRail: '#0B0D12',
  bgSurface: '#141922',
  bgElevated: '#1D2533',
  accent: '#0095D5',
  accentHover: '#0082BA',
  textPrimary: '#E6EDF3',
  textSecondary: '#B8C4D4',
  textMuted: '#7D8C9F',
  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  isLight: false,
};

const SAMPLE_SERVER_COLORS: ServerThemeColors = {
  presetId: 'crimson-velvet',
  bgMain: '#140E11',
  bgSidebar: '#1B1216',
  bgRail: '#0E090B',
  bgSurface: '#22161B',
  bgElevated: '#2E1E25',
  accent: '#E11D48',
  accentHover: '#BE123C',
  textPrimary: '#FAF2F4',
  textSecondary: '#D8C0C7',
  textMuted: '#9E828B',
  borderSubtle: 'rgba(255, 228, 235, 0.09)',
  isLight: false,
};

test('detectAllowedBackgroundMimeFromBytes validates PNG, JPEG, GIF, WebP, WebM, MP4 and rejects HTML/SVG', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  assert.equal(detectAllowedBackgroundMimeFromBytes(png, 'image/png'), 'image/png');

  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
  assert.equal(detectAllowedBackgroundMimeFromBytes(gif, 'image/gif'), 'image/gif');

  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0, 0, 0]);
  assert.equal(detectAllowedBackgroundMimeFromBytes(webm, 'video/webm'), 'video/webm');

  const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.equal(detectAllowedBackgroundMimeFromBytes(mp4, 'video/mp4'), 'video/mp4');

  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(detectAllowedBackgroundMimeFromBytes(svgBytes, 'image/png'), null);
});

test('sanitizeServerThemeConfig clamps numeric ranges and rejects malicious IDs or invalid colors', () => {
  const clean = sanitizeServerThemeConfig({
    enabled: true,
    colors: SAMPLE_SERVER_COLORS,
    backgroundId: 'bg_1234567890ab',
    backgroundMimeType: 'video/mp4',
    backgroundDim: 5.5,
    backgroundBlur: -10,
    panelOpacity: 0.1,
  });
  assert.ok(clean);
  assert.equal(clean.backgroundDim, 0.9);
  assert.equal(clean.backgroundBlur, 0);
  assert.equal(clean.panelOpacity, 0.4);
  assert.equal(clean.backgroundId, 'bg_1234567890ab');
  assert.equal(clean.backgroundMimeType, 'video/mp4');

  const traversal = sanitizeServerThemeConfig({
    enabled: true,
    colors: { ...SAMPLE_SERVER_COLORS, accent: 'javascript:alert(1)' },
    backgroundId: '../etc/passwd',
    backgroundMimeType: 'text/html',
  });
  assert.ok(traversal);
  assert.equal(traversal.colors, null);
  assert.equal(traversal.backgroundId, null);
  assert.equal(traversal.backgroundMimeType, null);
});

test('resolveEffectiveAppearance applies server theme in server view, falls back in DMs or when opted out', () => {
  const localPrefs = sanitizeClientAppearancePrefs({
    ...DEFAULT_APPEARANCE_PREFS,
    hasLocalWallpaper: true,
    localWallpaperKind: 'video',
    localWallpaperMimeType: 'video/mp4',
    localWallpaperName: 'rain.mp4',
    messageLayout: 'glass',
    cornerRadiusPx: 16,
    allowServerThemes: true,
  });

  const serverTheme: ServerThemeConfig = {
    enabled: true,
    colors: SAMPLE_SERVER_COLORS,
    backgroundId: 'bg_abcdef123456',
    backgroundMimeType: 'image/gif',
    backgroundDim: 0.55,
    backgroundBlur: 4,
    panelOpacity: 0.72,
  };

  // Viewing server with server themes enabled
  const inServer = resolveEffectiveAppearance(SAMPLE_LOCAL_COLORS, localPrefs, serverTheme, true);
  assert.equal(inServer.usingServerTheme, true);
  assert.equal(inServer.colors.accent, '#E11D48');
  assert.equal(inServer.wallpaperSource, 'server');
  assert.equal(inServer.wallpaperKind, 'image');
  assert.equal(inServer.serverBackgroundId, 'bg_abcdef123456');
  assert.equal(inServer.messageLayout, 'glass');
  assert.equal(inServer.cornerRadiusPx, 16);

  // Viewing DMs switches back to local theme & local video wallpaper
  const inDm = resolveEffectiveAppearance(SAMPLE_LOCAL_COLORS, localPrefs, serverTheme, false);
  assert.equal(inDm.usingServerTheme, false);
  assert.equal(inDm.colors.accent, '#0095D5');
  assert.equal(inDm.wallpaperSource, 'local');
  assert.equal(inDm.wallpaperKind, 'video');

  // Opting out of server themes keeps personal PC theme & wallpaper inside servers too
  const optedOut = resolveEffectiveAppearance(
    SAMPLE_LOCAL_COLORS,
    { ...localPrefs, allowServerThemes: false },
    serverTheme,
    true
  );
  assert.equal(optedOut.usingServerTheme, false);
  assert.equal(optedOut.wallpaperSource, 'local');
  assert.equal(optedOut.colors.accent, '#0095D5');

  assert.equal(hexToRgba('#0E1116', 0.78), 'rgba(14, 17, 22, 0.780)');
});
