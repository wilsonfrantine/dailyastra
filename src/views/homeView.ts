import { icon } from '../components/icons';
import { showToast } from '../components/toast';
import { formatDateForLocale, getLocale, t } from '../i18n';
import { formatRouteHash, navigateTo } from '../router';
import {
  translateApodEntry,
  type TranslatedApodText,
} from '../services/translate';
import { ApodError, type ApodLoadResult } from '../types/apod';
import {
  APOD_MIN_DATE,
  getOfficialApodPageUrl,
  getTodayApodDate,
  shiftApodDate,
} from '../utils/date';
import { downloadApodImage } from '../utils/download';
import {
  escapeHtml,
  isYouTubeOrVimeoEmbedUrl,
  sanitizeHttpUrl,
} from '../utils/html';
import type { ViewContext } from './types';

function renderLoadingSkeleton(container: HTMLElement): void {
  container.innerHTML = `
    <div class="skeleton skeleton-stage"></div>
    <div class="editorial-column">
      <div class="skeleton skeleton-line sm"></div>
      <div class="skeleton skeleton-line lg"></div>
      <div class="skeleton skeleton-line" style="margin-top: 1.5rem;"></div>
      <div class="skeleton skeleton-line"></div>
      <div class="skeleton skeleton-line" style="width: 78%;"></div>
    </div>
  `;
}

