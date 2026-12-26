import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(SCRIPT_DIR, '..', 'public', 'data', 'latest.json');
const APOD_BASIC_URL = 'https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=1';
const APOD_BASE_URL = 'https://apod.nasa.gov/apod/';
const ASTROPIX_URL = `${APOD_BASE_URL}astropix.html`;
const MONTHS = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(input) {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html) {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/p>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveApodUrl(relOrAbs) {
  const cleaned = relOrAbs.trim();
  if (!cleaned) return null;
  try {
    return new URL(cleaned, APOD_BASE_URL).href;
  } catch {
    return null;
  }
}

export function normalizeApodBasic(data) {
  if (!data || !data.date || !data.title) {
    throw new Error('apod-basic response missing required fields (date, title).');
  }
  const mediaType = data.media_type === 'video' ? 'video' : 'image';
  const basicHtml = typeof data.basic_html === 'string' ? data.basic_html : '';
  const hdurl = typeof data.hdurl === 'string' ? data.hdurl.trim() : null;

  let url = null;
  if (mediaType === 'image') {
    const imgMatch = basicHtml.match(/<img\s+[^>]*src=["']([^"']+)["']/i);
    url = imgMatch ? decodeHtmlEntities(imgMatch[1]).trim() : hdurl;
  } else {
    const iframeMatch = basicHtml.match(/<iframe\s+[^>]*src=["']([^"']+)["']/i);
    url = iframeMatch
      ? decodeHtmlEntities(iframeMatch[1]).trim()
      : typeof data.url === 'string'
        ? data.url.trim()
        : null;
  }

  if (!url) {
    throw new Error('apod-basic response missing media URL.');
  }

  const explanation = stripTags(String(data.explanation ?? ''))
    .replace(/^Explanation:\s*/i, '')
    .replace(/\s*Tomorrow's picture:.*$/i, '')
    .trim();

  const copyright = stripTags(String(data.copyright ?? data.credit ?? ''))
    .replace(/^(?:Image\s+)?Credit(?:\s*&\s*Copyright)?:\s*/i, '')
    .trim();

  return {
    date: String(data.date),
    title: decodeHtmlEntities(String(data.title)).trim(),
    explanation,
    url,
    ...(hdurl && mediaType === 'image' ? { hdurl } : {}),
    media_type: mediaType,
    ...(copyright ? { copyright } : {}),
    service_version: 'v2-apod-basic',
    fetched_at: new Date().toISOString(),
    seed: false,
    source: 'apod-basic',
  };
}

export function parseAstropixHtml(html) {
  let date = null;
  const dateYmdMatch = html.match(
    /\b(\d{4})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\b/i,
  );
  if (dateYmdMatch) {
    const [, year, monthName, day] = dateYmdMatch;
    date = `${year}-${MONTHS[monthName.toLowerCase()]}-${day.padStart(2, '0')}`;
  } else {
    const dateMdyMatch = html.match(
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i,
    );
    if (dateMdyMatch) {
      const [, monthName, day, year] = dateMdyMatch;
      date = `${year}-${MONTHS[monthName.toLowerCase()]}-${day.padStart(2, '0')}`;
    }
  }

  let title = '';
  const centerBlocks = [...html.matchAll(/<center>([\s\S]*?)<\/center>/gi)];
  for (let i = centerBlocks.length - 1; i >= 0; i -= 1) {
    const block = centerBlocks[i][1];
    const boldMatch = block.match(/<b>([\s\S]*?)<\/b>/i);
    if (boldMatch) {
      const candidate = stripTags(boldMatch[1]);
      if (candidate && !/^Astronomy Picture of the Day$/i.test(candidate)) {
        title = candidate;
        break;
      }
    }
  }

  let mediaType = 'image';
  let url = null;
  let hdurl = null;

  const linkedImgMatch = html.match(
    /<a\s+href=["'](image\/[^"']+)["'][^>]*>\s*<img\s+[^>]*src=["'](image\/[^"']+)["'][^>]*>/i,
  );
  if (linkedImgMatch) {
    hdurl = resolveApodUrl(linkedImgMatch[1]);
    url = resolveApodUrl(linkedImgMatch[2]);
  } else {
    const imgMatch = html.match(/<img\s+[^>]*src=["'](image\/[^"']+)["'][^>]*>/i);
    if (imgMatch) {
      url = resolveApodUrl(imgMatch[1]);
    } else {
      const iframeMatch = html.match(/<iframe\s+[^>]*src=["']([^"']+)["'][^>]*>/i);
      if (iframeMatch) {
        mediaType = 'video';
        url = resolveApodUrl(iframeMatch[1]);
      }
    }
  }

  let explanation = '';
  const expMatch =
    html.match(/<b>\s*Explanation:\s*<\/b>([\s\S]*?)<p>\s*<center>/i) ??
    html.match(/<b>\s*Explanation:\s*<\/b>([\s\S]*?)<hr/i);
  if (expMatch) {
    explanation = stripTags(expMatch[1]);
  }

  let copyright = null;
  const creditMatch =
    html.match(
      /<b>\s*(?:Image Credit|Credit)\s*(?:&amp;|&)\s*Copyright:\s*<\/b>([\s\S]*?)<\/center>/i,
    ) ?? html.match(/<b>\s*(?:Image Credit|Credit):\s*<\/b>([\s\S]*?)<\/center>/i);
  if (creditMatch) {
    copyright = stripTags(creditMatch[1]) || null;
  }

  if (!date || !title || !url) {
    throw new Error(
      `Could not parse required fields from astropix.html (date=${date}, title=${Boolean(title)}, url=${Boolean(url)})`,
    );
  }

  return {
    date,
    title,
    explanation,
    url,
    ...(hdurl ? { hdurl } : {}),
    media_type: mediaType,
    ...(copyright ? { copyright } : {}),
    service_version: 'v1',
    fetched_at: new Date().toISOString(),
    seed: false,
    source: 'astropix-html',
  };
}

async function fetchFromApodBasic() {
  const response = await fetch(APOD_BASIC_URL, {
    headers: { 'User-Agent': 'DailyAstra-Snapshot-Bot' },
  });
  if (!response.ok) {
    throw new Error(`apod-basic returned HTTP ${response.status}`);
  }
  const list = await response.json();
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('apod-basic returned empty array.');
  }
  return normalizeApodBasic(list[0]);
}

async function fetchFromLegacyNasaApi(apiKey) {
  const url = new URL('https://api.nasa.gov/planetary/apod');
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('thumbs', 'true');

  const maxAttempts = 2;
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'DailyAstra-Snapshot-Bot' },
      });
      if (response.ok) {
        const data = await response.json();
        if (!data || !data.date || !data.title || !data.url) {
          throw new Error('NASA legacy API missing required fields.');
        }
        return {
          date: String(data.date),
          title: String(data.title).trim(),
          explanation: String(data.explanation ?? '').trim(),
          url: String(data.url).trim(),
          ...(data.hdurl ? { hdurl: String(data.hdurl).trim() } : {}),
          media_type: data.media_type === 'video' ? 'video' : 'image',
          ...(data.thumbnail_url ? { thumbnail_url: String(data.thumbnail_url).trim() } : {}),
          ...(data.copyright
            ? { copyright: String(data.copyright).replace(/\s+/g, ' ').trim() }
            : {}),
          ...(data.service_version
            ? { service_version: String(data.service_version).trim() }
            : {}),
          fetched_at: new Date().toISOString(),
          seed: false,
          source: 'nasa-api-legacy',
        };
      }
      lastError = new Error(`Legacy NASA API returned HTTP ${response.status}`);
      if (attempt < maxAttempts && (response.status >= 500 || response.status === 429)) {
        await sleep(1500);
        continue;
      }
      throw lastError;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Legacy NASA API failed.');
}

