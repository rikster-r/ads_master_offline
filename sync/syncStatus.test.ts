import {
  getSyncStatus,
  subscribe,
  setSyncing,
  setOnline,
  __resetSyncStatusForTests,
  refreshCounts,
  refreshLastSyncedAt,
  getFailedOperations,
} from './syncStatus';
import type { SqlExecutor } from '@/db/repositories/types';

function createFakeDb(overrides: Partial<SqlExecutor> = {}): SqlExecutor {
  return {
    execAsync: jest.fn(),
    getAllAsync: jest.fn().mockResolvedValue([]),
    getFirstAsync: jest.fn().mockResolvedValue(null),
    runAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (task) => task()),
    ...overrides,
  } as unknown as SqlExecutor;
}

beforeEach(() => {
  __resetSyncStatusForTests();
});

describe('syncStatus pub-sub core', () => {
  it('starts idle, online, with zero counts and no last-synced time', () => {
    expect(getSyncStatus()).toEqual({
      state: 'idle',
      isOnline: true,
      pendingCount: 0,
      failedCount: 0,
      lastSyncedAt: null,
    });
  });

  it('setSyncing updates state and notifies subscribers', () => {
    const listener = jest.fn();
    subscribe(listener);

    setSyncing(true);

    expect(getSyncStatus().state).toBe('syncing');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ state: 'syncing' }));
  });

  it('setOnline updates isOnline and notifies subscribers', () => {
    const listener = jest.fn();
    subscribe(listener);

    setOnline(false);

    expect(getSyncStatus().isOnline).toBe(false);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ isOnline: false }));
  });

  it('unsubscribe stops further notifications', () => {
    const listener = jest.fn();
    const unsubscribe = subscribe(listener);
    unsubscribe();

    setSyncing(true);

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('refreshCounts', () => {
  it('reads pending and failed counts via a single GROUP BY query and updates status', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        { status: 'pending', count: 3 },
        { status: 'failed', count: 1 },
      ]),
    });

    await refreshCounts(db);

    expect(getSyncStatus()).toMatchObject({ pendingCount: 3, failedCount: 1 });
  });

  it('defaults both counts to 0 when there are no matching rows', async () => {
    const db = createFakeDb({ getAllAsync: jest.fn().mockResolvedValue([]) });

    await refreshCounts(db);

    expect(getSyncStatus()).toMatchObject({ pendingCount: 0, failedCount: 0 });
  });
});

describe('refreshLastSyncedAt', () => {
  it('reads last_pull_completed_at from sync_meta and updates status', async () => {
    const db = createFakeDb({
      getFirstAsync: jest.fn().mockResolvedValue({ value: '2026-08-04T12:00:00.000Z' }),
    });

    await refreshLastSyncedAt(db);

    expect(getSyncStatus().lastSyncedAt).toBe('2026-08-04T12:00:00.000Z');
  });
});

describe('getFailedOperations', () => {
  it('returns entity type and last_error for every failed operation', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        { primary_entity_type: 'house', last_error: 'Validation failed' },
      ]),
    });

    const result = await getFailedOperations(db);

    expect(result).toEqual([{ type: 'house', lastError: 'Validation failed' }]);
  });
});
