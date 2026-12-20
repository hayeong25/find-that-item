import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { recoverAdpick } from './adpick-repository.ts';
import { createAdpickClient, parseAdpickContract, parseAdpickResponse, type AdpickResponse } from './adpick.ts';
import { synchronizeAdpick } from './sync-adpick.ts';
import { createYes24Client } from './yes24.ts';

function adpickContract(category = '103') {
  return parseAdpickContract(JSON.stringify({
    minimumIntervalSeconds: 60,
    retentionSeconds: 600,
    responseFormat: 'complete-themed-array',
    priceCurrency: 'KRW',
    affiliateHosts: ['affiliate.example'],
    merchants: [{
      host: 'shop.example',
      merchantKey: 'merchant',
      product: { path: '/order', query: 'sku' },
      variantQuery: 'bundle',
      ignoredQuery: ['source'],
      categoryByListing: { 'product:42:variant:pair': category },
    }],
  }));
}

function adpickProduct(query: string) {
  const target = 'https://shop.example/order?' + query;
  return {
    product_name: ' 테스트 상품 ',
    mall: 'shop.example',
    buyurl: 'https://affiliate.example/apis/goshopping.php?url=' + encodeURIComponent(target),
    price_sale: ' 12,300 ',
  };
}

function theme(...items: unknown[]) {
  return [{ title: '테스트', description: '', theme_code: 7, list: items }];
}

test('AdPick uses exact query-selected sale units and preserves the original affiliate URL', () => {
  const contract = adpickContract();
  const approved = adpickProduct('sku=42&bundle=pair&source=first&source=second');
  assert.deepEqual(parseAdpickResponse(theme(approved), contract), [{
    merchantKey: 'merchant',
    listingKey: 'product:42:variant:pair',
    categoryId: '103',
    name: '테스트 상품',
    affiliateUrl: approved.buyurl,
    imageUrl: null,
    priceKrw: '12300',
  }]);
  for (const query of ['sku=42&sku=42&bundle=pair', 'sku=42&bundle=pair&tracking=1', 'sku=42&bundle=single']) {
    assert.deepEqual(parseAdpickResponse(theme(adpickProduct(query)), contract), []);
  }
});

test('AdPick rejects an incomplete 200 response while YES24 bounds an unknown 429', async () => {
  const contract = adpickContract();
  const selectAdpick = (response: () => Response) => createAdpickClient(contract, 'fixture', async () => response());
  assert.deepEqual(await selectAdpick(() => Response.json(theme())).request('recommended'), {
    status: 'complete', items: [],
    counts: { received: 0, unapprovedMerchant: 0, invalidLink: 0, unmappedListing: 0, duplicates: 0 },
  });
  const partial = selectAdpick(() => Response.json(theme(), { headers: { 'Content-Range': 'items 0-0/2' } }));
  assert.equal((await partial.request('recommended')).status, 'failed');
  const unclear = selectAdpick(() => new Response(null, { status: 429, headers: { 'Retry-After': 'unverified' } }));
  assert.deepEqual(await unclear.request('recommended'), { status: 'unknown' });

  const time = Date.parse('2026-01-01T00:00:00Z');
  const blocks: string[] = [];
  const budget = {
    reserve: async () => true,
    block: async (until: Date) => { blocks.push(until.toISOString()); },
  };
  const yes24 = createYes24Client('fixture', budget, async (input) => {
    const path = new URL(String(input)).searchParams.get('query');
    if (path === 'down') throw new Error('transport failure');
    return new Response('invalid body', { status: 429, headers: { 'Retry-After': 'unverified' } });
  }, () => time);
  await assert.rejects(yes24.search('limited'), /호출 한도/);
  await assert.rejects(yes24.search('down'), /transport failure/);
  assert.deepEqual(blocks, ['2026-01-01T00:00:30.000Z']);
});

test('YES24 recognizes empty responses only for the requested operation', async () => {
  const budget = {
    reserve: async () => true,
    block: async () => assert.fail('404 must not block the provider budget'),
  };
  const searchEmpty = createYes24Client('fixture', budget, async () =>
    Response.json({ success: false, errorCode: 'SEARCH_001' }, { status: 404 }));
  const detailEmpty = createYes24Client('fixture', budget, async () =>
    Response.json({ success: false, errorCode: 'GOODS_001' }, { status: 404 }));
  assert.deepEqual(await searchEmpty.search('missing'), []);
  assert.equal(await detailEmpty.find('42'), null);
  await assert.rejects(searchEmpty.find('42'), /응답 확인 실패/);
  await assert.rejects(detailEmpty.search('missing'), /응답 확인 실패/);
});

test('YES24 admits eight distinct in-flight requests and coalesces an active request at capacity', async () => {
  const pendingResponse = Promise.withResolvers<void>();
  const pendingRequests: URL[] = [];
  const budget = {
    reserve: async () => true,
    block: async () => assert.fail('No provider limits were returned'),
  };
  const yes24 = createYes24Client('fixture', budget, async (input) => {
    pendingRequests.push(new URL(String(input)));
    await pendingResponse.promise;
    return Response.json({ success: true, errorCode: null, data: { items: [] } });
  });
  const searches = Array.from({ length: 8 }, (_, index) => yes24.search(String(index)));
  const duplicate = yes24.search('0');
  try {
    await assert.rejects(yes24.search('8'), /요청 처리 중/);
    assert.equal(pendingRequests.length, 8);
  } finally {
    pendingResponse.resolve();
    const results = await Promise.all([...searches, duplicate]);
    assert.strictEqual(results[0], results[8]);
  }
  assert.deepEqual(await yes24.search('0'), []);
  assert.equal(pendingRequests.length, 8);
  assert.deepEqual(await yes24.search('8'), []);
  assert.equal(pendingRequests.length, 9);
});

