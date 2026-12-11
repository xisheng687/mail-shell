import type { UiLocaleCode, UiLocaleEntry } from './types';
import zhCN from './locales/zh-CN';
import zhTW from './locales/zh-TW';
import en from './locales/en';
import ja from './locales/ja';
import ko from './locales/ko';
import fr from './locales/fr';
import de from './locales/de';
import es from './locales/es';
import ptBR from './locales/pt-BR';
import it from './locales/it';

export const UI_LOCALE_STORAGE_KEY = 'mailshell_lang';
export const DEFAULT_UI_LOCALE: UiLocaleCode = 'zh-CN';

/**
 * Single registry for all UI languages.
 * Add or remove a language in 1 line here!
 */
export const UI_LOCALES: readonly UiLocaleEntry[] = [
  { code: 'zh-CN', label: 'Chinese (Simplified)', nativeLabel: '简体中文', messages: zhCN },
  { code: 'zh-TW', label: 'Chinese (Traditional)', nativeLabel: '繁體中文', messages: zhTW },
  { code: 'en', label: 'English', nativeLabel: 'English', messages: en },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', messages: ja },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어', messages: ko },
  { code: 'fr', label: 'French', nativeLabel: 'Français', messages: fr },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', messages: de },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', messages: es },
  { code: 'pt-BR', label: 'Portuguese (Brazil)', nativeLabel: 'Português', messages: ptBR },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano', messages: it },
] as const;

const LOCALE_MAP = new Map<UiLocaleCode, UiLocaleEntry>(
  UI_LOCALES.map((entry) => [entry.code, entry]),
);

export function getLocaleEntry(code: UiLocaleCode): UiLocaleEntry {
  return LOCALE_MAP.get(code) ?? UI_LOCALES[0];
}

export function matchUiLocale(raw?: string | null): UiLocaleCode | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/_/g, '-');
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // Exact case-insensitive match
  for (const entry of UI_LOCALES) {
    if (entry.code.toLowerCase() === lower) return entry.code;
  }

  // Script & regional fallbacks
  if (lower.startsWith('zh-hant') || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-tw') {
    return LOCALE_MAP.has('zh-TW') ? 'zh-TW' : null;
  }
  if (lower.startsWith('zh')) {
    return LOCALE_MAP.has('zh-CN') ? 'zh-CN' : null;
  }
  if (lower.startsWith('pt')) {
    return LOCALE_MAP.has('pt-BR') ? 'pt-BR' : null;
  }

  // Base language prefix match (e.g. en-US -> en, ja-JP -> ja, fr-CA -> fr)
  const base = lower.split('-')[0];
  for (const entry of UI_LOCALES) {
    if (entry.code.toLowerCase() === base || entry.code.toLowerCase().startsWith(`${base}-`)) {
      return entry.code;
    }
  }
  return null;
}

/**
 * Resolve active UI locale:
 * ?lang= URL param -> explicit prop -> localStorage -> navigator.language -> 'zh-CN'
 */
export function resolveUiLocale(explicitLocale?: string): UiLocaleCode {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = matchUiLocale(params.get('lang'));
    if (fromUrl) return fromUrl;
  }

  const fromProp = matchUiLocale(explicitLocale);
  if (fromProp) return fromProp;

  if (typeof window !== 'undefined') {
    try {
      const stored = matchUiLocale(window.localStorage.getItem(UI_LOCALE_STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // ignore storage errors in restricted iframes
    }
    const fromNav = matchUiLocale(window.navigator?.language);
    if (fromNav) return fromNav;
  }

  return DEFAULT_UI_LOCALE;
}
