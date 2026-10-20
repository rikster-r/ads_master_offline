import {
  runInitialDownload,
  isInitialDownloadComplete,
  type InitialDownloadDeps,
  type DownloadProgress,
} from './initialDownload';
import type { LookupRepository } from '@/db/repositories/types';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';
import type { SyncMetaRepository } from '@/db/repositories/syncMetaRepository';

function createFakeLookupRepository<T>(): LookupRepository<T> {
  let items: T[] = [];
  return {
    async getAll() {
      return items;
    },
    async replaceAll(newItems: T[]) {
      items = newItems;
    },
  };
}

function createFakeHousesRepository(): HousesRepository & { upserted: HouseDetailed[] } {
  return {
    upserted: [],
    async getAllSummaries() {
      return [];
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
    async removeByServerId() {},
    async setFileLocalPath() {},
  };
}

function createFakeOrganizationsRepository(): OrganizationsRepository & {
  upsertedOrganizations: OrganizationDetailed[];
  employeesByOrg: Record<number, Employee[]>;
} {
  return {
    upsertedOrganizations: [],
    employeesByOrg: {},
    async getAllSummaries() {
      return [];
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
    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      return this.employeesByOrg[organizationServerId] ?? [];
    },
    async getEmployeesByOrganizationLocalId() {
      return [];
    },
    async getEmployeeDirtyFlagsByOrganizationLocalId() {
      return [];
    },
    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      this.upsertedOrganizations.push(org);
    },
    async replaceEmployeesForOrganization(organizationServerId: number, employees: Employee[]) {
      this.employeesByOrg[organizationServerId] = employees;
    },
    async replaceEmployeesForOrganizationPreservingPending(
      organizationServerId: number,
      employees: Employee[],
    ) {
      this.employeesByOrg[organizationServerId] = employees;
    },
    async removeEmployeeByServerId() {},
    async removeEmployeeByLocalId() {},
    async removeByServerId() {},
  };
}

function createFakeSyncMetaRepository(): SyncMetaRepository {
  const store: Record<string, string> = {};
  return {
    async get(key: string) {
      return store[key] ?? null;
    },
    async set(key: string, value: string) {
      store[key] = value;
    },
  };
}

function buildDeps(
  responses: Record<string, unknown>,
  overrides: Partial<InitialDownloadDeps> = {},
): { deps: InitialDownloadDeps; callOrder: string[] } {
  const callOrder: string[] = [];
  const deps: InitialDownloadDeps = {
    fetchJson: async <T,>(path: string): Promise<T> => {
      callOrder.push(path);
      if (!(path in responses)) throw new Error(`Unexpected path in test: ${path}`);
      return responses[path] as T;
    },
    lookupRepositories: {
      branches: createFakeLookupRepository(),
      schedules: createFakeLookupRepository(),
      addressTypes: createFakeLookupRepository(),
      resourceOrganizations: createFakeLookupRepository(),
    },
    organizationsRepository: createFakeOrganizationsRepository(),
    housesRepository: createFakeHousesRepository(),
    syncMetaRepository: createFakeSyncMetaRepository(),
    ...overrides,
  };
  return { deps, callOrder };
}

