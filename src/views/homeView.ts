import { icon } from '../components/icons';
import { showToast } from '../components/toast';
import { navigateTo } from '../router';
import { translateApodEntry } from '../services/translate';
import { ApodError, type ApodLoadResult } from '../types/apod';
import {
  APOD_MIN_DATE,
  formatDatePtBr,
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
  const message =
    error instanceof ApodError
      ? error.message
      : 'Não conseguimos abrir a foto agora. Verifique sua conexão e tente novamente.';
  const officialUrl =
    error instanceof ApodError ? error.officialUrl : getOfficialApodPageUrl();

  container.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">${icon('sparkles', 22)}</div>
      <h2>Um instante</h2>
      <p>${escapeHtml(message)}</p>
      <div class="editorial-actions" style="justify-content: center; margin-bottom: 0;">
        <button type="button" class="btn btn-primary" data-action="retry">
          Tentar novamente
        </button>
        <a class="btn" href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
          ${icon('external', 15)}
          <span>Abrir na página da NASA</span>
        </a>
      </div>
    </div>
  `;

  container
    .querySelector<HTMLButtonElement>('[data-action="retry"]')
    ?.addEventListener('click', onRetry);
}

function renderArtworkStage(result: ApodLoadResult): string {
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
            A publicação deste dia é um vídeo.
          </p>
          ${
            safeUrl
              ? `<a class="btn btn-primary" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}<span>Assistir vídeo</span></a>`
              : ''
          }
        </div>
      </div>
    `;
  }

  return `
    <div class="artwork-stage">
      ${
        safeUrl
          ? `
            <img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(entry.title)}" data-action="open-lightbox" loading="eager" />
            <button type="button" class="stage-expand-btn" data-action="open-lightbox" aria-label="Ver em tela cheia">
              ${icon('expand', 14)}
              <span>Ampliar</span>
            </button>
          `
          : '<div class="empty-state"><p>Imagem indisponível neste momento.</p></div>'
      }
    </div>
  `;
}

