#!/usr/bin/env node
/**
 * Fast, isolated checks that do not need the app running.
 *
 * These cover the invariants that broke silently in other projects of this
 * suite: translation key parity, unreachable provider URLs, and the presence
 * of the capture routes the app depends on. They are deterministic and finish
 * in a second, so they can run on every change.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}: ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

console.log('CyberWords smoke checks');

// -- locale parity -------------------------------------------------------
check('every shipped locale has the same key set as the reference', () => {
  const registry = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend/src/i18n/languages.json'), 'utf8')
  );
  const flatten = (value, prefix = '', acc = []) => {
    for (const [key, child] of Object.entries(value)) {
      if (child && typeof child === 'object') flatten(child, `${prefix}${key}.`, acc);
      else acc.push(`${prefix}${key}`);
    }
    return acc;
  };
  const read = (code) =>
    flatten(
      JSON.parse(fs.readFileSync(path.join(root, `frontend/src/i18n/locales/${code}.json`), 'utf8'))
    );
  const reference = new Set(read(registry.defaultLanguage));
  assert(registry.languages.length > 0, 'the language registry ships no languages');
  for (const language of registry.languages) {
    const keys = read(language.code);
    const missing = [...reference].filter((key) => !keys.includes(key));
    const extra = keys.filter((key) => !reference.has(key));
    assert(
      missing.length === 0 && extra.length === 0,
      `${language.code}: missing ${JSON.stringify(missing)}, extra ${JSON.stringify(extra)}`
    );
  }
});

// -- capture cascade ----------------------------------------------------
check('capture cascade implements all three routes', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  assert(source.includes('via_uia'), 'missing UIA route');
  assert(source.includes('via_edit_control'), 'missing Win32 edit route');
  assert(source.includes('via_msaa'), 'missing MSAA route');
  // The packed-lParam detail is easy to "fix" back into a pointer and break
  // every classic edit control; guard it.
  assert(
    /MAKELPARAM|packed/.test(source),
    'EM_CHARFROMPOS must receive packed coordinates, not a POINTER'
  );
});

check('capture never looks up a whole title or field', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  // Links expose no TextPattern of their own; without walking up to the
  // document the UIA route falls through to MSAA, which returns the whole
  // link label (a video title, for example).
  assert(source.includes('text_pattern_at'), 'UIA route does not walk up to the owning pattern');
  assert(/one_word\(&text\)/.test(source), 'MSAA fallback does not reject multi-word values');
});

check('click capture never leaves a half gesture', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/click_capture.rs'), 'utf8');
  // Swallowing only the release left the source application with a mouse
  // button it never saw come up: the selection followed the pointer and the
  // panel stopped receiving hover. Both halves must belong to the lookup.
  const down = source.slice(
    source.indexOf('if message == down_msg'),
    source.indexOf('if message == up_msg')
  );
  assert(/return LRESULT\(1\)/.test(down), 'the press is forwarded to the application');
});

check('classic edit controls can be re-selected', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  // The edit route reports a point; without EM_SETSEL the panel would ask for
  // a highlight the control can never paint.
  assert(/EM_SETSEL/.test(source), 'edit captures cannot select their own word');
});

check('tooltips use the shared glass card', () => {
  const tooltip = fs.readFileSync(path.join(root, 'frontend/src/components/Tooltip.tsx'), 'utf8');
  assert(tooltip.includes('role="tooltip"'), 'tooltip is not exposed to assistive technology');
  const css = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');
  assert(css.includes('.tooltip-card'), 'tooltip glass card class is missing');
  assert(css.includes('hsl(var(--popover)'), 'tooltip does not use the theme tokens');
});

check('the panel highlights the captured word in its source', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(app.includes('select_source_word'), 'App never asks the backend to highlight the word');
  assert(/captured\.point/.test(app), 'highlight is not gated on the capture point');
});

// -- providers ----------------------------------------------------------
check('providers use keyless endpoints only', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/providers.rs'), 'utf8');
  const urls = [...source.matchAll(/https:\/\/[^"'`\s]+/g)].map((match) => match[0]);
  assert(urls.length >= 4, `expected at least 4 provider URLs, found ${urls.length}`);
  for (const url of urls) {
    assert(!/api[_-]?key|apikey|token=/i.test(url), `keyed endpoint slipped in: ${url}`);
  }
  assert(
    urls.some((url) => url.includes('translate.googleapis.com')),
    'Google translate endpoint missing'
  );
  assert(urls.some((url) => url.includes('datamuse')), 'Datamuse endpoint missing');
  assert(urls.some((url) => url.includes('dictionaryapi.dev')), 'Free Dictionary missing');
  assert(urls.some((url) => url.includes('mymemory')), 'MyMemory missing');
});

// -- theme coverage -----------------------------------------------------
check('all three themes are defined', () => {
  const css = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');
  for (const selector of [':root', '.gray', '.cyberwords']) {
    assert(css.includes(selector), `theme block ${selector} missing`);
  }
  const themeHook = fs.readFileSync(path.join(root, 'frontend/src/hooks/useTheme.ts'), 'utf8');
  for (const theme of ['cyberwords', 'gray', 'light']) {
    assert(themeHook.includes(theme), `theme id ${theme} not handled in useTheme`);
  }
});

// -- text field context menu -------------------------------------------
check('text fields route through the shared context menu', () => {
  const shared = fs.readFileSync(path.join(root, 'frontend/src/components/ContextMenu.tsx'), 'utf8');
  for (const label of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'delete']) {
    assert(shared.includes(`contextMenu.${label}`), `missing menu entry: ${label}`);
  }
  const field = fs.readFileSync(path.join(root, 'frontend/src/components/TextField.tsx'), 'utf8');
  assert(field.includes('useTextFieldContextMenu'), 'TextField does not use the shared hook');
  assert(field.includes('onContextMenu'), 'TextField does not wire onContextMenu');
});

// -- settings surface --------------------------------------------------
check('every settings field resolves to a catalog key', () => {
  const en = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend/src/i18n/locales/en.json'), 'utf8')
  );
  const settingsView = fs.readFileSync(
    path.join(root, 'frontend/src/components/SettingsView.tsx'),
    'utf8'
  );
  const referenced = [...settingsView.matchAll(/t\('(settings\.[a-zA-Z.]+)'/g)].map((m) => m[1]);
  for (const key of referenced) {
    const resolved = key.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), en);
    assert(resolved !== undefined, `SettingsView references missing key: ${key}`);
  }
});

// -- onboarding & tray pin gating --------------------------------------
check('first-run onboarding gates the tray pin tip until completed', () => {
  const libRs = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  assert(libRs.includes('onboarding_done'), 'lib.rs does not check onboarding_done');
  assert(libRs.includes('take_pending_onboarding'), 'take_pending_onboarding command missing');
  const appTsx = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(appTsx.includes('OnboardingView'), 'App.tsx does not render OnboardingView');
  const settingsView = fs.readFileSync(
    path.join(root, 'frontend/src/components/SettingsView.tsx'),
    'utf8'
  );
  assert(settingsView.includes('onShowOnboarding'), 'SettingsView lacks onboarding replay');
});

/**
 * A file that is both ignored and tracked is always a mistake: the ignore rule
 * says it is generated, and git keeps shipping it anyway. Tracking
 * `src-tauri/gen/schemas` was undone twice in this suite that way, so this asks
 * git for the whole class instead of naming one folder.
 */
check('no ignored file is tracked', () => {
  let tracked;
  try {
    tracked = execFileSync('git', ['ls-files', '-ci', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    // Not a git checkout (an exported release tree, for example).
    return;
  }
  assert(
    tracked.length === 0,
    `tracked: ${tracked.join(', ')} (run git rm -r --cached <path> for each)`
  );
  // The file the query above depends on: if it disappears while nothing is
  // tracked, the query stays clean and the next build reintroduces the problem.
  assert(
    fs.existsSync(path.join(root, 'src-tauri', '.gitignore')),
    'src-tauri/.gitignore is missing, so gen/schemas is not ignored (restore /target/ and /gen/schemas)'
  );
});

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nall smoke checks passed');
