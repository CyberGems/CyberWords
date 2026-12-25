#!/usr/bin/env node
/**
 * Guards the suite Help submenu standard in CyberWords.
 *
 * Both the panel header Help menu and the tray menu's Help submenu must keep
 * the fixed order, separators, labels and destinations from
 * SUITE-TRAY-HELP.md, stay readable in every shipped language, and never trim
 * a Help label. The runtime Help flow lives in scripts/e2e-desktop.mjs.
 *
 * Usage: node scripts/check-tray-help.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const problems = [];
const fail = (message) => problems.push(message);

function sourceFile(relative) {
  const text = read(relative);
  return {
    text,
    file: ts.createSourceFile(relative, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  };
}

function jsxTagName(node) {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  return '';
}

function attribute(node, name) {
  const attributes = ts.isJsxElement(node)
    ? node.openingElement.attributes
    : ts.isJsxSelfClosingElement(node)
      ? node.attributes
      : null;
  return attributes?.properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.getText() === name
  );
}

function stringAttribute(node, name) {
  const value = attribute(node, name)?.initializer;
  return value && ts.isStringLiteral(value) ? value.text : null;
}

/** Finds the catalog key in a JSX expression such as `t('help.docs')`. */
function translateKey(node, file) {
  let key = null;
  const visit = (current) => {
    if (key || !current) return;
    if (
      ts.isCallExpression(current) &&
      current.expression.getText(file) === 't' &&
      current.arguments.length > 0 &&
      ts.isStringLiteral(current.arguments[0])
    ) {
      key = current.arguments[0].text;
      return;
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return key;
}

function labelKeyFromAttribute(node, file) {
  const initializer = attribute(node, 'label')?.initializer;
  if (!initializer || !ts.isJsxExpression(initializer)) return null;
  return translateKey(initializer.expression, file);
}

function findElement(file, predicate) {
  let found = null;
  const visit = (node) => {
    if (found) return;
    if ((ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) && predicate(node)) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function findHelpMenuDiv(file) {
  return findElement(
    file,
    (node) =>
      ts.isJsxElement(node) &&
      jsxTagName(node) === 'div' &&
      stringAttribute(node, 'className') === 'help-menu'
  );
}

function trayHelpSubmenu(file) {
  let found = null;
  const visit = (node) => {
    if (found) return;
    if (
      ts.isJsxElement(node) &&
      jsxTagName(node) === 'div' &&
      stringAttribute(node, 'className') === 'tray-menu-submenu' &&
      (attribute(node, 'aria-label')?.getText(file) ?? '').includes('help.title')
    ) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const EXPECTED = [
  ['welcome', 'settings.showOnboarding'],
  ['sep'],
  ['shortcutsSheet.title'],
  ['help.docs'],
  ['help.faq'],
  ['help.changelog'],
  ['help.reportIssue'],
  ['about.copyDiagnostics'],
  ['sep'],
  ['githubStar.idle'],
  ['help.website'],
  ['help.donate'],
  ['sep'],
  ['trayPin.pinAction'],
  ['sep'],
  ['help.checkUpdates'],
  ['help.about'],
];

function expectedToken(entry) {
  if (entry.length === 1 && entry[0] === 'sep') return { type: 'sep' };
  return { type: 'item', key: entry[entry.length - 1] };
}

function compareRows(label, rows) {
  const expected = EXPECTED.map(expectedToken);
  if (rows.length !== expected.length) {
    fail(`check-tray-help: ${label} has ${rows.length} rows, expected ${expected.length}`);
  }
  for (let index = 0; index < expected.length; index += 1) {
    const want = expected[index];
    const got = rows[index];
    if (!got) {
      fail(`check-tray-help: ${label} row ${index + 1} is missing`);
      continue;
    }
    if (want.type === 'sep') {
      if (got.type !== 'sep') fail(`check-tray-help: ${label} row ${index + 1} must be a separator`);
      continue;
    }
    if (got.type !== 'item') {
      fail(`check-tray-help: ${label} row ${index + 1} must be ${want.key}`);
      continue;
    }
    if (got.key !== want.key) {
      fail(`check-tray-help: ${label} row ${index + 1} is ${got.key}, expected ${want.key}`);
    }
  }
}

// ── Header Help menu ───────────────────────────────────────────────────
const helpFile = sourceFile('frontend/src/components/HelpMenu.tsx');
const helpMenu = findHelpMenuDiv(helpFile.file);
if (!helpMenu) {
  fail('check-tray-help: HelpMenu.tsx has no .help-menu element');
} else {
  const rows = [];
  for (const child of helpMenu.children) {
    if (ts.isJsxElement(child) && jsxTagName(child) === 'button') {
      const key = translateKey(child, helpFile.file);
      if (!key) fail('check-tray-help: a header Help row has no readable catalog key');
      rows.push({ type: 'item', key });
    } else if (ts.isJsxSelfClosingElement(child) && jsxTagName(child) === 'div') {
      if (stringAttribute(child, 'role') === 'separator') rows.push({ type: 'sep' });
    }
  }
  compareRows('header Help', rows);
  const helpText = helpFile.text.slice(helpMenu.pos, helpMenu.end);
  if (helpText.includes('truncate')) fail('check-tray-help: header Help still trims a label');
  if (!helpText.includes('whitespace-nowrap')) {
    fail('check-tray-help: header Help labels must stay on one line');
  }
  if (!helpText.includes('<Gem')) fail('check-tray-help: header website row must use the suite gem');
  if (helpText.includes('<Globe')) fail('check-tray-help: header website row must not use a globe');
}

// ── Tray Help submenu ──────────────────────────────────────────────────
const trayFile = sourceFile('frontend/src/components/TrayMenuView.tsx');
const trayHelp = trayHelpSubmenu(trayFile.file);
if (!trayHelp) {
  fail('check-tray-help: TrayMenuView.tsx has no Help submenu');
} else {
  const rows = [];
  for (const child of trayHelp.children) {
    if (ts.isJsxSelfClosingElement(child) && jsxTagName(child) === 'MenuRow') {
      if (!attribute(child, 'noTruncate')) {
        fail('check-tray-help: a tray Help row can still truncate its label');
      }
      const key = labelKeyFromAttribute(child, trayFile.file);
      if (!key) fail('check-tray-help: a tray Help row has no readable catalog key');
      rows.push({ type: 'item', key });
    } else if (ts.isJsxSelfClosingElement(child) && jsxTagName(child) === 'div') {
      if (stringAttribute(child, 'className') === 'divider') rows.push({ type: 'sep' });
    }
  }
  compareRows('tray Help', rows);
  const helpText = trayFile.text.slice(trayHelp.pos, trayHelp.end);
  if (helpText.includes('truncate')) fail('check-tray-help: tray Help still trims a label');
  if (!helpText.includes('<Gem')) fail('check-tray-help: tray website row must use the suite gem');
  if (helpText.includes('<Globe')) fail('check-tray-help: tray website row must not use a globe');
}

// ── Actions and shared destinations ────────────────────────────────────
for (const [relative, fragments] of [
  [
    'frontend/src/lib/helpLinks.ts',
    [
      "type HelpLinkTarget = 'wiki' | 'faq' | 'changelog' | 'issues' | 'website' | 'donate'",
      "invoke('open_about_link', { target })",
    ],
  ],
  [
    'frontend/src/lib/diagnostics.ts',
    [
      'export async function buildDiagnosticInfo(',
      'export async function copyDiagnosticInfo(',
      "invoke('copy_to_clipboard', { text })",
      "invoke<boolean>('is_portable_build')",
    ],
  ],
  [
    'src-tauri/src/about.rs',
    [
      '"faq" => Some("https://github.com/CyberGems/CyberWords/wiki/FAQ")',
      '"changelog" => Some("https://github.com/CyberGems/CyberWords/blob/master/CHANGELOG.md")',
      '"issues" => Some("https://github.com/CyberGems/CyberWords/issues")',
      '"website" => Some("https://cybergems.org")',
      '"donate" => Some("https://github.com/CyberGems/CyberWords#%EF%B8%8F-donate")',
    ],
  ],
  [
    'frontend/src/components/HelpMenu.tsx',
    [
      "openLink('wiki')",
      "openLink('faq')",
      "openLink('changelog')",
      "openLink('issues')",
      "openLink('website')",
      "openLink('donate')",
      "invoke('star_repository')",
      'onOpenUpdate',
      'onCopyDiagnostics',
      'onShowTrayPin',
      'onShowAbout',
    ],
  ],
  [
    'frontend/src/components/TrayMenuView.tsx',
    [
      'openHelpDestination(\'wiki\')',
      'openHelpDestination(\'faq\')',
      'openHelpDestination(\'changelog\')',
      'openHelpDestination(\'issues\')',
      'openHelpDestination(\'website\')',
      'openHelpDestination(\'donate\')',
      "invoke('star_repository')",
      "onNavigate('update')",
      'copyDiagnostics',
      'onShowTrayPin',
      'onShowAbout',
      "min-h-0 flex-1 overflow-y-auto overflow-x-hidden",
    ],
  ],
]) {
  const source = read(relative);
  for (const fragment of fragments) {
    if (!source.includes(fragment)) {
      fail(`check-tray-help: ${relative} lost ${fragment}`);
    }
  }
}

const aboutView = read('frontend/src/components/AboutView.tsx');
if (!aboutView.includes('copyDiagnosticInfo')) {
  fail('check-tray-help: AboutView must use the shared diagnostic copy helper');
}
const app = read('frontend/src/App.tsx');
for (const fragment of ['onCopyDiagnostics={copyDiagnostics}', 'onOpenUpdate={() => setView(\'update\')}']) {
  if (!app.includes(fragment)) fail(`check-tray-help: App.tsx lost ${fragment}`);
}

// ── Layout contract: grow and scroll, never trim ───────────────────────
const css = read('frontend/src/index.css');
const helpRule = /\.help-menu\s*\{[^}]*\}/s.exec(css)?.[0] ?? '';
if (!/width:\s*max-content|@apply[^;]*\bw-max\b/.test(helpRule)) {
  fail('check-tray-help: .help-menu must grow to fit its longest label');
}
if (/max-width\s*:/.test(helpRule)) {
  fail('check-tray-help: .help-menu must not cap its width');
}
if (!/overflow-y-auto/.test(helpRule)) {
  fail('check-tray-help: .help-menu must scroll vertically instead of clipping rows');
}

// ── Six shipped languages ──────────────────────────────────────────────
const EXPECTED_LABELS = {
  en: {
    'settings.showOnboarding': 'Show quick setup',
    'shortcutsSheet.title': 'Keyboard shortcuts',
    'help.docs': 'Online documentation',
    'help.faq': 'FAQ',
    'help.changelog': 'Changelog',
    'help.reportIssue': 'Report an issue',
    'about.copyDiagnostics': 'Copy diagnostic info',
    'githubStar.idle': 'Star on GitHub',
    'help.website': 'Official website',
    'help.donate': 'Donate',
    'trayPin.pinAction': 'Keep visible in tray...',
    'help.checkUpdates': 'Check for updates...',
    'help.about': 'About CyberWords...',
  },
  es: {
    'settings.showOnboarding': 'Mostrar configuración rápida',
    'shortcutsSheet.title': 'Atajos de teclado',
    'help.docs': 'Documentación online',
    'help.faq': 'Preguntas frecuentes',
    'help.changelog': 'Registro de cambios',
    'help.reportIssue': 'Reportar un problema',
    'about.copyDiagnostics': 'Copiar info de diagnóstico',
    'githubStar.idle': 'Dar una estrella en GitHub',
    'help.website': 'Sitio web oficial',
    'help.donate': 'Donar',
    'trayPin.pinAction': 'Mantener visible en la bandeja...',
    'help.checkUpdates': 'Buscar actualizaciones...',
    'help.about': 'Acerca de CyberWords...',
  },
  de: {
    'settings.showOnboarding': 'Schnelleinrichtung anzeigen',
    'shortcutsSheet.title': 'Tastenkürzel',
    'help.docs': 'Online-Dokumentation',
    'help.faq': 'Häufige Fragen',
    'help.changelog': 'Änderungsprotokoll',
    'help.reportIssue': 'Ein Problem melden',
    'about.copyDiagnostics': 'Diagnoseinformationen kopieren',
    'githubStar.idle': 'Auf GitHub mit Stern versehen',
    'help.website': 'Offizielle Website',
    'help.donate': 'Spenden',
    'trayPin.pinAction': 'Im Infobereich sichtbar halten...',
    'help.checkUpdates': 'Nach Updates suchen...',
    'help.about': 'Über CyberWords...',
  },
  fr: {
    'settings.showOnboarding': 'Afficher la configuration rapide',
    'shortcutsSheet.title': 'Raccourcis clavier',
    'help.docs': 'Documentation en ligne',
    'help.faq': 'FAQ',
    'help.changelog': 'Journal des modifications',
    'help.reportIssue': 'Signaler un problème',
    'about.copyDiagnostics': 'Copier les informations de diagnostic',
    'githubStar.idle': 'Ajouter une étoile sur GitHub',
    'help.website': 'Site officiel',
    'help.donate': 'Faire un don',
    'trayPin.pinAction': 'Garder visible dans la zone de notification...',
    'help.checkUpdates': 'Rechercher des mises à jour...',
    'help.about': 'À propos de CyberWords...',
  },
  it: {
    'settings.showOnboarding': 'Mostra configurazione rapida',
    'shortcutsSheet.title': 'Scorciatoie da tastiera',
    'help.docs': 'Documentazione online',
    'help.faq': 'FAQ',
    'help.changelog': 'Registro modifiche',
    'help.reportIssue': 'Segnala un problema',
    'about.copyDiagnostics': 'Copia informazioni diagnostiche',
    'githubStar.idle': 'Aggiungi una stella su GitHub',
    'help.website': 'Sito ufficiale',
    'help.donate': 'Dona',
    'trayPin.pinAction': 'Mantieni visibile nell’area di notifica...',
    'help.checkUpdates': 'Controlla gli aggiornamenti...',
    'help.about': 'Informazioni su CyberWords...',
  },
  pt: {
    'settings.showOnboarding': 'Mostrar configuração rápida',
    'shortcutsSheet.title': 'Atalhos de teclado',
    'help.docs': 'Documentação online',
    'help.faq': 'Perguntas frequentes',
    'help.changelog': 'Registro de alterações',
    'help.reportIssue': 'Relatar um problema',
    'about.copyDiagnostics': 'Copiar informações de diagnóstico',
    'githubStar.idle': 'Adicionar uma estrela no GitHub',
    'help.website': 'Site oficial',
    'help.donate': 'Doar',
    'trayPin.pinAction': 'Manter visível na área de notificação...',
    'help.checkUpdates': 'Verificar atualizações...',
    'help.about': 'Sobre o CyberWords...',
  },
};

for (const [code, expected] of Object.entries(EXPECTED_LABELS)) {
  const catalog = JSON.parse(read(`frontend/src/i18n/locales/${code}.json`));
  for (const [key, want] of Object.entries(expected)) {
    const value = key.split('.').reduce((current, segment) => current?.[segment], catalog);
    if (value !== want) {
      fail(`check-tray-help: ${code}.json ${key} is ${JSON.stringify(value)}, expected ${JSON.stringify(want)}`);
    }
  }
}

if (problems.length > 0) {
  console.error('::error::check-tray-help: the Help submenu standard drifted');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('check-tray-help: header and tray Help match the suite standard in six languages, with no clipping');
