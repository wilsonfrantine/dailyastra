import { describe, expect, it } from 'vitest';
import { buildApodDownloadFilename } from './download';

describe('download helper', () => {
  it('builds a clean filename from date and URL extension', () => {
    expect(
      buildApodDownloadFilename(
        '2026-12-26',
        'https://assets.science.nasa.gov/content/dam/test/image.jpeg?w=1200',
      ),
    ).toBe('dailyastra-2026-12-26.jpg');
    expect(
      buildApodDownloadFilename(
        '2025-01-05',
        'https://apod.nasa.gov/apod/image/2501/nebula.png',
      ),
    ).toBe('dailyastra-2025-01-05.png');
    expect(
      buildApodDownloadFilename(
        '../invalid',
        'https://apod.nasa.gov/apod/image/2501/noext',
      ),
    ).toBe('dailyastra-imagem.jpg');
  });
});
