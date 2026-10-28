import {
  backfillUnknownTariffKinds,
  pullHouses,
  pullOrganizationsAndEmployees,
  pullSync,
  resolveConflicts,
} from './pullSync';
import { cleanupStaleFiles } from './fileCache';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';
import type { SyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import type { SqlExecutor, SqlRunResult, EntityRef, LookupRepository } from '@/db/repositories/types';

jest.mock('./fileCache', () => ({ cleanupStaleFiles: jest.fn() }));

type LocalHouse = House & { local_id: string; date_maintenance_to?: string | null };

function createFakeHousesRepository(
  localHouses: LocalHouse[],
): HousesRepository & { upserted: HouseDetailed[]; removed: number[] } {
  return {
    upserted: [],
    removed: [],
    async getAllSummaries() {
      return localHouses.map((h) => ({ ...h, date_maintenance_to: h.date_maintenance_to ?? null }));
    },
    async getDirtyFlagsByServerId() {
      return [];
    },
    async getServerIdsWithUnknownTariffKind() {
      return [];
    },
    async getDetailByServerId() {
      return null;
    },
    async getDetailByLocalId() {
      return null;
    },
    async getSummariesByOrganizationServerId() {
      return [];
    },
    async getSummariesByOrganizationLocalId() {
      return [];
    },
    async upsertFromServer(house: HouseDetailed) {
      this.upserted.push(house);
      return [];
    },
    async removeByServerId(serverId: number) {
      this.removed.push(serverId);
    },
    async setFileLocalPath() {},
  };
}

interface FakePendingOp {
  id: number;
  affected_entities: string;
}

function createFakeDb(pendingOps: FakePendingOp[]): SqlExecutor & { deletedIds: number[] } {
  const deletedIds: number[] = [];

  const getAllAsync = async <T>(sql: string): Promise<T[]> => {
    if (sql.includes('FROM pending_operations')) {
      return pendingOps.map((op) => ({
        id: op.id,
        affected_entities: op.affected_entities,
      })) as unknown as T[];
    }
    return [] as T[];
  };

  const runAsync = async (sql: string, params: unknown[]): Promise<SqlRunResult> => {
    if (sql.includes('DELETE FROM pending_operations')) {
      const [id] = params as [number];
      deletedIds.push(id);
    }
    return { changes: 1, lastInsertRowId: 1 };
  };

  return {
    execAsync: async () => {},
    runAsync,
    getAllAsync,
    getFirstAsync: async () => null,
    withTransactionAsync: async (task) => {
      await task();
    },
    deletedIds,
  };
}

// A db whose pending DELETEs (joined with entity_server_ids) resolve to the
// given server ids per entity type.
function createFakeDbWithPendingDeletes(
  serverIdsByType: Partial<Record<EntityRef['type'], number[]>>,
): SqlExecutor & { deletedIds: number[] } {
  const db = createFakeDb([]);
  const baseGetAllAsync = db.getAllAsync;
  db.getAllAsync = async <T,>(sql: string, params?: unknown[]): Promise<T[]> => {
    if (sql.includes('JOIN entity_server_ids')) {
      const [type] = (params ?? []) as [EntityRef['type']];
      return (serverIdsByType[type] ?? []).map((server_id) => ({ server_id })) as T[];
    }
    return baseGetAllAsync<T>(sql, params ?? []);
  };
  return db;
}

function buildFetchJson(
  responses: Record<string, unknown>,
): <T>(path: string) => Promise<T> {
  return async <T,>(path: string): Promise<T> => {
    if (!(path in responses)) throw new Error(`Unexpected path in test: ${path}`);
    return responses[path] as T;
  };
}

describe('pullHouses', () => {
  it('fetches detail and upserts a house whose server updated_at differs from the local copy', async () => {
    const localHouses: LocalHouse[] = [
      { id: 1, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:1' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [{ id: 1, updated_at: '2026-02-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
      '/houses/1': { id: 1, updated_at: '2026-02-01T00:00:00Z' },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1]);
  });

  it('does NOT fetch detail or upsert a house whose server updated_at matches the local copy', async () => {
    const localHouses: LocalHouse[] = [
      { id: 1, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:1' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    const db = createFakeDb([]);
    const detailFetches: string[] = [];
    const fetchJson = async <T,>(path: string): Promise<T> => {
      if (path === '/houses/1') detailFetches.push(path);
      const responses: Record<string, unknown> = {
        '/houses?per_page=100&page=1': {
          data: [{ id: 1, updated_at: '2026-01-01T00:00:00Z' }],
          meta: { current_page: 1, last_page: 1 },
        },
      };
      return responses[path] as T;
    };

    await pullHouses({ fetchJson, housesRepo, db });

    expect(detailFetches).toHaveLength(0);
    expect(housesRepo.upserted).toHaveLength(0);
  });

  it('does NOT fetch detail or upsert a house whose updated_at differs but is locally dirty (unsynced edit in progress)', async () => {
    const localHouses: LocalHouse[] = [
      { id: 1, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:1' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    housesRepo.getDirtyFlagsByServerId = async () => [{ server_id: 1, dirty: 1 }];
    const db = createFakeDb([]);
    const detailFetches: string[] = [];
    const fetchJson = async <T,>(path: string): Promise<T> => {
      if (path === '/houses/1') detailFetches.push(path);
      const responses: Record<string, unknown> = {
        '/houses?per_page=100&page=1': {
          data: [{ id: 1, updated_at: '2026-02-01T00:00:00Z' }], // differs from local
          meta: { current_page: 1, last_page: 1 },
        },
      };
      return responses[path] as T;
    };

    await pullHouses({ fetchJson, housesRepo, db });

    expect(detailFetches).toHaveLength(0);
    expect(housesRepo.upserted).toHaveLength(0);
  });

  it('DOES fetch detail and upsert a changed house that is NOT dirty', async () => {
    const localHouses: LocalHouse[] = [
      { id: 1, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:1' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    housesRepo.getDirtyFlagsByServerId = async () => [{ server_id: 1, dirty: 0 }];
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [{ id: 1, updated_at: '2026-02-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
      '/houses/1': { id: 1, updated_at: '2026-02-01T00:00:00Z' },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1]);
  });

  it('does NOT refetch an unchanged house just because its tariff open_ended flag is unknown (that is the post-push backfill\'s job)', async () => {
    const localHouses: LocalHouse[] = [
      { id: 1, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:1' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    housesRepo.getServerIdsWithUnknownTariffKind = async () => [1];
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [{ id: 1, updated_at: '2026-01-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.upserted).toHaveLength(0);
  });

  it('does NOT re-download a house deleted locally whose DELETE has not been sent yet', async () => {
    const housesRepo = createFakeHousesRepository([]);
    const db = createFakeDbWithPendingDeletes({ house: [42] });
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [{ id: 42, updated_at: '2026-02-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.upserted).toHaveLength(0);
  });

  it('fetches detail and upserts a house id that is new (not present locally at all)', async () => {
    const housesRepo = createFakeHousesRepository([]);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [{ id: 42, updated_at: '2026-02-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
      '/houses/42': { id: 42, updated_at: '2026-02-01T00:00:00Z' },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([42]);
  });

  it('removes a local house missing from the server list when no pending operation references it', async () => {
    const localHouses: LocalHouse[] = [
      { id: 5, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:5' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [],
        meta: { current_page: 1, last_page: 1 },
      },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.removed).toEqual([5]);
  });

  it('STILL removes a local house missing from the server list even when a pending operation references it, and deletes that pending operation', async () => {
    const localHouses: LocalHouse[] = [
      { id: 5, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:5' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    const pendingOps: FakePendingOp[] = [
      {
        id: 99,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const fetchJson = buildFetchJson({
      '/houses?per_page=100&page=1': {
        data: [],
        meta: { current_page: 1, last_page: 1 },
      },
    });

    await pullHouses({ fetchJson, housesRepo, db });

    expect(housesRepo.removed).toEqual([5]);
    expect(db.deletedIds).toEqual([99]);
  });

  it('accumulates stale paths from every changed house and cleans them up once at the end', async () => {
    const localHouses: LocalHouse[] = [
      { local_id: 'h1', id: 1, updated_at: 'old' } as LocalHouse,
      { local_id: 'h2', id: 2, updated_at: 'old' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    let upsertCallCount = 0;
    housesRepo.upsertFromServer = async () => {
      upsertCallCount++;
      return [`file:///cache/stale-${upsertCallCount}.jpg`];
    };
    const fetchJson = jest.fn((path: string) => {
      if (path.startsWith('/houses?')) {
        return Promise.resolve({
          data: [
            { id: 1, updated_at: 'new' },
            { id: 2, updated_at: 'new' },
          ],
          meta: { current_page: 1, last_page: 1 },
        });
      }
      return Promise.resolve({ id: 1 });
    }) as unknown as <T>(path: string) => Promise<T>;
    const db = createFakeDb([]);

    await pullHouses({ fetchJson, housesRepo, db });

    expect(cleanupStaleFiles).toHaveBeenCalledWith([
      'file:///cache/stale-1.jpg',
      'file:///cache/stale-2.jpg',
    ]);
  });

  it('flushes accumulated stale paths via cleanupStaleFiles even when a later house upsert throws', async () => {
    const localHouses: LocalHouse[] = [
      { local_id: 'h1', id: 1, updated_at: 'old' } as LocalHouse,
      { local_id: 'h2', id: 2, updated_at: 'old' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    let upsertCallCount = 0;
    housesRepo.upsertFromServer = async () => {
      upsertCallCount++;
      if (upsertCallCount === 1) return ['file:///cache/stale-1.jpg'];
      throw new Error('boom');
    };
    const fetchJson = jest.fn((path: string) => {
      if (path.startsWith('/houses?')) {
        return Promise.resolve({
          data: [
            { id: 1, updated_at: 'new' },
            { id: 2, updated_at: 'new' },
          ],
          meta: { current_page: 1, last_page: 1 },
        });
      }
      return Promise.resolve({ id: 1 });
    }) as unknown as <T>(path: string) => Promise<T>;
    const db = createFakeDb([]);

    await expect(pullHouses({ fetchJson, housesRepo, db })).rejects.toThrow('boom');

    expect(cleanupStaleFiles).toHaveBeenCalledWith(['file:///cache/stale-1.jpg']);
  });

  it('fetches changed-house details concurrently instead of one at a time', async () => {
    const houseIds = [1, 2, 3, 4, 5, 6];
    const localHouses: LocalHouse[] = houseIds.map(
      (id) => ({ local_id: `h${id}`, id, updated_at: 'old' }) as LocalHouse,
    );
    const housesRepo = createFakeHousesRepository(localHouses);
    let activeFetches = 0;
    let maxActiveFetches = 0;

    const fetchJson = (async <T,>(path: string): Promise<T> => {
      if (path.startsWith('/houses?')) {
        return {
          data: houseIds.map((id) => ({ id, updated_at: 'new' })),
          meta: { current_page: 1, last_page: 1 },
        } as unknown as T;
      }
      activeFetches++;
      maxActiveFetches = Math.max(maxActiveFetches, activeFetches);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeFetches--;
      return { id: Number(path.replace('/houses/', '')) } as unknown as T;
    }) as <T>(path: string) => Promise<T>;
    const db = createFakeDb([]);

    await pullHouses({ fetchJson, housesRepo, db });

    expect(maxActiveFetches).toBeGreaterThan(1);
    expect(housesRepo.upserted.map((h) => h.id).sort((a, b) => a - b)).toEqual(houseIds);
  });

  it('never calls housesRepo.upsertFromServer concurrently, even while fetches overlap', async () => {
    const houseIds = [1, 2, 3, 4];
    const localHouses: LocalHouse[] = houseIds.map(
      (id) => ({ local_id: `h${id}`, id, updated_at: 'old' }) as LocalHouse,
    );
    const housesRepo = createFakeHousesRepository(localHouses);
    let activeWrites = 0;
    let sawOverlappingWrites = false;
    housesRepo.upsertFromServer = async (house) => {
      activeWrites++;
      if (activeWrites > 1) sawOverlappingWrites = true;
      await new Promise((resolve) => setTimeout(resolve, 5));
      housesRepo.upserted.push(house);
      activeWrites--;
      return [];
    };

    const fetchJson = (async <T,>(path: string): Promise<T> => {
      if (path.startsWith('/houses?')) {
        return {
          data: houseIds.map((id) => ({ id, updated_at: 'new' })),
          meta: { current_page: 1, last_page: 1 },
        } as unknown as T;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { id: Number(path.replace('/houses/', '')) } as unknown as T;
    }) as <T>(path: string) => Promise<T>;
    const db = createFakeDb([]);

    await pullHouses({ fetchJson, housesRepo, db });

    expect(sawOverlappingWrites).toBe(false);
    expect(housesRepo.upserted).toHaveLength(4);
  });
});

type LocalHouseSummary = House & { local_id: string; date_maintenance_to?: string | null };

describe('backfillUnknownTariffKinds', () => {
  function dbWithDirtyFlags(dirtyByServerId: Record<number, number>) {
    const db = createFakeDb([]);
    db.getFirstAsync = async <T,>(sql: string, params?: unknown[]): Promise<T | null> => {
      if (sql.includes('SELECT dirty FROM houses')) {
        const [serverId] = (params ?? []) as [number];
        return { dirty: dirtyByServerId[serverId] ?? 0 } as T;
      }
      return null;
    };
    return db;
  }

  it('refetches and upserts only one batch, and reports whether more remain', async () => {
    const housesRepo = createFakeHousesRepository([]);
    housesRepo.getServerIdsWithUnknownTariffKind = async () => [1, 2, 3];
    const fetchJson = buildFetchJson({
      '/houses/1': { id: 1 },
      '/houses/2': { id: 2 },
    });

    const result = await backfillUnknownTariffKinds(
      { fetchJson, housesRepo, db: dbWithDirtyFlags({}) },
      2,
    );

    expect(housesRepo.upserted.map((h) => h.id).sort()).toEqual([1, 2]);
    expect(result).toEqual({ attempted: 2, upserted: 2, hasMore: true });
  });

  it('skips a house that became dirty while its detail was being fetched', async () => {
    const housesRepo = createFakeHousesRepository([]);
    housesRepo.getServerIdsWithUnknownTariffKind = async () => [1, 2];
    const fetchJson = buildFetchJson({
      '/houses/1': { id: 1 },
      '/houses/2': { id: 2 },
    });

    const result = await backfillUnknownTariffKinds(
      { fetchJson, housesRepo, db: dbWithDirtyFlags({ 2: 1 }) },
      100,
    );

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1]);
    expect(result).toEqual({ attempted: 2, upserted: 1, hasMore: false });
  });

  it('does not throw when some fetches fail — the rest are still upserted', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const housesRepo = createFakeHousesRepository([]);
    housesRepo.getServerIdsWithUnknownTariffKind = async () => [1, 2];
    const fetchJson = buildFetchJson({ '/houses/2': { id: 2 } }); // /houses/1 throws

    const result = await backfillUnknownTariffKinds(
      { fetchJson, housesRepo, db: dbWithDirtyFlags({}) },
      100,
    );

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([2]);
    expect(result).toEqual({ attempted: 2, upserted: 1, hasMore: false });
    warnSpy.mockRestore();
  });
});

function createFakeHousesRepositoryWithSummaries(
  summaries: LocalHouseSummary[],
): HousesRepository & { getAllSummariesCalls: number[] } {
  const getAllSummariesCalls: number[] = [];
  return {
    getAllSummariesCalls,
    async getAllSummaries() {
      getAllSummariesCalls.push(getAllSummariesCalls.length + 1);
      return summaries.map((h) => ({ ...h, date_maintenance_to: h.date_maintenance_to ?? null }));
    },
    async getDirtyFlagsByServerId() {
      return [];
    },
    async getServerIdsWithUnknownTariffKind() {
      return [];
    },
    async getDetailByServerId() {
      return null;
    },
    async getDetailByLocalId() {
      return null;
    },
    async getSummariesByOrganizationServerId() {
      return [];
    },
    async getSummariesByOrganizationLocalId() {
      return [];
    },
    async upsertFromServer() {
      return [];
    },
    async removeByServerId() {},
    async setFileLocalPath() {},
  };
}

describe('resolveConflicts', () => {
  it('leaves a pending op untouched when the house ref baseUpdatedAt matches the current local updated_at', async () => {
    const pendingOps: FakePendingOp[] = [
      {
        id: 1,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const housesRepo = createFakeHousesRepositoryWithSummaries([
      {
        id: 5,
        updated_at: '2026-01-01T00:00:00Z',
        full_address: 'ул. Ленина, 5',
        city: 'Город',
        local_id: 'srv:5',
      } as LocalHouseSummary,
    ]);
    const onConflict = jest.fn();

    await resolveConflicts({ db, housesRepo, onConflict });

    expect(db.deletedIds).toEqual([]);
    expect(onConflict).not.toHaveBeenCalled();
  });

  it('deletes the pending op and notifies (mentioning the address) when the house ref baseUpdatedAt differs from the current local updated_at', async () => {
    const pendingOps: FakePendingOp[] = [
      {
        id: 2,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const housesRepo = createFakeHousesRepositoryWithSummaries([
      {
        id: 5,
        updated_at: '2026-03-01T00:00:00Z',
        full_address: 'ул. Ленина, 5',
        city: 'Город',
        local_id: 'srv:5',
      } as LocalHouseSummary,
    ]);
    const onConflict = jest.fn();

    await resolveConflicts({ db, housesRepo, onConflict });

    expect(db.deletedIds).toEqual([2]);
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(onConflict.mock.calls[0][0]).toContain('ул. Ленина, 5');
  });

  it('drops the whole composite op (house + organization refs) when only the house ref conflicts', async () => {
    const pendingOps: FakePendingOp[] = [
      {
        id: 3,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
          { type: 'organization', localId: 'srv:1' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const housesRepo = createFakeHousesRepositoryWithSummaries([
      {
        id: 5,
        updated_at: '2026-03-01T00:00:00Z',
        full_address: 'ул. Ленина, 5',
        city: 'Город',
        local_id: 'srv:5',
      } as LocalHouseSummary,
    ]);
    const onConflict = jest.fn();

    await resolveConflicts({ db, housesRepo, onConflict });

    expect(db.deletedIds).toEqual([3]);
    expect(onConflict).toHaveBeenCalledTimes(1);
  });

  it('never drops and never compares an op with no house ref, or a house ref with no baseUpdatedAt (create)', async () => {
    const pendingOps: FakePendingOp[] = [
      {
        id: 4,
        affected_entities: JSON.stringify([
          { type: 'organization', localId: 'srv:1' } as EntityRef,
        ]),
      },
      {
        id: 5,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'local:new-house' } as EntityRef, // create: no baseUpdatedAt
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const housesRepo = createFakeHousesRepositoryWithSummaries([]);
    const onConflict = jest.fn();

    await resolveConflicts({ db, housesRepo, onConflict });

    // getAllSummaries is now called unconditionally up front regardless of
    // whether any op needs a house comparison, so what actually matters here
    // is that no conflict/deletion/notification happened for these ops.
    expect(db.deletedIds).toEqual([]);
    expect(onConflict).not.toHaveBeenCalled();
  });

  it('keeps checking subsequent house refs in a composite op after an earlier ref does not conflict', async () => {
    const pendingOps: FakePendingOp[] = [
      {
        id: 6,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
          { type: 'house', localId: 'srv:7', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const housesRepo = createFakeHousesRepositoryWithSummaries([
      {
        id: 5,
        updated_at: '2026-01-01T00:00:00Z', // matches baseUpdatedAt: no conflict
        full_address: 'ул. Ленина, 5',
        city: 'Город',
        local_id: 'srv:5',
      } as LocalHouseSummary,
      {
        id: 7,
        updated_at: '2026-04-01T00:00:00Z', // differs from baseUpdatedAt: conflicts
        full_address: 'ул. Пушкина, 7',
        city: 'Город',
        local_id: 'srv:7',
      } as LocalHouseSummary,
    ]);
    const onConflict = jest.fn();

    await resolveConflicts({ db, housesRepo, onConflict });

    expect(db.deletedIds).toEqual([6]);
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(onConflict.mock.calls[0][0]).toContain('ул. Пушкина, 7');
  });
});

type LocalOrganization = Organization & { local_id: string; dirty: number };
type EmployeeDirtyFlag = { local_id: string; dirty: number };

interface FakeReplaceEmployeesCall {
  organizationServerId: number;
  employees: Employee[];
  protectedLocalIds: Set<string>;
}

function createFakeOrganizationsRepository(
  localOrgs: LocalOrganization[],
  employeeDirtyFlagsByOrgLocalId: Record<string, EmployeeDirtyFlag[]> = {},
): OrganizationsRepository & {
  upserted: OrganizationDetailed[];
  removed: number[];
  replaceEmployeesCalls: FakeReplaceEmployeesCall[];
} {
  return {
    upserted: [],
    removed: [],
    replaceEmployeesCalls: [],
    async getAllSummaries() {
      return localOrgs.map((org) => ({ end_cooperation: null, ...org }));
    },
    async getDetailByServerId() {
      return null;
    },
    async getDetailByLocalId() {
      return null;
    },
    async getLocalIdByServerId() {
      return null;
    },
    async getEmployeesByOrganizationServerId() {
      return [];
    },
    async getEmployeesByOrganizationLocalId() {
      return [];
    },
    async getEmployeeDirtyFlagsByOrganizationLocalId(organizationLocalId: string) {
      return employeeDirtyFlagsByOrgLocalId[organizationLocalId] ?? [];
    },
    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      this.upserted.push(org);
    },
    async replaceEmployeesForOrganization() {},
    async replaceEmployeesForOrganizationPreservingPending(
      organizationServerId: number,
      employees: Employee[],
      protectedLocalIds: Set<string>,
    ) {
      this.replaceEmployeesCalls.push({ organizationServerId, employees, protectedLocalIds });
    },
    async removeEmployeeByServerId() {},
    async removeEmployeeByLocalId() {},
    async removeByServerId(serverId: number) {
      this.removed.push(serverId);
    },
  };
}

describe('pullOrganizationsAndEmployees', () => {
  it('upserts an organization with no pending op and replaces employees with an empty protected-ids set', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDb([]);
    const detail: OrganizationDetailed = {
      id: 1,
      name: 'Acme',
      full_name: null,
      address: null,
      phones: [],
      schedule_id: 1,
      time_from: '08:00',
      time_end: '17:00',
      start_cooperation: '2020-01-01',
      end_cooperation: null,
      branch_id: 1,
      note: null,
    };
    const employees: Employee[] = [
      { id: 10, organization_id: 1, full_name: 'John', position: 'Plumber', phone: '123', note: null },
    ];
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
      '/organizations/1': detail,
      '/organizations/1/employees': employees,
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.upserted).toEqual([detail]);
    expect(organizationsRepo.replaceEmployeesCalls).toEqual([
      { organizationServerId: 1, employees, protectedLocalIds: new Set() },
    ]);
  });

  it('does NOT upsert the organization or replace its employees when a pending op references the organization', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const pendingOps: FakePendingOp[] = [
      {
        id: 1,
        affected_entities: JSON.stringify([
          { type: 'organization', localId: 'srv:1' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.upserted).toEqual([]);
    expect(organizationsRepo.replaceEmployeesCalls).toEqual([]);
  });

  it('does NOT re-download an organization, or an employee, deleted locally whose DELETE has not been sent yet', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDbWithPendingDeletes({ organization: [2], employee: [11] });
    const detail = { id: 1, name: 'Acme' } as OrganizationDetailed;
    const kept: Employee = { id: 10, organization_id: 1, full_name: 'John', position: 'Plumber', phone: '1', note: null };
    const deleted: Employee = { id: 11, organization_id: 1, full_name: 'Ann', position: 'Plumber', phone: '2', note: null };
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }, { id: 2, name: 'Deleted locally' }],
      '/organizations/1': detail,
      '/organizations/1/employees': [kept, deleted],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.upserted.map((o) => o.id)).toEqual([1]);
    expect(organizationsRepo.replaceEmployeesCalls[0].employees).toEqual([kept]);
  });

  it('removes a local organization missing from the server list when no pending op references it', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 7, name: 'Old Org', local_id: 'srv:7', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/organizations': [],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.removed).toEqual([7]);
  });

  it('does NOT remove a local organization missing from the server list when a pending op references it', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 7, name: 'Old Org', local_id: 'srv:7', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const pendingOps: FakePendingOp[] = [
      {
        id: 1,
        affected_entities: JSON.stringify([
          { type: 'organization', localId: 'srv:7' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const fetchJson = buildFetchJson({
      '/organizations': [],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.removed).toEqual([]);
  });

  it('does NOT remove a local organization with a null server_id (never synced) even when no pending op protects it', async () => {
    // An offline-created organization not yet synced has id: null. It's
    // absent from the server list (of course — it has no server id to match
    // against), and here deliberately has no pending op referencing it
    // either, so this exercises the local.id != null guard itself rather
    // than the pendingKeys protection exercised by the test above.
    const localOrgs: LocalOrganization[] = [
      {
        id: null,
        name: 'Never Synced',
        local_id: 'local:ghost',
        dirty: 0,
      } as unknown as LocalOrganization,
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/organizations': [],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.removed).toEqual([]);
  });

  it('includes an employee with a pending op in protectedLocalIds when its organization is being refreshed', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const employeeDirtyFlags: EmployeeDirtyFlag[] = [
      { local_id: 'local:employee-a', dirty: 0 },
      { local_id: 'srv:11', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs, {
      'srv:1': employeeDirtyFlags,
    });
    const pendingOps: FakePendingOp[] = [
      {
        id: 1,
        affected_entities: JSON.stringify([
          { type: 'employee', localId: 'local:employee-a' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    const detail: OrganizationDetailed = {
      id: 1,
      name: 'Acme',
      full_name: null,
      address: null,
      phones: [],
      schedule_id: 1,
      time_from: '08:00',
      time_end: '17:00',
      start_cooperation: '2020-01-01',
      end_cooperation: null,
      branch_id: 1,
      note: null,
    };
    const serverEmployees: Employee[] = [
      { id: 11, organization_id: 1, full_name: 'Jane', position: 'Plumber', phone: '456', note: null },
    ];
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
      '/organizations/1': detail,
      '/organizations/1/employees': serverEmployees,
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.replaceEmployeesCalls).toEqual([
      {
        organizationServerId: 1,
        employees: serverEmployees,
        protectedLocalIds: new Set(['local:employee-a']),
      },
    ]);
  });

  it('does NOT upsert an organization with dirty=1 even when no pending op references it (orphaned composite-op scenario)', async () => {
    // Simulates a composite op (house + organization + employee refs) that
    // wrote dirty=1 to the organization row instantly via applyLocally, then
    // was later dropped WHOLESALE (house conflict in resolveConflicts, or the
    // house being deleted server-side in pullHouses) before it ever reached
    // the server -- pendingKeys is rebuilt fresh each Pull cycle from
    // pending_operations, so once that row is gone there is no pending op
    // left referencing this organization at all, even though its edit was
    // never sent. dirty=1 must protect it on its own.
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 1 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDb([]);
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.upserted).toEqual([]);
    expect(organizationsRepo.replaceEmployeesCalls).toEqual([]);
  });

  it('upserts an organization with dirty=0 and no pending op normally (clean entities still refresh)', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const db = createFakeDb([]);
    const detail: OrganizationDetailed = {
      id: 1,
      name: 'Acme',
      full_name: null,
      address: null,
      phones: [],
      schedule_id: 1,
      time_from: '08:00',
      time_end: '17:00',
      start_cooperation: '2020-01-01',
      end_cooperation: null,
      branch_id: 1,
      note: null,
    };
    const employees: Employee[] = [];
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
      '/organizations/1': detail,
      '/organizations/1/employees': employees,
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.upserted).toEqual([detail]);
  });

  it('includes a dirty=1 employee in protectedLocalIds even with no pending op referencing that employee, when its (clean) organization is being refreshed', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const employeeDirtyFlags: EmployeeDirtyFlag[] = [
      { local_id: 'local:employee-a', dirty: 1 },
      { local_id: 'srv:11', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs, {
      'srv:1': employeeDirtyFlags,
    });
    const db = createFakeDb([]); // no pending op anywhere
    const detail: OrganizationDetailed = {
      id: 1,
      name: 'Acme',
      full_name: null,
      address: null,
      phones: [],
      schedule_id: 1,
      time_from: '08:00',
      time_end: '17:00',
      start_cooperation: '2020-01-01',
      end_cooperation: null,
      branch_id: 1,
      note: null,
    };
    const serverEmployees: Employee[] = [
      { id: 11, organization_id: 1, full_name: 'Jane', position: 'Plumber', phone: '456', note: null },
    ];
    const fetchJson = buildFetchJson({
      '/organizations': [{ id: 1, name: 'Acme' }],
      '/organizations/1': detail,
      '/organizations/1/employees': serverEmployees,
    });

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(organizationsRepo.replaceEmployeesCalls).toEqual([
      {
        organizationServerId: 1,
        employees: serverEmployees,
        protectedLocalIds: new Set(['local:employee-a']),
      },
    ]);
  });

  it('fetches organization details concurrently instead of one at a time', async () => {
    const orgIds = [1, 2, 3, 4, 5, 6];
    const organizationsRepo = createFakeOrganizationsRepository([]);
    const db = createFakeDb([]);
    let activeFetches = 0;
    let maxActiveFetches = 0;

    const fetchJson = (async <T,>(path: string): Promise<T> => {
      if (path === '/organizations') {
        return orgIds.map((id) => ({ id, name: `Org ${id}` })) as unknown as T;
      }
      activeFetches++;
      maxActiveFetches = Math.max(maxActiveFetches, activeFetches);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeFetches--;
      if (path.endsWith('/employees')) return [] as unknown as T;
      const id = Number(path.replace('/organizations/', ''));
      return {
        id,
        name: `Org ${id}`,
        full_name: null,
        address: null,
        phones: [],
        schedule_id: 1,
        time_from: '08:00',
        time_end: '17:00',
        start_cooperation: '2020-01-01',
        end_cooperation: null,
        branch_id: 1,
        note: null,
      } as unknown as T;
    }) as <T>(path: string) => Promise<T>;

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(maxActiveFetches).toBeGreaterThan(1);
    expect(organizationsRepo.upserted.map((o) => o.id).sort((a, b) => a - b)).toEqual(orgIds);
  });

  it('never calls organizationsRepo.upsertOrganizationFromServer concurrently, even while fetches overlap', async () => {
    const orgIds = [1, 2, 3, 4];
    const organizationsRepo = createFakeOrganizationsRepository([]);
    let activeWrites = 0;
    let sawOverlappingWrites = false;
    organizationsRepo.upsertOrganizationFromServer = async (org) => {
      activeWrites++;
      if (activeWrites > 1) sawOverlappingWrites = true;
      await new Promise((resolve) => setTimeout(resolve, 5));
      organizationsRepo.upserted.push(org);
      activeWrites--;
    };
    const db = createFakeDb([]);

    const fetchJson = (async <T,>(path: string): Promise<T> => {
      if (path === '/organizations') {
        return orgIds.map((id) => ({ id, name: `Org ${id}` })) as unknown as T;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (path.endsWith('/employees')) return [] as unknown as T;
      const id = Number(path.replace('/organizations/', ''));
      return {
        id,
        name: `Org ${id}`,
        full_name: null,
        address: null,
        phones: [],
        schedule_id: 1,
        time_from: '08:00',
        time_end: '17:00',
        start_cooperation: '2020-01-01',
        end_cooperation: null,
        branch_id: 1,
        note: null,
      } as unknown as T;
    }) as <T>(path: string) => Promise<T>;

    await pullOrganizationsAndEmployees({ fetchJson, organizationsRepo, db });

    expect(sawOverlappingWrites).toBe(false);
    expect(organizationsRepo.upserted).toHaveLength(4);
  });
});

function createFakeLookupRepository<T>(
  items: T[],
  onReplaceAll?: () => void,
): LookupRepository<T> & { replaceAllCalls: T[][] } {
  return {
    replaceAllCalls: [],
    async getAll() {
      return items;
    },
    async replaceAll(newItems: T[]) {
      this.replaceAllCalls.push(newItems);
      onReplaceAll?.();
    },
  };
}

function createFakeSyncMetaRepository(
  onSet?: () => void,
): SyncMetaRepository & {
  setCalls: Array<{ key: string; value: string }>;
} {
  return {
    setCalls: [],
    async get() {
      return null;
    },
    async set(key: string, value: string) {
      this.setCalls.push({ key, value });
      onSet?.();
    },
  };
}

describe('pullSync', () => {
  it('refreshes lookups, pulls organizations before houses, and sets last_pull_completed_at last', async () => {
    const callOrder: string[] = [];
    const conflictMessages: string[] = [];

    const branches: Branch[] = [{ id: 1, name: 'Branch 1' }];
    const schedules: Schedule[] = [
      { id: 1, working: 1, day_off: 0, start_time: '08:00', end_time: '17:00' },
    ];
    const addressTypes: AddressType[] = [{ id: 1, name: 'Type 1' }];
    const resourceOrganizations: ResourceOrganization[] = [{ id: 1, name: 'Resource Org 1' }];

    const branchesRepo = createFakeLookupRepository<Branch>([], () =>
      callOrder.push('lookup:branches'),
    );
    const schedulesRepo = createFakeLookupRepository<Schedule>([], () =>
      callOrder.push('lookup:schedules'),
    );
    const addressTypesRepo = createFakeLookupRepository<AddressType>([], () =>
      callOrder.push('lookup:addressTypes'),
    );
    const resourceOrganizationsRepo = createFakeLookupRepository<ResourceOrganization>([], () =>
      callOrder.push('lookup:resourceOrganizations'),
    );

    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1', dirty: 0 },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs);
    const orgDetail: OrganizationDetailed = {
      id: 1,
      name: 'Acme',
      full_name: null,
      address: null,
      phones: [],
      schedule_id: 1,
      time_from: '08:00',
      time_end: '17:00',
      start_cooperation: '2020-01-01',
      end_cooperation: null,
      branch_id: 1,
      note: null,
    };

    const localHouses: LocalHouse[] = [
      { id: 5, updated_at: '2026-01-01T00:00:00Z', local_id: 'srv:5' } as LocalHouse,
    ];
    const housesRepo = createFakeHousesRepository(localHouses);
    const houseDetail: HouseDetailed = { id: 5, updated_at: '2026-02-01T00:00:00Z' } as HouseDetailed;

    // Pending op on house srv:5 whose baseUpdatedAt is stale relative to what
    // Pull just learned (2026-02-01) -- this is resolveConflicts's own input,
    // deliberately conflicting so its callback (the marker below) actually
    // fires, proving resolveConflicts runs (not just that it's a no-op call)
    // in its correct place: after houses, before syncMeta.
    const pendingOps: FakePendingOp[] = [
      {
        id: 42,
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'srv:5', baseUpdatedAt: '2026-01-01T00:00:00Z' } as EntityRef,
        ]),
      },
    ];
    const db = createFakeDb(pendingOps);
    // pullHouses's getAllSummaries() call (1st) must see the pre-pull local
    // state to decide whether to fetch/upsert the detail; resolveConflicts's
    // getAllSummaries() call (2nd) runs afterwards and, in a real repo, would
    // see the just-upserted row -- simulated here by returning updated data
    // from the 2nd call onwards.
    let getAllSummariesCallCount = 0;
    housesRepo.getAllSummaries = async () => {
      getAllSummariesCallCount++;
      if (getAllSummariesCallCount === 1) {
        return localHouses.map((h) => ({ ...h, date_maintenance_to: h.date_maintenance_to ?? null }));
      }
      return [
        {
          id: 5,
          updated_at: '2026-02-01T00:00:00Z',
          full_address: 'ул. Тестовая, 5',
          city: 'Город',
          local_id: 'srv:5',
          date_maintenance_to: null,
        } as LocalHouse & { date_maintenance_to: string | null },
      ];
    };
    const syncMetaRepository = createFakeSyncMetaRepository(() => callOrder.push('syncMeta'));
    const onConflict = (message: string) => {
      callOrder.push('resolveConflicts');
      conflictMessages.push(message);
    };

    const responses: Record<string, unknown> = {
      '/branches': branches,
      '/schedules': schedules,
      '/address-types': addressTypes,
      '/resource-organizations': resourceOrganizations,
      '/organizations': [{ id: 1, name: 'Acme' }],
      '/organizations/1': orgDetail,
      '/organizations/1/employees': [],
      '/houses?per_page=100&page=1': {
        data: [{ id: 5, updated_at: '2026-02-01T00:00:00Z' }],
        meta: { current_page: 1, last_page: 1 },
      },
      '/houses/5': houseDetail,
    };
    const fetchJson = async <T,>(path: string): Promise<T> => {
      if (!(path in responses)) throw new Error(`Unexpected path in test: ${path}`);
      if (path === '/organizations') callOrder.push('organizations');
      if (path === '/houses?per_page=100&page=1') callOrder.push('houses');
      return responses[path] as T;
    };

    await pullSync({
      fetchJson,
      db,
      housesRepo,
      organizationsRepo,
      lookupRepositories: {
        branches: branchesRepo,
        schedules: schedulesRepo,
        addressTypes: addressTypesRepo,
        resourceOrganizations: resourceOrganizationsRepo,
      },
      syncMetaRepository,
      onConflict,
    });

    expect(branchesRepo.replaceAllCalls).toEqual([branches]);
    expect(schedulesRepo.replaceAllCalls).toEqual([schedules]);
    expect(addressTypesRepo.replaceAllCalls).toEqual([addressTypes]);
    expect(resourceOrganizationsRepo.replaceAllCalls).toEqual([resourceOrganizations]);

    // The relative order among the 4 lookup refreshes is incidental (they're
    // independent lookup tables with no cross-dependency), so only assert
    // that all 4 happened exactly once each, all before 'organizations', and
    // that the real invariant -- organizations, then houses, then syncMeta --
    // holds at the end.
    const lookupCalls = callOrder.filter((call) => call.startsWith('lookup:'));
    expect(new Set(lookupCalls)).toEqual(
      new Set([
        'lookup:branches',
        'lookup:schedules',
        'lookup:addressTypes',
        'lookup:resourceOrganizations',
      ]),
    );
    const lastLookupIndex = Math.max(...lookupCalls.map((call) => callOrder.indexOf(call)));
    expect(callOrder.indexOf('organizations')).toBeGreaterThan(lastLookupIndex);
    expect(callOrder.slice(-5)).toEqual([
      'organizations',
      'houses',
      'resolveConflicts',
      'syncMeta',
      'syncMeta',
    ]);

    expect(organizationsRepo.upserted).toEqual([orgDetail]);
    expect(housesRepo.upserted.map((h) => h.id)).toEqual([5]);

    // resolveConflicts ran and actually did something (dropped the stale
    // pending op and notified) -- not just present as a no-op call in the
    // ordering.
    expect(db.deletedIds).toEqual([42]);
    expect(conflictMessages).toHaveLength(1);
    expect(conflictMessages[0]).toContain('ул. Тестовая, 5');

    expect(syncMetaRepository.setCalls.map((c) => c.key)).toEqual([
      'last_pull_completed_at',
      'last_full_pull_completed_at',
    ]);
    expect(() => new Date(syncMetaRepository.setCalls[0].value).toISOString()).not.toThrow();
  });

  it('a light pull skips the lookups and existing organizations, fetches only new ones, and records only last_pull_completed_at', async () => {
    const lookupRepo = () => createFakeLookupRepository<never>([]);
    const organizationsRepo = createFakeOrganizationsRepository([
      { id: 1, name: 'Known', local_id: 'srv:1', dirty: 0 },
    ]);
    const newOrg = { id: 2, name: 'New' } as OrganizationDetailed;
    const syncMetaRepository = createFakeSyncMetaRepository();
    const requested: string[] = [];
    const responses: Record<string, unknown> = {
      '/organizations': [{ id: 1, name: 'Known' }, newOrg],
      '/organizations/2': newOrg,
      '/organizations/2/employees': [],
      '/houses?per_page=100&page=1': { data: [], meta: { current_page: 1, last_page: 1 } },
    };
    const fetchJson = async <T,>(path: string): Promise<T> => {
      if (!(path in responses)) throw new Error(`Unexpected path in test: ${path}`);
      requested.push(path);
      return responses[path] as T;
    };

    await pullSync(
      {
        fetchJson,
        db: createFakeDb([]),
        housesRepo: createFakeHousesRepository([]),
        organizationsRepo,
        lookupRepositories: {
          branches: lookupRepo(),
          schedules: lookupRepo(),
          addressTypes: lookupRepo(),
          resourceOrganizations: lookupRepo(),
        },
        syncMetaRepository,
        onConflict: () => {},
      },
      { full: false },
    );

    expect(requested.sort()).toEqual(
      ['/houses?per_page=100&page=1', '/organizations', '/organizations/2', '/organizations/2/employees'].sort(),
    );
    expect(organizationsRepo.upserted).toEqual([newOrg]);
    expect(syncMetaRepository.setCalls.map((c) => c.key)).toEqual(['last_pull_completed_at']);
  });
});
