import type { Pool, PoolClient } from 'pg';
import { getPool, withTransaction } from '../db.ts';
import type { AdpickClient, AdpickItem, AdpickList, AdpickResponse } from './adpick.ts';

export type Reservation = { list: AdpickList; token: string };
type ConfirmedResponse = Exclude<AdpickResponse, { status: 'unknown' }>;

function locked<T>(pool: Pool, run: (db: PoolClient) => Promise<T>) {
  return withTransaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(183124, 3)');
    return run(db);
  }, pool);
}

const pending = 'list_key = $1 AND last_reserved_at = $2 AND dispatch_pending';
const prune = `
  DELETE FROM product_listings p
  WHERE NOT EXISTS (
    SELECT 1 FROM product_list_items WHERE listing_id = p.id
  )
`;

export function cleanupAdpick(retention: number | null, pool = getPool()) {
  return locked(pool, async (db) => {
    if (retention !== null) await db.query(`
      UPDATE product_lists
      SET snapshot_expires_at = LEAST(snapshot_expires_at, snapshot_requested_at + make_interval(secs => $1::int)),
          pending_retention_seconds = CASE WHEN dispatch_pending
            THEN LEAST(pending_retention_seconds, $1) ELSE pending_retention_seconds END
      WHERE snapshot_expires_at > snapshot_requested_at + make_interval(secs => $1::int)
         OR (dispatch_pending AND pending_retention_seconds IS DISTINCT FROM LEAST(pending_retention_seconds, $1))
    `, [retention]);

    const deleted = await db.query(`
      WITH expired AS (
        UPDATE product_lists
        SET snapshot_requested_at = NULL, snapshot_expires_at = NULL
        WHERE snapshot_expires_at <= clock_timestamp()
        RETURNING list_key
      )
      DELETE FROM product_list_items
      USING expired
      WHERE product_list_items.list_key = expired.list_key
    `);
    if (deleted.rowCount) await db.query(prune);
  });
}

export function reserveAdpick(minimumInterval: number, retention: number, pool: Pool) {
  return locked(pool, async (db) => {
    const { rows } = await db.query<Reservation>(`
      UPDATE product_lists
      SET last_reserved_at = GREATEST(last_reserved_at + interval '1 microsecond', clock_timestamp()),
          pending_retention_seconds = $2, dispatch_pending = TRUE
      WHERE list_key = (
        SELECT list_key FROM product_lists ORDER BY last_reserved_at NULLS FIRST, list_key = 'hotdeal' LIMIT 1
      ) AND (
        SELECT count(*) = 2 AND bool_and(NOT dispatch_pending AND GREATEST(
          next_request_at,
          last_dispatch_finished_at + make_interval(secs => $1::int)
        ) <= statement_timestamp()) FROM product_lists
      )
      RETURNING list_key AS list, last_reserved_at::text AS token
    `, [minimumInterval, retention]);
    return rows[0] ?? null;
  });
}

async function pendingAdpick(db: Pool | PoolClient, { list, token }: Reservation) {
  const { rows } = await db.query<{ requested: string; pending_retention_seconds: number | null }>(`
    SELECT pending_retention_seconds, GREATEST(last_reserved_at, clock_timestamp())::text AS requested
    FROM product_lists WHERE ${pending}
  `, [list, token]);
  return rows[0];
}

async function publish(db: PoolClient, list: AdpickList, requested: string, retention: number, items: AdpickItem[]) {
  const { rowCount } = await db.query(`
    UPDATE product_lists
    SET snapshot_requested_at = $2, last_published_at = clock_timestamp(),
        snapshot_expires_at = $2::timestamptz + make_interval(secs => $3)
    WHERE list_key = $1 AND $2::timestamptz + make_interval(secs => $3) > clock_timestamp()
  `, [list, requested, retention]);
  if (!rowCount) return false;

  await db.query(`
    WITH input AS (
      SELECT * FROM jsonb_to_recordset($2::jsonb) AS item (
        "merchantKey" text, "listingKey" text, "categoryId" bigint,
        name text, "affiliateUrl" text, "imageUrl" text, "priceKrw" bigint
      )
    ), listings AS (
      INSERT INTO product_listings (merchant_key, listing_key, category_id)
      SELECT "merchantKey", "listingKey", "categoryId" FROM input
      ON CONFLICT (merchant_key, listing_key) DO UPDATE SET category_id = EXCLUDED.category_id
      RETURNING id, merchant_key, listing_key
    )
    MERGE INTO product_list_items p
    USING (SELECT * FROM listings JOIN input ON "merchantKey" = merchant_key AND "listingKey" = listing_key) i
      ON p.list_key = $1 AND p.listing_id = i.id
    WHEN MATCHED THEN UPDATE SET (product_name, affiliate_url, image_url, sale_price_krw)
      = (i.name, i."affiliateUrl", i."imageUrl", i."priceKrw")
    WHEN NOT MATCHED BY TARGET THEN
      INSERT (list_key, listing_id, product_name, affiliate_url, image_url, sale_price_krw)
      VALUES ($1, i.id, i.name, i."affiliateUrl", i."imageUrl", i."priceKrw")
    WHEN NOT MATCHED BY SOURCE AND p.list_key = $1 THEN DELETE
  `, [list, JSON.stringify(items)]);
  await db.query(prune);
  return true;
}

