#!/usr/bin/env node
/**
 * Cases for the settings search matcher.
 *
 * The matcher is pure and reads the localized strings through the same t()
 * function the component uses, so these cases exercise the real catalogs
 * without a React renderer.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  getSettingsSearchTokens,
  matchSettingsSearch,
  normalizeSettingsSearchText,
  SETTINGS_SEARCH_ENTRIES,
  SETTINGS_SEARCH_SECTION_ORDER,
} from '../frontend/src/lib/settingsSearch.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function flatten(value, prefix = '', result = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') flatten(child, `${prefix}${key}.`, result);
    else result.set(`${prefix}${key}`, String(child));
  }
  return result;
}

function translatorFor(locale) {
  const file = path.join(root, 'frontend', 'src', 'i18n', 'locales', `${locale}.json`);
  const values = flatten(JSON.parse(fs.readFileSync(file, 'utf8')));
  return (key) => values.get(key) ?? key;
}

const en = translatorFor('en');
const fr = translatorFor('fr');
const baseContext = {
  shiftClickEnabled: false,
  clipboardSelectionEnabled: false,
  useMyMemory: true,
  isWindows: true,
};
const baseOptions = { uiLanguages: ['English', 'Español', 'Deutsch'] };

function ids(query, t = en, context = baseContext, options = baseOptions) {
  return [...matchSettingsSearch(query, t, context, options).matchedIds];
}

test('normalization folds accents, case and whitespace', () => {
  assert.equal(
    normalizeSettingsSearchText('  Configuración   AUTOMÁTICA  '),
    'configuracion automatica'
  );
  assert.equal(normalizeSettingsSearchText('Übersetzen'), 'ubersetzen');
});

test('tokens split, normalize and remove duplicates', () => {
  assert.deepEqual(getSettingsSearchTokens('  Theme   theme  THÈME '), ['theme']);
  assert.deepEqual(getSettingsSearchTokens('Theme theme THÈME'), ['theme']);
  assert.deepEqual(getSettingsSearchTokens('   '), []);
});

test('every entry has a unique id and a known section in the visible order', () => {
  const seen = new Set();
  for (const entry of SETTINGS_SEARCH_ENTRIES) {
    assert.ok(!seen.has(entry.id), `duplicate entry id ${entry.id}`);
    seen.add(entry.id);
    assert.ok(SETTINGS_SEARCH_SECTION_ORDER.includes(entry.section), `unknown section ${entry.section}`);
  }
  assert.equal(seen.size, SETTINGS_SEARCH_ENTRIES.length);
});

test('matches labels, hints, option labels and section names', () => {
  assert.deepEqual(ids('cyan'), ['general.tint']);
  assert.deepEqual(ids('espanol'), ['general.language', 'general.sourceLanguage', 'general.targetLanguage']);
  assert.deepEqual(ids('shortcuts'), ['shortcuts.lookup', 'shortcuts.search']);
  const sources = ids('sources');
  for (const id of ['providers.google', 'providers.myMemory', 'providers.datamuse', 'providers.wiktionary']) {
    assert.ok(sources.includes(id), `section name should match ${id}`);
  }
});

test('all tokens must match the same entry', () => {
  assert.deepEqual(ids('datamuse synonyms'), ['providers.datamuse']);
  assert.deepEqual(ids('datamuse wiktionary'), []);
  assert.deepEqual(ids('cache cache'), ids('cache'));
});

test('accent-folded queries match localized labels in another catalog', () => {
  // Both appearance entries carry the word now: the theme row is "Thème de
  // l'interface" and the tint row "Couleur d'accent du thème".
  assert.deepEqual(ids('theme', fr), ['general.theme', 'general.tint']);
  const dataIds = ids('donnees', fr);
  assert.ok(dataIds.includes('data.historyLimit'));
  assert.ok(dataIds.includes('data.clearCache'));
  assert.ok(dataIds.includes('data.profilePath'));
});

test('matches shortcuts by label and hint', () => {
  assert.ok(ids('combination').includes('shortcuts.lookup'));
  assert.deepEqual(ids('open search'), ['shortcuts.search']);
});

test('the quick setup lives in General and the About page is discoverable', () => {
  const setup = ids('quick setup');
  assert.ok(setup.includes('general.showOnboarding'), 'the quick setup row is not in General');
  assert.ok(!setup.includes('about.showOnboarding'), 'the old About guide row is still indexed');
  const aboutIds = ids('about');
  for (const id of ['about.info', 'about.autoUpdate', 'about.checkUpdates', 'about.open']) {
    assert.ok(aboutIds.includes(id), `about query should match ${id}`);
  }
});

test('availability hides conditional controls from matching', () => {
  assert.deepEqual(ids('mouse', en, { ...baseContext, shiftClickEnabled: false }), []);
  assert.deepEqual(ids('mouse', en, { ...baseContext, shiftClickEnabled: true }), [
    'capture.shiftClick',
  ]);
  assert.deepEqual(
    ids('gesture', en, { ...baseContext, shiftClickEnabled: false, isWindows: false }),
    []
  );
  assert.deepEqual(
    ids('gesture', en, { ...baseContext, shiftClickEnabled: true, isWindows: false }),
    ['capture.shiftClick']
  );
  assert.deepEqual(
    ids('gesture', en, { ...baseContext, shiftClickEnabled: true, isWindows: true }),
    []
  );
  assert.deepEqual(ids('quota', en, { ...baseContext, useMyMemory: false }), []);
  assert.deepEqual(ids('quota', en, { ...baseContext, useMyMemory: true }), [
    'providers.myMemory',
  ]);
});

test('clipboard selection fallback is opt-in and its warning follows the switch', () => {
  assert.deepEqual(ids('clipboard', en), ['capture.clipboardSelection']);
  assert.deepEqual(
    ids('terminals', en, { ...baseContext, clipboardSelectionEnabled: false }),
    []
  );
  assert.deepEqual(
    ids('terminals', en, { ...baseContext, clipboardSelectionEnabled: true }),
    ['capture.clipboardSelection']
  );
  assert.deepEqual(
    ids('terminals', en, { ...baseContext, clipboardSelectionEnabled: true, isWindows: false }),
    ['capture.clipboardSelection']
  );
});

test('empty, whitespace-only and no-match queries return no results', () => {
  for (const query of ['', '   ', '\t\n']) {
    const result = matchSettingsSearch(query, en, baseContext, baseOptions);
    assert.deepEqual(result.tokens, []);
    assert.equal(result.matchedIds.size, 0);
    assert.equal(result.matchedSections.size, 0);
  }
  const none = matchSettingsSearch('zzzzzz', en, baseContext, baseOptions);
  assert.deepEqual(none.tokens, ['zzzzzz']);
  assert.equal(none.matchedIds.size, 0);
  assert.equal(none.matchedSections.size, 0);
});
