import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveSearchCategories, rootSearchCategories } from '../../products/search-categories.ts';
import type { Category } from './repository.ts';
import { parseSearch, searchProducts, yes24SearchCategories } from './search-products.ts';
import { parseYes24CategoryMap } from './yes24-category-map.ts';

test('database-independent category options match taxonomy headings and seeded IDs', () => {
  const document = readFileSync(new URL('../../../docs/상품 카테고리.md', import.meta.url), 'utf8');
  const seed = readFileSync(new URL('../../../db/migrations/002_seed_categories.sql', import.meta.url), 'utf8');
  const headings = [...new Set([...document.matchAll(/^\| ([가-힣][^|]*?) \| /gm)].map((match) => match[1]))].slice(1);
  const seededRoots = [...seed.matchAll(/^\s*\((\d+), NULL, 1, '([^']+)'/gm)].map(([, id, name]) => ({ id, name }));
  assert.deepEqual(rootSearchCategories.map(({ name }) => name), headings);
  assert.deepEqual(rootSearchCategories.map(({ id, name }) => ({ id, name })), seededRoots);
});

test('search validates repeated parameters, keyword limits and PostgreSQL identifiers', () => {
  assert.deepEqual(parseSearch({ q: '  키보드   87키  ', category: '10' }), {
    keyword: '키보드 87키', category: '10', invalidKeyword: false, invalidCategory: false,
  });
  assert.equal(parseSearch({ q: ['a', 'b'] }).invalidKeyword, true);
  assert.equal(parseSearch({ q: '키'.repeat(121) }).invalidKeyword, true);
  assert.equal(parseSearch({ q: 'a\0b' }).invalidKeyword, true);
  assert.equal(parseSearch({ category: '9223372036854775808' }).invalidCategory, true);
});

test('an unavailable category catalog exposes an empty-state fallback without reporting a completed lookup', async (context) => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = '';
  context.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });

  const result = await searchProducts({ category: '86' });
  assert.equal(result.categoryUnavailable, true);
  assert.equal(result.complete, false);
  assert.deepEqual(result.products, []);
  assert.deepEqual(result.notices, []);
  assert.equal((await searchProducts({ category: 'invalid' })).categoryUnavailable, false);
});

test('featured search categories resolve both taxonomy branches without enabling non-book groups in book mode', () => {
  const categories: Category[] = [
    { id: '22', parent_id: null, level: 1, name: '가전' },
    { id: '86', parent_id: null, level: 1, name: '디지털·컴퓨터' },
    { id: '74', parent_id: '73', level: 2, name: '도서' },
  ];
  assert.equal(parseSearch({ category: 'electronics' }).invalidCategory, false);
  assert.deepEqual(resolveSearchCategories(categories, 'electronics', false), categories.slice(0, 2));
  assert.deepEqual(resolveSearchCategories(categories, 'electronics', true), []);
  assert.deepEqual(resolveSearchCategories(categories, 'books', true), [categories[2]]);
});

test('book eligibility uses known taxonomy and the exact approved source, without widening a leaf', (context) => {
  const previous = process.env.YES24_CATEGORY_MAP_JSON;
  process.env.YES24_CATEGORY_MAP_JSON = JSON.stringify({ '국내도서-소설/시/희곡-검증용 소설': '소설책' });
  context.after(() => {
    if (previous === undefined) delete process.env.YES24_CATEGORY_MAP_JSON;
    else process.env.YES24_CATEGORY_MAP_JSON = previous;
  });
  const categories: Category[] = [
    { id: '1', parent_id: null, level: 1, name: '도서·문구' },
    { id: '2', parent_id: '1', level: 2, name: '도서' },
    { id: '3', parent_id: '2', level: 3, name: '소설책' },
    { id: '4', parent_id: '2', level: 3, name: '그림책' },
    { id: '5', parent_id: '1', level: 2, name: '문구·사무용품' },
  ];
  assert.equal(yes24SearchCategories(categories).enabled, true);
  assert.equal(yes24SearchCategories(categories, categories[1]).mapping, null);
  assert.deepEqual(yes24SearchCategories(categories, categories[2]).mapping, new Map([['국내도서-소설/시/희곡-검증용 소설', '3']]));
  assert.equal(yes24SearchCategories(categories, categories[3]).enabled, false);
  assert.equal(yes24SearchCategories(categories, categories[4]).enabled, false);
});

test('Yes24 map starts empty and rejects public broad classes or unknown target leaves', () => {
  assert.deepEqual(parseYes24CategoryMap('{}'), new Map());
  assert.throws(() => parseYes24CategoryMap('{"국내도서":"소설책"}'), /YES24_CATEGORY_MAP_JSON/);
  assert.throws(() => parseYes24CategoryMap('{"국내도서-소설/시/희곡":"시집"}'), /YES24_CATEGORY_MAP_JSON/);
  assert.throws(() => parseYes24CategoryMap('{"국내도서-검증용 소설":"도서"}'), /YES24_CATEGORY_MAP_JSON/);
});
