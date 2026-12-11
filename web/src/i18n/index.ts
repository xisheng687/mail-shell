export { I18nProvider, useI18n } from './I18nContext';
export type { I18nContextValue } from './I18nContext';
export {
  UI_LOCALES,
  DEFAULT_UI_LOCALE,
  UI_LOCALE_STORAGE_KEY,
  getLocaleEntry,
  matchUiLocale,
  resolveUiLocale,
} from './registry';
export type { TranslationDict, TranslationKey, UiLocaleCode, UiLocaleEntry } from './types';
