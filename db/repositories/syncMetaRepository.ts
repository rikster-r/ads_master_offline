import type { SqlExecutor } from './types';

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
