import type { FavoriteItem } from '../products/product-summary';
import { getPool } from './db';
import { configuredAdpickRetentionSeconds } from './products/adpick';
import { adpickFavoritesEnabled, findAdpickProduct, validAdpickListings } from './products/repository';
import { findYes24Product } from './products/yes24';

const favoritesPageSize = 8;
type FavoriteRow = FavoriteItem & { id: string };

export function getFavoriteKey({ provider, scope, key }: FavoriteItem) {
  return JSON.stringify([provider, scope, key]);
}

export async function getFavoriteKeys(userId: string, items: FavoriteItem[]) {
  const { rows } = await getPool().query<FavoriteRow>(`
    SELECT id, provider, item_scope AS scope, item_key AS key FROM user_favorites
    WHERE user_id = $1 AND (provider, item_scope, item_key) IN (
      SELECT * FROM jsonb_to_recordset($2::jsonb) AS requested(provider text, scope text, key text)
    )
  `, [userId, JSON.stringify(items)]);
  return new Map(rows.map((row) => [getFavoriteKey(row), row.id]));
}

async function findFavoriteProduct({ provider, scope, key }: FavoriteItem) {
  if (provider === 'adpick' && adpickFavoritesEnabled()) {
    return findAdpickProduct(scope, key);
  }
  if (provider === 'yes24' && scope === 'book' && process.env.YES24_FAVORITES_ENABLED === '1' && process.env.YES24_API_KEY?.trim()) {
    return findYes24Product(key);
  }
  return null;
}

export async function listFavorites(userId: string, page: number) {
  const { rows } = await getPool().query<{ total: string; favorite: FavoriteRow | null }>(`
    SELECT total, CASE WHEN items.id IS NOT NULL THEN to_jsonb(items) - 'created_at' END AS favorite
    FROM (SELECT count(*) AS total FROM user_favorites WHERE user_id = $1) AS totals
    LEFT JOIN LATERAL (
      SELECT id, provider, item_scope AS scope, item_key AS key, created_at
      FROM user_favorites WHERE user_id = $1
      ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3
    ) AS items ON TRUE
    ORDER BY items.created_at DESC, items.id DESC
  `, [userId, favoritesPageSize, (page - 1) * favoritesPageSize]);
  const total = Number(rows[0].total);
  const favorites = rows.flatMap(({ favorite }) => favorite ? [favorite] : []);
  const items = await Promise.all(favorites.map(async (row) => ({
    id: row.id,
    product: await findFavoriteProduct(row).catch(() => null),
  })));
  return { items, total, totalPages: Math.ceil(total / favoritesPageSize) };
}

export async function addFavorite(userId: string, item: FavoriteItem) {
  if (!await findFavoriteProduct(item)) return false;
  const { rows: [attempt] } = await getPool().query<{ eligible: boolean }>(`
    WITH eligible AS (
      SELECT 1 WHERE $2 = 'yes24' OR EXISTS (
        SELECT 1 ${validAdpickListings(5)} AND p.merchant_key = $3 AND p.listing_key = $4
      )
    ), inserted AS (
      INSERT INTO user_favorites (user_id, provider, item_scope, item_key)
      SELECT $1, $2, $3, $4 FROM eligible
      ON CONFLICT (user_id, provider, item_scope, item_key) DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM eligible) AS eligible
  `, [userId, item.provider, item.scope, item.key, configuredAdpickRetentionSeconds()]);
  return attempt.eligible;
}

export async function removeFavorite(userId: string, favoriteId: string) {
  await getPool().query('DELETE FROM user_favorites WHERE user_id = $1 AND id = $2', [userId, favoriteId]);
}
