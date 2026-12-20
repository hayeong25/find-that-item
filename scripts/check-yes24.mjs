import { getYes24BudgetPool } from '../src/server/db.ts';
import { createYes24Budget, createYes24Client } from '../src/server/products/yes24.ts';
import { parseYes24CategoryMap } from '../src/server/products/yes24-category-map.ts';
import { loadLocalEnvironment } from './load-env.mjs';

try {
  loadLocalEnvironment();
  const key = process.env.YES24_API_KEY?.trim();
  if (!key) throw new Error('YES24_API_KEY에 운영 계정에서 발급한 서버 키를 설정하세요.');

  const query = process.argv[2]?.trim() ?? '클린 코드';
  if (process.argv.length > 3 || !query || query.length > 120 || query.includes('\0')) {
    throw new Error('검증 검색어를 120자 이하로 한 개 입력하세요.');
  }

  const mapping = parseYes24CategoryMap(process.env.YES24_CATEGORY_MAP_JSON);
  const pool = getYes24BudgetPool();
  try {
    const books = await createYes24Client(key, createYes24Budget(pool)).search(query);
    const observed = new Map();
    for (const book of books) {
      if (book.classification) observed.set(book.classification, (observed.get(book.classification) ?? 0) + 1);
    }
    console.log(`예스24 검색 검증 성공 · 국내도서 ${books.length}건`);
    for (const [path, count] of observed) {
      console.log(JSON.stringify({ 분류: path, 건수: count, 매핑: mapping.get(path) ?? '미확인' }));
    }
  } catch {
    throw new Error('예스24 검색 검증 실패. 키, 호출 예산, DB 마이그레이션 및 공급자 상태를 확인하세요.');
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
