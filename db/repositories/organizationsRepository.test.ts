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
  it('getAllSummaries selects id, name, dirty and end_cooperation from organizations', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.getAllSummaries();

    expect(db.getAllAsync).toHaveBeenCalledWith(
      'SELECT local_id, server_id, name, dirty, end_cooperation FROM organizations;',
      [],
    );
  });

  it('getAllSummaries includes local_id, the raw dirty flag and end_cooperation per row', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      { local_id: 'local-1', server_id: 1, name: 'X', dirty: 1, end_cooperation: '2026-08-12' },
    ]);
    const repo = createOrganizationsRepository(db);

    const result = await repo.getAllSummaries();

    expect(result[0].local_id).toBe('local-1');
    expect(result[0].dirty).toBe(1);
    expect(result[0].end_cooperation).toBe('2026-08-12');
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

  it('getEmployeeDirtyFlagsByOrganizationLocalId selects local_id and dirty for employees of an organization', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([
      { local_id: 'employee-local-1', dirty: 0 },
      { local_id: 'employee-local-2', dirty: 1 },
    ]);
    const repo = createOrganizationsRepository(db);

    const result = await repo.getEmployeeDirtyFlagsByOrganizationLocalId('org-local-1');

    expect(db.getAllAsync).toHaveBeenCalledWith(
      'SELECT local_id, dirty FROM employees WHERE organization_local_id = ?;',
      ['org-local-1'],
    );
    expect(result).toEqual([
      { local_id: 'employee-local-1', dirty: 0 },
      { local_id: 'employee-local-2', dirty: 1 },
    ]);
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

  it('replaceEmployeesForOrganizationPreservingPending keeps a protected pending employee untouched, updates a synced employee, and inserts a new one', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-id' });
    db.getAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('SELECT local_id, server_id FROM employees')) {
        return Promise.resolve([
          { local_id: 'employee-local-A', server_id: null }, // pending, never synced
          { local_id: 'employee-local-B', server_id: 5 }, // already synced
        ]);
      }
      return Promise.resolve([]);
    });
    const repo = createOrganizationsRepository(db);

    await repo.replaceEmployeesForOrganizationPreservingPending(
      7,
      [
        { id: 5, organization_id: 7, full_name: 'B updated', position: 'Сантехник', phone: '222', note: null },
        { id: 6, organization_id: 7, full_name: 'C', position: 'Электрик', phone: '333', note: null },
      ],
      new Set(['employee-local-A']),
    );

    // The DELETE must exclude the protected local_id, so employee A survives it.
    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM employees WHERE organization_local_id = ? AND local_id NOT IN (?);',
      ['org-local-id', 'employee-local-A'],
    );

    const insertCalls = db.runAsync.mock.calls.filter(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO employees'),
    );

    // Employee A must never be (re)inserted — it fully wins, not just survives the delete.
    expect(insertCalls.some((c) => c[1].includes('employee-local-A'))).toBe(false);

    // Employee B (server_id 5) is updated in place, keeping its existing local_id.
    expect(
      insertCalls.some((c) => c[1].includes('employee-local-B') && c[1].includes(5)),
    ).toBe(true);

    // Employee 6 is new, so it gets inserted with a fresh srv:6 local_id.
    expect(insertCalls.some((c) => c[1].includes('srv:6') && c[1].includes(6))).toBe(true);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
  });

  it('replaceEmployeesForOrganizationPreservingPending does not overwrite a protected employee even if it also appears in the server list', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-id' });
    db.getAllAsync.mockImplementation((sql: string) => {
      if (sql.includes('SELECT local_id, server_id FROM employees')) {
        return Promise.resolve([{ local_id: 'employee-local-A', server_id: 9 }]);
      }
      return Promise.resolve([]);
    });
    const repo = createOrganizationsRepository(db);

    await repo.replaceEmployeesForOrganizationPreservingPending(
      7,
      [{ id: 9, organization_id: 7, full_name: 'Server version', position: 'X', phone: '1', note: null }],
      new Set(['employee-local-A']),
    );

    // Survives the DELETE...
    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM employees WHERE organization_local_id = ? AND local_id NOT IN (?);',
      ['org-local-id', 'employee-local-A'],
    );

    // ...and must not then be overwritten by the fresh server version either.
    const insertCalls = db.runAsync.mock.calls.filter(([sql]) =>
      sql.startsWith('INSERT OR REPLACE INTO employees'),
    );
    expect(insertCalls).toHaveLength(0);
  });

  it('replaceEmployeesForOrganizationPreservingPending issues a plain DELETE when protectedLocalIds is empty', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ local_id: 'org-local-id' });
    const repo = createOrganizationsRepository(db);

    await repo.replaceEmployeesForOrganizationPreservingPending(
      7,
      [{ id: 6, organization_id: 7, full_name: 'C', position: 'Электрик', phone: '333', note: null }],
      new Set(),
    );

    expect(db.runAsync).toHaveBeenCalledWith(
      'DELETE FROM employees WHERE organization_local_id = ?;',
      ['org-local-id'],
    );
  });

  it('removeEmployeeByServerId deletes the employee row', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.removeEmployeeByServerId(55);

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM employees WHERE server_id = ?;', [
      55,
    ]);
  });

  it('removeEmployeeByLocalId deletes the employee row by local_id', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.removeEmployeeByLocalId('emp-local-1');

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM employees WHERE local_id = ?;', [
      'emp-local-1',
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
