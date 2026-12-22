import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { applyMigrations } from './migrate.mjs';

const testDatabase = process.env.TEST_DATABASE_URL;
const enabled = testDatabase && process.env.TEST_APP_HTTP === '1';
const root = new URL('../', import.meta.url);
const cronSecret = 'isolated-application-test';

function mockBookFetch() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'adpick.co.kr') throw new Error('Unexpected Adpick request');
    if (url.hostname !== 'apis.yes24.com') return originalFetch(input, options);
    const query = url.searchParams.get('query');
    if (query === '장애') return new Response(null, { status: 503 });
    const book = {
      itemId: 42, title: '테스트 학습서', goodsType: '도서', goodsSortNm: '국내도서-중고등학습서-고등학교',
      salePrice: 14000, link: 'https://www.yes24.com/product/goods/42',
    };
    const items = query === '빈결과' ? [] : [book];
    return Response.json({ success: true, errorCode: null, data: { items } });
  };
}

async function startApplication(t, { booksOnly = false } = {}) {
  const schema = 'application_test_' + randomUUID().replaceAll('-', '');
  const database = new URL(testDatabase);
  database.searchParams.set('options', `-c search_path=${schema}`);
  const db = new Client({ connectionString: database.href });
  await db.connect();
  let next;
  t.after(async () => {
    try {
      if (next?.pid && next.exitCode === null && next.signalCode === null) {
        const exited = once(next, 'exit');
        next.kill();
        await exited;
      }
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await db.end();
    }
  });
  await db.query(`CREATE SCHEMA ${schema}`);
  await applyMigrations(database.href);

  const { rows: [listing] } = await db.query(`
    INSERT INTO product_listings (merchant_key, listing_key, category_id)
    SELECT 'test-merchant', 'test-product', id FROM categories WHERE name = '고정형 소파'
    RETURNING id, category_id
  `);
  await db.query(`
    INSERT INTO product_list_items (list_key, listing_id, product_name, affiliate_url, sale_price_krw)
    VALUES ('recommended', $1, '테스트용 소파', 'https://shop.example/product', 35000)
  `, [listing.id]);
  await db.query(`
    UPDATE product_lists SET snapshot_requested_at = now(), snapshot_expires_at = now() + interval '1 hour'
    WHERE list_key = 'recommended'
  `);
  const { rows: [study] } = await db.query("SELECT id FROM categories WHERE level = 3 AND name = '학습서'");

  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const contract = JSON.stringify({
    minimumIntervalSeconds: 60, retentionSeconds: 3600, responseFormat: 'complete-themed-array', priceCurrency: 'KRW',
    affiliateHosts: ['affiliate.example'],
    merchants: [{ host: 'shop.example', merchantKey: 'test-merchant', product: { pathPrefix: '/' }, categoryByListing: {} }],
  });
  const childEnv = {
    ...process.env,
    NODE_ENV: 'production',
    DATABASE_URL: database.href,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'isolated-application-test-secret-only',
    CRON_SECRET: cronSecret,
    ADPICK_ENABLED: '1',
    ADPICK_API_KEY: booksOnly ? 'unused-fake-adpick-key' : ' ',
    ADPICK_CONTRACT_JSON: contract,
    ADPICK_FAVORITES_ENABLED: '1',
    YES24_API_KEY: booksOnly ? 'fake-yes24-key' : ' ',
    YES24_CATEGORY_MAP_JSON: '{"국내도서-중고등학습서-고등학교":"학습서"}',
    YES24_FAVORITES_ENABLED: booksOnly ? '1' : '0',
    VERCEL: '0',
    VERCEL_ENV: booksOnly ? 'preview' : 'local',
  };
  if (booksOnly) delete childEnv.ADPICK_ENABLED;
  const preload = booksOnly
    ? ['--import', 'data:text/javascript;base64,' + Buffer.from(`(${mockBookFetch})()`).toString('base64')]
    : [];
  next = spawn(process.execPath, [
    ...preload,
    fileURLToPath(new URL('node_modules/next/dist/bin/next', root)), 'start', '--hostname', '127.0.0.1', '--port', String(port),
  ], {
    cwd: root,
    env: childEnv,
    stdio: 'ignore',
  });
  await once(next, 'spawn');

  let cookie = '';
  async function request(path, options = {}) {
    const headers = new Headers(options.headers);
    headers.set('Origin', origin);
    if (cookie) headers.set('Cookie', cookie);
    return fetch(origin + path, { ...options, headers, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  }

  for (let attempt = 0; attempt < 100; attempt++) {
    if (next.exitCode !== null) assert.fail('Built Next.js application exited during startup');
    const response = await request('/api/cron/adpick-sync').catch(() => null);
    if (response) {
      await response.body?.cancel();
      return {
        request, db, studyCategory: study.id,
        category: listing.category_id,
        useSession(response) {
          cookie = response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
        },
      };
    }
    await delay(50);
  }
  assert.fail('Built Next.js application did not start');
}

function favoriteFields(html) {
  const form = html.match(/<form\b[^>]*class="favorite-action"[^>]*>([\s\S]*?)<\/form>/)?.[1];
  assert.ok(form, 'Expected a favorite form');
  const fields = new FormData();
  for (const match of form.matchAll(/<input\b[^>]*>/g)) {
    const name = /\bname="([^"]*)"/.exec(match[0])?.[1];
    const value = /\bvalue="([^"]*)"/.exec(match[0])?.[1] ?? '';
    if (name) fields.append(name, value.replaceAll('&amp;', '&').replaceAll('&quot;', '"'));
  }
  return fields;
}

