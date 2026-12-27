#!/usr/bin/env node
/**
 * Cases for the backend error payload localization.
 *
 * Rust sends stable codes and structured notices; the frontend turns them into
 * sentences from the shipped catalogs. These cases pin the mapping and the
 * fallback so an unknown payload never renders raw backend text.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { localizeAppError, parseAppError } from '../frontend/src/lib/backendErrors.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function flatten(value, prefix = '', result = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') flatten(child, `${prefix}${key}.`, result);
    else result.set(`${prefix}${key}`, String(child));
  }
  return result;
}

const en = flatten(
  JSON.parse(fs.readFileSync(path.join(root, 'frontend/src/i18n/locales/en.json'), 'utf8'))
);

function t(key, options = {}) {
  const value = en.get(key);
  assert.ok(value, `catalog key missing: ${key}`);
  return value.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''));
}

test('codes map to catalog strings', () => {
  assert.equal(localizeAppError(t, { code: 'queryTooLong' }), en.get('errors.queryTooLong'));
  assert.equal(localizeAppError(t, { code: 'updateTimeout' }), en.get('update.errors.timeout'));
  assert.equal(localizeAppError(t, { code: 'updateCheckFailed' }), en.get('update.checkFailed'));
  assert.equal(
    localizeAppError(t, { code: 'http', status: 503 }),
    'The service returned an error (HTTP 503).'
  );
});

test('a no-provider error includes the localized provider notices', () => {
  const message = localizeAppError(t, {
    code: 'noProvider',
    notices: [
      { provider: 'google', kind: 'timeout' },
      { provider: 'mymemory', kind: 'http', status: 429 },
    ],
  });
  assert.ok(message.startsWith(en.get('errors.noProvider')));
  assert.ok(message.includes('Google Translate did not answer in time.'));
  assert.ok(message.includes('MyMemory returned an error (HTTP 429).'));
});

test('unexpected payloads fall back to the generic localized error', () => {
  assert.equal(localizeAppError(t, { code: 'somethingNew' }), en.get('errors.unknown'));
  assert.equal(localizeAppError(t, 'raw English text'), en.get('errors.unknown'));
  assert.deepEqual(parseAppError({ code: 'network' }), {
    code: 'network',
    status: undefined,
    notices: undefined,
  });
});
