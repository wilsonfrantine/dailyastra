import { icon } from '../components/icons';
import { openWindowsAppModal } from '../components/modal';
import { showToast } from '../components/toast';
import { formatDateForLocale, getLocale, t } from '../i18n';
import {
  DEFAULT_BLUR_BACKDROP_OPTIONS,
  type BlurBackdropOptions,
  type DailyWallpaperPolicy,
  type WallpaperFitMode,
} from '../platform/types';
import { formatRouteHash, navigateTo } from '../router';
import { appendAppliedHistory } from '../services/storage';
import type { ApodEntry } from '../types/apod';
import {
  downloadApodImage,
  downloadBlurredBackdropWallpaper,
} from '../utils/download';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import type { ViewContext } from './types';

const FIT_MODES: Array<{
  value: WallpaperFitMode;
  cssObjectFit: string;
}> = [
  { value: 'blur', cssObjectFit: 'contain' },
  { value: 'fill', cssObjectFit: 'cover' },
  { value: 'fit', cssObjectFit: 'contain' },
  { value: 'stretch', cssObjectFit: 'fill' },
  { value: 'center', cssObjectFit: 'none' },
];

function isBlurCustomized(opts: BlurBackdropOptions): boolean {
  return (
    opts.featherPercent !== DEFAULT_BLUR_BACKDROP_OPTIONS.featherPercent ||
    opts.blurAmount !== DEFAULT_BLUR_BACKDROP_OPTIONS.blurAmount ||
    opts.backdropBrightness !==
      DEFAULT_BLUR_BACKDROP_OPTIONS.backdropBrightness ||
    opts.zoom !== DEFAULT_BLUR_BACKDROP_OPTIONS.zoom ||
    opts.positionX !== DEFAULT_BLUR_BACKDROP_OPTIONS.positionX ||
    opts.positionY !== DEFAULT_BLUR_BACKDROP_OPTIONS.positionY
  );
}

