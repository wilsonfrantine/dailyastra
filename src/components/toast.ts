export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  kind?: ToastKind;
  durationMs?: number;
  action?: ToastAction;
}

let containerEl: HTMLElement | null = null;

function ensureContainer(): HTMLElement {
  if (containerEl && document.body.contains(containerEl)) {
    return containerEl;
  }
  containerEl = document.createElement('div');
  containerEl.className = 'toast-container';
  containerEl.setAttribute('role', 'status');
  containerEl.setAttribute('aria-live', 'polite');
  document.body.appendChild(containerEl);
  return containerEl;
}

export function showToast(
  message: string,
  kindOrOptions: ToastKind | ToastOptions = 'info',
  durationMs = 4200,
): void {
  const opts: ToastOptions =
    typeof kindOrOptions === 'string'
      ? { kind: kindOrOptions, durationMs }
      : kindOrOptions;

  const kind = opts.kind ?? 'info';
  const duration = opts.durationMs ?? (opts.action ? 5600 : 4200);

  const container = ensureContainer();
  const el = document.createElement('div');
  el.className = `toast ${kind}`;

  const textEl = document.createElement('span');
  textEl.className = 'toast-message';
  textEl.textContent = message;
  el.appendChild(textEl);

  let dismissed = false;
  const dismiss = (): void => {
    if (dismissed) return;
    dismissed = true;
    el.classList.remove('visible');
    window.setTimeout(() => {
      el.remove();
    }, 180);
  };

  if (opts.action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = opts.action.label;
    btn.addEventListener('click', () => {
      opts.action?.onClick();
      dismiss();
    });
    el.appendChild(btn);
  }

  container.appendChild(el);
  window.requestAnimationFrame(() => {
    el.classList.add('visible');
  });

  window.setTimeout(dismiss, duration);
}
