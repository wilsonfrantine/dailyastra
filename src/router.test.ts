import { describe, expect, it } from 'vitest';
import { formatRouteHash, parseHashRoute } from './router';

describe('router', () => {
  it('parses home routes', () => {
    expect(parseHashRoute('')).toEqual({ name: 'home' });
    expect(parseHashRoute('#/')).toEqual({ name: 'home' });
    expect(parseHashRoute('#/date/2026-12-26')).toEqual({
      name: 'home',
      date: '2026-12-26',
    });
    expect(parseHashRoute('#/date/invalid')).toEqual({ name: 'home' });
  });

  it('parses wallpaper route with optional date query param', () => {
    expect(parseHashRoute('#/wallpaper')).toEqual({ name: 'wallpaper' });
    expect(parseHashRoute('#/wallpaper?date=2025-07-14')).toEqual({
      name: 'wallpaper',
      date: '2025-07-14',
    });
    expect(parseHashRoute('#/wallpaper?date=bad')).toEqual({
      name: 'wallpaper',
    });
  });

  it('parses favorites, settings, and unknown routes', () => {
    expect(parseHashRoute('#/favorites')).toEqual({ name: 'favorites' });
    expect(parseHashRoute('#/favorites?tab=recent')).toEqual({
      name: 'favorites',
      tab: 'recent',
    });
    expect(parseHashRoute('#/favorites?tab=other')).toEqual({
      name: 'favorites',
    });
    expect(parseHashRoute('#/settings')).toEqual({ name: 'settings' });
    expect(parseHashRoute('#/unknown/path')).toEqual({ name: 'home' });
  });

  it('formats route hashes accurately', () => {
    expect(formatRouteHash({ name: 'home' })).toBe('#/');
    expect(formatRouteHash({ name: 'home', date: '2026-12-26' })).toBe(
      '#/date/2026-12-26',
    );
    expect(formatRouteHash({ name: 'wallpaper' })).toBe('#/wallpaper');
    expect(formatRouteHash({ name: 'wallpaper', date: '2026-12-26' })).toBe(
      '#/wallpaper?date=2026-12-26',
    );
    expect(formatRouteHash({ name: 'favorites' })).toBe('#/favorites');
    expect(formatRouteHash({ name: 'favorites', tab: 'recent' })).toBe(
      '#/favorites?tab=recent',
    );
    expect(formatRouteHash({ name: 'settings' })).toBe('#/settings');
  });
});
