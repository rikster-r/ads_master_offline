import type { SqlExecutor } from '@/db/repositories/types';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';

const LAST_PULL_COMPLETED_KEY = 'last_pull_completed_at';

export interface SyncStatus {
  state: 'idle' | 'syncing';
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
}

function initialStatus(): SyncStatus {
  return {
    state: 'idle',
    isOnline: true, // optimistic default until useNetworkSync's first NetInfo check reports otherwise
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
  };
}

let status: SyncStatus = initialStatus();
type Listener = (status: SyncStatus) => void;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) listener(status);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSyncing(syncing: boolean): void {
  status = { ...status, state: syncing ? 'syncing' : 'idle' };
  notify();
}

export function setOnline(isOnline: boolean): void {
  status = { ...status, isOnline };
  notify();
}

export async function refreshCounts(db: SqlExecutor): Promise<void> {
  const rows = await db.getAllAsync<{ status: string; count: number }>(
    `SELECT status, COUNT(*) as count FROM pending_operations WHERE status IN ('pending', 'failed') GROUP BY status;`,
    [],
  );
  const pendingCount = rows.find((r) => r.status === 'pending')?.count ?? 0;
  const failedCount = rows.find((r) => r.status === 'failed')?.count ?? 0;
  status = { ...status, pendingCount, failedCount };
  notify();
}

export async function refreshLastSyncedAt(db: SqlExecutor): Promise<void> {
  const lastSyncedAt = await createSyncMetaRepository(db).get(LAST_PULL_COMPLETED_KEY);
  status = { ...status, lastSyncedAt };
  notify();
}

export async function getFailedOperations(
  db: SqlExecutor,
): Promise<{ type: string; lastError: string | null }[]> {
  const rows = await db.getAllAsync<{ primary_entity_type: string; last_error: string | null }>(
    `SELECT primary_entity_type, last_error FROM pending_operations WHERE status = 'failed';`,
    [],
  );
  return rows.map((r) => ({ type: r.primary_entity_type, lastError: r.last_error }));
}

// Module-level state has no natural full-reset point in normal app flow (unlike
// e.g. pushQueue.ts's isRunning flag, which is always paired release/acquire) —
// exported strictly for test isolation between test files/cases.
export function __resetSyncStatusForTests(): void {
  status = initialStatus();
  listeners.clear();
}
