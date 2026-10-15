import { pullSync, backfillUnknownTariffKinds, type PullSyncDeps } from './pullSync';
import { trySyncLock, releaseSyncLock, runPushQueuePass } from './pushQueue';
import { setSyncing, refreshCounts, refreshLastSyncedAt } from './syncStatus';

const TARIFF_BACKFILL_BATCH = 100;
const TARIFF_BACKFILL_BUDGET_MS = 3 * 60 * 1000;

// Shares pushQueue.ts's single-flight lock (see the comment there) rather
// than keeping its own — a direct, fire-and-forget pushQueue() call (e.g.
// from queueOperation.ts after a live edit) must not be able to race ahead
// of an in-flight cycle's Pull phase. Since this function already holds the
// shared lock for the duration of the cycle, it calls runPushQueuePass()
// (the raw, unguarded work) directly rather than the guarded pushQueue()
// wrapper, which would just see the lock already held and no-op.
export async function runSyncCycle(deps: PullSyncDeps): Promise<void> {
  if (!trySyncLock()) return;
  setSyncing(true);
  try {
    await pullSync(deps);
    await runPushQueuePass();
    await refreshCounts(deps.db);
    await refreshLastSyncedAt(deps.db);
    await runTariffBackfill(deps);
  } finally {
    releaseSyncLock();
    setSyncing(false);
  }
}

// Best-effort, after Push so it never delays the user's edits: batches of
// backfillUnknownTariffKinds within a time budget, with a push pass after
// each batch — the cycle holds the shared lock throughout, so an edit queued
// meanwhile would otherwise wait for the next cycle. Stops early when a
// batch makes no progress (offline/server down); the rest is picked up by
// later cycles.
async function runTariffBackfill(deps: PullSyncDeps): Promise<void> {
  const deadline = Date.now() + TARIFF_BACKFILL_BUDGET_MS;
  try {
    while (Date.now() < deadline) {
      const { attempted, upserted, hasMore } = await backfillUnknownTariffKinds(
        deps,
        TARIFF_BACKFILL_BATCH,
      );
      if (attempted === 0) break;
      await runPushQueuePass();
      if (!hasMore || upserted === 0) break;
    }
  } catch (error) {
    console.error('Tariff backfill failed:', error);
  }
}
