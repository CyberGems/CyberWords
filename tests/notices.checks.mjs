#!/usr/bin/env node
/**
 * Cases for the notice grouping used by the result card.
 *
 * These run under `node --test` for the same reason the lookup-ticket cases
 * do: the rule is a pure function and needs no React renderer.
 *
 * The behaviour that matters is that one provider reporting several problems
 * collapses to a single line without losing any of them, and that a notice
 * without a provider prefix is never mistaken for one.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { groupNotices } from '../frontend/src/lib/notices.ts';

test('a single notice keeps its own label', () => {
  const groups = groupNotices(['Google Translate: timed out']);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, 'Google Translate');
  assert.deepEqual(groups[0].all, ['Google Translate: timed out']);
});

test('one provider with several problems becomes one group', () => {
  const groups = groupNotices([
    'Google Translate: timed out',
    'MyMemory: rate limited',
    'Google Translate: bad response',
  ]);
  assert.equal(groups.length, 2, 'the two providers were not separated');
  assert.deepEqual(
    groups.map((group) => group.label),
    ['Google Translate', 'MyMemory'],
    'the first-seen order is not preserved'
  );
  assert.equal(groups[0].all.length, 2, 'a repeated notice was dropped');
});

test('a notice without a colon stands on its own', () => {
  const groups = groupNotices(['provider unavailable']);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, 'provider unavailable');
  assert.deepEqual(groups[0].all, ['provider unavailable']);
});

test('a leading colon is not treated as a provider boundary', () => {
  const groups = groupNotices([': no message']);
  assert.equal(groups[0].label, ': no message', 'an empty label swallowed the text');
});

test('the same sentence from two providers stays apart', () => {
  const groups = groupNotices(['Wiktionary: no entry', 'Datamuse: no entry']);
  assert.equal(groups.length, 2, 'two providers were merged by their message');
});

test('no notices is an empty list', () => {
  assert.deepEqual(groupNotices([]), []);
});
