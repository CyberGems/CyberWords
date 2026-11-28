#!/usr/bin/env node
/**
 * i18n guard: fails when a translation key referenced by the frontend is
 * missing from en.json or es.json, or when the two files drift apart.
 *
 * The suite requires every user-facing string in both languages, so this
 * check compares the key sets rather than only the keys used in code.
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'frontend', 'src');
const localesDir = path.join(srcDir, 'i18n', 'locales');

const STATIC_KEY_RE = /\bt\(\s*['"]([a-zA-Z][a-zA-Z0-9_.-]*)['"]\s*[,)]/g;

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

function* sourceFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full);
    else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) yield full;
  }
}

/** Keys built dynamically, e.g. `settings.themes.${theme}`. */
const DYNAMIC_PREFIXES = ['settings.themes.'];

const enKeys = flatten(JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8')));
const esKeys = flatten(JSON.parse(fs.readFileSync(path.join(localesDir, 'es.json'), 'utf8')));

const used = new Set();
for (const file of sourceFiles(srcDir)) {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(STATIC_KEY_RE)) used.add(match[1]);
}

const problems = [];

for (const key of used) {
  if (DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
  if (!enKeys.has(key)) problems.push(`missing in en.json: ${key}`);
  if (!esKeys.has(key)) problems.push(`missing in es.json: ${key}`);
}

for (const key of enKeys) {
  if (!esKeys.has(key)) problems.push(`en-only key (add to es.json): ${key}`);
}
for (const key of esKeys) {
  if (!enKeys.has(key)) problems.push(`es-only key (add to en.json): ${key}`);
}

// Unused top-level sections are worth knowing about but are not fatal.
const unused = [...enKeys].filter(
  (key) =>
    !used.has(key) &&
    !DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
    !key.startsWith('common.') &&
    !key.startsWith('contextMenu.')
);

if (problems.length > 0) {
  console.error('i18n check failed:\n' + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}

console.log(
  `i18n ok: ${enKeys.size} keys in en.json, ${esKeys.size} in es.json, ${used.size} used in code`
);
if (unused.length > 0) {
  console.log(`note: ${unused.length} translated keys are not referenced yet:`);
  for (const key of unused.slice(0, 20)) console.log(`  · ${key}`);
}
