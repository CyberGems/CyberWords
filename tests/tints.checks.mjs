import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BRAND_ICON_PALETTES,
  DEFAULT_TINT,
  TINT_IDS,
  TINT_VAR_NAMES,
  TINTS,
  fillOf,
  getBrandPalette,
  tintFaceOf,
  tintVars,
} from '../frontend/src/lib/tints.ts';

const FACES = ['cyberwords', 'gray', 'light'];

const hslToRgb = (value) => {
  const [h, s, l] = value.split(/\s+/).map((part) => parseFloat(part));
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
};

const luminance = ([r, g, b]) => {
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const lab = ([r8, g8, b8]) => {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = lin(r8);
  const g = lin(g8);
  const b = lin(b8);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};

const deltaE = (a, b) => {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

describe('CyberWords accent tints', () => {
  it('keeps Cyan first and default, and includes Silver last', () => {
    assert.equal(DEFAULT_TINT, 'cyan');
    assert.equal(TINT_IDS[0], 'cyan');
    assert.equal(TINT_IDS[TINT_IDS.length - 1], 'silver');
    assert.equal(TINT_IDS.length, 10, 'the suite standard is ten tints');
  });

  it('carries its label on every solid fill', () => {
    for (const face of FACES) {
      for (const tint of TINTS) {
        const vars = tintVars(tint.id, face);
        const ratio = contrast(hslToRgb(vars['--primary-fill']), hslToRgb(vars['--primary-foreground']));
        assert.ok(ratio >= 4.5, `${tint.id} on ${face} carries its label at ${ratio.toFixed(2)}:1`);
      }
    }
  });

  it('keeps every pair of tints visibly apart on each face', () => {
    // Two swatches that differ only in name are a trap: the colour is the whole
    // control. The floor is the one SUITE-TINTS.md sets (CIE Lab distance 20).
    for (const face of FACES) {
      for (let i = 0; i < TINTS.length; i += 1) {
        for (let j = i + 1; j < TINTS.length; j += 1) {
          const distance = deltaE(hslToRgb(fillOf(TINTS[i], face)), hslToRgb(fillOf(TINTS[j], face)));
          assert.ok(
            distance >= 20,
            `${TINTS[i].id}/${TINTS[j].id} on ${face} are only ${distance.toFixed(1)} apart`,
          );
        }
      }
    }
  });

  it('applies active tint tokens on Gray and falls back unknown ids to Cyan', () => {
    const fallback = tintVars('unknown-tint', 'gray');
    assert.deepEqual(fallback, tintVars('cyan', 'gray'));
    assert.equal(fallback['--primary-foreground'], '220 8% 16%');

    const silverGray = tintVars('silver', 'gray');
    assert.equal(silverGray['--primary'], '220 7% 73%');
    assert.equal(silverGray['--primary-rgb'], '181, 185, 191');
    assert.equal(silverGray['--ring'], '220 7% 73%');
  });

  it('maps theme modes to the expected face', () => {
    assert.equal(tintFaceOf('cyberwords', false), 'cyberwords');
    assert.equal(tintFaceOf('gray', true), 'gray');
    assert.equal(tintFaceOf('light', true), 'light');
    assert.equal(tintFaceOf('system', true), 'cyberwords');
    assert.equal(tintFaceOf('system', false), 'light');
  });

  it('emits calibrated brand icon tokens and monochrome gray/silver', () => {
    const hexColor = /^#[0-9a-f]{6}$/;
    for (const face of FACES) {
      for (const tint of TINTS) {
        const vars = tintVars(tint.id, face);
        const palette = getBrandPalette(tint.id, face);
        assert.deepEqual(palette, BRAND_ICON_PALETTES[face][tint.id]);
        for (const name of TINT_VAR_NAMES) {
          assert.ok(vars[name], `${tint.id} on ${face} is missing ${name}`);
        }
        for (const key of ['--brand-base', '--brand-mid', '--brand-bright', '--brand-tab', '--brand-line']) {
          assert.match(vars[key], hexColor, `${tint.id} on ${face} ${key} must be #rrggbb`);
        }
        assert.equal(
          vars['--brand-wordmark-suffix'],
          `color-mix(in srgb, ${palette.bright} 55%, hsl(var(--foreground)))`,
        );
      }
    }
    assert.deepEqual(getBrandPalette('silver', 'gray'), {
      base: '#1c1c1c',
      mid: '#8e8e8e',
      bright: '#c2c2c2',
      tab: '#d6d6d6',
      line: '#e2e2e2',
    });
  });

  it('keeps the CSS fallback brand tokens in sync with the cyan palette', () => {
    const css = fs.readFileSync(new URL('../frontend/src/index.css', import.meta.url), 'utf8');
    const blocks = {
      light: /:root,\s*\.light\s*\{([\s\S]*?)\n {2}\}/,
      gray: /\.gray\s*\{([\s\S]*?)\n {2}\}/,
      cyberwords: /\.cyberwords\s*\{([\s\S]*?)\n {2}\}/,
    };
    const tokens = ['--donate-heart', '--tray-pin-fill-fallback', '--tray-pin-ink', '--tray-pin-dark'];
    for (const face of FACES) {
      const block = blocks[face].exec(css);
      assert.ok(block, `index.css is missing the ${face} theme block`);
      const palette = BRAND_ICON_PALETTES[face].cyan;
      for (const key of ['base', 'mid', 'bright', 'tab', 'line']) {
        const found = new RegExp(`--brand-${key}:\\s*(#[0-9a-fA-F]{6});`).exec(block[1]);
        assert.ok(found, `${face} is missing --brand-${key}`);
        assert.equal(
          found[1].toLowerCase(),
          palette[key].toLowerCase(),
          `${face} --brand-${key} drifted from BRAND_ICON_PALETTES`,
        );
      }
      for (const token of tokens) {
        assert.match(block[1], new RegExp(`${token}:\\s*[^;]+;`), `${face} is missing ${token}`);
      }
    }
  });
});
