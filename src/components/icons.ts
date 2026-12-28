export type IconName =
  | 'star'
  | 'starFilled'
  | 'frame'
  | 'download'
  | 'expand'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'sliders'
  | 'shuffle'
  | 'calendar'
  | 'copy'
  | 'external'
  | 'trash'
  | 'x'
  | 'monitor'
  | 'sparkles'
  | 'check'
  | 'globe'
  | 'windows';

const ICON_PATHS: Record<IconName, string> = {
  star: '<path d="M12 3.2l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 16.57 6.76 19.33l1-5.84-4.24-4.13 5.86-.85L12 3.2z"/>',
  starFilled:
    '<path fill="currentColor" stroke="currentColor" d="M12 3.2l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 16.57 6.76 19.33l1-5.84-4.24-4.13 5.86-.85L12 3.2z"/>',
  frame:
    '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5.2-5.2a1.2 1.2 0 0 0-1.7 0L6.5 19.5"/>',
  download:
    '<path d="M12 3.5v11.5"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4.5 18.5h15"/>',
  expand:
    '<path d="M14.5 4.5h5v5"/><path d="M9.5 19.5h-5v-5"/><path d="M19.5 4.5L13.5 10.5"/><path d="M4.5 19.5l6-6"/>',
  chevronLeft: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chevronRight: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  chevronDown: '<path d="M6.5 9.5L12 15l5.5-5.5"/>',
  sliders:
    '<path d="M4 7h10M18 7h2M14 5v4M4 12h4M12 12h8M8 10v4M4 17h12M20 17h0M16 15v4"/>',
  shuffle:
    '<path d="M16.5 4.5h3v3"/><path d="M4 19.5l5.5-5.5"/><path d="M19.5 4.5l-6.2 6.2"/><path d="M16.5 16.5h3v3"/><path d="M4 4.5l15.5 15"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M8 3v4M16 3v4M3.5 9.5h17"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  external:
    '<path d="M14 4.5h5.5V10"/><path d="M10.5 13.5l9-9"/><path d="M19 13.5v4a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>',
  trash:
    '<path d="M4.5 6.5h15"/><path d="M9.5 6.5V4.8a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3v1.7"/><path d="M6.5 6.5l.8 12.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8l.8-12.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  monitor:
    '<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 17v3.5"/>',
  sparkles:
    '<path d="M12 3.5l1.5 4.8 4.8 1.5-4.8 1.5L12 16l-1.5-4.7-4.8-1.5 4.8-1.5L12 3.5z"/><path d="M18.5 15.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3.5 12h17"/><path d="M12 3a13.5 13.5 0 0 1 0 18 13.5 13.5 0 0 1 0-18"/>',
  windows:
    '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="0.8" fill="currentColor" stroke="none"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="0.8" fill="currentColor" stroke="none"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="0.8" fill="currentColor" stroke="none"/><rect x="13" y="13" width="7.5" height="7.5" rx="0.8" fill="currentColor" stroke="none"/>',
};

export function icon(name: IconName, size = 16, className = ''): string {
  const cls = className ? `ui-icon ${className}` : 'ui-icon';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}