function renderErrorState(
  container: HTMLElement,
  error: unknown,
  onRetry: () => void,
): void {
  const msg = t().home;
  const message = error instanceof ApodError ? error.message : msg.errorDefault;
  const officialUrl =
    error instanceof ApodError ? error.officialUrl : getOfficialApodPageUrl();

  container.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">${icon('sparkles', 22)}</div>
      <h2>${escapeHtml(msg.errorTitle)}</h2>
      <p>${escapeHtml(message)}</p>
      <div class="editorial-actions" style="justify-content: center; margin-bottom: 0;">
        <button type="button" class="btn btn-primary" data-action="retry">
          ${escapeHtml(msg.retry)}
        </button>
        <a class="btn" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
          ${icon('external', 15)}
          <span>${escapeHtml(msg.openOnNasa)}</span>
        </a>
      </div>
    </div>
  `;

  container
    .querySelector<HTMLButtonElement>('[data-action="retry"]')
    ?.addEventListener('click', onRetry);
}

function renderStageDock(opts: {
  isFav: boolean;
  canDownload: boolean;
  canExpand: boolean;
}): string {
  const msg = t().home;
  const { isFav, canDownload, canExpand } = opts;
  return `
    <div class="stage-dock" role="toolbar" aria-label="${escapeHtml(msg.imageActions)}">
      <button type="button" class="stage-dock-btn" data-action="wallpaper" title="${escapeHtml(msg.useAsWallpaper)}" aria-label="${escapeHtml(msg.useAsWallpaper)}">
        ${icon('frame', 16)}
      </button>
      <button type="button" class="stage-dock-btn ${isFav ? 'is-active' : ''}" data-action="favorite" title="${escapeHtml(isFav ? msg.removeFavorite : msg.saveFavorite)}" aria-label="${escapeHtml(isFav ? msg.savedFavorite : msg.saveFavorite)}" aria-pressed="${isFav ? 'true' : 'false'}">
        ${icon(isFav ? 'starFilled' : 'star', 16)}
      </button>
      ${
        canDownload
          ? `<button type="button" class="stage-dock-btn" data-action="download" title="${escapeHtml(msg.downloadPhoto)}" aria-label="${escapeHtml(msg.downloadPhoto)}">${icon('download', 16)}</button>`
          : ''
      }
      ${
        canExpand
          ? `<button type="button" class="stage-dock-btn" data-action="open-lightbox" title="${escapeHtml(msg.viewFullscreen)}" aria-label="${escapeHtml(msg.viewFullscreen)}">${icon('expand', 16)}</button>`
          : ''
      }
    </div>
  `;
}

function renderArtworkStage(
  result: ApodLoadResult,
  opts: { isFav: boolean; canDownload: boolean },
): string {
  const msg = t().home;
  const { entry } = result;
  const safeUrl = sanitizeHttpUrl(entry.url);
  const safeThumb = sanitizeHttpUrl(entry.thumbnail_url);

  if (entry.media_type === 'video') {
    if (safeUrl && isYouTubeOrVimeoEmbedUrl(safeUrl)) {
      return `
        <div class="artwork-stage video-stage">
          <iframe
            src="${escapeHtml(safeUrl)}"
            title="${escapeHtml(entry.title)}"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
            loading="lazy"
          ></iframe>
        </div>
      `;
    }
    return `
      <div class="artwork-stage video-stage">
        <div class="video-fallback-box">
          ${
            safeThumb
              ? `<img src="${escapeHtml(safeThumb)}" alt="${escapeHtml(entry.title)}" data-action="open-lightbox" />`
              : ''
          }
          <p class="muted-text" style="margin-bottom: 1rem;">
            ${escapeHtml(msg.videoNotice)}
          </p>
          ${
            safeUrl
              ? `<a class="btn btn-primary" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}<span>${escapeHtml(msg.watchVideo)}</span></a>`
              : ''
          }
        </div>
        ${renderStageDock({
          isFav: opts.isFav,
          canDownload: false,
          canExpand: Boolean(safeThumb),
        })}
      </div>
    `;
  }

  return `
    <div class="artwork-stage">
      ${
        safeUrl
          ? `
            <img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(entry.title)}" data-action="open-lightbox" loading="eager" />
            ${renderStageDock({
              isFav: opts.isFav,
              canDownload: opts.canDownload,
              canExpand: true,
            })}
          `
          : `<div class="empty-state"><p>${escapeHtml(msg.imageUnavailable)}</p></div>`
      }
    </div>
  `;
}

export async function renderHomeView(
  ctx: ViewContext,
  requestedDate?: string,
): Promise<void> {
  const today = getTodayApodDate();
  let renderSeq = 0;

  const renderContent = async (opts?: {
    date?: string;
    forceRefresh?: boolean;
    random?: boolean;
  }) => {
    const seq = ++renderSeq;
    const isCancelled = () => seq !== renderSeq || Boolean(ctx.isStale?.());
    renderLoadingSkeleton(ctx.container);
    let result: ApodLoadResult;
    try {
      result = await ctx.apodService.loadApod(opts);
    } catch (error) {
      if (isCancelled()) return;
      renderErrorState(ctx.container, error, () => {
        void renderContent({ date: opts?.date, forceRefresh: true });
      });
      return;
    }

    if (isCancelled()) return;

    const locale = getLocale();
    const msg = t().home;
    const shouldTranslate = locale === 'pt-BR';
    const { entry } = result;
    if (opts?.random) {
      ctx.onActiveDateChange?.(entry.date);
      const nextHash = formatRouteHash({ name: 'home', date: entry.date });
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    }
    const formattedDate = formatDateForLocale(entry.date, locale);
    const isFav = ctx.storage.isFavorite(entry.date);
    const prevDate = shiftApodDate(entry.date, -1, today);
    const nextDate = shiftApodDate(entry.date, 1, today);
    const officialUrl = getOfficialApodPageUrl(entry.date);
    const downloadUrl = sanitizeHttpUrl(entry.hdurl ?? entry.url);
    const isTodayEntry = entry.date === today;

    const warningNotice = result.warning
      ? `
        <div class="notice warning">
          <span>${escapeHtml(result.warning)}</span>
          <a class="btn btn-sm" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(msg.viewOnNasa)}
          </a>
        </div>
      `
      : '';

    const translateBtnHtml = shouldTranslate
      ? `
        <button type="button" class="btn btn-ghost btn-sm" data-action="translate" hidden>
          ${icon('globe', 15)}
          <span>${escapeHtml(msg.viewOriginal)}</span>
        </button>
      `
      : '';

    ctx.container.innerHTML = `
      ${warningNotice}
      <div class="date-bar">
        <div class="date-stepper">
          <button type="button" class="icon-btn" data-action="prev" aria-label="${escapeHtml(msg.prevDay)}" title="${escapeHtml(msg.prevDay)}" ${prevDate ? '' : 'disabled'}>
            ${icon('chevronLeft', 18)}
          </button>
          <button type="button" class="date-picker-wrap" data-action="open-calendar" title="${escapeHtml(msg.openCalendar)}" aria-label="${escapeHtml(msg.pickDate)}">
            ${icon('calendar', 14)}
            <span>${escapeHtml(formattedDate)}</span>
            <input
              type="date"
              class="date-input-subtle"
              tabindex="-1"
              aria-hidden="true"
              min="${APOD_MIN_DATE}"
              max="${today}"
              value="${escapeHtml(entry.date)}"
              data-action="pick-date"
            />
          </button>
          <button type="button" class="icon-btn" data-action="next" aria-label="${escapeHtml(msg.nextDay)}" title="${escapeHtml(msg.nextDay)}" ${nextDate ? '' : 'disabled'}>
            ${icon('chevronRight', 18)}
          </button>
        </div>
        <div class="date-bar-right">
          <button type="button" class="btn btn-ghost btn-sm" data-action="random">
            ${icon('shuffle', 14)}
            <span>${escapeHtml(msg.surprise)}</span>
          </button>
          ${
            isTodayEntry
              ? ''
              : `<button type="button" class="btn btn-ghost btn-sm" data-action="today">${escapeHtml(msg.today)}</button>`
          }
        </div>
      </div>

      ${renderArtworkStage(result, {
        isFav,
        canDownload: Boolean(downloadUrl && entry.media_type === 'image'),
      })}

      <article class="editorial-column">
        <div class="editorial-head">
          <span class="eyebrow">${escapeHtml(formattedDate)}</span>
          ${translateBtnHtml}
        </div>
        <h1 class="editorial-title">${escapeHtml(entry.title)}</h1>

        <p class="editorial-body" data-role="explanation">${escapeHtml(entry.explanation)}</p>

        <div class="editorial-meta">
          <span>${escapeHtml(entry.copyright ?? msg.publicDomain)}</span>
          <a href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
            <span>${escapeHtml(msg.viewOnNasaPage)}</span>
            ${icon('external', 13)}
          </a>
        </div>
      </article>
    `;

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="prev"]')
      ?.addEventListener('click', () => {
        if (prevDate) navigateTo({ name: 'home', date: prevDate });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="next"]')
      ?.addEventListener('click', () => {
        if (nextDate) navigateTo({ name: 'home', date: nextDate });
      });

    const dateInputEl = ctx.container.querySelector<HTMLInputElement>(
      '[data-action="pick-date"]',
    );

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="open-calendar"]')
      ?.addEventListener('click', () => {
        if (!dateInputEl) return;
        const inputWithPicker = dateInputEl as HTMLInputElement & {
          showPicker?: () => void;
        };
        if (typeof inputWithPicker.showPicker === 'function') {
          try {
            inputWithPicker.showPicker();
            return;
          } catch {
            // Fallback below
          }
        }
        dateInputEl.focus();
        dateInputEl.click();
      });

    dateInputEl?.addEventListener('change', (event) => {
      const picked = (event.currentTarget as HTMLInputElement).value;
      if (picked) navigateTo({ name: 'home', date: picked });
    });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="random"]')
      ?.addEventListener('click', () => {
        void renderContent({ random: true });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="today"]')
      ?.addEventListener('click', () => {
        navigateTo({ name: 'home' });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="wallpaper"]')
      ?.addEventListener('click', () => {
        navigateTo({ name: 'wallpaper', date: entry.date });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="download"]')
      ?.addEventListener('click', async (event) => {
        if (!downloadUrl) return;
        const btn = event.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        try {
          await downloadApodImage(downloadUrl, entry.date);
        } finally {
          btn.disabled = false;
        }
      });

    ctx.container
      .querySelectorAll<HTMLElement>('[data-action="open-lightbox"]')
      .forEach((el) => {
        el.addEventListener('click', () => {
          const previewUrl =
            entry.media_type === 'image'
              ? entry.url
              : entry.thumbnail_url ?? entry.url;
          ctx.lightbox.open({
            title: entry.title,
            date: entry.date,
            imageUrl: previewUrl,
            hdUrl: entry.media_type === 'image' ? entry.hdurl : undefined,
          });
        });
      });

    const setFavoriteBtnState = (btn: HTMLButtonElement, active: boolean) => {
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.setAttribute(
        'aria-label',
        active ? msg.savedFavorite : msg.saveFavorite,
      );
      btn.title = active ? msg.removeFavorite : msg.saveFavorite;
      btn.innerHTML = icon(active ? 'starFilled' : 'star', 16);
    };

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="favorite"]')
      ?.addEventListener('click', (event) => {
        const nowFav = ctx.storage.toggleFavorite(entry);
        const btn = event.currentTarget as HTMLButtonElement;
        setFavoriteBtnState(btn, nowFav);
        void ctx.bridge.syncFavorites(
          ctx.storage.getFavorites().map((item) => item.entry.date),
        );
        ctx.onStateChange();
        showToast(
          nowFav ? msg.favoriteAdded : msg.favoriteRemoved,
          nowFav
            ? { kind: 'success' }
            : {
                kind: 'info',
                action: {
                  label: msg.undo,
                  onClick: () => {
                    ctx.storage.toggleFavorite(entry);
                    setFavoriteBtnState(btn, true);
                    void ctx.bridge.syncFavorites(
                      ctx.storage.getFavorites().map((item) => item.entry.date),
                    );
                    ctx.onStateChange();
                  },
                },
              },
        );
      });

    if (shouldTranslate) {
      let cachedTranslation: TranslatedApodText | null = null;
      let showingTranslation = false;
      let isTranslating = false;
      const titleEl = ctx.container.querySelector<HTMLElement>('.editorial-title');
      const explanationEl = ctx.container.querySelector<HTMLElement>(
        '[data-role="explanation"]',
      );
      const translateBtn = ctx.container.querySelector<HTMLButtonElement>(
        '[data-action="translate"]',
      );

      const updateTranslateToggle = (mode: 'original' | 'translated' | 'loading' | 'retry') => {
        if (!translateBtn) return;
        translateBtn.hidden = false;
        translateBtn.disabled = mode === 'loading';
        if (mode === 'loading') {
          translateBtn.classList.remove('btn-accent');
          translateBtn.innerHTML = `${icon('globe', 15)}<span>${escapeHtml(msg.translating)}</span>`;
        } else if (mode === 'translated') {
          translateBtn.classList.remove('btn-accent');
          translateBtn.innerHTML = `${icon('globe', 15)}<span>${escapeHtml(msg.viewOriginal)}</span>`;
        } else if (mode === 'retry') {
          translateBtn.classList.remove('btn-accent');
          translateBtn.innerHTML = `${icon('globe', 15)}<span>${escapeHtml(msg.translateRetry)}</span>`;
        } else {
          translateBtn.classList.remove('btn-accent');
          translateBtn.innerHTML = `${icon('globe', 15)}<span>${escapeHtml(msg.viewInPortuguese)}</span>`;
        }
      };

      const runTranslation = async (fromUserClick = false) => {
        if (isTranslating || !titleEl || !explanationEl) return;
        if (cachedTranslation) {
          titleEl.textContent = cachedTranslation.title;
          explanationEl.textContent = cachedTranslation.explanation;
          showingTranslation = true;
          updateTranslateToggle('translated');
          return;
        }

        isTranslating = true;
        updateTranslateToggle('loading');
        try {
          const translated = await translateApodEntry(
            entry.date,
            entry.title,
            entry.explanation,
            locale,
          );
          if (isCancelled() || !titleEl.isConnected) return;
          cachedTranslation = translated;
          titleEl.textContent = translated.title;
          explanationEl.textContent = translated.explanation;
          showingTranslation = true;
          updateTranslateToggle('translated');
        } catch {
          if (isCancelled() || !titleEl.isConnected) return;
          showingTranslation = false;
          updateTranslateToggle('retry');
          if (fromUserClick) {
            showToast(msg.translateFailed, 'warning');
          }
        } finally {
          isTranslating = false;
        }
      };

      translateBtn?.addEventListener('click', () => {
        if (isTranslating || !titleEl || !explanationEl) return;
        if (showingTranslation) {
          titleEl.textContent = entry.title;
          explanationEl.textContent = entry.explanation;
          showingTranslation = false;
          updateTranslateToggle('original');
          return;
        }
        void runTranslation(true);
      });

      void runTranslation(false);
    }
  };

  await renderContent({ date: requestedDate });
}
