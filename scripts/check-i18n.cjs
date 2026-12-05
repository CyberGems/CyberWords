#!/usr/bin/env node
/**
 * i18n guard: fails when a translation key referenced by the frontend is
 * missing from any shipped locale, when a catalog drifts from the reference,
 * when a counted string has no plural family, when a key is dead weight, or
 * when the generated Rust artifact no longer matches the catalogs.
 *
 * The shipped codes come from `frontend/src/i18n/languages.json`, so this
 * guard and the runtime cannot disagree about which languages exist.
 *
 * Covered sources:
 *  - Every static `t('key')` call in frontend/src.
 *  - Keys built from a dynamic prefix (`settings.themes.${theme}`), listed in
 *    DYNAMIC_PREFIXES.
 *  - The tray menu labels, which Rust reads through the generated
 *    `src-tauri/src/languages.rs`; those live under `tray.` and are listed in
 *    CONSUMED_PREFIXES.
 *
 * Every check is conservative: a key counts as referenced when its name
 * appears as a whole word anywhere in the sources, not only inside `t()`, so a
 * ternary such as `t(flag ? 'a.left' : 'a.right')` never reports a live key as
 * dead.
 *
 * The script only reads files; run it with `npm run i18n:check`.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'frontend', 'src');
const localesDir = path.join(srcDir, 'i18n', 'locales');

const REGISTRY = JSON.parse(fs.readFileSync(path.join(srcDir, 'i18n', 'languages.json'), 'utf8'));
const LOCALES = REGISTRY.languages.map((language) => language.code);
const DEFAULT_LOCALE = REGISTRY.defaultLanguage;

const STATIC_KEY_RE = /\bt\(\s*['"]([a-zA-Z][a-zA-Z0-9_.-]*)['"]\s*[,)]/g;

/** Keys the source builds at runtime, e.g. `settings.themes.${theme}`. */
const DYNAMIC_PREFIXES = ['settings.themes.', 'settings.tints.', 'onboarding.themeDesc.'];

/** Keys read outside `t()`, by Rust, through the generated artifact. */
const CONSUMED_PREFIXES = ['tray.'];

/**
 * Typographic defects the automatic translation passes left behind. They pass
 * every key and placeholder check and only show up when the interface is read
 * in the app, so each one is spelled out as a rule scoped to its language.
 *
 * Italian: a space after an elision ("un' istanza", "l' elenco"), or an ASCII
 * "e'" standing in for "è". Ported from CyberFiles' guard.
 */
const TYPOGRAPHY_RULES = [
  {
    codes: ['it'],
    rule: 'space after an apostrophe',
    // Only elided particles take an apostrophe directly before a word. The
    // list is explicit because a bare match also hits the apocope "un po' e",
    // which is correct Italian.
    re: /\b(?:l|un|una|uno|all|dall|nell|sull|coll|dell|quest|quell|anch|dov|com|n|m|t|s|c|v|gl)' [A-Za-zÀ-ÿ]/i,
    hint: "Italian elides without a space: un'istanza, All'avvio.",
  },
  {
    codes: ['it'],
    rule: 'ASCII "e\'" for "è"',
    re: /\b[EAea]'(?=\s|$|[.,;:!?])/,
    hint: 'Write è (or the correct accented vowel), not an apostrophe.',
  },
];

/** The sort menu's two labels, identical in every shipped language. */
const SORT_LABELS = { quickAccessSortName: 'A–Z', quickAccessSortNameDescending: 'Z–A' };

