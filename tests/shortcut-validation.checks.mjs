#!/usr/bin/env node
/**
 * Cases for the global shortcut validation used by Settings.
 *
 * The recorder and paste path must refuse chords the window resolves first,
 * duplicate bindings and malformed accelerators before saving them.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  normalizeAccelerator,
  shortcutErrorKey,
  shortcutKeyName,
  shortcutStatusKey,
  validateShortcutChord,
} from '../frontend/src/lib/shortcuts.ts';

test('normalization folds modifier order and key aliases like Rust', () => {
  assert.equal(normalizeAccelerator('Shift+Ctrl+D'), normalizeAccelerator('Ctrl+Shift+D'));
  assert.equal(normalizeAccelerator('Control+KeyD'), normalizeAccelerator('Ctrl+D'));
  assert.equal(normalizeAccelerator('Alt+ArrowUp'), normalizeAccelerator('Option+Up'));
  assert.equal(normalizeAccelerator('Meta+Space'), normalizeAccelerator('Super+Space'));
});

test('valid global shortcuts need a modifier and one key', () => {
  assert.deepEqual(validateShortcutChord('Ctrl+Shift+D', 'Alt+Shift+F'), { ok: true });
  assert.deepEqual(validateShortcutChord('Alt+M', ''), { ok: true });
  assert.deepEqual(validateShortcutChord('Ctrl+F5', 'Alt+M'), { ok: true });
});

test('malformed chords are refused', () => {
  for (const chord of ['', 'F6', 'D', 'Ctrl+A+B', 'Ctrl+Foo', 'Ctrl++', 'Ctrl']) {
    assert.deepEqual(
      validateShortcutChord(chord, ''),
      { ok: false, error: 'invalid' },
      `expected ${JSON.stringify(chord)} to be invalid`
    );
  }
});

test('local panel chords are refused with the reserved reason', () => {
  const hotkeys = fs.readFileSync('frontend/src/lib/hotkeys.ts', 'utf8');
  for (const key of ['pin', 'history', 'settings', 'back', 'close', 'shortcuts']) {
    const match = hotkeys.match(new RegExp(`${key}: '(Alt\\+[A-Z])'`));
    assert.ok(match, `missing titlebar hotkey ${key}`);
    assert.deepEqual(
      validateShortcutChord(match[1], ''),
      { ok: false, error: 'reserved' },
      `${match[1]} must be refused`
    );
  }
  assert.deepEqual(validateShortcutChord('Alt+p', ''), { ok: false, error: 'reserved' });
});

test('duplicate of the other global shortcut is refused', () => {
  assert.deepEqual(validateShortcutChord('Shift+Alt+F', 'Alt+Shift+F'), {
    ok: false,
    error: 'duplicate',
  });
  assert.deepEqual(validateShortcutChord('Ctrl+Shift+D', 'Ctrl+Shift+F'), { ok: true });
});

test('recorder key names and status message keys are mapped', () => {
  assert.equal(shortcutKeyName(' '), 'Space');
  assert.equal(shortcutKeyName('ArrowUp'), 'Up');
  assert.equal(shortcutKeyName('d'), 'D');
  assert.equal(shortcutKeyName('Control'), null);
  assert.equal(shortcutErrorKey('reserved'), 'settings.shortcutErrors.reserved');
  assert.equal(shortcutStatusKey('taken'), 'settings.shortcutStatus.taken');
  assert.equal(shortcutStatusKey('ok'), null);
});
