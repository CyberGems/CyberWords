import registry from './languages.json';

/**
 * Single source of truth for the languages the interface can render.
 *
 * `languages.json` is read by three runtimes: this module (typed, for React),
 * the Node scripts (the i18n guard and the Rust artifact generator) and Rust
 * itself, through the generated `src-tauri/src/languages.rs`. Adding a language
 * is one entry there plus its catalog file, so the app, the tray menu and every
 * guard agree by construction.
 *
 * `code` is the bare ISO 639-1 code used as the catalog file name and the
 * stored setting value. `htmlLang` is what `<html lang>` receives, which keeps
 * the regional form for Brazilian Portuguese. `intlLocale` drives `Intl`
 * formatting, and `nsisLanguage` is the NSIS table name for the installer.
 */
export interface LanguageEntry {
  code: string;
  nativeName: string;
  htmlLang: string;
  intlLocale: string;
  nsisLanguage: string;
}

interface Registry {
  defaultLanguage: string;
  languages: LanguageEntry[];
}

const registryData = registry as Registry;

/** Language used when the setting is missing, unknown or unsupported. */
export const DEFAULT_LANGUAGE: string = registryData.defaultLanguage;

/** Shipped languages, in menu order. */
export const LANGUAGES: readonly LanguageEntry[] = registryData.languages;

/** Shipped codes, in menu order. */
export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map((language) => language.code);

/** Bare lowercase language subtag, with the region dropped ("pt-BR" -> "pt"). */
export function baseCode(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().split(/[-_]/)[0];
}

/**
 * Resolve a stored or detected value into a shipped bare code. Anything the
 * registry does not ship falls back to the default language, so a locale such
 * as "ja-JP" can never leave the interface without a catalog.
 */
export function resolveLanguage(value?: string | null): string {
  const base = baseCode(value);
  return LANGUAGE_CODES.includes(base) ? base : DEFAULT_LANGUAGE;
}

/** Registry entry for a code, or the default entry when the code is unknown. */
export function languageInfo(value?: string | null): LanguageEntry {
  const code = resolveLanguage(value);
  return (
    LANGUAGES.find((language) => language.code === code) ??
    LANGUAGES.find((language) => language.code === DEFAULT_LANGUAGE) ??
    LANGUAGES[0]
  );
}

/** Locale for `Intl` formatting in the active language, never undefined. */
export function intlLocale(value?: string | null): string {
  return languageInfo(value).intlLocale;
}

/** Value for `document.documentElement.lang` in the active language. */
export function htmlLang(value?: string | null): string {
  return languageInfo(value).htmlLang;
}

/**
 * Options for the interface language pickers. The labels are the native names
 * and are deliberately not translated: "Deutsch" reads the same in every UI.
 */
export const LANGUAGE_OPTIONS: readonly { value: string; label: string }[] = LANGUAGES.map(
  (language) => ({ value: language.code, label: language.nativeName })
);
