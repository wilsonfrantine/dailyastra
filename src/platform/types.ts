export type RuntimeTarget = 'web-pwa' | 'tauri-desktop';

export type WallpaperPermissionState = 'granted' | 'prompt' | 'revoked';

export type WallpaperFitMode = 'blur' | 'fill' | 'fit' | 'stretch' | 'center';

export interface BlurBackdropOptions {
  /** Suavização das bordas em porcentagem (0 a 24). */
  featherPercent: number;
  /** Intensidade do desfoque do plano de fundo (0 a 60). */
  blurAmount: number;
  /** Brilho/opacidade do fundo sobre preto (0 = preto puro, 100 = cor total). */
  backdropBrightness: number;
  /** Zoom da imagem em porcentagem (100 a 200). */
  zoom: number;
  /** Posição horizontal da imagem (-100 = esquerda, 0 = centro, 100 = direita). */
  positionX: number;
  /** Posição vertical da imagem (-100 = topo, 0 = centro, 100 = base). */
  positionY: number;
}

export const DEFAULT_BLUR_BACKDROP_OPTIONS: BlurBackdropOptions = {
  featherPercent: 12,
  blurAmount: 2,
  backdropBrightness: 100,
  zoom: 100,
  positionX: 0,
  positionY: 0,
};

export interface AppliedWallpaperRecord {
  date: string;
  title: string;
  appliedAt: string;
}

export interface DailyWallpaperPolicy {
  permission: WallpaperPermissionState;
  autoUpdateDaily: boolean;
  preferHd: boolean;
  fitMode: WallpaperFitMode;
  skipVideos: boolean;
  lastSyncedDate: string | null;
  lastAppliedDate: string | null;
  lastAppliedTitle: string | null;
  lastAppliedAt: string | null;
  appliedHistory: AppliedWallpaperRecord[];
  blurBackdrop?: BlurBackdropOptions;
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
  lastSyncedDate: null,
  lastAppliedDate: null,
  lastAppliedTitle: null,
  lastAppliedAt: null,
  appliedHistory: [],
};
