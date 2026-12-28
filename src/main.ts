import './styles/main.css';
import { Lightbox } from './components/lightbox';
import { renderNavbar } from './components/navbar';
import { showToast } from './components/toast';
import { getLocale, subscribeLocale, t } from './i18n';
import {
  defaultPlatformBridge,
  maybeRunDailyWallpaperAutoSync,
  openExternalUrl,
} from './platform/bridge';
import { parseHashRoute } from './router';
import { defaultApodService } from './services/apod';
import { pwaManager } from './services/pwa';
import { defaultStorage } from './services/storage';
import { sanitizeHttpUrl } from './utils/html';
import { renderFavoritesView } from './views/favoritesView';
import { renderHomeView } from './views/homeView';
import { renderSettingsView } from './views/settingsView';
import { renderWallpaperView } from './views/wallpaperView';

const appRoot = document.querySelector<HTMLElement>('#app');
if (!appRoot) {
  throw new Error('Não foi possível iniciar o aplicativo.');
}

const shell = document.createElement('div');
shell.className = 'app-shell';

const navbarEl = document.createElement('header');
const mainEl = document.createElement('main');
mainEl.className = 'main-content';

const footerEl = document.createElement('footer');
footerEl.className = 'footer';

function syncFooter(): void {
  footerEl.innerHTML = `DailyAstra · ${t().footer.imagesBy} <a href="https://apod.nasa.gov/apod/astropix.html" target="_blank" rel="noopener noreferrer">NASA</a>`;
}

document.documentElement.lang = getLocale();
syncFooter();
subscribeLocale(() => {
  syncFooter();
  void syncNavbar();
});

shell.append(navbarEl, mainEl, footerEl);
appRoot.appendChild(shell);

const lightbox = new Lightbox();
let renderSeq = 0;
let activeDate: string | undefined;
let activeViewCleanup: (() => void) | null = null;

async function syncNavbar(): Promise<void> {
  const route = parseHashRoute(window.location.hash);
  const policy = await defaultPlatformBridge.getPolicy();
  const favoritesCount = defaultStorage.getFavorites().length;
  renderNavbar(navbarEl, {
    route,
    runtime: defaultPlatformBridge.runtime,
    wallpaperPermission: policy.permission,
    favoritesCount,
    activeDate,
  });
}

async function renderCurrentRoute(): Promise<void> {
  const currentSeq = ++renderSeq;
  activeViewCleanup?.();
  activeViewCleanup = null;

  const route = parseHashRoute(window.location.hash);

  if (route.name === 'home') {
    activeDate = route.date;
  } else if (route.name === 'wallpaper' && route.date) {
    activeDate = route.date;
  }

  await syncNavbar();

  if (currentSeq !== renderSeq) return;

  const ctx = {
    container: mainEl,
    apodService: defaultApodService,
    storage: defaultStorage,
    bridge: defaultPlatformBridge,
    lightbox,
    onStateChange: () => {
      void syncNavbar();
    },
    onActiveDateChange: (date: string | undefined) => {
      activeDate = date;
      void syncNavbar();
    },
    isStale: () => currentSeq !== renderSeq,
    onCleanup: (cleanup: () => void) => {
      if (currentSeq === renderSeq) {
        activeViewCleanup = cleanup;
      } else {
        cleanup();
      }
    },
  };

  switch (route.name) {
    case 'home':
      await renderHomeView(ctx, route.date);
      break;
    case 'wallpaper':
      await renderWallpaperView(ctx, route.date ?? activeDate);
      break;
    case 'favorites':
      renderFavoritesView(ctx, route.tab);
      break;
    case 'settings':
      renderSettingsView(ctx);
      break;
  }
}

async function checkDesktopAutoWallpaper(): Promise<void> {
  if (!defaultPlatformBridge.supportsNativeWallpaper) return;
  try {
    const favoriteDates = defaultStorage
      .getFavorites()
      .map((item) => item.entry.date);
    void defaultPlatformBridge.syncFavorites(favoriteDates);

    const result = await defaultApodService.loadApod();
    const syncResult = await maybeRunDailyWallpaperAutoSync(
      defaultPlatformBridge,
      result.entry,
    );
    if (syncResult?.ok) {
      showToast(t().toasts.autoSynced, 'success');
      void syncNavbar();
    }
  } catch {
    // Falha silenciosa ao iniciar
  }
}

pwaManager.init(
  () => showToast(t().toasts.pwaReadyOffline, 'success'),
  () => showToast(t().toasts.pwaUpdateAvailable, 'info'),
);

window.addEventListener('hashchange', () => {
  void renderCurrentRoute();
});

function waitForSplashAnimations(
  splash: HTMLElement,
  prefersReduced: boolean,
): Promise<void> {
  if (prefersReduced) {
    return new Promise((resolve) => {
      window.setTimeout(resolve, 120);
    });
  }

  const fallbackMs = 1000;
  const animations =
    typeof splash.getAnimations === 'function'
      ? splash.getAnimations({ subtree: true })
      : [];

  if (animations.length === 0) {
    return new Promise((resolve) => {
      window.setTimeout(resolve, fallbackMs);
    });
  }

  const animationsFinished = Promise.allSettled(
    animations.map((animation) => animation.finished),
  ).then(() => undefined);

  const safetyTimeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 2000);
  });

  return Promise.race([animationsFinished, safetyTimeout]);
}

function initBootSplash(readyPromise: Promise<void>): void {
  const splash = document.getElementById('appSplash');
  if (!splash) return;

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const maxReadyMs = prefersReduced ? 450 : 1450;
  let dismissed = false;

  const dismiss = (): void => {
    if (dismissed) return;
    dismissed = true;
    splash.classList.add('is-hidden');
    window.setTimeout(() => splash.remove(), 420);
  };

  const animationDone = waitForSplashAnimations(splash, prefersReduced);
  const readyDone = new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, maxReadyMs);
    void readyPromise.finally(() => {
      window.clearTimeout(timer);
      resolve();
    });
  });

  void Promise.all([animationDone, readyDone]).then(() => dismiss());
}

function initNavbarScrollBehavior(headerEl: HTMLElement): void {
  let lastY = window.scrollY;
  let ticking = false;

  const update = (): void => {
    const currentY = window.scrollY;
    const navEl = headerEl.querySelector<HTMLElement>('.navbar');
    if (navEl) {
      if (currentY > 110 && currentY > lastY + 8) {
        navEl.classList.add('nav-quiet');
      } else if (currentY < lastY - 6 || currentY <= 48) {
        navEl.classList.remove('nav-quiet');
      }
    }
    lastY = currentY;
    ticking = false;
  };

  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
}

function initDesktopExternalLinks(): void {
  if (!defaultPlatformBridge.supportsNativeWallpaper) return;

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLAnchorElement>('a[href][target="_blank"]');
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href');
    if (!rawHref) return;
    const safeUrl = sanitizeHttpUrl(rawHref);
    if (!safeUrl) return;

    event.preventDefault();
    void openExternalUrl(safeUrl).catch(() => {
      showToast(t().toasts.openLinkFailed, 'warning');
    });
  });
}

const initialRenderPromise = renderCurrentRoute();
initDesktopExternalLinks();
initNavbarScrollBehavior(navbarEl);
initBootSplash(initialRenderPromise);
void checkDesktopAutoWallpaper();
