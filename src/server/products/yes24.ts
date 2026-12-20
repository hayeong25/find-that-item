import type { ProductSummary } from '../../products/product-summary.ts';
import { getYes24BudgetPool, withTransaction } from '../db.ts';
import { httpsUrl, jsonObject } from '../validation.ts';
import { parseRetryAfter } from './retry-after.ts';

type Book = { itemId: string; domestic: boolean; classification: string | null; product: ProductSummary };
type Budget = { reserve: () => Promise<boolean>; block: (until: Date) => Promise<void> };
type Operation = keyof typeof operations;

const operations = {
  itemList: { filters: { category: 'BOOK', pageSize: '20' }, emptyCode: 'SEARCH_001' },
  itemDetail: { filters: { searchType: 'ItemId' }, emptyCode: 'GOODS_001' },
};
const cacheTtlMs = 60_000;
const cacheSize = 192;
const maxConcurrent = 8;
const dayMs = 86_400_000;
const koreaOffsetMs = 9 * 3_600_000;
const budgetKey = 'yes24-account';

function toBook(value: unknown): Book | null {
  const row = jsonObject(value);
  if (!row || typeof row.itemId !== 'number' || !Number.isSafeInteger(row.itemId) || row.itemId <= 0) return null;
  if (typeof row.title !== 'string' || !row.title.trim()) return null;
  if (typeof row.goodsType !== 'string' || !row.goodsType.trim()) return null;
  const detailUrl = httpsUrl(row.link);
  if (!detailUrl || !['yes24.com', 'www.yes24.com', 'm.yes24.com'].includes(detailUrl.hostname)) return null;
  const price = row.salePrice;
  const itemId = String(row.itemId);
  const linkedItem = /^\/(?:product\/goods|goods\/detail)\/([1-9]\d*)\/?$/i.exec(detailUrl.pathname)?.[1];
  if (linkedItem !== itemId) return null;
  const classification = typeof row.goodsSortNm === 'string' ? row.goodsSortNm : null;
  const domestic = row.goodsType === '국내도서' || ((row.goodsType === '도서' || row.goodsType === '전집') && (
    classification === '국내도서' || classification?.startsWith('국내도서-') === true
  ));

  return {
    itemId,
    domestic,
    classification,
    product: {
      key: `yes24:${itemId}`,
      name: row.title.trim(),
      priceKrw: typeof price === 'number' && Number.isSafeInteger(price) && price > 0 ? price : null,
      imageUrl: httpsUrl(row.cover)?.href ?? null,
      detailUrl: row.link as string,
      source: '예스24',
      affiliate: false,
    },
  };
}

async function retryUntil(response: Response, time: number) {
  const payload = jsonObject(await response.json().catch(() => null));
  const minimum = payload?.errorCode === 'RATE_002'
    ? (Math.floor((time + koreaOffsetMs) / dayMs) + 1) * dayMs - koreaOffsetMs
    : time + (payload?.errorCode === 'RATE_001' ? 1_000 : 30_000);
  const retry = parseRetryAfter(response.headers.get('retry-after'), time);
  const requested = !retry ? minimum : 'seconds' in retry ? time + retry.seconds * 1_000 : Date.parse(retry.timestamp);
  return new Date(Math.max(minimum, requested));
}

