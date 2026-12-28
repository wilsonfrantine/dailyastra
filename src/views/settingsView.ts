import { icon } from '../components/icons';
import {
  WINDOWS_RELEASES_URL,
  openModal,
  openWindowsAppModal,
} from '../components/modal';
import { showToast } from '../components/toast';
import { getLocale, setLocale, t, type Locale } from '../i18n';
import { pwaManager } from '../services/pwa';
import { escapeHtml } from '../utils/html';
import type { ViewContext } from './types';

function formatSavedPhotosSummary(count: number): string {
  const msg = t().settings;
  if (count === 0) {
    return msg.savedPhotosEmpty;
  }
  if (count === 1) {
    return msg.savedPhotosOne;
  }
  return msg.savedPhotosMany(count);
}

export function renderSettingsView(ctx: ViewContext): void {
  let unsubscribeInstall: (() => void) | null = null;

  const render = (): void => {
    unsubscribeInstall?.();
    const locale = getLocale();
    const msg = t().settings;
    const apiKey = ctx.storage.getApiKey() ?? '';
    const stats = ctx.storage.getCacheStats();
    const canInstall = pwaManager.canInstall();
    const isStandalone = pwaManager.isStandalone();
    const isNative = ctx.bridge.supportsNativeWallpaper;

    const appCardHtml = isNative
      ? `
        <section class="card">
          <h2 class="card-title">${escapeHtml(msg.windowsTitle)}</h2>
          <p class="muted-text">
            ${escapeHtml(msg.windowsDesc)}
          </p>
          <div class="card-actions">
            <a class="btn" href="${escapeHtml(WINDOWS_RELEASES_URL)}" target="_blank" rel="noopener noreferrer">
              ${icon('download', 15)}
              <span>${escapeHtml(msg.checkUpdates)}</span>
            </a>
          </div>
        </section>
      `
      : `
        <section class="card">
          <h2 class="card-title">${escapeHtml(msg.appTitle)}</h2>
          <p class="muted-text">
            ${escapeHtml(isStandalone ? msg.appInstalled : msg.appDesc)}
          </p>
          <div class="card-actions">
            ${
              canInstall && !isStandalone
                ? `<button type="button" class="btn btn-primary" data-action="install-pwa">${icon('download', 16)}<span>${escapeHtml(msg.installOnDevice)}</span></button>`
                : ''
            }
            <button type="button" class="btn ${canInstall && !isStandalone ? '' : 'btn-primary'}" data-action="open-windows-modal">
              ${icon('monitor', 16)}
              <span>${escapeHtml(msg.windowsApp)}</span>
            </button>
          </div>
          ${
            !canInstall && !isStandalone
              ? `<p class="muted-text" style="margin-top: 0.75rem; font-size: 0.82rem;">${escapeHtml(msg.installHint)}</p>`
              : ''
          }
        </section>
      `;

    ctx.container.innerHTML = `
      <div class="page-header">
        <span class="eyebrow">${escapeHtml(msg.eyebrow)}</span>
        <h1 class="page-title">${escapeHtml(msg.title)}</h1>
        <p class="page-subtitle">${escapeHtml(msg.subtitle)}</p>
      </div>

      <div class="settings-column">
        <section class="card">
          <div class="settings-row">
            <div>
              <h2 class="card-title">${escapeHtml(msg.languageTitle)}</h2>
              <p class="muted-text">${escapeHtml(msg.languageDesc)}</p>
            </div>
            <select
              id="app-locale-select"
              class="text-input"
              style="width: auto; min-width: 170px;"
              aria-label="${escapeHtml(msg.languageAriaLabel)}"
              data-action="select-locale"
            >
              <option value="pt-BR" ${locale === 'pt-BR' ? 'selected' : ''}>${escapeHtml(msg.languagePtBr)}</option>
              <option value="en-US" ${locale === 'en-US' ? 'selected' : ''}>${escapeHtml(msg.languageEnUs)}</option>
            </select>
          </div>
        </section>

        ${appCardHtml}

        <section class="card">
          <div class="settings-row">
            <div>
              <h2 class="card-title">${escapeHtml(msg.savedPhotosTitle)}</h2>
              <p class="muted-text">${escapeHtml(formatSavedPhotosSummary(stats.count))}</p>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-action="clear-cache" ${stats.count === 0 ? 'disabled' : ''}>
              ${icon('trash', 14)}
              <span>${escapeHtml(msg.clear)}</span>
            </button>
          </div>
        </section>

        <section class="card">
          <div class="settings-row">
            <div>
              <h2 class="card-title">${escapeHtml(msg.connectionTitle)}</h2>
              <p class="muted-text">${escapeHtml(msg.connectionDesc)}</p>
            </div>
            <button type="button" class="btn btn-sm" data-action="test-connection">
              ${icon('check', 14)}
              <span>${escapeHtml(msg.checkConnection)}</span>
            </button>
          </div>
          <div id="connection-status" class="settings-status"></div>
        </section>

        <details class="advanced-panel">
          <summary>
            <span>${escapeHtml(msg.advancedTitle)}</span>
            <span style="font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(msg.advancedOptional)}</span>
          </summary>
          <p class="muted-text" style="font-size: 0.86rem;">
            ${escapeHtml(msg.advancedDesc)}
          </p>
          <div class="form-row">
            <input
              id="nasa-key-input"
              type="password"
              class="text-input"
              placeholder="${escapeHtml(msg.nasaKeyPlaceholder)}"
              value="${escapeHtml(apiKey)}"
              autocomplete="off"
              spellcheck="false"
            />
            <button type="button" class="btn btn-sm" data-action="save-key">${escapeHtml(msg.save)}</button>
            ${
              apiKey
                ? `<button type="button" class="btn btn-danger btn-sm" data-action="clear-key">${escapeHtml(msg.remove)}</button>`
                : ''
            }
          </div>
        </details>
      </div>
    `;

    const inputEl = ctx.container.querySelector<HTMLInputElement>('#nasa-key-input');
    const statusEl = ctx.container.querySelector<HTMLElement>('#connection-status');

    ctx.container
      .querySelector<HTMLSelectElement>('[data-action="select-locale"]')
      ?.addEventListener('change', (event) => {
        const nextLocale = (event.currentTarget as HTMLSelectElement)
          .value as Locale;
        setLocale(nextLocale);
        ctx.onStateChange();
        showToast(t().settings.languageChanged, 'success');
        render();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="install-pwa"]')
      ?.addEventListener('click', async () => {
        const outcome = await pwaManager.promptInstall();
        if (outcome === 'accepted') {
          showToast(t().settings.installedToast, 'success');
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
        const currentMsg = t().settings;
        openModal({
          title: currentMsg.clearModalTitle,
          description: currentMsg.clearModalDesc,
          actions: [
            { label: currentMsg.cancel, variant: 'ghost' },
            {
              label: currentMsg.clearNow,
              variant: 'danger',
              onClick: () => {
                ctx.storage.clearApodCache();
                showToast(currentMsg.cacheCleared, 'info');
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
          statusEl.textContent = t().settings.checking;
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
        const currentMsg = t().settings;
        const value = inputEl?.value.trim() ?? '';
        if (!value) {
          showToast(currentMsg.pasteKeyWarning, 'warning');
          return;
        }
        ctx.storage.setApiKey(value);
        showToast(currentMsg.keySaved, 'success');
        render();
      });

    ctx.container
      .querySelector<HTMLButtonElement>('[data-action="clear-key"]')
      ?.addEventListener('click', () => {
        ctx.storage.clearApiKey();
        showToast(t().settings.keyRemoved, 'info');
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
