#!/usr/bin/env node
/**
 * Tests for the pure helpers behind i18n:check.
 *
 * The guard exports typographyProblems and only runs main() when invoked as a
 * script, so these assertions can reach the rules without running every check.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { typographyProblems, inlineLanguageMapProblems } = require('../scripts/check-i18n.cjs');

/** `entries` becomes the flat Map the guard builds before calling the rules. */
const flat = (entries) => new Map(entries);
const typography = (locale, entries) => typographyProblems(locale, flat(entries));

test('typography flags an Italian particle separated from its word by a space', () => {
  const found = typography('it', [
    ['startup', "All' avvio"],
    ['instances', "aprire un' altra finestra"],
    ['filter', "Filtra l' elenco"],
  ]);
  assert.equal(found.length, 3);
  assert.ok(found.every((item) => item.rule === 'space after an apostrophe'));
});

test('typography accepts Italian elision written without a space', () => {
  assert.deepEqual(
    typography('it', [
      ['a', "All'avvio"],
      ['b', "un'altra finestra"],
    ]),
    []
  );
});

test("typography accepts the apocope in \"un po'\" even before a word", () => {
  // po' is a truncated "poco", not an elision, so the space is correct.
  assert.deepEqual(typography('it', [['a', "potrebbe volerci un po' e mostrare"]]), []);
});

test("typography flags \"e'\" used as a substitute for è", () => {
  const found = typography('it', [
    ['a', "La cronologia e' vuota."],
    ['b', "E' andato a buon fine"],
  ]);
  assert.equal(found.length, 2);
  assert.ok(found.every((item) => item.rule === 'ASCII "e\'" for "è"'));
});

test('typography accepts correctly accented Italian vowels', () => {
  assert.deepEqual(
    typography('it', [
      ['a', 'La cronologia è vuota.'],
      ['b', 'È andato a buon fine'],
    ]),
    []
  );
});

test('typography flags the corrupted sort labels in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const found = typography(locale, [
      ['sidebar.quickAccessSortName', 'Arzyz'],
      ['quickAccessSortNameDescending', 'ZILOGA'],
    ]);
    assert.equal(found.length, 2, `${locale} should flag both`);
    assert.ok(found.every((item) => item.rule === 'corrupted sort label'));
  }
});

test('typography accepts the A-Z / Z-A sort labels in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    assert.deepEqual(
      typography(locale, [
        ['sidebar.quickAccessSortName', 'A–Z'],
        ['quickAccessSortNameDescending', 'Z–A'],
      ]),
      [],
      `${locale} should accept the labels`
    );
  }
});

test('typography reports an ASCII hyphen in a sort label as its own defect', () => {
  const found = typography('en', [
    ['sidebar.quickAccessSortName', 'A-Z'],
    ['quickAccessSortNameDescending', 'Z-A'],
  ]);
  assert.equal(found.length, 2);
  assert.ok(found.every((item) => item.rule === 'ASCII hyphen in a sort label'));
  assert.match(found[0].hint, /en dash/);
});

test('typography does not apply Italian rules to other languages', () => {
  assert.deepEqual(typography('fr', [['a', "l' autre"]]), []);
  assert.deepEqual(typography('pt', [['a', "d' água"]]), []);
});

test('typography ignores non-string values instead of throwing', () => {
  assert.deepEqual(typography('it', [['a', 42], ['b', null]]), []);
});

// Per-language tables. Two apps in the suite shipped `{ es, en }` tables and
// read them with a language index, so four shipped languages rendered
// undefined. No key is involved, which is why no other check sees it. The rule
// counts languages rather than matching a shape: a correct six-language table
// still writes `en, es` on one line.
const LOCALES = ['en', 'es', 'de', 'fr', 'it', 'pt'];
const table = (body) => `const TABLE = {
${body}
};
`;
const entry = (name, value) => `  ${name}: { ${value} },`;
const tableProblems = (code) => inlineLanguageMapProblems(code, LOCALES);
const SIX = "en: 'Clock', es: 'Reloj', de: 'Uhr', fr: 'Horloge', it: 'Orologio', pt: 'Relógio'";

test('a two-language entry is reported with the codes it lacks', () => {
  const found = tableProblems(table(entry('cyberwords', "es: 'Palabras', en: 'Words'")));
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'cyberwords');
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('a correct six-language table passes', () => {
  assert.deepEqual(tableProblems(table(entry('cyberwords', SIX))), []);
});

test('a partial revert is reported even when a sibling entry is complete', () => {
  const source = `${table(entry('a', SIX))}
${table(entry('b', "en: 'A', es: 'B'"))}`;
  const found = tableProblems(source);
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'b');
});

test('a single shipped code on its own is reported too', () => {
  const found = tableProblems(table(entry('x', "en: 'Clock'")));
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['es', 'de', 'fr', 'it', 'pt']);
});

test('a catalog lookup is not a per-language table', () => {
  assert.deepEqual(tableProblems(table(entry('x', 't.apps[slug]'))), []);
});

test('a typed declaration is read through its annotation', () => {
  const source = `const T: Record<string, Lang> = {
  x: { en: 'A', es: 'B' },
};
`;
  const found = tableProblems(source);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('an entry nested two levels deep is still found', () => {
  assert.deepEqual(tableProblems(`const TABLE = {
  x: { short: { ${SIX} } },
};
`), []);
  const partial = `const TABLE = {
  x: { short: { en: 'A', es: 'B' } },
};
`;
  assert.equal(tableProblems(partial).length, 1);
});