function finish(db: PoolClient, list: AdpickList, seconds: number | null, restartAt: string | null) {
  return db.query(`
    WITH finished AS (SELECT CASE WHEN $2::int IS NULL THEN statement_timestamp() ELSE clock_timestamp() END AS at)
    UPDATE product_lists
    SET next_request_at = GREATEST(next_request_at, finished.at + make_interval(secs => $2), $3::timestamptz),
        last_dispatch_finished_at = CASE WHEN list_key = $1 THEN finished.at ELSE last_dispatch_finished_at END,
        pending_retention_seconds = CASE WHEN list_key = $1 THEN NULL ELSE pending_retention_seconds END,
        dispatch_pending = dispatch_pending AND list_key <> $1
    FROM finished
  `, [list, seconds, restartAt]);
}

export async function synchronizeAdpick(client: AdpickClient, pool = getPool()) {
  const { minimumIntervalSeconds: interval, retentionSeconds: retention } = client;
  await cleanupAdpick(retention, pool);
  const reservation = await reserveAdpick(interval, retention, pool);
  if (!reservation) return { status: 'deferred' } as const;
  const { list } = reservation;
  const started = await pendingAdpick(pool, reservation);
  if (!started) return { status: 'superseded', list } as const;

  let response: AdpickResponse;
  try {
    response = await client.request(list);
  } catch {
    return { status: 'dispatch-unknown', list } as const;
  }
  if (response.status === 'unknown') return { status: 'dispatch-unknown', list } as const;

  const settle = (outcome: ConfirmedResponse) => locked(pool, async (db) => {
    const dispatch = await pendingAdpick(db, reservation);
    if (!dispatch) return 'superseded';
    if (outcome.status === 'failed') {
      const retry = outcome.retryAfter;
      const seconds = retry && 'seconds' in retry ? Math.max(interval, retry.seconds) : interval;
      await finish(db, list, seconds, retry && 'timestamp' in retry ? retry.timestamp : null);
      return 'provider-failed';
    }
    const retainedFor = Math.min(retention, dispatch.pending_retention_seconds ?? retention);
    const published = await publish(db, list, started.requested, retainedFor, outcome.items);
    await finish(db, list, interval, null);
    return published ? 'published' : 'expired-before-publication';
  });

  try {
    const status = await settle(response);
    if (response.status === 'complete' && response.counts) {
      return {
        status, list, counts: response.counts,
        publishedItems: status === 'published' ? response.items.length : null,
      };
    }
    return { status, list };
  } catch (error) {
    if (response.status === 'failed') throw error;
    // The failed publication rolled back, but the confirmed request consumed the shared budget.
    const status = await settle({ status: 'failed' });
    return { status: status === 'superseded' ? status : 'publication-failed', list } as const;
  }
}

export function recoverAdpick(reservation: Reservation, verifiedNotBefore: string, pool = getPool()) {
  return locked(pool, async (db) => {
    // Cast the supplied time only after finding the fenced reservation.
    if (!await pendingAdpick(db, reservation)) return false;
    const { rowCount } = await db.query(`
      SELECT 1 FROM product_lists WHERE list_key = $1 AND $2::timestamptz >= last_reserved_at
    `, [reservation.list, verifiedNotBefore]);
    if (!rowCount) return false;
    await finish(db, reservation.list, null, verifiedNotBefore);
    return true;
  });
}
