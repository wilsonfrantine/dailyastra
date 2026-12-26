export type RuntimeTarget = 'web-pwa' | 'tauri-desktop';

export type WallpaperPermissionState = 'granted' | 'prompt' | 'revoked';

export type WallpaperFitMode = 'fill' | 'fit' | 'stretch' | 'center';

export interface DailyWallpaperPolicy {
  permission: WallpaperPermissionState;
  autoUpdateDaily: boolean;
  preferHd: boolean;
  fitMode: WallpaperFitMode;
  skipVideos: boolean;
  lastAppliedDate: string | null;
  lastAppliedTitle: string | null;
  lastAppliedAt: string | null;
}

export interface WallpaperApplyRequest {
  date: string;
  title: string;
  imageUrl: string;
  hdUrl?: string;
  fitMode: WallpaperFitMode;
  mediaType: 'image' | 'video';
}

export interface WallpaperApplyResult {
  ok: boolean;
  runtime: RuntimeTarget;
  appliedDirectly: boolean;
  message: string;
  savedPath?: string;
  fallbackSuggested?: boolean;
}

export interface PlatformBridge {
  readonly runtime: RuntimeTarget;
  readonly supportsNativeWallpaper: boolean;
  getPolicy(): Promise<DailyWallpaperPolicy>;
  requestPermission(): Promise<DailyWallpaperPolicy>;
  revokePermission(): Promise<DailyWallpaperPolicy>;
  updatePolicy(
    patch: Partial<DailyWallpaperPolicy>,
  ): Promise<DailyWallpaperPolicy>;
  syncFavorites(favoriteDates: string[]): Promise<void>;
  applyWallpaper(request: WallpaperApplyRequest): Promise<WallpaperApplyResult>;
}

export const DEFAULT_WALLPAPER_POLICY: DailyWallpaperPolicy = {
  permission: 'prompt',
  autoUpdateDaily: false,
  preferHd: true,
  fitMode: 'fill',
  skipVideos: true,
  lastAppliedDate: null,
  lastAppliedTitle: null,
  lastAppliedAt: null,
};
