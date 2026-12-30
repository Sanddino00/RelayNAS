import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNER_COLOR_PRESETS,
  PROFILE_FONTS,
  buildBannerGradient,
  getProfileFontFamily,
  getProfileFontOption,
  normalizeOptionalHexColor,
  normalizeProfileFont,
} from './profileCustomization';

describe('profileCustomization', () => {
  it('exposes curated profile fonts with unique IDs and valid fontFamily strings', () => {
    assert.ok(PROFILE_FONTS.length >= 6);
    const ids = new Set(PROFILE_FONTS.map((f) => f.id));
    assert.equal(ids.size, PROFILE_FONTS.length);
    for (const f of PROFILE_FONTS) {
      assert.ok(f.fontFamily.length > 3);
      assert.ok(f.label.length > 0);
    }
  });

  it('normalizes valid and invalid font IDs safely', () => {
    assert.equal(normalizeProfileFont('serif'), 'serif');
    assert.equal(normalizeProfileFont('  MONO '), 'mono');
    assert.equal(normalizeProfileFont('pixel'), 'pixel');
    assert.equal(normalizeProfileFont('handwritten'), 'handwritten');
    assert.equal(normalizeProfileFont('not-a-font'), 'default');
    assert.equal(normalizeProfileFont(null), 'default');
    assert.equal(normalizeProfileFont(123), 'default');
  });

  it('returns undefined fontFamily for default and real family for custom fonts', () => {
    assert.equal(getProfileFontFamily('default'), undefined);
    assert.equal(getProfileFontFamily('invalid'), undefined);
    assert.ok(getProfileFontFamily('mono')?.includes('JetBrains Mono'));
    assert.ok(getProfileFontFamily('serif')?.includes('Playfair Display'));
    assert.equal(getProfileFontOption('pixel').label, 'Silkscreen');
  });

  it('validates optional hex banner colors strictly', () => {
    assert.equal(normalizeOptionalHexColor('#0095d5'), '#0095D5');
    assert.equal(normalizeOptionalHexColor('  #abcdef '), '#ABCDEF');
    assert.equal(normalizeOptionalHexColor('#fff'), null);
    assert.equal(normalizeOptionalHexColor('red'), null);
    assert.equal(normalizeOptionalHexColor('javascript:alert(1)'), null);
    assert.equal(normalizeOptionalHexColor(''), null);
    assert.ok(BANNER_COLOR_PRESETS.every((c) => normalizeOptionalHexColor(c) !== null));
  });

  it('builds a clean banner gradient using bannerColor or fallback', () => {
    const custom = buildBannerGradient('#7C3AED', '#0095D5');
    assert.ok(custom.includes('#7C3AED'));
    const fallback = buildBannerGradient(null, '#10B981');
    assert.ok(fallback.includes('#10B981'));
    const safeDefault = buildBannerGradient('invalid', 'also-invalid');
    assert.ok(safeDefault.includes('#0095D5'));
  });
});
