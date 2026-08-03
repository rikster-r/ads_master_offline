import { pullHouses, pullOrganizationsAndEmployees, pullSync } from './pullSync';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';
import type { SyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import type { SqlExecutor, SqlRunResult, EntityRef, LookupRepository } from '@/db/repositories/types';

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

type LocalOrganization = Organization & { local_id: string };
type LocalEmployee = Employee & { local_id: string };

interface FakeReplaceEmployeesCall {
  organizationServerId: number;
  employees: Employee[];
  protectedLocalIds: Set<string>;
}

function createFakeOrganizationsRepository(
  localOrgs: LocalOrganization[],
  employeesByOrgLocalId: Record<string, LocalEmployee[]> = {},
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
      return localOrgs;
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
    async getEmployeesByOrganizationLocalId(organizationLocalId: string) {
      return employeesByOrgLocalId[organizationLocalId] ?? [];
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
    async removeByServerId(serverId: number) {
      this.removed.push(serverId);
    },
  };
}

describe('pullOrganizationsAndEmployees', () => {
  it('upserts an organization with no pending op and replaces employees with an empty protected-ids set', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 1, name: 'Acme', local_id: 'srv:1' },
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
      { id: 1, name: 'Acme', local_id: 'srv:1' },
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

  it('removes a local organization missing from the server list when no pending op references it', async () => {
    const localOrgs: LocalOrganization[] = [
      { id: 7, name: 'Old Org', local_id: 'srv:7' },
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
      { id: 7, name: 'Old Org', local_id: 'srv:7' },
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
      { id: null, name: 'Never Synced', local_id: 'local:ghost' } as unknown as LocalOrganization,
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
      { id: 1, name: 'Acme', local_id: 'srv:1' },
    ];
    const localEmployees: LocalEmployee[] = [
      { id: 10, organization_id: 1, full_name: 'John', position: 'Plumber', phone: '123', note: null, local_id: 'local:employee-a' },
      { id: 11, organization_id: 1, full_name: 'Jane', position: 'Plumber', phone: '456', note: null, local_id: 'srv:11' },
    ];
    const organizationsRepo = createFakeOrganizationsRepository(localOrgs, {
      'srv:1': localEmployees,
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
      { id: 1, name: 'Acme', local_id: 'srv:1' },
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

    const db = createFakeDb([]);
    const syncMetaRepository = createFakeSyncMetaRepository(() => callOrder.push('syncMeta'));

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
    expect(callOrder.slice(-3)).toEqual(['organizations', 'houses', 'syncMeta']);

    expect(organizationsRepo.upserted).toEqual([orgDetail]);
    expect(housesRepo.upserted.map((h) => h.id)).toEqual([5]);

    expect(syncMetaRepository.setCalls).toHaveLength(1);
    expect(syncMetaRepository.setCalls[0].key).toBe('last_pull_completed_at');
    expect(() => new Date(syncMetaRepository.setCalls[0].value).toISOString()).not.toThrow();
  });
});
