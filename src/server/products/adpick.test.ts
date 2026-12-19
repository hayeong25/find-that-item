import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { GET } from '../../app/api/cron/adpick-sync/route.ts';
import { cleanupAdpick, recoverAdpick, reserveAdpick } from './adpick-repository.ts';
import { createAdpickClient, parseAdpickContract, parseAdpickResponse, type AdpickResponse } from './adpick.ts';
import { synchronizeAdpick } from './sync-adpick.ts';

function config(categoryId = '103') {
  return JSON.stringify({
    minimumIntervalSeconds: 60,
    retentionSeconds: 600,
    responseFormat: 'complete-themed-array',
    priceCurrency: 'KRW',
    affiliateHosts: ['affiliate.example'],
    merchants: [{
      host: 'shop.example',
      merchantKey: 'example-shop',
      product: { pathPrefix: '/products/' },
      variantQuery: 'quantity',
      categoryByListing: { 'product:42:variant:six': categoryId },
    }],
  });
}

function link(target: string, host = 'affiliate.example') {
  return `https://${host}/apis/goshopping.php?affid=fixture&url=${encodeURIComponent(target)}`;
}

const fixtureProduct = {
  product_name: '새우만두 200g, 6개',
  mall: 'shop.example',
  buyurl: link('https://shop.example/products/42?quantity=six'),
  photo: 'https://images.example/product.png',
  price_sale: '26,340',
};
const theme = (...list: unknown[]) => [{ title: '목록', description: '모의 상품 목록', list }];

test('Adpick approves mapped sale units, preserves the original URL, and treats unverified prices or images as missing', () => {
  const contract = parseAdpickContract(config());
  assert.throws(() => parseAdpickContract(config().replace('"minimumIntervalSeconds":60', '"minimumIntervalSeconds":59')));
  const parsed = parseAdpickResponse(theme(fixtureProduct, fixtureProduct), contract);
  assert.deepEqual(parsed, [{
    merchantKey: 'example-shop',
    listingKey: 'product:42:variant:six',
    categoryId: '103',
    name: fixtureProduct.product_name,
    affiliateUrl: fixtureProduct.buyurl,
    imageUrl: fixtureProduct.photo,
    priceKrw: '26340',
  }]);
  for (const price_sale of ['0', '1,23', '₩100', 'USD 100', '9223372036854775808', null]) {
    const [item] = parseAdpickResponse(theme({ ...fixtureProduct, price_sale, photo: 'javascript:alert(1)' }), contract);
    assert.equal(item.priceKrw, null);
    assert.equal(item.imageUrl, null);
  }
  for (const target of [
    'https://other.example/products/42?quantity=six',
    'https://shop.example/products/42',
    'https://shop.example/products/42?quantity=one',
    'https://shop.example/products/42?quantity=six&quantity=one',
    'https://shop.example/products/42?quantity=six&size=L',
  ]) {
    assert.deepEqual(parseAdpickResponse(theme({ ...fixtureProduct, buyurl: link(target) }), contract), []);
  }
  const unapprovedAffiliate = link('https://shop.example/products/42?quantity=six', 'not-affiliate.example');
  assert.deepEqual(parseAdpickResponse(theme({ ...fixtureProduct, buyurl: unapprovedAffiliate }), contract), []);
});

test('Adpick distinguishes complete empty responses, conflicting or partial replies, limits, and unknown dispatch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-01T00:00:00Z') });
  const contract = parseAdpickContract(config());
  assert.deepEqual(parseAdpickResponse(theme(), contract), []);
  assert.throws(() => parseAdpickResponse(theme(fixtureProduct, { ...fixtureProduct, price_sale: '30000' }), contract));
  assert.throws(() => parseAdpickResponse(theme(fixtureProduct, { product_name: 'Incomplete' }), contract));
  assert.throws(() => parseAdpickResponse([{ ...theme()[0], error: 'temporary' }], contract));

  const client = createAdpickClient(contract, 'test-key', async (url, init) => {
    const target = new URL(String(url));
    assert.equal(target.pathname, '/apis/sdk_shopping_hotdeal.php');
    assert.equal(target.searchParams.get('affid'), 'test-key');
    assert.equal(init?.redirect, 'manual');
    return Response.json({ error: 'limit' }, { status: 429, headers: { 'Retry-After': '300' } });
  });
  assert.deepEqual(await client.request('hotdeal'), { status: 'failed', retryAfter: { seconds: 300 } });
  const throttledEmpty = createAdpickClient(contract, 'test-key', async () =>
    Response.json(theme(), { headers: { 'Retry-After': '300' } }));
  assert.deepEqual(await throttledEmpty.request('recommended'), { status: 'failed', retryAfter: { seconds: 300 } });
  for (const header of ['Sun, 06 Nov 1994 08:49:37 GMT', 'Sunday, 06-Nov-94 08:49:37 GMT', 'Sun Nov  6 08:49:37 1994']) {
    const cooldown = createAdpickClient(contract, 'test-key', async () =>
      new Response(null, { status: 503, headers: { 'Retry-After': header } }));
    assert.deepEqual(await cooldown.request('recommended'), { status: 'failed', retryAfter: { timestamp: '1994-11-06T08:49:37.000Z' } });
  }
  const unknownCooldown = createAdpickClient(contract, 'test-key', async () =>
    new Response(null, { status: 429, headers: { 'Retry-After': '999999999999' } }));
  assert.deepEqual(await unknownCooldown.request('recommended'), { status: 'unknown' });
  const partial = createAdpickClient(contract, 'test-key', async () => Response.json(theme(), { status: 206 }));
  assert.equal((await partial.request('recommended')).status, 'failed');
  const unknown = createAdpickClient(contract, 'test-key', async () => { throw new Error('timeout'); });
  assert.deepEqual(await unknown.request('recommended'), { status: 'unknown' });
});

