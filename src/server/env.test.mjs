import assert from 'node:assert/strict';
import test from 'node:test';
import { readServerEnvironment } from './env.mjs';

const production = {
  DATABASE_URL: 'postgresql://localhost/catalog',
  ADPICK_API_KEY: 'fake-adpick-key',
  ADPICK_CONTRACT_JSON: JSON.stringify({
    minimumIntervalSeconds: 60, retentionSeconds: 120, responseFormat: 'complete-themed-array', priceCurrency: 'KRW',
    affiliateHosts: ['adpick.co.kr'],
    merchants: [{ host: 'shop.example', merchantKey: 'fixture', product: { pathPrefix: '/products/' }, categoryByListing: { 'product:1': '42' } }],
  }),
  YES24_API_KEY: 'fake-yes24-key',
  BETTER_AUTH_URL: 'https://example.test',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  CRON_SECRET: 'fake-cron-secret',
};

test('local mode accepts an empty environment and checks supplied values', () => {
  assert.deepEqual(readServerEnvironment('local', {}), {});
  assert.throws(() => readServerEnvironment('local', { DATABASE_URL: 'invalid' }), /DATABASE_URL/);
  assert.doesNotThrow(() => readServerEnvironment('local', { BETTER_AUTH_URL: 'http://localhost:3000' }));
  assert.throws(() => readServerEnvironment('local', { BETTER_AUTH_URL: 'http://example.test' }), /BETTER_AUTH_URL/);
});

test('test mode requires an explicit test database and excludes live credentials', () => {
  assert.throws(() => readServerEnvironment('test', production), /TEST_DATABASE_URL/);
  const TEST_DATABASE_URL = 'postgresql://localhost/catalog_test';
  assert.deepEqual(readServerEnvironment('test', { ...production, TEST_DATABASE_URL }), { TEST_DATABASE_URL });
});

test('production mode requires complete settings, HTTPS and a long authentication secret', () => {
  assert.deepEqual(readServerEnvironment('production', production), production);
  assert.throws(() => readServerEnvironment('production', {}), /CRON_SECRET/);
  assert.throws(() => readServerEnvironment('production', { ...production, ADPICK_CONTRACT_JSON: '{}' }), /ADPICK_CONTRACT_JSON/);
  assert.throws(() => readServerEnvironment('production', { ...production, YES24_CATEGORY_MAP_JSON: '[]' }), /YES24_CATEGORY_MAP_JSON/);
  assert.throws(() => readServerEnvironment('production', { ...production, YES24_BUDGET_DATABASE_URL: '' }), /YES24_BUDGET_DATABASE_URL/);
  const shared = { ...production, YES24_BUDGET_DATABASE_URL: 'postgresql://budget.example/yes24' };
  assert.deepEqual(readServerEnvironment('production', shared), shared);
  assert.throws(() => readServerEnvironment('production', { ...production, BETTER_AUTH_URL: 'http://example.test' }), /HTTPS/);
  assert.throws(() => readServerEnvironment('production', { ...production, BETTER_AUTH_URL: 'https://example.test/login' }), /BETTER_AUTH_URL/);
  assert.throws(
    () => readServerEnvironment('production', { ...production, BETTER_AUTH_SECRET: 'fake-short-secret' }),
    (error) => /BETTER_AUTH_SECRET/.test(error.message) && !error.message.includes('fake-short-secret'),
  );
});

test('Vercel defaults to an application with no Adpick credentials unless explicitly enabled', () => {
  const { ADPICK_API_KEY, ADPICK_CONTRACT_JSON, ...booksOnly } = production;
  for (const VERCEL_ENV of ['preview', 'production']) {
    assert.deepEqual(readServerEnvironment('production', { ...booksOnly, VERCEL_ENV }), booksOnly);
    assert.throws(() => readServerEnvironment('production', { ...booksOnly, VERCEL_ENV, ADPICK_ENABLED: '1' }), /ADPICK_API_KEY/);
  }
  assert.deepEqual(readServerEnvironment('production', { ...booksOnly, ADPICK_ENABLED: '0' }), booksOnly);
  assert.throws(() => readServerEnvironment('production', { ...booksOnly, ADPICK_ENABLED: 'typo' }), /ADPICK_ENABLED/);
});
