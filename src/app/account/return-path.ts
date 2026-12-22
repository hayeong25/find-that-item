const favoritesRoute = '/account/favorites';
const allowedReturnRoutes = new Set(['/', '/search', favoritesRoute]);
const returnUrlBase = 'https://app.invalid';

export function favoritesPageNumber(value: unknown): number {
  return typeof value === 'string' && /^[1-9][0-9]{0,8}$/.test(value) ? Number(value) : 1;
}

export function favoritesPath(page: number): string {
  return page > 1 ? `${favoritesRoute}?page=${page}` : favoritesRoute;
}

export function safeReturnPath(value: unknown) {
  // A valid 120-character Korean query can take 1,080 encoded characters.
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/')) return '/';
  if (value.startsWith('//') || value.split('?')[0].includes('\\')) return '/';

  const returnUrl = URL.parse(value, returnUrlBase);
  if (!returnUrl || returnUrl.origin !== returnUrlBase || !allowedReturnRoutes.has(returnUrl.pathname)) return '/';

  if (returnUrl.pathname === favoritesRoute) {
    const pageValues = returnUrl.searchParams.getAll('page');
    const pageNumber = favoritesPageNumber(pageValues.length === 1 ? pageValues[0] : undefined);
    return favoritesPath(pageNumber);
  }
  return returnUrl.pathname === '/search' ? `/search${returnUrl.search}` : returnUrl.pathname;
}

export function authBackPath(value: unknown) {
  const path = safeReturnPath(value);
  return path.split('?')[0] === favoritesRoute ? '/' : path;
}

export function loginHref(returnTo: string, backTo?: string) {
  const query = new URLSearchParams({ returnTo: safeReturnPath(returnTo) });
  if (backTo !== undefined) query.set('backTo', authBackPath(backTo));
  return `/login?${query}`;
}
