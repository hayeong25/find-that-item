import { parseRetryAfter, type RetryAfter } from './retry-after.ts';
import { httpsUrl, isCatalogId, jsonObject, maxPostgresBigint } from '../validation.ts';

export type AdpickList = 'recommended' | 'hotdeal';

export type AdpickItem = Exclude<ReturnType<typeof mapItem>, string>;
export type AdpickContract = ReturnType<typeof parseAdpickContract>;

export type AdpickResponse =
  | { status: 'complete'; items: AdpickItem[]; counts?: AdpickCounts }
  | { status: 'failed'; retryAfter?: RetryAfter }
  | { status: 'unknown' };

export type AdpickClient = AdpickContract & { request: (list: AdpickList) => Promise<AdpickResponse> };

type AdpickCounts = {
  received: number;
  unapprovedMerchant: number;
  invalidLink: number;
  unmappedListing: number;
  duplicates: number;
};

const endpoints: Record<AdpickList, string> = {
  recommended: 'https://adpick.co.kr/apis/sdk_shopping.php',
  hotdeal: 'https://adpick.co.kr/apis/sdk_shopping_hotdeal.php',
};
const identifier = /^[A-Za-z0-9._~-]{1,100}$/;
const hostname = /^(?=.{1,253}$)[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])$/;

function record(value: unknown) {
  const object = jsonObject(value);
  if (!object) throw new Error('Expected an object');
  return object;
}

function matchText(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid text');
  return value;
}

function seconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new Error('Invalid duration');
  }
  return value;
}

function textSet(value: unknown, pattern: RegExp) {
  if (!Array.isArray(value)) throw new Error('Expected an array');
  return new Set(value.map((item) => matchText(item, pattern)));
}

function readMerchant(value: unknown) {
  const rule = record(value);
  const product = record(rule.product);
  const productQuery = 'pathPrefix' in product ? undefined : matchText(product.query, identifier);
  const path = productQuery
    ? matchText(product.path, /^\/[A-Za-z0-9._~/-]*$/)
    : matchText(product.pathPrefix, /^\/(?:[A-Za-z0-9._~-]+\/)*$/);
  const variantQuery = rule.variantQuery === undefined ? undefined : matchText(rule.variantQuery, identifier);
  const allowed = textSet(rule.ignoredQuery ?? [], identifier);
  for (const query of [productQuery, variantQuery]) {
    if (!query) continue;
    if (allowed.has(query)) throw new Error('Conflicting selectors');
    allowed.add(query);
  }

  const categoryByListing = new Map(Object.entries(record(rule.categoryByListing)).map(([key, category]) => {
    const parts = /^product:([^:]+)(?::variant:([^:]+))?$/.exec(key);
    if (!parts || !identifier.test(parts[1]) ||
        (variantQuery ? !parts[2] || !identifier.test(parts[2]) : parts[2])) {
      throw new Error('Invalid listing mapping');
    }
    if (!isCatalogId(category)) throw new Error('Invalid category identifier');
    return [key, category];
  }));

  return {
    host: matchText(rule.host, hostname),
    merchantKey: matchText(rule.merchantKey, identifier),
    listing({ pathname, searchParams }: URL) {
      for (const name of searchParams.keys()) {
        if (!allowed.has(name)) return null;
      }
      const productId = productQuery
        ? (pathname === path ? queryValue(searchParams, productQuery) : undefined)
        : (pathname.startsWith(path) ? pathname.slice(path.length).replace(/\/$/, '') : undefined);
      if (!productId || !identifier.test(productId)) return null;
      const variant = variantQuery && queryValue(searchParams, variantQuery);
      if (variantQuery && (!variant || !identifier.test(variant))) return null;
      const listingKey = variant ? `product:${productId}:variant:${variant}` : `product:${productId}`;
      const categoryId = categoryByListing.get(listingKey);
      return categoryId ? { listingKey, categoryId } : null;
    },
  };
}

export function parseAdpickContract(raw: string) {
  try {
    const contract = record(JSON.parse(raw));
    const minimumIntervalSeconds = seconds(contract.minimumIntervalSeconds);
    if (minimumIntervalSeconds < 60) throw new Error('Invalid minimum interval');
    if (contract.responseFormat !== 'complete-themed-array' || contract.priceCurrency !== 'KRW') {
      throw new Error('Unconfirmed response format or currency');
    }
    const rules = Array.isArray(contract.merchants) ? contract.merchants.map(readMerchant) : [];
    const affiliateHosts = textSet(contract.affiliateHosts, hostname);
    const merchants = new Map(rules.map((rule) => [rule.host, rule]));
    if (!rules.length || !affiliateHosts.size || merchants.size !== rules.length ||
        new Set(rules.map((rule) => rule.merchantKey)).size !== rules.length) {
      throw new Error('Invalid approved hosts');
    }
    return {
      minimumIntervalSeconds,
      retentionSeconds: seconds(contract.retentionSeconds),
      affiliateHosts,
      merchants,
    };
  } catch {
    throw new Error('ADPICK_CONTRACT_JSON에 승인된 애드픽 설정이 필요합니다.');
  }
}

let configuredContract: { raw: string | undefined; contract: AdpickContract | null } | undefined;

