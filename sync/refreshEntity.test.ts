import {
  refreshHouseFromServer,
  refreshAllHousesFromServer,
  refreshOrganizationFromServer,
  refreshAllOrganizationsFromServer,
} from './refreshEntity';
import { cleanupStaleFiles } from './fileCache';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';

jest.mock('./fileCache', () => ({ cleanupStaleFiles: jest.fn() }));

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

describe('refreshHouseFromServer', () => {
  it('fetches the house detail and upserts it into the repository', async () => {
    const housesRepo = createFakeHousesRepository();
    const fetchJson = async <T>(path: string): Promise<T> => {
      expect(path).toBe('/houses/100');
      return { id: 100 } as unknown as T;
    };

    await refreshHouseFromServer({ fetchJson, housesRepo }, 100);

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([100]);
  });

  it('cleans up stale files returned by upsertFromServer', async () => {
    const housesRepo = createFakeHousesRepository();
    housesRepo.upsertFromServer = async () => ['file:///cache/stale.jpg'];
    const fetchJson = jest.fn().mockResolvedValue({ id: 1 });

    await refreshHouseFromServer({ fetchJson, housesRepo }, 1);

    expect(cleanupStaleFiles).toHaveBeenCalledWith(['file:///cache/stale.jpg']);
  });
});

describe('refreshAllHousesFromServer', () => {
  it('paginates through the house list and upserts every detail', async () => {
    const housesRepo = createFakeHousesRepository();
    const responses: Record<string, unknown> = {
      '/houses?per_page=100&page=1': {
        data: [{ id: 1 }, { id: 2 }],
        meta: { current_page: 1, last_page: 1 },
      },
      '/houses/1': { id: 1 },
      '/houses/2': { id: 2 },
    };
    const fetchJson = async <T>(path: string): Promise<T> => responses[path] as T;

    await refreshAllHousesFromServer({ fetchJson, housesRepo });

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1, 2]);
  });
});

describe('refreshOrganizationFromServer', () => {
  it('fetches organization detail and employees, then writes both', async () => {
    const organizationsRepo = createFakeOrganizationsRepository();
    const responses: Record<string, unknown> = {
      '/organizations/7': { id: 7, name: 'ООО Ромашка' },
      '/organizations/7/employees': [
        { id: 55, organization_id: 7, full_name: 'Иванов', position: 'Электрик', phone: '111', note: null },
      ],
    };
    const fetchJson = async <T>(path: string): Promise<T> => responses[path] as T;

    await refreshOrganizationFromServer({ fetchJson, organizationsRepo }, 7);

    expect(organizationsRepo.upsertedOrganizations.map((o) => o.id)).toEqual([7]);
    expect(organizationsRepo.employeesByOrg[7]).toHaveLength(1);
  });
});

describe('refreshAllOrganizationsFromServer', () => {
  it('fetches every organization and its employees', async () => {
    const organizationsRepo = createFakeOrganizationsRepository();
    const responses: Record<string, unknown> = {
      '/organizations': [{ id: 7, name: 'ООО Ромашка' }],
      '/organizations/7': { id: 7, name: 'ООО Ромашка' },
      '/organizations/7/employees': [],
    };
    const fetchJson = async <T>(path: string): Promise<T> => responses[path] as T;

    await refreshAllOrganizationsFromServer({ fetchJson, organizationsRepo });

    expect(organizationsRepo.upsertedOrganizations.map((o) => o.id)).toEqual([7]);
  });
});
