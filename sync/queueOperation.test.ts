import type { SqlExecutor, SqlRunResult } from '@/db/repositories/types';

// The real @react-native-community/netinfo module talks to a native module
// that isn't available under Jest; use the package's own official Jest mock
// (same approach db/client.test.ts uses for expo-sqlite) instead of letting
// jest.spyOn touch the real implementation.
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock'),
);

function createFakeSqlExecutor(overrides: Partial<SqlExecutor> = {}): SqlExecutor {
  return {
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(
      async (): Promise<SqlRunResult> => ({ changes: 1, lastInsertRowId: 1 }),
    ),
    getAllAsync: jest.fn(async () => []),
    getFirstAsync: jest.fn(async () => null),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
    ...overrides,
  };
}

const baseParams = {
  primaryEntity: { type: 'house' as const, localId: 'h-1' },
  affectedEntities: [{ type: 'house' as const, localId: 'h-1' }],
  method: 'PUT' as const,
  endpointTemplate: '/houses/h-1',
  body: { note: 'x' },
};

describe('queueOperation', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('runs applyLocally and inserts the pending_operations row inside the same transaction', async () => {
    const calls: string[] = [];
    const db = createFakeSqlExecutor({
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
        calls.push('tx-start');
        await task();
        calls.push('tx-end');
      }),
      runAsync: jest.fn(async (): Promise<SqlRunResult> => {
        calls.push('insert');
        return { changes: 1, lastInsertRowId: 1 };
      }),
    });

    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const { queueOperation } = require('./queueOperation');

    const applyLocally = jest.fn(async () => {
      calls.push('applyLocally');
    });

    await queueOperation({ ...baseParams, applyLocally });

    expect(calls).toEqual(['tx-start', 'applyLocally', 'insert', 'tx-end']);
  });

  it('inserts a pending_operations row with the expected shape', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const { queueOperation } = require('./queueOperation');

    await queueOperation({
      ...baseParams,
      applyLocally: jest.fn(async () => {}),
    });

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    const [sql, params] = (db.runAsync as jest.Mock).mock.calls[0];
    expect(sql).toEqual(expect.stringContaining('INSERT INTO pending_operations'));
    expect(params).toEqual([
      'PUT',
      '/houses/h-1',
      JSON.stringify({ note: 'x' }),
      expect.any(String),
      'house',
      'h-1',
      JSON.stringify([{ type: 'house', localId: 'h-1' }]),
    ]);
  });

  it.each([undefined, null])(
    'stores body_json as "{}" (not the unstringifiable JS value) when body is %p, e.g. for a bodyless DELETE',
    async (body) => {
      const db = createFakeSqlExecutor();
      jest.doMock('@/db/client', () => ({
        getDb: jest.fn().mockResolvedValue(db),
      }));
      const netinfo = require('@react-native-community/netinfo');
      netinfo.fetch.mockResolvedValue({ isConnected: false });

      const { queueOperation } = require('./queueOperation');

      await queueOperation({
        ...baseParams,
        method: 'DELETE',
        body,
        applyLocally: jest.fn(async () => {}),
      });

      const [, params] = (db.runAsync as jest.Mock).mock.calls.find(([sql]) =>
        sql.includes('INSERT INTO pending_operations'),
      );
      // body_json is TEXT NOT NULL — JSON.stringify(undefined) would produce
      // the JS value `undefined`, not a string, which would violate that
      // constraint. Confirm queueOperation falls back to '{}' instead.
      expect(params[2]).toBe('{}');
    },
  );

  it('for a DELETE, snapshots the server_id into entity_server_ids BEFORE applyLocally removes the row, in the same transaction', async () => {
    const calls: string[] = [];
    const db = createFakeSqlExecutor({
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
        calls.push('tx-start');
        await task();
        calls.push('tx-end');
      }),
      runAsync: jest.fn(async (sql: string): Promise<SqlRunResult> => {
        if (sql.includes('INSERT OR REPLACE INTO entity_server_ids')) calls.push('snapshot');
        if (sql.includes('INSERT INTO pending_operations')) calls.push('insert');
        return { changes: 1, lastInsertRowId: 1 };
      }),
    });
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const { queueOperation } = require('./queueOperation');

    await queueOperation({
      ...baseParams,
      method: 'DELETE',
      body: undefined,
      applyLocally: jest.fn(async () => {
        calls.push('applyLocally');
      }),
    });

    expect(calls).toEqual(['tx-start', 'snapshot', 'applyLocally', 'insert', 'tx-end']);
    const [, snapshotParams] = (db.runAsync as jest.Mock).mock.calls[0];
    expect(snapshotParams).toEqual(['house', 'h-1']);
  });

  it('does not snapshot entity_server_ids for a non-DELETE operation', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const { queueOperation } = require('./queueOperation');

    await queueOperation({ ...baseParams, applyLocally: jest.fn(async () => {}) });

    const sqls = (db.runAsync as jest.Mock).mock.calls.map(([sql]) => sql as string);
    expect(sqls.some((sql) => sql.includes('entity_server_ids'))).toBe(false);
  });

  it('does not call pushQueue when NetInfo reports offline', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const { queueOperation } = require('./queueOperation');
    const pushQueueModule = require('./pushQueue');
    const spy = jest.spyOn(pushQueueModule, 'pushQueue');

    await queueOperation({
      ...baseParams,
      applyLocally: jest.fn(async () => {}),
    });

    expect(spy).not.toHaveBeenCalled();
  });

  it('calls pushQueue (fire-and-forget) when NetInfo reports online', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: true });

    const { queueOperation } = require('./queueOperation');
    const pushQueueModule = require('./pushQueue');
    const spy = jest.spyOn(pushQueueModule, 'pushQueue').mockResolvedValue(undefined);

    await queueOperation({
      ...baseParams,
      applyLocally: jest.fn(async () => {}),
    });

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('refreshes the pending count after queueing an operation', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: false });

    const syncStatus = require('./syncStatus');
    const refreshCountsSpy = jest.spyOn(syncStatus, 'refreshCounts').mockResolvedValue(undefined);

    const { queueOperation } = require('./queueOperation');

    await queueOperation({
      ...baseParams,
      applyLocally: jest.fn(async () => {}),
    });

    expect(refreshCountsSpy).toHaveBeenCalledWith(db);
  });

  it('resolves even if the fire-and-forget pushQueue rejects', async () => {
    const db = createFakeSqlExecutor();
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(db),
    }));
    const netinfo = require('@react-native-community/netinfo');
    netinfo.fetch.mockResolvedValue({ isConnected: true });

    const { queueOperation } = require('./queueOperation');
    const pushQueueModule = require('./pushQueue');
    jest.spyOn(pushQueueModule, 'pushQueue').mockRejectedValue(new Error('boom'));
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      queueOperation({
        ...baseParams,
        applyLocally: jest.fn(async () => {}),
      }),
    ).resolves.toBeUndefined();

    // Let the fire-and-forget rejection's .catch() microtask run.
    await Promise.resolve();
    await Promise.resolve();

    consoleErrorSpy.mockRestore();
  });
});
