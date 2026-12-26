import { icon } from '../components/icons';
import {
  WINDOWS_RELEASES_URL,
  openModal,
  openWindowsAppModal,
} from '../components/modal';
import { showToast } from '../components/toast';
import { pwaManager } from '../services/pwa';
import { escapeHtml } from '../utils/html';
import type { ViewContext } from './types';

function formatSavedPhotosSummary(count: number): string {
  if (count === 0) {
    return 'Nenhuma foto guardada ainda.';
  }
  if (count === 1) {
    return '1 foto guardada para abrir mais rápido, mesmo sem internet.';
  }
  return `${count} fotos guardadas para abrir mais rápido, mesmo sem internet.`;
}

export function renderSettingsView(ctx: ViewContext): void {
  let unsubscribeInstall: (() => void) | null = null;

  const render = (): void => {
    unsubscribeInstall?.();
    const apiKey = ctx.storage.getApiKey() ?? '';
    const stats = ctx.storage.getCacheStats();
    const canInstall = pwaManager.canInstall();
    const isStandalone = pwaManager.isStandalone();
    const isNative = ctx.bridge.supportsNativeWallpaper;

    const appCardHtml = isNative
      ? `
        <section class="card">
          <h2 class="card-title">DailyAstra para Windows</h2>
          <p class="muted-text">
            Você está usando a versão desktop. A renovação diária roda de forma leve pelo agendador do Windows e desinstalar restaura seu papel de parede original.
          </p>
          <div class="card-actions">
            <a class="btn" href="${escapeHtml(WINDOWS_RELEASES_URL)}" target="_blank" rel="noopener noreferrer">
              ${icon('download', 15)}
              <span>Verificar atualizações</span>
            </a>
          </div>
        </section>
      `
      : `
        <section class="card">
          <h2 class="card-title">Aplicativo</h2>
          <p class="muted-text">
            ${
              isStandalone
                ? 'O DailyAstra já está instalado neste aparelho.'
                : 'Instale para abrir como um aplicativo, ou baixe a versão para Windows para renovar seu papel de parede automaticamente.'
            }
          </p>
          <div class="card-actions">
            ${
              canInstall && !isStandalone
                ? `<button type="button" class="btn btn-primary" data-action="install-pwa">${icon('download', 16)}<span>Instalar neste aparelho</span></button>`
                : ''
            }
            <button type="button" class="btn ${canInstall && !isStandalone ? '' : 'btn-primary'}" data-action="open-windows-modal">
              ${icon('monitor', 16)}
              <span>Versão para Windows (.exe)</span>
            </button>
          </div>
          ${
            !canInstall && !isStandalone
              ? '<p class="muted-text" style="margin-top: 0.75rem; font-size: 0.82rem;">Para instalar no navegador, use a opção Instalar ou Adicionar à tela inicial no menu.</p>'
              : ''
          }
        </section>
      `;

    ctx.container.innerHTML = `
      <div class="page-header">
        <span class="eyebrow">Preferências</span>
        <h1 class="page-title">Ajustes</h1>
        <p class="page-subtitle">Preferências do aplicativo neste aparelho.</p>
      </div>

      <div class="settings-column">
        ${appCardHtml}

        <section class="card">
          <div class="settings-row">
            <div>
              <h2 class="card-title">Fotos guardadas</h2>
              <p class="muted-text">${escapeHtml(formatSavedPhotosSummary(stats.count))}</p>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-action="clear-cache" ${stats.count === 0 ? 'disabled' : ''}>
              ${icon('trash', 14)}
              <span>Limpar</span>
            </button>
          </div>
        </section>

        <section class="card">
          <div class="settings-row">
            <div>
              <h2 class="card-title">Conexão</h2>
              <p class="muted-text">Confira se as fotografias da NASA estão chegando normalmente.</p>
            </div>
            <button type="button" class="btn btn-sm" data-action="test-connection">
              ${icon('check', 14)}
              <span>Verificar conexão</span>
            </button>
          </div>
          <div id="connection-status" class="settings-status"></div>
        </section>

        <details class="advanced-panel">
          <summary>
            <span>Opções avançadas</span>
            <span style="font-size: 0.78rem; color: var(--text-muted);">Opcional</span>
          </summary>
          <p class="muted-text" style="font-size: 0.86rem;">
            Se você tiver uma chave pessoal da NASA, pode guardá-la aqui como caminho alternativo. Ela fica apenas neste aparelho.
          </p>
          <div class="form-row">
            <input
              id="nasa-key-input"
              type="password"
              class="text-input"
              placeholder="Chave opcional da NASA"
              value="${escapeHtml(apiKey)}"
              autocomplete="off"
              spellcheck="false"
            />
            <button type="button" class="btn btn-sm" data-action="save-key">Salvar</button>
            ${
              apiKey
                ? '<button type="button" class="btn btn-danger btn-sm" data-action="clear-key">Remover</button>'
                : ''
            }
          </div>
        </details>
      </div>
    `;

    const inputEl = ctx.container.querySelector<HTMLInputElement>('#nasa-key-input');
    const statusEl = ctx.container.querySelector<HTMLElement>('#connection-status');

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="install-pwa"]')
      ?.addEventListener('click', async () => {
        const outcome = await pwaManager.promptInstall();
        if (outcome === 'accepted') {
          showToast('DailyAstra instalado.', 'success');
        }
        render();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="open-windows-modal"]')
      ?.addEventListener('click', () => {
        openWindowsAppModal();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="clear-cache"]')
      ?.addEventListener('click', () => {
        openModal({
          title: 'Limpar fotos guardadas?',
          description:
            'Isso apaga apenas as cópias temporárias. Seus favoritos continuam guardados neste aparelho.',
          actions: [
            { label: 'Cancelar', variant: 'ghost' },
            {
              label: 'Limpar agora',
              variant: 'danger',
              onClick: () => {
                ctx.storage.clearApodCache();
                showToast('Cópias temporárias removidas.', 'info');
                render();
              },
            },
          ],
        });
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="test-connection"]')
      ?.addEventListener('click', async () => {
        if (statusEl) {
          statusEl.className = 'settings-status';
          statusEl.textContent = 'Verificando...';
        }
        const value = inputEl?.value.trim() ?? '';
        const test = await ctx.apodService.testEndpoint(value);
        if (statusEl) {
          statusEl.className = `settings-status ${test.ok ? 'ok' : 'warn'}`;
          statusEl.textContent = test.message;
        }
        showToast(test.message, test.ok ? 'success' : 'warning');
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="save-key"]')
      ?.addEventListener('click', () => {
        const value = inputEl?.value.trim() ?? '';
        if (!value) {
          showToast('Cole uma chave antes de salvar.', 'warning');
          return;
        }
        ctx.storage.setApiKey(value);
        showToast('Chave opcional salva neste aparelho.', 'success');
        render();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="clear-key"]')
      ?.addEventListener('click', () => {
        ctx.storage.clearApiKey();
        showToast('Chave opcional removida.', 'info');
        render();
      });

    unsubscribeInstall = pwaManager.subscribe(
      (nextCanInstall, nextStandalone) => {
        if (nextCanInstall !== canInstall || nextStandalone !== isStandalone) {
          render();
        }
      },
    );
  };

  render();
}
