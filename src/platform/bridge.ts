import {
  DailyAstraStorage,
  appendAppliedHistory,
  defaultStorage,
} from '../services/storage';
import type { ApodEntry } from '../types/apod';
import { sanitizeHttpUrl } from '../utils/html';
import type {
  DailyWallpaperPolicy,
  PlatformBridge,
  RuntimeTarget,
  WallpaperApplyRequest,
  WallpaperApplyResult,
} from './types';

interface TauriInternalsLike {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

export interface WindowWithTauriLike {
  __TAURI_INTERNALS__?: TauriInternalsLike;
  __TAURI__?: unknown;
}

export const TAURI_COMMANDS = {
  getPolicy: 'wallpaper_get_policy',
  requestPermission: 'wallpaper_request_permission',
  revokePermission: 'wallpaper_revoke_permission',
  syncDailyPolicy: 'wallpaper_sync_daily_policy',
  syncFavorites: 'wallpaper_sync_favorites',
  apply: 'wallpaper_apply',
  openExternalUrl: 'open_external_url',
} as const;

export function detectRuntime(
  win: WindowWithTauriLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as WindowWithTauriLike)
    : undefined,
): RuntimeTarget {
  if (!win) return 'web-pwa';
  if ('__TAURI_INTERNALS__' in win && win.__TAURI_INTERNALS__) {
    return 'tauri-desktop';
  }
  if ('__TAURI__' in win && win.__TAURI__) {
    return 'tauri-desktop';
  }
  return 'web-pwa';
}

export async function invokeTauri<T>(
  cmd: string,
  args: Record<string, unknown> = {},
  win: WindowWithTauriLike = window as unknown as WindowWithTauriLike,
): Promise<T> {
  const invoke = win.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== 'function') {
    throw new Error(
      `Runtime Tauri detectado, mas __TAURI_INTERNALS__.invoke não está disponível para '${cmd}'.`,
    );
  }
  return invoke<T>(cmd, args);
}

function validateWallpaperRequest(
  policy: DailyWallpaperPolicy,
  request: WallpaperApplyRequest,
  runtime: RuntimeTarget,
): WallpaperApplyResult | null {
  if (policy.permission !== 'granted') {
    return {
      ok: false,
      runtime,
      appliedDirectly: false,
      message: 'Autorize a troca de papel de parede antes de aplicar.',
    };
  }

  if (request.mediaType === 'video') {
    return {
      ok: false,
      runtime,
      appliedDirectly: false,
      fallbackSuggested: true,
      message:
        'A publicação deste dia é um vídeo. Escolha uma fotografia salva para usar como tela de fundo.',
    };
  }

  const chosenUrl = sanitizeHttpUrl(
    policy.preferHd && request.hdUrl ? request.hdUrl : request.imageUrl,
  );
  if (!chosenUrl) {
    return {
      ok: false,
      runtime,
      appliedDirectly: false,
      message: 'Não conseguimos acessar o endereço desta imagem.',
    };
  }

  return null;
}

export class WebWallpaperBridge implements PlatformBridge {
  readonly runtime: RuntimeTarget = 'web-pwa';
  readonly supportsNativeWallpaper = false;
  private readonly storage: DailyAstraStorage;

  constructor(storage: DailyAstraStorage = defaultStorage) {
    this.storage = storage;
  }

  async getPolicy(): Promise<DailyWallpaperPolicy> {
    return this.storage.getWallpaperPolicy();
  }

  async requestPermission(): Promise<DailyWallpaperPolicy> {
    const current = this.storage.getWallpaperPolicy();
    return this.storage.saveWallpaperPolicy({
      ...current,
      permission: 'granted',
    });
  }

  async revokePermission(): Promise<DailyWallpaperPolicy> {
    const current = this.storage.getWallpaperPolicy();
    return this.storage.saveWallpaperPolicy({
      ...current,
      permission: 'revoked',
      autoUpdateDaily: false,
    });
  }

  async updatePolicy(
    patch: Partial<DailyWallpaperPolicy>,
  ): Promise<DailyWallpaperPolicy> {
    const current = this.storage.getWallpaperPolicy();
    return this.storage.saveWallpaperPolicy({
      ...current,
      ...patch,
    });
  }

  async syncFavorites(_favoriteDates: string[]): Promise<void> {
    // Sem efeito no modo web/PWA.
  }

  async applyWallpaper(
    request: WallpaperApplyRequest,
  ): Promise<WallpaperApplyResult> {
    const policy = this.storage.getWallpaperPolicy();
    const validationError = validateWallpaperRequest(
      policy,
      request,
      this.runtime,
    );
    if (validationError) return validationError;

    return {
      ok: false,
      runtime: this.runtime,
      appliedDirectly: false,
      fallbackSuggested: true,
      message:
        'Pelo navegador não é possível alterar o fundo automaticamente. Baixe a imagem para definir agora ou instale o aplicativo para Windows.',
    };
  }
}

export class TauriWallpaperBridge implements PlatformBridge {
  readonly runtime: RuntimeTarget = 'tauri-desktop';
  readonly supportsNativeWallpaper = true;
  private readonly storage: DailyAstraStorage;
  private readonly win: WindowWithTauriLike;

  constructor(
    storage: DailyAstraStorage = defaultStorage,
    win: WindowWithTauriLike = window as unknown as WindowWithTauriLike,
  ) {
    this.storage = storage;
    this.win = win;
  }

  async getPolicy(): Promise<DailyWallpaperPolicy> {
    const local = this.storage.getWallpaperPolicy();
    try {
      const native = await invokeTauri<Partial<DailyWallpaperPolicy> | undefined>(
        TAURI_COMMANDS.getPolicy,
        {},
        this.win,
      );
      if (native && typeof native === 'object' && 'permission' in native) {
        return this.storage.saveWallpaperPolicy({
          ...local,
          ...native,
        });
      }
    } catch {
      // Fallback para o estado local se o comando ainda não estiver disponível.
    }
    return local;
  }

