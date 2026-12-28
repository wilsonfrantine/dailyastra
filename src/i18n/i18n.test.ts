import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  formatDateForLocale,
  getLocale,
  getMessages,
  setLocale,
  subscribeLocale,
} from './index';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('i18n', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: createMemoryStorage() });
    vi.stubGlobal('document', { documentElement: { lang: 'pt-BR' } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to DEFAULT_LOCALE and persists changes', () => {
    expect(getLocale()).toBe(DEFAULT_LOCALE);
    setLocale('en-US');
    expect(getLocale()).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
  });

  it('notifies subscribers when locale changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLocale(listener);
    setLocale('en-US');
    expect(listener).toHaveBeenCalledWith('en-US');
    unsubscribe();
    setLocale('pt-BR');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('returns localized messages and formatted dates', () => {
    expect(getMessages('pt-BR').nav.explore).toBe('Explorar');
    expect(getMessages('en-US').nav.explore).toBe('Explore');
    expect(getMessages('pt-BR').home.viewOriginal).toBe('Inglês');
    expect(getMessages('pt-BR').home.viewInPortuguese).toBe('Ver em português');
    expect(formatDateForLocale('2025-07-04', 'en-US')).toContain('2025');
    expect(formatDateForLocale('2025-07-04', 'pt-BR')).toContain('2025');
  });
});
