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
  { chord: 'Escape', scope: 'panel layered Escape (dialog owns it first)', source: app, anchors: ["if (document.querySelector('.confirm-backdrop')) return;", "setView('search')"] },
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
