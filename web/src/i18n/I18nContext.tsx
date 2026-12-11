import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { TranslationKey, UiLocaleCode, UiLocaleEntry } from './types';
import {
  DEFAULT_UI_LOCALE,
  UI_LOCALES,
  UI_LOCALE_STORAGE_KEY,
  getLocaleEntry,
  resolveUiLocale,
} from './registry';

export interface I18nContextValue {
  locale: UiLocaleCode;
  setLocale: (next: UiLocaleCode) => void;
  locales: readonly UiLocaleEntry[];
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{?\s*([a-zA-Z0-9_.-]+)\s*\}?\}/g, (match, k: string) => {
    const val = vars[k];
    return val === undefined || val === null ? match : String(val);
  });
}

export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale?: string;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<UiLocaleCode>(() => resolveUiLocale(initialLocale));

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = useCallback((next: UiLocaleCode) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, next);
      } catch {
        // ignore storage errors in restricted iframes
      }
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>): string => {
      const current = getLocaleEntry(locale).messages[key];
      const fallbackEn = getLocaleEntry('en').messages[key];
      const fallbackZh = getLocaleEntry(DEFAULT_UI_LOCALE).messages[key];
      const raw = current || fallbackEn || fallbackZh || key;
      return interpolate(raw, vars);
    },
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      locales: UI_LOCALES,
      t,
    }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an <I18nProvider>');
  }
  return ctx;
}
