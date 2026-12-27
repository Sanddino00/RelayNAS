import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_PRESETS,
  filterThemePresets,
  getDefaultTheme,
} from './theme';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  assert.match(clean, /^[0-9a-fA-F]{6}$/, `Invalid 6-digit hex color: ${hex}`);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('THEME_PRESETS preserves original defaults, adds new dark and light themes, and uses unique IDs/names', () => {
  assert.ok(THEME_PRESETS.length >= 15);
  assert.equal(getDefaultTheme().id, 'truenas-slate');

  const ids = new Set(THEME_PRESETS.map((t) => t.id));
  const names = new Set(THEME_PRESETS.map((t) => t.name));
  assert.equal(ids.size, THEME_PRESETS.length, 'Theme IDs must be unique');
  assert.equal(names.size, THEME_PRESETS.length, 'Theme names must be unique');

  // Preserve original 6 preset IDs
  for (const originalId of [
    'truenas-slate',
    'midnight-obsidian',
    'emerald-zfs',
    'nordic-frost',
    'amber-studio',
    'crisp-daylight',
  ]) {
    assert.ok(ids.has(originalId), `Expected original theme ${originalId} to remain available`);
  }

  const dark = filterThemePresets('dark');
  const light = filterThemePresets('light');
  assert.equal(dark.length + light.length, THEME_PRESETS.length);
  assert.equal(filterThemePresets('all').length, THEME_PRESETS.length);
  assert.ok(dark.length >= 10);
  assert.ok(light.length >= 4);
});

test('every theme preset meets WCAG AA text contrast across primary surfaces', () => {
  const newAccentIds = new Set([
    'discord-ash',
    'oled-pitch',
    'ocean-abyss',
    'amethyst-dusk',
    'crimson-velvet',
    'forest-moss',
    'warm-parchment',
    'lavender-mist',
    'rose-quartz',
  ]);

  for (const preset of THEME_PRESETS) {
    // Validate all hex properties parse cleanly
    for (const key of [
      'bgMain',
      'bgSidebar',
      'bgRail',
      'bgSurface',
      'bgElevated',
      'accent',
      'accentHover',
      'textPrimary',
      'textSecondary',
      'textMuted',
    ] as const) {
      hexToRgb(preset[key]);
    }

    const mainContrast = contrastRatio(preset.textPrimary, preset.bgMain);
    const sidebarContrast = contrastRatio(preset.textPrimary, preset.bgSidebar);
    const surfaceContrast = contrastRatio(preset.textPrimary, preset.bgSurface);
    const secondaryContrast = contrastRatio(preset.textSecondary, preset.bgMain);

    assert.ok(
      mainContrast >= 7.0,
      `${preset.name}: textPrimary on bgMain contrast ${mainContrast.toFixed(2)} < 7.0`
    );
    assert.ok(
      sidebarContrast >= 7.0,
      `${preset.name}: textPrimary on bgSidebar contrast ${sidebarContrast.toFixed(2)} < 7.0`
    );
    assert.ok(
      surfaceContrast >= 7.0,
      `${preset.name}: textPrimary on bgSurface contrast ${surfaceContrast.toFixed(2)} < 7.0`
    );
    assert.ok(
      secondaryContrast >= 4.5,
      `${preset.name}: textSecondary on bgMain contrast ${secondaryContrast.toFixed(2)} < 4.5`
    );

    if (newAccentIds.has(preset.id)) {
      const whiteOnAccent = contrastRatio('#FFFFFF', preset.accent);
      assert.ok(
        whiteOnAccent >= 4.4,
        `${preset.name}: white text on accent contrast ${whiteOnAccent.toFixed(2)} < 4.4`
      );
    }
  }
});
