import { icon } from '../components/icons';
import { openWindowsAppModal } from '../components/modal';
import { showToast } from '../components/toast';
import type {
  DailyWallpaperPolicy,
  WallpaperApplyResult,
  WallpaperFitMode,
} from '../platform/types';
import type { ApodEntry } from '../types/apod';
import { formatDatePtBr, formatDateTimePtBr } from '../utils/date';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import type { ViewContext } from './types';

const FIT_MODE_OPTIONS: Array<{
  value: WallpaperFitMode;
  label: string;
  cssObjectFit: string;
}> = [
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

          ${
            policy.lastAppliedDate
              ? `
                <p class="muted-text" style="margin-top: 1.15rem; font-size: 0.82rem;">
                  Última atualização: ${escapeHtml(formatDateTimePtBr(policy.lastAppliedAt))}
                  ${policy.lastAppliedTitle ? ` · ${escapeHtml(policy.lastAppliedTitle)}` : ''}
                </p>
              `
              : ''
          }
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
                ? `<a class="btn btn-primary" href="${escapeHtml(safeTargetUrl)}" target="_blank" rel="noopener noreferrer" download>${icon('download', 16)}<span>Baixar imagem</span></a>`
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
                  ? `<img src="${escapeHtml(previewUrl)}" alt="${escapeHtml(selectedEntry.title)}" style="object-fit: ${activeFit.cssObjectFit};" />`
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
        </section>

        <div class="col-5 wallpaper-stack">
          ${rightColumnHtml}
        </div>
      </div>
    `;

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
