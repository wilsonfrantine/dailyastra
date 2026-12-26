import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type InstallStateListener = (canInstall: boolean, isStandalone: boolean) => void;

class PwaManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private listeners = new Set<InstallStateListener>();
  private initialized = false;

  init(onOfflineReady?: () => void, onNeedRefresh?: () => void): void {
    if (this.initialized) return;
    this.initialized = true;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.notify();
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.notify();
    });

    try {
      registerSW({
        immediate: true,
        onOfflineReady: () => {
          onOfflineReady?.();
        },
        onNeedRefresh: () => {
          onNeedRefresh?.();
        },
      });
    } catch {
      // Service worker registration skipped in unsupported environments
    }
  }

  isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    const displayStandalone = window.matchMedia?.(
      '(display-mode: standalone)',
    ).matches;
    const iosStandalone = Boolean(
      (navigator as Navigator & { standalone?: boolean }).standalone,
    );
    return displayStandalone || iosStandalone;
  }

  canInstall(): boolean {
    return this.deferredPrompt !== null && !this.isStandalone();
  }

  subscribe(listener: InstallStateListener): () => void {
    this.listeners.add(listener);
    listener(this.canInstall(), this.isStandalone());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const canInstall = this.canInstall();
    const standalone = this.isStandalone();
    this.listeners.forEach((listener) => listener(canInstall, standalone));
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredPrompt) return 'unavailable';
    await this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    this.notify();
    return outcome;
  }
}

export const pwaManager = new PwaManager();
