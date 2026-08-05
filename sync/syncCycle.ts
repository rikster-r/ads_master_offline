import { pullSync, type PullSyncDeps } from './pullSync';
import { trySyncLock, releaseSyncLock, runPushQueuePass } from './pushQueue';
import { setSyncing, refreshCounts, refreshLastSyncedAt } from './syncStatus';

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
  } finally {
    releaseSyncLock();
    setSyncing(false);
  }
}
