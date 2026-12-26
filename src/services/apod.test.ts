import { describe, expect, it, vi } from 'vitest';
import type { ApodEntry } from '../types/apod';
import {
  ApodService,
  NASA_APOD_BASIC_ENDPOINT,
  normalizeApodBasicPayload,
} from './apod';
import { DailyAstraStorage } from './storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeEntry(overrides: Partial<ApodEntry> = {}): ApodEntry {
  return {
    date: '2026-12-26',
    title: 'Orion Nebula Test',
    explanation: 'Test explanation',
    url: 'https://assets.science.nasa.gov/content/dam/test.jpg',
    hdurl: 'https://assets.science.nasa.gov/content/dam/test_hd.jpg',
    media_type: 'image',
    copyright: 'NASA',
    ...overrides,
  };
}

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApodService (hybrid + apod-basic migration)', () => {
  it('normalizes NASA Science apod-basic payload cleanly', () => {
    const raw = {
      date: '2026-12-26',
      title: 'Starry Night by Jean-Fran\u00e7ois Millet',
      media_type: 'image',
      explanation:
        '<strong>Explanation:</strong> A nocturnal <a href="https://example.com">painting</a>.<br><br><strong>Tomorrow\'s picture:</strong> meteor rain',
      copyright:
        '<b>Image Credit &amp; Copyright:</b> <a href="https://yale.edu">Yale Art Gallery</a>',
      url: 'https://science.nasa.gov/image-article/apod-2026-december-26/',
      hdurl:
        'https://assets.science.nasa.gov/content/dam/science/cds/apod/apod/2026/december/millet.jpg',
      basic_html:
        '<IMG SRC="https://assets.science.nasa.gov/dynamicimage/millet.jpg" alt="painting">',
    };

    const normalized = normalizeApodBasicPayload(raw);
    expect(normalized).not.toBeNull();
    expect(normalized?.date).toBe('2026-12-26');
    expect(normalized?.url).toBe(
      'https://assets.science.nasa.gov/dynamicimage/millet.jpg',
    );
    expect(normalized?.hdurl).toBe(
      'https://assets.science.nasa.gov/content/dam/science/cds/apod/apod/2026/december/millet.jpg',
    );
    expect(normalized?.explanation).toBe('A nocturnal painting.');
    expect(normalized?.copyright).toBe('Yale Art Gallery');
  });

  it('returns cached entry without hitting network', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const cached = makeEntry({ date: '2026-12-20' });
    storage.saveCachedApod(cached);

    const fetchFn = vi.fn<typeof fetch>();
    const service = new ApodService({
      storage,
      fetchFn,
      baseUrl: './',
      todayFn: () => '2026-12-26',
    });

    const result = await service.loadApod({ date: '2026-12-20' });
    expect(result.source).toBe('cache');
    expect(result.entry.date).toBe('2026-12-20');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('uses static snapshot latest.json when it matches today', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const todayEntry = makeEntry({ date: '2026-12-26' });

    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('data/latest.json')) {
        return mockJsonResponse(todayEntry);
      }
      throw new Error(`Unexpected call: ${String(input)}`);
    });

    const service = new ApodService({
      storage,
      fetchFn,
      baseUrl: '/dailyastra/',
      todayFn: () => '2026-12-26',
    });

    const result = await service.loadApod();
    expect(result.source).toBe('snapshot');
    expect(result.entry.title).toBe('Orion Nebula Test');
    expect(storage.getCachedApod('2026-12-26')?.title).toBe('Orion Nebula Test');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      '/dailyastra/data/latest.json',
    );
  });

  it('calls new apod-basic endpoint with YYMMDD slug for older dates', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      expect(url).toBe(`${NASA_APOD_BASIC_ENDPOINT}/240408`);
      return mockJsonResponse({
        date: '2024-04-08',
        title: 'Solar Eclipse',
        media_type: 'image',
        explanation: '<strong>Explanation:</strong> Total eclipse.',
        hdurl: 'https://assets.science.nasa.gov/eclipse.jpg',
        basic_html:
          '<IMG SRC="https://assets.science.nasa.gov/eclipse.jpg" alt="eclipse">',
      });
    });

    const service = new ApodService({
      storage,
      fetchFn,
      todayFn: () => '2026-12-26',
    });

    const result = await service.loadApod({ date: '2024-04-08' });
    expect(result.source).toBe('nasa-api');
    expect(result.entry.title).toBe('Solar Eclipse');
    expect(result.entry.explanation).toBe('Total eclipse.');
  });

  it('falls back to stale snapshot when apod-basic fails', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const staleSnapshot = {
      ...makeEntry({ date: '2022-10-20', title: 'Pillars Seed' }),
      seed: true,
    };

    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('data/latest.json')) {
        return mockJsonResponse(staleSnapshot);
      }
      return mockJsonResponse({ error: 'unavailable' }, 503);
    });

    const service = new ApodService({
      storage,
      fetchFn,
      baseUrl: './',
      todayFn: () => '2026-12-26',
    });

    const result = await service.loadApod();
    expect(result.source).toBe('fallback-cache');
    expect(result.isStale).toBe(true);
    expect(result.entry.date).toBe('2022-10-20');
    expect(result.warning).toBeTruthy();
  });

  it('rejects dates outside the APOD archive range', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const service = new ApodService({
      storage,
      fetchFn: vi.fn<typeof fetch>(),
      todayFn: () => '2026-12-26',
    });

    await expect(service.loadApod({ date: '1990-01-01' })).rejects.toMatchObject(
      {
        code: 'INVALID_DATE',
      },
    );
    await expect(service.loadApod({ date: '2027-01-01' })).rejects.toMatchObject(
      {
        code: 'INVALID_DATE',
      },
    );
  });
});
