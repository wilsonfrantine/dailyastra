import { describe, expect, it, vi } from 'vitest';
import { DailyAstraStorage } from '../services/storage';
import {
  TAURI_COMMANDS,
  TauriWallpaperBridge,
  WebWallpaperBridge,
  detectRuntime,
  maybeRunDailyWallpaperAutoSync,
  openExternalUrl,
  type WindowWithTauriLike,
} from './bridge';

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

describe('platform bridge & wallpaper policy', () => {
  it('detects web-pwa vs tauri-desktop runtime', () => {
    expect(detectRuntime({})).toBe('web-pwa');
    expect(detectRuntime({ __TAURI_INTERNALS__: {} })).toBe('tauri-desktop');
    expect(detectRuntime({ __TAURI__: {} })).toBe('tauri-desktop');
  });

  it('WebWallpaperBridge enforces permission and suggests fallback', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const bridge = new WebWallpaperBridge(storage);

    const blocked = await bridge.applyWallpaper({
      date: '2026-12-26',
      title: 'Test',
      imageUrl: 'https://apod.nasa.gov/apod/image/test.jpg',
      fitMode: 'fill',
      mediaType: 'image',
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.fallbackSuggested).toBeUndefined();

    const grantedPolicy = await bridge.requestPermission();
    expect(grantedPolicy.permission).toBe('granted');

    const fallbackRes = await bridge.applyWallpaper({
      date: '2026-12-26',
      title: 'Test',
      imageUrl: 'https://apod.nasa.gov/apod/image/test.jpg',
      fitMode: 'fill',
      mediaType: 'image',
    });
    expect(fallbackRes.ok).toBe(false);
    expect(fallbackRes.appliedDirectly).toBe(false);
    expect(fallbackRes.fallbackSuggested).toBe(true);

    const afterRevoke = await bridge.revokePermission();
    expect(afterRevoke.permission).toBe('revoked');
    expect(afterRevoke.autoUpdateDaily).toBe(false);
  });

  it('TauriWallpaperBridge invokes expected IPC commands and records lastApplied', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === TAURI_COMMANDS.requestPermission) return true;
      if (cmd === TAURI_COMMANDS.apply) {
        return {
          ok: true,
          message: 'Applied natively',
          savedPath: 'C:\\Users\\test\\AppData\\Local\\DailyAstra\\wallpapers\\apod-2026-12-26.jpg',
        };
      }
      return undefined;
    });

    const mockWin: WindowWithTauriLike = {
      __TAURI_INTERNALS__: {
        invoke: invoke as <T>(
          cmd: string,
          args?: Record<string, unknown>,
        ) => Promise<T>,
      },
    };

    const bridge = new TauriWallpaperBridge(storage, mockWin);
    await bridge.requestPermission();
    await bridge.updatePolicy({ autoUpdateDaily: true, fitMode: 'fit' });

    const syncResult = await maybeRunDailyWallpaperAutoSync(bridge, {
      date: '2026-12-26',
      title: 'Nebula',
      explanation: 'desc',
      url: 'https://apod.nasa.gov/apod/image/low.jpg',
      hdurl: 'https://apod.nasa.gov/apod/image/high.jpg',
      media_type: 'image',
    });

    expect(syncResult?.ok).toBe(true);
    expect(syncResult?.appliedDirectly).toBe(true);
    expect(invoke).toHaveBeenCalledWith(TAURI_COMMANDS.requestPermission, {});
    expect(invoke).toHaveBeenCalledWith(
      TAURI_COMMANDS.apply,
      expect.objectContaining({
        request: expect.objectContaining({
          imageUrl: 'https://apod.nasa.gov/apod/image/high.jpg',
          fitMode: 'fit',
        }),
      }),
    );

    const policy = await bridge.getPolicy();
    expect(policy.lastAppliedDate).toBe('2026-12-26');
    expect(policy.lastAppliedTitle).toBe('Nebula');
    expect(policy.lastSyncedDate).toBe('2026-12-26');
    expect(policy.appliedHistory).toHaveLength(1);
    expect(policy.appliedHistory[0]?.date).toBe('2026-12-26');
  });

  it('prevents auto-sync from overwriting a manually regressed wallpaper on the same day', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === TAURI_COMMANDS.requestPermission) return true;
      if (cmd === TAURI_COMMANDS.apply) {
        return { ok: true, message: 'Applied natively' };
      }
      return undefined;
    });

    const mockWin: WindowWithTauriLike = {
      __TAURI_INTERNALS__: {
        invoke: invoke as <T>(
          cmd: string,
          args?: Record<string, unknown>,
        ) => Promise<T>,
      },
    };

    const bridge = new TauriWallpaperBridge(storage, mockWin);
    await bridge.requestPermission();
    await bridge.updatePolicy({
      autoUpdateDaily: true,
      lastSyncedDate: '2026-12-28',
      lastAppliedDate: '2026-12-20',
      lastAppliedTitle: 'Older Photo',
    });

    // Mesmo dia já sincronizado não deve sobrescrever a escolha manual anterior.
    const skippedSameDay = await maybeRunDailyWallpaperAutoSync(bridge, {
      date: '2026-12-28',
      title: 'Today Photo',
      explanation: 'desc',
      url: 'https://apod.nasa.gov/apod/image/today.jpg',
      media_type: 'image',
    });
    expect(skippedSameDay).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith(TAURI_COMMANDS.apply, expect.anything());

    // Quando sai uma foto nova (dia seguinte), a sincronização volta a acontecer.
    const appliedNextDay = await maybeRunDailyWallpaperAutoSync(bridge, {
      date: '2026-12-29',
      title: 'Tomorrow Photo',
      explanation: 'desc',
      url: 'https://apod.nasa.gov/apod/image/tomorrow.jpg',
      media_type: 'image',
    });
    expect(appliedNextDay?.ok).toBe(true);
    const updated = await bridge.getPolicy();
    expect(updated.lastSyncedDate).toBe('2026-12-29');
    expect(updated.lastAppliedDate).toBe('2026-12-29');
  });

  it('caps appliedHistory at 10 unique records with most recent first', () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const history = Array.from({ length: 12 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0');
      return {
        date: `2026-12-${day}`,
        title: `Photo ${day}`,
        appliedAt: `2026-12-${day}T10:00:00Z`,
      };
    }).reverse();
    history.splice(4, 0, {
      date: '2026-12-12',
      title: 'Duplicate Older',
      appliedAt: '2026-12-12T08:00:00Z',
    });

    const saved = storage.saveWallpaperPolicy({
      permission: 'granted',
      autoUpdateDaily: false,
      preferHd: true,
      fitMode: 'fill',
      skipVideos: true,
      lastSyncedDate: null,
      lastAppliedDate: '2026-12-12',
      lastAppliedTitle: 'Photo 12',
      lastAppliedAt: '2026-12-12T10:00:00Z',
      appliedHistory: history,
    });

    expect(saved.appliedHistory).toHaveLength(10);
    expect(saved.appliedHistory[0]?.date).toBe('2026-12-12');
    expect(saved.appliedHistory[0]?.title).toBe('Photo 12');
    expect(saved.appliedHistory[9]?.date).toBe('2026-12-03');
  });

  it('TauriWallpaperBridge hydrates native policy and syncs favorites', async () => {
    const storage = new DailyAstraStorage(createMemoryStorage());
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === TAURI_COMMANDS.getPolicy) {
        return {
          permission: 'granted',
          autoUpdateDaily: true,
          preferHd: true,
          fitMode: 'center',
          skipVideos: true,
          lastAppliedDate: '2026-12-25',
          lastAppliedTitle: 'Christmas Nebula',
          lastAppliedAt: '2026-12-25T12:00:00Z',
        };
      }
      return undefined;
    });

    const mockWin: WindowWithTauriLike = {
      __TAURI_INTERNALS__: {
        invoke: invoke as <T>(
          cmd: string,
          args?: Record<string, unknown>,
        ) => Promise<T>,
      },
    };

    const bridge = new TauriWallpaperBridge(storage, mockWin);
    const syncedPolicy = await bridge.getPolicy();

    expect(invoke).toHaveBeenCalledWith(TAURI_COMMANDS.getPolicy, {});
    expect(syncedPolicy.permission).toBe('granted');
    expect(syncedPolicy.fitMode).toBe('center');
    expect(syncedPolicy.lastAppliedDate).toBe('2026-12-25');
    expect(syncedPolicy.lastAppliedTitle).toBe('Christmas Nebula');

    await bridge.syncFavorites(['2026-12-20', '2026-12-25']);
    expect(invoke).toHaveBeenCalledWith(TAURI_COMMANDS.syncFavorites, {
      favoriteDates: ['2026-12-20', '2026-12-25'],
    });
  });

  it('openExternalUrl invokes native command in Tauri and rejects unsafe schemes', async () => {
    const invoke = vi.fn(async () => undefined);
    const mockWin: WindowWithTauriLike = {
      __TAURI_INTERNALS__: {
        invoke: invoke as <T>(
          cmd: string,
          args?: Record<string, unknown>,
        ) => Promise<T>,
      },
    };

    const unsafe = await openExternalUrl('javascript:alert(1)', mockWin);
    expect(unsafe).toBe(false);
    expect(invoke).not.toHaveBeenCalled();

    const ok = await openExternalUrl(
      'https://github.com/wilsonfrantine/dailyastra/releases/latest',
      mockWin,
    );
    expect(ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith(TAURI_COMMANDS.openExternalUrl, {
      url: 'https://github.com/wilsonfrantine/dailyastra/releases/latest',
    });
  });
});
