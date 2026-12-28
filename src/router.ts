export type AppRoute =
  | { name: 'home'; date?: string }
  | { name: 'wallpaper'; date?: string }
  | { name: 'favorites'; tab?: 'favorites' | 'recent' }
  | { name: 'settings' };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseHashRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#/, '').trim();
  if (!cleaned || cleaned === '/') {
    return { name: 'home' };
  }

  const [rawPath, rawQuery = ''] = cleaned.split('?');
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const normalizedPath = path.length > 1 ? path.replace(/\/+$/, '') : path;

  if (normalizedPath === '/') {
    return { name: 'home' };
  }

  if (normalizedPath.startsWith('/date/')) {
    const date = normalizedPath.slice('/date/'.length);
    if (ISO_DATE_RE.test(date)) {
      return { name: 'home', date };
    }
    return { name: 'home' };
  }

  if (normalizedPath === '/wallpaper') {
    const params = new URLSearchParams(rawQuery);
    const dateParam = params.get('date')?.trim();
    if (dateParam && ISO_DATE_RE.test(dateParam)) {
      return { name: 'wallpaper', date: dateParam };
    }
    return { name: 'wallpaper' };
  }

  if (normalizedPath === '/favorites') {
    const params = new URLSearchParams(rawQuery);
    const tabParam = params.get('tab')?.trim();
    if (tabParam === 'recent') {
      return { name: 'favorites', tab: 'recent' };
    }
    return { name: 'favorites' };
  }

  if (normalizedPath === '/settings') {
    return { name: 'settings' };
  }

  return { name: 'home' };
}

export function formatRouteHash(route: AppRoute): string {
  switch (route.name) {
    case 'home':
      return route.date ? `#/date/${route.date}` : '#/';
    case 'wallpaper':
      return route.date ? `#/wallpaper?date=${route.date}` : '#/wallpaper';
    case 'favorites':
      return route.tab === 'recent' ? '#/favorites?tab=recent' : '#/favorites';
    case 'settings':
      return '#/settings';
  }
}

export function navigateTo(route: AppRoute): void {
  const target = formatRouteHash(route);
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}
