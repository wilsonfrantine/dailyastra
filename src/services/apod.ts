import {
  ApodError,
  type ApodEntry,
  type ApodLoadResult,
  type ApodSnapshot,
} from '../types/apod';
import {
  APOD_MIN_DATE,
  getOfficialApodPageUrl,
  getTodayApodDate,
  isValidApodDate,
  randomApodDate,
} from '../utils/date';
import { sanitizeHttpUrl } from '../utils/html';
import { DailyAstraStorage, defaultStorage } from './storage';

export const NASA_APOD_BASIC_ENDPOINT =
  'https://science.nasa.gov/wp-json/wp/v2/apod-basic';
const NASA_APOD_LEGACY_ENDPOINT = 'https://api.nasa.gov/planetary/apod';

export interface LoadApodOptions {
  date?: string;
  forceRefresh?: boolean;
  random?: boolean;
}

export interface ApodServiceDeps {
  storage?: DailyAstraStorage;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  todayFn?: () => string;
}

function getDefaultBaseUrl(): string {
  try {
    const base = import.meta.env.BASE_URL ?? './';
    return base.endsWith('/') ? base : `${base}/`;
  } catch {
    return './';
  }
}

function toApodYyMmDd(isoDate: string): string {
  return `${isoDate.slice(2, 4)}${isoDate.slice(5, 7)}${isoDate.slice(8, 10)}`;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

function stripHtml(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/p>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeApodBasicPayload(raw: unknown): ApodEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const date = typeof obj.date === 'string' ? obj.date.trim() : '';
  const title =
    typeof obj.title === 'string' ? decodeHtmlEntities(obj.title).trim() : '';
  const mediaType = obj.media_type === 'video' ? 'video' : 'image';
  const basicHtml = typeof obj.basic_html === 'string' ? obj.basic_html : '';

  const rawHdUrl = typeof obj.hdurl === 'string' ? obj.hdurl : null;
  const safeHdUrl = sanitizeHttpUrl(rawHdUrl);

  let mediaUrl: string | null = null;
  if (mediaType === 'image') {
    const imgMatch = basicHtml.match(/<img\s+[^>]*src=["']([^"']+)["']/i);
    const extractedImg = imgMatch ? decodeHtmlEntities(imgMatch[1]) : null;
    mediaUrl = sanitizeHttpUrl(extractedImg) ?? safeHdUrl;
  } else {
    const iframeMatch = basicHtml.match(/<iframe\s+[^>]*src=["']([^"']+)["']/i);
    const extractedIframe = iframeMatch
      ? decodeHtmlEntities(iframeMatch[1])
      : null;
    mediaUrl =
      sanitizeHttpUrl(extractedIframe) ??
      sanitizeHttpUrl(typeof obj.url === 'string' ? obj.url : null) ??
      sanitizeHttpUrl(
        typeof obj.permalink === 'string' ? obj.permalink : null,
      );
  }

  if (!date || !title || !mediaUrl) return null;

  const rawExplanation =
    typeof obj.explanation === 'string' ? obj.explanation : '';
  const explanation = stripHtml(rawExplanation)
    .replace(/^Explanation:\s*/i, '')
    .replace(/\s*Tomorrow's picture:.*$/i, '')
    .trim();

  const rawCredit =
    typeof obj.copyright === 'string'
      ? obj.copyright
      : typeof obj.credit === 'string'
        ? obj.credit
        : '';
  const copyright = stripHtml(rawCredit)
    .replace(/^(?:Image\s+)?Credit(?:\s*&\s*Copyright)?:\s*/i, '')
    .trim();

  const entry: ApodEntry = {
    date,
    title,
    explanation,
    url: mediaUrl,
    media_type: mediaType,
    service_version: 'v2-apod-basic',
  };

  if (safeHdUrl && mediaType === 'image') {
    entry.hdurl = safeHdUrl;
  }

  if (copyright) {
    entry.copyright = copyright;
  }

  return entry;
}

function normalizeLegacyApodPayload(raw: unknown): ApodEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const date = typeof obj.date === 'string' ? obj.date.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const explanation =
    typeof obj.explanation === 'string' ? obj.explanation.trim() : '';
  const safeUrl = sanitizeHttpUrl(typeof obj.url === 'string' ? obj.url : null);
  const mediaType = obj.media_type === 'video' ? 'video' : 'image';

  if (!date || !title || !safeUrl) return null;

  const entry: ApodEntry = {
    date,
    title,
    explanation,
    url: safeUrl,
    media_type: mediaType,
  };

  const safeHdUrl = sanitizeHttpUrl(
    typeof obj.hdurl === 'string' ? obj.hdurl : null,
  );
  if (safeHdUrl) entry.hdurl = safeHdUrl;

  const safeThumb = sanitizeHttpUrl(
    typeof obj.thumbnail_url === 'string' ? obj.thumbnail_url : null,
  );
  if (safeThumb) entry.thumbnail_url = safeThumb;

  if (typeof obj.copyright === 'string' && obj.copyright.trim()) {
    entry.copyright = obj.copyright.trim().replace(/\s+/g, ' ');
  }

  if (typeof obj.service_version === 'string' && obj.service_version.trim()) {
    entry.service_version = obj.service_version.trim();
  }

  return entry;
}

export class ApodService {
  private readonly storage: DailyAstraStorage;
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly todayFn: () => string;

  constructor(deps: ApodServiceDeps = {}) {
    this.storage = deps.storage ?? defaultStorage;
    this.fetchFn = deps.fetchFn ?? ((input, init) => fetch(input, init));
    this.baseUrl = deps.baseUrl ?? getDefaultBaseUrl();
    this.todayFn = deps.todayFn ?? (() => getTodayApodDate());
  }

  private async fetchSnapshot(): Promise<ApodSnapshot | null> {
    try {
      const url = `${this.baseUrl}data/latest.json`;
      const response = await this.fetchFn(url, {
        cache: 'no-cache',
      });
      if (!response.ok) return null;
      const raw = (await response.json()) as Record<string, unknown>;
      const entry = normalizeLegacyApodPayload(raw);
      if (!entry) return null;
      return {
        ...entry,
        fetched_at:
          typeof raw.fetched_at === 'string' ? raw.fetched_at : undefined,
        seed: raw.seed === true,
      };
    } catch {
      return null;
    }
  }

  private async fetchFromApodBasic(targetDate: string): Promise<ApodEntry> {
    const slug = toApodYyMmDd(targetDate);
    const endpoint = `${NASA_APOD_BASIC_ENDPOINT}/${slug}`;
    const officialUrl = getOfficialApodPageUrl(targetDate);

    let response: Response;
    try {
      response = await this.fetchFn(endpoint);
    } catch {
      throw new ApodError(
        'NETWORK_ERROR',
        'Não conseguimos nos conectar às fotos da NASA agora. Verifique sua internet e tente novamente.',
        officialUrl,
      );
    }

    if (!response.ok) {
      if (response.status === 404) {
        throw new ApodError(
          'NOT_FOUND',
          `A foto de ${targetDate} ainda não está disponível.`,
          officialUrl,
          404,
        );
      }
      if (response.status === 429) {
        throw new ApodError(
          'RATE_LIMIT',
          'Muitas consultas seguidas agora. Aguarde alguns instantes e tente de novo.',
          officialUrl,
          429,
        );
      }
      throw new ApodError(
        'UPSTREAM_ERROR',
        'As fotos da NASA estão temporariamente indisponíveis. Tente novamente em instantes.',
        officialUrl,
        response.status,
      );
    }

    const raw = await response.json();
    const entry = normalizeApodBasicPayload(raw);
    if (!entry) {
      throw new ApodError(
        'UPSTREAM_ERROR',
        'Não conseguimos abrir esta foto no momento. Tente novamente em instantes.',
        officialUrl,
      );
    }
    return entry;
  }

  private async fetchFromLegacyNasaApi(
    targetDate: string,
    apiKey: string,
  ): Promise<ApodEntry> {
    const params = new URLSearchParams({
      api_key: apiKey,
      date: targetDate,
      thumbs: 'true',
    });
    const officialUrl = getOfficialApodPageUrl(targetDate);

    const response = await this.fetchFn(
      `${NASA_APOD_LEGACY_ENDPOINT}?${params.toString()}`,
    );
    if (!response.ok) {
      throw new ApodError(
        response.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR',
        `A API legada da NASA retornou HTTP ${response.status}.`,
        officialUrl,
        response.status,
      );
    }

    const raw = await response.json();
    const entry = normalizeLegacyApodPayload(raw);
    if (!entry) {
      throw new ApodError(
        'UPSTREAM_ERROR',
        'Resposta inesperada recebida da API legada da NASA.',
        officialUrl,
      );
    }
    return entry;
  }

  async loadApod(options: LoadApodOptions = {}): Promise<ApodLoadResult> {
    const today = this.todayFn();
    const isRandom = options.random === true;
    const requestedDate = isRandom
      ? randomApodDate(today)
      : options.date?.trim() || today;

    if (!isValidApodDate(requestedDate, today)) {
      throw new ApodError(
        'INVALID_DATE',
        `Escolha uma data entre ${APOD_MIN_DATE} e ${today}.`,
        getOfficialApodPageUrl(today),
      );
    }

    const isToday = !isRandom && requestedDate === today;

    // 1) Cache local (quando não for refresh forçado)
    if (!options.forceRefresh) {
      const cached = this.storage.getCachedApod(requestedDate);
      if (cached) {
        return { entry: cached, source: 'cache' };
      }
    }

    // 2) Arquitetura híbrida: snapshot estático para a foto do dia
    let snapshotFallback: ApodSnapshot | null = null;
    if (isToday && !options.forceRefresh) {
      const snapshot = await this.fetchSnapshot();
      if (snapshot) {
        if (snapshot.date === today) {
          this.storage.saveCachedApod(snapshot);
          return { entry: snapshot, source: 'snapshot' };
        }
        snapshotFallback = snapshot;
      }
    }

    // 3) Novo endpoint oficial da NASA Science (apod-basic, sem necessidade de API key)
    let primaryError: unknown = null;
    try {
      const entry = await this.fetchFromApodBasic(requestedDate);
      this.storage.saveCachedApod(entry);
      return { entry, source: 'nasa-api' };
    } catch (error) {
      primaryError = error;
    }

    // 4) Fallback secundário: API legada (caso o usuário tenha configurado NASA_API_KEY)
    const userApiKey = this.storage.getApiKey();
    if (userApiKey) {
      try {
        const entry = await this.fetchFromLegacyNasaApi(
          requestedDate,
          userApiKey,
        );
        this.storage.saveCachedApod(entry);
        return { entry, source: 'nasa-api' };
      } catch (legacyError) {
        primaryError = primaryError ?? legacyError;
      }
    }

    // 5) Fallback resiliente: snapshot estático ou último item em cache
    const fallbackEntry =
      snapshotFallback ??
      (isToday ? await this.fetchSnapshot() : null) ??
      this.storage.getLatestCachedApod();

    if (fallbackEntry) {
      const warning =
        'Sem conexão no momento. Mostrando a última foto guardada neste aparelho.';

      return {
        entry: fallbackEntry,
        source: 'fallback-cache',
        isStale: true,
        warning,
      };
    }

    if (primaryError instanceof ApodError) {
      throw primaryError;
    }

    throw new ApodError(
      'NETWORK_ERROR',
      'Não conseguimos abrir a foto agora e não há uma cópia salva neste aparelho.',
      getOfficialApodPageUrl(requestedDate),
    );
  }

  async testEndpoint(apiKey?: string): Promise<{ ok: boolean; message: string }> {
    try {
      const response = await this.fetchFn(
        `${NASA_APOD_BASIC_ENDPOINT}/240408`,
      );
      if (response.ok) {
        const raw = await response.json();
        const entry = normalizeApodBasicPayload(raw);
        if (entry) {
          const suffix = apiKey?.trim()
            ? ' Sua chave opcional continua guardada.'
            : '';
          return {
            ok: true,
            message: `Tudo certo — conectado às fotos da NASA.${suffix}`,
          };
        }
      }
      return {
        ok: false,
        message: 'Não conseguimos confirmar a conexão agora. Tente em instantes.',
      };
    } catch {
      return {
        ok: false,
        message:
          'Sem conexão com as fotos da NASA agora. Verifique sua internet.',
      };
    }
  }

  async testApiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
    return this.testEndpoint(apiKey);
  }
}

export const defaultApodService = new ApodService();
