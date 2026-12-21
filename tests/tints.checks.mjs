import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TINT,
  TINT_IDS,
  TINTS,
  fillOf,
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
});
