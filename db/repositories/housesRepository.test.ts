// db/repositories/housesRepository.test.ts
import { createHousesRepository, removeHouseCascade } from './housesRepository';
import type { SqlExecutor } from './types';
import { cleanupStaleFiles } from '@/sync/fileCache';

jest.mock('@/sync/fileCache', () => ({ cleanupStaleFiles: jest.fn() }));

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

  it('getAllSummaries also joins house_tariffs and includes date_maintenance_to on each summary', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      {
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
        date_maintenance_to: '31.12.2026 23:59',
      },
    ]);
    const repo = createHousesRepository(db);

    const [summary] = await repo.getAllSummaries();

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('LEFT JOIN house_tariffs'),
      [],
    );
    expect(summary.date_maintenance_to).toBe('31.12.2026 23:59');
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

  it('finds house_tariffs/except_service_times/house_files for a house whose local_id is not srv:<server_id>', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockImplementation((sql: string) => {
      // Deliberately narrow: only 'FROM houses' matches the initial house-row
      // lookup. The house_tariffs query below also contains 'LEFT JOIN
      // organizations' but not 'FROM houses' — a predicate combining both with
      // OR would wrongly hand the house-shaped stub back for that call too.
      if (sql.includes('FROM houses')) {
        return Promise.resolve({
          local_id: 'local-uuid-999',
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
          barrier: null,
          basement: null,
          technical_floor: null,
          vru: null,
          dhw: null,
          cws: null,
          heating_unit: null,
          pump: null,
        });
      }
      return Promise.resolve(null);
    });
    db.getAllAsync.mockResolvedValue([]);
    const repo = createHousesRepository(db);

    await repo.getDetailByServerId(100);

    // 'FROM house_tariffs', not just 'house_tariffs' — LIST_SELECT's own
    // query now also joins house_tariffs (for the list "active" filter),
    // so a looser match would wrongly grab that call instead.
    const tariffCall = db.getFirstAsync.mock.calls.find(([sql]) => sql.includes('FROM house_tariffs'));
    expect(tariffCall![1]).toEqual(['local-uuid-999']);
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

  it('getAllSummaries includes local_id per row', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      {
        local_id: 'local-1',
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
        organization_local_id: null,
        address_type_id: 2,
        commercial: 0,
        note: null,
        created_at: null,
        server_updated_at: null,
        deleted_at: null,
      },
    ]);
    const repo = createHousesRepository(db);

    const result = await repo.getAllSummaries();

    expect(result[0].local_id).toBe('local-1');
  });

  it('getDirtyFlagsByServerId selects server_id and dirty for every synced house', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      { server_id: 10, dirty: 1 },
      { server_id: 11, dirty: 0 },
    ]);
    const repo = createHousesRepository(db);

    const result = await repo.getDirtyFlagsByServerId();

    expect(db.getAllAsync).toHaveBeenCalledWith(
      'SELECT server_id, dirty FROM houses WHERE server_id IS NOT NULL;',
      [],
    );
    expect(result).toEqual([
      { server_id: 10, dirty: 1 },
      { server_id: 11, dirty: 0 },
    ]);
  });

  it('getDetailByLocalId looks up by houses.local_id, not server_id, and returns the resolved local_id/organization_local_id', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({
      local_id: 'local-1',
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
      organization_server_id: 7,
      organization_local_id: 'org-local-1',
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
    });
    db.getAllAsync.mockResolvedValue([]);
    const repo = createHousesRepository(db);

    const result = await repo.getDetailByLocalId('local-1');

    expect(db.getFirstAsync).toHaveBeenCalledWith(
      expect.stringContaining('houses.local_id = ?'),
      ['local-1'],
    );
    expect(result?.local_id).toBe('local-1');
    expect(result?.organization_local_id).toBe('org-local-1');
  });

  it('getSummariesByOrganizationLocalId filters directly on houses.organization_local_id (no join needed for the filter itself)', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([]);
    const repo = createHousesRepository(db);

    await repo.getSummariesByOrganizationLocalId('org-local-1');

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('houses.organization_local_id = ?'),
      ['org-local-1'],
    );
  });

  it('upsertFromServer resolves organization_local_id and writes house + tariff + except times + files in one transaction', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM houses WHERE server_id')) {
        return Promise.resolve(null); // no existing local row — falls back to srv:<id>, preserving this test's original scenario and its 'srv:100' assertions
      }
      if (sql.includes('FROM organizations WHERE server_id')) {
        return Promise.resolve({ local_id: 'srv:7' });
      }
      return Promise.resolve(null);
    });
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
      expect.stringContaining('INSERT OR REPLACE INTO house_tariffs'),
      // branch_id: '3' (string, per API contract) must become 3 (number);
      // rate: true must become 1; a real (non-null) end date → open_ended 0.
      ['srv:100', 55, 3, 'srv:7', '2026-01-01', '2026-12-31', 1, '150.00', 0],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM except_service_times WHERE house_local_id = ?'),
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM house_files WHERE house_local_id = ?'),
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO house_files'),
      expect.arrayContaining([900, 'srv:100']),
    );

    // The house_files cleanup must run before the reinsert, otherwise a file
    // removed on the server would leave an orphaned local row (or get wiped
    // right after being reinserted, if the order were reversed).
    const deleteIndex = db.runAsync.mock.calls.findIndex(([sql]) =>
      sql.includes('DELETE FROM house_files WHERE house_local_id = ?'),
    );
    const insertIndex = db.runAsync.mock.calls.findIndex(([sql]) =>
      sql.includes('INSERT OR REPLACE INTO house_files'),
    );
    expect(deleteIndex).toBeGreaterThanOrEqual(0);
    expect(insertIndex).toBeGreaterThan(deleteIndex);
  });

  it('upsertFromServer marks a tariff with a null end date as open-ended, but not a house without any tariff', async () => {
    const tariffInsertFor = async (houseTariff: unknown) => {
      const db = createMockDb();
      db.getFirstAsync.mockResolvedValue(null);
      const repo = createHousesRepository(db);
      await repo.upsertFromServer({
        id: 1,
        organization_id: null,
        execpt_service_times: [],
        house_tariff: houseTariff,
        files: [],
      } as unknown as HouseDetailed);
      return db.runAsync.mock.calls.find(([sql]) =>
        sql.startsWith('INSERT OR REPLACE INTO house_tariffs'),
      )![1];
    };

    // Shape of a real /houses response for a contract without an end date.
    const openEnded = await tariffInsertFor({
      id: 9415,
      house_id: 1,
      branch_id: 1,
      organization_id: 1,
      date_maintenance_from: '01.01.2026 00:00',
      date_maintenance_to: null,
      rate: true,
      sum_rate: 0,
    });
    expect(openEnded[5]).toBeNull();
    expect(openEnded[8]).toBe(1);

    const noTariff = await tariffInsertFor(null);
    expect(noTariff[8]).toBe(0);
  });

  it('coerces every NOT NULL descriptive field that comes back null from the server, instead of violating its column constraint', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createHousesRepository(db);

    // Every field here is a NOT NULL column (db/migrations/001_initial.ts)
    // fed straight from an API type that claims non-null but, per
    // full_address's confirmed real-world crash, can't be trusted.
    const apiHouse = {
      id: 100,
      organization_id: null,
      city: null,
      street: null,
      number: null,
      full_address: null,
      maintenance_from: null,
      maintenance_to: null,
      lat: null,
      long: null,
      address_type_id: null,
      execpt_service_times: [],
      house_tariff: null,
      files: [],
    } as unknown as HouseDetailed;

    await repo.upsertFromServer(apiHouse);

    const houseInsert = db.runAsync.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO houses'),
    );
    expect(houseInsert).toBeDefined();
    const columns = houseInsert![0]
      .match(/INSERT OR REPLACE INTO houses \(([^)]+)\)/)![1]
      .split(',')
      .map((c) => c.trim());
    const valueOf = (column: string) => houseInsert![1][columns.indexOf(column)];

    expect(valueOf('city')).toBe('');
    expect(valueOf('street')).toBe('');
    expect(valueOf('number')).toBe('');
    expect(valueOf('full_address')).toBe('');
    expect(valueOf('maintenance_from')).toBe('');
    expect(valueOf('maintenance_to')).toBe('');
    expect(valueOf('lat')).toBe('');
    expect(valueOf('long')).toBe('');
    expect(valueOf('address_type_id')).toBe(0);
  });

  it('reuses an existing offline-created local_id instead of switching to srv:<id>, and uses it for house_tariffs/except_service_times/house_files too', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockImplementation((sql: string) => {
      if (sql.includes('FROM houses WHERE server_id')) {
        return Promise.resolve({ local_id: 'local-uuid-999' });
      }
      return Promise.resolve(null);
    });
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

    const houseInsert = db.runAsync.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO houses'),
    );
    expect(houseInsert).toBeDefined();
    expect(houseInsert![1]).toContain('local-uuid-999');
    expect(houseInsert![1]).not.toContain(`srv:${apiHouse.id}`);

    const tariffInsert = db.runAsync.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO house_tariffs'),
    );
    expect(tariffInsert).toBeDefined();
    expect(tariffInsert![1][0]).toBe('local-uuid-999');
  });

  it('upsertFromServer resolves organization_local_id to null and does not throw when the organization is not found locally', async () => {
    const db = createMockDb();
    // Default mock already resolves getFirstAsync to null (org not synced
    // locally yet); asserted explicitly here since it's the point of the test.
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createHousesRepository(db);

    const apiHouse = {
      id: 100,
      organization_id: 7,
      execpt_service_times: [],
      files: [],
    } as unknown as HouseDetailed;

    await expect(repo.upsertFromServer(apiHouse)).resolves.toEqual([]);

    const housesCall = db.runAsync.mock.calls.find(([sql]) =>
      sql.includes('INSERT OR REPLACE INTO houses'),
    );
    expect(housesCall).toBeDefined();
    const [housesSql, housesParams] = housesCall as [string, any[]];
    const columnsMatch = housesSql.match(/INSERT OR REPLACE INTO houses \(([^)]+)\)/);
    expect(columnsMatch).not.toBeNull();
    const columns = columnsMatch![1].split(',').map((c) => c.trim());
    const organizationLocalIdIndex = columns.indexOf('organization_local_id');
    expect(organizationLocalIdIndex).toBeGreaterThanOrEqual(0);
    expect(housesParams[organizationLocalIdIndex]).toBeNull();
  });

  it('removeByServerId deletes the house and its child rows by local_id', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'srv:100' });
    const repo = createHousesRepository(db);

    await repo.removeByServerId(100);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);

    // Порядок важен: house_files/except_service_times/house_tariffs ссылаются
    // на houses.local_id через REFERENCES (Chunk 1), поэтому дочерние таблицы
    // обязаны удаляться раньше родительской — toHaveBeenNthCalledWith проверяет
    // порядок вызовов, а не просто факт вызова (в отличие от toHaveBeenCalledWith).
    expect(db.runAsync).toHaveBeenNthCalledWith(
      1,
      'DELETE FROM house_files WHERE house_local_id = ?;',
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'DELETE FROM except_service_times WHERE house_local_id = ?;',
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      3,
      'DELETE FROM house_tariffs WHERE house_local_id = ?;',
      ['srv:100'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(4, 'DELETE FROM houses WHERE local_id = ?;', [
      'srv:100',
    ]);
  });

  it('looks up the real local_id before cascading deletes, not a recomputed srv:<id>', async () => {
    const db = createMockDb();
    const repo = createHousesRepository(db);
    db.getFirstAsync.mockResolvedValue({ local_id: 'local-uuid-777' });

    await repo.removeByServerId(100);

    for (const call of db.runAsync.mock.calls) {
      expect(call[1]).toEqual(['local-uuid-777']);
    }
  });

  it('removeByServerId does nothing when the house does not exist locally', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createHousesRepository(db);

    await repo.removeByServerId(100);

    expect(db.withTransactionAsync).not.toHaveBeenCalled();
    expect(db.runAsync).not.toHaveBeenCalled();
  });

  it('removeByServerId calls cleanupStaleFiles with removeHouseCascade\'s result after its transaction commits', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValueOnce({ local_id: 'house-1' }); // the id lookup
    db.getAllAsync.mockResolvedValue([{ local_path: 'file:///cache/900.jpg' }]); // removeHouseCascade's file read
    const repo = createHousesRepository(db);

    await repo.removeByServerId(100);

    expect(cleanupStaleFiles).toHaveBeenCalledWith(['file:///cache/900.jpg']);
  });

  it('getDetailByLocalId selects local_path alongside the other house_files columns', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValueOnce({ local_id: 'house-1' }); // house row
    const repo = createHousesRepository(db);

    await repo.getDetailByLocalId('house-1');

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('local_path'),
      ['house-1'],
    );
  });

  it('setFileLocalPath writes the given path for the given file server_id', async () => {
    const db = createMockDb();
    const repo = createHousesRepository(db);

    await repo.setFileLocalPath(900, 'file:///cache/900/photo.jpg');

    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE house_files SET local_path = ? WHERE server_id = ?'),
      ['file:///cache/900/photo.jpg', 900],
    );
  });

  describe('upsertFromServer file diffing', () => {
    function existingFilesRow(rows: { server_id: number; url: string; local_path: string | null }[]) {
      return (sql: string) => {
        if (sql.includes('SELECT server_id, url, local_path FROM house_files')) {
          return Promise.resolve(rows);
        }
        return Promise.resolve([]);
      };
    }

    it('preserves local_path for a file whose server_id and url are unchanged, and does not report it as stale', async () => {
      const db = createMockDb();
      db.getFirstAsync.mockResolvedValue(null);
      db.getAllAsync.mockImplementation(
        existingFilesRow([{ server_id: 900, url: 'https://ads.example.com/files/900', local_path: 'file:///cache/900.jpg' }]),
      );
      const repo = createHousesRepository(db);

      const apiHouse = {
        id: 100,
        execpt_service_times: [],
        files: [{ id: 900, name: 'a.jpg', format: 'jpg', mime_type: 'image/jpeg', size: 1, file: 'https://ads.example.com/files/900' }],
      } as unknown as HouseDetailed;

      const stalePaths = await repo.upsertFromServer(apiHouse);

      expect(stalePaths).not.toContain('file:///cache/900.jpg');
      const insertCall = db.runAsync.mock.calls.find(([sql]) => sql.includes('INSERT OR REPLACE INTO house_files'));
      expect(insertCall![1]).toContain('file:///cache/900.jpg'); // local_path carried forward, not NULL
    });

    it('reports local_path as stale, and does not carry it forward, for a file removed from the server list', async () => {
      const db = createMockDb();
      db.getFirstAsync.mockResolvedValue(null);
      db.getAllAsync.mockImplementation(
        existingFilesRow([{ server_id: 900, url: 'https://ads.example.com/files/900', local_path: 'file:///cache/900.jpg' }]),
      );
      const repo = createHousesRepository(db);

      const apiHouse = { id: 100, execpt_service_times: [], files: [] } as unknown as HouseDetailed;

      const stalePaths = await repo.upsertFromServer(apiHouse);

      expect(stalePaths).toEqual(['file:///cache/900.jpg']);
    });

    it('inserts a new file with local_path NULL and does not report it as stale', async () => {
      const db = createMockDb();
      db.getFirstAsync.mockResolvedValue(null);
      db.getAllAsync.mockImplementation(existingFilesRow([]));
      const repo = createHousesRepository(db);

      const apiHouse = {
        id: 100,
        execpt_service_times: [],
        files: [{ id: 901, name: 'b.jpg', format: 'jpg', mime_type: 'image/jpeg', size: 1, file: 'https://ads.example.com/files/901' }],
      } as unknown as HouseDetailed;

      const stalePaths = await repo.upsertFromServer(apiHouse);

      expect(stalePaths).toEqual([]);
      const insertCall = db.runAsync.mock.calls.find(([sql]) => sql.includes('INSERT OR REPLACE INTO house_files'));
      expect(insertCall![1]).toContain(null);
    });

    it('treats a changed url for the same server_id as stale (old local_path reported, not carried forward)', async () => {
      const db = createMockDb();
      db.getFirstAsync.mockResolvedValue(null);
      db.getAllAsync.mockImplementation(
        existingFilesRow([{ server_id: 900, url: 'https://ads.example.com/files/OLD', local_path: 'file:///cache/900-old.jpg' }]),
      );
      const repo = createHousesRepository(db);

      const apiHouse = {
        id: 100,
        execpt_service_times: [],
        files: [{ id: 900, name: 'a.jpg', format: 'jpg', mime_type: 'image/jpeg', size: 1, file: 'https://ads.example.com/files/NEW' }],
      } as unknown as HouseDetailed;

      const stalePaths = await repo.upsertFromServer(apiHouse);

      expect(stalePaths).toEqual(['file:///cache/900-old.jpg']);
      const insertCall = db.runAsync.mock.calls.find(([sql]) => sql.includes('INSERT OR REPLACE INTO house_files'));
      expect(insertCall![1]).toContain(null); // new local_path is NULL, not the old cached path
    });

    it('never calls FileSystem/expo-file-system directly — disk cleanup is the caller\'s job via the returned list', async () => {
      // Regression test for the second design-spec review finding: disk I/O
      // inside this function would run inside a SQLite transaction, including
      // (via removeHouseCascade, a later task) one opened by the offline-write-queue.
      // There is no expo-file-system import in this file at all — this test
      // documents that invariant so a future change can't silently reintroduce it.
      const housesRepositorySource = require('fs').readFileSync(
        require.resolve('./housesRepository.ts'),
        'utf8',
      );
      expect(housesRepositorySource).not.toMatch(/expo-file-system/);
    });
  });
});

describe('removeHouseCascade', () => {
  it('returns the local_paths of every house_files row it deletes', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      { local_path: 'file:///cache/900.jpg' },
      { local_path: null },
      { local_path: 'file:///cache/901.jpg' },
    ]);

    const stalePaths = await removeHouseCascade(db, 'house-1');

    expect(stalePaths).toEqual(['file:///cache/900.jpg', 'file:///cache/901.jpg']);
  });

  it('still deletes house_files/except_service_times/house_tariffs/houses rows in the existing order', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([]);

    await removeHouseCascade(db, 'house-1');

    const sqlCalls = db.runAsync.mock.calls.map(([sql]) => sql);
    expect(sqlCalls[0]).toContain('DELETE FROM house_files');
    expect(sqlCalls[1]).toContain('DELETE FROM except_service_times');
    expect(sqlCalls[2]).toContain('DELETE FROM house_tariffs');
    expect(sqlCalls[3]).toContain('DELETE FROM houses');
  });

  it('does not open its own transaction (remains transaction-agnostic for nested-transaction callers)', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([]);

    await removeHouseCascade(db, 'house-1');

    expect(db.withTransactionAsync).not.toHaveBeenCalled();
  });
});
