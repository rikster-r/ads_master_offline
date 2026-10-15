import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { MIGRATIONS, type Migration } from './migrations';

const DB_NAME = 'ads_master_offline.db';

let dbPromise: Promise<SQLiteDatabase> | null = null;

export async function runMigrations(
  db: SQLiteDatabase,
  migrations: Migration[],
): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version;',
  );
  let version = row?.user_version ?? 0;

  const pending = migrations
    .filter((m) => m.version > version)
    .sort((a, b) => a.version - b.version);

  // Each migration and its user_version bump commit together: if the app is
  // killed in between, the migration rolls back and simply re-runs on the
  // next launch. Without this, a non-idempotent migration (ALTER TABLE ...
  // ADD COLUMN in 003) would fail on every later launch and brick getDb().
  for (const migration of pending) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(migration.sql);
      await db.execAsync(`PRAGMA user_version = ${migration.version};`);
    });
    version = migration.version;
  }
}

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await runMigrations(db, MIGRATIONS);
  return db;
}

export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndMigrate().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

// Порядок важен: PRAGMA foreign_keys = ON (openAndMigrate) проверяет внешние
// ключи сразу на каждом стейтmenте транзакции, а не только в конце — поэтому
// таблицы с REFERENCES на houses/organizations (db/migrations/001_initial.ts)
// должны удаляться раньше самих houses/organizations. sync_meta тоже
// очищается намеренно: там хранится initial_download_completed_at
// (sync/initialDownload.ts), и если оставить её нетронутой после того как
// остальные таблицы уже пусты, следующий логин решит, что первичная
// загрузка уже выполнена, и не станет её повторять. pending_operations и
// entity_server_ids очищаются по той же причине: иначе неотправленные правки
// прежнего пользователя ушли бы на сервер с токеном следующего.
export async function clearAllLocalData(): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM pending_operations;');
    await db.runAsync('DELETE FROM entity_server_ids;');
    await db.runAsync('DELETE FROM house_files;');
    await db.runAsync('DELETE FROM except_service_times;');
    await db.runAsync('DELETE FROM house_tariffs;');
    await db.runAsync('DELETE FROM employees;');
    await db.runAsync('DELETE FROM houses;');
    await db.runAsync('DELETE FROM organizations;');
    await db.runAsync('DELETE FROM branches;');
    await db.runAsync('DELETE FROM schedules;');
    await db.runAsync('DELETE FROM address_types;');
    await db.runAsync('DELETE FROM resource_organizations;');
    await db.runAsync('DELETE FROM sync_meta;');
  });
}