describe('runInitialDownload', () => {
  it('downloads lookups, then organizations with employees, then houses, and marks completion', async () => {
    const housesRepo = createFakeHousesRepository();
    const organizationsRepo = createFakeOrganizationsRepository();
    const syncMetaRepo = createFakeSyncMetaRepository();

    const { deps, callOrder } = buildDeps(
      {
        '/branches': [{ id: 1, name: 'Филиал 1' }],
        '/schedules': [
          { id: 1, working: 5, day_off: 2, start_time: '09:00', end_time: '18:00' },
        ],
        '/address-types': [{ id: 1, name: 'МКД' }],
        '/resource-organizations': [{ id: 1, name: 'Водоканал' }],
        '/organizations': [{ id: 7, name: 'ООО Ромашка' }],
        '/organizations/7': {
          id: 7,
          name: 'ООО Ромашка',
          full_name: null,
          address: null,
          phones: [],
          schedule_id: 1,
          time_from: '09:00',
          time_end: '18:00',
          start_cooperation: '2025-01-01',
          end_cooperation: null,
          branch_id: 1,
          note: null,
        },
        '/organizations/7/employees': [
          { id: 55, organization_id: 7, full_name: 'Иванов', position: 'Электрик', phone: '111', note: null },
        ],
        '/houses?per_page=500&page=1': {
          data: [{ id: 100 }],
          meta: { current_page: 1, last_page: 1 },
        },
        '/houses/100': { id: 100, organization_id: 7 },
      },
      {
        organizationsRepository: organizationsRepo,
        housesRepository: housesRepo,
        syncMetaRepository: syncMetaRepo,
      },
    );

    const progressEvents: DownloadProgress[] = [];
    await runInitialDownload(deps, (p) => progressEvents.push(p));

    expect(callOrder.indexOf('/organizations')).toBeLessThan(
      callOrder.indexOf('/houses?per_page=500&page=1'),
    );
    expect(organizationsRepo.upsertedOrganizations).toHaveLength(1);
    expect(organizationsRepo.employeesByOrg[7]).toHaveLength(1);
    expect(housesRepo.upserted.map((h) => h.id)).toEqual([100]);

    expect(
      progressEvents.some((p) => p.stage === 'lookups' && p.completed === p.total && p.total === 4),
    ).toBe(true);
    expect(
      progressEvents.some((p) => p.stage === 'organizations' && p.completed === 1 && p.total === 1),
    ).toBe(true);
    expect(
      progressEvents.some((p) => p.stage === 'houses' && p.completed === 1 && p.total === 1),
    ).toBe(true);

    expect(await syncMetaRepo.get('initial_download_completed_at')).not.toBeNull();
    // So the first sync cycle afterwards doesn't pull everything again.
    expect(await syncMetaRepo.get('last_pull_completed_at')).not.toBeNull();
    expect(await syncMetaRepo.get('last_full_pull_completed_at')).not.toBeNull();
  });

  it('paginates through all house list pages before fetching details', async () => {
    const housesRepo = createFakeHousesRepository();

    const { deps } = buildDeps(
      {
        '/branches': [],
        '/schedules': [],
        '/address-types': [],
        '/resource-organizations': [],
        '/organizations': [],
        '/houses?per_page=500&page=1': {
          data: [{ id: 1 }],
          meta: { current_page: 1, last_page: 2 },
        },
        '/houses?per_page=500&page=2': {
          data: [{ id: 2 }],
          meta: { current_page: 2, last_page: 2 },
        },
        '/houses/1': { id: 1 },
        '/houses/2': { id: 2 },
      },
      { housesRepository: housesRepo },
    );

    await runInitialDownload(deps, () => {});

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1, 2]);
  });

  it('fetches house details concurrently instead of one at a time', async () => {
    const houseIds = Array.from({ length: 6 }, (_, i) => i + 1);
    let activeFetches = 0;
    let maxActiveFetches = 0;

    const housesRepo = createFakeHousesRepository();
    const deps: InitialDownloadDeps = {
      fetchJson: async <T,>(path: string): Promise<T> => {
        if (path.startsWith('/houses/')) {
          activeFetches++;
          maxActiveFetches = Math.max(maxActiveFetches, activeFetches);
          await new Promise((resolve) => setTimeout(resolve, 10));
          activeFetches--;
          const id = Number(path.replace('/houses/', ''));
          return { id } as unknown as T;
        }
        if (path === '/houses?per_page=500&page=1') {
          return { data: houseIds.map((id) => ({ id })), meta: { current_page: 1, last_page: 1 } } as unknown as T;
        }
        return [] as unknown as T;
      },
      lookupRepositories: {
        branches: createFakeLookupRepository(),
        schedules: createFakeLookupRepository(),
        addressTypes: createFakeLookupRepository(),
        resourceOrganizations: createFakeLookupRepository(),
      },
      organizationsRepository: createFakeOrganizationsRepository(),
      housesRepository: housesRepo,
      syncMetaRepository: createFakeSyncMetaRepository(),
    };

    await runInitialDownload(deps, () => {});

    // Proves the fetches actually overlap (a naive one-at-a-time loop would
    // never see more than 1 active fetch) without pinning the exact pool size.
    expect(maxActiveFetches).toBeGreaterThan(1);
    expect(housesRepo.upserted.map((h) => h.id).sort((a, b) => a - b)).toEqual(houseIds);
  });

  it('never calls housesRepository.upsertFromServer concurrently, even while fetches overlap', async () => {
    const houseIds = [1, 2, 3, 4];
    let activeWrites = 0;
    let sawOverlappingWrites = false;

    const housesRepo: HousesRepository & { upserted: HouseDetailed[] } = {
      upserted: [],
      async getAllSummaries() {
        return [];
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
        activeWrites++;
        if (activeWrites > 1) sawOverlappingWrites = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        this.upserted.push(house);
        activeWrites--;
        return [];
      },
      async removeByServerId() {},
      async setFileLocalPath() {},
    };

    const deps: InitialDownloadDeps = {
      fetchJson: async <T,>(path: string): Promise<T> => {
        if (path.startsWith('/houses/')) {
          await new Promise((resolve) => setTimeout(resolve, 10));
          const id = Number(path.replace('/houses/', ''));
          return { id } as unknown as T;
        }
        if (path === '/houses?per_page=500&page=1') {
          return { data: houseIds.map((id) => ({ id })), meta: { current_page: 1, last_page: 1 } } as unknown as T;
        }
        return [] as unknown as T;
      },
      lookupRepositories: {
        branches: createFakeLookupRepository(),
        schedules: createFakeLookupRepository(),
        addressTypes: createFakeLookupRepository(),
        resourceOrganizations: createFakeLookupRepository(),
      },
      organizationsRepository: createFakeOrganizationsRepository(),
      housesRepository: housesRepo,
      syncMetaRepository: createFakeSyncMetaRepository(),
    };

    await runInitialDownload(deps, () => {});

    expect(sawOverlappingWrites).toBe(false);
    expect(housesRepo.upserted).toHaveLength(4);
  });

  it('on a retry, skips houses a failed attempt already stored at the current updated_at', async () => {
    const housesRepo = createFakeHousesRepository();
    housesRepo.getAllSummaries = async () =>
      [
        { id: 1, updated_at: '2026-10-01' },
        { id: 2, updated_at: '2026-09-01' },
      ] as Awaited<ReturnType<HousesRepository['getAllSummaries']>>;

    const { deps, callOrder } = buildDeps(
      {
        '/branches': [],
        '/schedules': [],
        '/address-types': [],
        '/resource-organizations': [],
        '/organizations': [],
        '/houses?per_page=500&page=1': {
          data: [
            { id: 1, updated_at: '2026-10-01' },
            { id: 2, updated_at: '2026-10-02' },
            { id: 3, updated_at: '2026-10-03' },
          ],
          meta: { current_page: 1, last_page: 1 },
        },
        '/houses/2': { id: 2 },
        '/houses/3': { id: 3 },
      },
      { housesRepository: housesRepo },
    );

    const progressEvents: DownloadProgress[] = [];
    await runInitialDownload(deps, (p) => progressEvents.push(p));

    expect(callOrder).not.toContain('/houses/1');
    expect(housesRepo.upserted.map((h) => h.id).sort((a, b) => a - b)).toEqual([2, 3]);
    const houseProgress = progressEvents.filter((p) => p.stage === 'houses');
    expect(houseProgress[0]).toEqual({ stage: 'houses', completed: 1, total: 3 });
    expect(houseProgress[houseProgress.length - 1]).toEqual({
      stage: 'houses',
      completed: 3,
      total: 3,
    });
  });
});

describe('isInitialDownloadComplete', () => {
  it('is false when no completion marker is stored', async () => {
    const repo = createFakeSyncMetaRepository();
    expect(await isInitialDownloadComplete(repo)).toBe(false);
  });

  it('is true once a completion marker is stored', async () => {
    const repo = createFakeSyncMetaRepository();
    await repo.set('initial_download_completed_at', new Date().toISOString());
    expect(await isInitialDownloadComplete(repo)).toBe(true);
  });
});
