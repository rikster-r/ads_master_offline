// db/repositories/housesRepository.test.ts
import { createHousesRepository } from './housesRepository';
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

describe('createHousesRepository', () => {
  it('getAllSummaries selects from houses joined with organizations, ordered by nothing (sorting is the caller\'s job)', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([]);
    const repo = createHousesRepository(db);

    await repo.getAllSummaries();

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('LEFT JOIN organizations'),
      [],
    );
  });

  it('getDetailByServerId returns null when the house does not exist', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createHousesRepository(db);

    const result = await repo.getDetailByServerId(999);

    expect(result).toBeNull();
  });

  it('getDetailByServerId assembles a HouseDetailed from the house row plus child tables', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM houses')) {
        return {
          local_id: 'srv:100',
          server_id: 100,
          city: 'Москва',
          street: 'ул. Ленина',
          number: '5',
          full_address: 'г. Москва, ул. Ленина, д. 5',
          region: null,
          area: null,
          complex: null,
          frame: null,
          building: null,
          count_entrance: null,
          count_floor: null,
          count_apartment: null,
          square: null,
          intercom_code: null,
          key_location: null,
          maintenance_from: '08:00',
          maintenance_to: '17:00',
          lat: '55.75',
          long: '37.61',
          organization_server_id: null,
          address_type_id: 2,
          commercial: 0,
          note: null,
          created_at: null,
          server_updated_at: null,
          deleted_at: null,
          exist_time: null,
          arrival_time: null,
          barrier: 0,
          basement: 0,
          technical_floor: 0,
          vru: null,
          dhw: null,
          cws: null,
          heating_unit: null,
          pump: null,
        };
      }
      if (sql.includes('FROM house_tariffs')) {
        return {
          server_id: null,
          branch_id: null,
          organization_server_id: null,
          date_maintenance_from: null,
          date_maintenance_to: null,
          rate: 0,
          sum_rate: null,
        };
      }
      return null;
    });
    db.getAllAsync.mockResolvedValue([]);
    const repo = createHousesRepository(db);

    const result = await repo.getDetailByServerId(100);

    expect(result?.id).toBe(100);
    expect(result?.execpt_service_times).toEqual([]);
    expect(result?.files).toEqual([]);
  });

  it('getSummariesByOrganizationServerId filters by the organization', async () => {
    const db = createMockDb();
    const repo = createHousesRepository(db);

    await repo.getSummariesByOrganizationServerId(7);

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('WHERE organizations.server_id = ?'),
      [7],
    );
  });

  it('upsertFromServer resolves organization_local_id and writes house + tariff + except times + files in one transaction', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'srv:7' });
    const repo = createHousesRepository(db);

    const apiHouse = {
      id: 100,
      organization_id: 7,
      execpt_service_times: [{ id: 1, day: 1, time_from: '12:00', time_to: '13:00' }],
      house_tariff: {
        id: 55,
        house_id: 100,
        branch_id: '3',
        organization_id: '7',
        date_maintenance_from: '2026-01-01',
        date_maintenance_to: '2026-12-31',
        rate: true,
        sum_rate: '150.00',
      },
      files: [
        {
          id: 900,
          name: 'фасад.jpg',
          format: 'jpg',
          mime_type: 'image/jpeg',
          size: 2048,
          file: 'https://ads.demolongcat.ru/files/900',
        },
      ],
    } as HouseDetailed;

    await repo.upsertFromServer(apiHouse);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO houses'),
      expect.arrayContaining([100, 'srv:7']),
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM except_service_times WHERE house_local_id = ?'),
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO house_files'),
      expect.arrayContaining([900, 'srv:100']),
    );
  });
});
