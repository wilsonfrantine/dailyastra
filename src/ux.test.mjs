import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const UI_FILES = [
  'components/navbar.ts',
  'components/lightbox.ts',
  'components/modal.ts',
  'views/homeView.ts',
  'views/wallpaperView.ts',
  'views/favoritesView.ts',
  'views/settingsView.ts',
];

const FORBIDDEN_TECHNICAL_JARGON = [
  'localStorage',
  '__TAURI_INTERNALS__',
  'TauriWallpaperBridge',
  'apod-basic',
  'web-pwa',
  'tauri-desktop',
  'TAURI_COMMANDS',
  'Fase 1',
  'Fase 2',
  'Service Worker',
];

const NATIVE_DIALOG_PATTERNS = [
  /\bwindow\.alert\s*\(/,
  /\bwindow\.confirm\s*\(/,
  /\bwindow\.prompt\s*\(/,
];

describe('UX philosophy guardrails', () => {
  it('avoids native browser dialogs across UI files', () => {
    for (const relPath of UI_FILES) {
      const content = fs.readFileSync(path.join(HERE, relPath), 'utf8');
      for (const pattern of NATIVE_DIALOG_PATTERNS) {
        expect(pattern.test(content), `${relPath} matches ${pattern}`).toBe(
          false,
        );
      }
    }
  });

  it('keeps technical jargon out of visible UI files', () => {
    for (const relPath of UI_FILES) {
      const content = fs.readFileSync(path.join(HERE, relPath), 'utf8');
      for (const term of FORBIDDEN_TECHNICAL_JARGON) {
        expect(
          content.includes(term),
          `${relPath} should not contain "${term}"`,
        ).toBe(false);
      }
    }
  });

  it('keeps docs/UX_PHILOSOPHY.md present', () => {
    const uxPath = path.resolve(HERE, '..', 'docs', 'UX_PHILOSOPHY.md');
    expect(fs.existsSync(uxPath)).toBe(true);
  });
});
