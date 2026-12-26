import { escapeHtml, sanitizeHttpUrl } from '../utils/html';
import { icon } from './icons';

export interface ModalAction {
  label: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  href?: string;
  external?: boolean;
  onClick?: () => void | Promise<void>;
  closeOnClick?: boolean;
}

export interface ModalOptions {
  title: string;
  description?: string;
  bodyHtml?: string;
  actions?: ModalAction[];
}

export const WINDOWS_RELEASES_URL =
  'https://github.com/wilsonfrantine/dailyastra/releases/latest';

let activeBackdrop: HTMLElement | null = null;
let keydownBound = false;

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && activeBackdrop) {
    closeModal();
  }
}

export function closeModal(): void {
  if (!activeBackdrop) return;
  const el = activeBackdrop;
  activeBackdrop = null;
  el.classList.remove('open');
  document.body.style.overflow = '';
  window.setTimeout(() => {
    el.remove();
  }, 180);
}

export function openModal(options: ModalOptions): void {
  closeModal();

  if (!keydownBound) {
    window.addEventListener('keydown', handleKeydown);
    keydownBound = true;
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', options.title);

  const actions = options.actions ?? [{ label: 'Entendi', variant: 'primary' }];

  backdrop.innerHTML = `
    <div class="modal-card" role="document">
      <div class="modal-header">
        <div>
          <h2 class="modal-title">${escapeHtml(options.title)}</h2>
          ${options.description ? `<p class="modal-description">${escapeHtml(options.description)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-modal-close aria-label="Fechar">
          ${icon('x', 18)}
        </button>
      </div>
      ${options.bodyHtml ? `<div class="modal-body">${options.bodyHtml}</div>` : ''}
      <div class="modal-actions">
        ${actions
          .map((action, idx) => {
            const cls =
              action.variant === 'primary'
                ? 'btn btn-primary'
                : action.variant === 'danger'
                  ? 'btn btn-danger'
                  : action.variant === 'ghost'
                    ? 'btn btn-ghost'
                    : 'btn';
            const safeHref = action.href ? sanitizeHttpUrl(action.href) : null;
            if (safeHref) {
              const targetAttrs = action.external
                ? ' target="_blank" rel="noopener noreferrer"'
                : '';
              return `<a class="${cls}" href="${escapeHtml(safeHref)}" data-modal-action="${idx}"${targetAttrs}>${escapeHtml(action.label)}</a>`;
            }
            return `<button type="button" class="${cls}" data-modal-action="${idx}">${escapeHtml(action.label)}</button>`;
          })
          .join('')}
      </div>
    </div>
  `;

  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeModal();
    }
  });

  backdrop
    .querySelector<HTMLButtonElement>('[data-modal-close]')
    ?.addEventListener('click', () => closeModal());

  actions.forEach((action, idx) => {
    const el = backdrop.querySelector<HTMLElement>(`[data-modal-action="${idx}"]`);
    if (!el) return;
    el.addEventListener('click', () => {
      if (action.onClick) {
        void action.onClick();
      }
      if (action.closeOnClick !== false) {
        closeModal();
      }
    });
  });

  document.body.appendChild(backdrop);
  activeBackdrop = backdrop;
  document.body.style.overflow = 'hidden';

  window.requestAnimationFrame(() => {
    backdrop.classList.add('open');
    const focusTarget = backdrop.querySelector<HTMLElement>(
      '[data-modal-action="0"], [data-modal-close]',
    );
    focusTarget?.focus();
  });
}

export function openWindowsAppModal(): void {
  openModal({
    title: 'Aplicativo para Windows (.exe)',
    description:
      'Troque o plano de fundo todos os dias automaticamente, sem deixar o aplicativo aberto em segundo plano.',
    bodyHtml: `
      <p class="modal-note">
        A instalação é feita apenas para o seu usuário (sem pedir administrador) e usa o agendador nativo do Windows para renovar a foto uma vez por dia. Ao desinstalar, o DailyAstra remove a tarefa e restaura o seu papel de parede original.
      </p>
      <p class="modal-note" style="margin-top: 0.75rem; font-size: 0.84rem; opacity: 0.85;">
        Por ser um aplicativo gratuito sem certificado pago, o Windows SmartScreen pode exibir um aviso na primeira execução — basta clicar em <strong>Mais informações → Executar assim mesmo</strong>.
      </p>
    `,
    actions: [
      { label: 'Agora não', variant: 'ghost' },
      {
        label: 'Baixar instalador (.exe)',
        variant: 'primary',
        href: WINDOWS_RELEASES_URL,
        external: true,
      },
    ],
  });
}
