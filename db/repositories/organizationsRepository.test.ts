// db/repositories/organizationsRepository.test.ts
import { createOrganizationsRepository } from './organizationsRepository';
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
      'SELECT server_id, name FROM organizations;',
      [],
    );
  });

  it('getDetailByServerId returns null when missing', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    expect(await repo.getDetailByServerId(999)).toBeNull();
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

  it('replaceEmployeesForOrganization falls back to the deterministic srv:id when the organization is not found locally yet', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue(null);
    const repo = createOrganizationsRepository(db);

    await repo.replaceEmployeesForOrganization(7, [
      { id: 1, organization_id: 7, full_name: 'А', position: 'Электрик', phone: '111', note: null },
    ]);

    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM employees WHERE organization_local_id = ?;',
      ['srv:7'],
    );
    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringContaining('INSERT OR REPLACE INTO employees'),
      expect.arrayContaining([1, 'srv:7']),
    );
  });
});
