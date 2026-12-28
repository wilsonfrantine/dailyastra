import type { Lightbox } from '../components/lightbox';
import type { PlatformBridge } from '../platform/types';
import type { ApodService } from '../services/apod';
import type { DailyAstraStorage } from '../services/storage';

export interface ViewContext {
  container: HTMLElement;
  apodService: ApodService;
  storage: DailyAstraStorage;
  bridge: PlatformBridge;
  lightbox: Lightbox;
  onStateChange: () => void;
  onActiveDateChange?: (date: string | undefined) => void;
  isStale?: () => boolean;
  onCleanup?: (cleanup: () => void) => void;
}