async function fetchFromAstropixHtml() {
  const response = await fetch(ASTROPIX_URL, {
    headers: { 'User-Agent': 'DailyAstra-Snapshot-Bot' },
  });
  if (!response.ok) {
    throw new Error(`astropix.html returned HTTP ${response.status}`);
  }
  const html = await response.text();
  return parseAstropixHtml(html);
}

async function main() {
  let snapshot = null;

  // 1) Primary: NASA Science WordPress JSON endpoint (post-Dec 2026 migration)
  try {
    snapshot = await fetchFromApodBasic();
    console.log(`Fetched APOD from apod-basic for ${snapshot.date}`);
  } catch (err) {
    console.warn(`apod-basic failed (${err.message}).`);
  }

  // 2) Secondary: Legacy api.nasa.gov (if NASA_API_KEY secret is set)
  if (!snapshot) {
    const apiKey = process.env.NASA_API_KEY?.trim();
    if (apiKey) {
      try {
        snapshot = await fetchFromLegacyNasaApi(apiKey);
        console.log(`Fetched APOD from legacy NASA API for ${snapshot.date}`);
      } catch (err) {
        console.warn(`Legacy NASA API failed (${err.message}).`);
      }
    }
  }

  // 3) Tertiary: Official astropix.html fallback
  if (!snapshot) {
    snapshot = await fetchFromAstropixHtml();
    console.log(`Fetched APOD from astropix.html fallback for ${snapshot.date}`);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(`Updated ${OUT_PATH}`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(`Failed to update APOD snapshot: ${error.message}`);
    process.exit(1);
  });
}
