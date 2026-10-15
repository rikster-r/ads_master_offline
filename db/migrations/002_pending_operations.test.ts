import { runMigrations } from '@/db/client';
import { MIGRATION_001 } from './001_initial';
import { MIGRATION_002 } from './002_pending_operations';
import type { SQLiteDatabase } from 'expo-sqlite';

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
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
  } as unknown as SQLiteDatabase;

  return { db, executedSql, getVersion: () => userVersion };
}

describe('MIGRATION_002', () => {
  it('creates the pending_operations table with the expected columns', () => {
    expect(MIGRATION_002.sql).toContain('CREATE TABLE IF NOT EXISTS pending_operations');
    for (const column of [
      'method', 'endpoint_template', 'body_json', 'created_at', 'status',
      'retry_count', 'last_error', 'primary_entity_type', 'primary_entity_local_id',
      'affected_entities',
    ]) {
      expect(MIGRATION_002.sql).toContain(column);
    }
  });

  it('applies on top of MIGRATION_001 when starting from version 0', async () => {
    const { db, executedSql, getVersion } = createFakeDb(0);
    await runMigrations(db, [MIGRATION_001, MIGRATION_002]);
    expect(executedSql).toContain(MIGRATION_002.sql);
    expect(getVersion()).toBe(2);
  });

  it('applies only MIGRATION_002 when already at version 1 (upgrade path)', async () => {
    const { db, executedSql, getVersion } = createFakeDb(1);
    await runMigrations(db, [MIGRATION_001, MIGRATION_002]);
    expect(executedSql).not.toContain(MIGRATION_001.sql);
    expect(executedSql).toContain(MIGRATION_002.sql);
    expect(getVersion()).toBe(2);
  });
});
