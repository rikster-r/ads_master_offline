import type { SqlExecutor } from './types';

// When the last pull of any kind, and the last full one (lookups and every
// organization refetched, see sync/pullSync.ts), completed. sync/syncCycle.ts
// spaces pulls out by these.
export const LAST_PULL_COMPLETED_KEY = 'last_pull_completed_at';
export const LAST_FULL_PULL_COMPLETED_KEY = 'last_full_pull_completed_at';

export interface SyncMetaRepository {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export function createSyncMetaRepository(db: SqlExecutor): SyncMetaRepository {
  return {
    async get(key) {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_meta WHERE key = ?;',
        [key],
      );
      return row?.value ?? null;
    },

    async set(key, value) {
      await db.runAsync(
        'INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?);',
        [key, value],
      );
    },
  };
}
