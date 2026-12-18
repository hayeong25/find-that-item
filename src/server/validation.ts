export function isPostgresUrl(value?: string): boolean {
  const protocol = value && URL.parse(value)?.protocol;
  return protocol === 'postgres:' || protocol === 'postgresql:';
}

export const maxPostgresBigint = 9_223_372_036_854_775_807n;

export function isCatalogId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= maxPostgresBigint;
}

export function authOrigin(value: string, allowLoopback: boolean): URL | null {
  const url = URL.parse(value);
  if (!url || url.pathname !== '/' || url.username || url.password || url.search || url.hash) return null;
  if (url.protocol === 'https:') return url;
  return allowLoopback && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    ? url
    : null;
}

export function jsonObject(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function httpsUrl(value: unknown): URL | null {
  const url = typeof value === 'string' ? URL.parse(value) : null;
  return url?.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
}
