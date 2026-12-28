import './styles/main.css';
import { Lightbox } from './components/lightbox';
import { renderNavbar } from './components/navbar';
import { showToast } from './components/toast';
import { getLocale, subscribeLocale, t } from './i18n';
import {
  defaultPlatformBridge,
  maybeRunDailyWallpaperAutoSync,
} from './platform/bridge';
import { parseHashRoute } from './router';
import { defaultApodService } from './services/apod';
import { pwaManager } from './services/pwa';
import { defaultStorage } from './services/storage';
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

async function syncNavbar(): Promise<void> {
  const route = parseHashRoute(window.location.hash);
  const policy = await defaultPlatformBridge.getPolicy();
  const favoritesCount = defaultStorage.getFavorites().length;
  renderNavbar(navbarEl, {
    route,
    runtime: defaultPlatformBridge.runtime,
    wallpaperPermission: policy.permission,
    favoritesCount,
  });
}

async function renderCurrentRoute(): Promise<void> {
  const currentSeq = ++renderSeq;
  const route = parseHashRoute(window.location.hash);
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
  };

  switch (route.name) {
    case 'home':
      await renderHomeView(ctx, route.date);
      break;
    case 'wallpaper':
      await renderWallpaperView(ctx, route.date);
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
      showToast('Papel de parede atualizado com a foto de hoje.', 'success');
      void syncNavbar();
    }
  } catch {
    // Falha silenciosa ao iniciar
  }
}

pwaManager.init(
  () => showToast('Pronto para abrir mesmo sem internet.', 'success'),
  () => showToast('Há uma atualização pronta. Recarregue quando quiser.', 'info'),
);

window.addEventListener('hashchange', () => {
  void renderCurrentRoute();
});

function initBootSplash(readyPromise: Promise<void>): void {
  const splash = document.getElementById('appSplash');
  if (!splash) return;

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const minMs = prefersReduced ? 120 : 720;
  const maxMs = prefersReduced ? 450 : 1450;
  const startedAt = performance.now();
  let dismissed = false;

  const dismiss = (fast = false): void => {
    if (dismissed) return;
    dismissed = true;
    if (fast) splash.classList.add('is-fast-exit');
    splash.classList.add('is-hidden');
    window.setTimeout(() => splash.remove(), fast ? 180 : 420);
  };

  splash.addEventListener('click', () => dismiss(true), { once: true });
  window.setTimeout(() => dismiss(false), maxMs);

  void readyPromise.finally(() => {
    const elapsed = performance.now() - startedAt;
    const remaining = Math.max(0, minMs - elapsed);
    window.setTimeout(() => dismiss(false), remaining);
  });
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

const initialRenderPromise = renderCurrentRoute();
initNavbarScrollBehavior(navbarEl);
initBootSplash(initialRenderPromise);
void checkDesktopAutoWallpaper();
