import { icon } from '../components/icons';
import { showToast } from '../components/toast';
import {
  formatDateForLocale,
  formatDateTimeForLocale,
  t,
} from '../i18n';
import type { AppliedWallpaperRecord, DailyWallpaperPolicy } from '../platform/types';
import { navigateTo } from '../router';
import type { ApodEntry } from '../types/apod';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import type { ViewContext } from './types';

type FavoritesSubTab = 'favorites' | 'recent';

export function renderFavoritesView(
  ctx: ViewContext,
  initialTab: FavoritesSubTab = 'favorites',
): void {
  let activeTab: FavoritesSubTab = initialTab;
  let policy: DailyWallpaperPolicy = ctx.storage.getWallpaperPolicy();
  const fetchedRecentDates = new Set<string>();

  const getEffectiveHistory = (): AppliedWallpaperRecord[] => {
    if (policy.appliedHistory && policy.appliedHistory.length > 0) {
      return policy.appliedHistory;
    }
    if (policy.lastAppliedDate) {
      return [
        {
          date: policy.lastAppliedDate,
          title:
            policy.lastAppliedTitle ?? formatDateForLocale(policy.lastAppliedDate),
          appliedAt: policy.lastAppliedAt ?? '',
        },
      ];
    }
    return [];
  };

  const resolveEntryForDate = (date: string): ApodEntry | null => {
    const cached = ctx.storage.getCachedApod(date);
    if (cached) return cached;
    const fav = ctx.storage
      .getFavorites()
      .find((item) => item.entry.date === date);
    return fav?.entry ?? null;
  };

  const renderSubTabs = (favCount: number, recentCount: number): string => {
    const copy = t().favorites;
    return `
      <div class="sub-tabs" role="tablist" aria-label="${escapeHtml(copy.tabsAriaLabel)}">
        <button
          type="button"
          role="tab"
          aria-selected="${activeTab === 'favorites'}"
          class="sub-tab ${activeTab === 'favorites' ? 'active' : ''}"
          data-action="switch-tab"
          data-tab="favorites"
        >
          ${escapeHtml(copy.tabFavorites)}${favCount > 0 ? ` <span class="sub-tab-count">${favCount}</span>` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="${activeTab === 'recent'}"
          class="sub-tab ${activeTab === 'recent' ? 'active' : ''}"
          data-action="switch-tab"
          data-tab="recent"
        >
          ${escapeHtml(copy.tabRecent)}${recentCount > 0 ? ` <span class="sub-tab-count">${recentCount}</span>` : ''}
        </button>
      </div>
    `;
  };

  const bindTabListeners = (): void => {
    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="switch-tab"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextTab = btn.dataset.tab as FavoritesSubTab;
          if (nextTab === 'favorites' || nextTab === 'recent') {
            activeTab = nextTab;
            render();
          }
        });
      });
  };

  const renderRecentTab = (history: AppliedWallpaperRecord[]): string => {
    const copy = t().favorites;
    if (history.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-icon">${icon('monitor', 22)}</div>
          <h2>${escapeHtml(copy.recentEmptyTitle)}</h2>
          <p>${escapeHtml(copy.recentEmptyDesc)}</p>
          <a class="btn btn-primary" href="#/wallpaper">${escapeHtml(copy.openWallpaper)}</a>
        </div>
      `;
    }

    const isNative = ctx.bridge.supportsNativeWallpaper;

    return `
      <div class="favorites-grid">
        ${history
          .map((item) => {
            const entry = resolveEntryForDate(item.date);
            const thumb = entry
              ? sanitizeHttpUrl(
                  entry.media_type === 'image' ? entry.url : entry.thumbnail_url,
                )
              : null;
            const isActive = policy.lastAppliedDate === item.date;
            const displayTitle = entry?.title ?? item.title;
            const canQuickReapply =
              isNative &&
              policy.permission === 'granted' &&
              entry?.media_type === 'image';

            return `
              <article class="fav-card ${isActive ? 'is-active-wallpaper' : ''}" data-recent-date="${escapeHtml(item.date)}">
                <div class="fav-thumb" data-action="open" data-date="${escapeHtml(item.date)}">
                  ${
                    thumb
                      ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(displayTitle)}" loading="lazy" />`
                      : `<div class="fav-thumb-placeholder">${icon('monitor', 20)}</div>`
                  }
                  ${
                    isActive
                      ? `<span class="recent-active-badge">${escapeHtml(isNative ? copy.activeBadgeNative : copy.activeBadgeWeb)}</span>`
                      : ''
                  }
                </div>
                <div class="fav-body">
                  <div class="fav-date">
                    ${escapeHtml(formatDateForLocale(item.date))}
                    ${
                      item.appliedAt
                        ? ` · ${escapeHtml(formatDateTimeForLocale(item.appliedAt))}`
                        : ''
                    }
                  </div>
                  <h2 class="fav-title" data-action="open" data-date="${escapeHtml(item.date)}">${escapeHtml(displayTitle)}</h2>
                  <div class="fav-actions">
                    ${
                      canQuickReapply
                        ? `
                          <button type="button" class="btn btn-ghost btn-sm" data-action="reapply" data-date="${escapeHtml(item.date)}">
                            ${icon('monitor', 14)}
                            <span>${escapeHtml(isActive ? copy.reapply : copy.applyAgain)}</span>
                          </button>
                        `
                        : `
                          <button type="button" class="btn btn-ghost btn-sm" data-action="wallpaper" data-date="${escapeHtml(item.date)}">
                            ${icon('frame', 14)}
                            <span>${escapeHtml(copy.wallpaperAction)}</span>
                          </button>
                        `
                    }
                    <button type="button" class="btn btn-ghost btn-sm" data-action="open" data-date="${escapeHtml(item.date)}">
                      <span>${escapeHtml(copy.storyAction)}</span>
                    </button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  };

  const renderFavoritesTab = (
    favorites: ReturnType<typeof ctx.storage.getFavorites>,
  ): string => {
    const copy = t().favorites;
    if (favorites.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-icon">${icon('star', 22)}</div>
          <h2>${escapeHtml(copy.emptyTitle)}</h2>
          <p>${escapeHtml(copy.emptyDesc)}</p>
          <a class="btn btn-primary" href="#/">${escapeHtml(copy.exploreToday)}</a>
        </div>
      `;
    }

    return `
      <div class="favorites-grid">
        ${favorites
          .map(({ entry }) => {
            const thumb = sanitizeHttpUrl(
              entry.media_type === 'image' ? entry.url : entry.thumbnail_url,
            );
            return `
              <article class="fav-card">
                <div class="fav-thumb" data-action="open" data-date="${escapeHtml(entry.date)}">
                  ${
                    thumb
                      ? `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(entry.title)}" loading="lazy" />`
                      : `<div class="empty-state" style="margin: 0;"><p>${escapeHtml(copy.videoLabel)}</p></div>`
                  }
                </div>
                <div class="fav-body">
                  <div class="fav-date">${escapeHtml(formatDateForLocale(entry.date))}</div>
                  <h2 class="fav-title" data-action="open" data-date="${escapeHtml(entry.date)}">${escapeHtml(entry.title)}</h2>
                  <div class="fav-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-action="wallpaper" data-date="${escapeHtml(entry.date)}">
                      ${icon('frame', 14)}
                      <span>${escapeHtml(copy.wallpaperAction)}</span>
                    </button>
                    <button type="button" class="icon-btn" data-action="remove" data-date="${escapeHtml(entry.date)}" aria-label="${escapeHtml(copy.removeAriaLabel)}" title="${escapeHtml(copy.removeTitle)}">
                      ${icon('trash', 15)}
                    </button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  };

  const render = (): void => {
    const copy = t().favorites;
    const favorites = ctx.storage.getFavorites();
    const history = getEffectiveHistory();

    const subtitle =
      activeTab === 'favorites'
        ? favorites.length === 0
          ? copy.subtitleFavEmpty
          : favorites.length === 1
            ? copy.subtitleFavOne
            : copy.subtitleFavMany(favorites.length)
        : history.length === 0
          ? copy.subtitleRecentEmpty
          : history.length === 1
            ? copy.subtitleRecentOne
            : copy.subtitleRecentMany(history.length);

    ctx.container.innerHTML = `
      <div class="page-header wide">
        <span class="eyebrow">${escapeHtml(copy.eyebrow)}</span>
        <h1 class="page-title">${escapeHtml(activeTab === 'favorites' ? copy.titleFavorites : copy.titleRecent)}</h1>
        <p class="page-subtitle">${escapeHtml(subtitle)}</p>
        ${renderSubTabs(favorites.length, history.length)}
      </div>
      ${
        activeTab === 'favorites'
          ? renderFavoritesTab(favorites)
          : renderRecentTab(history)
      }
    `;

    bindTabListeners();

    ctx.container
      .querySelectorAll<HTMLElement>('[data-action="open"]')
      .forEach((el) => {
        el.addEventListener('click', () => {
          const date = el.dataset.date;
          if (date) navigateTo({ name: 'home', date });
        });
      });

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="wallpaper"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const date = btn.dataset.date;
          if (date) navigateTo({ name: 'wallpaper', date });
        });
      });

    if (activeTab === 'recent') {
      history.forEach((item) => {
        if (resolveEntryForDate(item.date) || fetchedRecentDates.has(item.date)) {
          return;
        }
        fetchedRecentDates.add(item.date);
        void ctx.apodService
          .loadApod({ date: item.date })
          .then(({ entry }) => {
            if (!ctx.container.isConnected || activeTab !== 'recent') return;
            const thumb = sanitizeHttpUrl(
              entry.media_type === 'image' ? entry.url : entry.thumbnail_url,
            );
            if (!thumb) return;
            const card = ctx.container.querySelector<HTMLElement>(
              `.fav-card[data-recent-date="${item.date}"]`,
            );
            if (!card) return;
            const placeholder = card.querySelector('.fav-thumb-placeholder');
            if (placeholder) {
              const img = document.createElement('img');
              img.src = thumb;
              img.alt = entry.title;
              img.loading = 'lazy';
              placeholder.replaceWith(img);
            }
            const titleEl = card.querySelector('.fav-title');
            if (titleEl && entry.title) {
              titleEl.textContent = entry.title;
            }
          })
          .catch(() => {
            // Mantém o placeholder discreto se não for possível carregar a miniatura
          });
      });
    }

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="reapply"]')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const date = btn.dataset.date;
          if (!date) return;
          const entry = resolveEntryForDate(date);
          if (!entry || entry.media_type !== 'image') {
            navigateTo({ name: 'wallpaper', date });
            return;
          }
          btn.disabled = true;
          try {
            const result = await ctx.bridge.applyWallpaper({
              date: entry.date,
              title: entry.title,
              imageUrl: entry.url,
              hdUrl: entry.hdurl,
              fitMode: policy.fitMode,
              mediaType: entry.media_type,
            });
            policy = await ctx.bridge.getPolicy();
            showToast(result.message, result.ok ? 'success' : 'warning');
            render();
          } finally {
            btn.disabled = false;
          }
        });
      });

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="remove"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const date = btn.dataset.date;
          if (!date) return;
          const removedItem = favorites.find((item) => item.entry.date === date);
          ctx.storage.removeFavorite(date);
          void ctx.bridge.syncFavorites(
            ctx.storage.getFavorites().map((item) => item.entry.date),
          );
          ctx.onStateChange();
          render();

          showToast(t().favorites.removedToast, {
            kind: 'info',
            action: removedItem
              ? {
                  label: t().favorites.undo,
                  onClick: () => {
                    if (!ctx.storage.isFavorite(removedItem.entry.date)) {
                      ctx.storage.toggleFavorite(removedItem.entry);
                      void ctx.bridge.syncFavorites(
                        ctx.storage.getFavorites().map((item) => item.entry.date),
                      );
                      ctx.onStateChange();
                      render();
                    }
                  },
                }
              : undefined,
          });
        });
      });
  };

  render();

  void ctx.bridge.getPolicy().then((latest) => {
    policy = latest;
    if (activeTab === 'recent') {
      render();
    } else {
      const recentCount = getEffectiveHistory().length;
      const tabBtn = ctx.container.querySelector<HTMLButtonElement>(
        '[data-action="switch-tab"][data-tab="recent"]',
      );
      if (tabBtn) {
        tabBtn.innerHTML = `${escapeHtml(t().favorites.tabRecent)}${recentCount > 0 ? ` <span class="sub-tab-count">${recentCount}</span>` : ''}`;
      }
    }
  });
}
