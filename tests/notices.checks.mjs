#!/usr/bin/env node
/**
 * Cases for the structured notice grouping used by the result card.
 *
 * The backend sends provider ids and closed failure kinds instead of English
 * sentences. One provider reporting several problems collapses to a single
 * line without losing any of the individual notices.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { groupNotices } from '../frontend/src/lib/notices.ts';

const timeout = (provider) => ({ provider, kind: 'timeout' });
const http = (provider, status) => ({ provider, kind: 'http', status });

test('a single notice keeps its provider and kind', () => {
  const groups = groupNotices([timeout('google')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].provider, 'google');
  assert.deepEqual(groups[0].all, [timeout('google')]);
});

test('one provider with several problems becomes one group', () => {
  const groups = groupNotices([
    timeout('google'),
    timeout('mymemory'),
    http('google', 503),
  ]);
  assert.equal(groups.length, 2, 'the two providers were not separated');
  assert.deepEqual(
    groups.map((group) => group.provider),
    ['google', 'mymemory'],
    'the first-seen order is not preserved'
  );
  assert.equal(groups[0].all.length, 2, 'a repeated notice was dropped');
});

test('two providers with the same failure stay apart', () => {
  const groups = groupNotices([timeout('wiktionary'), timeout('datamuse')]);
  assert.equal(groups.length, 2, 'two providers were merged by their failure');
});

test('an empty provider id falls back to the unknown group', () => {
  const groups = groupNotices([{ provider: '', kind: 'failed' }]);
  assert.equal(groups[0].provider, 'unknown');
});

test('no notices is an empty list', () => {
  assert.deepEqual(groupNotices([]), []);
});