export async function renderWallpaperView(
  ctx: ViewContext,
  requestedDate?: string,
): Promise<void> {
  ctx.container.innerHTML = `
    <div class="wallpaper-studio">
      <div class="wallpaper-topbar">
        <div class="skeleton skeleton-line sm" style="margin: 0; width: 120px;"></div>
        <div class="skeleton skeleton-line sm" style="margin: 0; width: 180px;"></div>
      </div>
      <div class="skeleton wallpaper-skeleton-stage"></div>
    </div>
  `;

  let selectedEntry: ApodEntry;
  try {
    const result = await ctx.apodService.loadApod({ date: requestedDate });
    if (ctx.isStale?.()) return;
    selectedEntry = result.entry;
  } catch (error) {
    if (ctx.isStale?.()) return;
    const msg = t().wallpaper;
    const errText =
      error instanceof Error ? error.message : msg.errorDefault;
    ctx.container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${icon('frame', 22)}</div>
        <h2>${escapeHtml(msg.errorTitle)}</h2>
        <p>${escapeHtml(errText)}</p>
        <a class="btn btn-primary" href="#/">${escapeHtml(msg.backToExplore)}</a>
      </div>
    `;
    return;
  }

  let policy: DailyWallpaperPolicy = await ctx.bridge.getPolicy();
  if (ctx.isStale?.()) return;
  let presetMenuOpen = false;
  let blurPanelOpen = false;
  let moreOptionsOpen = false;
  let permissionHighlighted = false;
  const fetchedRecentDates = new Set<string>();

  const candidateImages = [
    ...ctx.storage.getFavorites().map((f) => f.entry),
    ...ctx.storage.listCachedApods(),
  ].filter(
    (entry, idx, arr) =>
      entry.media_type === 'image' &&
      arr.findIndex((item) => item.date === entry.date) === idx,
  );

  const resolveEntryForDate = (date: string): ApodEntry | null => {
    const cached = ctx.storage.getCachedApod(date);
    if (cached) return cached;
    const fav = ctx.storage
      .getFavorites()
      .find((item) => item.entry.date === date);
    return fav?.entry ?? null;
  };

  const render = (): void => {
    const locale = getLocale();
    const msg = t().wallpaper;
    const isNative = ctx.bridge.supportsNativeWallpaper;
    const formattedDate = formatDateForLocale(selectedEntry.date, locale);
    const activeBadgeLabel = isNative
      ? msg.currentNativeBadge
      : msg.currentWebBadge;
    const activeBadgeIcon = isNative ? 'check' : 'download';
    const isSelectedActive = policy.lastAppliedDate === selectedEntry.date;

    const activeFit =
      FIT_MODES.find((opt) => opt.value === policy.fitMode) ?? FIT_MODES[0];

    const rawTargetUrl =
      selectedEntry.media_type === 'image'
        ? policy.preferHd && selectedEntry.hdurl
          ? selectedEntry.hdurl
          : selectedEntry.url
        : selectedEntry.thumbnail_url ?? '';
    const safeTargetUrl = sanitizeHttpUrl(rawTargetUrl);
    const previewUrl =
      selectedEntry.media_type === 'image'
        ? sanitizeHttpUrl(selectedEntry.url) ?? safeTargetUrl
        : sanitizeHttpUrl(selectedEntry.thumbnail_url);

    const blurOptions: BlurBackdropOptions = {
      ...DEFAULT_BLUR_BACKDROP_OPTIONS,
      ...(policy.blurBackdrop ?? {}),
    };
    const blurCustomized = isBlurCustomized(blurOptions);

    const videoNotice =
      selectedEntry.media_type === 'video'
        ? `
          <div class="notice warning">
            <div>
              <strong>${escapeHtml(msg.videoNoticeTitle(formattedDate))}</strong>
              <div>${escapeHtml(msg.videoNoticeBody)}</div>
            </div>
            ${
              candidateImages.length > 0
                ? `
                  <select class="select-subtle" data-action="pick-alt-image" aria-label="${escapeHtml(msg.pickAltImageAriaLabel)}">
                    <option value="">${escapeHtml(msg.pickAltImagePlaceholder)}</option>
                    ${candidateImages
                      .slice(0, 20)
                      .map(
                        (item) =>
                          `<option value="${escapeHtml(item.date)}">${escapeHtml(item.date)} — ${escapeHtml(item.title.slice(0, 44))}</option>`,
                      )
                      .join('')}
                  </select>
                `
                : ''
            }
          </div>
        `
        : '';

    const editBtnHtml =
      policy.fitMode === 'blur'
        ? `
          <button
            type="button"
            class="btn wallpaper-toolbar-btn wallpaper-edit-btn ${blurPanelOpen ? 'is-open' : ''} ${blurCustomized ? 'is-customized' : ''}"
            data-action="toggle-blur-panel"
            aria-expanded="${blurPanelOpen ? 'true' : 'false'}"
            aria-controls="wallpaper-blur-panel"
          >
            ${icon('sliders', 14)}
            <span>${escapeHtml(msg.adjustBackdrop)}</span>
            ${blurCustomized ? '<span class="wallpaper-action-dot" aria-hidden="true"></span>' : ''}
            ${icon('chevronDown', 13, 'disclosure-chevron')}
          </button>
        `
        : '';

    const rightActionsHtml = isNative
      ? `
        <button
          type="button"
          class="btn btn-primary wallpaper-toolbar-btn"
          data-action="apply"
          ${safeTargetUrl && selectedEntry.media_type === 'image' ? '' : 'disabled'}
        >
          ${icon('monitor', 14)}
          <span>${escapeHtml(msg.applyNow)}</span>
        </button>
      `
      : `
        <button
          type="button"
          class="btn btn-accent wallpaper-toolbar-btn wallpaper-win-btn"
          data-action="open-windows-modal"
          title="${escapeHtml(msg.windowsAppBtn)} (Windows)"
        >
          <span>${escapeHtml(msg.windowsAppBtn)}</span>
          ${icon('windows', 13)}
        </button>
        ${
          safeTargetUrl
            ? `
              <button
                type="button"
                class="icon-btn wallpaper-icon-btn wallpaper-download-icon-btn"
                data-action="download"
                title="${escapeHtml(msg.downloadImage)}"
                aria-label="${escapeHtml(msg.downloadImage)}"
              >
                ${icon('download', 15)}
              </button>
            `
            : ''
        }
        <button
          type="button"
          class="icon-btn wallpaper-icon-btn"
          data-action="copy-url"
          title="${escapeHtml(msg.copyLink)}"
          aria-label="${escapeHtml(msg.copyLink)}"
          ${safeTargetUrl ? '' : 'disabled'}
        >
          ${icon('copy', 15)}
        </button>
      `;

    const webTipHtml =
      !isNative && safeTargetUrl
        ? `
          <p class="wallpaper-tip">
            ${escapeHtml(msg.webHowToPrefix)}<strong>${escapeHtml(msg.webHowToBold1)}</strong>${escapeHtml(msg.webHowToMiddle)}<strong>${escapeHtml(msg.webHowToBold2)}</strong>.
          </p>
        `
        : '';

    const blurControlsHtml =
      policy.fitMode === 'blur'
        ? `
          <section
            id="wallpaper-blur-panel"
            class="wallpaper-panel blur-controls"
            ${blurPanelOpen ? '' : 'hidden'}
            aria-label="${escapeHtml(msg.adjustBackdrop)}"
          >
            <div class="blur-panel-header">
              <span class="wallpaper-panel-label">
                ${icon('sliders', 15)}
                <span>${escapeHtml(msg.adjustBackdrop)}</span>
              </span>
              <span class="wallpaper-panel-status ${blurCustomized ? 'is-accent' : ''}" data-blur-status>
                ${escapeHtml(blurCustomized ? msg.customizedLabel : msg.optionalLabel)}
              </span>
            </div>
            <div class="blur-slider-grid">
              <label class="blur-slider-row">
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.featherLabel)}</span>
                  <span data-blur-val="featherPercent">${blurOptions.featherPercent}%</span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="24"
                  step="1"
                  value="${blurOptions.featherPercent}"
                  data-blur-slider="featherPercent"
                />
              </label>

              <label class="blur-slider-row">
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.blurLabel)}</span>
                  <span data-blur-val="blurAmount">${blurOptions.blurAmount}</span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="60"
                  step="1"
                  value="${blurOptions.blurAmount}"
                  data-blur-slider="blurAmount"
                />
              </label>

              <label class="blur-slider-row">
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.brightnessLabel)}</span>
                  <span data-blur-val="backdropBrightness">${blurOptions.backdropBrightness}%</span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value="${blurOptions.backdropBrightness}"
                  data-blur-slider="backdropBrightness"
                />
              </label>

              <label class="blur-slider-row">
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.zoomLabel)}</span>
                  <span data-blur-val="zoom">${blurOptions.zoom}%</span>
                </span>
                <input
                  type="range"
                  min="100"
                  max="200"
                  step="5"
                  value="${blurOptions.zoom}"
                  data-blur-slider="zoom"
                />
              </label>

              <label class="blur-slider-row" data-position-x-row>
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.positionXLabel)}</span>
                  <span data-blur-val="positionX">${blurOptions.positionX === 0 ? escapeHtml(msg.centerValue) : `${blurOptions.positionX > 0 ? '+' : ''}${blurOptions.positionX}%`}</span>
                </span>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="5"
                  value="${blurOptions.positionX}"
                  data-blur-slider="positionX"
                />
              </label>

              <label class="blur-slider-row" data-position-y-row>
                <span class="blur-slider-head">
                  <span>${escapeHtml(msg.positionYLabel)}</span>
                  <span data-blur-val="positionY">${blurOptions.positionY === 0 ? escapeHtml(msg.centerValue) : `${blurOptions.positionY > 0 ? '+' : ''}${blurOptions.positionY}%`}</span>
                </span>
                <input
                  type="range"
                  min="-100"
                  max="100"
                  step="5"
                  value="${blurOptions.positionY}"
                  data-blur-slider="positionY"
                />
              </label>
            </div>
            <div class="blur-controls-footer">
              <button type="button" class="btn btn-ghost btn-sm" data-action="reset-blur">
                ${escapeHtml(msg.resetDefaults)}
              </button>
            </div>
          </section>
        `
        : '';

    const automationHtml = isNative
      ? `
        <section class="wallpaper-panel wallpaper-auto-card">
          <div class="toggle-row">
            <label for="opt-auto">
              <span class="toggle-label">${escapeHtml(msg.autoDailyTitle)}</span>
              <span class="toggle-hint">${escapeHtml(msg.autoDailyHint)}</span>
            </label>
            <input
              id="opt-auto"
              type="checkbox"
              class="switch"
              ${policy.permission === 'granted' && policy.autoUpdateDaily ? 'checked' : ''}
              data-action="toggle-auto"
            />
          </div>

          <details class="wallpaper-subpanel" ${moreOptionsOpen ? 'open' : ''}>
            <summary>
              <span>${escapeHtml(msg.moreOptions)}</span>
              ${icon('chevronDown', 14, 'disclosure-chevron')}
            </summary>
            <div class="toggle-list">
              <div class="toggle-row">
                <label for="opt-skip-video">
                  <span class="toggle-label">${escapeHtml(msg.skipVideosLabel)}</span>
                  <span class="toggle-hint">${escapeHtml(msg.skipVideosHint)}</span>
                </label>
                <input
                  id="opt-skip-video"
                  type="checkbox"
                  class="switch"
                  ${policy.skipVideos ? 'checked' : ''}
                  data-action="toggle-skip-videos"
                />
              </div>

              <div class="toggle-row ${permissionHighlighted ? 'is-highlighted' : ''}" data-permission-row>
                <label for="opt-permission">
                  <span class="toggle-label">${escapeHtml(msg.permissionLabel)}</span>
                  <span class="toggle-hint">${escapeHtml(msg.permissionHint)}</span>
                </label>
                <input
                  id="opt-permission"
                  type="checkbox"
                  class="switch"
                  ${policy.permission === 'granted' ? 'checked' : ''}
                  data-action="toggle-permission"
                />
              </div>
            </div>
          </details>
        </section>
      `
      : '';

    const recentHistory =
      policy.appliedHistory && policy.appliedHistory.length > 0
        ? policy.appliedHistory
        : policy.lastAppliedDate
          ? [
              {
                date: policy.lastAppliedDate,
                title:
                  policy.lastAppliedTitle ??
                  formatDateForLocale(policy.lastAppliedDate, locale),
                appliedAt: policy.lastAppliedAt ?? '',
              },
            ]
          : [];
    const recentStripHtml =
      recentHistory.length > 0
        ? `
          <section class="recent-strip" aria-label="${escapeHtml(msg.recentAriaLabel)}">
            <div class="recent-strip-header">
              <span class="recent-strip-label">${escapeHtml(isNative ? msg.recentNativeLabel : msg.recentWebLabel)}</span>
              <a class="recent-strip-link" href="#/favorites?tab=recent">${escapeHtml(msg.viewAllLink)}</a>
            </div>
            <div class="recent-strip-scroll">
              ${recentHistory
                .map((item) => {
                  const entry = resolveEntryForDate(item.date);
                  const thumb = entry
                    ? sanitizeHttpUrl(
                        entry.media_type === 'image'
                          ? entry.url
                          : entry.thumbnail_url,
                      )
                    : null;
                  const isActive = policy.lastAppliedDate === item.date;
                  const isSelected = selectedEntry.date === item.date;
                  const title = entry?.title ?? item.title;
                  return `
                    <article class="recent-thumb-card ${isActive ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''}" data-recent-date="${escapeHtml(item.date)}">
                      <button
                        type="button"
                        class="recent-thumb-btn"
                        data-action="recent-select"
                        data-date="${escapeHtml(item.date)}"
                        title="${escapeHtml(title)}"
                      >
                        <div class="recent-thumb-media">
                          ${
                            thumb
                              ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(title)}" loading="lazy" />`
                              : `<div class="recent-thumb-placeholder">${icon('monitor', 16)}</div>`
                          }
                          ${isActive ? `<span class="recent-thumb-badge" title="${escapeHtml(activeBadgeLabel)}">${icon(activeBadgeIcon, 11)}<span>${escapeHtml(activeBadgeLabel)}</span></span>` : ''}
                        </div>
                        <span class="recent-thumb-title">${escapeHtml(title)}</span>
                        <span class="recent-thumb-date">${escapeHtml(formatDateForLocale(item.date, locale))}</span>
                      </button>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
        : '';

    ctx.container.innerHTML = `
      <div class="wallpaper-studio">
        <div class="wallpaper-topbar">
          <a class="btn btn-ghost btn-sm wallpaper-back" href="#/date/${escapeHtml(selectedEntry.date)}">
            ${icon('chevronLeft', 16)}
            <span>${escapeHtml(msg.backToPhoto)}</span>
          </a>
          <div class="wallpaper-context">
            <span class="wallpaper-context-title">${escapeHtml(selectedEntry.title)}</span>
            <span class="wallpaper-context-sep" aria-hidden="true">·</span>
            <span class="wallpaper-context-date">${escapeHtml(formattedDate)}</span>
            ${
              isSelectedActive
                ? `<span class="wallpaper-status-chip" title="${escapeHtml(activeBadgeLabel)}">${icon(activeBadgeIcon, 12)}<span>${escapeHtml(activeBadgeLabel)}</span></span>`
                : ''
            }
          </div>
        </div>

        ${videoNotice}

        <section class="wallpaper-stage" aria-label="${escapeHtml(msg.previewAriaLabel)}">
          <div class="monitor-screen">
            ${
              previewUrl
                ? policy.fitMode === 'blur'
                  ? `<img class="monitor-blur-bg" src="${escapeHtml(previewUrl)}" alt="" aria-hidden="true" /><img class="monitor-blur-fg" src="${escapeHtml(previewUrl)}" alt="${escapeHtml(selectedEntry.title)}" />`
                  : `<img src="${escapeHtml(previewUrl)}" alt="${escapeHtml(selectedEntry.title)}" style="object-fit: ${activeFit.cssObjectFit};" />`
                : `<div class="empty-state"><p>${escapeHtml(msg.noPreviewImage)}</p></div>`
            }
            <div class="monitor-taskbar" aria-hidden="true">
              <span class="taskbar-dot accent"></span>
              <span class="taskbar-dot"></span>
              <span class="taskbar-dot"></span>
              <span class="taskbar-dot"></span>
            </div>
          </div>
        </section>

        <div class="wallpaper-fit-bar">
          <div class="wallpaper-fit-left">
            <div class="fit-dropdown">
              <button
                type="button"
                class="btn wallpaper-toolbar-btn fit-trigger ${presetMenuOpen ? 'is-open' : ''}"
                data-action="toggle-preset-menu"
                aria-haspopup="menu"
                aria-expanded="${presetMenuOpen ? 'true' : 'false'}"
                aria-controls="wallpaper-preset-menu"
              >
                <span>${escapeHtml(msg.fitModes.blur)}</span>
                ${
                  policy.fitMode !== 'blur'
                    ? `<span class="fit-trigger-active">${escapeHtml(msg.fitModes[policy.fitMode])}</span>`
                    : ''
                }
                ${icon('chevronDown', 13, 'disclosure-chevron')}
              </button>
              <div
                id="wallpaper-preset-menu"
                class="fit-preset-menu"
                role="menu"
                aria-label="${escapeHtml(msg.fitGroupAriaLabel)}"
                ${presetMenuOpen ? '' : 'hidden'}
              >
                ${FIT_MODES.map(
                  (opt) => `
                    <button
                      type="button"
                      class="fit-preset-option ${policy.fitMode === opt.value ? 'active' : ''}"
                      role="menuitemradio"
                      aria-checked="${policy.fitMode === opt.value ? 'true' : 'false'}"
                      data-action="fit-mode"
                      data-mode="${opt.value}"
                    >
                      <span>${escapeHtml(msg.fitModes[opt.value])}</span>
                      ${policy.fitMode === opt.value ? icon('check', 14, 'fit-preset-check') : ''}
                    </button>
                  `,
                ).join('')}
              </div>
            </div>
            ${editBtnHtml}
          </div>

          <div class="wallpaper-fit-actions">
            ${rightActionsHtml}
          </div>
        </div>

        <div id="aspect-hint" class="wallpaper-whisper" hidden></div>
        ${webTipHtml}

        ${
          blurControlsHtml || automationHtml
            ? `<div class="wallpaper-panels">${blurControlsHtml}${automationHtml}</div>`
            : ''
        }

        ${recentStripHtml}
      </div>
    `;

    const previewBgImg = ctx.container.querySelector<HTMLImageElement>(
      '.monitor-screen img.monitor-blur-bg',
    );
    const previewImg = ctx.container.querySelector<HTMLImageElement>(
      '.monitor-screen img.monitor-blur-fg, .monitor-screen img:not(.monitor-blur-bg)',
    );
    const aspectHintEl = ctx.container.querySelector<HTMLElement>('#aspect-hint');
    const positionXRowEl =
      ctx.container.querySelector<HTMLElement>('[data-position-x-row]');
    const positionYRowEl =
      ctx.container.querySelector<HTMLElement>('[data-position-y-row]');
    const blurStatusEl =
      ctx.container.querySelector<HTMLElement>('[data-blur-status]');

    const presetMenuEl = ctx.container.querySelector<HTMLElement>(
      '#wallpaper-preset-menu',
    );
    const togglePresetBtn = ctx.container.querySelector<HTMLButtonElement>(
      '[data-action="toggle-preset-menu"]',
    );
    togglePresetBtn?.addEventListener('click', (event) => {
      event.stopPropagation();
      presetMenuOpen = !presetMenuOpen;
      togglePresetBtn.classList.toggle('is-open', presetMenuOpen);
      togglePresetBtn.setAttribute(
        'aria-expanded',
        presetMenuOpen ? 'true' : 'false',
      );
      if (presetMenuEl) {
        presetMenuEl.hidden = !presetMenuOpen;
      }
    });

    const blurPanelEl = ctx.container.querySelector<HTMLElement>(
      '#wallpaper-blur-panel',
    );
    const toggleBlurBtn = ctx.container.querySelector<HTMLButtonElement>(
      '[data-action="toggle-blur-panel"]',
    );
    toggleBlurBtn?.addEventListener('click', () => {
      blurPanelOpen = !blurPanelOpen;
      toggleBlurBtn.classList.toggle('is-open', blurPanelOpen);
      toggleBlurBtn.setAttribute(
        'aria-expanded',
        blurPanelOpen ? 'true' : 'false',
      );
      if (blurPanelEl) {
        blurPanelEl.hidden = !blurPanelOpen;
      }
    });

    const moreOptionsEl = ctx.container.querySelector<HTMLDetailsElement>(
      '.wallpaper-subpanel',
    );
    moreOptionsEl?.addEventListener('toggle', () => {
      moreOptionsOpen = moreOptionsEl.open;
    });

    const applyBlurPreviewStyles = (): void => {
      if (policy.fitMode !== 'blur' || !previewImg) return;
      const opts: BlurBackdropOptions = {
        ...DEFAULT_BLUR_BACKDROP_OPTIONS,
        ...(policy.blurBackdrop ?? {}),
      };

      if (previewBgImg) {
        const brightness = opts.backdropBrightness / 100;
        previewBgImg.style.setProperty('--blur-px', `${opts.blurAmount}px`);
        previewBgImg.style.setProperty('--bg-brightness', brightness.toFixed(2));
        previewBgImg.style.opacity = brightness <= 0 ? '0' : '1';
      }

      const w = previewImg.naturalWidth;
      const h = previewImg.naturalHeight;
      if (!w || !h) return;

      const ratio = w / h;
      const frameRatio = 16 / 9;
      const zoomScale = Math.max(1, Math.min(2, opts.zoom / 100));
      const posXRatio = opts.positionX / 100;
      const posYRatio = opts.positionY / 100;

      const baseWPct = ratio < frameRatio ? (ratio / frameRatio) * 100 : 100;
      const baseHPct = ratio > frameRatio ? (frameRatio / ratio) * 100 : 100;
      const fgWPct = baseWPct * zoomScale;
      const fgHPct = baseHPct * zoomScale;

      const extraXPct = 100 - fgWPct;
      const extraYPct = 100 - fgHPct;

      previewImg.style.position = 'absolute';
      previewImg.style.maxWidth = 'none';
      previewImg.style.maxHeight = 'none';
      previewImg.style.width = `${fgWPct.toFixed(2)}%`;
      previewImg.style.height = `${fgHPct.toFixed(2)}%`;
      previewImg.style.left = `${((extraXPct / 2) * (1 + posXRatio)).toFixed(2)}%`;
      previewImg.style.top = `${((extraYPct / 2) * (1 + posYRatio)).toFixed(2)}%`;

      previewImg.classList.remove('feather-x', 'feather-y');
      if (opts.featherPercent > 0) {
        if (extraXPct > 0.5) {
          previewImg.style.setProperty('--feather-x', `${opts.featherPercent}%`);
          previewImg.classList.add('feather-x');
        } else if (extraYPct > 0.5) {
          previewImg.style.setProperty('--feather-y', `${opts.featherPercent}%`);
          previewImg.classList.add('feather-y');
        }
      }

      const posXInput = positionXRowEl?.querySelector<HTMLInputElement>('input');
      const posYInput = positionYRowEl?.querySelector<HTMLInputElement>('input');
      const canMoveX = Math.abs(extraXPct) > 0.5;
      const canMoveY = Math.abs(extraYPct) > 0.5;

      if (positionXRowEl) {
        positionXRowEl.style.opacity = canMoveX ? '1' : '0.42';
      }
      if (posXInput) posXInput.disabled = !canMoveX;

      if (positionYRowEl) {
        positionYRowEl.style.opacity = canMoveY ? '1' : '0.42';
      }
      if (posYInput) posYInput.disabled = !canMoveY;
    };

    const updateAspectHint = (): void => {
      if (!previewImg || !aspectHintEl) return;
      const w = previewImg.naturalWidth;
      const h = previewImg.naturalHeight;
      if (!w || !h) return;

      if (policy.fitMode === 'blur') {
        applyBlurPreviewStyles();
      }

      const ratio = w / h;
      if (ratio < 1.25 && policy.fitMode === 'fill') {
        aspectHintEl.hidden = false;
        aspectHintEl.innerHTML = `
          <span>${escapeHtml(msg.cropWarning)}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="quick-blur">${escapeHtml(msg.useBlurMode)}</button>
        `;
        aspectHintEl
          .querySelector<HTMLButtonElement>('[data-action="quick-blur"]')
          ?.addEventListener('click', async () => {
            policy = await ctx.bridge.updatePolicy({ fitMode: 'blur' });
            render();
          });
      } else {
        aspectHintEl.hidden = true;
        aspectHintEl.innerHTML = '';
      }
    };

    applyBlurPreviewStyles();
    if (previewImg) {
      if (previewImg.complete) {
        updateAspectHint();
      } else {
        previewImg.addEventListener('load', updateAspectHint, { once: true });
      }
    }

    ctx.container
      .querySelectorAll<HTMLInputElement>('[data-blur-slider]')
      .forEach((slider) => {
        const key = slider.dataset.blurSlider as keyof BlurBackdropOptions;
        const valEl = ctx.container.querySelector<HTMLElement>(
          `[data-blur-val="${key}"]`,
        );

        const formatVal = (val: number): string => {
          if (key === 'positionX' || key === 'positionY') {
            return val === 0 ? msg.centerValue : `${val > 0 ? '+' : ''}${val}%`;
          }
          if (key === 'blurAmount') return `${val}`;
          return `${val}%`;
        };

        slider.addEventListener('input', () => {
          const val = Number(slider.value);
          const nextBlur: BlurBackdropOptions = {
            ...DEFAULT_BLUR_BACKDROP_OPTIONS,
            ...(policy.blurBackdrop ?? {}),
            [key]: val,
          };
          policy = {
            ...policy,
            blurBackdrop: nextBlur,
          };
          if (valEl) valEl.textContent = formatVal(val);
          if (blurStatusEl) {
            const customized = isBlurCustomized(nextBlur);
            blurStatusEl.textContent = customized
              ? msg.customizedLabel
              : msg.optionalLabel;
            blurStatusEl.classList.toggle('is-accent', customized);
            toggleBlurBtn?.classList.toggle('is-customized', customized);
            const existingDot = toggleBlurBtn?.querySelector(
              '.wallpaper-action-dot',
            );
            if (customized && !existingDot && toggleBlurBtn) {
              const dot = document.createElement('span');
              dot.className = 'wallpaper-action-dot';
              dot.setAttribute('aria-hidden', 'true');
              const chevron = toggleBlurBtn.querySelector('.disclosure-chevron');
              toggleBlurBtn.insertBefore(dot, chevron ?? null);
            } else if (!customized && existingDot) {
              existingDot.remove();
            }
          }
          applyBlurPreviewStyles();
        });

        slider.addEventListener('change', async () => {
          const val = Number(slider.value);
          policy = await ctx.bridge.updatePolicy({
            blurBackdrop: {
              ...DEFAULT_BLUR_BACKDROP_OPTIONS,
              ...(policy.blurBackdrop ?? {}),
              [key]: val,
            },
          });
        });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="reset-blur"]')
      ?.addEventListener('click', async () => {
        blurPanelOpen = true;
        policy = await ctx.bridge.updatePolicy({
          blurBackdrop: { ...DEFAULT_BLUR_BACKDROP_OPTIONS },
        });
        render();
      });

    ctx.container
      .querySelector<HTMLSelectElement>('[data-action="pick-alt-image"]')
      ?.addEventListener('change', (event) => {
        const pickedDate = (event.currentTarget as HTMLSelectElement).value;
        const found = candidateImages.find((item) => item.date === pickedDate);
        if (found) {
          selectedEntry = found;
          ctx.onActiveDateChange?.(found.date);
          const nextHash = formatRouteHash({
            name: 'wallpaper',
            date: found.date,
          });
          if (window.location.hash !== nextHash) {
            window.history.replaceState(null, '', nextHash);
          }
          render();
        }
      });

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="fit-mode"]')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const mode = btn.dataset.mode as WallpaperFitMode;
          presetMenuOpen = false;
          if (mode !== 'blur') {
            blurPanelOpen = false;
          }
          policy = await ctx.bridge.updatePolicy({ fitMode: mode });
          render();
        });
      });

    ctx.container
      .querySelector<HTMLInputElement>('[data-action="toggle-permission"]')
      ?.addEventListener('change', async (event) => {
        const checked = (event.currentTarget as HTMLInputElement).checked;
        if (checked) {
          permissionHighlighted = false;
        }
        policy = checked
          ? await ctx.bridge.requestPermission()
          : await ctx.bridge.revokePermission();
        ctx.onStateChange();
        showToast(
          checked ? msg.permissionGrantedToast : msg.permissionRevokedToast,
          checked ? 'success' : 'info',
        );
        render();
      });

    ctx.container
      .querySelector<HTMLInputElement>('[data-action="toggle-auto"]')
      ?.addEventListener('change', async (event) => {
        const checked = (event.currentTarget as HTMLInputElement).checked;
        if (checked && policy.permission !== 'granted') {
          permissionHighlighted = false;
          policy = await ctx.bridge.requestPermission();
          ctx.onStateChange();
        }
        policy = await ctx.bridge.updatePolicy({ autoUpdateDaily: checked });
        showToast(
          checked ? msg.autoEnabledToast : msg.autoPausedToast,
          'info',
        );
        render();
      });

    ctx.container
      .querySelector<HTMLInputElement>('[data-action="toggle-skip-videos"]')
      ?.addEventListener('change', async (event) => {
        const checked = (event.currentTarget as HTMLInputElement).checked;
        policy = await ctx.bridge.updatePolicy({ skipVideos: checked });
        render();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="apply"]')
      ?.addEventListener('click', async (event) => {
        if (!safeTargetUrl || selectedEntry.media_type !== 'image') return;
        const btn = event.currentTarget as HTMLButtonElement;
        const labelEl = btn.querySelector('span');
        btn.disabled = true;
        if (labelEl) labelEl.textContent = msg.applying;
        try {
          const result = await ctx.bridge.applyWallpaper({
            date: selectedEntry.date,
            title: selectedEntry.title,
            imageUrl: selectedEntry.url,
            hdUrl: selectedEntry.hdurl,
            fitMode: policy.fitMode,
            mediaType: selectedEntry.media_type,
          });
          policy = await ctx.bridge.getPolicy();
          const needsPermission =
            !result.ok && policy.permission !== 'granted';
          if (needsPermission) {
            moreOptionsOpen = true;
            permissionHighlighted = true;
          }
          showToast(result.message, result.ok ? 'success' : 'warning');
          render();
          if (needsPermission) {
            const permRow = ctx.container.querySelector<HTMLElement>(
              '[data-permission-row]',
            );
            const permToggle = ctx.container.querySelector<HTMLInputElement>(
              '#opt-permission',
            );
            permRow?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            permToggle?.focus({ preventScroll: true });
          }
        } finally {
          btn.disabled = false;
        }
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="open-windows-modal"]')
      ?.addEventListener('click', () => {
        openWindowsAppModal();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="download"]')
      ?.addEventListener('click', async (event) => {
        if (!safeTargetUrl) return;
        const btn = event.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        try {
          const downloaded =
            policy.fitMode === 'blur'
              ? await downloadBlurredBackdropWallpaper(
                  safeTargetUrl,
                  selectedEntry.date,
                  policy.blurBackdrop,
                )
              : await downloadApodImage(safeTargetUrl, selectedEntry.date);

          if (downloaded && !isNative) {
            const appliedAt = new Date().toISOString();
            policy = await ctx.bridge.updatePolicy({
              lastAppliedDate: selectedEntry.date,
              lastAppliedTitle: selectedEntry.title,
              lastAppliedAt: appliedAt,
              appliedHistory: appendAppliedHistory(policy.appliedHistory ?? [], {
                date: selectedEntry.date,
                title: selectedEntry.title,
                appliedAt,
              }),
            });
            render();
          }
        } finally {
          btn.disabled = false;
        }
      });

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="recent-select"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const date = btn.dataset.date;
          if (date) navigateTo({ name: 'home', date });
        });
      });

    recentHistory.forEach((item) => {
      if (resolveEntryForDate(item.date) || fetchedRecentDates.has(item.date)) {
        return;
      }
      fetchedRecentDates.add(item.date);
      void ctx.apodService
        .loadApod({ date: item.date })
        .then(({ entry }) => {
          if (ctx.isStale?.() || !ctx.container.isConnected) return;
          const thumb = sanitizeHttpUrl(
            entry.media_type === 'image' ? entry.url : entry.thumbnail_url,
          );
          if (!thumb) return;
          const card = ctx.container.querySelector<HTMLElement>(
            `.recent-thumb-card[data-recent-date="${item.date}"]`,
          );
          if (!card) return;
          const placeholder = card.querySelector('.recent-thumb-placeholder');
          if (placeholder) {
            const img = document.createElement('img');
            img.src = thumb;
            img.alt = entry.title;
            img.loading = 'lazy';
            placeholder.replaceWith(img);
          }
          const titleEl = card.querySelector('.recent-thumb-title');
          if (titleEl && entry.title) {
            titleEl.textContent = entry.title;
          }
          const btnEl = card.querySelector('.recent-thumb-btn');
          if (btnEl && entry.title) {
            btnEl.setAttribute('title', entry.title);
          }
        })
        .catch(() => {
          // Mantém o placeholder discreto se não for possível carregar a miniatura
        });
    });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="copy-url"]')
      ?.addEventListener('click', async () => {
        if (!safeTargetUrl) return;
        try {
          await navigator.clipboard.writeText(safeTargetUrl);
          showToast(msg.linkCopied, 'success');
        } catch {
          showToast(msg.linkCopyFailed, 'warning');
        }
      });
  };

  const closePresetMenu = (): void => {
    if (!presetMenuOpen) return;
    presetMenuOpen = false;
    const menu = ctx.container.querySelector<HTMLElement>(
      '#wallpaper-preset-menu',
    );
    const trigger = ctx.container.querySelector<HTMLButtonElement>(
      '[data-action="toggle-preset-menu"]',
    );
    if (menu) menu.hidden = true;
    if (trigger) {
      trigger.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    }
  };

  const removeDocumentListeners = (): void => {
    document.removeEventListener('click', handleDocumentClick);
    document.removeEventListener('keydown', handleDocumentKeydown);
  };

  const handleDocumentClick = (event: MouseEvent): void => {
    if (ctx.isStale?.() || !ctx.container.isConnected) {
      removeDocumentListeners();
      return;
    }
    const dropdown = ctx.container.querySelector('.fit-dropdown');
    if (dropdown && !dropdown.contains(event.target as Node)) {
      closePresetMenu();
    }
  };

  const handleDocumentKeydown = (event: KeyboardEvent): void => {
    if (ctx.isStale?.() || !ctx.container.isConnected) {
      removeDocumentListeners();
      return;
    }
    if (event.key === 'Escape') {
      closePresetMenu();
    }
  };

  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeydown);
  ctx.onCleanup?.(removeDocumentListeners);

  render();
}