  async syncFavorites(favoriteDates: string[]): Promise<void> {
    try {
      await invokeTauri(
        TAURI_COMMANDS.syncFavorites,
        { favoriteDates },
        this.win,
      );
    } catch {
      // Falha silenciosa para não bloquear a interação de favoritos.
    }
  }

  async requestPermission(): Promise<DailyWallpaperPolicy> {
    const granted = await invokeTauri<boolean>(
      TAURI_COMMANDS.requestPermission,
      {},
      this.win,
    );
    const current = this.storage.getWallpaperPolicy();
    const next = this.storage.saveWallpaperPolicy({
      ...current,
      permission: granted ? 'granted' : 'revoked',
      autoUpdateDaily: granted ? current.autoUpdateDaily : false,
    });
    await invokeTauri(
      TAURI_COMMANDS.syncDailyPolicy,
      { policy: next },
      this.win,
    );
    return next;
  }

  async revokePermission(): Promise<DailyWallpaperPolicy> {
    await invokeTauri(TAURI_COMMANDS.revokePermission, {}, this.win);
    const current = this.storage.getWallpaperPolicy();
    const next = this.storage.saveWallpaperPolicy({
      ...current,
      permission: 'revoked',
      autoUpdateDaily: false,
    });
    await invokeTauri(
      TAURI_COMMANDS.syncDailyPolicy,
      { policy: next },
      this.win,
    );
    return next;
  }

  async updatePolicy(
    patch: Partial<DailyWallpaperPolicy>,
  ): Promise<DailyWallpaperPolicy> {
    const current = this.storage.getWallpaperPolicy();
    const next = this.storage.saveWallpaperPolicy({
      ...current,
      ...patch,
    });
    await invokeTauri(
      TAURI_COMMANDS.syncDailyPolicy,
      { policy: next },
      this.win,
    );
    return next;
  }

  async applyWallpaper(
    request: WallpaperApplyRequest,
  ): Promise<WallpaperApplyResult> {
    const policy = this.storage.getWallpaperPolicy();
    const validationError = validateWallpaperRequest(
      policy,
      request,
      this.runtime,
    );
    if (validationError) return validationError;

    const targetUrl =
      policy.preferHd && request.hdUrl ? request.hdUrl : request.imageUrl;

    try {
      const response = await invokeTauri<{
        ok?: boolean;
        message?: string;
        savedPath?: string;
      }>(
        TAURI_COMMANDS.apply,
        {
          request: {
            ...request,
            imageUrl: targetUrl,
          },
        },
        this.win,
      );

      if (response?.ok) {
        const appliedAt = new Date().toISOString();
        this.storage.saveWallpaperPolicy({
          ...policy,
          lastAppliedDate: request.date,
          lastAppliedTitle: request.title,
          lastAppliedAt: appliedAt,
          appliedHistory: appendAppliedHistory(policy.appliedHistory, {
            date: request.date,
            title: request.title,
            appliedAt,
          }),
        });
      }

      return {
        ok: Boolean(response?.ok),
        runtime: this.runtime,
        appliedDirectly: Boolean(response?.ok),
        message:
          response?.message ??
          (response?.ok
            ? 'Wallpaper atualizado com sucesso!'
            : 'Não foi possível aplicar o wallpaper.'),
        savedPath: response?.savedPath,
      };
    } catch (error) {
      return {
        ok: false,
        runtime: this.runtime,
        appliedDirectly: false,
        fallbackSuggested: true,
        message:
          error instanceof Error
            ? `Erro no comando Tauri '${TAURI_COMMANDS.apply}': ${error.message}`
            : 'Falha ao invocar comando nativo de wallpaper.',
      };
    }
  }
}

export function createPlatformBridge(
  storage: DailyAstraStorage = defaultStorage,
  win?: WindowWithTauriLike,
): PlatformBridge {
  const runtime = detectRuntime(win);
  if (runtime === 'tauri-desktop') {
    return new TauriWallpaperBridge(storage, win);
  }
  return new WebWallpaperBridge(storage);
}

export async function maybeRunDailyWallpaperAutoSync(
  bridge: PlatformBridge,
  entry: ApodEntry,
): Promise<WallpaperApplyResult | null> {
  if (!bridge.supportsNativeWallpaper) return null;
  const policy = await bridge.getPolicy();
  if (policy.permission !== 'granted' || !policy.autoUpdateDaily) return null;
  const referenceDate = policy.lastSyncedDate ?? policy.lastAppliedDate;
  if (referenceDate && entry.date <= referenceDate) return null;
  if (entry.media_type === 'video' && policy.skipVideos) return null;

  const result = await bridge.applyWallpaper({
    date: entry.date,
    title: entry.title,
    imageUrl: entry.url,
    hdUrl: entry.hdurl,
    fitMode: policy.fitMode,
    mediaType: entry.media_type,
  });

  if (result.ok) {
    await bridge.updatePolicy({ lastSyncedDate: entry.date });
  }

  return result;
}

export async function openExternalUrl(
  url: string,
  win: WindowWithTauriLike = window as unknown as WindowWithTauriLike,
): Promise<boolean> {
  const safeUrl = sanitizeHttpUrl(url);
  if (!safeUrl) return false;

  if (detectRuntime(win) === 'tauri-desktop') {
    await invokeTauri<void>(
      TAURI_COMMANDS.openExternalUrl,
      { url: safeUrl },
      win,
    );
    return true;
  }

  window.open(safeUrl, '_blank', 'noopener,noreferrer');
  return true;
}

export const defaultPlatformBridge = createPlatformBridge();
