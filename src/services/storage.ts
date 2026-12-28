import {
  DEFAULT_BLUR_BACKDROP_OPTIONS,
  DEFAULT_WALLPAPER_POLICY,
  type AppliedWallpaperRecord,
  type BlurBackdropOptions,
  type DailyWallpaperPolicy,
  type WallpaperFitMode,
  type WallpaperPermissionState,
} from '../platform/types';
import type { ApodEntry, FavoriteItem } from '../types/apod';

const KEYS = {
  apiKey: 'dailyastra:api-key',
  apodCache: 'dailyastra:apod-cache:v1',
  favorites: 'dailyastra:favorites:v1',
  wallpaperPolicy: 'dailyastra:wallpaper-policy:v1',
  lightboxHintSeen: 'dailyastra:lightbox-hint-seen:v1',
} as const;

const MAX_CACHE_ENTRIES = 90;
export const MAX_APPLIED_HISTORY = 10;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && DATE_PATTERN.test(value.trim());
}

export function normalizeAppliedHistory(raw: unknown): AppliedWallpaperRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: AppliedWallpaperRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<AppliedWallpaperRecord>;
    if (!isValidDateString(candidate.date)) continue;
    const date = candidate.date.trim();
    if (seen.has(date)) continue;
    seen.add(date);
    const title =
      typeof candidate.title === 'string' && candidate.title.trim().length > 0
        ? candidate.title.trim()
        : date;
    const appliedAt =
      typeof candidate.appliedAt === 'string' ? candidate.appliedAt.trim() : '';
    out.push({ date, title, appliedAt });
    if (out.length >= MAX_APPLIED_HISTORY) break;
  }
  return out;
}

export function appendAppliedHistory(
  history: AppliedWallpaperRecord[],
  record: AppliedWallpaperRecord,
): AppliedWallpaperRecord[] {
  return normalizeAppliedHistory([record, ...history]);
}

interface CachedApodRecord {
  entry: ApodEntry;
  cachedAt: string;
}

type ApodCacheMap = Record<string, CachedApodRecord>;

export interface CacheStats {
  count: number;
  latestDate: string | null;
  estimatedBytes: number;
}

function getDefaultStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function safeReadJson<T>(storage: Storage | null, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(storage: Storage | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const VALID_PERMISSIONS: ReadonlySet<WallpaperPermissionState> = new Set([
  'granted',
  'prompt',
  'revoked',
]);

const VALID_FIT_MODES: ReadonlySet<WallpaperFitMode> = new Set([
  'blur',
  'fill',
  'fit',
  'stretch',
  'center',
]);

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function normalizeBlurBackdrop(
  raw: Partial<BlurBackdropOptions> | undefined,
): BlurBackdropOptions {
  return {
    featherPercent: clampNumber(
      raw?.featherPercent,
      0,
      24,
      DEFAULT_BLUR_BACKDROP_OPTIONS.featherPercent,
    ),
    blurAmount: clampNumber(
      raw?.blurAmount,
      0,
      60,
      DEFAULT_BLUR_BACKDROP_OPTIONS.blurAmount,
    ),
    backdropBrightness: clampNumber(
      raw?.backdropBrightness,
      0,
      100,
      DEFAULT_BLUR_BACKDROP_OPTIONS.backdropBrightness,
    ),
    zoom: clampNumber(
      raw?.zoom,
      100,
      200,
      DEFAULT_BLUR_BACKDROP_OPTIONS.zoom,
    ),
    positionX: clampNumber(
      raw?.positionX,
      -100,
      100,
      DEFAULT_BLUR_BACKDROP_OPTIONS.positionX,
    ),
    positionY: clampNumber(
      raw?.positionY,
      -100,
      100,
      DEFAULT_BLUR_BACKDROP_OPTIONS.positionY,
    ),
  };
}

export class DailyAstraStorage {
  private readonly storage: Storage | null;

  constructor(storage?: Storage | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
  }

  getApiKey(): string | null {
    if (!this.storage) return null;
    try {
      const value = this.storage.getItem(KEYS.apiKey)?.trim() ?? '';
      return value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }

  setApiKey(apiKey: string): void {
    if (!this.storage) return;
    const trimmed = apiKey.trim();
    if (!trimmed) {
      this.clearApiKey();
      return;
    }
    try {
      this.storage.setItem(KEYS.apiKey, trimmed);
    } catch {
      // Ignore storage quota errors
    }
  }

  clearApiKey(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(KEYS.apiKey);
    } catch {
      // Ignore
    }
  }

  private readCacheMap(): ApodCacheMap {
    const data = safeReadJson<ApodCacheMap>(this.storage, KEYS.apodCache, {});
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return data;
  }

  getCachedApod(date: string): ApodEntry | null {
    const map = this.readCacheMap();
    const record = map[date];
    return record?.entry ?? null;
  }

  getLatestCachedApod(): ApodEntry | null {
    const map = this.readCacheMap();
    const records = Object.values(map);
    if (records.length === 0) return null;
    records.sort((a, b) => b.entry.date.localeCompare(a.entry.date));
    return records[0]?.entry ?? null;
  }

  listCachedApods(): ApodEntry[] {
    const map = this.readCacheMap();
    return Object.values(map)
      .map((r) => r.entry)
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  saveCachedApod(entry: ApodEntry, cachedAt: string = new Date().toISOString()): void {
    const map = this.readCacheMap();
    map[entry.date] = { entry, cachedAt };

    const keys = Object.keys(map);
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys
        .sort((a, b) => {
          const ta = map[a]?.cachedAt ?? '';
          const tb = map[b]?.cachedAt ?? '';
          return ta.localeCompare(tb);
        })
        .slice(0, keys.length - MAX_CACHE_ENTRIES)
        .forEach((oldKey) => {
          delete map[oldKey];
        });
    }

    safeWriteJson(this.storage, KEYS.apodCache, map);
  }

  getCacheStats(): CacheStats {
    if (!this.storage) {
      return { count: 0, latestDate: null, estimatedBytes: 0 };
    }
    const raw = this.storage.getItem(KEYS.apodCache) ?? '';
    const map = this.readCacheMap();
    const dates = Object.keys(map).sort((a, b) => b.localeCompare(a));
    return {
      count: dates.length,
      latestDate: dates[0] ?? null,
      estimatedBytes: raw.length * 2,
    };
  }

  clearApodCache(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(KEYS.apodCache);
    } catch {
      // Ignore
    }
  }

  getFavorites(): FavoriteItem[] {
    const list = safeReadJson<FavoriteItem[]>(this.storage, KEYS.favorites, []);
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => item && item.entry && typeof item.entry.date === 'string')
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  isFavorite(date: string): boolean {
    return this.getFavorites().some((item) => item.entry.date === date);
  }

  toggleFavorite(entry: ApodEntry): boolean {
    const current = this.getFavorites();
    const existingIdx = current.findIndex((item) => item.entry.date === entry.date);
    if (existingIdx >= 0) {
      current.splice(existingIdx, 1);
      safeWriteJson(this.storage, KEYS.favorites, current);
      return false;
    }
    const next: FavoriteItem[] = [
      { entry, savedAt: new Date().toISOString() },
      ...current,
    ];
    safeWriteJson(this.storage, KEYS.favorites, next);
    return true;
  }

  removeFavorite(date: string): void {
    const next = this.getFavorites().filter((item) => item.entry.date !== date);
    safeWriteJson(this.storage, KEYS.favorites, next);
  }

  getWallpaperPolicy(): DailyWallpaperPolicy {
    const raw = safeReadJson<Partial<DailyWallpaperPolicy>>(
      this.storage,
      KEYS.wallpaperPolicy,
      {},
    );
    const permission =
      raw.permission && VALID_PERMISSIONS.has(raw.permission)
        ? raw.permission
        : DEFAULT_WALLPAPER_POLICY.permission;
    const fitMode =
      raw.fitMode && VALID_FIT_MODES.has(raw.fitMode)
        ? raw.fitMode
        : DEFAULT_WALLPAPER_POLICY.fitMode;

    return {
      permission,
      autoUpdateDaily:
        permission === 'granted' ? Boolean(raw.autoUpdateDaily) : false,
      preferHd:
        typeof raw.preferHd === 'boolean'
          ? raw.preferHd
          : DEFAULT_WALLPAPER_POLICY.preferHd,
      fitMode,
      skipVideos:
        typeof raw.skipVideos === 'boolean'
          ? raw.skipVideos
          : DEFAULT_WALLPAPER_POLICY.skipVideos,
      lastSyncedDate: isValidDateString(raw.lastSyncedDate)
        ? raw.lastSyncedDate.trim()
        : null,
      lastAppliedDate:
        typeof raw.lastAppliedDate === 'string' ? raw.lastAppliedDate : null,
      lastAppliedTitle:
        typeof raw.lastAppliedTitle === 'string' ? raw.lastAppliedTitle : null,
      lastAppliedAt:
        typeof raw.lastAppliedAt === 'string' ? raw.lastAppliedAt : null,
      appliedHistory: normalizeAppliedHistory(raw.appliedHistory),
      blurBackdrop: normalizeBlurBackdrop(raw.blurBackdrop),
    };
  }

  hasSeenLightboxHint(): boolean {
    if (!this.storage) return true;
    try {
      return Boolean(this.storage.getItem(KEYS.lightboxHintSeen));
    } catch {
      return true;
    }
  }

  markLightboxHintSeen(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(KEYS.lightboxHintSeen, '1');
    } catch {
      // Ignore
    }
  }

  saveWallpaperPolicy(policy: DailyWallpaperPolicy): DailyWallpaperPolicy {
    const normalized: DailyWallpaperPolicy = {
      ...policy,
      autoUpdateDaily:
        policy.permission === 'granted' ? policy.autoUpdateDaily : false,
      lastSyncedDate: isValidDateString(policy.lastSyncedDate)
        ? policy.lastSyncedDate.trim()
        : null,
      appliedHistory: normalizeAppliedHistory(policy.appliedHistory),
      blurBackdrop: normalizeBlurBackdrop(policy.blurBackdrop),
    };
    safeWriteJson(this.storage, KEYS.wallpaperPolicy, normalized);
    return normalized;
  }
}

export const defaultStorage = new DailyAstraStorage();