test('Adpick reports aggregate exclusion counts without returning rejected product data', async () => {
  const merchant = {
    ...fixtureProduct,
    mall: 'unapproved.example',
    buyurl: link('https://unapproved.example/products/42'),
  };
  const invalidLink = { ...fixtureProduct, buyurl: 'http://shop.example/products/42' };
  const unmapped = { ...fixtureProduct, buyurl: link('https://shop.example/products/unmapped') };
  const client = createAdpickClient(parseAdpickContract(config()), 'test-key', async () => (
    Response.json(theme(fixtureProduct, fixtureProduct, merchant, invalidLink, unmapped))
  ));
  const result = await client.request('recommended');
  assert.equal(result.status, 'complete');
  if (result.status !== 'complete') return;
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.counts, {
    received: 5, unapprovedMerchant: 1, invalidLink: 1, unmappedListing: 1, duplicates: 1,
  });
  assert.doesNotMatch(JSON.stringify(result), /unapproved\.example|test-key/);
});

const database = process.env.TEST_ADPICK_DATABASE_URL ?? process.env.TEST_DATABASE_URL;

test('Adpick shares the PostgreSQL budget and publishes, recovers, rolls back and expires atomically', { skip: !database }, async () => {
  const admin = new Pool({ connectionString: database });
  const schema = `adpick_test_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile(new URL('../../../db/migrations/001_catalog.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../../../db/migrations/002_seed_categories.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../../../db/migrations/006_adpick_dispatch_floor.sql', import.meta.url), 'utf8'));
    const categories = await pool.query<{ id: string }>('SELECT id FROM categories WHERE level = 3 ORDER BY id LIMIT 1');
    const contract = parseAdpickContract(config(categories.rows[0].id));
    const [item] = parseAdpickResponse(theme(fixtureProduct), contract);
    const makeEligible = (list: string) => pool.query(`
      UPDATE product_lists
      SET next_request_at = '-infinity', last_dispatch_finished_at = NULL,
          last_reserved_at = CASE WHEN list_key = $1 THEN NULL ELSE COALESCE(last_reserved_at, clock_timestamp()) END
    `, [list]);
    const status = async () => (await pool.query(`
      SELECT list_key, dispatch_pending, next_request_at::text,
             snapshot_requested_at::text, snapshot_expires_at::text, last_published_at::text
      FROM product_lists ORDER BY list_key
    `)).rows;
    const snapshot = async () => (await pool.query(`
      SELECT list_key, product_name, affiliate_url, sale_price_krw
      FROM product_list_items ORDER BY list_key
    `)).rows;

    const sent = Promise.withResolvers<void>();
    const upstream = Promise.withResolvers<AdpickResponse>();
    const first = synchronizeAdpick({
      ...contract,
      request(list) {
        assert.equal(list, 'recommended');
        sent.resolve();
        return upstream.promise;
      },
    }, pool);
    await Promise.race([
      sent.promise,
      first.then(() => { throw new Error('Recommended request never started'); }),
    ]);

    const previousSecret = process.env.CRON_SECRET;
    try {
      const before = await status();
      process.env.CRON_SECRET = 'test-cron-only';
      const unauthorized = await GET(new Request('http://localhost/api/cron/adpick-sync'));
      assert.equal(unauthorized.status, 401);
      assert.deepEqual(await status(), before);
      assert.deepEqual(await synchronizeAdpick({
        ...contract,
        request: async () => { throw new Error('Unexpected network request'); },
      }, pool), { status: 'deferred' });
    } finally {
      if (previousSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previousSecret;
      upstream.resolve({ status: 'complete', items: [item] });
    }
    assert.deepEqual(await first, { status: 'published', list: 'recommended' });
    assert.deepEqual(await snapshot(), [{
      list_key: 'recommended', product_name: item.name, affiliate_url: item.affiliateUrl, sale_price_krw: item.priceKrw,
    }]);

    await pool.query(`
      UPDATE product_lists
      SET next_request_at = '-infinity',
          last_dispatch_finished_at = CASE WHEN list_key = 'recommended' THEN clock_timestamp() - interval '70 seconds' END
    `);
    assert.equal(await reserveAdpick(120, contract.retentionSeconds, pool), null, 'raised interval covers the prior response');
    await pool.query("UPDATE product_lists SET next_request_at = clock_timestamp() + interval '1 minute' WHERE list_key = 'hotdeal'");
    assert.equal(await reserveAdpick(60, contract.retentionSeconds, pool), null, 'either row can enforce the shared floor');

    const [, beforeFailure] = await status();
    await makeEligible('recommended');
    assert.equal((await synchronizeAdpick({
      ...contract,
      request: async () => ({ status: 'failed', retryAfter: { seconds: 300 } }),
    }, pool)).status, 'provider-failed');
    const [hotdeal, recommended] = await status();
    assert.equal(hotdeal.next_request_at, recommended.next_request_at);
    assert(Date.parse(hotdeal.next_request_at) > Date.now() + 290_000);
    assert.equal(recommended.snapshot_requested_at, beforeFailure.snapshot_requested_at);
    assert.equal(recommended.snapshot_expires_at, beforeFailure.snapshot_expires_at);
    assert.equal((await snapshot()).length, 1);

    await makeEligible('hotdeal');
    const unknown = await synchronizeAdpick({ ...contract, request: async () => ({ status: 'unknown' }) }, pool);
    assert.deepEqual(unknown, { status: 'dispatch-unknown', list: 'hotdeal' });
    await makeEligible('recommended');
    assert.equal(await reserveAdpick(contract.minimumIntervalSeconds, contract.retentionSeconds, pool), null);
    const pending = await pool.query<{ token: string }>(
      "SELECT last_reserved_at::text AS token FROM product_lists WHERE list_key = 'hotdeal'",
    );
    const token = pending.rows[0].token;
    const notBefore = new Date(Date.now() + 600_000).toISOString();
    assert.equal(await recoverAdpick({ list: 'hotdeal', token: '2000-01-01T00:00:00Z' }, notBefore, pool), false);
    assert.equal(await recoverAdpick({ list: 'hotdeal', token }, notBefore, pool), true);
    assert.equal(await reserveAdpick(contract.minimumIntervalSeconds, contract.retentionSeconds, pool), null);

    const previous = await status();
    await makeEligible('recommended');
    const invalid = { ...item, categoryId: '9223372036854775807' };
    const failed = await synchronizeAdpick({
      ...contract, request: async () => ({ status: 'complete', items: [invalid] }),
    }, pool);
    assert.deepEqual(failed, { status: 'publication-failed', list: 'recommended' });
    const [, restored] = await status();
    assert.equal(restored.snapshot_requested_at, previous[1].snapshot_requested_at);
    assert.equal(restored.snapshot_expires_at, previous[1].snapshot_expires_at);
    assert.equal(restored.last_published_at, previous[1].last_published_at);
    assert.equal(restored.dispatch_pending, false);
    assert.equal((await snapshot()).length, 1);

    await makeEligible('hotdeal');
    const pendingPublish = Promise.withResolvers<AdpickResponse>();
    const secondSent = Promise.withResolvers<void>();
    const second = synchronizeAdpick({
      ...contract, request: () => { secondSent.resolve(); return pendingPublish.promise; },
    }, pool);
    await Promise.race([
      secondSent.promise,
      second.then(() => { throw new Error('Hotdeal request never started'); }),
    ]);
    await pool.query(`
      UPDATE product_lists
      SET snapshot_requested_at = clock_timestamp() - interval '3 minutes',
          snapshot_expires_at = clock_timestamp() + interval '1 minute'
      WHERE list_key = 'recommended'
    `);
    // A stricter cleanup commits before the older dispatcher publishes.
    await cleanupAdpick(60, pool);
    pendingPublish.resolve({ status: 'complete', items: [item] });
    const published = await second;
    assert.deepEqual(published, { status: 'published', list: 'hotdeal' });
    assert.deepEqual((await snapshot()).map(({ list_key }) => list_key), ['hotdeal']);
    const expiredStatus = (await status())[1];
    assert.equal(expiredStatus.snapshot_requested_at, null);
    assert.equal(expiredStatus.last_published_at, previous[1].last_published_at);
    const { rows: [shortened] } = await pool.query(`
      SELECT EXTRACT(epoch FROM snapshot_expires_at - snapshot_requested_at)::int AS lifetime
      FROM product_lists WHERE list_key = 'hotdeal'
    `);
    assert.equal(shortened.lifetime, 60);

    await makeEligible('hotdeal');
    assert.equal((await synchronizeAdpick({
      ...contract, request: async () => ({ status: 'complete', items: [] }),
    }, pool)).status, 'published');
    assert.deepEqual(await snapshot(), []);
    assert.equal((await pool.query('SELECT 1 FROM product_listings')).rowCount, 0);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
