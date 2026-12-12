#!/usr/bin/env node
/**
 * Cases for the lookup ordering guard.
 *
 * These run under `node --test`, the same way the i18n guard's own cases do,
 * because the frontend has no React test runner and this rule does not need
 * one: it is a pure object.
 *
 * The scenario that matters is the last writer: two lookups start, the first
 * one answers last, and it must not publish over the second.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { createLookupTickets } from '../frontend/src/lib/lookupTickets.ts';

test('a single lookup is current', () => {
  const tickets = createLookupTickets();
  const ticket = tickets.take();
  assert.equal(tickets.isCurrent(ticket), true);
});

test('the newest lookup supersedes the one before it', () => {
  const tickets = createLookupTickets();
  const first = tickets.take();
  const second = tickets.take();

  assert.equal(tickets.isCurrent(first), false);
  assert.equal(tickets.isCurrent(second), true);
});

test('an older answer that arrives last cannot publish over the newer one', () => {
  const tickets = createLookupTickets();

  // The user types a second word before the first request answers.
  const brief = tickets.take();
  const serendipity = tickets.take();

  // The first response lands last, which is the race this guard exists for.
  assert.equal(tickets.isCurrent(brief), false, 'the stale answer would overwrite the newer word');
  assert.equal(tickets.isCurrent(serendipity), true);
});

test('a ticket never becomes current again', () => {
  const tickets = createLookupTickets();
  const first = tickets.take();
  tickets.take();
  tickets.take();

  // A late duplicate of the first answer must stay ignored forever.
  assert.equal(tickets.isCurrent(first), false);
});

test('separate instances do not share tickets', () => {
  const one = createLookupTickets();
  const other = createLookupTickets();

  const fromOne = one.take();
  const fromOther = other.take();

  // Both are the first ticket of their own sequence.
  assert.equal(fromOne, fromOther);
  assert.equal(one.isCurrent(fromOne), true);
  assert.equal(other.isCurrent(fromOther), true);
});
