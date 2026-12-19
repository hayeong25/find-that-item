import { createHash, timingSafeEqual } from 'node:crypto';
import { configuredAdpickClient, configuredAdpickRetentionSeconds, isAdpickDisabled } from '../../../../server/products/adpick.ts';
import { cleanupAdpick } from '../../../../server/products/adpick-repository.ts';
import { synchronizeAdpick } from '../../../../server/products/sync-adpick.ts';

export const runtime = 'nodejs';

function syncResponse(body: object, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function hashAuthorization(value: string) {
  return createHash('sha256').update(value).digest();
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret?.trim()) return syncResponse({ status: 'disabled' }, 503);

  const receivedAuthorization = hashAuthorization(request.headers.get('Authorization') ?? '');
  const expectedAuthorization = hashAuthorization(`Bearer ${cronSecret}`);
  if (!timingSafeEqual(receivedAuthorization, expectedAuthorization)) {
    return syncResponse({ status: 'unauthorized' }, 401);
  }

  try {
    if (isAdpickDisabled()) {
      if (process.env.DATABASE_URL) await cleanupAdpick(null);
      return syncResponse({ status: 'provider-disabled' }, 200);
    }

    const adpickClient = configuredAdpickClient();
    if (!adpickClient) {
      if (process.env.DATABASE_URL) await cleanupAdpick(configuredAdpickRetentionSeconds());
      return syncResponse({ status: 'provider-disabled' }, 503);
    }

    const syncResult = await synchronizeAdpick(adpickClient);
    console.info('adpick-sync', JSON.stringify(syncResult));
    if (syncResult.status === 'provider-failed') return syncResponse(syncResult, 502);
    if (syncResult.status === 'dispatch-unknown') return syncResponse(syncResult, 503);
    if (syncResult.status === 'publication-failed') return syncResponse(syncResult, 500);
    return syncResponse(syncResult, 200);
  } catch {
    return syncResponse({ status: 'sync-failed' }, 500);
  }
}
