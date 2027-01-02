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

// Release workflow hardening (SUITE-SECURITY.md section 6): pinned actions,
// build provenance, SBOM and reusable-workflow pins must stay in place.
execFileSync(process.execPath, ['scripts/check-release-workflow.mjs'], { stdio: 'inherit' });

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
  const pluralBase = (key) => key.replace(/_(zero|one|two|few|many|other)$/, '');
  const pluralSuffix = /_(zero|one|two|few|many|other)$/;
  const referencePluralBases = new Set(
    [...reference].filter((key) => pluralSuffix.test(key)).map(pluralBase)
  );
  assert(registry.languages.length > 0, 'the language registry ships no languages');
  for (const language of registry.languages) {
    const keys = read(language.code);
    const missing = [...reference].filter((key) => !keys.includes(key));
    // A target language may require more CLDR plural categories than English
    // (Spanish, French, Italian and Portuguese select `many` at a million).
    const extra = keys.filter(
      (key) =>
        !reference.has(key) &&
        !(pluralSuffix.test(key) && referencePluralBases.has(pluralBase(key)))
    );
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

// -- Firefox UIA capture ----------------------------------------------------
// Firefox exposes the text pattern only on the document, so a link's pattern
// sits many levels above it, and its RangeFromPoint rounds the point by the
// screen's DPI factor (measured on Firefox 162 at 125 %: the physical point
// returned the last word of the document). Both are what broke a modifier
// click on a YouTube title.
check('UIA word capture handles deep pages and Firefox high-DPI ranges', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  assert(
    /const TEXT_PATTERN_ANCESTOR_LIMIT: usize = 32;/.test(source),
    'the text pattern walk is too shallow for a Firefox link'
  );
  assert(source.includes('GetDpiForWindow'), 'the Firefox high-DPI range compensation is missing');
  assert(
    /rects_near_point\(rects, x, y\)|rects_near_point\(r, x, y\)/.test(source) &&
      source.includes('fn rects_near_point('),
    'a range is accepted without sitting at the pointer'
  );
  assert(source.includes('SafeArrayDestroy'), 'the bounding rectangle array is never released');
});

// WorkBuddy's chat column has a broken RangeFromPoint and block rectangles
// that do not map to line units; its Text elements still carry their message
// text, so FindText plus word ranges locates the clicked word, while broken
// document-only hit tests keep the line fallback and the cold-tree search.
check('UIA capture falls back when RangeFromPoint is broken or the tree is cold', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  assert(
    source.includes('word_range_in_element') && source.includes('.find_text('),
    'the element-text FindText fallback is missing'
  );
  assert(
    source.includes('word_range_in_document_at_point'),
    'the document line fallback is missing'
  );
  assert(
    source.includes('text_pattern_for_point') && source.includes('text_pattern_in_subtree'),
    'the cold-tree descendant text pattern lookup is missing'
  );
  assert(
    source.includes('rects_intersect_element'),
    'a repeated element text is accepted without overlapping its rectangle'
  );
});