export function isAdpickDisabled(source = process.env) {
  const enabled = source.ADPICK_ENABLED;
  if (enabled !== undefined) return enabled !== '1';
  return source.VERCEL_ENV === 'production' || source.VERCEL_ENV === 'preview';
}

function readConfiguredContract(): AdpickContract | null {
  if (isAdpickDisabled()) return null;
  const raw = process.env.ADPICK_CONTRACT_JSON;
  if (configuredContract && configuredContract.raw === raw) return configuredContract.contract;
  try {
    configuredContract = { raw, contract: raw ? parseAdpickContract(raw) : null };
  } catch {
    configuredContract = { raw, contract: null };
  }
  return configuredContract.contract;
}

export function configuredAdpickRetentionSeconds(): number | null {
  return readConfiguredContract()?.retentionSeconds ?? null;
}

export function configuredAdpickClient(): AdpickClient | null {
  const contract = readConfiguredContract();
  const key = process.env.ADPICK_API_KEY;
  return contract && key?.trim() && !/[\x00-\x1f\x7f]/.test(key) ? createAdpickClient(contract, key) : null;
}

function strictHttpsUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value !== value.trim() || /[\x00-\x1f\x7f\\]/.test(value)) return null;
  return httpsUrl(value);
}

function queryValue(query: URLSearchParams, name: string): string | undefined {
  const values = query.getAll(name);
  return values.length === 1 ? values[0] : undefined;
}

function wonPrice(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !/^(?:\d{1,19}|\d{1,3}(?:,\d{3}){1,6})$/.test(text.trim())) return null;
  const price = BigInt(text.replaceAll(',', '').trim());
  return price > 0n && price <= maxPostgresBigint ? String(price) : null;
}

function mapItem(value: unknown, contract: AdpickContract) {
  const { product_name: name, buyurl, mall, photo, price_sale: price } = record(value);
  if (typeof name !== 'string' || !name.trim() || typeof buyurl !== 'string' || !buyurl.trim() ||
      typeof mall !== 'string' || !mall.trim()) {
    throw new Error('Invalid product');
  }
  const affiliate = strictHttpsUrl(buyurl);
  if (!affiliate || !contract.affiliateHosts.has(affiliate.hostname) ||
      affiliate.pathname !== '/apis/goshopping.php' || affiliate.hash) return 'invalidLink' as const;

  const target = strictHttpsUrl(queryValue(affiliate.searchParams, 'url'));
  if (!target || target.hostname !== mall || target.hash) return 'invalidLink' as const;
  const merchant = contract.merchants.get(mall);
  if (!merchant) return 'unapprovedMerchant' as const;

  const listing = merchant.listing(target);
  if (!listing) return 'unmappedListing' as const;

  return {
    merchantKey: merchant.merchantKey,
    ...listing,
    name: name.trim(),
    affiliateUrl: buyurl,
    imageUrl: strictHttpsUrl(photo) ? photo as string : null,
    priceKrw: wonPrice(price),
  };
}

function readAdpickResponse(data: unknown, contract: AdpickContract) {
  if (!Array.isArray(data)) throw new Error('Incomplete list');
  const items = new Map<string, AdpickItem>();
  const counts: AdpickCounts = { received: 0, unapprovedMerchant: 0, invalidLink: 0, unmappedListing: 0, duplicates: 0 };
  for (const theme of data) {
    const { title, description, list, theme_code: themeCode, ...other } = record(theme);
    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' ||
        (themeCode !== undefined && !Number.isSafeInteger(themeCode)) ||
        !Array.isArray(list) || Object.keys(other).length) {
      throw new Error('Incomplete theme');
    }
    for (const value of list) {
      const item = mapItem(value, contract);
      counts.received++;
      if (typeof item === 'string') {
        counts[item]++;
        continue;
      }
      const key = JSON.stringify([item.merchantKey, item.listingKey]);
      const previous = items.get(key);
      if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw new Error('Conflicting products');
      if (previous) counts.duplicates++;
      items.set(key, item);
    }
  }
  return { items: [...items.values()], counts };
}

export function parseAdpickResponse(data: unknown, contract: AdpickContract) {
  return readAdpickResponse(data, contract).items;
}

export function createAdpickClient(contract: AdpickContract, apiKey: string, fetcher = fetch): AdpickClient {
  return {
    ...contract,
    async request(list) {
      const url = new URL(endpoints[list]);
      url.searchParams.set('affid', apiKey);

      let response: Response;
      try {
        response = await fetcher(url, {
          headers: { Accept: 'application/json' },
          redirect: 'manual',
          cache: 'no-store',
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        return { status: 'unknown' };
      }

      const retryHeader = response.headers.get('Retry-After');
      const retry = parseRetryAfter(retryHeader);
      if (response.status !== 200 || response.headers.has('Content-Range') || retryHeader !== null) {
        void response.body?.cancel().catch(() => {});
        if (retryHeader !== null && !retry) return { status: 'unknown' };
        return { status: 'failed', retryAfter: retry };
      }
      try {
        return { status: 'complete', ...readAdpickResponse(await response.json(), contract) };
      } catch {
        return { status: 'failed', retryAfter: retry };
      }
    },
  };
}
