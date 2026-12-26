import {
  DEFAULT_BLUR_BACKDROP_OPTIONS,
  type BlurBackdropOptions,
} from '../platform/types';
import { showToast } from '../components/toast';
import { sanitizeHttpUrl } from './html';

function inferFileExtension(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? '';
  const match = clean.match(/\.(jpg|jpeg|png|webp|gif|bmp)$/i);
  if (!match) return 'jpg';
  const ext = match[1].toLowerCase();
  return ext === 'jpeg' ? 'jpg' : ext;
}

export function buildApodDownloadFilename(date: string, url: string): string {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'imagem';
  const ext = inferFileExtension(url);
  return `dailyastra-${safeDate}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Baixa a imagem diretamente (contornando a restrição do navegador para
 * links cross-origin com atributo `download`). No runtime desktop com suporte
 * nativo, delega ao backend para evitar limitações do WebView2.
 */
export async function downloadApodImage(
  rawUrl: string,
  date: string,
): Promise<boolean> {
  const safeUrl = sanitizeHttpUrl(rawUrl);
  if (!safeUrl) {
    showToast('Não foi possível acessar o endereço desta imagem.', 'warning');
    return false;
  }

  const filename = buildApodDownloadFilename(date, safeUrl);

  // Caminho nativo opcional quando rodando dentro do Tauri desktop
  const win =
    typeof window !== 'undefined'
      ? (window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
          };
        })
      : undefined;

  if (typeof win?.__TAURI_INTERNALS__?.invoke === 'function') {
    try {
      const result = await win.__TAURI_INTERNALS__.invoke<{
        ok?: boolean;
        message?: string;
      }>('wallpaper_download_image', {
        url: safeUrl,
        date,
      });
      if (result?.ok) {
        showToast(result.message ?? `Imagem salva: ${filename}`, 'success');
        return true;
      }
      if (result?.message) {
        showToast(result.message, 'warning');
        return false;
      }
    } catch {
      // Cai para download via blob caso o comando ainda não esteja disponível
    }
  }

  try {
    const response = await fetch(safeUrl, { mode: 'cors' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    triggerBlobDownload(blob, filename);
    showToast(`Download iniciado: ${filename}`, 'success');
    return true;
  } catch {
    showToast(
      'Abrimos a imagem em uma nova aba. Clique com o botão direito e escolha "Salvar imagem como...".',
      'info',
    );
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
    return false;
  }
}

function getTargetWallpaperSize(): { width: number; height: number } {
  const screenW =
    typeof window !== 'undefined' && window.screen?.width
      ? window.screen.width * (window.devicePixelRatio || 1)
      : 1920;
  if (screenW >= 2800) return { width: 3840, height: 2160 };
  if (screenW >= 2200) return { width: 2560, height: 1440 };
  return { width: 1920, height: 1080 };
}

/**
 * Compõe e baixa uma imagem 16:9 no navegador com fundo desfocado + foto
 * original inteira e centralizada. Caso o servidor bloqueie leitura em canvas,
 * cai automaticamente para o download da imagem original.
 */
export async function downloadBlurredBackdropWallpaper(
  rawUrl: string,
  date: string,
  options: BlurBackdropOptions = DEFAULT_BLUR_BACKDROP_OPTIONS,
): Promise<boolean> {
  const safeUrl = sanitizeHttpUrl(rawUrl);
  if (!safeUrl) {
    showToast('Não foi possível acessar o endereço desta imagem.', 'warning');
    return false;
  }

  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'imagem';
  const filename = `dailyastra-${safeDate}-wallpaper.jpg`;

  const featherRatio = Math.max(0, Math.min(0.24, options.featherPercent / 100));
  const blurFactor = Math.max(0, Math.min(60, options.blurAmount));
  const brightness = Math.max(0, Math.min(1, options.backdropBrightness / 100));
  const zoomScale = Math.max(1, Math.min(2, options.zoom / 100));
  const posXRatio = Math.max(-1, Math.min(1, options.positionX / 100));
  const posYRatio = Math.max(-1, Math.min(1, options.positionY / 100));

  // Caminho nativo quando rodando dentro do Tauri desktop (salva direto em Downloads)
  const win =
    typeof window !== 'undefined'
      ? (window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
          };
        })
      : undefined;

  if (typeof win?.__TAURI_INTERNALS__?.invoke === 'function') {
    try {
      const result = await win.__TAURI_INTERNALS__.invoke<{
        ok?: boolean;
        message?: string;
      }>('wallpaper_download_image', {
        url: safeUrl,
        date,
        blurOptions: options,
      });
      if (result?.ok) {
        showToast(result.message ?? `Papel de parede salvo: ${filename}`, 'success');
        return true;
      }
      if (result?.message) {
        showToast(result.message, 'warning');
        return false;
      }
    } catch {
      // Cai para download via canvas caso o comando ainda não esteja disponível
    }
  }

  try {
    const response = await fetch(safeUrl, { mode: 'cors' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const sourceBlob = await response.blob();
    const objectUrl = URL.createObjectURL(sourceBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Falha ao carregar imagem'));
        el.src = objectUrl;
      });

      const { width: canvasW, height: canvasH } = getTargetWallpaperSize();
      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D indisponível');

      // 1) Fundo desfocado contínuo sobre preto (brightness=0 => preto puro)
      ctx.save();
      ctx.fillStyle = '#050507';
      ctx.fillRect(0, 0, canvasW, canvasH);
      if (brightness > 0) {
        const coverScale =
          Math.max(canvasW / img.naturalWidth, canvasH / img.naturalHeight) * 1.18;
        const bgW = img.naturalWidth * coverScale;
        const bgH = img.naturalHeight * coverScale;
        const bgX = (canvasW - bgW) / 2;
        const bgY = (canvasH - bgH) / 2;
        const blurPx = Math.round(blurFactor * (canvasW / 1000));
        ctx.filter = `blur(${blurPx}px) saturate(1.28) brightness(${brightness.toFixed(2)})`;
        ctx.drawImage(img, bgX, bgY, bgW, bgH);
      }
      ctx.restore();

      // 2) Foto original com zoom, posição horizontal/vertical e bordas suavizadas
      const containScale = Math.min(
        canvasW / img.naturalWidth,
        canvasH / img.naturalHeight,
      );
      const fgW = Math.round(img.naturalWidth * containScale * zoomScale);
      const fgH = Math.round(img.naturalHeight * containScale * zoomScale);
      const extraX = canvasW - fgW;
      const extraY = canvasH - fgH;
      const fgX = Math.round((extraX / 2) * (1 + posXRatio));
      const fgY = Math.round((extraY / 2) * (1 + posYRatio));

      const fgCanvas = document.createElement('canvas');
      fgCanvas.width = fgW;
      fgCanvas.height = fgH;
      const fgCtx = fgCanvas.getContext('2d');
      if (!fgCtx) throw new Error('Canvas 2D auxiliar indisponível');

      fgCtx.imageSmoothingEnabled = true;
      fgCtx.imageSmoothingQuality = 'high';
      fgCtx.drawImage(img, 0, 0, fgW, fgH);

      if (featherRatio > 0) {
        fgCtx.globalCompositeOperation = 'destination-in';
        const hasSideMargins = fgW < canvasW - 2;
        const hasVerticalMargins = fgH < canvasH - 2;

        if (hasSideMargins) {
          const hGrad = fgCtx.createLinearGradient(0, 0, fgW, 0);
          hGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
          hGrad.addColorStop(featherRatio, 'rgba(0, 0, 0, 1)');
          hGrad.addColorStop(1 - featherRatio, 'rgba(0, 0, 0, 1)');
          hGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          fgCtx.fillStyle = hGrad;
          fgCtx.fillRect(0, 0, fgW, fgH);
        }

        if (hasVerticalMargins) {
          const vGrad = fgCtx.createLinearGradient(0, 0, 0, fgH);
          vGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
          vGrad.addColorStop(featherRatio, 'rgba(0, 0, 0, 1)');
          vGrad.addColorStop(1 - featherRatio, 'rgba(0, 0, 0, 1)');
          vGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          fgCtx.fillStyle = vGrad;
          fgCtx.fillRect(0, 0, fgW, fgH);
        }
      }

      ctx.drawImage(fgCanvas, fgX, fgY);

      const outputBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.93),
      );
      if (!outputBlob) throw new Error('Falha ao gerar arquivo JPEG');

      triggerBlobDownload(outputBlob, filename);
      showToast(
        `Papel de parede (${canvasW}×${canvasH}) salvo: ${filename}`,
        'success',
      );
      return true;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return downloadApodImage(safeUrl, date);
  }
}
