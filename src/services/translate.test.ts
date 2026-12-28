import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTranslationCacheKey, translateApodEntry } from './translate';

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

describe('translateApodEntry', () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns original text without fetching for en-US', async () => {
    const fetchFn = vi.fn();
    const res = await translateApodEntry(
      '2026-01-01',
      'Nebula',
      'Bright gas cloud.',
      'en-US',
      fetchFn as unknown as typeof fetch,
    );
    expect(res).toEqual({ title: 'Nebula', explanation: 'Bright gas cloud.' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('caches translations under ${locale}:${date}', async () => {
    const fetchFn = vi.fn(async (input: string) => {
      const q = new URL(input).searchParams.get('q') ?? '';
      return new Response(
        JSON.stringify({
          responseStatus: 200,
          responseData: { translatedText: `PT:${q}` },
        }),
        { status: 200 },
      );
    });

    const first = await translateApodEntry(
      '2026-01-02',
      'Galaxy',
      'Spiral stars.',
      'pt-BR',
      fetchFn as unknown as typeof fetch,
    );
    expect(first).toEqual({ title: 'PT:Galaxy', explanation: 'PT:Spiral stars.' });
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const raw = storage.getItem('dailyastra:translations:v1');
    const parsed = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    expect(parsed[getTranslationCacheKey('pt-BR', '2026-01-02')]).toBeTruthy();

    const second = await translateApodEntry(
      '2026-01-02',
      'Galaxy',
      'Spiral stars.',
      'pt-BR',
      fetchFn as unknown as typeof fetch,
    );
    expect(second).toEqual(first);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('rejects MyMemory warning responses cleanly', async () => {
    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          responseStatus: 429,
          responseData: {
            translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS',
          },
        }),
        { status: 200 },
      );
    });

    await expect(
      translateApodEntry(
        '2026-01-03',
        'Star',
        'Hot plasma.',
        'pt-BR',
        fetchFn as unknown as typeof fetch,
      ),
    ).rejects.toThrow();
  });

  it('falls back to Google Translate gtx when MyMemory returns 429', async () => {
    const fetchFn = vi.fn(async (input: string) => {
      if (input.includes('api.mymemory.translated.net')) {
        return new Response(
          JSON.stringify({
            responseStatus: 429,
            responseData: {
              translatedText: 'MYMEMORY WARNING: QUOTA EXCEEDED',
            },
          }),
          { status: 200 },
        );
      }
      const q = new URL(input).searchParams.get('q') ?? '';
      return new Response(
        JSON.stringify([[[`FALLBACK:${q}`, q]]]),
        { status: 200 },
      );
    });

    const result = await translateApodEntry(
      '2026-01-04',
      'Nebula',
      'Glowing dust.',
      'pt-BR',
      fetchFn as unknown as typeof fetch,
    );

    expect(result).toEqual({
      title: 'FALLBACK:Nebula',
      explanation: 'FALLBACK:Glowing dust.',
    });
  });
});
