import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';
import { getPool, getYes24BudgetPool } from '../db.ts';
import { createYes24Budget, createYes24Client } from './yes24.ts';

const item = {
  itemId: 78123, title: '검색 검증 도서', goodsType: '도서', goodsSortNm: '국내도서-소설/시/희곡', salePrice: 15000,
  cover: 'http://example.test/cover', link: 'https://www.yes24.com/product/goods/78123',
};

test('Yes24 uses the documented request, merges in-flight results and expires its cache', async () => {
  const seen: URL[] = [];
  let time = 1_000;
  const budget = { reserve: async () => true, block: async () => {} };
  const client = createYes24Client('fixture-key', budget, async (input, init) => {
    seen.push(new URL(String(input)));
    assert.equal(new Headers(init?.headers).get('X-Api-Key'), 'fixture-key');
    assert.equal(init?.cache, 'no-store');
    return Response.json({ success: true, errorCode: null, data: { items: [
      item,
      { ...item, itemId: 42, goodsType: 'eBook', link: 'https://www.yes24.com/product/goods/42' },
      { ...item, itemId: 43, goodsSortNm: '외국도서-문학', link: 'https://www.yes24.com/product/goods/43' },
      { ...item, itemId: 44, goodsType: '전집', goodsSortNm: '국내도서-전집', link: 'https://www.yes24.com/product/goods/44' },
    ] } });
  }, () => time);

  const [first, second] = await Promise.all([client.search('검증'), client.search('검증')]);
  assert.strictEqual(first, second);
  assert.deepEqual(first.map((book) => book.itemId), ['78123', '44']);
  assert.equal(first[0].product.detailUrl, item.link);
  assert.equal(first[0].product.imageUrl, null);
  assert.equal(first[0].product.priceKrw, 15000);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].searchParams.get('category'), 'BOOK');
  assert.equal(seen[0].searchParams.get('detail'), 'N');
  time += 60_001;
  await client.search('검증');
  assert.equal(seen.length, 2);
  assert.equal((await client.find('78123'))?.itemId, '78123');
  assert.equal(seen[2].searchParams.get('searchType'), 'ItemId');
});

test('Yes24 distinguishes empty search, throttling and transport failure', async () => {
  let blocked: Date | undefined;
  let permitted = true;
  const time = 1_000_000;
  const budget = { reserve: async () => permitted, block: async (until: Date) => { blocked = until; } };
  const client = createYes24Client('fixture-key', budget, async (input) => {
    const keyword = new URL(String(input)).searchParams.get('query');
    if (keyword === 'empty') return Response.json({ success: false, errorCode: 'SEARCH_001' }, { status: 404 });
    if (keyword === 'retry') return Response.json({ errorCode: 'RATE_001' }, { status: 429, headers: { 'retry-after': '15' } });
    if (keyword === 'daily') return Response.json({ errorCode: 'RATE_002' }, { status: 429 });
    throw new Error('transport failure');
  }, () => time);
  assert.deepEqual(await client.search('empty'), []);
  await assert.rejects(client.search('retry'), /호출 한도/);
  assert.equal(blocked?.getTime(), time + 15_000);
  await assert.rejects(client.search('daily'), /호출 한도/);
  assert.equal(blocked?.toISOString(), '1970-01-01T15:00:00.000Z');
  await assert.rejects(client.search('down'), /transport failure/);
  permitted = false;
  await assert.rejects(client.search('down'), /호출 한도/);
});

test('a Yes24 response cannot substitute another product ID or a non-product page', async () => {
  const budget = { reserve: async () => true, block: async () => {} };
  for (const link of ['https://www.yes24.com/product/goods/99', 'https://www.yes24.com/login', 'https://yes24.com.example.test/']) {
    const client = createYes24Client('fixture-key', budget, async () => (
      Response.json({ success: true, errorCode: null, data: { items: [{ ...item, link }] } })
    ));
    await assert.rejects(client.search('검증'), /상품 정보 확인 실패/);
  }
});

const testDatabase = process.env.TEST_DATABASE_URL;

test('Yes24 shares its PostgreSQL request budget and retry window', { skip: !testDatabase }, async () => {
  const schema = `yes24_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: testDatabase });
  const database = new URL(testDatabase!);
  const options = database.searchParams.get('options');
  database.searchParams.set('options', [options, `-c search_path=${schema}`].filter(Boolean).join(' '));
  process.env.DATABASE_URL = database.href;
  const budget = createYes24Budget();
  const pool = getPool();
  process.env.YES24_BUDGET_DATABASE_URL = database.href;
  const sharedPool = getYes24BudgetPool();
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile(new URL('../../../db/migrations/005_yes24_budget.sql', import.meta.url), 'utf8'));
    await pool.query(`
      INSERT INTO yes24_request_budget (credential_hash, day_start, daily_count)
      VALUES ('old-key', (now() AT TIME ZONE 'Asia/Seoul')::date, 7000),
             ('replacement-key', (now() AT TIME ZONE 'Asia/Seoul')::date, 8000)
    `);
    await pool.query(await readFile(new URL('../../../db/migrations/007_yes24_account_budget.sql', import.meta.url), 'utf8'));
    assert.deepEqual((await pool.query('SELECT budget_key, daily_count FROM yes24_request_budget')).rows, [
      { budget_key: 'yes24-account', daily_count: 15000 },
    ]);
    const reservations = await Promise.all(Array.from({ length: 15 }, (_, index) => (
      (index % 2 ? budget : createYes24Budget(sharedPool)).reserve()
    )));
    assert.equal(reservations.filter(Boolean).length, 10);
    await budget.block(new Date(Date.now() + 60_000));
    await pool.query(`UPDATE yes24_request_budget SET recent_requests = '{}'`);
    assert.equal(await createYes24Budget().reserve(), false);
  } finally {
    delete process.env.YES24_BUDGET_DATABASE_URL;
    await sharedPool.end();
    await pool.end();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
