// db/repositories/organizationsRepository.test.ts
import { createOrganizationsRepository, removeOrganizationCascade } from './organizationsRepository';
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

describe('createOrganizationsRepository', () => {
  it('getAllSummaries selects id and name from organizations', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.getAllSummaries();

    expect(db.getAllAsync).toHaveBeenCalledWith(
      'SELECT local_id, server_id, name FROM organizations;',
      [],
    );
  });

  it('getAllSummaries includes local_id per row', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([{ local_id: 'local-1', server_id: 1, name: 'X' }]);
    const repo = createOrganizationsRepository(db);

    const result = await repo.getAllSummaries();

    expect(result[0].local_id).toBe('local-1');
  });

  it('getDetailByServerId returns null when missing', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    expect(await repo.getDetailByServerId(999)).toBeNull();
  });

  it('getDetailByLocalId looks up by organizations.local_id', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.getDetailByLocalId('local-1');

    expect(db.getFirstAsync).toHaveBeenCalledWith(
      expect.stringContaining('WHERE local_id = ?'),
      ['local-1'],
    );
  });

  it('getLocalIdByServerId looks up local_id by organizations.server_id', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-1' });
    const repo = createOrganizationsRepository(db);

    const result = await repo.getLocalIdByServerId(7);

    expect(db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT local_id FROM organizations WHERE server_id = ?;',
      [7],
    );
    expect(result).toBe('org-local-1');
  });

  it('getLocalIdByServerId returns null when no organization matches', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    expect(await repo.getLocalIdByServerId(999)).toBeNull();
  });

  it('getEmployeesByOrganizationServerId joins employees to organizations', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.getEmployeesByOrganizationServerId(7);

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('WHERE organizations.server_id = ?'),
      [7],
    );
  });

  it('getEmployeesByOrganizationLocalId filters by employees.organization_local_id directly', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([]);
    const repo = createOrganizationsRepository(db);

    await repo.getEmployeesByOrganizationLocalId('org-local-1');

    expect(db.getAllAsync).toHaveBeenCalledWith(
      expect.stringContaining('employees.organization_local_id = ?'),
      ['org-local-1'],
    );
  });

  it('getEmployeesByOrganizationLocalId returns organization_id: null for an employee of an org that is not synced yet (null joined organization_server_id)', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      {
        local_id: 'employee-local-1',
        server_id: 55,
        organization_server_id: null,
        full_name: 'Иванов Иван Иванович',
        position: 'Электрик',
        phone: '+79990000002',
        note: null,
      },
    ]);
    const repo = createOrganizationsRepository(db);

    const result = await repo.getEmployeesByOrganizationLocalId('org-local-1');

    expect(result).toHaveLength(1);
    expect(result[0].organization_id).toBeNull();
  });

  it('upsertOrganizationFromServer writes a row via INSERT OR REPLACE', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.upsertOrganizationFromServer({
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
    });

    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO organizations'),
      expect.arrayContaining([7, 'ООО Ромашка']),
    );
  });

  it('reuses an existing offline-created local_id for organizations', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);
    const sampleOrg: OrganizationDetailed = {
      id: 7,
      name: 'ООО Ромашка',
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
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-uuid' });

    await repo.upsertOrganizationFromServer(sampleOrg);

    const insert = db.runAsync.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO organizations'),
    );
    expect(insert?.[1]).toContain('org-local-uuid');
  });

  it('replaceEmployeesForOrganization deletes existing employees for the org then inserts the new list, in a transaction', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'srv:7' });
    const repo = createOrganizationsRepository(db);

    await repo.replaceEmployeesForOrganization(7, [
      { id: 1, organization_id: 7, full_name: 'А', position: 'Электрик', phone: '111', note: null },
    ]);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM employees WHERE organization_local_id = ?;',
      ['srv:7'],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO employees'),
      expect.arrayContaining([1, 'srv:7']),
    );
  });

  it('replaceEmployeesForOrganization is a no-op when the organization is not found locally yet', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createOrganizationsRepository(db);

    await expect(
      repo.replaceEmployeesForOrganization(7, [
        { id: 1, organization_id: 7, full_name: 'А', position: 'Электрик', phone: '111', note: null },
      ]),
    ).resolves.toBeUndefined();

    // employees.organization_local_id is NOT NULL with a foreign key to
    // organizations(local_id), and PRAGMA foreign_keys = ON enforces this at
    // INSERT time — so writing anything here without a real parent row would
    // throw SQLITE_CONSTRAINT_FOREIGNKEY. There is no valid fallback value
    // (unlike houses, where organization_local_id is nullable), so the only
    // safe behavior is to skip entirely: no DELETE, no INSERT, no transaction.
    expect(db.withTransactionAsync).not.toHaveBeenCalled();
    expect(db.runAsync).not.toHaveBeenCalled();
  });

  it('preserves an already-synced employee local_id across replaceEmployeesForOrganization, even though the row is deleted and reinserted', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-id' });
    db.getAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('SELECT local_id, server_id FROM employees')) {
        return Promise.resolve([{ local_id: 'employee-local-uuid', server_id: 5 }]);
      }
      return Promise.resolve([]);
    });

    await repo.replaceEmployeesForOrganization(1, [
      { id: 5, organization_id: 1, full_name: 'A', position: 'B', phone: '1', note: null },
    ]);

    const insertCall = db.runAsync.mock.calls.find(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO employees'),
    );
    expect(insertCall![1]).toContain('employee-local-uuid');
    expect(insertCall![1]).not.toContain('srv:5');
  });

  it('removeEmployeeByServerId deletes the employee row', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.removeEmployeeByServerId(55);

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM employees WHERE server_id = ?;', [
      55,
    ]);
  });

  it('removeByServerId deletes employees, nulls out houses/house_tariffs, then deletes the organization, in a transaction', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'srv:7' });
    const repo = createOrganizationsRepository(db);

    await repo.removeByServerId(7);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);

    // employees.organization_local_id is NOT NULL, so employees referencing
    // this organization must be deleted before the organization row itself
    // (otherwise deleting the organization would leave a dangling FK).
    // houses.organization_local_id / house_tariffs.organization_local_id are
    // nullable, so those rows are kept and just detached from the org. All of
    // this must happen before the final DELETE of the organization row, or
    // that DELETE would violate the still-referencing houses/house_tariffs
    // FKs (or, for employees, the NOT NULL FK would already be broken).
    expect(db.runAsync).toHaveBeenNthCalledWith(
      1,
      'DELETE FROM employees WHERE organization_local_id = ?;',
      ['srv:7'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'UPDATE houses SET organization_local_id = NULL WHERE organization_local_id = ?;',
      ['srv:7'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      3,
      'UPDATE house_tariffs SET organization_local_id = NULL WHERE organization_local_id = ?;',
      ['srv:7'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      4,
      'DELETE FROM organizations WHERE local_id = ?;',
      ['srv:7'],
    );
  });

  it('removeByServerId is a no-op when the organization is not found locally', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createOrganizationsRepository(db);

    await expect(repo.removeByServerId(999)).resolves.toBeUndefined();

    expect(db.withTransactionAsync).not.toHaveBeenCalled();
    expect(db.runAsync).not.toHaveBeenCalled();
  });

  it('exports removeOrganizationCascade usable outside a transaction wrapper', async () => {
    const db = createMockDb();
    await removeOrganizationCascade(db, 'org-local-id');

    expect(db.runAsync).toHaveBeenCalledTimes(4);
    expect(db.runAsync).toHaveBeenNthCalledWith(
      1,
      'DELETE FROM employees WHERE organization_local_id = ?;',
      ['org-local-id'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'UPDATE houses SET organization_local_id = NULL WHERE organization_local_id = ?;',
      ['org-local-id'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      3,
      'UPDATE house_tariffs SET organization_local_id = NULL WHERE organization_local_id = ?;',
      ['org-local-id'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      4,
      'DELETE FROM organizations WHERE local_id = ?;',
      ['org-local-id'],
    );
    expect(db.withTransactionAsync).not.toHaveBeenCalled();
  });
});
