import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TINT,
  TINT_IDS,
  tintFaceOf,
  tintVars,
} from '../frontend/src/lib/tints.ts';

describe('CyberWords accent tints', () => {
  it('keeps Cyan first and default, and includes Silver last', () => {
    assert.equal(DEFAULT_TINT, 'cyan');
    assert.equal(TINT_IDS[0], 'cyan');
    assert.equal(TINT_IDS[TINT_IDS.length - 1], 'silver');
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
