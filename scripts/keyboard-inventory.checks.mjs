// Static keyboard inventory guard (suite Keyboard Everywhere, layer 1).
// Pins the documented local shortcuts to their dispatch sites, scans for
// same-line two-positive-modifier chords (reserved for system-wide hotkeys;
// negated guards are the compliant shape and are stripped), and enumerates
// the global shortcut registration wiring. Runtime behaviour is covered by
// scripts/e2e-keyboard.mjs. Run directly: node --test scripts/keyboard-inventory.checks.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const hotkeys = read('frontend/src/lib/hotkeys.ts');
const app = read('frontend/src/App.tsx');
const confirmDialog = read('frontend/src/components/ConfirmDialog.tsx');
const contextMenu = read('frontend/src/components/ContextMenu.tsx');
const settingsView = read('frontend/src/components/SettingsView.tsx');
const onboardingView = read('frontend/src/components/OnboardingView.tsx');
const shortcutsRs = read('src-tauri/src/shortcuts.rs');
const libRs = read('src-tauri/src/lib.rs');

const INVENTORY = [
  { chord: 'Alt+P/H/S/B/W', scope: 'titlebar chords (pin/history/settings/back/close)', source: hotkeys, anchors: ["pin: 'Alt+P'", "history: 'Alt+H'", "settings: 'Alt+S'", "back: 'Alt+B'", "close: 'Alt+W'"] },
  { chord: 'Alt+<key>', scope: 'chord builder requires Alt alone', source: hotkeys, anchors: ["if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return null;"] },
  { chord: 'Escape', scope: 'panel layered Escape (dialog or context menu owns it first)', source: app, anchors: ["if (document.querySelector('.confirm-backdrop, .context-menu')) return;", "setView('search')"] },
  { chord: 'Printable', scope: 'bare key in search mode focuses the field', source: app, anchors: ["event.key.length === 1", "setFocusSignal((current) => current + 1)"] },
  { chord: 'Enter', scope: 'search input runs the lookup', source: app, anchors: ["if (event.key === 'Enter') void runLookup(query);"] },
  { chord: 'Escape', scope: 'confirmation dialog cancels in capture phase', source: confirmDialog, anchors: ["window.addEventListener('keydown', onKeyDown, true)", "event.stopPropagation();"] },
  { chord: 'Escape', scope: 'context menu closes in capture phase', source: contextMenu, anchors: ["Capture phase so the panel's own Esc handler does not also fire."] },
  { chord: 'Ctrl+F (settings search)', scope: 'focus the settings search field', source: settingsView, anchors: ["event.key.toLowerCase() === 'f'", "setSearchFocusSignal((current) => current + 1)"] },
  { chord: 'Escape (settings search)', scope: 'clear the query before closing settings', source: settingsView, anchors: ["if (searchQuery.trim()) clearSearch();", "else onClose();"] },
  { chord: 'Recorder', scope: 'settings hotkey recorder builds modifier parts', source: settingsView, anchors: ["if (event.ctrlKey) parts.push('Ctrl');", "if (event.altKey) parts.push('Alt');"] },
  { chord: 'Enter/Space', scope: 'onboarding theme cards are buttons (native activation)', source: onboardingView, anchors: ["onClick={() => update({ theme })}"] },
];