export function createYes24Client(apiKey: string, budget: Budget, fetcher = fetch, now = Date.now) {
  const cache = new Map<string, { books: Book[]; expiresAt: number }>();
  const pending = new Map<string, Promise<Book[]>>();

  async function request(operation: Operation, keyword: string): Promise<Book[]> {
    if (!await budget.reserve()) throw new Error('예스24 호출 한도');
    const { filters, emptyCode } = operations[operation];
    const url = new URL(`https://apis.yes24.com/v1/goods/${operation}`);
    url.search = new URLSearchParams({ query: keyword, detail: 'N', ...filters }).toString();

    const response = await fetcher(url, {
      headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (response.status === 429) {
      await budget.block(await retryUntil(response, now()));
      throw new Error('예스24 호출 한도');
    }
    const payload = response.ok || response.status === 404 ? jsonObject(await response.json()) : null;
    if (response.status === 404 && payload?.success === false && payload.errorCode === emptyCode) return [];
    const data = jsonObject(payload?.data);
    if (!response.ok || payload?.success !== true || payload.errorCode !== null || !Array.isArray(data?.items)) {
      throw new Error('예스24 응답 확인 실패');
    }

    const books = new Map<string, Book>();
    for (const item of data.items) {
      const book = toBook(item);
      if (!book) throw new Error('예스24 상품 정보 확인 실패');
      if (book.domestic && !books.has(book.itemId)) books.set(book.itemId, book);
    }
    return [...books.values()];
  }

  async function load(operation: Operation, value: string): Promise<Book[]> {
    const key = `${operation}:${value}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now()) return cached.books;
    cache.delete(key);

    const active = pending.get(key);
    if (active) return active;
    if (pending.size >= maxConcurrent) throw new Error('예스24 요청 처리 중');

    const promise = request(operation, value).then((books) => {
      const time = now();
      for (const [cachedKey, entry] of cache) {
        if (entry.expiresAt <= time) cache.delete(cachedKey);
      }
      if (cache.size >= cacheSize) cache.delete(cache.keys().next().value!);
      cache.set(key, { books, expiresAt: time + cacheTtlMs });
      return books;
    }).finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }

  return {
    search: (keyword: string) => load('itemList', keyword),
    async find(itemId: string) {
      if (!/^[1-9]\d{0,15}$/.test(itemId) || !Number.isSafeInteger(Number(itemId))) return null;
      const books = await load('itemDetail', itemId);
      return books.find((book) => book.itemId === itemId && book.domestic) ?? null;
    },
  };
}

export function createYes24Budget(pool = getYes24BudgetPool()): Budget {
  return {
    reserve: () => withTransaction(async (db) => {
      await db.query(`
        INSERT INTO yes24_request_budget (budget_key, day_start, daily_count)
        VALUES ($1, (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date, 0) ON CONFLICT DO NOTHING
      `, [budgetKey]);
      const result = await db.query(`
        WITH locked AS MATERIALIZED (
          SELECT * FROM yes24_request_budget WHERE budget_key = $1 FOR UPDATE
        ), clock AS (SELECT *, clock_timestamp() AS stamp FROM locked),
        limits AS (
          SELECT *, (stamp AT TIME ZONE 'Asia/Seoul')::date AS today,
                 ARRAY(SELECT entry FROM unnest(recent_requests) AS entry WHERE entry > stamp - interval '1 second') AS recent
          FROM clock
        )
        UPDATE yes24_request_budget b
        SET day_start = limits.today,
            daily_count = CASE WHEN limits.day_start = limits.today THEN limits.daily_count + 1 ELSE 1 END,
            recent_requests = array_append(limits.recent, limits.stamp)
        FROM limits WHERE b.budget_key = $1 AND limits.blocked_until <= limits.stamp
          AND (limits.day_start <> limits.today OR limits.daily_count < 20000)
          AND cardinality(limits.recent) < 10
      `, [budgetKey]);
      return result.rowCount === 1;
    }, pool),
    async block(until) {
      await pool.query(`
        UPDATE yes24_request_budget SET blocked_until = greatest(blocked_until, $2::timestamptz)
        WHERE budget_key = $1
      `, [budgetKey, until.toISOString()]);
    },
  };
}

let live: { key: string; client: ReturnType<typeof createYes24Client> } | undefined;

function client() {
  const key = process.env.YES24_API_KEY?.trim();
  if (!key) throw new Error('예스24 API 설정 없음');
  if (live?.key !== key) live = { key, client: createYes24Client(key, createYes24Budget()) };
  return live.client;
}

function withFavorite(book: Book): ProductSummary {
  return process.env.YES24_FAVORITES_ENABLED === '1'
    ? { ...book.product, favorite: { provider: 'yes24', scope: 'book', key: book.itemId } }
    : book.product;
}

export async function searchYes24(keyword: string, categoryNames: Map<string, string> | null) {
  const books = await client().search(keyword);
  return books
    .filter((book) => !categoryNames || (book.classification && categoryNames.get(book.classification)))
    .map(withFavorite);
}

export async function findYes24Product(itemId: string): Promise<ProductSummary | null> {
  const book = await client().find(itemId);
  return book ? withFavorite(book) : null;
}
