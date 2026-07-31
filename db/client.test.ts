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
