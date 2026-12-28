import { parseIsoDateUtc } from '../utils/date';
import { enUS } from './en-US';
import { ptBR } from './pt-BR';
import type { Locale, Messages } from './types';

export type { Locale, Messages };

/**
 * Default app locale. Change this single constant to switch the default
 * language (e.g. to 'en-US') in future releases.
 */
export const DEFAULT_LOCALE: Locale = 'pt-BR';
export const SUPPORTED_LOCALES: readonly Locale[] = ['pt-BR', 'en-US'];

const LOCALE_STORAGE_KEY = 'dailyastra:locale:v1';

const DICTIONARIES: Record<Locale, Messages> = {
  'pt-BR': ptBR,
  'en-US': enUS,
};

type LocaleListener = (locale: Locale) => void;
const listeners = new Set<LocaleListener>();

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && SUPPORTED_LOCALES.includes(value as Locale);
}

function readStoredLocale(): Locale | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getLocale(): Locale {
  return readStoredLocale() ?? DEFAULT_LOCALE;
}

export function setLocale(locale: Locale): void {
  const next: Locale = isLocale(locale) ? locale : DEFAULT_LOCALE;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = next;
  }

  for (const listener of listeners) {
    listener(next);
  }
}

export function subscribeLocale(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMessages(locale: Locale = getLocale()): Messages {
  return DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
}

export function t(): Messages {
  return getMessages(getLocale());
}

export function formatDateForLocale(
  dateStr: string,
  locale: Locale = getLocale(),
): string {
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return dateStr;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return dateStr;
  }
}

export function formatDateTimeForLocale(
  isoString: string | null,
  locale: Locale = getLocale(),
): string {
  if (!isoString) return locale === 'en-US' ? 'Never' : 'Nunca';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return isoString;
  }
}