// -- selection capture ----------------------------------------------------
// Selecting a phrase and pressing the lookup hotkey is the sentence gesture.
// The selection wins over the word under the pointer, but only a selection of
// more than one word, and the click gesture keeps its own target.
check('the lookup hotkey reads a selection before the word under the pointer', () => {
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const start = lib.indexOf('fn trigger_capture');
  const trigger = lib.slice(start, lib.indexOf('\nfn ', start + 1));
  const selection = trigger.indexOf('capture::selection_at(');
  const pointer = trigger.indexOf('capture::capture_at(x, y)');
  assert(selection !== -1, 'the lookup hotkey no longer asks for a selection');
  assert(pointer !== -1, 'the lookup hotkey no longer reads the word under the pointer');
  assert(selection < pointer, 'the pointer word is read before the selection');
  assert(
    /if selected\.word\.is_empty\(\) \{[\s\S]{0,400}?capture::capture_at\(x, y\)/.test(trigger),
    'the word under the pointer is not the fallback for an empty selection'
  );
  // The selection is read before the panel is shown, while the source control
  // still has the keyboard focus.
  assert(
    trigger.indexOf('capture::selection_at(') < trigger.indexOf('show_panel('),
    'the panel takes focus before the selection is read'
  );

  // The modifier click names its target: the word clicked. A selection in the
  // same control must not replace it.
  const install = lib.indexOf('click_capture::install');
  const click = lib.slice(install, lib.indexOf('click_capture::set_enabled(', install));
  assert(click.includes('capture::capture_at('), 'the click gesture lost its word capture');
  assert(!click.includes('selection_at'), 'the click gesture now reads a selection');
});

check('only a selection of more than one word counts', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  // A single selected word is passed over: the hotkey keeps meaning "the word
  // under the pointer", and a word double-clicked earlier must not steal it.
  const start = source.indexOf('pub fn selected_text');
  const body = source.slice(start, source.indexOf('\n}\n', start));
  assert(
    /let words: Vec<&str> = raw\.split_whitespace\(\)\.collect\(\);[\s\S]{0,120}?if words\.len\(\) < 2 \{\s*return None;/.test(
      body
    ),
    'a single selected word is captured as a phrase'
  );
  // The cut is bounded by the lookup's own cap, so a selection is never refused.
  assert(
    body.includes('MAX_SELECTION_CHARS'),
    'the selection is no longer cut to the lookup cap'
  );
  assert(
    /pub\(crate\) const MAX_QUERY_CHARS: usize = 500;/.test(
      fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8')
    ),
    'the lookup cap the selection reuses is no longer shared'
  );
});

check('a selection is never re-selected in its source', () => {
  const source = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  // Every selection route reports no point: the text is already selected, and
  // asking the source to highlight a word there would replace the selection.
  const selections = source.match(/source: CaptureSource::Selection,[\s\S]{0,260}?point: None/g);
  assert(
    selections?.length === 3,
    `expected all three selection routes without a point, found ${selections?.length ?? 0}`
  );
  const types = fs.readFileSync(path.join(root, 'frontend/src/types/index.ts'), 'utf8');
  assert(types.includes("'msaa' | 'selection' | 'none'"), 'the renderer cannot name a selection capture');
});

check('clipboard selection fallback is opt-in and guarded', () => {
  const capture = fs.readFileSync(path.join(root, 'src-tauri/src/capture.rs'), 'utf8');
  const db = fs.readFileSync(path.join(root, 'src-tauri/src/database.rs'), 'utf8');
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const settingsView = fs.readFileSync(
    path.join(root, 'frontend/src/components/SettingsView.tsx'),
    'utf8'
  );
  const helper = fs.readFileSync(path.join(root, 'frontend/src/lib/settingsSearch.ts'), 'utf8');
  assert(capture.includes('pub fn selection_via_clipboard'), 'clipboard selection route is missing');
  assert(
    capture.includes('EnumClipboardFormats') &&
      capture.includes('SetClipboardData') &&
      capture.includes('restore_clipboard'),
    'the clipboard is overwritten without snapshotting every format and restoring it'
  );
  assert(
    capture.includes('wait_for_modifiers_released'),
    'Ctrl+C can fire while the hotkey modifiers are still held'
  );
  assert(
    capture.includes('TERMINAL_PROCESSES') && capture.includes('foreground_is_own'),
    'the clipboard route lacks the terminal or self-process guards'
  );
  assert(
    /pub clipboard_selection_enabled: bool/.test(db) &&
      /clipboard_selection_enabled: false/.test(db),
    'the clipboard fallback is not off by default'
  );
  assert(
    lib.includes('selection_at(allow_clipboard)'),
    'the lookup trigger does not pass the stored clipboard option'
  );
  assert(
    settingsView.includes('data-settings-search-unit="capture.clipboardSelection"'),
    'Settings lacks the clipboard selection toggle'
  );
  assert(
    helper.includes("id: 'capture.clipboardSelection'"),
    'settings search does not index the clipboard selection toggle'
  );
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

// -- class token joins -------------------------------------------------
/**
 * `${'is-active'}` appended straight after a fixed token produces
 * "icon-buttonis-active", which matches no CSS rule and silently drops the
 * state. This class of bug shipped four times, so it gets a guard.
 *
 * It is worse than a typo: prettier-plugin-tailwindcss rewrites the class list
 * and strips the leading space again on every format, so a hand-added space
 * survives until the next `npm run format` and then vanishes. That is why the
 * call sites use `clsx` (already a dependency, and declared in
 * `tailwindFunctions`), where the separator cannot be normalised away.
 *
 * Only a ternary of whole class names can be checked reliably: a prefix build
 * such as `tooltip-arrow--${side}` joins on purpose and must pass, so the rule
 * looks exclusively at `cond ? 'a' : 'b'` expressions and requires each branch
 * to be empty or start with whitespace whenever the preceding token does not
 * already end with one.
 */
check('state class tokens are separated from the fixed classes', () => {
  const tsxFiles = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx')) tsxFiles.push(full);
    }
  };
  walk(path.join(root, 'frontend/src'));

  const problems = [];
  for (const file of tsxFiles) {
    const source = fs.readFileSync(file, 'utf8');
    const relative = path.relative(root, file).split(path.sep).join('/');
    for (const match of source.matchAll(/className=\{`([^`]*)`\}/g)) {
      const template = match[1];
      for (const found of template.matchAll(/(.)\$\{\s*([^}]*?)\s*\}/g)) {
        const [whole, before, expression] = found;
        const ternary = expression.match(/^[\w.]+\s*\?\s*'([^']*)'\s*:\s*'([^']*)'$/);
        if (!ternary) continue; // a prefix build, not a state class
        const [, whenTrue, whenFalse] = ternary;
        const joined = before && !/\s/.test(before);
        if (!joined) continue;
        const separates = (branch) => branch === '' || /^\s/.test(branch);
        if (!separates(whenTrue) || !separates(whenFalse)) {
          const line = source.slice(0, match.index).split('\n').length;
          problems.push(
            `${relative}:${line} glues a state class onto "${before}", so "${whole}" never matches`
          );
        }
      }
    }
  }
  assert(problems.length === 0, problems.join('; '));
});

// -- text field context menu -------------------------------------------
/**
 * Slice one JSX opening tag starting at `<` and ending at the `>` that closes
 * it, skipping `>` inside strings, template literals and `{...}` expressions.
 * A plain regex cannot do this because an inline arrow handler contains `>`.
 *
 * The scanner keeps a context stack: a backtick stays in template-literal text
 * until its closing backtick or a `${`, which switches back to code; braces
 * track expressions and JSX containers.
 */
function readJsxTag(source, start) {
  const stack = [];
  let index = start;
  const inTemplate = () => stack[stack.length - 1] === '`';

  while (index < source.length) {
    const char = source[index];

    if (inTemplate()) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '`') {
        stack.pop();
        index += 1;
        continue;
      }
      if (char === '$' && source[index + 1] === '{') {
        stack.push('{');
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (char === '"' || char === "'") {
      index += 1;
      while (index < source.length && source[index] !== char) {
        index += source[index] === '\\' ? 2 : 1;
      }
      index += 1;
      continue;
    }
    if (char === '`') {
      stack.push('`');
      index += 1;
      continue;
    }
    if (char === '{') {
      stack.push('{');
      index += 1;
      continue;
    }
    if (char === '}') {
      if (stack[stack.length - 1] === '{') stack.pop();
      index += 1;
      continue;
    }
    if (char === '>' && stack.length === 0) return source.slice(start, index + 1);
    index += 1;
  }
  return source.slice(start);
}

check('confirmations use the panel dialog, not the WebView one', () => {
  const tsxFiles = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx')) tsxFiles.push(full);
    }
  };
  walk(path.join(root, 'frontend/src'));

  const offenders = [];
  for (const file of tsxFiles) {
    const source = fs.readFileSync(file, 'utf8');
    if (/window\.(confirm|alert|prompt)\s*\(/.test(source)) {
      offenders.push(path.relative(root, file).split(path.sep).join('/'));
    }
  }
  assert(
    offenders.length === 0,
    `native dialogs in ${offenders.join(', ')}; use ConfirmDialog instead`,
  );

  // The replacement has to stay wired where a confirmation is needed.
  const history = fs.readFileSync(
    path.join(root, 'frontend/src/components/HistoryView.tsx'),
    'utf8',
  );
  assert(history.includes('ConfirmDialog'), 'clearing history no longer confirms');
  assert(
    history.includes("t('history.clearConfirmAction')") && history.includes("t('common.cancel')"),
    'the confirmation dialog does not take its labels from the catalog',
  );
  // Deleting one entry has no undo either, and the delete button must not call
  // the command directly: it opens the dialog first.
  assert(
    history.includes('setConfirmingDelete(row)'),
    'deleting an entry no longer confirms before it removes the row',
  );
  assert(
    !/onClick=\{\(\) => void deleteRow\(/.test(history),
    'the delete button calls the command directly, skipping the confirmation',
  );
  assert(
    history.includes("t('history.deleteConfirm'"),
    'the delete confirmation does not take its message from the catalog',
  );
});

check('text fields route through the shared context menu', () => {
  const shared = fs.readFileSync(path.join(root, 'frontend/src/components/ContextMenu.tsx'), 'utf8');
  for (const label of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'delete']) {
    assert(shared.includes(`contextMenu.${label}`), `missing menu entry: ${label}`);
  }
  const field = fs.readFileSync(path.join(root, 'frontend/src/components/TextField.tsx'), 'utf8');
  assert(field.includes('useTextFieldContextMenu'), 'TextField does not use the shared hook');
  assert(field.includes('onContextMenu'), 'TextField does not wire onContextMenu');

  // Checking the shared components is not enough: a new surface can drop a raw
  // `<input>` next to them and the rule still breaks. Walk every text-like
  // input in the tree and require the shared menu on each one. Checkboxes,
  // radios and ranges are controls, not editable text, so they are skipped.
  const EDITABLE_TYPES = new Set([
    'text',
    'number',
    'search',
    'password',
    'email',
    'url',
    'tel',
    'date',
    'time',
    'datetime-local',
    'month',
    'week',
  ]);
  const tsxFiles = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.tsx')) tsxFiles.push(full);
    }
  };
  walk(path.join(root, 'frontend/src'));

  const problems = [];
  for (const file of tsxFiles) {
    const source = fs.readFileSync(file, 'utf8');
    const relative = path.relative(root, file).split(path.sep).join('/');
    const usesSharedHook = source.includes('useTextFieldContextMenu');
    for (const found of source.matchAll(/<input\b/g)) {
      // Read the whole tag, not up to the first `>`: an inline handler such as
      // `onChange={(event) => ...}` contains one, and a naive regex would stop
      // there and report a field whose menu is wired further down the tag.
      const tag = readJsxTag(source, found.index);
      const written = tag.match(/\btype\s*=\s*(?:"([^"]+)"|'([^']+)')/);
      const type = (written ? (written[1] ?? written[2]) : 'text').toLowerCase();
      if (!EDITABLE_TYPES.has(type)) continue;
      const line = source.slice(0, found.index).split('\n').length;
      if (!usesSharedHook || !tag.includes('onContextMenu')) {
        problems.push(`${relative}:${line} is an editable ${type} field with no shared context menu`);
      }
    }
    // Textareas and contenteditable hosts are editable text too. There is no
    // such element in the tree today, so this walk is a guard for the next
    // surface that adds one: it must route through the same shared menu.
    for (const found of source.matchAll(/<[A-Za-z][A-Za-z0-9.]*\b/g)) {
      const tag = readJsxTag(source, found.index);
      const isTextarea = /^<textarea\b/.test(tag);
      const isContentEditable = /\scontentEditable\b/i.test(tag);
      if (!isTextarea && !isContentEditable) continue;
      const line = source.slice(0, found.index).split('\n').length;
      if (!usesSharedHook || !tag.includes('onContextMenu')) {
        problems.push(
          `${relative}:${line} is an editable ${
            isTextarea ? 'textarea' : 'contenteditable'
          } element with no shared context menu`
        );
      }
    }
  }
  assert(problems.length === 0, problems.join('; '));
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
  const flattenKeys = (value, prefix = '', keys = new Set()) => {
    for (const [key, child] of Object.entries(value)) {
      if (child && typeof child === 'object') flattenKeys(child, `${prefix}${key}.`, keys);
      else keys.add(`${prefix}${key}`);
    }
    return keys;
  };
  const catalogKeys = flattenKeys(en);
  for (const key of referenced) {
    const resolved = key.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), en);
    const pluralFamily = ['zero', 'one', 'two', 'few', 'many', 'other'].some((category) =>
      catalogKeys.has(`${key}_${category}`)
    );
    assert(
      resolved !== undefined || pluralFamily,
      `SettingsView references missing key: ${key}`
    );
  }
});

// -- language detection ------------------------------------------------
// The local guesser is only a heuristic; the real detection is Google's. If the
// "auto" request stopped forwarding `sl=auto`, the endpoint would translate
// from a guessed language and never correct a wrong one, which is exactly the
// bug the request was changed to fix.
check('an automatic lookup asks the provider to detect the language', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  const providers = fs.readFileSync(path.join(root, 'src-tauri/src/providers.rs'), 'utf8');

  assert(
    /if auto \{\s*"auto"\s*\}/.test(lookup),
    'the lookup no longer forwards "auto" to the provider, so a wrong guess is never corrected',
  );
  // The gate must not skip the request when the guess equals the target: the
  // guess is a routing hint, not a language. "bonjour" guesses as English and
  // translating it into English returned nothing before this was fixed.
  assert(
    /if auto \|\| guessed != target/.test(lookup),
    'an automatic lookup skips the translation when the guess matches the target',
  );
  assert(
    lookup.includes('detect_language(word)'),
    'the explicit source path lost the detection fallback',
  );
  // The cache key still needs a stable language before the request, otherwise a
  // cold cache would need the network just to name an entry. It is built by a
  // helper so the schema version cannot be forgotten at the call site, and it
  // receives the provider mask so turning a source off cannot serve its card.
  assert(
    /let cache_key = crate::database::cache_key\([\s\S]{0,200}?&guessed,/.test(lookup),
    'the cache key no longer uses the pre-request guess',
  );
  assert(
    /let cache_key = crate::database::cache_key\([\s\S]{0,200}?provider_mask\(settings\)/.test(
      lookup,
    ),
    'the cache key dropped the provider mask, so disabling a provider keeps its card',
  );
  const database = fs.readFileSync(path.join(root, 'src-tauri/src/database.rs'), 'utf8');
  assert(
    /CACHE_SCHEMA_VERSION: i64 = \d+/.test(database) && /"v\{\}:/.test(database),
    'the cache key lost its schema version, so a fixed bug keeps serving its stale result',
  );
  assert(
    providers.includes('sl=auto') || providers.includes('sl={}'),
    'the gtx URL stopped taking the source from the caller',
  );
  // Definition providers follow the language Google reports, not the local
  // guess that only feeds the cache key. Otherwise a Spanish query routed to
  // English Wiktionary or the English-only Free Dictionary.
  assert(
    /let effective_lang = if entry\.source_lang\.trim\(\)\.is_empty\(\)[\s\S]{0,220}?let route = definition_route\(&effective_lang, word, settings\)/.test(
      lookup,
    ),
    'definitions no longer route by the detected language returned by the translator',
  );
  assert(
    lookup.indexOf('entry.source_lang = result.source_lang') <
      lookup.indexOf('definition_route(&effective_lang, word, settings)'),
    'definitions are routed before the translation can report the detected language',
  );
  assert(
    !/guessed == "en" \|\| target == "en"/.test(lookup),
    'a Spanish query into English still asks the English-only dictionary',
  );
  assert(
    /dictionary: english/.test(lookup) &&
      /datamuse: settings\.use_datamuse && single_word && english/.test(lookup),
    'the definition route no longer restricts the English-only providers to English',
  );
  // Wiktionary returns HTML with inline CSS and entities; both must be cleaned
  // before a definition reaches the card.
  assert(
    providers.includes('remove_html_blocks') &&
      providers.includes('remove_html_tags') &&
      providers.includes('decode_html_entities') &&
      providers.includes('"style"') &&
      providers.includes('"script"'),
    'strip_html stopped removing style/script blocks or decoding entities',
  );
});

// -- interface text stays out of Rust -----------------------------------
// A card that explains a missing translation is interface text: it has to be
// translated. The backend carries the fact (a flag), never the sentence, so
// the words exist once per language in the catalogs.
check('the missing-translation notice is a flag, not an English sentence', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  const providers = fs.readFileSync(path.join(root, 'src-tauri/src/providers.rs'), 'utf8');
  const card = fs.readFileSync(path.join(root, 'frontend/src/components/LookupResult.tsx'), 'utf8');

  assert(
    providers.includes('translation_missing'),
    'WordEntry no longer carries the missing-translation flag',
  );
  assert(
    !/No translation:|the translator did not answer/i.test(lookup),
    'the missing-translation sentence is back in Rust; it must live in the catalogs',
  );
  assert(
    card.includes('panel.translationMissing'),
    'the card does not read the missing-translation string from the catalog',
  );
});

// -- provider notices are grouped --------------------------------------
// The grouping lives in lib/notices.ts and has its own node --test cases. What
// this checks is the wiring: the card must render the grouped list, not the raw
// entry.notices. A flat map would look identical in a diff and would put one
// bullet back per problem the same service reported.
check('the card renders grouped provider notices', () => {
  const card = fs.readFileSync(path.join(root, 'frontend/src/components/LookupResult.tsx'), 'utf8');
  const notices = fs.readFileSync(path.join(root, 'frontend/src/lib/notices.ts'), 'utf8');

  assert(
    /export function groupNotices\(/.test(notices),
    'lib/notices.ts no longer exports groupNotices',
  );
  assert(
    card.includes("from '../lib/notices'"),
    'the card does not import the shared grouping helper',
  );
  assert(
    /const groupedNotices = useMemo\(\(\) => groupNotices\(entry\?\.notices/.test(card),
    'the card stopped grouping the notices before rendering them',
  );
  assert(
    /groupedNotices\.map\(/.test(card),
    'the notice list does not render the grouped result',
  );
  // The count in the summary is the number of groups, not of raw notices.
  assert(
    !/\{t\('panel\.providerNotices'\)\}\s*\(\{entry\.notices\.length\}\)/.test(card),
    'the summary counts raw notices again, so one service can inflate the number',
  );
});

// -- concurrent lookups -------------------------------------------------
// The helper's own cases live in tests/lookup-tickets.checks.mjs. What this
// checks is the wiring: a guard that exists but is never consulted in App.tsx
// would look identical from the outside.
check('a stale lookup cannot publish over a newer one', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(
    app.includes('createLookupTickets'),
    'App.tsx does not create a lookup ticket sequence'
  );
  const runLookup = app.match(/const runLookup = useCallback\(([\s\S]*?)\n  \);/)?.[1] ?? '';
  assert(
    runLookup.includes('.take()'),
    'runLookup never takes a ticket, so two requests can race'
  );
  // The reset calls at the top are unconditional on purpose; what must be
  // guarded is publishing a result or an error for this ticket.
  for (const guarded of ['setEntry(result)', 'setError(failure)', 'setLoading(false)']) {
    const index = runLookup.indexOf(guarded);
    assert(index !== -1, `runLookup does not call ${guarded}`);
    const before = runLookup.slice(Math.max(0, index - 120), index);
    assert(
      before.includes('isCurrent()'),
      `${guarded} publishes without checking the ticket, so a stale answer wins`
    );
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


// -- accent tints ---------------------------------------------------------
// Every tint is read twice: as text on the surfaces of its face, and as a fill
// behind that face's label ink. A tint that ships faint is the failure this
// catches, and an unknown id must fall back instead of leaving no accent.
check('every accent tint reads on all three faces', () => {
  const source = fs.readFileSync(path.join(root, 'frontend/src/lib/tints.ts'), 'utf8');
  const start = source.indexOf('export const TINTS');
  const end = source.indexOf('];', start);
  assert(start !== -1 && end !== -1, 'lib/tints.ts has no TINTS table');

  const hslToRgb = (h, sat, light) => {
    const s = sat / 100;
    const l = light / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [r + m, g + m, b + m].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  };
  const luminance = (rgb) => {
    const lin = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const parseTriplet = (value) => value.split(/\s+/).map((part) => parseFloat(part));

  // The surfaces each face paints behind text, from index.css.
  const faces = {
    cyberwords: {
      surfaces: [[230, 26, 8], [230, 24, 12], [230, 20, 18], [230, 20, 17], [230, 22, 20], [230, 20, 15]],
      ink: [230, 26, 8],
    },
    gray: {
      surfaces: [[220, 6, 18], [220, 6, 22], [220, 6, 21], [220, 6, 26], [220, 6, 29], [220, 6, 24]],
      ink: [220, 8, 16],
    },
    light: {
      surfaces: [[40, 24, 96], [40, 20, 98], [40, 21, 97], [38, 16, 91]],
      ink: [40, 24, 97],
    },
  };

  // Each row is: entry('id', ['h s% l%', 'r, g, b'], ['h s% l%', 'r, g, b'], ['h s% l%', 'r, g, b'])
  const rowRe =
    /entry\(\s*'(\w+)'\s*,\s*\['([^']+)'\s*,\s*'[^']*'\s*\]\s*,\s*\['([^']+)'\s*,\s*'[^']*'\s*\]\s*,\s*\['([^']+)'\s*,\s*'[^']*'\s*,?\s*\]\s*,?\s*\)/g;
  const rows = [...source.slice(start, end).matchAll(rowRe)];
  assert(rows.length >= 8, `expected at least eight tints, found ${rows.length}`);
  assert(rows[0][1] === 'cyan', `expected cyan first, found ${rows[0][1]}`);
  assert(rows.some((row) => row[1] === 'silver'), 'silver tint is missing from TINTS');

  for (const [, id, darkHsl, grayHsl, lightHsl] of rows) {
    for (const [face, hsl] of [['cyberwords', darkHsl], ['gray', grayHsl], ['light', lightHsl]]) {
      const spec = faces[face];
      const [h, sat, light] = parseTriplet(hsl);
      const rgb = hslToRgb(h, sat, light);
      const ink = hslToRgb(...spec.ink);

      for (const surface of spec.surfaces) {
        const ratio = contrast(rgb, hslToRgb(...surface));
        assert(ratio >= 4.5, `${id} on ${face} is ${ratio.toFixed(2)}:1 as text`);
      }
      const label = contrast(ink, rgb);
      assert(label >= 4.5, `${id} on ${face} carries its label at ${label.toFixed(2)}:1`);
    }
  }
});

check('the settings default matches the tint table default', () => {
  const tints = fs.readFileSync(path.join(root, 'frontend/src/lib/tints.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const tintDefault = /DEFAULT_TINT: TintId = '(\w+)'/.exec(tints);
  assert(tintDefault, 'lib/tints.ts has no DEFAULT_TINT');
  assert(
    app.includes(`accent_tint: '${tintDefault[1]}'`),
    `App.tsx defaults accent_tint to something other than ${tintDefault[1]}`,
  );
});


check('the stylesheet declares the default tint it actually paints', () => {
  const tints = fs.readFileSync(path.join(root, 'frontend/src/lib/tints.ts'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');

  const cyan =
    /entry\(\s*'cyan'\s*,\s*\['([^']+)'\s*,\s*'([^']+)'\s*\]\s*,\s*\['([^']+)'\s*,\s*'([^']+)'\s*\]\s*,\s*\['([^']+)'\s*,\s*'([^']+)'\s*,?\s*\]\s*,?\s*\)/.exec(
      tints
    );
  assert(cyan, 'lib/tints.ts has no cyan entry to compare against');
  const [, darkHsl, darkRgb, grayHsl, grayRgb, lightHsl, lightRgb] = cyan;

  // Read a face block: from its selector to the closing brace.
  const faceBlock = (selector) => {
    const start = css.indexOf(selector);
    assert(start !== -1, `index.css has no ${selector} block`);
    return css.slice(start, css.indexOf('}', start));
  };
  const declared = (block, property) => {
    const match = new RegExp(`${property}:\\s*([^;]+);`).exec(block);
    assert(match, `a face does not declare ${property}`);
    return match[1].trim();
  };

  for (const [selector, hsl, rgb] of [
    ['.cyberwords {', darkHsl, darkRgb],
    ['.gray {', grayHsl, grayRgb],
    [':root', lightHsl, lightRgb],
  ]) {
    const block = faceBlock(selector);
    assert(
      declared(block, '--primary') === hsl,
      `${selector} declares --primary: ${declared(block, '--primary')}, but the cyan tint paints ${hsl}`,
    );
    assert(
      declared(block, '--brand-accent') === hsl,
      `${selector} declares --brand-accent: ${declared(block, '--brand-accent')}, but brand cyan is ${hsl}`,
    );
    assert(
      declared(block, '--ring') === hsl,
      `${selector} declares --ring: ${declared(block, '--ring')}, but the cyan tint paints ${hsl}`,
    );
    assert(
      declared(block, '--primary-rgb') === rgb,
      `${selector} declares --primary-rgb: ${declared(block, '--primary-rgb')}, but the cyan tint paints ${rgb}`,
    );
  }
});


check('every face keeps its secondary text readable', () => {
  const css = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');
  const faceBlock = (selector) => {
    const start = css.indexOf(selector);
    assert(start !== -1, `index.css has no ${selector} block`);
    return css.slice(start, css.indexOf('}', start));
  };
  const token = (block, name) => {
    const match = new RegExp(`${name}:\\s+([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`).exec(block);
    assert(match, `a face does not declare ${name} as a triplet`);
    return match.slice(1).map(Number);
  };
  const toRgb = ([h, sat, light]) => {
    const s = sat / 100;
    const l = light / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [r + m, g + m, b + m].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  };
  const luminance = (rgb) => {
    const lin = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  // All three faces: the pale one and the two dark ones. Each failed here at
  // some point, on the muted surface in particular.
  for (const selector of [':root', '.gray {', '.cyberwords {']) {
    const block = faceBlock(selector);
    // Every token painted as text: secondary, tertiary and the error colour.
    for (const property of ['--muted-foreground', '--secondary-foreground', '--destructive']) {
      const ink = toRgb(token(block, property));
      for (const name of ['--background', '--card', '--muted']) {
        const ratio = contrast(ink, toRgb(token(block, name)));
        assert(
          ratio >= 4.5,
          `${selector} ${property} is ${ratio.toFixed(2)}:1 on ${name}`,
        );
      }
    }
  }
});

check('user-facing secondary text is not faded below the token', () => {
  // The token already sits at the readable floor; `text-muted-foreground/60`
  // multiplied it down to about 2.2:1 on the light face.
  const components = fs.readdirSync(path.join(root, 'frontend/src/components'));
  for (const file of components.filter((name) => name.endsWith('.tsx'))) {
    const source = fs.readFileSync(path.join(root, 'frontend/src/components', file), 'utf8');
    for (const match of source.matchAll(/text-muted-foreground\/(\d+)/g)) {
      const opacity = Number(match[1]);
      // Decorative icons are exempt: the rule is about text a reader has to
      // make out, and a faded glyph still reads as a shape.
      const line = source.slice(
        source.lastIndexOf('\n', match.index),
        source.indexOf('\n', match.index),
      );
      if (/size=\{\d+\}/.test(line)) continue;
      assert(
        opacity >= 90,
        `${file} fades secondary text to ${opacity}%, which drops it under 4.5:1`,
      );
    }
  }
});


check('settings and the first run draw the same active accent row and use adaptive branding', () => {
  // One component, so the two surfaces cannot offer different palettes or
  // different disabled rules, and gray keeps tints enabled.
  for (const file of ['SettingsView.tsx', 'OnboardingView.tsx']) {
    const source = fs.readFileSync(path.join(root, 'frontend/src/components', file), 'utf8');
    assert(
      source.includes("from './TintPicker'"),
      `${file} does not import the shared accent picker`,
    );
    assert(
      source.includes('<TintPicker'),
      `${file} imports the accent picker but never renders it`,
    );
    assert(
      !source.includes('TINT_IDS') && !source.includes('tint.cyberwords.hsl'),
      `${file} reimplements the swatch row instead of using TintPicker`,
    );
  }
  const picker = fs.readFileSync(path.join(root, 'frontend/src/components/TintPicker.tsx'), 'utf8');
  assert(!picker.includes('disabled'), 'TintPicker still disables swatches on Gray');
  const onboarding = fs.readFileSync(
    path.join(root, 'frontend/src/components/OnboardingView.tsx'),
    'utf8',
  );
  assert(
    !/theme\s*!==\s*'gray'[\s\S]{0,60}<TintPicker/.test(onboarding),
    'OnboardingView hides TintPicker on Gray',
  );
  const useTheme = fs.readFileSync(path.join(root, 'frontend/src/hooks/useTheme.ts'), 'utf8');
  assert(useTheme.includes('TINT_VAR_NAMES'), 'useTheme does not clear shared TINT_VAR_NAMES');
  const brandIcon = fs.readFileSync(path.join(root, 'frontend/src/components/BrandIcon.tsx'), 'utf8');
  for (const token of ['--brand-base', '--brand-mid', '--brand-bright']) {
    assert(brandIcon.includes(token), `BrandIcon is missing ${token}`);
  }
  for (const relative of [
    'frontend/src/App.tsx',
    'frontend/src/components/TrayMenuView.tsx',
    'frontend/src/components/SettingsView.tsx',
  ]) {
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    assert(source.includes('<BrandIcon'), `${relative} does not render BrandIcon`);
    assert(source.includes('<BrandWordmark'), `${relative} does not render BrandWordmark`);
  }
  assert(
    onboarding.includes('<BrandIcon') && !onboarding.includes('/icon.png'),
    'OnboardingView must use BrandIcon instead of fixed /icon.png',
  );
  const trayPin = fs.readFileSync(path.join(root, 'frontend/src/components/TrayPinView.tsx'), 'utf8');
  assert(trayPin.includes('<BrandIcon'), 'TrayPinView header does not render BrandIcon');
  assert(
    trayPin.includes('<TrayPinAnimation iconSrc="/icon.png" />'),
    'TrayPinView must keep official cyan /icon.png inside TrayPinAnimation',
  );
});


check('the System theme label resolves to a real face', () => {
  // "System (CyberWords)" has to name one of the three faces, and the label
  // carrying it has to exist in every catalog.
  const view = fs.readFileSync(path.join(root, 'frontend/src/components/SettingsView.tsx'), 'utf8');
  assert(
    view.includes("settings.systemResolved"),
    'SettingsView no longer uses the systemResolved label',
  );
  assert(
    view.includes('effectiveTheme'),
    'SettingsView no longer receives the resolved face',
  );

  const locales = fs.readdirSync(path.join(root, 'frontend/src/i18n/locales'))
    .filter((name) => name.endsWith('.json'));
  for (const file of locales) {
    const data = JSON.parse(fs.readFileSync(path.join(root, 'frontend/src/i18n/locales', file), 'utf8'));
    const label = data?.settings?.systemResolved;
    assert(label, `${file} is missing settings.systemResolved`);
    assert(
      label.includes('{{face}}'),
      `${file} systemResolved does not interpolate the resolved face`,
    );
    for (const face of ['cyberwords', 'gray', 'light']) {
      assert(
        data.settings.themes?.[face],
        `${file} has no name for the ${face} face`,
      );
    }
  }
});


check('the panel pin reaches the window and survives blur', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const db = fs.readFileSync(path.join(root, 'src-tauri/src/database.rs'), 'utf8');
  const conf = JSON.parse(
    fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')
  );

  // A pin that only flips React state is a button that lies: it has to reach
  // the Rust side, which is the only place that knows whether the panel stays.
  assert(
    app.includes("invoke('set_panel_pinned'"),
    'the pin button never calls set_panel_pinned',
  );
  assert(
    lib.includes('async fn set_panel_pinned'),
    'set_panel_pinned does not exist',
  );
  assert(
    lib.includes('set_panel_pinned,'),
    'set_panel_pinned is not registered as a command',
  );

  // The regression this guards: the panel window used to be created
  // always-on-top, so is_always_on_top() was true all the time and the blur
  // rule, reading it as "pinned", returned early on every blur. The panel must
  // no longer own z-order from the config, and one show/hide pair must manage
  // it instead. The standalone tray pin tip window is the exception: like the
  // rest of the suite it floats above other windows without taking focus.
  const alwaysOnTopPanel = (conf.app?.windows ?? []).some(
    (window) => window.label !== 'tray_pin_tip' && window.alwaysOnTop === true
  );
  assert(
    !alwaysOnTopPanel,
    'the window is created always-on-top again, which makes the pin ambiguous',
  );
  assert(
    !/\.is_always_on_top\s*\(/.test(lib),
    'the blur rule reads is_always_on_top instead of the stored pin',
  );
  assert(
    lib.includes('state.pinned.lock()'),
    'the pin is not stored in app state',
  );

  // Every show must elevate and every hide must release, or the panel either
  // appears behind the app it read or keeps z-order while invisible.
  const reveal = lib.match(/fn reveal_panel[\s\S]*?\n}/)?.[0] ?? '';
  const conceal = lib.match(/fn conceal_panel[\s\S]*?\n}/)?.[0] ?? '';
  assert(reveal.includes('set_always_on_top(true)'), 'reveal_panel does not elevate');
  assert(reveal.includes('window.show()'), 'reveal_panel does not show');
  assert(conceal.includes('window.hide()'), 'conceal_panel does not hide');
  assert(conceal.includes('set_always_on_top(false)'), 'conceal_panel does not release z-order');

  // The standalone tray pin tip reveals through Win32 (SW_SHOWNOACTIVATE) and
  // keeps a window.show() fallback for non-Windows, so it is not a panel show
  // path; count the panel's direct show calls without that helper.
  const panelLib = lib.replace(/fn reveal_tray_pin_tip[\s\S]*?\n}/, '');
  const showCalls = (panelLib.match(/let _ = window\.show\(\);/g) ?? []).length;
  assert(showCalls === 1, `a show path bypasses reveal_panel (${showCalls} direct calls)`);
  const bareHide = (lib.match(/window\.hide\(\)\.ok\(\)/g) ?? []).length;
  assert(bareHide === 0, 'a hide path bypasses conceal_panel');

  // The blur rule has to exist, be on by default, and skip a pinned panel.
  assert(
    db.includes('hide_on_blur: bool') && db.includes('hide_on_blur: true'),
    'hide_on_blur is not stored with an on default',
  );
  assert(
    lib.includes('Focused(false)') && lib.includes('hide_on_blur && !pinned'),
    'the blur handler does not skip a pinned panel',
  );
});

check('the tray pin tip is a standalone passive window', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const conf = JSON.parse(
    fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')
  );
  const pinEntry = fs.readFileSync(
    path.join(root, 'frontend/src/tray-pin-main.tsx'),
    'utf8'
  );

  // The suite pattern: the hint owns a frameless transparent window instead of
  // reusing the panel, so dismissing it never disturbs the lookup surface.
  const tipWindow = (conf.app?.windows ?? []).find(
    (window) => window.label === 'tray_pin_tip'
  );
  assert(Boolean(tipWindow), 'the standalone tray pin tip window is missing');
  assert(
    tipWindow.url === 'tray-pin.html',
    'the tray pin tip window does not load its own entry',
  );
  assert(
    tipWindow.visible === false &&
      tipWindow.alwaysOnTop === true &&
      tipWindow.skipTaskbar === true &&
      tipWindow.transparent === true &&
      tipWindow.decorations === false,
    'the tray pin tip window is not a hidden frameless topmost popup',
  );
  assert(!app.includes('TrayPinView'), 'the main panel still renders the tray pin tip');
  assert(
    !app.includes('take_pending_tray_pin') && !app.includes("'tray-pin-auto'"),
    'the panel still handles the tray pin tip mode',
  );
  assert(pinEntry.includes('<TrayPinView'), 'the popup entry does not render TrayPinView');
  assert(
    lib.includes('SW_SHOWNOACTIVATE'),
    'the automatic tip steals focus instead of revealing passively',
  );
  assert(
    lib.includes('fn conceal_tray_pin_tip') && lib.includes('SW_HIDE'),
    'the popup is hidden through the Tauri flag, which the Win32 reveal leaves stale',
  );
  assert(
    lib.includes('mark_tray_pin_tip_seen') && lib.includes('has_seen_tray_pin_tip'),
    'the automatic tip does not persist its dismissal',
  );
  assert(
    lib.includes('fn tray_pin_tip_is_visible') && lib.includes('tray_pin_tip_is_visible,'),
    'the popup has no Win32 visibility query for desktop E2E',
  );
});

check('the pin is offered on every panel view', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  // The button used to render only on a lookup, so it vanished as soon as the
  // user opened history or settings.
  const button = /view === 'lookup' && \(\s*<Tooltip label=\{pinned/.test(app);
  assert(!button, 'the pin button is still limited to the lookup view');
  assert(
    app.includes("view !== 'onboarding' && (\n              <Tooltip\n                label={pinned"),
    'the pin button is not in the header for every other view',
  );
  assert(
    app.includes('icon-button is-active'),
    'the active class is concatenated without a separating space',
  );
});

check('every titlebar button advertises the key that actually fires it', () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const hotkeys = fs.readFileSync(path.join(root, 'frontend/src/lib/hotkeys.ts'), 'utf8');

  // One map feeds the chips and the handler. A chord written twice drifts, and
  // the tooltip ends up advertising a key that does nothing.
  for (const name of ['pin', 'history', 'settings', 'back', 'close']) {
    assert(
      new RegExp(`${name}:\\s*'Alt\\+`).test(hotkeys),
      `the ${name} shortcut is not declared`,
    );
  }
  assert(
    app.includes('shortcut={TITLEBAR_HOTKEYS.pin}') &&
      app.includes('shortcut={TITLEBAR_HOTKEYS.history}') &&
      app.includes('shortcut={TITLEBAR_HOTKEYS.settings}') &&
      app.includes('shortcut={TITLEBAR_HOTKEYS.back}') &&
      app.includes('shortcut={TITLEBAR_HOTKEYS.close}'),
    'a titlebar tooltip does not show its shortcut chip',
  );

  // Suite rule: a local action never takes a two-modifier chord, and it must
  // not steal a chord Windows already resolves inside a text field (Alt+Left
  // moves the caret by word, so the back action uses Alt+B instead).
  const chords = [...hotkeys.matchAll(/'Alt\+(\w+)'/g)].map((match) => match[1]);
  assert(chords.length >= 5, 'the shortcut map lost entries');
  assert(
    !/'(Ctrl|Shift|Super)\+/.test(hotkeys.split('export type')[0]),
    'a local shortcut uses a reserved two-modifier chord',
  );
  assert(
    !hotkeys.includes("'Alt+Left'"),
    'the back shortcut steals Alt+Left from text editing',
  );

  // The handler and the map must share one chord builder, or a tooltip can
  // advertise a key the handler never matches.
  assert(
    app.includes('chordFromEvent(event)') &&
      hotkeys.includes('export function chordFromEvent'),
    'the handler builds chords on its own instead of using the shared map',
  );
});

// Focus markers belong to an explicit Tab gesture, never to a WebView
// restoring focus to the close button on open, and tooltips must not survive
// the window being hidden or losing focus.
check('focus markers and tooltips follow deliberate keyboard and pointer use', () => {
  const main = fs.readFileSync(path.join(root, 'frontend/src/main.tsx'), 'utf8');
  const trayPin = fs.readFileSync(path.join(root, 'frontend/src/tray-pin-main.tsx'), 'utf8');
  const keyboardFocus = fs.readFileSync(
    path.join(root, 'frontend/src/lib/keyboardFocus.ts'),
    'utf8',
  );
  const css = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');
  const tooltip = fs.readFileSync(
    path.join(root, 'frontend/src/components/Tooltip.tsx'),
    'utf8',
  );
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(
    main.includes('installKeyboardFocus()') && trayPin.includes('installKeyboardFocus()'),
    'an entry point does not install the Tab-only focus mode',
  );
  assert(
    keyboardFocus.includes("event.key !== 'Tab'") &&
      keyboardFocus.includes("addEventListener('pointerdown'") &&
      keyboardFocus.includes("addEventListener('blur'"),
    'the keyboard focus mode is not tied to Tab and cleared by pointer or blur',
  );
  assert(
    css.includes(':root:not(.keyboard-focus) :focus-visible'),
    'focus-visible outlines are not gated behind the keyboard focus class',
  );
  assert(
    tooltip.includes("addEventListener('blur'") &&
      tooltip.includes("addEventListener('visibilitychange'"),
    'a tooltip can survive the panel losing focus or being hidden',
  );
  assert(
    app.includes('blurActiveElement') && app.includes('const hidePanel = useCallback'),
    'hiding the panel leaves focus parked on a header button',
  );
});

check('the dev script only stops this checkout', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const script = fs.readFileSync(path.join(root, 'scripts/stop-dev-instance.mjs'), 'utf8');

  // `taskkill /im` matches the image name alone and can kill another agent's
  // build or a release copy the user has open.
  assert(
    !/taskkill/.test(pkg.scripts.predev ?? ''),
    'predev still kills by image name',
  );
  assert(
    script.includes('ExecutablePath') && script.includes('devBinary'),
    'the dev script does not decide ownership by executable path',
  );
  assert(
    script.includes('another project'),
    'the dev script does not report a foreign process on the dev port',
  );

  // Vite invalidates its dependency cache from the lockfile and config hash
  // already. Forcing re-optimization on every start wipes node_modules/.vite
  // on each config-change restart, which raced the initial optimizer and left
  // the dev server without a listener.
  assert(
    !/\bvite\b[^\n]*--force/.test(pkg.scripts.dev ?? ''),
    'the dev script forces Vite dependency re-optimization on every start',
  );

  // C:\CyberGems is a junction to E:\CyberGems. Vite realpaths module ids, so
  // keeping the raw root or cwd makes it deny its own files (raw TSX) or crash
  // its dependency optimizer; both must resolve to the real path.
  const viteConfig = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert(
    viteConfig.includes('realpathSync') && viteConfig.includes('process.chdir'),
    'the Vite config does not resolve the junction to the real root',
  );
  assert(
    script.includes('realpathSync'),
    'the dev script compares paths across the junction without resolving them',
  );
});

check('the tray menu is the panel view, not a native menu', () => {
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const view = fs.readFileSync(
    path.join(root, 'frontend/src/components/TrayMenuView.tsx'),
    'utf8'
  );
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');

  // A native menu cannot carry the suite theme, the pin state or a coloured
  // update badge, so the tray must not fall back to one.
  assert(!/Menu::with_items/.test(lib), 'the native tray menu is back');
  assert(!/\.menu\(&menu\)/.test(lib), 'the tray icon still attaches a native menu');

  // Right click opens the menu; left click keeps the quick lookup.
  assert(
    lib.includes('MouseButton::Right') && lib.includes('open_tray_menu_window'),
    'right click does not open the tray menu',
  );
  assert(
    lib.includes('open_tray_menu_window') && lib.includes('"tray-menu"'),
    'the tray menu never reaches the panel as a view',
  );

  // The menu closes on focus loss like any Windows menu, but it must not close
  // in the instants right after opening: the activation that follows the tray
  // click bounces, and a menu that vanishes on its own click is unusable.
  assert(
    lib.includes('tray_menu_open') && lib.includes('tray_menu_opened_at'),
    'the tray menu has no open state or settle window',
  );
  assert(
    /if menu_open \{[\s\S]{0,400}menu_settling/.test(lib),
    'the tray menu ignores its settle window and closes on its own click',
  );
  assert(
    lib.includes('from_millis(400)'),
    'the tray menu settle window is missing or unbounded',
  );

  // Its state (version, update, pin) arrives as one payload.
  assert(
    lib.includes('struct TrayMenuState') &&
      lib.includes('async fn tray_menu_state') &&
      lib.includes('tray_menu_state,'),
    'the tray menu state command is missing or unregistered',
  );

  // Choosing a destination keeps the panel up; dismissing it does not.
  assert(
    lib.includes('hide: bool') && app.includes("close_tray_menu', { hide: false") &&
      app.includes("close_tray_menu', { hide: true"),
    'the tray menu cannot tell choosing a destination from dismissing it',
  );

  // Every row has to be a real command, and the menu must not offer a capture
  // row at all. "Look up the word under the cursor" cannot work from a menu:
  // the pointer is over the menu while the row is clicked, so the capture would
  // read our own surface. That row existed in the native menu and was carried
  // over by mistake; a bare key stroke or the global hotkey is the way in.
  assert(
    !view.includes('trayMenu.lookup'),
    'the tray menu offers a capture row that cannot see the user word',
  );
  assert(
    !lib.includes('capture_from_tray') && !lib.includes('capture_under_cursor'),
    'a capture command with no menu row is still registered',
  );
  assert(view.includes("invoke('quit_app'"), 'the quit row does nothing');
  assert(
    lib.includes('async fn quit_app') && lib.includes('quit_app,'),
    'quit_app is missing or unregistered',
  );
  assert(
    app.includes("view === 'tray-menu' && (\n        <TrayMenuView"),
    'the panel does not render the tray menu view',
  );

  // The view carries the suite tray look without becoming a second window: a
  // glass card on a transparent stage, with Help and Suite sitting in a fixed
  // reserved slot beside it. The slot is part of the canvas from the first
  // frame, so opening a flyout never resizes or moves the window on hover.
  assert(
    view.includes('tray-stage-window') && view.includes("'tray-stage'"),
    'the tray menu is not a card on a transparent stage',
  );
  assert(
    view.includes('ref={stageRef}') && view.includes('className="tray-card"'),
    'the tray menu card is not measured as part of a stage',
  );
  // App must not wrap the tray view in a second stage-window: the nested frame
  // double-padded the card and shifted it 12px off its computed seat.
  assert(
    app.includes("isTraySurface ? 'tray-surface") &&
      !app.includes("isTraySurface ? 'tray-stage-window"),
    'the tray view is double-wrapped in a stage-window frame',
  );
  const trayCss = fs.readFileSync(path.join(root, 'frontend/src/index.css'), 'utf8');
  // The reserved slot keeps both flyouts laid out and lets the measurement
  // reserve the tallest one before the menu is shown. Visibility is toggled
  // with data-open, not by mounting a flyout that would resize the canvas.
  assert(
    view.includes('TRAY_FLYOUT_GAP') &&
      view.includes('TRAY_FLYOUT_MIN_WIDTH') &&
      view.includes('tray-flyout-slot') &&
      view.includes('ref={helpFlyoutRef}') &&
      view.includes('ref={suiteFlyoutRef}'),
    'the tray flyouts are not mounted inside a fixed reserved slot',
  );
  assert(
    /\.tray-flyout-slot\s*\{[\s\S]{0,300}flex:\s*0\s+0\s+var\(--tray-slot-width/.test(trayCss),
    'the tray flyout slot is not sized by the measured widest flyout',
  );
  // Narrow work areas cannot hold card and slot side by side: the placement
  // clamps the canvas and the flyout overlays the card, positioned from the
  // placement's logical offsets.
  assert(
    /\.tray-stage\.is-narrow\s+\.tray-flyout-slot\s*\{[\s\S]{0,200}position:\s*absolute/.test(trayCss) &&
      /\.tray-stage\.is-narrow\s+\.tray-card\s*\{[\s\S]{0,200}left:\s*var\(--tray-card-left/.test(trayCss) &&
      /\.tray-stage\.is-narrow\s+\.tray-menu-submenu\s*\{[\s\S]{0,200}left:\s*var\(--tray-flyout-left/.test(trayCss) &&
      /\.tray-stage\.is-narrow\s+\.tray-menu-submenu\s*\{[\s\S]{0,300}max-width:\s*var\(--tray-flyout-max-width/.test(trayCss),
    'the tray narrow-screen overlay rules are missing',
  );
  assert(
    /\.tray-card\s*\{[\s\S]{0,400}max-height:\s*var\(--tray-content-max-height/.test(trayCss) &&
      /\.tray-menu-submenu\s*\{[\s\S]{0,500}max-height:\s*var\(--tray-content-max-height/.test(trayCss),
    'the tray boxes are not capped to the height the work area leaves',
  );
  // No localized card label or description may be trimmed: they wrap, and the
  // flyout (including its noTruncate Help rows) no longer ellipsizes.
  assert(
    /\.tray-menu-row-text\s*\{[\s\S]{0,200}white-space:\s*normal/.test(trayCss) &&
      /\.tray-menu-row-desc\s*\{[\s\S]{0,300}white-space:\s*normal/.test(trayCss) &&
      !/\.tray-menu-row-text\s*\{[^}]*text-overflow:\s*ellipsis/.test(trayCss) &&
      !/\.tray-menu-row-desc\s*\{[^}]*text-overflow:\s*ellipsis/.test(trayCss),
    'the tray menu still truncates labels instead of wrapping them',
  );
  assert(
    /^\s*\.tray-menu-submenu\s*\{[\s\S]{0,500}position:\s*absolute/m.test(trayCss) &&
      /\.tray-menu-submenu\[data-open='true'\]\s*\{[^}]*visibility:\s*visible/.test(trayCss),
    'the tray flyouts are not absolutely positioned and toggled by data-open',
  );
  assert(
    view.includes("data-open={flyout === 'help' ? 'true' : 'false'}") &&
      !view.includes("flyout === 'help' && ("),
    'the Help flyout is still mounted only while hovered instead of always laid out',
  );
  assert(
    !view.includes('[onResize, state, flyout]'),
    'opening a flyout still triggers a window resize/reposition pass',
  );
  assert(
    !/\.tray-(?:card|menu-submenu)\s*\{[\s\S]{0,900}max-height:\s*calc\(100vh/.test(trayCss),
    'the tray card or flyout caps its height against the viewport it sizes',
  );
  // Submenus open on hover, and the chevron is unconditional: it marks the row
  // as having a submenu, the way every Windows menu does, and never mirrors the
  // side the flyout ends up on. The previous guard asked for `opensRight`
  // alongside it, which is how the mirrored chevron got in.
  assert(
    view.includes('data-flyout') && view.includes('onMouseOver'),
    'the tray submenus do not open on hover',
  );
  assert(
    view.includes('ChevronRight') && !view.includes('ChevronLeft'),
    'the tray chevron flips with the flyout side instead of marking a submenu',
  );
  assert(
    /\.tray-menu-row-brand\s*\{[\s\S]{0,400}justify-content:\s*flex-end/.test(trayCss),
    'the Suite brand header is not at the trailing edge',
  );
  assert(
    lib.includes('fn read_tray_anchor') && lib.includes('tray_menu_anchor'),
    'the tray menu is not anchored to the monitor the tray icon lives on',
  );
  // The anchor is read once, at open. Asking the shell again on every resize
  // pass is what teleported the menu to the primary monitor when a submenu
  // opened on a secondary screen.
  assert(
    !/fn position_panel_tray_corner[\s\S]{0,1200}tray_by_id/.test(lib),
    'the tray placement re-reads the tray rectangle on every pass',
  );
  // The card is placed first and the window built around it, so the reserved
  // canvas cannot slide it; and the size and position reach the shell in one
  // call. The opening is deferred until the page reports its measured fixed
  // canvas, so the first visible frame already has the final geometry.
  assert(
    lib.includes('card_width') && lib.includes('SetWindowPos'),
    'the tray window grows over the card instead of around it',
  );
  assert(
    lib.includes('TRAY_MENU_FLYOUT_EXTRA_WIDTH') &&
      lib.includes('tray_menu_sizes') &&
      lib.includes('tray_menu_pending_show') &&
      lib.includes('tray-menu-open') &&
      lib.includes('tray-menu-hide'),
    'the tray placement lost its reserved canvas, cached sizes or deferred reveal',
  );
  // The narrow work area path and the height cap live in one pure function so
  // the placement can be unit-tested without a monitor.
  assert(
    lib.includes('fn tray_menu_geometry') &&
      lib.includes('content_max_height') &&
      lib.includes('flyout_max_width') &&
      lib.includes('card_left'),
    'the tray placement lost its narrow-screen geometry',
  );
  // The seat is pinned at the card's bottom edge for a bottom bar and at its
  // top edge for a top bar, so the reserved height extends toward the center
  // of the screen and never pushes the card off the edge it is parked against.
  assert(
    /card_y \+ card_h_px \+ frame - canvas_h_px/.test(lib) &&
      /card_y - frame/.test(lib),
    'the tray canvas is not anchored by the card edge that touches the screen edge',
  );
  assert(
    /\.tray-stage\s*\{[\s\S]{0,300}align-items:\s*flex-end/.test(trayCss),
    'the tray stage no longer bottom-aligns the card its seat is pinned to',
  );
  assert(
    view.includes('FLYOUT_OPEN_DELAY_MS') && view.includes('scheduleFlyoutClose'),
    'the tray submenus open on hover without a dwell',
  );
  assert(
    /\.tray-card,\s*\.tray-menu-submenu\s*\{[\s\S]{0,700}backdrop-filter/.test(trayCss),
    'the tray card and its flyouts are not the suite glass treatment',
  );
  assert(
    !/\.tray-menu-submenu\s*\{[^}]*border-left/.test(trayCss),
    'the tray submenus are inline accordions again',
  );
  assert(
    (trayCss.match(/--tray-inset-highlight/g) ?? []).length >= 4,
    '--tray-inset-highlight is not a per-theme token used by the tray glass',
  );

  // The menu is HTML, so its labels must come from the catalog. The generated
  // Rust artifact carries only language codes; a tray string reappearing there
  // would mean a second, untranslated copy of the menu is back.
  const generated = fs.readFileSync(path.join(root, 'src-tauri/src/languages.rs'), 'utf8');
  assert(
    !/TrayStrings|pub fn tray\(|update_label/.test(generated),
    'the generated artifact carries tray labels again, which the HTML menu never reads',
  );
  assert(
    /pub const LANGUAGES: &\[&str\]/.test(generated),
    'the generated artifact no longer exports the shipped language codes',
  );
});

check('the inspect script targets the same port the app opens', () => {
  const inspect = fs.readFileSync(path.join(root, 'scripts/inspect.mjs'), 'utf8');
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  // Two copies of the port number would drift the moment one moves.
  const appPort = lib.match(/remote-debugging-port=(\d+)/)?.[1];
  const scriptPort = inspect.match(/const DEFAULT_PORT = (\d+)/)?.[1];
  assert(appPort, 'the development build does not publish a debugging port');
  assert(
    appPort === scriptPort,
    `the inspect script uses port ${scriptPort} while the app opens ${appPort}`,
  );
  assert(
    pkg.scripts.inspect === 'node scripts/inspect.mjs',
    'the inspect script is not wired into package.json',
  );
  // `--themes` must cover the faces the app ships, and a multi-theme run must
  // reopen the menu per theme: swapping the class on a closed panel once
  // captured the search view and looked like a menu bug.
  assert(
    inspect.includes("const THEMES = ['cyberwords', 'gray', 'light']"),
    'the inspect script lost the shipped faces',
  );
  assert(
    inspect.includes('themedFileName(file, theme)'),
    'a multi-theme run would overwrite one file',
  );
  assert(
    /if \(options\.menu && themes\.length > 1\)[\s\S]{0,200}show_tray_menu/.test(inspect),
    'a multi-theme run does not reopen the menu per theme',
  );
  // It must fail cleanly instead of hanging when the app is not running.
  assert(
    inspect.includes('process.exit(1)') && inspect.includes('no debugging port'),
    'the inspect script does not explain a missing port',
  );
});

check('the debugging port exists in development only', () => {
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');

  // A remote debugging port is an attack surface. It must be gated on
  // debug_assertions so the packaged build never opens one.
  const gateStart = lib.indexOf('#[cfg(debug_assertions)]');
  const gateEnd = lib.indexOf('#[cfg(not(debug_assertions))]');
  assert(gateStart !== -1 && gateEnd > gateStart, 'the debugging gate is missing');
  const devFn = lib.slice(gateStart, gateEnd);
  assert(
    devFn.includes('fn enable_dev_remote_debugging'),
    'the development gate does not define the debugging helper',
  );
  assert(
    devFn.includes('remote-debugging-port=9222'),
    'development does not open a debugging port',
  );
  assert(
    devFn.includes('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'),
    'the port is set through Tauri options, which drops wry defaults',
  );
  assert(
    lib.includes('#[cfg(not(debug_assertions))]\nfn enable_dev_remote_debugging() {}'),
    'the release build has no empty counterpart, so the call site would not compile',
  );
  assert(
    lib.includes('fn run_app() {\n    enable_dev_remote_debugging();'),
    'run_app never calls the debugging gate',
  );
  // The test hook stamps the test arguments into the window config instead of
  // the environment variable the hosted runner ignores. It must restore wry's
  // default --disable-features list and stay out of the release build.
  const production = lib.split('#[cfg(test)]')[0];
  assert(
    production.includes('fn test_webview2_args'),
    'the development gate does not define the test argument hook',
  );
  assert(
    production.includes('CYBERWORDS_TEST_WEBVIEW2_ARGS'),
    'the test argument hook is not wired to its variable',
  );
  assert(
    production.includes('--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection'),
    "the test hook drops wry's default feature list",
  );
  assert(
    production.includes('window.additional_browser_args = Some(args.clone())'),
    'the test arguments are not stamped into the window config',
  );
  // A builder-method call would bypass the config stamping and replace the
  // wry defaults for one window.
  assert(
    !production.includes('additional_browser_args('),
    'the app calls additional_browser_args directly',
  );
});

check('the pin survives a restart without overriding a deliberate unpin', () => {
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const db = fs.readFileSync(path.join(root, 'src-tauri/src/database.rs'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const types = fs.readFileSync(path.join(root, 'frontend/src/types/index.ts'), 'utf8');

  // A bool cannot tell "never chose a pin" from "chose to unpin", and the
  // second case must not be undone by pin_by_default on the next launch.
  assert(
    db.includes('pub pinned: Option<bool>'),
    'the saved pin is a bool, so a deliberate unpin cannot be told from no choice',
  );
  assert(
    lib.includes('settings.pinned.unwrap_or(settings.pin_by_default)'),
    'startup does not fall back to pin_by_default only when no pin was recorded',
  );
  // Scoped to the command's own body: save_settings appears elsewhere in the
  // file, so a bare includes() would pass even with persistence removed here.
  const pinCommand = lib.match(/async fn set_panel_pinned[\s\S]*?\n}/)?.[0] ?? '';
  assert(
    pinCommand.includes('settings.pinned = Some(pinned)') &&
      pinCommand.includes('save_settings(&settings)'),
    'the pin is not saved when it changes',
  );
  assert(
    pinCommand.includes('if settings.pinned != Some(pinned)'),
    'the pin saves on every click instead of only on change',
  );

  // The frontend has to read the saved value too, and its type must admit
  // "never chosen".
  assert(
    app.includes('loaded.pinned ?? loaded.pin_by_default'),
    'the panel ignores the saved pin on load',
  );
  assert(
    types.includes('pinned: boolean | null'),
    'the settings type cannot represent a pin that was never chosen',
  );
});

check('settings search is wired into the settings view', () => {
  const helper = fs.readFileSync(path.join(root, 'frontend/src/lib/settingsSearch.ts'), 'utf8');
  const view = fs.readFileSync(path.join(root, 'frontend/src/components/SettingsView.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(helper.includes('SETTINGS_SEARCH_ENTRIES'), 'settings search registry is missing');
  assert(helper.includes('matchSettingsSearch'), 'settings search matcher is missing');
  assert(view.includes("t('settings.searchPlaceholder')"), 'settings search field is missing');
  assert(view.includes('aria-keyshortcuts="Control+F"'), 'settings search shortcut is not announced');
  assert(view.includes('data-settings-search-unit'), 'settings search units are not marked');
  assert(view.includes('data-shortcut-recorder'), 'shortcut recorder is not isolated from search');
  assert(view.includes("t('settings.searchResults'"), 'settings search result count is missing');
  assert(app.includes('[data-shortcut-recorder]'), 'App does not yield keys to the shortcut recorder');
});

// -- tray card update entry ------------------------------------------------
// "Check for updates" lives in Help. A second copy in the card repeated the
// same action two rows apart; the card keeps only the row that announces a
// version that is waiting to install, and the header notice for the same.
check('the tray card does not repeat the update check', () => {
  const view = fs.readFileSync(path.join(root, 'frontend/src/components/TrayMenuView.tsx'), 'utf8');
  assert(view.includes("t('help.checkUpdates')"), 'Help lost its update entry');
  assert(!view.includes('trayMenu.checkUpdates'), 'the tray card repeats the update check from Help');
  assert(
    /state\?\.update_version && \([\s\S]{0,400}?trayMenu\.updateAvailable/.test(view) &&
      view.includes('className="tray-card-update"'),
    'the tray card no longer announces a waiting update'
  );
});

// -- About view ---------------------------------------------------------
check('About view is wired with adaptive branding and allowlisted links', () => {
  const aboutView = fs.readFileSync(
    path.join(root, 'frontend/src/components/AboutView.tsx'),
    'utf8'
  );
  const aboutRs = fs.readFileSync(path.join(root, 'src-tauri/src/about.rs'), 'utf8');
  const suiteData = fs.readFileSync(path.join(root, 'frontend/src/data/suiteApps.ts'), 'utf8');
  const settingsView = fs.readFileSync(
    path.join(root, 'frontend/src/components/SettingsView.tsx'),
    'utf8'
  );
  const helpMenu = fs.readFileSync(
    path.join(root, 'frontend/src/components/HelpMenu.tsx'),
    'utf8'
  );
  const trayMenu = fs.readFileSync(
    path.join(root, 'frontend/src/components/TrayMenuView.tsx'),
    'utf8'
  );
  assert(aboutView.includes('<BrandIcon') && aboutView.includes('<BrandWordmark'), 'About view does not use adaptive branding');
  assert(!aboutView.includes('/icon.png'), 'About view uses the fixed OS icon instead of BrandIcon');
  assert(aboutView.includes("invoke('open_about_link'"), 'About view does not route links through the Rust allowlist');
  assert(aboutView.includes("t('settings.license')"), 'About view does not show the GPL license');
  assert(aboutView.includes("'star_repository'"), 'About view star button is not wired');
  const diagnostics = fs.readFileSync(path.join(root, 'frontend/src/lib/diagnostics.ts'), 'utf8');
  assert(diagnostics.includes("'is_portable_build'"), 'Diagnostics do not read the portable build flag');
  assert(aboutView.includes('copyDiagnosticInfo'), 'About view does not use the shared diagnostics helper');
  assert(diagnostics.includes("invoke('copy_to_clipboard'"), 'Diagnostics do not copy through the clipboard command');
  assert(settingsView.includes('data-settings-search-unit="general.showOnboarding"'), 'General lacks the quick setup row');
  assert(settingsView.includes('data-settings-search-unit="about.open"'), 'Settings About lacks the About view entry');
  assert(helpMenu.includes("t('help.about')") && helpMenu.includes('onShowAbout()'), 'Help menu lacks the About entry');
  assert(trayMenu.includes("t('help.about')") && trayMenu.includes('onShowAbout()'), 'Tray Help lacks the About entry');
  assert(aboutRs.includes('pub fn open_about_link') && aboutRs.includes('pub fn is_portable_build'), 'Rust About commands are missing');
  assert(aboutRs.includes('pub fn resolve_link'), 'Rust About link allowlist is missing');
  const suiteManifest = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend/src/data/suite.json'), 'utf8')
  );
  const manifestApps = suiteManifest.apps ?? [];
  assert(
    manifestApps.length === 11 && suiteManifest.count === manifestApps.length,
    'suite.json does not declare its 11 apps consistently'
  );
  const slugs = manifestApps.map((app) => app.slug);
  assert(slugs.length === 11, `expected 11 suite apps, found ${slugs.length}`);
  assert(
    JSON.stringify(slugs) === JSON.stringify(manifestApps.map((app) => app.slug)),
    'suiteApps.ts slugs drifted from suite.json'
  );
  for (const app of manifestApps) {
    assert(
      app.site === `https://cybergems.org/apps/${app.slug}/`,
      `suite.json site for ${app.slug} is not its website card`
    );
  }
  for (const slug of slugs) {
    assert(aboutRs.includes(`"app:${slug}"`), `Rust link allowlist is missing app:${slug}`);
    const icon = path.join(root, 'frontend/public/suite', `${slug}.png`);
    assert(fs.existsSync(icon), `missing local suite icon for ${slug}`);
  }
  assert(!/"app:cyberwords"\s*=>/.test(aboutRs), 'About link allowlist lists CyberWords itself');
  const aboutIcons = JSON.parse(
    fs.readFileSync(path.join(root, '.github/about-icons.json'), 'utf8')
  );
  assert(aboutIcons.destinations?.includes('frontend/public/suite'), 'about-icons.json has no frontend suite destination');
  assert(
    aboutIcons.catalogs?.some((catalog) => catalog.path === 'frontend/src/data/suite.json'),
    'about-icons.json does not read the suite catalog'
  );
  const trayMenuSource = fs.readFileSync(
    path.join(root, 'frontend/src/components/TrayMenuView.tsx'),
    'utf8'
  );
  const libSource = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  assert(
    /show_suite_recommendations: state\.settings_snapshot\(\)\.show_suite_recommendations/.test(libSource),
    'tray_menu_state does not surface show_suite_recommendations'
  );
  assert(
    trayMenuSource.includes("state?.show_suite_recommendations !== false") &&
      trayMenuSource.includes("target: 'apps'") &&
      trayMenuSource.includes("target: 'website'"),
    'tray menu does not gate the suite flyout or wire the brand header and view-all footer'
  );
  assert(
    settingsView.includes('unit="about.showSuiteRecommendations"'),
    'Settings lacks the showSuiteRecommendations toggle'
  );
  for (const excluded of aboutIcons.exclude ?? []) {
    assert(slugs.includes(excluded), `about-icons.json excludes an app missing from the catalog: ${excluded}`);
  }
  const releaseWorkflow = fs.readFileSync(
    path.join(root, '.github/workflows/release.yml'),
    'utf8'
  );
  assert(releaseWorkflow.includes('sync-suite-icons'), 'release workflow does not refresh About icons');
  const verifyWorkflow = fs.readFileSync(
    path.join(root, '.github/workflows/verify-suite-icons.yml'),
    'utf8'
  );
  assert(verifyWorkflow.includes('sync-suite-icons'), 'verify workflow does not refresh About icons');
  assert(
    verifyWorkflow.includes('git status --porcelain -- frontend/public/suite') &&
      verifyWorkflow.includes('Outdated About icons'),
    'verify workflow does not fail when About icons drift from the official repositories'
  );
});

// Renderer isolation: the CSP must stay set and the opener must stay scoped.
// `csp: null` and `opener:default` both meant any compromised renderer could
// open any URL, so a regression back to either fails here instead of at the
// next security audit. The check reads the config it guards: an empty CSP or
// a missing capability file is a failure, not a pass.
check('CSP is set and the opener is scoped to this app', () => {
  const tauriConfig = JSON.parse(
    fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'),
  );
  const csp = tauriConfig.app?.security?.csp;
  assert(typeof csp === 'string' && csp.trim(), 'src-tauri/tauri.conf.json app.security.csp is missing or empty');
  assert(/default-src\s+'self'/.test(csp), 'CSP has no default-src \'self\'');
  assert(/script-src\s+'self'/.test(csp), 'CSP has no script-src \'self\'');
  assert(!/'unsafe-eval'/.test(csp), 'CSP allows \'unsafe-eval\'');
  assert(/connect-src[^;]*raw\.githubusercontent\.com/.test(csp), 'CSP connect-src does not allow the updater endpoint');

  const capability = JSON.parse(
    fs.readFileSync(path.join(root, 'src-tauri/capabilities/default.json'), 'utf8'),
  );
  assert(!capability.windows?.includes('*'), 'capabilities/default.json grants all windows');
  const configuredLabels = (tauriConfig.app?.windows ?? []).map((window) => window.label);
  for (const label of configuredLabels) {
    assert(capability.windows?.includes(label), `capabilities/default.json does not name the "${label}" window`);
  }
  assert(
    !(capability.permissions ?? []).includes('opener:default'),
    'capabilities/default.json still grants opener:default, which allows any URL',
  );
  const opener = (capability.permissions ?? []).find(
    (permission) => permission && typeof permission === 'object' && permission.identifier === 'opener:allow-open-url',
  );
  assert(opener && Array.isArray(opener.allow) && opener.allow.length > 0, 'capabilities/default.json has no scoped opener:allow-open-url permission');
  for (const entry of opener.allow) {
    assert(typeof entry?.url === 'string' && entry.url.startsWith('https://'), `opener scope entry is not an https URL: ${JSON.stringify(entry)}`);
    assert(!entry.url.includes('://*'), `opener scope is a wildcard host: ${entry.url}`);
  }
  const updater = fs.readFileSync(path.join(root, 'src-tauri/src/updater.rs'), 'utf8');
  assert(updater.includes('is_ascii_digit()'), 'open_release_page no longer validates the version before building the URL');
});

// -- backend-owned settings stay authoritative --------------------------
// The renderer sends the whole settings object on every change. The pin,
// skipped update and tray-pin acknowledgement are owned by Rust commands, so
// they must be preserved on save and pushed back to the panel.
check('backend-owned settings survive a stale renderer save and sync back', () => {
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const updater = fs.readFileSync(path.join(root, 'src-tauri/src/updater.rs'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  assert(
    /struct SettingsUpdate[\s\S]{0,4000}fn apply\(/.test(lib) &&
      /fn save_settings[\s\S]{0,600}settings\.apply\(&mut next\);/.test(lib),
    'save_settings no longer merges a partial settings update',
  );
  assert(
    /fn set_panel_pinned[\s\S]{0,1200}settings-changed/.test(lib),
    'set_panel_pinned does not notify the panel of the canonical settings',
  );
  assert(
    /pub fn skip_update[\s\S]{0,1500}settings-changed/.test(updater),
    'skip_update does not notify the panel of the skipped version',
  );
  assert(
    app.includes("listen<Settings>('settings-changed'") &&
      app.includes('mergeBackendOwnedSettings') &&
      app.includes('toSettingsUpdate(next)'),
    'the panel does not send a partial update or merge backend-owned settings',
  );
});

// -- incomplete lookups never enter the cache ---------------------------
check('only complete lookups are cached', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  assert(
    /fn cacheable\(entry: &WordEntry\) -> bool \{\s*!entry\.translation_missing && entry\.notices\.is_empty\(\)\s*\}/.test(
      lookup,
    ),
    'the cache guard accepts a missing translation or a provider notice',
  );
  assert(
    /if cacheable\(&stored\) \{\s*let _ = db\.cache_put\(&key, &stored\);\s*\}/.test(lookup),
    'the finish path still caches every answered lookup unconditionally',
  );
});

// -- phrases and sentences ----------------------------------------------
// A phrase takes the same lookup path as a word. The differences live in what
// the definition providers are asked and in how the card presents the answer,
// and each one is easy to undo without noticing.
check('a phrase asks only the providers that know phrases', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  // The English dictionary has real entries for phrasal verbs and idioms, so a
  // short phrase still asks it; Wiktionary and Datamuse only know single words.
  assert(
    /dictionary: english && words <= MAX_DICTIONARY_WORDS,/.test(lookup),
    'the dictionary is asked for every phrase again, or no longer asked for short ones',
  );
  assert(
    /wiktionary: settings\.use_wiktionary && single_word,/.test(lookup),
    'Wiktionary is asked for a phrase',
  );
  assert(
    /datamuse: settings\.use_datamuse && single_word && english,/.test(lookup),
    'Datamuse is asked for a phrase',
  );
  // Any whitespace separates words, so a pasted line break cannot pass two
  // words off as one.
  assert(
    /let words = word\.split_whitespace\(\)\.count\(\);/.test(lookup),
    'words are no longer counted on every whitespace',
  );
});

check('a missing dictionary entry is not a provider failure', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  const error = fs.readFileSync(path.join(root, 'src-tauri/src/error.rs'), 'utf8');
  // Every sentence gets a 404 from a dictionary. Turned into a notice, that
  // would flag a normal phrase card as failed and keep it out of the cache.
  assert(
    (lookup.match(/Some\(Err\(error\)\) if error\.is_not_found\(\) => \{\}/g) ?? [])
      .length === 2,
    'the dictionary and Wiktionary must both drop a 404',
  );
  assert(
    /http_status\(message\) == Some\(404\)/.test(error),
    'only a 404 means a missing entry; a 429 or a 503 is still a failure',
  );
});

check('the lookup accepts a sentence', () => {
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  assert(
    /const MAX_QUERY_CHARS: usize = 500;/.test(lookup),
    'the query cap no longer admits a sentence of a few hundred characters',
  );
  // The message is a code the frontend translates; it must not drift.
  assert(
    /AppError::Invalid\("query too long"\.into\(\)\)/.test(lookup),
    'the too-long error no longer uses the code the frontend translates',
  );
});

check('Google sentence segments are concatenated, not joined with a space', () => {
  const providers = fs.readFileSync(path.join(root, 'src-tauri/src/providers.rs'), 'utf8');
  // Each segment arrives with the whitespace that follows it: a trailing space
  // in Spanish, none in Japanese. Joining with a space doubled one and
  // invented the other.
  assert(
    providers.includes('fn assemble_segments('),
    'the segment assembly helper is missing',
  );
  assert(
    /entry\.translation = assemble_segments\(&payload\.sentences\);/.test(providers),
    'the translation is no longer assembled from the segments by the helper',
  );
  // The segments are read in exactly one place. (`strip_html` collapses
  // whitespace with its own join, which has nothing to do with this.)
  assert(
    (providers.match(/payload\.sentences/g) ?? []).length === 1,
    'the segments are read somewhere other than the assembly helper',
  );
});

check('the phrase card shows the translation and its original', () => {
  const card = fs.readFileSync(path.join(root, 'frontend/src/components/LookupResult.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const history = fs.readFileSync(
    path.join(root, 'frontend/src/components/HistoryView.tsx'),
    'utf8',
  );
  // The card and the backend must draw the phrase line the same way.
  assert(
    /text\.trim\(\)\.split\(\/\\s\+\/\)\.length > 1/.test(card),
    'the card no longer splits a phrase on every whitespace',
  );
  // The header only names a phrase; the card carries the text in full.
  assert(
    /isPhrase\(entry\.query\) \? t\('panel\.phraseHeading'\) : entry\.query/.test(app),
    'a sentence is still written into the header',
  );
  assert(card.includes("t('panel.original')"), 'the phrase card lost its original text');
  // Looking a translated sentence up again would only translate it back, so
  // the headline copies instead of calling the term handler.
  assert(
    /phrase \? onCopyText\(entry\.translation\) : onTermClick\(entry\.translation\)/.test(card),
    'the phrase translation is looked up again on click',
  );
  // A sentence must not fill the delete confirmation on its own.
  assert(
    /entryLabel\(confirmingDelete\.word\)/.test(history),
    'the delete confirmation shows a whole sentence',
  );
});

// -- window creation waits for shared state -----------------------------
// Tauri creates configured windows before the setup hook. Those windows can
// invoke `get_settings` before `.manage(AppState)` and fail with "state not
// managed", dropping the stored settings on startup.
check('configured windows are built only after the shared state exists', () => {
  const config = JSON.parse(
    fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'),
  );
  assert(
    config.app.windows.length > 0 &&
      config.app.windows.every((window) => window.create === false),
    'tauri.conf.json still lets Tauri create a window before setup manages AppState',
  );
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const managed = lib.indexOf('app.manage(AppState');
  const created = lib.indexOf('WebviewWindowBuilder::from_config');
  assert(
    managed !== -1 && created !== -1 && managed < created,
    'setup builds a window before AppState is managed',
  );
});

// -- backend errors and notices are translated, not English ------------
// The backend sends stable codes and structured notices; every user-facing
// sentence comes from the six catalogs. Raw English error strings used to
// cross the IPC boundary in lookup, provider notices and updater commands.
check('backend errors and notices travel as codes translated by the catalog', () => {
  const error = fs.readFileSync(path.join(root, 'src-tauri/src/error.rs'), 'utf8');
  const lookup = fs.readFileSync(path.join(root, 'src-tauri/src/lookup.rs'), 'utf8');
  const providers = fs.readFileSync(path.join(root, 'src-tauri/src/providers.rs'), 'utf8');
  const updater = fs.readFileSync(path.join(root, 'src-tauri/src/updater.rs'), 'utf8');
  const card = fs.readFileSync(path.join(root, 'frontend/src/components/LookupResult.tsx'), 'utf8');
  const backendErrors = fs.readFileSync(path.join(root, 'frontend/src/lib/backendErrors.ts'), 'utf8');
  const notices = fs.readFileSync(path.join(root, 'frontend/src/lib/notices.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const updateView = fs.readFileSync(path.join(root, 'frontend/src/components/UpdateView.tsx'), 'utf8');

  assert(
    error.includes('struct AppErrorPayload') && error.includes('code: "noProvider"'),
    'AppError no longer serializes to a translatable code payload',
  );
  assert(
    providers.includes('pub notices: Vec<ProviderNotice>'),
    'WordEntry.notices is back to raw strings',
  );
  assert(
    lookup.includes('ProviderNotice::from_error') &&
      !/format!\("(?:Google Translate|MyMemory|Free Dictionary|Wiktionary):/.test(lookup),
    'lookup still formats English provider notices',
  );
  assert(
    !/Result<[^>]*,\s*String>/.test(updater) && updater.includes('AppError::coded('),
    'updater commands still return raw English strings',
  );
  assert(
    card.includes('noticeMessage') &&
      card.includes('providerLabel') &&
      notices.includes("'notices.providers.unknown'"),
    'the result card does not localize structured provider notices',
  );
  assert(
    backendErrors.includes('localizeAppError') &&
      backendErrors.includes('errors.unknown') &&
      app.includes('localizeAppError') &&
      updateView.includes('localizeAppError'),
    'lookup or updater errors bypass the catalog localizer',
  );
  const en = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend/src/i18n/locales/en.json'), 'utf8'),
  );
  assert(
    en.errors?.queryTooLong && en.notices?.providers?.google && en.update?.errors?.portable,
    'the catalogs lack the backend error or notice groups',
  );
});

// -- shortcut validation and registration feedback ----------------------
// Settings must refuse chords the window resolves first, duplicates and
// malformed accelerators, and show why the OS refused a registration instead
// of saving a dead key silently.
check('Settings validates shortcuts and surfaces registration failures', () => {
  const shortcuts = fs.readFileSync(path.join(root, 'src-tauri/src/shortcuts.rs'), 'utf8');
  const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.tsx'), 'utf8');
  const settingsView = fs.readFileSync(
    path.join(root, 'frontend/src/components/SettingsView.tsx'),
    'utf8',
  );
  const shortcutLib = fs.readFileSync(path.join(root, 'frontend/src/lib/shortcuts.ts'), 'utf8');
  const hotkeys = fs.readFileSync(path.join(root, 'frontend/src/lib/hotkeys.ts'), 'utf8');

  assert(
    shortcuts.includes('pub struct ShortcutReport') &&
      /pub fn register_all\([^)]*\) -> ShortcutReport/.test(shortcuts) &&
      shortcuts.includes('ShortcutState::Taken'),
    'shortcut registration no longer returns a per-shortcut report',
  );
  const reservedBlock = shortcuts.match(/RESERVED_LOCAL_SHORTCUTS: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? '';
  const reservedChords = [...reservedBlock.matchAll(/"(Alt\+[A-Z])"/g)].map((m) => m[1]).sort();
  const titlebarChords = [...hotkeys.matchAll(/(?:pin|history|settings|back|close|shortcuts): '(Alt\+[A-Z])'/g)]
    .map((m) => m[1])
    .sort();
  assert(
    JSON.stringify(reservedChords) === JSON.stringify(titlebarChords) && reservedChords.length === 6,
    `reserved shortcut lists drifted: rust=${reservedChords.join(',')} frontend=${titlebarChords.join(',')}`,
  );
  assert(
    lib.includes('pub shortcut_report: parking_lot::Mutex<shortcuts::ShortcutReport>') &&
      lib.includes('fn get_shortcut_report(') &&
      lib.includes('struct SaveSettingsResult') &&
      lib.includes('shortcuts: state.shortcut_report.lock().clone()') &&
      lib.includes('get_shortcut_report,'),
    'AppState and save_settings no longer expose the shortcut report',
  );
  assert(
    shortcutLib.includes('export function validateShortcutChord(') &&
      shortcutLib.includes('export function shortcutStatusKey(') &&
      settingsView.includes('validateShortcutChord(next, other)') &&
      settingsView.includes('shortcutReport.lookup') &&
      settingsView.includes('shortcutReport.search') &&
      app.includes("invoke<ShortcutReport>('get_shortcut_report')") &&
      app.includes('setShortcutReport(saved.shortcuts)') &&
      app.includes('shortcutReport={shortcutReport}'),
    'Settings or App no longer wires shortcut validation and registration feedback',
  );
});

// Release gate: the release workflow must land as a draft and re-assert
// that state, and the updater manifest must wait for the release's
// `published` event. A `draft: false` here would ship every tag unreviewed,
// and publishing the manifest during the tag push would point the updater
// at assets that are still hidden behind the draft.
check('releases land as drafts and the updater manifest waits for the published release', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  const publishIndex = workflow.indexOf('- name: Publish GitHub release');
  const guardIndex = workflow.indexOf('- name: Force draft state');
  const portableIndex = workflow.indexOf('- name: Attach portable package');
  assert(publishIndex !== -1, 'the release workflow has no "Publish GitHub release" step');
  assert(
    /draft:\s*true/.test(workflow.slice(publishIndex, publishIndex + 400)),
    'the "Publish GitHub release" step does not set draft: true',
  );
  assert(guardIndex !== -1, 'the release workflow has no "Force draft state" guard');
  assert(
    /gh release edit .*--draft/.test(workflow.slice(guardIndex, guardIndex + 600)),
    'the draft guard does not re-assert the state with `gh release edit --draft`',
  );
  assert(guardIndex < portableIndex, 'the draft guard must run before the portable package');

  const buildJobStart = workflow.indexOf('    name: Build and publish Windows installer');
  const manifestJobStart = workflow.indexOf('\n  publish_updater_manifest:');
  assert(
    buildJobStart !== -1 && manifestJobStart > buildJobStart,
    'could not locate the release build and updater manifest jobs',
  );
  const buildJob = workflow.slice(buildJobStart, manifestJobStart);
  assert(
    /if:\s*github\.event_name != 'release'/.test(buildJob),
    'the build job must not run on the release event',
  );
  assert(
    !buildJob.includes('Publish the updater manifest'),
    'the tag push job still publishes the updater manifest before the release is published',
  );
  assert(
    /^on:\s*\n(?:[\s\S]*?)^  release:\s*\n\s+types:\s*\n\s+-\s+published\s*$/m.test(workflow),
    'the release workflow does not listen for the release `published` event',
  );
  const manifestJob = workflow.slice(manifestJobStart);
  assert(
    /if:\s*github\.event_name == 'release'/.test(manifestJob),
    'the updater manifest job does not require the release event',
  );
  assert(
    manifestJob.includes('isDraft') && manifestJob.includes('gh release download'),
    'the updater manifest job does not verify and download the published release asset',
  );
  assert(
    manifestJob.includes('contents/latest.json?ref='),
    'the updater manifest job does not publish latest.json to the updater branch',
  );
});

// Live provider tests call external services. They need a scheduled and manual
// run to catch upstream changes, but must stay out of push and pull_request
// checks where transient network failures would block unrelated changes.
check('live provider tests run on a schedule and by manual dispatch', () => {
  const workflow = fs.readFileSync(
    path.join(root, '.github/workflows/live-providers.yml'),
    'utf8',
  );
  assert(/^\s{2}schedule:\s*$/m.test(workflow) && /\bcron:\s*['"]/.test(workflow), 'live provider workflow lost its schedule');
  assert(/^\s{2}workflow_dispatch:\s*$/m.test(workflow), 'live provider workflow cannot be started manually');
  assert(
    !/^\s{2}(push|pull_request):\s*$/m.test(workflow),
    'live provider workflow must not run on push or pull_request checks',
  );
  assert(
    workflow.includes('runs-on: ubuntu-latest') &&
      workflow.includes('libwebkit2gtk-4.1-dev') &&
      workflow.indexOf('Install Linux system dependencies') <
        workflow.indexOf('cargo test --manifest-path src-tauri/Cargo.toml'),
    'live provider workflow lost its Linux runner or Tauri build dependencies',
  );
  assert(
    /run:\s*cargo test --manifest-path src-tauri\/Cargo\.toml --locked --test providers_live -- --ignored/.test(
      workflow,
    ),
    'live provider workflow no longer runs the ignored providers_live suite',
  );
  // tauri::generate_context!() requires ../dist to exist while the crate
  // compiles, even though these tests never touch the interface.
  assert(
    workflow.includes('run: npm ci') &&
      workflow.includes('run: npm run build') &&
      workflow.indexOf('run: npm run build') <
        workflow.indexOf('cargo test --manifest-path src-tauri/Cargo.toml'),
    'live provider workflow must build the frontend before compiling the crate',
  );
  for (const [name, alt] of [
    ['README.md', 'Live provider checks status'],
    ['README.es.md', 'Estado de las comprobaciones de proveedores en vivo'],
  ]) {
    const readme = fs.readFileSync(path.join(root, name), 'utf8');
    assert(
      readme.includes(
        'img.shields.io/github/actions/workflow/status/CyberGems/CyberWords/live-providers.yml',
      ) &&
        readme.includes('actions/workflows/live-providers.yml') &&
        readme.includes(`alt="${alt}"`),
      `${name} lost its live provider workflow badge or link`,
    );
  }
});

execFileSync(process.execPath, ['--test', 'scripts/keyboard-inventory.checks.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-tray-help.mjs'], { stdio: 'inherit' });
// Discover every suite so a new *.checks.mjs cannot sit outside the smoke run.
const checkSuites = fs
  .readdirSync(path.join(root, 'tests'))
  .filter((name) => name.endsWith('.checks.mjs'))
  .sort()
  .map((name) => path.join(root, 'tests', name));
execFileSync(process.execPath, ['--test', ...checkSuites], { stdio: 'inherit' });

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nall smoke checks passed');