import type { ProductSummary } from '../../products/product-summary.ts';
import { getPool } from '../db.ts';
import { configuredAdpickRetentionSeconds, type AdpickList } from './adpick.ts';

export type Category = {
  id: string;
  parent_id: string | null;
  level: number;
  name: string;
};

export function validAdpickListings(retentionParameter: 1 | 5) {
  return `
    FROM product_listings p
    JOIN product_list_items i ON i.listing_id = p.id
    JOIN product_lists l ON l.list_key = i.list_key
    WHERE $${retentionParameter}::int IS NOT NULL
      AND LEAST(l.snapshot_expires_at, l.snapshot_requested_at + make_interval(secs => $${retentionParameter}::int))
      > statement_timestamp()
  `;
}

const listingColumns = 'p.id, p.merchant_key, p.listing_key, i.*, l.snapshot_requested_at';
const validListings = validAdpickListings(1);
const card = `
  jsonb_build_object(
    'key', 'adpick:' || id, 'name', product_name,
    'priceKrw', CASE WHEN sale_price_krw BETWEEN 1 AND 9007199254740991 THEN sale_price_krw END,
    'imageUrl', image_url, 'detailUrl', affiliate_url, 'source', '애드픽', 'affiliate', true,
    'sellerName', CASE merchant_key
      WHEN 'aliexpress' THEN '알리익스프레스'
      WHEN '11st' THEN '11번가'
      WHEN 'feelway' THEN '필웨이'
      WHEN 'eyoumall' THEN '이유몰'
      WHEN 'cjthemarket' THEN 'CJ더마켓'
      ELSE merchant_key
    END
  ) || CASE WHEN $2::boolean
    THEN jsonb_build_object('favorite', jsonb_build_object('provider', 'adpick', 'scope', merchant_key, 'key', listing_key))
    ELSE '{}'::jsonb END AS product
`;

export function adpickFavoritesEnabled() {
  return process.env.ADPICK_FAVORITES_ENABLED === '1';
}

async function queryCards<Row extends { product: ProductSummary } = { product: ProductSummary }>(
  sql: string,
  ...filters: (string | string[] | null)[]
) {
  const { rows } = await getPool().query<Row>(sql, [configuredAdpickRetentionSeconds(), adpickFavoritesEnabled(), ...filters]);
  return rows;
}

export async function listCategories() {
  const { rows } = await getPool().query<Category>(`
    WITH RECURSIVE tree AS (
      SELECT * FROM categories WHERE parent_id IS NULL
      UNION ALL
      SELECT c.* FROM categories c JOIN tree ON c.parent_id = tree.id
    ) SEARCH DEPTH FIRST BY display_order SET path
    SELECT id, parent_id, level, name FROM tree ORDER BY path
  `);
  return rows;
}

export async function listHomeProducts() {
  if (configuredAdpickRetentionSeconds() === null) return { recommended: [], hotdeal: [] };
  const rows = await queryCards<{ list_key: AdpickList; product: ProductSummary }>(`
    SELECT list_key, ${card} FROM (
      SELECT ${listingColumns}, row_number() OVER (PARTITION BY i.list_key ORDER BY p.id) AS position
      ${validListings}
    ) AS ranked WHERE position <= 12 ORDER BY list_key, position
  `);
  const lists = Object.groupBy(rows, (row) => row.list_key);
  return {
    recommended: lists.recommended?.map((row) => row.product) ?? [],
    hotdeal: lists.hotdeal?.map((row) => row.product) ?? [],
  };
}

export async function searchAdpick(keyword: string, categoryIds: string[] | null) {
  if (configuredAdpickRetentionSeconds() === null) return [];
  const rows = await queryCards(`
    WITH latest AS (
      SELECT DISTINCT ON (p.id) ${listingColumns} ${validListings}
        AND ($3::bigint[] IS NULL OR p.category_id = ANY($3::bigint[]))
      ORDER BY p.id, l.snapshot_requested_at DESC, i.list_key
    )
    SELECT ${card} FROM latest
    WHERE strpos(lower(product_name), lower($4::text)) > 0
    ORDER BY snapshot_requested_at DESC, id LIMIT 60
  `, categoryIds, keyword);
  return rows.map((row) => row.product);
}

export async function findAdpickProduct(scope: string, key: string) {
  if (configuredAdpickRetentionSeconds() === null) return null;
  const [row] = await queryCards(`
    SELECT ${card} ${validListings} AND p.merchant_key = $3 AND p.listing_key = $4
    ORDER BY l.snapshot_requested_at DESC, i.list_key LIMIT 1
  `, scope, key);
  return row?.product ?? null;
}
