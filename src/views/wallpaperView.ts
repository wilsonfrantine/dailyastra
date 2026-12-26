import { icon } from '../components/icons';
import { openWindowsAppModal } from '../components/modal';
import { showToast } from '../components/toast';
import {
  DEFAULT_BLUR_BACKDROP_OPTIONS,
  type BlurBackdropOptions,
  type DailyWallpaperPolicy,
  type WallpaperApplyResult,
  type WallpaperFitMode,
} from '../platform/types';
import type { ApodEntry } from '../types/apod';
import { formatDatePtBr, formatDateTimePtBr } from '../utils/date';
import {
  downloadApodImage,
  downloadBlurredBackdropWallpaper,
} from '../utils/download';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import type { ViewContext } from './types';

const FIT_MODE_OPTIONS: Array<{
  value: WallpaperFitMode;
  label: string;
  cssObjectFit: string;
}> = [
  { value: 'blur', label: 'Fundo desfocado', cssObjectFit: 'contain' },
  { value: 'fill', label: 'Preencher', cssObjectFit: 'cover' },
  { value: 'fit', label: 'Ajustar', cssObjectFit: 'contain' },
  { value: 'stretch', label: 'Esticar', cssObjectFit: 'fill' },
  { value: 'center', label: 'Centralizar', cssObjectFit: 'none' },
];

