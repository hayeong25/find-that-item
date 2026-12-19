import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { Client, Pool } from 'pg';
import { withTransaction } from '../src/server/db.ts';
import { applyMigrations } from './migrate.mjs';

const connectionString = process.env.TEST_DATABASE_URL;
const options = { skip: !connectionString && 'TEST_DATABASE_URL is not configured' };
const source = new URL('../db/migrations/', import.meta.url);

async function makeFixture(t) {
  const schema = `migration_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString });
  await admin.connect();
  const url = new URL(connectionString);
  const parameters = url.searchParams;
  parameters.set('options', `${parameters.get('options') ?? ''} -c search_path=${schema}`.trim());
  const db = new Pool({ connectionString: url.href });
  t.after(async () => {
    try {
      await db.end();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  });
  await admin.query(`CREATE SCHEMA ${schema}`);

  const temporaryPath = await mkdtemp(join(tmpdir(), 'findthatitem-migration-test-'));
  const directory = pathToFileURL(temporaryPath + sep);
  t.after(() => rm(temporaryPath, { recursive: true, force: true }));
  const copy = (name) => copyFile(new URL(name, source), new URL(name, directory));
  return { db, url: url.href, directory, copy };
}

test('catalog migrations serialize first use, seed source order and preserve existing catalog rows on upgrade', options, async (t) => {
  const { db, url, directory, copy } = await makeFixture(t);
  const initial = ['001_catalog.sql', '002_seed_categories.sql'];
  await Promise.all(initial.map(copy));

  const [first, second] = await Promise.all([
    applyMigrations(url, directory),
    applyMigrations(url, directory),
  ]);
  assert.deepEqual(first.concat(second), initial);

  const document = await readFile(new URL('../docs/상품 카테고리.md', import.meta.url), 'utf8');
  const expectedRows = document.split(/\r?\n/).filter((line) => line.startsWith('| ')).slice(2).map((line) => {
    const [large, medium, leafNames] = line.split('|').slice(1, -1).map((value) => value.trim());
    return { large, medium, leaves: leafNames.split(',').map((value) => value.trim()) };
  });
  const seeded = await db.query(`
    SELECT large.name AS large, medium.name AS medium,
      array_agg(small.name ORDER BY small.display_order) AS leaves
    FROM categories large
    JOIN categories medium ON medium.parent_id = large.id
    JOIN categories small ON small.parent_id = medium.id
    GROUP BY large.id, medium.id
    ORDER BY large.display_order, medium.display_order
  `);
  assert.deepEqual(seeded.rows, expectedRows);
  const counts = await db.query('SELECT count(*)::int AS total FROM categories GROUP BY level ORDER BY level');
  assert.deepEqual(counts.rows.map(({ total }) => total), [17, 77, 257]);

  await assert.rejects(db.query(`
    INSERT INTO categories (parent_id, level, name, display_order)
    SELECT id, 3, '잘못된 상위 분류', 99 FROM categories WHERE level = 1 LIMIT 1
  `), { code: '23503' });
  await assert.rejects(db.query(`
    INSERT INTO categories (level, name, display_order) VALUES (1, '가구', 99)
  `), { code: '23505' });
  await assert.rejects(db.query(`
    INSERT INTO product_listings (merchant_key, listing_key, category_id)
    SELECT 'mall', 'medium', id FROM categories WHERE level = 2 LIMIT 1
  `), { code: '23503' });
  await assert.rejects(db.query(`
    UPDATE product_lists SET snapshot_requested_at = CURRENT_TIMESTAMP WHERE list_key = 'hotdeal'
  `), { code: '23514' });

  const { rows: [listing] } = await withTransaction(async (client) => client.query(`
    WITH listing AS (
      INSERT INTO product_listings (merchant_key, listing_key, category_id)
      SELECT 'mall', 'existing', id FROM categories WHERE name = '고정형 소파'
      RETURNING id, category_id
    ), item AS (
      INSERT INTO product_list_items (list_key, listing_id, product_name, affiliate_url, sale_price_krw)
      SELECT 'recommended', id, '테스트 상품', 'https://example.test/product', 1000 FROM listing
    )
    SELECT listing.id, listing.category_id FROM listing
  `), db);

  const upgrades = (await readdir(source)).filter((name) => name.endsWith('.sql') && !initial.includes(name)).sort();
  await db.query(`
    UPDATE product_lists
    SET last_reserved_at = '2000-01-01T00:00:00Z', next_request_at = '2000-01-01T00:01:00Z'
    WHERE list_key = 'recommended'
  `);
  await Promise.all(upgrades.map(copy));
  assert.deepEqual(await applyMigrations(url, directory), upgrades);
  assert.deepEqual(await applyMigrations(url, directory), []);
  const { rows: [cooldown] } = await db.query(`
    SELECT last_dispatch_finished_at = next_request_at AS preserved FROM product_lists WHERE list_key = 'recommended'
  `);
  assert.equal(cooldown.preserved, true);
  const existing = await db.query(`
    SELECT listing.id, listing.category_id FROM product_listings listing
    JOIN product_list_items item ON item.listing_id = listing.id WHERE listing.listing_key = 'existing'
  `);
  assert.deepEqual(existing.rows, [listing]);

  await assert.rejects(withTransaction(async (client) => {
    await client.query("DELETE FROM product_list_items WHERE list_key = 'recommended'");
    throw new Error('rollback test');
  }, db), /rollback test/);
  assert.equal((await db.query('SELECT listing_id FROM product_list_items')).rows[0].listing_id, listing.id);
});

test('failed migration rolls back and a corrected file can be retried', options, async (t) => {
  const { db, url, directory, copy } = await makeFixture(t);
  await copy('001_catalog.sql');
  const filename = '002_retry_fixture.sql';
  const file = new URL(filename, directory);
  await writeFile(file, 'CREATE TABLE retry_fixture (id INTEGER); SELECT no_such_function();');
  await assert.rejects(applyMigrations(url, directory), new RegExp(filename));
  assert.deepEqual((await db.query('SELECT version FROM schema_migrations')).rows, [{ version: 1 }]);
  assert.equal((await db.query("SELECT to_regclass('retry_fixture') AS relation")).rows[0].relation, null);

  await writeFile(file, 'CREATE TABLE retry_fixture (id INTEGER);');
  assert.deepEqual(await applyMigrations(url, directory), [filename]);
  await writeFile(file, 'CREATE TABLE retry_fixture (id BIGINT);');
  await assert.rejects(applyMigrations(url, directory), /적용 이력/);
});
