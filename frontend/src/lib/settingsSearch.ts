import { TINT_IDS } from './tints.ts';
import { SOURCE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages.ts';

export type SettingsSearchSection =
  'general' | 'shortcuts' | 'capture' | 'providers' | 'data' | 'about';

export const SETTINGS_SEARCH_SECTION_ORDER: readonly SettingsSearchSection[] = [
  'general',
  'shortcuts',
  'capture',
  'providers',
  'data',
  'about',
];

export interface SettingsSearchContext {
  shiftClickEnabled: boolean;
  clipboardSelectionEnabled: boolean;
  useMyMemory: boolean;
  isWindows: boolean;
}

export interface SettingsSearchOptions {
  /** Native names offered by the interface-language selector. */
  uiLanguages?: readonly string[];
}

export type SettingsTranslate = (key: string) => string;

export interface SettingsSearchEntry {
  id: string;
  section: SettingsSearchSection;
  texts: (
    t: SettingsTranslate,
    context: SettingsSearchContext,
    options: SettingsSearchOptions
  ) => string[];
}

export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = [
  {
    id: 'general.language',
    section: 'general',
    texts: (t, _context, options) => [t('settings.uiLanguage'), ...(options.uiLanguages ?? [])],
  },
  {
    id: 'general.theme',
    section: 'general',
    texts: (t) => [
      t('settings.theme'),
      t('settings.themes.cyberwords'),
      t('settings.themes.gray'),
      t('settings.themes.light'),
      t('settings.themes.system'),
    ],
  },
  {
    id: 'general.tint',
    section: 'general',
    texts: (t) => [t('settings.accentTint'), ...TINT_IDS.map((id) => t(`settings.tints.${id}`))],
  },
  {
    id: 'general.sourceLanguage',
    section: 'general',
    texts: (t) => [
      t('panel.sourceLanguage'),
      t('panel.autoDetect'),
      ...SOURCE_LANGUAGES.map((language) => language.label),
    ],
  },
  {
    id: 'general.targetLanguage',
    section: 'general',
    texts: (t) => [
      t('settings.targetLanguage'),
      ...TARGET_LANGUAGES.map((language) => language.label),
    ],
  },
  {
    id: 'general.showOnboarding',
    section: 'general',
    texts: (t) => [t('settings.showOnboarding')],
  },
  {
    id: 'shortcuts.lookup',
    section: 'shortcuts',
    texts: (t) => [t('settings.lookupShortcut'), t('settings.shortcutHint')],
  },
  {
    id: 'shortcuts.search',
    section: 'shortcuts',
    texts: (t) => [t('settings.searchShortcut')],
  },
  {
    id: 'capture.shiftClick',
    section: 'capture',
    texts: (t, context) => [
      t('settings.shiftClick'),
      t('settings.shiftClickHint'),
      ...(context.shiftClickEnabled
        ? [
            t('settings.modifier'),
            t('settings.clickButton'),
            t('settings.clickButtonLeft'),
            t('settings.clickButtonRight'),
            t('settings.clickCost'),
            ...(context.isWindows ? [] : [t('settings.shiftClickUnavailable')]),
          ]
        : []),
    ],
  },
  {
    id: 'capture.clipboardSelection',
    section: 'capture',
    texts: (t, context) => [
      t('settings.clipboardSelection'),
      t('settings.clipboardSelectionHint'),
      ...(context.clipboardSelectionEnabled
        ? [
            t('settings.clipboardSelectionCost'),
            ...(context.isWindows ? [] : [t('settings.clipboardSelectionUnavailable')]),
          ]
        : []),
    ],
  },
  {
    id: 'capture.pinByDefault',
    section: 'capture',
    texts: (t) => [t('settings.pinByDefault')],
  },
  {
    id: 'capture.copyOnClick',
    section: 'capture',
    texts: (t) => [t('settings.copyOnClick')],
  },
  {
    id: 'capture.hideOnBlur',
    section: 'capture',
    texts: (t) => [t('settings.hideOnBlur'), t('settings.hideOnBlurDesc')],
  },
  {
    id: 'providers.google',
    section: 'providers',
    texts: (t) => [t('settings.google'), t('settings.googleHint')],
  },
  {
    id: 'providers.myMemory',
    section: 'providers',
    texts: (t, context) => [
      t('settings.mymemory'),
      t('settings.mymemoryHint'),
      ...(context.useMyMemory ? [t('settings.mymemoryEmail')] : []),
    ],
  },
  {
    id: 'providers.datamuse',
    section: 'providers',
    texts: (t) => [t('settings.datamuse'), t('settings.datamuseHint')],
  },
  {
    id: 'providers.wiktionary',
    section: 'providers',
    texts: (t) => [t('settings.wiktionary'), t('settings.wiktionaryHint')],
  },
  {
    id: 'data.historyLimit',
    section: 'data',
    texts: (t) => [t('settings.historyLimit')],
  },
  {
    id: 'data.clearCache',
    section: 'data',
    texts: (t) => [t('settings.clearCache'), t('settings.cacheCleared')],
  },
  {
    id: 'data.profilePath',
    section: 'data',
    texts: (t) => [t('settings.profilePath'), t('settings.copyPath')],
  },
  {
    id: 'about.info',
    section: 'about',
    texts: (t) => [t('settings.version'), t('settings.license'), t('settings.madeBy')],
  },
  {
    id: 'about.autoUpdate',
    section: 'about',
    texts: (t) => [t('settings.autoUpdate'), t('settings.autoUpdateHint')],
  },
  {
    id: 'about.showSuiteRecommendations',
    section: 'about',
    texts: (t) => [
      t('settings.showSuiteRecommendations'),
      t('settings.showSuiteRecommendationsHint'),
    ],
  },
  {
    id: 'about.checkUpdates',
    section: 'about',
    texts: (t) => [t('settings.checkNow')],
  },
  {
    id: 'about.open',
    section: 'about',
    texts: (t) => [t('about.open'), t('about.title')],
  },
];

export interface SettingsSearchResult {
  tokens: string[];
  matchedIds: ReadonlySet<string>;
  matchedSections: ReadonlySet<SettingsSearchSection>;
}

export function normalizeSettingsSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSettingsSearchTokens(query: string): string[] {
  const normalized = normalizeSettingsSearchText(query);
  if (!normalized) return [];
  return [...new Set(normalized.split(' '))];
}

export function matchSettingsSearch(
  query: string,
  t: SettingsTranslate,
  context: SettingsSearchContext,
  options: SettingsSearchOptions = {}
): SettingsSearchResult {
  const tokens = getSettingsSearchTokens(query);
  const matchedIds = new Set<string>();
  const matchedSections = new Set<SettingsSearchSection>();
  if (tokens.length === 0) {
    return { tokens, matchedIds, matchedSections };
  }

  for (const entry of SETTINGS_SEARCH_ENTRIES) {
    const corpus = normalizeSettingsSearchText(
      [...entry.texts(t, context, options), t(`settings.sections.${entry.section}`)].join(' ')
    );
    if (tokens.every((token) => corpus.includes(token))) {
      matchedIds.add(entry.id);
      matchedSections.add(entry.section);
    }
  }

  return { tokens, matchedIds, matchedSections };
}
