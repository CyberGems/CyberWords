#!/usr/bin/env node
/**
 * Cases for the backend-owned settings merge.
 *
 * Rust commands persist the pin, the skipped update version and the tray-pin
 * acknowledgement directly. The renderer's full-object saves carry stale copies
 * of those fields, so the merge must take them from the backend while keeping
 * the local settings the user just edited.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mergeBackendOwnedSettings,
  toSettingsUpdate,
} from '../frontend/src/lib/settingsOwnership.ts';

function settings(overrides = {}) {
  return {
    ui_language: 'en',
    source_language: 'auto',
    target_language: 'es',
    theme: 'cyberwords',
    accent_tint: 'cyan',
    lookup_shortcut: 'Alt+Shift+D',
    search_shortcut: 'Alt+Shift+F',
    shift_click_enabled: false,
    shift_click_modifier: 'Alt',
    shift_click_button: 'left',
    use_google_translate: true,
    use_mymemory: true,
    use_datamuse: true,
    use_wiktionary: true,
    mymemory_email: '',
    pin_by_default: false,
    copy_on_click: true,
    history_limit: 500,
    auto_check_updates: true,
    skipped_update_version: '',
    has_seen_tray_pin_tip: false,
    onboarding_done: true,
    hide_on_blur: true,
    show_suite_recommendations: true,
    pinned: null,
    ...overrides,
  };
}

test('backend-owned fields win over a stale local copy', () => {
  const current = settings({
    pinned: false,
    skipped_update_version: '',
    has_seen_tray_pin_tip: false,
    theme: 'light',
  });
  const incoming = settings({
    pinned: true,
    skipped_update_version: '0.4.0',
    has_seen_tray_pin_tip: true,
    theme: 'gray',
  });

  const merged = mergeBackendOwnedSettings(current, incoming);

  assert.equal(merged.pinned, true);
  assert.equal(merged.skipped_update_version, '0.4.0');
  assert.equal(merged.has_seen_tray_pin_tip, true);
  assert.equal(merged.theme, 'light', 'a local theme edit was overwritten');
});

test('local edits survive a delayed backend response', () => {
  const current = settings({ theme: 'light', accent_tint: 'amber', pinned: true });
  const saved = settings({
    theme: 'cyberwords',
    accent_tint: 'cyan',
    pinned: true,
    skipped_update_version: '0.4.0',
  });

  const merged = mergeBackendOwnedSettings(current, saved);

  assert.equal(merged.theme, 'light');
  assert.equal(merged.accent_tint, 'amber');
  assert.equal(merged.skipped_update_version, '0.4.0');
});

test('returns the same object when nothing backend-owned changed', () => {
  const current = settings({ pinned: true });
  const incoming = settings({ pinned: true, theme: 'gray' });

  assert.equal(
    mergeBackendOwnedSettings(current, incoming),
    current,
    'an unchanged merge forced a new object'
  );
});

test('the save payload omits backend-owned fields', () => {
  const update = toSettingsUpdate(
    settings({
      theme: 'light',
      pinned: true,
      skipped_update_version: '0.4.0',
      has_seen_tray_pin_tip: true,
    })
  );

  assert.equal(update.theme, 'light');
  assert.equal('pinned' in update, false);
  assert.equal('skipped_update_version' in update, false);
  assert.equal('has_seen_tray_pin_tip' in update, false);
});
