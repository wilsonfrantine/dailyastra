import { t } from '../i18n';
import type { RuntimeTarget, WallpaperPermissionState } from '../platform/types';
import type { AppRoute } from '../router';

export interface NavbarState {
  route: AppRoute;
  runtime: RuntimeTarget;
  wallpaperPermission: WallpaperPermissionState;
  favoritesCount: number;
}

export function renderNavbar(container: HTMLElement, state: NavbarState): void {
  const msg = t().nav;
  const countBadge =
    state.favoritesCount > 0
      ? `<span class="nav-count">${state.favoritesCount}</span>`
      : '';

  container.className = 'navbar';
  container.innerHTML = `
    <div class="navbar-inner">
      <a class="brand" href="#/">
        <img src="./icons/favicon.svg" alt="" />
        <span>DailyAstra</span>
      </a>
      <nav class="nav-links" aria-label="${msg.ariaLabel}">
        <a class="nav-link ${state.route.name === 'home' ? 'active' : ''}" href="#/">
          ${msg.explore}
        </a>
        <a class="nav-link ${state.route.name === 'wallpaper' ? 'active' : ''}" href="#/wallpaper">
          ${msg.wallpaper}
        </a>
        <a class="nav-link ${state.route.name === 'favorites' ? 'active' : ''}" href="#/favorites">
          ${msg.favorites}${countBadge}
        </a>
        <a class="nav-link ${state.route.name === 'settings' ? 'active' : ''}" href="#/settings">
          ${msg.settings}
        </a>
      </nav>
    </div>
  `;
}