test('production pages and public APIs support search, email sessions, favorites, and cron access', {
  skip: !enabled && 'requires a production build, TEST_DATABASE_URL and TEST_APP_HTTP=1',
}, async (t) => {
  const { request, db, category, useSession } = await startApplication(t);
  const search = `/search?category=${category}`;
  const favorites = '/account/favorites';
  const home = await (await request('/')).text();
  assert.match(home, /추천 상품/);
  assert.doesNotMatch(home, /class="nav-favorites"/);
  assert.match(home, /핫딜/);
  assert.match(home, /테스트용 소파/);
  assert.match(home, /35,000원/);
  assert.match(home, /https:\/\/shop\.example\/product/);

  const results = await (await request(search)).text();
  assert.match(results, /테스트용 소파/);
  assert.match(results, /로그인하고 찜하기/);
  assert.match(await (await request('/search?browse=1')).text(), /테스트용 소파/);
  const emptySubmission = await (await request('/search?q=&category=')).text();
  assert.match(emptySubmission, /테스트용 소파/);
  assert.doesNotMatch(emptySubmission, /검색어를 입력하거나 카테고리를 선택해 주세요/);
  const emptyCategory = await (await request('/search?category=86')).text();
  assert.match(emptyCategory, /href="\/search\?browse=1"[^>]*>검색 조건 초기화<\/a>/);
  assert.match(await (await request('/search?q=테스트용')).text(), /테스트용 소파/);
  assert.match(await (await request('/search?q=a&q=b')).text(), /120자 이하로 한 번만/);
  assert.match(await (await request('/search?category=abc')).text(), /등록된 카테고리를 선택/);
  const anonymous = await request(favorites + '?page=2');
  assert.equal(anonymous.status, 307);
  assert.equal(anonymous.headers.get('location'), '/login?returnTo=%2Faccount%2Ffavorites%3Fpage%3D2');
  assert.match(await (await request('/login')).text(), /current-password/);
  assert.match(await (await request('/signup')).text(), /new-password/);

  async function auth(path, status, body) {
    const response = await request('/api/auth/' + path, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('cache-control'), 'no-store', path);
    return response;
  }

  await auth('list-sessions', 404);
  assert.equal(await (await auth('get-session', 200)).json(), null);
  await auth('sign-up/email', 400, { name: '', email: 'test@example.test', password: 'valid-test-password' });
  const credentials = { email: 'test@example.test', password: 'valid-test-password' };
  const signup = await auth('sign-up/email', 200, { ...credentials, name: '테스트 사용자' });
  useSession(signup);
  assert.equal(Object.hasOwn(await signup.json(), 'token'), false);
  const session = await (await auth('get-session', 200)).json();
  assert.equal(session.user.email, credentials.email);
  assert.match(await (await request('/')).text(), /class="nav-favorites"/);
  assert.equal(Object.hasOwn(session.session, 'token'), false);
  const signedInPage = await request('/login?returnTo=' + encodeURIComponent(search));
  assert.equal(signedInPage.status, 307);
  assert.equal(signedInPage.headers.get('location'), search);

  async function submitFavorite(path) {
    const form = favoriteFields(await (await request(path)).text());
    const response = await request(path, { method: 'POST', body: form });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), path);
  }

  await submitFavorite(search);
  const saved = await (await request(favorites)).text();
  assert.match(saved, /테스트용 소파/);
  assert.match(saved, /총 1개 \(1 \/ 1 페이지\)/);
  await submitFavorite(favorites);
  assert.match(await (await request(favorites)).text(), /아직 찜한 상품이 없습니다/);

  await db.query(`INSERT INTO user_favorites (user_id, provider, item_scope, item_key)
    SELECT $1, 'adpick', 'fixture', 'expired-' || id FROM generate_series(1, 9) AS id`, [session.user.id]);
  const secondPage = await (await request(favorites + '?page=2')).text();
  assert.match(secondPage, /총 9개 \(2 \/ 2 페이지\)/);
  assert.match(secondPage, /현재 상품 정보를 확인할 수 없음/);
  assert.equal((await request(favorites + '?page=3')).headers.get('location'), favorites + '?page=2');

  await auth('sign-out', 200, {});
  assert.equal(await (await auth('get-session', 200)).json(), null);
  const signin = await auth('sign-in/email', 200, credentials);
  useSession(signin);
  assert.equal(Object.hasOwn(await signin.json(), 'token'), false);
  assert.equal((await (await auth('get-session', 200)).json()).user.email, credentials.email);

  const denied = await request('/api/cron/adpick-sync');
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await denied.json(), { status: 'unauthorized' });
  const cron = await request('/api/cron/adpick-sync', { headers: { Authorization: 'Bearer ' + cronSecret } });
  assert.equal(cron.status, 503);
  assert.equal(cron.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await cron.json(), { status: 'provider-disabled' });
});