test('every documented local shortcut still exists at its dispatch site', () => {
  const missing = [];
  for (const entry of INVENTORY) {
    for (const anchor of entry.anchors) {
      if (!entry.source.includes(anchor)) {
        missing.push(`${entry.chord} (${entry.scope}): missing anchor "${anchor}"`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('no local handler requires two positive modifiers on one line', () => {
  const violations = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        fs.readFileSync(full, 'utf8')
          .split(/\r?\n/)
          .forEach((line, index) => {
            const positives = line.replace(/!(?:event|e)\.(?:ctrlKey|altKey|shiftKey|metaKey)/g, '');
            if (/(?:ctrlKey|altKey|metaKey|shiftKey)\s*&&\s*(?:ctrlKey|altKey|metaKey|shiftKey)/.test(positives)) {
              violations.push(`${path.relative(root, full)}:${index + 1}: ${line.trim()}`);
            }
          });
      }
    }
  };
  walk(path.join(root, 'frontend/src'));
  assert.deepEqual(violations, []);
});

test('global shortcut registration wiring stays enumerated', () => {
  for (const anchor of [
    'manager.register(shortcut)',
    'manager.is_registered(shortcut)',
  ]) {
    assert.ok(shortcutsRs.includes(anchor), `shortcuts.rs missing anchor "${anchor}"`);
  }
  assert.ok(libRs.includes('tauri_plugin_global_shortcut::Builder::new()'), 'global shortcut plugin builder missing');
});

// Keyboard shortcuts sheet: single source entries, modal semantics, Help and
// tray entry points. Pins the static wiring; runtime keys stay in e2e-keyboard.
const shortcutsModal = read('frontend/src/components/ShortcutsModal.tsx');
const shortcutsSheet = read('frontend/src/lib/shortcutsSheet.ts');
const helpMenu = read('frontend/src/components/HelpMenu.tsx');
const trayMenuView = read('frontend/src/components/TrayMenuView.tsx');
const focusTrap = read('frontend/src/hooks/useDialogFocusTrap.ts');

test('keyboard shortcuts sheet wiring stays pinned', () => {
  const anchors = [
    ['Alt+K open shortcut', hotkeys, ["shortcuts: 'Alt+K'"]],
    ['open shortcut handler', app, ["chord === TITLEBAR_HOTKEYS.shortcuts", 'setShortcutsOpen(true)', '<ShortcutsModal settings={settings}']],
    ['Help menu entry and focus restore', helpMenu, [
      "t('shortcutsSheet.title')",
      'aria-keyshortcuts={TITLEBAR_HOTKEYS.shortcuts}',
      'getTrigger()?.focus()',
      'onOpenShortcuts()',
    ]],
    ['tray menu entry', trayMenuView, ["t('shortcutsSheet.title')", 'onOpenShortcuts()']],
    ['tray keycap chips', trayMenuView, [
      'hotkey={TITLEBAR_HOTKEYS.history}',
      'hotkey={TITLEBAR_HOTKEYS.settings}',
      'hotkey={TITLEBAR_HOTKEYS.pin}',
      'hotkey={TITLEBAR_HOTKEYS.close}',
      'tray-row-key',
    ]],
    ['modal semantics and shared trap', shortcutsModal, [
      'role="dialog"',
      'aria-modal="true"',
      'useDialogFocusTrap(dialogRef',
      'initialFocus: searchRef',
      "event.target === event.currentTarget",
      "event.key !== 'Escape'",
      '<TextField',
      'ariaLabel={t(\'shortcutsSheet.searchLabel\')}',
    ]],
    ['focus trap restores opener', focusTrap, ['opener && opener.isConnected', 'target.focus({ preventScroll: true })']],
  ];
  for (const [label, source, needles] of anchors) {
    for (const needle of needles) {
      assert.ok(source.includes(needle), `${label} missing anchor "${needle}"`);
    }
  }
});

test('About view and welcome-guide placement stay wired', () => {
  const aboutView = read('frontend/src/components/AboutView.tsx');
  const suiteApps = read('frontend/src/data/suiteApps.ts');
  const suiteManifest = JSON.parse(read('frontend/src/data/suite.json'));
  const anchors = [
    ['About view mount', app, ['import { AboutView }', "view === 'about' &&", '<AboutView', "onOpenUpdate={() => setView('update')}"]],
    ['About back returns to the opener view', app, ["if (view === 'about') leaveAbout();", 'setAboutReturnView(returnTo)']],
    ['Help menu About entry', helpMenu, ["t('help.about')", 'onShowAbout()']],
    ['Tray Help About entry', trayMenuView, ["t('help.about')", 'onShowAbout()']],
    ['Settings About entry', settingsView, ['onShowAbout', 'data-settings-search-unit="about.open"']],
    ['Settings General welcome guide row', settingsView, ['data-settings-search-unit="general.showOnboarding"']],
    ['Settings clipboard selection toggle', settingsView, [
      'data-settings-search-unit="capture.clipboardSelection"',
      "t('settings.clipboardSelection')",
      "t('settings.clipboardSelectionHint')",
    ]],
    ['About view uses adaptive branding and allowlisted links', aboutView, [
      '<BrandIcon',
      '<BrandWordmark',
      "invoke('open_about_link'",
      "'star_repository'",
      "'is_portable_build'",
      "copyDiagnosticInfo",
    ]],
    ['suite catalog derives from suite.json', suiteApps, [
      "from './suite.json'",
      'suiteManifest.apps',
      'icon: `/suite/${app.slug}.png`',
    ]],
  ];
  for (const app of suiteManifest.apps) {
    assert.ok(
      typeof app.slug === 'string' && app.slug.startsWith('cyber'),
      `suite.json app missing a slug: ${JSON.stringify(app)}`
    );
  }
  assert.equal(
    suiteManifest.apps.length,
    11,
    `suite.json should list 11 apps, found ${suiteManifest.apps.length}`
  );
  assert.ok(
    !suiteManifest.apps.some((app) => app.slug === 'cyberwords'),
    'suite.json must not list CyberWords itself'
  );
  for (const [label, source, needles] of anchors) {
    for (const needle of needles) {
      assert.ok(source.includes(needle), `${label} missing anchor "${needle}"`);
    }
  }
});

test('shortcuts sheet labels exist in every shipped catalog', () => {
  const registry = JSON.parse(read('frontend/src/i18n/languages.json'));
  const codes = (registry.languages ?? registry).map((language) => language.code);
  const itemIds = [...shortcutsSheet.matchAll(/\{ id: '([^']+)', chords:/g)].map((match) => match[1]);
  const globalIds = [...shortcutsSheet.matchAll(/\{ id: '([^']+)', setting:/g)].map((match) => match[1]);
  assert.ok(itemIds.length >= 15, `expected the sheet to declare entries, found ${itemIds.length}`);
  assert.deepEqual(new Set(itemIds).size, itemIds.length, 'shortcut sheet has duplicate entry ids');
  const catalogs = Object.fromEntries(codes.map((code) => [code, JSON.parse(read(`frontend/src/i18n/locales/${code}.json`))]));
  for (const code of codes) {
    const sheet = catalogs[code].shortcutsSheet;
    assert.ok(sheet, `${code}.json missing shortcutsSheet`);
    for (const field of ['title', 'subtitle', 'close', 'searchPlaceholder', 'searchLabel', 'clearSearch', 'noResults', 'noShortcut']) {
      assert.ok(typeof sheet[field] === 'string' && sheet[field].trim(), `${code}.json missing shortcutsSheet.${field}`);
    }
    for (const id of [...itemIds, ...globalIds]) {
      assert.ok(typeof sheet.items?.[id] === 'string' && sheet.items[id].trim(), `${code}.json missing shortcutsSheet.items.${id}`);
    }
    for (const id of ['global', 'panel', 'search', 'settings', 'layers']) {
      assert.ok(typeof sheet.groups?.[id] === 'string' && sheet.groups[id].trim(), `${code}.json missing shortcutsSheet.groups.${id}`);
    }
    if (code !== 'en') {
      assert.notEqual(sheet.title, catalogs.en.shortcutsSheet.title, `${code}.json leaves shortcutsSheet.title in English`);
      assert.notEqual(sheet.subtitle, catalogs.en.shortcutsSheet.subtitle, `${code}.json leaves shortcutsSheet.subtitle in English`);
    }
  }
});