const database = process.env.TEST_ADPICK_DATABASE_URL ?? process.env.TEST_DATABASE_URL;

test('AdPick replacement updates the selected list and retains entries shared by the other list', { skip: !database }, async () => {
  const schema = 'adpick_membership_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: database });
  const pool = new Pool({ connectionString: database, options: '-c search_path=' + schema });
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    for (const file of ['001_catalog.sql', '002_seed_categories.sql', '006_adpick_dispatch_floor.sql']) {
      await pool.query(await readFile(new URL('../../../db/migrations/' + file, import.meta.url), 'utf8'));
    }
    const { rows: [category] } = await pool.query<{ id: string }>(
      'SELECT id FROM categories WHERE level = 3 ORDER BY id LIMIT 1',
    );
    const contract = adpickContract(category.id);
    const [shared] = parseAdpickResponse(theme(adpickProduct('sku=42&bundle=pair')), contract);
    const before = { ...shared, listingKey: 'product:before:variant:pair' };
    const after = { ...shared, listingKey: 'product:after:variant:pair' };

    async function publish(list: string, items: typeof shared[]) {
      await pool.query(`
        UPDATE product_lists
        SET next_request_at = '-infinity', last_dispatch_finished_at = NULL,
            last_reserved_at = CASE WHEN list_key = $1 THEN NULL ELSE clock_timestamp() END
      `, [list]);
      const result = await synchronizeAdpick({
        ...contract, request: async () => ({ status: 'complete', items }),
      }, pool);
      assert.deepEqual(result, { status: 'published', list });
    }

    await publish('recommended', [shared, before]);
    await publish('hotdeal', [shared, before]);
    await publish('recommended', [{ ...shared, name: '새 표시 이름' }, after]);
    const { rows: changed } = await pool.query(`
      SELECT list_key, listing_key, product_name FROM product_list_items
      JOIN product_listings ON product_listings.id = listing_id
      ORDER BY list_key, listing_key
    `);
    assert.deepEqual(changed, [
      { list_key: 'hotdeal', listing_key: shared.listingKey, product_name: shared.name },
      { list_key: 'hotdeal', listing_key: before.listingKey, product_name: before.name },
      { list_key: 'recommended', listing_key: shared.listingKey, product_name: '새 표시 이름' },
      { list_key: 'recommended', listing_key: after.listingKey, product_name: after.name },
    ]);
    await publish('recommended', []);
    const { rows: remaining } = await pool.query('SELECT listing_key FROM product_listings ORDER BY listing_key');
    assert.deepEqual(remaining, [shared, before].map(({ listingKey }) => ({ listing_key: listingKey })));
  } finally {
    await pool.end();
    try {
      await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    } finally {
      await admin.end();
    }
  }
});

test('AdPick recovery requires a valid lower bound and fences an already-dispatched response', { skip: !database }, async () => {
  const schema = 'adpick_recovery_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString: database });
  const pool = new Pool({ connectionString: database, options: '-c search_path=' + schema });
  const pending = Promise.withResolvers<AdpickResponse>();
  const sent = Promise.withResolvers<void>();
  let dispatch;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    for (const file of ['001_catalog.sql', '002_seed_categories.sql', '006_adpick_dispatch_floor.sql']) {
      await pool.query(await readFile(new URL('../../../db/migrations/' + file, import.meta.url), 'utf8'));
    }
    const { rows: [category] } = await pool.query<{ id: string }>(
      'SELECT id FROM categories WHERE level = 3 ORDER BY id LIMIT 1',
    );
    const contract = adpickContract(category.id);
    const items = parseAdpickResponse(theme(adpickProduct('sku=42&bundle=pair')), contract);
    dispatch = synchronizeAdpick({
      ...contract,
      request() {
        sent.resolve();
        return pending.promise;
      },
    }, pool);
    await Promise.race([sent.promise, dispatch.then(() => assert.fail('Dispatch did not reach the provider'))]);

    const { rows: [reservation] } = await pool.query<{ list: 'recommended'; token: string }>(`
      SELECT list_key AS list, last_reserved_at::text AS token FROM product_lists WHERE dispatch_pending
    `);
    assert.equal(reservation.list, 'recommended');
    assert.equal(await recoverAdpick(reservation, '2000-01-01T00:00:00Z', pool), false);
    assert.equal(await recoverAdpick(reservation, reservation.token, pool), true);
    pending.resolve({ status: 'complete', items });
    assert.deepEqual(await dispatch, { status: 'superseded', list: 'recommended' });
    assert.equal((await pool.query('SELECT 1 FROM product_list_items')).rowCount, 0);
  } finally {
    pending.resolve({ status: 'unknown' });
    await dispatch?.catch(() => {});
    await pool.end();
    try {
      await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    } finally {
      await admin.end();
    }
  }
});
