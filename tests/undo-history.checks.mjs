#!/usr/bin/env node
/**
 * Cases for the text-field undo stack.
 *
 * These run under `node --test` because the rule is a plain object. The case
 * that matters is the outside value: a field that was already focused must
 * still keep its own history, and only a value the field did not type may
 * reset it.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { createHistory, isOutsideValue, recordEdit, HISTORY_LIMIT } from '../frontend/src/lib/undoHistory.ts';

test('a fresh field cannot undo', () => {
  const history = createHistory('hello');
  assert.equal(history.index, 0);
  assert.equal(isOutsideValue(history, 'hello'), false);
});

test('a typed value is recorded and can be undone', () => {
  const history = createHistory('');
  recordEdit(history, 'a');
  recordEdit(history, 'ab');
  assert.deepEqual(history.stack, ['', 'a', 'ab']);
  assert.equal(history.index, 2);
  assert.equal(isOutsideValue(history, 'ab'), false);
});

test('repeating the current value does not add an entry', () => {
  const history = createHistory('');
  recordEdit(history, 'a');
  recordEdit(history, 'a');
  assert.deepEqual(history.stack, ['', 'a']);
});

test('a value typed while focused is not treated as outside', () => {
  // The failure this covers: the reset was keyed on a focus flag, and a field
  // that was already focused cleared its stack on every keystroke, leaving
  // Undo permanently disabled.
  const history = createHistory('');
  recordEdit(history, 'uno');
  recordEdit(history, 'uno dos');
  assert.equal(isOutsideValue(history, 'uno dos'), false, 'a typed value looked external');
  assert.ok(history.index > 0, 'the typed value left nothing to undo');
});

test('a value the field never typed is outside', () => {
  const history = createHistory('');
  recordEdit(history, 'typed');
  assert.equal(isOutsideValue(history, 'from-somewhere-else'), true);
});

test('typing after an undo starts a new branch', () => {
  const history = createHistory('');
  recordEdit(history, 'a');
  recordEdit(history, 'ab');
  history.index -= 1;
  recordEdit(history, 'ax');
  assert.deepEqual(history.stack, ['', 'a', 'ax']);
  assert.equal(history.index, 2);
});

test('the stack stops growing at the limit', () => {
  const history = createHistory('start');
  for (let index = 0; index <= HISTORY_LIMIT; index += 1) {
    recordEdit(history, `value-${index}`);
  }
  assert.ok(history.stack.length <= HISTORY_LIMIT, 'the stack grew past its limit');
  assert.equal(history.stack[history.index], `value-${HISTORY_LIMIT}`);
});
