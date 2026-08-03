import { pullHouses } from './pullSync';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { SqlExecutor, SqlRunResult, EntityRef } from '@/db/repositories/types';

type LocalHouse = House & { local_id: string };

function createFakeHousesRepository(
  localHouses: LocalHouse[],
): HousesRepository & { upserted: HouseDetailed[]; removed: number[] } {
  return {
    upserted: [],
    removed: [],
    async getAllSummaries() {
      return localHouses;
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
    },
    async removeByServerId(serverId: number) {
      this.removed.push(serverId);
    },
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
});
