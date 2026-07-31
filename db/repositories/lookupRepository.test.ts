// db/repositories/lookupRepository.test.ts
import { createLookupRepository, type LookupRowConfig } from './lookupRepository';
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

const branchConfig: LookupRowConfig<Branch> = {
  tableName: 'branches',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

describe('createLookupRepository', () => {
  it('getAll selects everything and maps rows through fromRow', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      { id: 1, name: 'Филиал 1', unused_column: 'noise' },
    ]);
    const repo = createLookupRepository<Branch>(db, branchConfig);

    const result = await repo.getAll();

    expect(db.getAllAsync).toHaveBeenCalledWith('SELECT * FROM branches;', []);
    // fromRow only picks id/name, so the extra column must not leak through.
    expect(result).toEqual([{ id: 1, name: 'Филиал 1' }]);
  });

  it('replaceAll deletes existing rows then inserts all items inside a transaction', async () => {
    const db = createMockDb();
    const repo = createLookupRepository<Branch>(db, branchConfig);

    await repo.replaceAll([
      { id: 1, name: 'Филиал 1' },
      { id: 2, name: 'Филиал 2' },
    ]);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenNthCalledWith(1, 'DELETE FROM branches;', []);
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'INSERT INTO branches (id, name) VALUES (?, ?);',
      [1, 'Филиал 1'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      3,
      'INSERT INTO branches (id, name) VALUES (?, ?);',
      [2, 'Филиал 2'],
    );
  });

  it('replaceAll with an empty list only clears the table', async () => {
    const db = createMockDb();
    const repo = createLookupRepository<Branch>(db, branchConfig);

    await repo.replaceAll([]);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM branches;', []);
  });
});