/** Every typographic defect in one catalog, as {key, rule, hint, value}. */
function typographyProblems(locale, values) {
  const problems = [];
  // `values` is the flattened [key, value] map main() already built.
  for (const [key, value] of values) {
    if (typeof value !== 'string') continue;
    for (const rule of TYPOGRAPHY_RULES) {
      if (!rule.codes.includes(locale)) continue;
      if (rule.re.test(value)) {
        problems.push({ key, rule: rule.rule, hint: rule.hint, value });
      }
    }
    const leaf = key.split('.').pop();
    if (leaf in SORT_LABELS && value !== SORT_LABELS[leaf]) {
      // The separator is an en dash, not a hyphen: `A-Z` reads as a range of
      // three characters next to the app's typography, so it is reported
      // separately instead of as a garbage label.
      const ascii = /^[A-Za-z]-[A-Za-z]$/.test(value);
      problems.push({
        key,
        rule: ascii ? 'ASCII hyphen in a sort label' : 'corrupted sort label',
        hint: ascii
          ? `Use an en dash: ${SORT_LABELS[leaf]}, not ${value}.`
          : `The sort buttons read ${SORT_LABELS[leaf]} in every language.`,
        value,
      });
    }
  }
  return problems;
}

/**
 * Per-category failure counts, so a run ends with one summary instead of a
 * dozen scattered messages. Shared contract with the other CyberGems guards:
 * "Localization: N problem(s) found:" followed by "  <category padded to 32> N",
 * most frequent first.
 */
const failures = new Map();

function recordFailure(category, count = 1) {
  if (count <= 0) return;
  failures.set(category, (failures.get(category) ?? 0) + count);
}

function printFailureSummary() {
  if (failures.size === 0) return;
  const total = [...failures.values()].reduce((sum, count) => sum + count, 0);
  console.error(`\nLocalization: ${total} problem(s) found:`);
  for (const [category, count] of [...failures.entries()].sort((a, b) => b[1] - a[1])) {
    console.error(`  ${category.padEnd(32)} ${count}`);
  }
}

function flatten(value, prefix = '', acc = new Set()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') {
      flatten(child, `${prefix}${key}.`, acc);
    } else {
      acc.add(`${prefix}${key}`);
    }
  }
  return acc;
}

function flattenValues(value, prefix = '', acc = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') {
      flattenValues(child, `${prefix}${key}.`, acc);
    } else {
      acc.set(`${prefix}${key}`, String(child));
    }
  }
  return acc;
}

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

function placeholders(value) {
  return [...String(value).matchAll(PLACEHOLDER_RE)]
    .map((match) => match[1])
    .sort()
    .join(',');
}

/** CLDR plural categories, as i18next suffixes them onto a key. */
const PLURAL_SUFFIX_RE = /^(.*)_(zero|one|two|few|many|other)$/;

function pluralBase(key) {
  const match = PLURAL_SUFFIX_RE.exec(key);
  return match ? match[1] : null;
}

/**
 * True when `key` is a plural form whose base family exists in the reference,
 * so the extra category is legitimate target-language grammar rather than a
 * leftover from a renamed feature.
 */
function isExtraPluralForm(key, reference) {
  const base = pluralBase(key);
  if (base === null) return false;
  return [...reference.keys()].some((referenceKey) => pluralBase(referenceKey) === base);
}

/**
 * True when the catalog ships `key` as a plural family instead of a flat key.
 * i18next resolves `t('x.y', { count })` to `x.y_one` or `x.y_other`, so a
 * catalog that has the family and not the bare key is complete.
 */
function hasPluralFamily(key, available) {
  for (const category of ['zero', 'one', 'two', 'few', 'many', 'other']) {
    if (available.has(`${key}_${category}`)) return true;
  }
  return false;
}

/**
 * Reference value for the placeholder comparison. The matching category wins,
 * because `_one` and `_other` can legitimately carry different placeholders.
 */
function pluralReference(reference, base, category) {
  const sameFamily = [...reference.entries()].filter(([key]) => pluralBase(key) === base);
  if (sameFamily.length === 0) return undefined;
  const exact = sameFamily.find(([key]) => key.endsWith(`_${category}`));
  if (exact) return exact[1];
  const other = sameFamily.find(([key]) => key.endsWith('_other'));
  if (other) return other[1];
  return sameFamily[0][1];
}

