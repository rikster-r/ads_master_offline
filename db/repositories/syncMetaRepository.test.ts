import { createSyncMetaRepository } from './syncMetaRepository';
import type { SqlExecutor } from './types';

function createMockDb(): jest.Mocked<SqlExecutor> {
  return {
    execAsync: jest.fn().mockResolvedValue(undefined),
    getAllAsync: jest.fn().mockResolvedValue([]),
    getFirstAsync: jest.fn().mockResolvedValue(null),
    runAsync: jest.fn().mockResolvedValue({ changes: 0, lastInsertRowId: 0 }),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
  };
}

describe('createSyncMetaRepository', () => {
  it('get returns null when the key is missing', async () => {
    const db = createMockDb();
    const repo = createSyncMetaRepository(db);
    expect(await repo.get('some_key')).toBeNull();
  });

  it('get returns the stored value', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ value: 'hello' });
    const repo = createSyncMetaRepository(db);

    expect(await repo.get('some_key')).toBe('hello');
    expect(db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT value FROM sync_meta WHERE key = ?;',
      ['some_key'],
    );
  });

  it('set writes via INSERT OR REPLACE', async () => {
    const db = createMockDb();
    const repo = createSyncMetaRepository(db);

    await repo.set('some_key', 'hello');

    expect(db.runAsync).toHaveBeenCalledWith(
      'INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?);',
      ['some_key', 'hello'],
    );
  });
});
