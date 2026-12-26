const TRANSLATION_CACHE_KEY = 'dailyastra:translations:v1';
const MAX_CHUNK_LENGTH = 420;
const MAX_CACHED_ENTRIES = 60;

export interface TranslatedApodText {
  title: string;
  explanation: string;
}

type TranslationCacheMap = Record<string, TranslatedApodText>;

function readCache(): TranslationCacheMap {
  try {
    const raw = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TranslationCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(map: TranslationCacheMap): void {
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_ENTRIES) {
      keys.slice(0, keys.length - MAX_CACHED_ENTRIES).forEach((key) => {
        delete map[key];
      });
    }
    window.localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function splitIntoChunks(text: string, maxLen = MAX_CHUNK_LENGTH): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxLen) return [normalized];

  const sentences = normalized.match(/[^.!?]+[.!?]*/g) ?? [normalized];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if ((current ? `${current} ${trimmed}` : trimmed).length <= maxLen) {
      current = current ? `${current} ${trimmed}` : trimmed;
    } else {
      if (current) chunks.push(current);
      if (trimmed.length <= maxLen) {
        current = trimmed;
      } else {
        for (let i = 0; i < trimmed.length; i += maxLen) {
          chunks.push(trimmed.slice(i, i + maxLen).trim());
        }
        current = '';
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

async function translateChunk(
  chunk: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', chunk);
  url.searchParams.set('langpair', 'en|pt-BR');

  const response = await fetchFn(url.toString());
  if (!response.ok) {
    throw new Error('Falha ao traduzir.');
  }

  const data = (await response.json()) as {
    responseData?: { translatedText?: string };
    responseStatus?: number;
  };
  const translated = data.responseData?.translatedText?.trim();
  if (!translated) {
    throw new Error('Tradução indisponível.');
  }
  return translated;
}

export async function translateApodEntry(
  date: string,
  title: string,
  explanation: string,
  fetchFn: typeof fetch = fetch,
): Promise<TranslatedApodText> {
  const cache = readCache();
  const cached = cache[date];
  if (cached?.title && cached?.explanation) {
    return cached;
  }

  const translatedTitle = await translateChunk(title, fetchFn);
  const chunks = splitIntoChunks(explanation);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    translatedChunks.push(await translateChunk(chunk, fetchFn));
  }

  const result: TranslatedApodText = {
    title: translatedTitle,
    explanation: translatedChunks.join(' '),
  };

  cache[date] = result;
  writeCache(cache);
  return result;
}
