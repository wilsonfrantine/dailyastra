import { icon } from '../components/icons';
import { showToast } from '../components/toast';
import { navigateTo } from '../router';
import { formatDatePtBr } from '../utils/date';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import type { ViewContext } from './types';

export function renderFavoritesView(ctx: ViewContext): void {
  const render = (): void => {
    const favorites = ctx.storage.getFavorites();

    if (favorites.length === 0) {
      ctx.container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${icon('star', 22)}</div>
          <h2>Suas fotos favoritas aparecem aqui</h2>
          <p>Toque em Salvar em qualquer imagem do dia para guardar o céu que quiser rever.</p>
          <a class="btn btn-primary" href="#/">Ver a foto de hoje</a>
        </div>
      `;
      return;
    }

    const subtitle =
      favorites.length === 1
        ? '1 fotografia guardada neste aparelho.'
        : `${favorites.length} fotografias guardadas neste aparelho.`;

    ctx.container.innerHTML = `
      <div class="page-header wide">
        <span class="eyebrow">Coleção pessoal</span>
        <h1 class="page-title">Favoritos</h1>
        <p class="page-subtitle">${subtitle}</p>
      </div>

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
                      : `<div class="empty-state" style="margin: 0;"><p>Vídeo</p></div>`
                  }
                </div>
                <div class="fav-body">
                  <div class="fav-date">${escapeHtml(formatDatePtBr(entry.date))}</div>
                  <h2 class="fav-title" data-action="open" data-date="${escapeHtml(entry.date)}">${escapeHtml(entry.title)}</h2>
                  <div class="fav-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-action="wallpaper" data-date="${escapeHtml(entry.date)}">
                      ${icon('frame', 14)}
                      <span>Papel de parede</span>
                    </button>
                    <button type="button" class="icon-btn" data-action="remove" data-date="${escapeHtml(entry.date)}" aria-label="Remover dos favoritos" title="Remover">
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

          showToast('Foto removida dos favoritos.', {
            kind: 'info',
            action: removedItem
              ? {
                  label: 'Desfazer',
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
}