test('a Vercel deployment can search and favorite books with Adpick disabled', {
  skip: !enabled && 'requires a production build, TEST_DATABASE_URL and TEST_APP_HTTP=1',
}, async (t) => {
  const { request, db, category, studyCategory, useSession } = await startApplication(t, { booksOnly: true });
  const home = await (await request('/')).text();
  assert.match(home, /예스24 도서 검색/);
  assert.doesNotMatch(home, /테스트용 소파|추천 상품|핫딜|고정형 소파/);

  const search = '/search?' + new URLSearchParams({ q: '학습', category: studyCategory });
  const books = await (await request(search)).text();
  assert.match(books, /14,000원/);
  assert.match(books, /https:\/\/www\.yes24\.com\/product\/goods\/42/);
  assert.match(books, /로그인하고 찜하기/);
  assert.doesNotMatch(books, /테스트용 소파/);
  assert.match(await (await request('/search?category=' + studyCategory)).text(), /도서명이나 저자 이름을 입력/);
  assert.match(await (await request('/search?category=' + category)).text(), /등록된 카테고리를 선택/);
  const unavailable = await (await request('/search?q=장애&category=' + studyCategory)).text();
  assert.match(unavailable, /예스24 도서를 불러오지 못했습니다/);
  assert.match(unavailable, /전체 카테고리에서 다시 검색/);
  assert.doesNotMatch(unavailable, /조건에 맞는 상품이나 도서를 찾지 못했습니다/);
  assert.match(await (await request('/search?q=빈결과')).text(), /조건에 맞는 상품이나 도서를 찾지 못했습니다/);

  const signup = await request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '도서 검증 사용자', email: 'reader@example.test', password: 'fixture-reader-password' }),
  });
  assert.equal(signup.status, 200);
  useSession(signup);

  const favorites = '/account/favorites';
  for (const path of [search, favorites]) {
    const form = favoriteFields(await (await request(path)).text());
    assert.equal((await request(path, { method: 'POST', body: form })).status, 303);
  }
  assert.match(await (await request(favorites)).text(), /아직 찜한 상품이 없습니다/);

  const denied = await request('/api/cron/adpick-sync');
  assert.equal(denied.status, 401);
  const cron = await request('/api/cron/adpick-sync', { headers: { Authorization: 'Bearer ' + cronSecret } });
  assert.equal(cron.status, 200);
  assert.deepEqual(await cron.json(), { status: 'provider-disabled' });
  const { rows: [status] } = await db.query('SELECT count(*)::int AS reservations FROM product_lists WHERE last_reserved_at IS NOT NULL');
  assert.equal(status.reservations, 0);
});