export async function renderHomeView(
  ctx: ViewContext,
  requestedDate?: string,
): Promise<void> {
  const today = getTodayApodDate();

  const renderContent = async (opts?: {
    date?: string;
    forceRefresh?: boolean;
    random?: boolean;
  }) => {
    renderLoadingSkeleton(ctx.container);
    let result: ApodLoadResult;
    try {
      result = await ctx.apodService.loadApod(opts);
    } catch (error) {
      renderErrorState(ctx.container, error, () => {
        void renderContent({ date: opts?.date, forceRefresh: true });
      });
      return;
    }

    const { entry } = result;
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
            Ver na NASA
          </a>
        </div>
      `
      : '';

    ctx.container.innerHTML = `
      ${warningNotice}
      <div class="date-bar">
        <div class="date-stepper">
          <button type="button" class="icon-btn" data-action="prev" aria-label="Dia anterior" title="Dia anterior" ${prevDate ? '' : 'disabled'}>
            ${icon('chevronLeft', 18)}
          </button>
          <button type="button" class="date-picker-wrap" data-action="open-calendar" title="Abrir calendário" aria-label="Escolher data">
            ${icon('calendar', 14)}
            <span>${escapeHtml(formatDatePtBr(entry.date))}</span>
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
          <button type="button" class="icon-btn" data-action="next" aria-label="Próximo dia" title="Próximo dia" ${nextDate ? '' : 'disabled'}>
            ${icon('chevronRight', 18)}
          </button>
        </div>
        <div class="date-bar-right">
          <button type="button" class="btn btn-ghost btn-sm" data-action="random">
            ${icon('shuffle', 14)}
            <span>Surpreender</span>
          </button>
          ${
            isTodayEntry
              ? ''
              : '<button type="button" class="btn btn-ghost btn-sm" data-action="today">Hoje</button>'
          }
        </div>
      </div>

      ${renderArtworkStage(result)}

      <article class="editorial-column">
        <span class="eyebrow">${escapeHtml(formatDatePtBr(entry.date))}</span>
        <h1 class="editorial-title">${escapeHtml(entry.title)}</h1>

        <div class="editorial-actions">
          <button type="button" class="btn btn-primary" data-action="wallpaper">
            ${icon('frame', 16)}
            <span>Usar como papel de parede</span>
          </button>
          <button type="button" class="btn ${isFav ? 'btn-accent' : ''}" data-action="favorite">
            ${icon(isFav ? 'starFilled' : 'star', 16)}
            <span>${isFav ? 'Salvo' : 'Salvar'}</span>
          </button>
          ${
            entry.media_type === 'image' || entry.thumbnail_url
              ? `<button type="button" class="btn btn-ghost" data-action="open-lightbox">${icon('expand', 15)}<span>Tela cheia</span></button>`
              : ''
          }
          ${
            downloadUrl && entry.media_type === 'image'
              ? `<button type="button" class="btn btn-ghost" data-action="download">${icon('download', 15)}<span>Baixar foto</span></button>`
              : ''
          }
          <button type="button" class="btn btn-ghost" data-action="translate" title="Traduzir para português">
            ${icon('globe', 15)}
            <span>Traduzir</span>
          </button>
        </div>

        <p class="editorial-body" data-role="explanation">${escapeHtml(entry.explanation)}</p>

        <div class="editorial-meta">
          <span>${escapeHtml(entry.copyright ?? 'NASA / Domínio público')}</span>
          <a href="${escapeHtml(officialUrl)}" target="_blank" rel="noopener noreferrer">
            <span>Ver na página da NASA</span>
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

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="favorite"]')
      ?.addEventListener('click', (event) => {
        const nowFav = ctx.storage.toggleFavorite(entry);
        const btn = event.currentTarget as HTMLButtonElement;
        btn.classList.toggle('btn-accent', nowFav);
        btn.innerHTML = `${icon(nowFav ? 'starFilled' : 'star', 16)}<span>${nowFav ? 'Salvo' : 'Salvar'}</span>`;
        void ctx.bridge.syncFavorites(
          ctx.storage.getFavorites().map((item) => item.entry.date),
        );
        ctx.onStateChange();
        showToast(
          nowFav ? 'Foto guardada nos seus favoritos.' : 'Foto removida dos favoritos.',
          nowFav
            ? { kind: 'success' }
            : {
                kind: 'info',
                action: {
                  label: 'Desfazer',
                  onClick: () => {
                    ctx.storage.toggleFavorite(entry);
                    btn.classList.add('btn-accent');
                    btn.innerHTML = `${icon('starFilled', 16)}<span>Salvo</span>`;
                    void ctx.bridge.syncFavorites(
                      ctx.storage.getFavorites().map((item) => item.entry.date),
                    );
                    ctx.onStateChange();
                  },
                },
              },
        );
      });

    let showingTranslation = false;
    let isTranslating = false;
    const titleEl = ctx.container.querySelector<HTMLElement>('.editorial-title');
    const explanationEl = ctx.container.querySelector<HTMLElement>(
      '[data-role="explanation"]',
    );
    const translateBtn = ctx.container.querySelector<HTMLButtonElement>(
      '[data-action="translate"]',
    );

    translateBtn?.addEventListener('click', async () => {
      if (isTranslating || !titleEl || !explanationEl) return;

      if (showingTranslation) {
        titleEl.textContent = entry.title;
        explanationEl.textContent = entry.explanation;
        showingTranslation = false;
        translateBtn.classList.remove('btn-accent');
        translateBtn.innerHTML = `${icon('globe', 15)}<span>Traduzir</span>`;
        return;
      }

      isTranslating = true;
      translateBtn.disabled = true;
      translateBtn.innerHTML = `${icon('globe', 15)}<span>Traduzindo...</span>`;
      try {
        const translated = await translateApodEntry(
          entry.date,
          entry.title,
          entry.explanation,
        );
        titleEl.textContent = translated.title;
        explanationEl.textContent = translated.explanation;
        showingTranslation = true;
        translateBtn.classList.add('btn-accent');
        translateBtn.innerHTML = `${icon('globe', 15)}<span>Ver original</span>`;
      } catch {
        translateBtn.innerHTML = `${icon('globe', 15)}<span>Traduzir</span>`;
        showToast('Não conseguimos traduzir agora. Tente em instantes.', 'warning');
      } finally {
        isTranslating = false;
        translateBtn.disabled = false;
      }
    });
  };

  await renderContent({ date: requestedDate });
}
