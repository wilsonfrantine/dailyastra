import { formatDateForLocale, t } from '../i18n';
import { navigateTo } from '../router';
import { defaultStorage } from '../services/storage';
import { downloadApodImage } from '../utils/download';
import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import { icon } from './icons';

export interface LightboxPayload {
  title: string;
  date: string;
  imageUrl: string;
  hdUrl?: string;
}

export class Lightbox {
  private readonly root: HTMLElement;
  private isOpen = false;
  private keydownHandler: (e: KeyboardEvent) => void;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'lightbox';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.root);

    this.keydownHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.isOpen) {
        this.close();
      }
    };
    window.addEventListener('keydown', this.keydownHandler);
  }

  open(payload: LightboxPayload): void {
    const safeImg = sanitizeHttpUrl(payload.hdUrl ?? payload.imageUrl);
    if (!safeImg) return;

    const showHint = !defaultStorage.hasSeenLightboxHint();
    if (showHint) {
      defaultStorage.markLightboxHintSeen();
    }

    const copy = t().lightbox;
    this.root.innerHTML = `
      <div class="lightbox-bar">
        <div class="lightbox-heading">
          <h2 class="lightbox-title">${escapeHtml(payload.title)}</h2>
          <span class="lightbox-date">${escapeHtml(formatDateForLocale(payload.date))}</span>
        </div>
        <div class="lightbox-actions">
          <button type="button" class="btn btn-sm" data-action="wallpaper">
            ${icon('frame', 15)}
            <span>${escapeHtml(copy.wallpaper)}</span>
          </button>
          <button type="button" class="btn btn-sm" data-action="download">
            ${icon('download', 15)}
            <span>${escapeHtml(copy.download)}</span>
          </button>
          <button type="button" class="icon-btn" data-action="close" aria-label="${escapeHtml(copy.closeAriaLabel)}">
            ${icon('x', 19)}
          </button>
        </div>
      </div>
      <div class="lightbox-body" data-action="backdrop">
        <img src="${escapeHtml(safeImg)}" alt="${escapeHtml(payload.title)}" data-action="zoom" />
        ${showHint ? `<div class="lightbox-hint" aria-hidden="true">${escapeHtml(copy.hint)}</div>` : ''}
      </div>
    `;

    this.root
      .querySelector<HTMLButtonElement>('[data-action="close"]')
      ?.addEventListener('click', () => this.close());

    this.root
      .querySelector<HTMLButtonElement>('[data-action="wallpaper"]')
      ?.addEventListener('click', () => {
        this.close();
        navigateTo({ name: 'wallpaper', date: payload.date });
      });

    this.root
      .querySelector<HTMLButtonElement>('[data-action="download"]')
      ?.addEventListener('click', async (event) => {
        const btn = event.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        try {
          await downloadApodImage(safeImg, payload.date);
        } finally {
          btn.disabled = false;
        }
      });

    this.root
      .querySelector<HTMLImageElement>('[data-action="zoom"]')
      ?.addEventListener('click', (event) => {
        event.stopPropagation();
        (event.currentTarget as HTMLImageElement).classList.toggle('zoomed');
      });

    this.root
      .querySelector<HTMLElement>('[data-action="backdrop"]')
      ?.addEventListener('click', (event) => {
        if (event.target === event.currentTarget) {
          this.close();
        }
      });

    this.isOpen = true;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
}
