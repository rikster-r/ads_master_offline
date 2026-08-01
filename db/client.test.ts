// db/client.test.ts
import type { SQLiteDatabase } from 'expo-sqlite';
import { runMigrations } from './client';

function createFakeDb(initialVersion: number) {
  let userVersion = initialVersion;
  const executedSql: string[] = [];

  const db = {
    execAsync: jest.fn(async (sql: string) => {
      executedSql.push(sql);
      const match = sql.match(/PRAGMA user_version\s*=\s*(\d+)/);
      if (match) userVersion = parseInt(match[1], 10);
    }),
    getFirstAsync: jest.fn(async () => ({ user_version: userVersion })),
  } as unknown as SQLiteDatabase;

  return { db, executedSql, getVersion: () => userVersion };
}

describe('runMigrations', () => {
  it('applies all migrations when starting from version 0', async () => {
    const { db, executedSql, getVersion } = createFakeDb(0);

    await runMigrations(db, [
      { version: 1, sql: 'CREATE TABLE a (id INTEGER);' },
      { version: 2, sql: 'CREATE TABLE b (id INTEGER);' },
    ]);

    expect(executedSql).toContain('CREATE TABLE a (id INTEGER);');
    expect(executedSql).toContain('CREATE TABLE b (id INTEGER);');
    expect(getVersion()).toBe(2);
  });

  it('skips migrations already applied', async () => {
    const { db, executedSql, getVersion } = createFakeDb(1);

    await runMigrations(db, [
      { version: 1, sql: 'CREATE TABLE a (id INTEGER);' },
      { version: 2, sql: 'CREATE TABLE b (id INTEGER);' },
    ]);

    expect(executedSql).not.toContain('CREATE TABLE a (id INTEGER);');
    expect(executedSql).toContain('CREATE TABLE b (id INTEGER);');
    expect(getVersion()).toBe(2);
  });

  it('applies out-of-order migrations in ascending version order', async () => {
    const { db, executedSql, getVersion } = createFakeDb(0);

    await runMigrations(db, [
      { version: 2, sql: 'CREATE TABLE b (id INTEGER);' },
      { version: 1, sql: 'CREATE TABLE a (id INTEGER);' },
    ]);

    const indexA = executedSql.indexOf('CREATE TABLE a (id INTEGER);');
    const indexB = executedSql.indexOf('CREATE TABLE b (id INTEGER);');
    expect(indexA).toBeGreaterThanOrEqual(0);
    expect(indexB).toBeGreaterThan(indexA);
    expect(getVersion()).toBe(2);
  });
});

describe('clearAllLocalData', () => {
  // getDb() caches a module-level dbPromise and talks to the real
  // expo-sqlite native module, which isn't available under Jest. We mock
  // expo-sqlite's openDatabaseAsync to hand back a fake db (in the same
  // execAsync/getFirstAsync/runAsync/withTransactionAsync shape used by the
  // repository tests) and reset the module registry per test so each test
  // gets its own fresh dbPromise instead of reusing one cached by an earlier
  // test.
  function setUpFakeDb() {
    const runAsyncCalls: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      execAsync: jest.fn(async () => {}),
      // Reports migrations as already applied (matches MIGRATIONS' current
      // max version) so runMigrations (invoked internally by getDb) is a
      // no-op and doesn't run real DDL against the fake db.
      getFirstAsync: jest.fn(async () => ({ user_version: 1 })),
      runAsync: jest.fn(async (sql: string, params: unknown[]) => {
        runAsyncCalls.push({ sql, params });
        return { changes: 0, lastInsertRowId: 0 };
      }),
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
        await task();
      }),
    };
    jest.doMock('expo-sqlite', () => ({
      openDatabaseAsync: jest.fn(async () => fakeDb),
    }));
    return { fakeDb, runAsyncCalls };
  }

  beforeEach(() => {
    jest.resetModules();
  });

  it('deletes every table in one transaction, children before the parents they reference', async () => {
    const { fakeDb, runAsyncCalls } = setUpFakeDb();
    const { clearAllLocalData } = require('./client');

    await clearAllLocalData();

    expect(fakeDb.withTransactionAsync).toHaveBeenCalledTimes(1);

    const deletedTables = runAsyncCalls.map(({ sql }) => {
      const match = sql.match(/DELETE FROM (\w+)/);
      return match ? match[1] : sql;
    });

    // Snapshot the real execution order BEFORE any sorting. Array.prototype.sort()
    // mutates in place and returns the same reference — reusing `deletedTables`
    // after sorting it for the membership check below would silently make the
    // indexOf-based ordering assertions check alphabetical order instead of
    // real execution order, defeating the entire point of this test.
    const executionOrder = [...deletedTables];

    // All 11 tables from db/migrations/001_initial.ts must be cleared. Order
    // doesn't matter for this membership check, so sorting a copy is fine here.
    expect([...deletedTables].sort()).toEqual(
      [
        'address_types',
        'branches',
        'employees',
        'except_service_times',
        'house_files',
        'house_tariffs',
        'houses',
        'organizations',
        'resource_organizations',
        'schedules',
        'sync_meta',
      ].sort(),
    );

    // house_files/except_service_times/house_tariffs reference houses via a
    // foreign key, and employees/houses/house_tariffs reference
    // organizations — with PRAGMA foreign_keys = ON, each DELETE is checked
    // immediately, so children must be cleared before the parents they
    // point at. Must use the unsorted executionOrder snapshot, not
    // deletedTables (which gets sorted above).
    const indexOf = (table: string) => executionOrder.indexOf(table);
    expect(indexOf('house_files')).toBeLessThan(indexOf('houses'));
    expect(indexOf('except_service_times')).toBeLessThan(indexOf('houses'));
    expect(indexOf('house_tariffs')).toBeLessThan(indexOf('houses'));
    expect(indexOf('house_tariffs')).toBeLessThan(indexOf('organizations'));
    expect(indexOf('employees')).toBeLessThan(indexOf('organizations'));
    expect(indexOf('houses')).toBeLessThan(indexOf('organizations'));
  });

  it('clears sync_meta too, so a wiped database is not left marked as having completed its initial download', async () => {
    const { runAsyncCalls } = setUpFakeDb();
    const { clearAllLocalData } = require('./client');

    await clearAllLocalData();

    const deletedTables = runAsyncCalls.map(({ sql }) => sql);
    expect(deletedTables.some((sql) => sql.includes('DELETE FROM sync_meta'))).toBe(true);
  });
});