function* sourceFiles(dir, extensions) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* sourceFiles(full, extensions);
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      yield full;
    }
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * True when `key` appears in the sources as a whole word. The lookarounds keep
 * `common.save` from being found inside `common.saved`, which is exactly the
 * kind of near-miss that would hide a dead key.
 */
function isReferenced(key, corpus) {
  return new RegExp(`(?<![\\w.-])${escapeRegExp(key)}(?![\\w-])`).test(corpus);
}

function collectSources() {
  const files = [...sourceFiles(srcDir, ['.ts', '.tsx'])];
  const corpus = files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  const used = new Set();
  for (const match of corpus.matchAll(STATIC_KEY_RE)) used.add(match[1]);
  return { files, corpus, used };
}

function main() {
  let failed = false;

  // A guard that walked an empty input passes every comparison it makes. Fail
  // loudly when the registry, a catalog or the source scan came back empty,
  // instead of printing "covers all 0 keys" six times.
  if (LOCALES.length === 0) {
    console.error('i18n:check: the language registry ships no languages');
    recordFailure('Empty input');
    printFailureSummary();
    process.exit(1);
  }

  const { files, corpus, used } = collectSources();
  if (files.length === 0 || used.size === 0) {
    console.error(
      `i18n:check: no t() key was found under ${path.relative(root, srcDir)}. ` +
        'The renderer moved or the call pattern changed, so the guard checked nothing.'
    );
    recordFailure('Empty input');
    printFailureSummary();
    process.exit(1);
  }

  const referenceFile = path.join(localesDir, `${DEFAULT_LOCALE}.json`);
  let reference;
  try {
    reference = flattenValues(JSON.parse(fs.readFileSync(referenceFile, 'utf8')));
  } catch (error) {
    console.error(`i18n:check: cannot parse ${DEFAULT_LOCALE}.json: ${error.message}`);
    recordFailure('Empty input');
    printFailureSummary();
    process.exit(1);
  }
  if (reference.size === 0) {
    console.error(`i18n:check: ${DEFAULT_LOCALE}.json is empty`);
    recordFailure('Empty input');
    printFailureSummary();
    process.exit(1);
  }

  for (const locale of LOCALES) {
    const file = path.join(localesDir, `${locale}.json`);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      console.error(`i18n:check: cannot parse ${locale}.json: ${error.message}`);
      recordFailure('Unreadable catalog');
      failed = true;
      continue;
    }
    const available = flatten(parsed);
    const values = flattenValues(parsed);
    if (available.size === 0) {
      console.error(`i18n:check: ${locale}.json is empty`);
      recordFailure('Empty catalog');
      failed = true;
      continue;
    }

    const missing = [...used]
      .filter((key) => !available.has(key) && !hasPluralFamily(key, available))
      .sort();
    if (missing.length > 0) {
      console.error(`i18n:check: ${missing.length} key(s) missing in ${locale}.json:`);
      for (const key of missing) console.error(`  - ${key}`);
      recordFailure('Missing keys', missing.length);
      failed = true;
    } else {
      console.log(`i18n:check: ${locale}.json covers all ${used.size} referenced keys`);
    }

    // A key that no longer exists in the reference is dead weight: it either
    // hides a renamed feature or keeps translating something users never see.
    const orphaned = [...available]
      .filter((key) => !reference.has(key) && !isExtraPluralForm(key, reference))
      .sort();
    if (orphaned.length > 0) {
      console.error(
        `i18n:check: ${orphaned.length} orphaned key(s) in ${locale}.json (not in ${DEFAULT_LOCALE}.json):`
      );
      for (const key of orphaned) console.error(`  - ${key}`);
      recordFailure('Orphaned keys', orphaned.length);
      failed = true;
    }

    // A translation that drops or renames an interpolation token renders a
    // literal {{placeholder}} or loses the value entirely.
    const brokenPlaceholders = [...values.keys()]
      .map((key) => {
        if (reference.has(key)) return { key, expected: reference.get(key) };
        const base = pluralBase(key);
        if (base !== null) {
          const category = key.slice(base.length + 1);
          const sibling = pluralReference(reference, base, category);
          if (sibling !== undefined) return { key, expected: sibling };
        }
        return null;
      })
      .filter((entry) => entry !== null)
      .filter((entry) => placeholders(entry.expected) !== placeholders(values.get(entry.key)))
      .map((entry) => ({
        key: entry.key,
        expected: placeholders(entry.expected),
        actual: placeholders(values.get(entry.key)),
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
    if (brokenPlaceholders.length > 0) {
      console.error(
        `i18n:check: ${brokenPlaceholders.length} placeholder mismatch(es) in ${locale}.json:`
      );
      for (const entry of brokenPlaceholders) {
        console.error(
          `  - ${entry.key}: ${DEFAULT_LOCALE} has [${entry.expected}], ${locale} has [${entry.actual}]`
        );
      }
      recordFailure('Placeholder mismatches', brokenPlaceholders.length);
      failed = true;
    }

    const typographic = typographyProblems(locale, values);
    if (typographic.length > 0) {
      console.error(`i18n:check: ${typographic.length} typographic defect(s) in ${locale}.json:`);
      for (const { key, rule, hint, value } of typographic) {
        console.error(`  - ${key} [${rule}] ${JSON.stringify(value)}`);
        console.error(`      ${hint}`);
      }
      recordFailure('Typography', typographic.length);
      failed = true;
    }
  }

  if (checkPluralCategories()) failed = true;
  if (checkUnusedKeys(reference, corpus)) failed = true;
  if (checkInlineLanguageMaps()) failed = true;
  if (checkInstallerLanguages()) failed = true;
  if (checkInstallerStrings()) failed = true;
  if (checkGeneratedArtifact()) failed = true;
  if (checkInlineUiText()) failed = true;

  if (failed) process.exitCode = 1;
  printFailureSummary();
}

/**
 * A counted string resolves through its plural family, and the categories are a
 * property of the target language, not of English. French, Italian, Portuguese
 * and Spanish select `many` at one million, so a catalog that only ships
 * `_one`/`_other` silently shows the wrong form there.
 *
 * Categories come from `Intl.PluralRules`, never from a hand-written table, so
 * they stay right if a language is added.
 */
function checkPluralCategories() {
  const pluralSuffix = /_(zero|one|two|few|many|other)$/;
  let failed = false;

  for (const locale of LOCALES) {
    const values = flattenValues(
      JSON.parse(fs.readFileSync(path.join(localesDir, `${locale}.json`), 'utf8'))
    );
    const keys = [...values.keys()];
    const families = new Set(
      keys.filter((key) => pluralSuffix.test(key)).map((key) => key.replace(pluralSuffix, ''))
    );
    if (families.size === 0) continue;

    const rules = new Intl.PluralRules(locale);
    const reachable = new Set();
    for (const sample of [0, 1, 2, 5, 1000000, 2000000]) {
      reachable.add(rules.select(sample));
    }

    for (const family of families) {
      const present = new Set(
        keys
          .filter((key) => key.startsWith(`${family}_`))
          .map((key) => key.slice(family.length + 1))
      );
      for (const category of reachable) {
        if (!present.has(category)) {
          console.error(
            `i18n:check: ${locale}.json: ${family}_${category} is missing (the language selects it)`
          );
          recordFailure('Plural categories');
          failed = true;
        }
      }
    }
  }

  // A string that interpolates {{count}} is counted, so i18next needs a family
  // to choose between "1 item" and "2 items"; a flat key can only ever show one.
  const values = flattenValues(
    JSON.parse(fs.readFileSync(path.join(localesDir, `${DEFAULT_LOCALE}.json`), 'utf8'))
  );
  const keys = [...values.keys()];
  const counted = /\{\{\s*count\s*\}\}/;
  const withFamily = new Set(keys.map((key) => pluralBase(key)).filter(Boolean));
  const uncounted = keys
    .filter((key) => !PLURAL_SUFFIX_RE.test(key))
    .filter((key) => counted.test(values.get(key)))
    .filter((key) => !withFamily.has(key))
    .sort();
  if (uncounted.length > 0) {
    console.error(
      `i18n:check: ${uncounted.length} counted string(s) in ${DEFAULT_LOCALE}.json have no plural family:`
    );
    for (const key of uncounted) console.error(`  - ${key}: "${values.get(key)}"`);
    recordFailure('Counted strings without a family', uncounted.length);
    failed = true;
  }

  return failed;
}

/**
 * A per-language table that misses a language the app ships.
 *
 * Two apps in the suite shipped one, and both read it with a language index:
 * the other four shipped languages got undefined and rendered nothing. No
 * catalog key is involved, so no other check can see it.
 *
 * The rule counts languages, it does not match a shape. A correct six-language
 * table still writes `en: '…', es: '…'` on one line, so a pair match would fail
 * the fix along with the bug. Each entry is checked on its own: reading the
 * codes for a whole block passes as soon as one entry names them all, which is
 * how a partial revert slips through.
 *
 * A file whose per-language terms are data rather than text goes in the skip
 * map with the reason written next to it. The map is empty because this repo
 * has none.
 */
const INLINE_LANGUAGE_MAP_SKIP = new Map();
// A typed table writes `: Record<…>` between the name and the initializer, so
// the annotation is skipped instead of requiring a bare `NAME = {`.
const DESC_BLOCK_RE = /\bconst\s+([A-Z_]+)\s*(?::\s*[^=\n]+)?=\s*\{/g;
const ENTRY_HEAD_RE = /([A-Za-z][\w]*)\s*:\s*\{/g;
const LANGUAGE_KEY_RE = /(?:^|[\s{,])([a-z]{2})\s*:\s*['"`]/g;

/** Index of the `}` that closes the `{` at `open`, or -1 when unbalanced. */
function closingBrace(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function inlineLanguageMapProblems(source, locales = LOCALES) {
  const problems = [];
  const shipped = new Set(locales);
  for (const block of source.matchAll(DESC_BLOCK_RE)) {
    const [, name] = block;
    const open = block.index + block[0].length - 1;
    const close = closingBrace(source, open);
    if (close === -1) continue;
    const body = source.slice(open + 1, close);
    for (const entry of body.matchAll(ENTRY_HEAD_RE)) {
      const entryOpen = entry.index + entry[0].length - 1;
      const entryClose = closingBrace(body, entryOpen);
      const entryBody =
        entryClose === -1 ? body.slice(entryOpen + 1) : body.slice(entryOpen + 1, entryClose);
      const present = new Set([...entryBody.matchAll(LANGUAGE_KEY_RE)].map((m) => m[1]));
      // A per-language entry names a shipped code anywhere inside it.
      if (![...present].some((code) => shipped.has(code))) continue;
      const missing = locales.filter((code) => !present.has(code));
      if (missing.length === 0) continue;
      const line = source.slice(0, open + 1 + entry.index).split('\n').length;
      // A nested entry repeats what its parent already carries; report the
      // outermost one only.
      if (problems.some((problem) => problem.line === line)) continue;
      problems.push({ name, entry: entry[1], missing, line });
    }
  }
  return problems;
}

function checkInlineLanguageMaps() {
  const files = [...sourceFiles(srcDir, ['.ts', '.tsx'])].filter(
    (file) => !/\.test\.tsx?$/.test(file)
  );
  const problems = [];
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (INLINE_LANGUAGE_MAP_SKIP.has(relative)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const problem of inlineLanguageMapProblems(source)) {
      problems.push(
        `${relative}:${problem.line}  ${problem.name}.${problem.entry} lacks ${problem.missing.join(', ')}`
      );
    }
  }
  if (problems.length === 0) return false;
  console.error(`i18n:check: ${problems.length} per-language table(s) miss a shipped language:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  Add the missing languages, or move the text into every shipped catalog.');
  recordFailure('Inline language maps', problems.length);
  return true;
}

/**
 * A key nothing references is either a renamed feature or a string users never
 * see. It is only reported as dead when it truly cannot be reached: no whole
 * word occurrence in the sources, no dynamic prefix covering it, no plural base
 * referenced, and not consumed by Rust through the generated artifact.
 */
function checkUnusedKeys(reference, corpus) {
  const unused = [...reference.keys()]
    .filter((key) => !DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix)))
    .filter((key) => !CONSUMED_PREFIXES.some((prefix) => key.startsWith(prefix)))
    .filter((key) => !isReferenced(key, corpus))
    .filter((key) => {
      const base = pluralBase(key);
      return base === null || !isReferenced(base, corpus);
    })
    .sort();

  if (unused.length === 0) return false;

  console.error(
    `i18n:check: ${unused.length} key(s) in ${DEFAULT_LOCALE}.json are referenced nowhere:`
  );
  for (const key of unused) console.error(`  - ${key}`);
  console.error('  Remove them from every locale, or wire the string through the catalog.');
  recordFailure('Unused keys', unused.length);
  return true;
}

/**
 * The NSIS bundle loads one language table per configured entry. Keep
 * `tauri.conf.json` aligned with the registry, so a language cannot reach the
 * UI but be missing from the installer (or the reverse).
 */
function checkInstallerLanguages() {
  const confPath = path.join(root, 'src-tauri', 'tauri.conf.json');
  let nsis;
  let configured;
  try {
    nsis = JSON.parse(fs.readFileSync(confPath, 'utf8')).bundle.windows.nsis;
    configured = nsis.languages;
  } catch (error) {
    console.error(`i18n:check: cannot read NSIS languages: ${error.message}`);
    recordFailure('Installer language drift');
    return true;
  }
  // The languages are compiled in either way, but without the selector the
  // wizard silently takes the Windows language and the user never gets to pick
  // one. The option defaults to false, so losing this line is silent.
  if (nsis.displayLanguageSelector !== true) {
    console.error(
      'i18n:check: tauri.conf.json does not set displayLanguageSelector: true, so the installer never offers the shipped languages'
    );
    recordFailure('Installer language drift');
    return true;
  }
  const expected = REGISTRY.languages.map((language) => language.nsisLanguage);
  const missing = expected.filter((name) => !configured.includes(name));
  const extra = configured.filter((name) => !expected.includes(name));
  if (missing.length === 0 && extra.length === 0) return false;
  if (missing.length) {
    console.error(`i18n:check: NSIS languages missing from tauri.conf.json: ${missing.join(', ')}`);
  }
  if (extra.length) {
    console.error(
      `i18n:check: NSIS languages in tauri.conf.json but not shipped: ${extra.join(', ')}`
    );
  }
  recordFailure('Installer language drift', missing.length + extra.length);
  return true;
}

/**
 * Every LangString in the hook must be shown somewhere outside its own
 * definition lines. A string added and never used keeps six translations alive
 * for text no user reads, and a rename looks like a new string instead of a
 * broken reference.
 */
function checkInstallerStrings() {
  const hookPath = path.join(root, 'src-tauri', 'installer.nsh');
  if (!fs.existsSync(hookPath)) return false;
  const hook = fs.readFileSync(hookPath, 'utf8');
  const withoutDefinitions = hook
    .split('\n')
    .filter((line) => !/^\s*LangString\s/.test(line))
    .join('\n');
  const definitions = new Set(
    [...hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+\d+/gm)].map((match) => match[1])
  );
  const references = new Set(
    [...withoutDefinitions.matchAll(/\$\(([A-Za-z_][\w]*)\)/g)].map((match) => match[1])
  );
  let failed = false;
  for (const name of definitions) {
    if (references.has(name)) continue;
    console.error(`i18n:check: installer.nsh defines LangString ${name} but never shows it`);
    recordFailure('Installer strings');
    failed = true;
  }

  // Every LangString must cover as many LCIDs as the installer offers
  // languages. A language a string lacks falls back to English in the wizard,
  // which looks like a translation gap rather than a missing line. The count
  // comes from tauri.conf.json, so the LCID table is not duplicated here.
  let configuredCount = 0;
  try {
    const configured = JSON.parse(
      fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')
    ).bundle.windows.nsis.languages;
    configuredCount = Array.isArray(configured) ? configured.length : 0;
  } catch {
    configuredCount = 0;
  }
  const lcidsByName = new Map();
  for (const match of hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+(\d+)/gm)) {
    if (!lcidsByName.has(match[1])) lcidsByName.set(match[1], new Set());
    lcidsByName.get(match[1]).add(match[2]);
  }
  if (configuredCount > 0) {
    for (const [name, lcids] of lcidsByName) {
      if (lcids.size >= configuredCount) continue;
      console.error(
        `i18n:check: installer.nsh has ${name} for ${lcids.size} of ${configuredCount} installer languages, so the rest fall back to English`
      );
      recordFailure('Installer strings', configuredCount - lcids.size);
      failed = true;
    }
  }
  return failed;
}

/**
 * Rust reads the tray labels and the language codes from a generated artifact,
 * because it cannot import a frontend JSON at build time. A stale artifact
 * would ship a tray menu in the previous language, so the generator itself
 * decides whether it is current.
 */
function checkGeneratedArtifact() {
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'sync-languages.mjs'), '--check'], {
      stdio: 'pipe',
    });
    return false;
  } catch (error) {
    const detail = (error.stderr || '').toString().trim() || error.message;
    console.error(detail);
    recordFailure('Generated Rust artifact');
    return true;
  }
}

/**
 * User-facing text written inline instead of through the catalog. The key
 * checks only see strings that already have a key, so an English literal in a
 * `title` or `aria-label` ships untranslated to all six languages unnoticed.
 *
 * Only the attributes that render text are scanned, and an expression (braces)
 * is already localized. Empty `alt=""` is deliberate decoration and is skipped.
 */
function checkInlineUiText() {
  const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
  const attributePattern = new RegExp(`\\b(${ATTRIBUTES.join('|')})="([^"]*)"`, 'g');
  const BRAND_ONLY = /^(CyberWords|CyberGems)( Logo)?$/;
  const referenceValues = new Set(
    flattenValues(
      JSON.parse(fs.readFileSync(path.join(localesDir, `${DEFAULT_LOCALE}.json`), 'utf8'))
    ).values()
  );

  const problems = [];
  for (const file of sourceFiles(srcDir, ['.tsx'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(\/\/|\*)/.test(line)) continue;
      for (const match of line.matchAll(attributePattern)) {
        const [, attribute, value] = match;
        if (value === '') continue;
        if (!/[A-Za-zÀ-ÿ]/.test(value)) continue;
        if (BRAND_ONLY.test(value)) continue;
        const reason = referenceValues.has(value) ? 'key exists but not wired' : 'no catalog key';
        problems.push(`${path.relative(root, file)}:${i + 1}  ${attribute}  ${reason}  "${value}"`);
      }
    }
  }

  if (problems.length === 0) return false;
  console.error(`i18n:check: ${problems.length} inline user-facing string(s) bypass the catalog:`);
  for (const problem of problems.slice(0, 40)) console.error(`  - ${problem}`);
  recordFailure('Inline UI strings', problems.length);
  return true;
}

// Run only as a CLI. Importing this file to test its helpers must not scan the
// tree, print anything or set an exit code.
module.exports = {
  typographyProblems,
  TYPOGRAPHY_RULES,
  SORT_LABELS,
  placeholders,
  pluralBase,
  isExtraPluralForm,
  pluralReference,
  flatten,
  flattenValues,
  recordFailure,
  printFailureSummary,
  inlineLanguageMapProblems,
};

if (require.main === module) main();
