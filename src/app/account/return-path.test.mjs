import assert from 'node:assert/strict';
import test from 'node:test';
import { authBackPath, favoritesPageNumber, loginHref, safeReturnPath } from './return-path.ts';
import { authInputLimits, validAuthInput } from './auth-input.ts';

test('login returns to an allowed search with its keyword and category intact', () => {
  const searchPath = '/search?q=%EB%8F%84%EC%84%9C&category=42';
  assert.equal(safeReturnPath(searchPath), searchPath);
  assert.equal(new URL(loginHref(searchPath), 'https://test.invalid').searchParams.get('returnTo'), searchPath);
  assert.equal(safeReturnPath('/account/favorites'), '/account/favorites');
  const longSearch = '/search?' + new URLSearchParams({ q: '한'.repeat(120), category: '42' });
  assert.equal(new URL(loginHref(longSearch), 'https://test.invalid').searchParams.get('returnTo'), longSearch);
});

test('login return rejects external URLs, alternate separators and unapproved internal routes', () => {
  for (const path of ['//example.com/search', 'https://example.com/search', '/\\example.com/search', '/api/auth/sign-out', '/login']) {
    assert.equal(safeReturnPath(path), '/');
  }
});

test('authentication cancellation preserves public search parameters and never returns a guest to favorites', () => {
  const origin = '/search?q=keyboard&category=86&source=merchant&sort=price-asc';
  const url = new URL(loginHref('/account/favorites', origin), 'https://test.invalid');
  assert.equal(url.searchParams.get('returnTo'), '/account/favorites');
  assert.equal(authBackPath(url.searchParams.get('backTo')), origin);
  for (const invalid of [undefined, '//example.com', '/account/favorites?page=2', '/signup']) {
    assert.equal(authBackPath(invalid), '/');
  }
});

test('favorites page survives login and strips unrelated or invalid query parameters', () => {
  assert.equal(safeReturnPath('/account/favorites?page=2&extra=1'), '/account/favorites?page=2');
  assert.equal(safeReturnPath('/account/favorites?page=2&page=3'), '/account/favorites');
  assert.equal(new URL(loginHref('/account/favorites?page=3'), 'https://test.invalid').searchParams.get('returnTo'), '/account/favorites?page=3');
  for (const value of ['0', '02', '1e3', '9999999999', ['1', '2']]) {
    assert.equal(favoritesPageNumber(value), 1);
  }
});

test('email auth input limits apply to direct requests as well as the client form', () => {
  const data = { name: 'a'.repeat(authInputLimits.name), email: 'fixture@example.test', password: 'fixture-password' };
  assert.equal(validAuthInput('/sign-up/email', data), true);
  assert.equal(validAuthInput('/sign-up/email', { ...data, name: `${data.name}a` }), false);
  assert.equal(validAuthInput('/sign-up/email', { ...data, name: '\t  ' }), false);
  assert.equal(validAuthInput('/sign-in/email', { ...data, password: 'x'.repeat(authInputLimits.password + 1) }), false);
  assert.equal(validAuthInput('/sign-out', null), true);
});
