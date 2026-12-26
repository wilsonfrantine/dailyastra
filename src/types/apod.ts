export interface ApodEntry {
  date: string;
  title: string;
  explanation: string;
  url: string;
  hdurl?: string;
  media_type: 'image' | 'video';
  thumbnail_url?: string;
  copyright?: string;
  service_version?: string;
}

export interface ApodSnapshot extends ApodEntry {
  fetched_at?: string;
  seed?: boolean;
}

export type ApodSource =
  | 'cache'
  | 'snapshot'
  | 'nasa-api'
  | 'demo-key'
  | 'fallback-cache';

export interface ApodLoadResult {
  entry: ApodEntry;
  source: ApodSource;
  warning?: string;
  isStale?: boolean;
}

export interface FavoriteItem {
  entry: ApodEntry;
  savedAt: string;
}

export type ApodErrorCode =
  | 'INVALID_DATE'
  | 'RATE_LIMIT'
  | 'INVALID_API_KEY'
  | 'UPSTREAM_ERROR'
  | 'NETWORK_ERROR'
  | 'NOT_FOUND';

export class ApodError extends Error {
  readonly code: ApodErrorCode;
  readonly officialUrl: string;
  readonly status?: number;

  constructor(
    code: ApodErrorCode,
    message: string,
    officialUrl: string,
    status?: number,
  ) {
    super(message);
    this.name = 'ApodError';
    this.code = code;
    this.officialUrl = officialUrl;
    this.status = status;
  }
}