export async function renderWallpaperView(
  ctx: ViewContext,
  requestedDate?: string,
): Promise<void> {
  ctx.container.innerHTML = `
    <div class="page-header wide">
      <div class="skeleton skeleton-line sm"></div>
      <div class="skeleton skeleton-line lg"></div>
    </div>
    <div class="skeleton skeleton-stage"></div>
  `;

  let selectedEntry: ApodEntry;
  try {
    const result = await ctx.apodService.loadApod({ date: requestedDate });
    selectedEntry = result.entry;
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : 'Não conseguimos abrir a foto agora.';
    ctx.container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${icon('frame', 22)}</div>
        <h2>Um instante</h2>
        <p>${escapeHtml(msg)}</p>
        <a class="btn btn-primary" href="#/">Voltar para Hoje</a>
      </div>
    `;
    return;
  }

  let policy: DailyWallpaperPolicy = await ctx.bridge.getPolicy();
  let lastApplyFeedback: WallpaperApplyResult | null = null;

  const candidateImages = [
    ...ctx.storage.getFavorites().map((f) => f.entry),
    ...ctx.storage.listCachedApods(),
  ].filter(
    (entry, idx, arr) =>
      entry.media_type === 'image' &&
      arr.findIndex((item) => item.date === entry.date) === idx,
  );

  const render = (): void => {
    const isNative = ctx.bridge.supportsNativeWallpaper;
    const activeFit =
      FIT_MODE_OPTIONS.find((opt) => opt.value === policy.fitMode) ??
      FIT_MODE_OPTIONS[0];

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

    const canApplyNative =
      policy.permission === 'granted' && Boolean(safeTargetUrl);

    const videoNotice =
      selectedEntry.media_type === 'video'
        ? `
          <div class="notice warning">
            <div>
              <strong>A publicação de ${escapeHtml(formatDatePtBr(selectedEntry.date))} é um vídeo.</strong>
              <div>Você pode escolher uma das fotos guardadas para usar na área de trabalho.</div>
            </div>
            ${
              candidateImages.length > 0
                ? `
                  <select class="select-subtle" data-action="pick-alt-image" aria-label="Escolher outra foto">
                    <option value="">Escolher outra foto...</option>
                    ${candidateImages
                      .slice(0, 20)
                      .map(
                        (item) =>
                          `<option value="${escapeHtml(item.date)}">${escapeHtml(item.date)} — ${escapeHtml(item.title.slice(0, 40))}</option>`,
                      )
                      .join('')}
                  </select>
                `
                : ''
            }
          </div>
        `
        : '';

    const feedbackNotice = lastApplyFeedback
      ? `
        <div class="notice ${lastApplyFeedback.ok ? '' : 'warning'}">
          <span>${escapeHtml(lastApplyFeedback.message)}</span>
        </div>
      `
      : '';

    const currentWallpaperNote = policy.lastAppliedDate
      ? `
        <div class="divider" style="margin: 1.15rem 0 0.85rem;"></div>
        <p class="muted-text" style="font-size: 0.84rem; margin: 0;">
          ${isNative ? 'No seu computador agora:' : 'Última imagem baixada para sua tela:'}
          <br />
          <a
            href="#/date/${escapeHtml(policy.lastAppliedDate)}"
            style="color: var(--text-primary); text-decoration: none; border-bottom: 1px solid var(--hairline-strong);"
          >
            <strong>${escapeHtml(policy.lastAppliedTitle ?? formatDatePtBr(policy.lastAppliedDate))}</strong>
          </a>
          ·
          <a
            href="#/date/${escapeHtml(policy.lastAppliedDate)}"
            style="color: var(--accent, #d9b97c); text-decoration: none;"
          >
            Ver história desta foto
          </a>
          ${
            policy.lastAppliedAt
              ? `<br /><span style="font-size: 0.78rem;">Atualizado em ${escapeHtml(formatDateTimePtBr(policy.lastAppliedAt))}</span>`
              : ''
          }
        </p>
      `
      : '';

    const blurOptions: BlurBackdropOptions = {
      ...DEFAULT_BLUR_BACKDROP_OPTIONS,
      ...(policy.blurBackdrop ?? {}),
    };

    const blurControlsHtml =
      policy.fitMode === 'blur'
        ? `
          <details class="blur-controls">
            <summary>
              <span>Ajustar fundo</span>
              <span style="font-size: 0.76rem; color: var(--text-muted);">Opcional</span>
            </summary>
            <div class="blur-slider-grid">
              <label class="blur-slider-row">
                <span class="blur-slider-head">
                  <span>Suavização da borda</span>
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
                  <span>Desfoque</span>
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
                  <span>Brilho do fundo</span>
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
                  <span>Zoom</span>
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
                  <span>Posição horizontal</span>
                  <span data-blur-val="positionX">${blurOptions.positionX === 0 ? 'Centro' : `${blurOptions.positionX > 0 ? '+' : ''}${blurOptions.positionX}%`}</span>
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
                  <span>Posição vertical</span>
                  <span data-blur-val="positionY">${blurOptions.positionY === 0 ? 'Centro' : `${blurOptions.positionY > 0 ? '+' : ''}${blurOptions.positionY}%`}</span>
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
                Restaurar padrão
              </button>
            </div>
          </details>
        `
        : '';

    const rightColumnHtml = isNative
      ? `
        <section class="card">
          <h2 class="card-title">Na sua área de trabalho</h2>
          <p class="muted-text">
            Aplique esta imagem agora ou deixe o DailyAstra renovar seu fundo todo dia.
          </p>

          <div class="card-actions">
            <button type="button" class="btn btn-primary" data-action="apply" ${canApplyNative ? '' : 'disabled'}>
              ${icon('monitor', 16)}
              <span>Aplicar agora</span>
            </button>
          </div>

          <hr class="divider" />

          <div class="toggle-list">
            <div class="toggle-row">
              <label for="opt-permission">
                <span class="toggle-label">Permitir troca de papel de parede</span>
                <span class="toggle-hint">Autoriza o aplicativo a atualizar o fundo do sistema.</span>
              </label>
              <input
                id="opt-permission"
                type="checkbox"
                class="switch"
                ${policy.permission === 'granted' ? 'checked' : ''}
                data-action="toggle-permission"
              />
            </div>

            <div class="toggle-row">
              <label for="opt-auto">
                <span class="toggle-label">Trocar automaticamente todo dia</span>
                <span class="toggle-hint">Renova o fundo assim que uma nova foto chega.</span>
              </label>
              <input
                id="opt-auto"
                type="checkbox"
                class="switch"
                ${policy.autoUpdateDaily ? 'checked' : ''}
                ${policy.permission === 'granted' ? '' : 'disabled'}
                data-action="toggle-auto"
              />
            </div>

            <div class="toggle-row">
              <label for="opt-skip-video">
                <span class="toggle-label">Pular dias com vídeo</span>
                <span class="toggle-hint">Mantém a última fotografia quando o dia tiver vídeo.</span>
              </label>
              <input
                id="opt-skip-video"
                type="checkbox"
                class="switch"
                ${policy.skipVideos ? 'checked' : ''}
                data-action="toggle-skip-videos"
              />
            </div>
          </div>

          ${currentWallpaperNote}
        </section>
      `
      : `
        <section class="card">
          <h2 class="card-title">Definir agora</h2>
          <p class="muted-text">Leva menos de dez segundos no seu computador:</p>
          <ol class="step-list">
            <li>
              <span class="step-num">1</span>
              <span>Baixe a imagem em alta resolução pelo botão abaixo.</span>
            </li>
            <li>
              <span class="step-num">2</span>
              <span>Na pasta de downloads, clique com o <strong>botão direito</strong> na imagem e escolha <strong>Definir como tela de fundo da área de trabalho</strong>.</span>
            </li>
          </ol>
          <div class="card-actions">
            ${
              safeTargetUrl
                ? `<button type="button" class="btn btn-primary" data-action="download">${icon('download', 16)}<span>Baixar imagem</span></button>`
                : ''
            }
            <button type="button" class="btn" data-action="copy-url" ${safeTargetUrl ? '' : 'disabled'}>
              ${icon('copy', 15)}
              <span>Copiar link</span>
            </button>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Trocar todos os dias</h2>
          <p class="muted-text">
            Pelo navegador não é possível alterar o fundo do computador automaticamente. Com o aplicativo DailyAstra para Windows, o papel de parede se renova todos os dias por conta própria.
          </p>
          <div class="card-actions">
            <button type="button" class="btn btn-accent" data-action="open-windows-modal">
              ${icon('monitor', 16)}
              <span>Instalar aplicativo (.exe)</span>
            </button>
          </div>

          <hr class="divider" />

          <div class="toggle-list">
            <div class="toggle-row">
              <label for="opt-permission">
                <span class="toggle-label">Autorizar troca automática</span>
                <span class="toggle-hint">Deixa sua preferência pronta para o aplicativo desktop.</span>
              </label>
              <input
                id="opt-permission"
                type="checkbox"
                class="switch"
                ${policy.permission === 'granted' ? 'checked' : ''}
                data-action="toggle-permission"
              />
            </div>

            <div class="toggle-row">
              <label for="opt-skip-video">
                <span class="toggle-label">Pular dias com vídeo</span>
                <span class="toggle-hint">Mantém a última fotografia quando o dia tiver vídeo.</span>
              </label>
              <input
                id="opt-skip-video"
                type="checkbox"
                class="switch"
                ${policy.skipVideos ? 'checked' : ''}
                data-action="toggle-skip-videos"
              />
            </div>
          </div>
          ${currentWallpaperNote}
        </section>
      `;

    ctx.container.innerHTML = `
      <div class="page-header wide">
        <span class="eyebrow">${escapeHtml(formatDatePtBr(selectedEntry.date))}</span>
        <h1 class="page-title">Papel de parede</h1>
        <p class="page-subtitle">Leve a imagem de hoje para a sua área de trabalho.</p>
      </div>

      ${videoNotice}
      ${feedbackNotice}

      <div class="wallpaper-layout">
        <section class="col-7 preview-card">
          <div class="monitor-frame">
            <div class="monitor-screen">
              ${
                previewUrl
                  ? policy.fitMode === 'blur'
                    ? `<img class="monitor-blur-bg" src="${escapeHtml(previewUrl)}" alt="" aria-hidden="true" /><img class="monitor-blur-fg" src="${escapeHtml(previewUrl)}" alt="${escapeHtml(selectedEntry.title)}" />`
                    : `<img src="${escapeHtml(previewUrl)}" alt="${escapeHtml(selectedEntry.title)}" style="object-fit: ${activeFit.cssObjectFit};" />`
                  : '<div class="empty-state"><p>Sem imagem para pré-visualizar.</p></div>'
              }
              <div class="monitor-taskbar" aria-hidden="true">
                <span class="taskbar-dot accent"></span>
                <span class="taskbar-dot"></span>
                <span class="taskbar-dot"></span>
                <span class="taskbar-dot"></span>
              </div>
            </div>
          </div>
          <div class="monitor-stand" aria-hidden="true"></div>

          <div class="preview-footer">
            <div class="fit-pills" role="group" aria-label="Enquadramento">
              ${FIT_MODE_OPTIONS.map(
                (opt) => `
                  <button
                    type="button"
                    class="fit-pill ${policy.fitMode === opt.value ? 'active' : ''}"
                    data-action="fit-mode"
                    data-mode="${opt.value}"
                  >
                    ${opt.label}
                  </button>
                `,
              ).join('')}
            </div>
            <a class="btn btn-ghost btn-sm" href="#/date/${escapeHtml(selectedEntry.date)}">
              <span>Voltar à foto</span>
            </a>
          </div>
          <div id="aspect-hint" class="muted-text" style="margin-top: 0.65rem; font-size: 0.82rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;"></div>
          ${blurControlsHtml}
        </section>

        <div class="col-5 wallpaper-stack">
          ${rightColumnHtml}
        </div>
      </div>
    `;

    const previewBgImg = ctx.container.querySelector<HTMLImageElement>(
      '.monitor-screen img.monitor-blur-bg',
    );
    const previewImg = ctx.container.querySelector<HTMLImageElement>(
      '.monitor-screen img.monitor-blur-fg, .monitor-screen img:not(.monitor-blur-bg)',
    );
    const aspectHintEl = ctx.container.querySelector<HTMLElement>('#aspect-hint');
    const positionXRowEl = ctx.container.querySelector<HTMLElement>('[data-position-x-row]');
    const positionYRowEl = ctx.container.querySelector<HTMLElement>('[data-position-y-row]');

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

      // Tamanho base (contain) em porcentagem do quadro 16:9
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
        positionXRowEl.style.display = '';
        positionXRowEl.style.opacity = canMoveX ? '1' : '0.45';
      }
      if (posXInput) posXInput.disabled = !canMoveX;

      if (positionYRowEl) {
        positionYRowEl.style.display = '';
        positionYRowEl.style.opacity = canMoveY ? '1' : '0.45';
      }
      if (posYInput) posYInput.disabled = !canMoveY;
    };

    const updateAspectHint = (): void => {
      if (!previewImg || !aspectHintEl) return;
      const w = previewImg.naturalWidth;
      const h = previewImg.naturalHeight;
      if (!w || !h) return;

      const ratio = w / h;
      const dimsLabel = `${w} × ${h} px`;

      if (policy.fitMode === 'blur') {
        applyBlurPreviewStyles();
      }

      if (ratio < 1.25 && policy.fitMode === 'fill') {
        aspectHintEl.innerHTML = `
          <span>Imagem mais alta ou quadrada (${dimsLabel}). No modo <strong>Preencher</strong> ela pode cortar bastante.</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="quick-blur">Usar Fundo desfocado</button>
        `;
        aspectHintEl
          .querySelector<HTMLButtonElement>('[data-action="quick-blur"]')
          ?.addEventListener('click', async () => {
            policy = await ctx.bridge.updatePolicy({ fitMode: 'blur' });
            render();
          });
      } else {
        aspectHintEl.textContent =
          policy.fitMode === 'blur'
            ? `Resolução da prévia: ${dimsLabel} · Ao baixar, geramos uma versão 16:9 pronta com os seus ajustes.`
            : `Resolução da prévia: ${dimsLabel}`;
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
            return val === 0 ? 'Centro' : `${val > 0 ? '+' : ''}${val}%`;
          }
          if (key === 'blurAmount') return `${val}`;
          return `${val}%`;
        };

        slider.addEventListener('input', () => {
          const val = Number(slider.value);
          policy = {
            ...policy,
            blurBackdrop: {
              ...DEFAULT_BLUR_BACKDROP_OPTIONS,
              ...(policy.blurBackdrop ?? {}),
              [key]: val,
            },
          };
          if (valEl) valEl.textContent = formatVal(val);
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
        policy = await ctx.bridge.updatePolicy({
          blurBackdrop: { ...DEFAULT_BLUR_BACKDROP_OPTIONS },
        });
        render();
        const detailsEl = ctx.container.querySelector<HTMLDetailsElement>('.blur-controls');
        if (detailsEl) detailsEl.open = true;
      });

    ctx.container
      .querySelector<HTMLSelectElement>('[data-action="pick-alt-image"]')
      ?.addEventListener('change', (event) => {
        const pickedDate = (event.currentTarget as HTMLSelectElement).value;
        const found = candidateImages.find((item) => item.date === pickedDate);
        if (found) {
          selectedEntry = found;
          lastApplyFeedback = null;
          render();
        }
      });

    ctx.container
      .querySelectorAll<HTMLButtonElement>('[data-action="fit-mode"]')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const mode = btn.dataset.mode as WallpaperFitMode;
          policy = await ctx.bridge.updatePolicy({ fitMode: mode });
          render();
        });
      });

    ctx.container
      .querySelector<HTMLInputElement>('[data-action="toggle-permission"]')
      ?.addEventListener('change', async (event) => {
        const checked = (event.currentTarget as HTMLInputElement).checked;
        policy = checked
          ? await ctx.bridge.requestPermission()
          : await ctx.bridge.revokePermission();
        ctx.onStateChange();
        showToast(
          checked
            ? 'Troca de papel de parede autorizada.'
            : 'Autorização desativada.',
          checked ? 'success' : 'info',
        );
        render();
      });

    ctx.container
      .querySelector<HTMLInputElement>('[data-action="toggle-auto"]')
      ?.addEventListener('change', async (event) => {
        const checked = (event.currentTarget as HTMLInputElement).checked;
        policy = await ctx.bridge.updatePolicy({ autoUpdateDaily: checked });
        showToast(
          checked
            ? 'Renovação diária ativada.'
            : 'Renovação diária pausada.',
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
      ?.addEventListener('click', async () => {
        if (!safeTargetUrl) return;
        const result = await ctx.bridge.applyWallpaper({
          date: selectedEntry.date,
          title: selectedEntry.title,
          imageUrl:
            selectedEntry.media_type === 'image'
              ? selectedEntry.url
              : safeTargetUrl,
          hdUrl:
            selectedEntry.media_type === 'image'
              ? selectedEntry.hdurl
              : undefined,
          fitMode: policy.fitMode,
          mediaType: selectedEntry.media_type,
        });
        lastApplyFeedback = result;
        policy = await ctx.bridge.getPolicy();
        showToast(result.message, result.ok ? 'success' : 'warning');
        render();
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
            policy = await ctx.bridge.updatePolicy({
              lastAppliedDate: selectedEntry.date,
              lastAppliedTitle: selectedEntry.title,
              lastAppliedAt: new Date().toISOString(),
            });
            render();
          }
        } finally {
          btn.disabled = false;
        }
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="copy-url"]')
      ?.addEventListener('click', async () => {
        if (!safeTargetUrl) return;
        try {
          await navigator.clipboard.writeText(safeTargetUrl);
          showToast('Link da foto copiado.', 'success');
        } catch {
          showToast('Não conseguimos copiar o link agora.', 'warning');
        }
      });
  };

  render();
}
