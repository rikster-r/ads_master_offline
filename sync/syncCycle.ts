import { pullSync, backfillUnknownTariffKinds, type PullSyncDeps } from './pullSync';
import { trySyncLock, releaseSyncLock, runPushQueuePass } from './pushQueue';
import { setSyncing, refreshCounts, refreshLastSyncedAt } from './syncStatus';
import {
  LAST_PULL_COMPLETED_KEY,
  LAST_FULL_PULL_COMPLETED_KEY,
  type SyncMetaRepository,
} from '@/db/repositories/syncMetaRepository';

const TARIFF_BACKFILL_BATCH = 100;
const TARIFF_BACKFILL_BUDGET_MS = 60 * 1000;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// 'auto': launch, foreground, reconnect and the periodic timer
// (hooks/useNetworkSync.ts). 'manual': the user tapping the sync button.
export type SyncTrigger = 'auto' | 'manual';

// A light pull is the house list (~100 pages) plus a detail request per
// changed house; a full pull adds the lookups and two requests for EVERY
// organization. Run on every trigger, from every device, that added up to
// far more than the server could take — so pulls are spaced out by these
// minimums. Pushing the user's own edits is never held back by them (and
// costs no requests with an empty queue). The manual intervals only debounce
// repeated taps.
const PULL_INTERVALS_MS: Record<SyncTrigger, { pull: number; full: number }> = {
  auto: { pull: 15 * MINUTE_MS, full: 6 * HOUR_MS },
  manual: { pull: 1 * MINUTE_MS, full: 10 * MINUTE_MS },
};

async function isDue(
  syncMetaRepository: SyncMetaRepository,
  key: string,
  intervalMs: number,
): Promise<boolean> {
  const last = await syncMetaRepository.get(key);
  const elapsed = last ? Date.now() - Date.parse(last) : NaN;
  // Never run, unparseable, or a clock set back: due rather than stuck.
  return !(elapsed >= 0 && elapsed < intervalMs);
}

// Shares pushQueue.ts's single-flight lock (see the comment there) rather
// than keeping its own — a direct, fire-and-forget pushQueue() call (e.g.
// from queueOperation.ts after a live edit) must not be able to race ahead
// of an in-flight cycle's Pull phase. Since this function already holds the
// shared lock for the duration of the cycle, it calls runPushQueuePass()
// (the raw, unguarded work) directly rather than the guarded pushQueue()
// wrapper, which would just see the lock already held and no-op.
export async function runSyncCycle(
  deps: PullSyncDeps,
  trigger: SyncTrigger = 'auto',
): Promise<void> {
  if (!trySyncLock()) return;
  setSyncing(true);
  try {
    const intervals = PULL_INTERVALS_MS[trigger];
    const pullDue = await isDue(deps.syncMetaRepository, LAST_PULL_COMPLETED_KEY, intervals.pull);
    const fullDue =
      pullDue &&
      (await isDue(deps.syncMetaRepository, LAST_FULL_PULL_COMPLETED_KEY, intervals.full));

    if (pullDue) await pullSync(deps, { full: fullDue });
    await runPushQueuePass();
    await refreshCounts(deps.db);
    await refreshLastSyncedAt(deps.db);
    if (pullDue) await runTariffBackfill(deps);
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
// later cycles. Runs only alongside a pull, with a short budget, so the
// one-off refetch of every house is spread out instead of saturating the
// server's rate limit.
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
