# Оффлайн-хранилище: Локальное хранение и первичная загрузка (Plan 1 of 4)

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Дома и организации (со всеми справочниками) хранятся локально в SQLite на телефоне; после первичной загрузки все экраны просмотра работают полностью офлайн.

**Architecture:** SQLite (`expo-sqlite`) с таблицами-зеркалами серверных сущностей. Репозитории по сущностям спрятаны за TS-интерфейсами (`SqlExecutor`, `LookupRepository<T>` и т.д.), чтобы бизнес-логика (в т.ч. будущий sync-движок из Plan 3) тестировалась через фейковую in-memory реализацию, а не через реальный SQLite — expo-sqlite не запускается под Jest без native-байндингов, поэтому автотесты в этом плане проверяют логику маппинга/SQL-вызовов через мок `SqlExecutor`, а не факт записи в реальную БД (это же ограничение зафиксировано в разделе «Тестирование» спеки). Существующие экраны создания/редактирования домов и организаций **не меняются в этом плане** — они по-прежнему требуют сеть для сохранения (как сейчас), но после успешного сохранения дополнительно обновляют локальную копию, чтобы офлайн-просмотр оставался актуальным.

**Tech Stack:** Expo SDK ~54, `expo-sqlite`, `jest` + `jest-expo` (тестов в проекте сейчас нет вообще — этот план добавляет тестовую инфраструктуру с нуля), TypeScript.

**Не входит в этот план (см. остальные 3 плана):** офлайн-редактирование/очередь операций (Plan 2), подтяжка изменений из СРМ и разрешение конфликтов (Plan 3), офлайн-кэш файлов/фото и UI статуса синхронизации (Plan 4). Полная спека: `docs/superpowers/specs/2026-07-31-offline-sync-houses-organizations-design.md`.

---

## Архитектура и структура файлов этого плана

Новые файлы:

- `babel.config.js` — нужен для Jest (jest-expo требует наличия babel-конфига с `babel-preset-expo`; сейчас в проекте такого файла нет вообще).
- `jest.config.js`, обновление `package.json` (`test` script + новые devDependencies).
- `db/client.ts` — открытие SQLite-базы + прогон миграций по `PRAGMA user_version`.
- `db/migrations/001_initial.ts` — SQL для всех таблиц, нужных в этом плане.
- `db/migrations/index.ts` — список миграций по порядку (следующие планы дописывают сюда `002_...` и т.д., не трогая `001`).
- `db/repositories/types.ts` — `SqlExecutor` (минимальный интерфейс поверх `SQLiteDatabase`, нужен для подстановки фейка в тестах) и `LookupRepository<T>`.
- `db/repositories/lookupRepository.ts` — универсальная фабрика read-only репозитория для справочников.
- `db/repositories/lookups.ts` — конкретные конфиги для `branches`, `schedules`, `address_types`, `resource_organizations`.
- `db/repositories/lookupRepositories.ts` — готовые функции `getBranchesRepository()` и т.д., собирающие фабрику с реальным `db/client.ts`.
- `db/repositories/housesRepository.ts` — репозиторий домов (+ тарифы, исключения из графика, файлы).
- `db/repositories/organizationsRepository.ts` — репозиторий организаций и сотрудников.
- `sync/httpClient.ts` — тонкая обёртка над `fetch` с токеном для чтения данных с сервера (только GET на этом этапе — классификация ошибок 401/422 для записи появится в Plan 2).
- `sync/initialDownload.ts` — оркестрация первичной полной загрузки.
- `app/initial-download.tsx` — экран прогресса первичной загрузки (верхнеуровневый маршрут, не внутри `(auth)` — см. обоснование в Chunk 4, Task 10).
- Изменения в `app/_layout.tsx`, `app/index.tsx`, `context/currentUser.tsx` — маршрутизация на экран первичной загрузки, если она ещё не завершена.
- Переписываются (сохраняя текущую сигнатуру возврата): `hooks/useHouses.ts`, `hooks/useHousesList.ts`, `hooks/useHouseDetails.ts`, `hooks/useOrganizations.ts`, `hooks/useOrganizationDetails.tsx`, `hooks/useAddressTypes.ts`, `hooks/useDeduplicatedSchedules.ts`.
- Точечные правки после успешного сохранения в существующих экранах создания/редактирования (полный список — в Chunk 5).

---

## Chunk 1: Тестовая инфраструктура и фундамент SQLite (схема, клиент, generic-репозиторий справочников)

### Task 1: Установить зависимости и настроить Jest

**Files:**
- Modify: `package.json`
- Create: `babel.config.js`
- Create: `jest.config.js`

- [ ] **Step 1: Установить expo-sqlite**

Run: `npx expo install expo-sqlite`
Expected: пакет добавлен в `dependencies` в `package.json`, версия подобрана под Expo SDK ~54, установка завершается без ошибок peer-зависимостей.

- [ ] **Step 2: Установить jest-expo и типы**

Run: `npx expo install jest-expo && npm install --save-dev @types/jest`
Expected: `jest-expo` и `@types/jest` появляются в `devDependencies`.

- [ ] **Step 3: Создать `babel.config.js`**

```js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
```

- [ ] **Step 4: Создать `jest.config.js`**

```js
module.exports = {
  preset: 'jest-expo',
};
```

- [ ] **Step 5: Добавить скрипт `test` в `package.json`**

В блок `"scripts"` добавить:

```json
"test": "jest --watchAll=false"
```

- [ ] **Step 6: Проверить, что тестовый раннер поднимается**

Run: `npm test -- --listTests`
Expected: команда завершается успешно (exit code 0) и печатает пустой список тестов (файлов `*.test.ts` пока нет) — это подтверждает, что Jest/Babel/TypeScript-трансформация настроены корректно, прежде чем писать первый тест.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json babel.config.js jest.config.js
git commit -m "chore: add Jest test infrastructure and expo-sqlite dependency"
```

### Task 2: Схема БД и клиент с миграциями

**Files:**
- Create: `db/migrations/001_initial.ts`
- Create: `db/migrations/index.ts`
- Create: `db/client.ts`
- Test: `db/client.test.ts`

- [ ] **Step 1: Написать `db/migrations/001_initial.ts`**

```ts
export interface Migration {
  version: number;
  sql: string;
}

export const MIGRATION_001: Migration = {
  version: 1,
  sql: `
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY,
  working INTEGER NOT NULL,
  day_off INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS address_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resource_organizations (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  local_id TEXT PRIMARY KEY,
  server_id INTEGER UNIQUE,
  name TEXT NOT NULL,
  full_name TEXT,
  address TEXT,
  phones_json TEXT NOT NULL DEFAULT '[]',
  schedule_id INTEGER NOT NULL,
  time_from TEXT NOT NULL,
  time_end TEXT NOT NULL,
  start_cooperation TEXT NOT NULL,
  end_cooperation TEXT,
  branch_id INTEGER NOT NULL,
  note TEXT,
  dirty INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS employees (
  local_id TEXT PRIMARY KEY,
  server_id INTEGER UNIQUE,
  organization_local_id TEXT NOT NULL REFERENCES organizations(local_id),
  full_name TEXT NOT NULL,
  position TEXT NOT NULL,
  phone TEXT NOT NULL,
  note TEXT,
  dirty INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS houses (
  local_id TEXT PRIMARY KEY,
  server_id INTEGER UNIQUE,
  city TEXT NOT NULL,
  street TEXT NOT NULL,
  number TEXT NOT NULL,
  full_address TEXT NOT NULL,
  region TEXT,
  area TEXT,
  complex TEXT,
  frame TEXT,
  building TEXT,
  count_entrance INTEGER,
  count_floor INTEGER,
  count_apartment INTEGER,
  square TEXT,
  intercom_code TEXT,
  key_location TEXT,
  maintenance_from TEXT NOT NULL,
  maintenance_to TEXT NOT NULL,
  lat TEXT NOT NULL,
  long TEXT NOT NULL,
  organization_local_id TEXT REFERENCES organizations(local_id),
  address_type_id INTEGER NOT NULL,
  commercial INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT,
  server_updated_at TEXT,
  deleted_at TEXT,
  exist_time TEXT,
  arrival_time TEXT,
  barrier INTEGER,
  basement INTEGER,
  technical_floor INTEGER,
  vru TEXT,
  dhw TEXT,
  cws TEXT,
  heating_unit TEXT,
  pump TEXT,
  dirty INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS house_tariffs (
  house_local_id TEXT PRIMARY KEY REFERENCES houses(local_id),
  server_id INTEGER,
  branch_id INTEGER,
  organization_local_id TEXT REFERENCES organizations(local_id),
  date_maintenance_from TEXT,
  date_maintenance_to TEXT,
  rate INTEGER NOT NULL DEFAULT 0,
  sum_rate TEXT
);

CREATE TABLE IF NOT EXISTS except_service_times (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  house_local_id TEXT NOT NULL REFERENCES houses(local_id),
  server_id INTEGER,
  day INTEGER NOT NULL,
  time_from TEXT NOT NULL,
  time_to TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS house_files (
  server_id INTEGER PRIMARY KEY,
  house_local_id TEXT NOT NULL REFERENCES houses(local_id),
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  url TEXT NOT NULL,
  local_path TEXT
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`,
};
```

**Осознанное отклонение от спеки, требует явной фиксации:** спека (раздел «Локальное хранилище») перечисляет `organization_id, address_type_id, branch_id, schedule_id` как примеры связей, которые должны храниться через `local_id`. В этой схеме через `local_id` реально хранятся только связи на `organizations` (`houses.organization_local_id`, `house_tariffs.organization_local_id`, `employees.organization_local_id`) — потому что только `organizations`/`houses`/`employees` можно будет создавать офлайн (Plan 2), и только у них есть проблема «временный id до первой синхронизации». Связи на `address_types`/`branches`/`schedules`/`resource_organizations` (`houses.address_type_id`, `house_tariffs.branch_id`, `organizations.branch_id`, `organizations.schedule_id`) намеренно остаются прямыми серверными `INTEGER`-id без `local_id`-индирекции: это read-only справочники, они никогда не создаются офлайн и их серверный `id` никогда не меняется, поэтому сам их id уже является стабильным локальным идентификатором — индirection была бы избыточной. Это сознательное сужение общего правила из спеки до тех сущностей, где оно реально решает проблему (создание офлайн), а не механическое применение везде, где встречается слово «id».

**Известный пробел (не устраняется в этом плане):** в реальном приложении дом также связан с `resource_organizations` (см. `components/houses/editHouseTabs/EditExtra.tsx`) — но это поле отсутствует в `HouseDetailed` (`global.d.ts`) и экран редактирования сегодня не читает его обратно из `house` (форма всегда инициализирует `resource_organizations: []`, то есть это write-only поле в текущем приложении, GET-эндпоинт его, судя по всему, не возвращает). Раз данных для чтения нет ни в типах, ни в реальном поведении экрана — присоединять join-таблицу в Plan 1 не для чего: сохранять было бы нечего. Если впоследствии окажется, что API всё же отдаёт эту связь при получении дома, потребуется отдельная миграция с join-таблицей `house_resource_organizations(house_local_id, resource_organization_id)` — это сознательно отложено, а не забыто.

- [ ] **Step 2: Написать `db/migrations/index.ts`**

```ts
import { MIGRATION_001, type Migration } from './001_initial';

export const MIGRATIONS: Migration[] = [MIGRATION_001];
export type { Migration };
```

- [ ] **Step 3: Написать падающий тест для `db/client.ts`**

```ts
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
});
```

- [ ] **Step 4: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/client.test.ts`
Expected: FAIL — `runMigrations` не экспортируется из `./client` (модуль ещё не создан).

- [ ] **Step 5: Написать `db/client.ts`**

```ts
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

  for (const migration of pending) {
    await db.execAsync(migration.sql);
    await db.execAsync(`PRAGMA user_version = ${migration.version};`);
    version = migration.version;
  }
}

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await runMigrations(db, MIGRATIONS);
  return db;
}

export function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndMigrate();
  }
  return dbPromise;
}
```

- [ ] **Step 6: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/client.test.ts`
Expected: PASS (2 теста)

- [ ] **Step 7: Commit**

```bash
git add db/migrations db/client.ts db/client.test.ts
git commit -m "feat: add SQLite schema, migration runner and client"
```

### Task 3: Интерфейс `SqlExecutor` и generic-репозиторий справочников

**Files:**
- Create: `db/repositories/types.ts`
- Create: `db/repositories/lookupRepository.ts`
- Test: `db/repositories/lookupRepository.test.ts`

- [ ] **Step 1: Написать `db/repositories/types.ts`**

```ts
export interface SqlRunResult {
  changes: number;
  lastInsertRowId: number;
}

// Подмножество SQLiteDatabase из expo-sqlite, которое реально использует
// код репозиториев. Отдельный интерфейс нужен, чтобы в тестах подставлять
// фейковую реализацию вместо реального expo-sqlite (который не запускается
// под Jest без нативных биндингов).
export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<SqlRunResult>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export interface LookupRepository<T> {
  getAll(): Promise<T[]>;
  replaceAll(items: T[]): Promise<void>;
}
```

- [ ] **Step 2: Написать падающий тест для `createLookupRepository`**

```ts
// db/repositories/lookupRepository.test.ts
import { createLookupRepository, type LookupRowConfig } from './lookupRepository';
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

const branchConfig: LookupRowConfig<Branch> = {
  tableName: 'branches',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

describe('createLookupRepository', () => {
  it('getAll selects everything and maps rows through fromRow', async () => {
    const db = createMockDb();
    db.getAllAsync.mockResolvedValue([{ id: 1, name: 'Филиал 1' }]);
    const repo = createLookupRepository<Branch>(db, branchConfig);

    const result = await repo.getAll();

    expect(db.getAllAsync).toHaveBeenCalledWith('SELECT * FROM branches;');
    expect(result).toEqual([{ id: 1, name: 'Филиал 1' }]);
  });

  it('replaceAll deletes existing rows then inserts all items inside a transaction', async () => {
    const db = createMockDb();
    const repo = createLookupRepository<Branch>(db, branchConfig);

    await repo.replaceAll([
      { id: 1, name: 'Филиал 1' },
      { id: 2, name: 'Филиал 2' },
    ]);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenNthCalledWith(1, 'DELETE FROM branches;');
    expect(db.runAsync).toHaveBeenNthCalledWith(
      2,
      'INSERT INTO branches (id, name) VALUES (?, ?);',
      [1, 'Филиал 1'],
    );
    expect(db.runAsync).toHaveBeenNthCalledWith(
      3,
      'INSERT INTO branches (id, name) VALUES (?, ?);',
      [2, 'Филиал 2'],
    );
  });

  it('replaceAll with an empty list only clears the table', async () => {
    const db = createMockDb();
    const repo = createLookupRepository<Branch>(db, branchConfig);

    await repo.replaceAll([]);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM branches;');
  });
});
```

- [ ] **Step 3: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/lookupRepository.test.ts`
Expected: FAIL — `./lookupRepository` не существует.

- [ ] **Step 4: Написать `db/repositories/lookupRepository.ts`**

```ts
import type { LookupRepository, SqlExecutor } from './types';

export interface LookupRowConfig<T> {
  tableName: string;
  columns: string[];
  toRow: (item: T) => Record<string, unknown>;
  fromRow: (row: Record<string, unknown>) => T;
}

export function createLookupRepository<T>(
  db: SqlExecutor,
  config: LookupRowConfig<T>,
): LookupRepository<T> {
  return {
    async getAll() {
      const rows = await db.getAllAsync<Record<string, unknown>>(
        `SELECT * FROM ${config.tableName};`,
      );
      return rows.map(config.fromRow);
    },

    async replaceAll(items: T[]) {
      await db.withTransactionAsync(async () => {
        await db.runAsync(`DELETE FROM ${config.tableName};`);
        const placeholders = config.columns.map(() => '?').join(', ');
        for (const item of items) {
          const row = config.toRow(item);
          const values = config.columns.map((column) => row[column]);
          await db.runAsync(
            `INSERT INTO ${config.tableName} (${config.columns.join(', ')}) VALUES (${placeholders});`,
            values,
          );
        }
      });
    },
  };
}
```

- [ ] **Step 5: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/lookupRepository.test.ts`
Expected: PASS (3 теста)

- [ ] **Step 6: Commit**

```bash
git add db/repositories/types.ts db/repositories/lookupRepository.ts db/repositories/lookupRepository.test.ts
git commit -m "feat: add generic read-only lookup repository"
```

### Task 4: Конфиги и готовые репозитории для четырёх справочников

**Files:**
- Create: `db/repositories/lookups.ts`
- Create: `db/repositories/lookups.test.ts`
- Create: `db/repositories/lookupRepositories.ts`

- [ ] **Step 1: Написать падающий тест на маппинг конфигов**

```ts
// db/repositories/lookups.test.ts
import {
  branchesLookupConfig,
  schedulesLookupConfig,
  addressTypesLookupConfig,
  resourceOrganizationsLookupConfig,
} from './lookups';

describe('lookup configs', () => {
  it('branchesLookupConfig round-trips a Branch through toRow/fromRow', () => {
    const branch: Branch = { id: 5, name: 'Северный филиал' };
    expect(branchesLookupConfig.fromRow(branchesLookupConfig.toRow(branch))).toEqual(branch);
  });

  it('addressTypesLookupConfig round-trips an AddressType', () => {
    const addressType: AddressType = { id: 2, name: 'Многоквартирный дом' };
    expect(
      addressTypesLookupConfig.fromRow(addressTypesLookupConfig.toRow(addressType)),
    ).toEqual(addressType);
  });

  it('resourceOrganizationsLookupConfig round-trips a ResourceOrganization', () => {
    const org: ResourceOrganization = { id: 9, name: 'Водоканал' };
    expect(
      resourceOrganizationsLookupConfig.fromRow(resourceOrganizationsLookupConfig.toRow(org)),
    ).toEqual(org);
  });

  it('schedulesLookupConfig round-trips a Schedule', () => {
    const schedule: Schedule = {
      id: 3,
      working: 5,
      day_off: 2,
      start_time: '09:00',
      end_time: '18:00',
    };
    expect(schedulesLookupConfig.fromRow(schedulesLookupConfig.toRow(schedule))).toEqual(schedule);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/lookups.test.ts`
Expected: FAIL — `./lookups` не существует.

- [ ] **Step 3: Написать `db/repositories/lookups.ts`**

```ts
import type { LookupRowConfig } from './lookupRepository';

export const branchesLookupConfig: LookupRowConfig<Branch> = {
  tableName: 'branches',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const addressTypesLookupConfig: LookupRowConfig<AddressType> = {
  tableName: 'address_types',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const resourceOrganizationsLookupConfig: LookupRowConfig<ResourceOrganization> = {
  tableName: 'resource_organizations',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const schedulesLookupConfig: LookupRowConfig<Schedule> = {
  tableName: 'schedules',
  columns: ['id', 'working', 'day_off', 'start_time', 'end_time'],
  toRow: (item) => ({
    id: item.id,
    working: item.working,
    day_off: item.day_off,
    start_time: item.start_time,
    end_time: item.end_time,
  }),
  fromRow: (row) => ({
    id: row.id as number,
    working: row.working as number,
    day_off: row.day_off as number,
    start_time: row.start_time as string,
    end_time: row.end_time as string,
  }),
};
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/lookups.test.ts`
Expected: PASS (4 теста)

- [ ] **Step 5: Написать `db/repositories/lookupRepositories.ts`**

Без отдельного теста — это тонкая функция-обвязка (собирает generic-фабрику с реальным `getDb()`), логика уже покрыта тестами на `createLookupRepository` и конфиги. Будет использована и проверена сквозным образом в Chunk 4 (первичная загрузка) и Chunk 5 (хуки).

```ts
import { getDb } from '../client';
import { createLookupRepository } from './lookupRepository';
import {
  branchesLookupConfig,
  schedulesLookupConfig,
  addressTypesLookupConfig,
  resourceOrganizationsLookupConfig,
} from './lookups';
import type { LookupRepository } from './types';

export async function getBranchesRepository(): Promise<LookupRepository<Branch>> {
  const db = await getDb();
  return createLookupRepository<Branch>(db, branchesLookupConfig);
}

export async function getSchedulesRepository(): Promise<LookupRepository<Schedule>> {
  const db = await getDb();
  return createLookupRepository<Schedule>(db, schedulesLookupConfig);
}

export async function getAddressTypesRepository(): Promise<LookupRepository<AddressType>> {
  const db = await getDb();
  return createLookupRepository<AddressType>(db, addressTypesLookupConfig);
}

export async function getResourceOrganizationsRepository(): Promise<
  LookupRepository<ResourceOrganization>
> {
  const db = await getDb();
  return createLookupRepository<ResourceOrganization>(
    db,
    resourceOrganizationsLookupConfig,
  );
}
```

- [ ] **Step 6: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — все тесты из Task 2, 3 и 4 (7 тестов) проходят вместе, конфликтов между файлами нет.

- [ ] **Step 7: Commit**

```bash
git add db/repositories/lookups.ts db/repositories/lookups.test.ts db/repositories/lookupRepositories.ts
git commit -m "feat: add concrete lookup repositories for branches, schedules, address types, resource organizations"
```

---

## Chunk 2: Репозиторий домов (`housesRepository`)

Дом хранит связь на организацию через `houses.organization_local_id` (FK на `organizations.local_id`), а наружу (в хуки и компоненты) репозиторий отдаёт объект формы `House`/`HouseDetailed` из `global.d.ts`, где `organization_id` — обычный серверный числовой id, как сегодня приходит из API. Поэтому каждый SELECT делает `LEFT JOIN` на `organizations`, чтобы вернуть `organizations.server_id AS organization_server_id`, а `upsertFromServer` перед записью резолвит обратно: по `organization_id` (число из API) находит `organizations.local_id` через `getFirstAsync`. Если организация с таким `server_id` ещё не сохранена локально — это ошибка входных данных для Plan 1 (первичная загрузка сначала тянет организации, потом дома, см. Chunk 4), поэтому в этом случае `organization_local_id` записывается как `NULL`, а не бросается исключение — так один дом со сломанной ссылкой не обрушивает всю загрузку.

**Важно про типы тарифа:** `HouseTariff` (расширяет `HouseTariffCreate`, см. `global.d.ts`) объявляет `branch_id` и `organization_id` как `string`, а не `number` — в отличие от `House.organization_id`, который `number | null`. Это осознанная особенность существующего API-контракта (не путать с этим планом), и мапперы ниже обязаны возвращать их именно строками, иначе `HouseDetailed`, который строит `mapHouseDetailRow`, не будет соответствовать объявленному TypeScript-типу.

`HouseDetailed` и `House` не требуют двух разных мапперов «объект → тип»: `HouseDetailed` — надмножество полей `House` (см. `global.d.ts`), поэтому один и тот же построенный объект `HouseDetailed` структурно валиден и как `House`. Отдельная лёгкая функция `mapHouseListRow` нужна только потому, что список домов не подтягивает дочерние таблицы (`house_tariffs`, `except_service_times`, `house_files`) — незачем гонять лишние JOIN'ы ради полей, которые экран списка не показывает.

**Соглашение `local_id = 'srv:' + server_id'`:** для сущностей, пришедших с сервера, `local_id` — не случайный UUID (как для записей, которые появятся офлайн в Plan 2), а детерминированная строка вида `srv:100`. Это осознанное отклонение от буквального описания в спеке (`local_id (PK, uuid)`) — детерминированный id делает `upsertFromServer` идемпотентным «из коробки» (повторный вызов с тем же `server_id` не создаёт дубликат) и никогда не пересечётся с настоящими UUID, которые Plan 2 будет генерировать для офлайн-созданных записей.

### Task 5: Репозиторий домов (`housesRepository`)

**Files:**
- Create: `db/repositories/houseMappers.ts`
- Create: `db/repositories/housesRepository.ts`
- Test: `db/repositories/houseMappers.test.ts`
- Test: `db/repositories/housesRepository.test.ts`

- [ ] **Step 1: Написать падающий тест на мапперы строк**

```ts
// db/repositories/houseMappers.test.ts
import {
  mapHouseListRow,
  mapHouseDetailRow,
  houseDetailToRow,
  type HouseListRow,
  type HouseDetailRow,
} from './houseMappers';

const baseListRow: HouseListRow = {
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
  count_entrance: 3,
  count_floor: 9,
  count_apartment: 120,
  square: '799.30',
  intercom_code: null,
  key_location: null,
  maintenance_from: '08:00',
  maintenance_to: '17:00',
  lat: '55.75',
  long: '37.61',
  organization_server_id: 7,
  address_type_id: 2,
  commercial: 0,
  note: null,
  created_at: '2026-01-01T00:00:00Z',
  server_updated_at: '2026-01-02T00:00:00Z',
  deleted_at: null,
};

describe('mapHouseListRow', () => {
  it('maps a flat SQLite row to a House, resolving organization_id from the join', () => {
    const house = mapHouseListRow(baseListRow);

    expect(house).toEqual<House>({
      id: 100,
      city: 'Москва',
      street: 'ул. Ленина',
      number: '5',
      full_address: 'г. Москва, ул. Ленина, д. 5',
      region: null,
      area: null,
      complex: null,
      frame: null,
      building: null,
      count_entrance: 3,
      count_floor: 9,
      count_apartment: 120,
      square: '799.30',
      intercom_code: null,
      key_location: null,
      maintenance_from: '08:00',
      maintenance_to: '17:00',
      lat: '55.75',
      long: '37.61',
      organization_id: 7,
      address_type_id: 2,
      commercial: false,
      note: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
      deleted_at: null,
      files: [],
    });
  });

  it('maps commercial=1 to true', () => {
    const house = mapHouseListRow({ ...baseListRow, commercial: 1 });
    expect(house.commercial).toBe(true);
  });

  it('maps a null organization join to organization_id: null', () => {
    const house = mapHouseListRow({ ...baseListRow, organization_server_id: null });
    expect(house.organization_id).toBeNull();
  });
});

describe('mapHouseDetailRow', () => {
  const detailRow: HouseDetailRow = {
    ...baseListRow,
    exist_time: '01.01.2026 08:00',
    arrival_time: '01.01.2026 09:00',
    barrier: 1,
    basement: 0,
    technical_floor: 1,
    vru: 'подвал',
    dhw: null,
    cws: null,
    heating_unit: null,
    pump: null,
  };

  const tariffRow = {
    server_id: 55,
    branch_id: 3,
    organization_server_id: 7,
    date_maintenance_from: '2026-01-01',
    date_maintenance_to: '2026-12-31',
    rate: 1,
    sum_rate: '150.00',
  };

  it('maps detail row + tariff + except times + files into a HouseDetailed', () => {
    const houseDetailed = mapHouseDetailRow(detailRow, tariffRow, [
      { server_id: 1, day: 1, time_from: '12:00', time_to: '13:00' },
    ], [
      {
        server_id: 900,
        name: 'фасад.jpg',
        format: 'jpg',
        mime_type: 'image/jpeg',
        size: 2048,
        url: 'https://ads.demolongcat.ru/files/900',
      },
    ]);

    expect(houseDetailed.id).toBe(100);
    expect(houseDetailed.barrier).toBe(true);
    expect(houseDetailed.basement).toBe(false);
    expect(houseDetailed.house_tariff).toEqual({
      id: 55,
      house_id: 100,
      branch_id: '3',
      organization_id: '7',
      date_maintenance_from: '2026-01-01',
      date_maintenance_to: '2026-12-31',
      rate: true,
      sum_rate: '150.00',
    });
    expect(houseDetailed.execpt_service_times).toEqual([
      { id: 1, day: 1, time_from: '12:00', time_to: '13:00' },
    ]);
    expect(houseDetailed.files).toEqual([
      {
        id: 900,
        name: 'фасад.jpg',
        format: 'jpg',
        mime_type: 'image/jpeg',
        size: 2048,
        file: 'https://ads.demolongcat.ru/files/900',
      },
    ]);
  });
});

describe('houseDetailToRow', () => {
  it('converts a HouseDetailed from the API into row values keyed by organization local_id', () => {
    const apiHouse: HouseDetailed = {
      id: 100,
      city: 'Москва',
      street: 'ул. Ленина',
      number: '5',
      full_address: 'г. Москва, ул. Ленина, д. 5',
      region: null,
      area: null,
      complex: null,
      frame: null,
      building: null,
      count_entrance: 3,
      count_floor: 9,
      count_apartment: 120,
      square: '799.30',
      intercom_code: null,
      key_location: null,
      maintenance_from: '08:00',
      maintenance_to: '17:00',
      lat: '55.75',
      long: '37.61',
      organization_id: 7,
      address_type_id: 2,
      commercial: false,
      note: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
      deleted_at: null,
      files: [],
      exist_time: '01.01.2026 08:00',
      arrival_time: '01.01.2026 09:00',
      execpt_service_times: [],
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
      barrier: true,
      basement: false,
      technical_floor: true,
      vru: 'подвал',
      dhw: null,
      cws: null,
      heating_unit: null,
      pump: null,
    };

    const row = houseDetailToRow(apiHouse, 'srv:7');

    expect(row.local_id).toBe('srv:100');
    expect(row.server_id).toBe(100);
    expect(row.organization_local_id).toBe('srv:7');
    expect(row.commercial).toBe(0);
    expect(row.barrier).toBe(1);
    expect(row.basement).toBe(0);
    expect(row.server_updated_at).toBe('2026-01-02T00:00:00Z');
  });

  it('writes organization_local_id as null when no local organization is passed', () => {
    const apiHouse = { organization_id: 7 } as HouseDetailed;
    const row = houseDetailToRow(apiHouse, null);
    expect(row.organization_local_id).toBeNull();
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/houseMappers.test.ts`
Expected: FAIL — `./houseMappers` не существует.

- [ ] **Step 3: Написать `db/repositories/houseMappers.ts`**

```ts
export interface HouseListRow {
  local_id: string;
  server_id: number;
  city: string;
  street: string;
  number: string;
  full_address: string;
  region: string | null;
  area: string | null;
  complex: string | null;
  frame: string | null;
  building: string | null;
  count_entrance: number | null;
  count_floor: number | null;
  count_apartment: number | null;
  square: string | null;
  intercom_code: string | null;
  key_location: string | null;
  maintenance_from: string;
  maintenance_to: string;
  lat: string;
  long: string;
  organization_server_id: number | null;
  address_type_id: number | null;
  commercial: number;
  note: string | null;
  created_at: string | null;
  server_updated_at: string | null;
  deleted_at: string | null;
}

export interface HouseDetailRow extends HouseListRow {
  exist_time: string | null;
  arrival_time: string | null;
  barrier: number | null;
  basement: number | null;
  technical_floor: number | null;
  vru: string | null;
  dhw: string | null;
  cws: string | null;
  heating_unit: string | null;
  pump: string | null;
}

export interface HouseTariffRow {
  server_id: number | null;
  branch_id: number | null;
  organization_server_id: number | null;
  date_maintenance_from: string | null;
  date_maintenance_to: string | null;
  rate: number;
  sum_rate: string | null;
}

export interface ExceptServiceTimeRow {
  server_id: number | null;
  day: number;
  time_from: string;
  time_to: string;
}

export interface HouseFileRow {
  server_id: number;
  name: string;
  format: string;
  mime_type: string;
  size: number;
  url: string;
}

export function mapHouseListRow(row: HouseListRow): House {
  return {
    id: row.server_id,
    city: row.city,
    street: row.street,
    number: row.number,
    full_address: row.full_address,
    region: row.region,
    area: row.area,
    complex: row.complex,
    frame: row.frame,
    building: row.building,
    count_entrance: row.count_entrance,
    count_floor: row.count_floor,
    count_apartment: row.count_apartment,
    square: row.square,
    intercom_code: row.intercom_code,
    key_location: row.key_location,
    maintenance_from: row.maintenance_from,
    maintenance_to: row.maintenance_to,
    lat: row.lat,
    long: row.long,
    organization_id: row.organization_server_id,
    address_type_id: row.address_type_id as number,
    commercial: row.commercial === 1,
    note: row.note,
    created_at: row.created_at as string,
    updated_at: row.server_updated_at as string,
    deleted_at: row.deleted_at,
    files: [],
  };
}

export function mapHouseDetailRow(
  row: HouseDetailRow,
  tariffRow: HouseTariffRow,
  exceptTimes: ExceptServiceTimeRow[],
  files: HouseFileRow[],
): HouseDetailed {
  const base = mapHouseListRow(row);
  return {
    ...base,
    exist_time: row.exist_time as string,
    arrival_time: row.arrival_time as string,
    execpt_service_times: exceptTimes.map((t) => ({
      id: t.server_id,
      day: t.day,
      time_from: t.time_from,
      time_to: t.time_to,
    })),
    house_tariff: {
      id: tariffRow.server_id as number,
      house_id: row.server_id,
      // HouseTariff.branch_id/organization_id — string в API-контракте (global.d.ts),
      // хотя в БД они хранятся как INTEGER — отсюда явное приведение к строке.
      branch_id: tariffRow.branch_id !== null ? String(tariffRow.branch_id) : '',
      organization_id:
        tariffRow.organization_server_id !== null
          ? String(tariffRow.organization_server_id)
          : '',
      date_maintenance_from: tariffRow.date_maintenance_from as string,
      date_maintenance_to: tariffRow.date_maintenance_to as string,
      rate: tariffRow.rate === 1,
      sum_rate: tariffRow.sum_rate,
    },
    barrier: row.barrier === 1,
    basement: row.basement === 1,
    technical_floor: row.technical_floor === 1,
    vru: row.vru,
    dhw: row.dhw,
    cws: row.cws,
    heating_unit: row.heating_unit,
    pump: row.pump,
    files: files.map((f) => ({
      id: f.server_id,
      name: f.name,
      format: f.format,
      mime_type: f.mime_type,
      size: f.size,
      file: f.url,
    })),
  };
}

// organizationLocalId — local_id организации, к которой относится дом,
// уже разрешённый вызывающим кодом (см. housesRepository.upsertFromServer),
// или null, если организация ещё не загружена локально.
export function houseDetailToRow(
  house: HouseDetailed,
  organizationLocalId: string | null,
): Record<string, unknown> {
  return {
    local_id: `srv:${house.id}`,
    server_id: house.id,
    city: house.city,
    street: house.street,
    number: house.number,
    full_address: house.full_address,
    region: house.region,
    area: house.area,
    complex: house.complex,
    frame: house.frame,
    building: house.building,
    count_entrance: house.count_entrance,
    count_floor: house.count_floor,
    count_apartment: house.count_apartment,
    square: house.square,
    intercom_code: house.intercom_code,
    key_location: house.key_location,
    maintenance_from: house.maintenance_from,
    maintenance_to: house.maintenance_to,
    lat: house.lat,
    long: house.long,
    organization_local_id: organizationLocalId,
    address_type_id: house.address_type_id,
    commercial: house.commercial ? 1 : 0,
    note: house.note,
    created_at: house.created_at,
    server_updated_at: house.updated_at,
    deleted_at: house.deleted_at,
    exist_time: house.exist_time,
    arrival_time: house.arrival_time,
    barrier: house.barrier ? 1 : 0,
    basement: house.basement ? 1 : 0,
    technical_floor: house.technical_floor ? 1 : 0,
    vru: house.vru,
    dhw: house.dhw,
    cws: house.cws,
    heating_unit: house.heating_unit,
    pump: house.pump,
    dirty: 0,
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/houseMappers.test.ts`
Expected: PASS (6 тестов)

- [ ] **Step 5: Написать падающий тест на `housesRepository`**

```ts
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
```

- [ ] **Step 6: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/housesRepository.test.ts`
Expected: FAIL — `./housesRepository` не существует.

- [ ] **Step 7: Написать `db/repositories/housesRepository.ts`**

```ts
import type { SqlExecutor } from './types';
import {
  mapHouseListRow,
  mapHouseDetailRow,
  houseDetailToRow,
  type HouseListRow,
  type HouseDetailRow,
  type HouseTariffRow,
  type ExceptServiceTimeRow,
  type HouseFileRow,
} from './houseMappers';

const LIST_SELECT = `
  SELECT houses.*, organizations.server_id AS organization_server_id
  FROM houses
  LEFT JOIN organizations ON organizations.local_id = houses.organization_local_id
`;

export interface HousesRepository {
  getAllSummaries(): Promise<House[]>;
  getDetailByServerId(serverId: number): Promise<HouseDetailed | null>;
  getSummariesByOrganizationServerId(organizationServerId: number): Promise<House[]>;
  upsertFromServer(house: HouseDetailed): Promise<void>;
}

export function createHousesRepository(db: SqlExecutor): HousesRepository {
  return {
    async getAllSummaries() {
      const rows = await db.getAllAsync<HouseListRow>(`${LIST_SELECT};`);
      return rows.map(mapHouseListRow);
    },

    async getSummariesByOrganizationServerId(organizationServerId: number) {
      const rows = await db.getAllAsync<HouseListRow>(
        `${LIST_SELECT} WHERE organizations.server_id = ?;`,
        [organizationServerId],
      );
      return rows.map(mapHouseListRow);
    },

    async getDetailByServerId(serverId: number) {
      const row = await db.getFirstAsync<HouseDetailRow>(
        `${LIST_SELECT} WHERE houses.server_id = ?;`,
        [serverId],
      );
      if (!row) return null;

      const localId = `srv:${serverId}`;

      const tariffRow = (await db.getFirstAsync<HouseTariffRow>(
        `
          SELECT house_tariffs.*, organizations.server_id AS organization_server_id
          FROM house_tariffs
          LEFT JOIN organizations ON organizations.local_id = house_tariffs.organization_local_id
          WHERE house_tariffs.house_local_id = ?;
        `,
        [localId],
      )) ?? {
        server_id: null,
        branch_id: null,
        organization_server_id: null,
        date_maintenance_from: null,
        date_maintenance_to: null,
        rate: 0,
        sum_rate: null,
      };

      const exceptTimes = await db.getAllAsync<ExceptServiceTimeRow>(
        'SELECT server_id, day, time_from, time_to FROM except_service_times WHERE house_local_id = ?;',
        [localId],
      );

      const files = await db.getAllAsync<HouseFileRow>(
        'SELECT server_id, name, format, mime_type, size, url FROM house_files WHERE house_local_id = ?;',
        [localId],
      );

      return mapHouseDetailRow(row, tariffRow, exceptTimes, files);
    },

    async upsertFromServer(house: HouseDetailed) {
      const localId = `srv:${house.id}`;

      const organizationRow = house.organization_id
        ? await db.getFirstAsync<{ local_id: string }>(
            'SELECT local_id FROM organizations WHERE server_id = ?;',
            [house.organization_id],
          )
        : null;
      const organizationLocalId = organizationRow?.local_id ?? null;

      const row = houseDetailToRow(house, organizationLocalId);
      const houseColumns = Object.keys(row);

      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT OR REPLACE INTO houses (${houseColumns.join(', ')}) VALUES (${houseColumns.map(() => '?').join(', ')});`,
          houseColumns.map((c) => row[c]),
        );

        await db.runAsync(
          'INSERT OR REPLACE INTO house_tariffs (house_local_id, server_id, branch_id, organization_local_id, date_maintenance_from, date_maintenance_to, rate, sum_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
          [
            localId,
            house.house_tariff?.id ?? null,
            // house.house_tariff.branch_id — string по API-контракту (global.d.ts),
            // а колонка branch_id в house_tariffs — INTEGER, поэтому парсим.
            house.house_tariff?.branch_id ? parseInt(house.house_tariff.branch_id, 10) : null,
            organizationLocalId,
            house.house_tariff?.date_maintenance_from ?? null,
            house.house_tariff?.date_maintenance_to ?? null,
            house.house_tariff?.rate ? 1 : 0,
            house.house_tariff?.sum_rate ?? null,
          ],
        );

        await db.runAsync(
          'DELETE FROM except_service_times WHERE house_local_id = ?;',
          [localId],
        );
        for (const time of house.execpt_service_times ?? []) {
          await db.runAsync(
            'INSERT INTO except_service_times (house_local_id, server_id, day, time_from, time_to) VALUES (?, ?, ?, ?, ?);',
            [localId, time.id ?? null, time.day, time.time_from, time.time_to],
          );
        }

        for (const file of house.files ?? []) {
          await db.runAsync(
            'INSERT OR REPLACE INTO house_files (server_id, house_local_id, name, format, mime_type, size, url, local_path) VALUES (?, ?, ?, ?, ?, ?, ?, NULL);',
            [file.id, localId, file.name, file.format, file.mime_type, file.size, file.file],
          );
        }
      });
    },
  };
}
```

- [ ] **Step 8: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/housesRepository.test.ts`
Expected: PASS (5 тестов)

- [ ] **Step 9: Commit**

```bash
git add db/repositories/houseMappers.ts db/repositories/houseMappers.test.ts db/repositories/housesRepository.ts db/repositories/housesRepository.test.ts
git commit -m "feat: add houses repository with tariff, except-service-time and file mapping"
```

---

## Chunk 3: Репозиторий организаций и сотрудников (`organizationsRepository`)

Тот же приём, что и в Chunk 2 для домов: `organizations.local_id`/`employees.organization_local_id` — детерминированные строки `srv:${server_id}` для сущностей с сервера (см. пояснение в начале Chunk 2), наружу отдаются объекты `Organization`/`OrganizationDetailed`/`Employee` из `global.d.ts` с обычными числовыми id.

### Task 6: Репозиторий организаций и сотрудников (`organizationsRepository`)

**Files:**
- Create: `db/repositories/organizationMappers.ts`
- Create: `db/repositories/organizationsRepository.ts`
- Test: `db/repositories/organizationMappers.test.ts`
- Test: `db/repositories/organizationsRepository.test.ts`

Организации хранят `phones: string[]` как `phones_json TEXT` (JSON-строка) — SQLite не имеет типа массива. `branch_id`/`schedule_id` — прямые серверные id (справочники `branches`/`schedules` read-only, индирекция через `local_id` им не нужна — по той же причине, что и `address_type_id` у дома).

- [ ] **Step 1: Написать падающий тест на мапперы**

```ts
// db/repositories/organizationMappers.test.ts
import {
  mapOrganizationRow,
  organizationToRow,
  mapEmployeeRow,
  employeeToRow,
  type OrganizationRow,
  type EmployeeRow,
} from './organizationMappers';

describe('mapOrganizationRow / organizationToRow', () => {
  const row: OrganizationRow = {
    local_id: 'srv:7',
    server_id: 7,
    name: 'ООО Ромашка',
    full_name: 'Общество с ограниченной ответственностью "Ромашка"',
    address: 'г. Москва, ул. Мира, 1',
    phones_json: '["+79990000000","+79990000001"]',
    schedule_id: 3,
    time_from: '09:00',
    time_end: '18:00',
    start_cooperation: '2025-01-01',
    end_cooperation: null,
    branch_id: 2,
    note: null,
  };

  it('maps a row to OrganizationDetailed, parsing phones_json', () => {
    const org = mapOrganizationRow(row);
    expect(org).toEqual<OrganizationDetailed>({
      id: 7,
      name: 'ООО Ромашка',
      full_name: 'Общество с ограниченной ответственностью "Ромашка"',
      address: 'г. Москва, ул. Мира, 1',
      phones: ['+79990000000', '+79990000001'],
      schedule_id: 3,
      time_from: '09:00',
      time_end: '18:00',
      start_cooperation: '2025-01-01',
      end_cooperation: null,
      branch_id: 2,
      note: null,
    });
  });

  it('round-trips through organizationToRow', () => {
    const org = mapOrganizationRow(row);
    const rebuilt = organizationToRow(org);
    expect(rebuilt.phones_json).toBe('["+79990000000","+79990000001"]');
    expect(rebuilt.local_id).toBe('srv:7');
    expect(rebuilt.server_id).toBe(7);
  });
});

describe('mapEmployeeRow / employeeToRow', () => {
  const row: EmployeeRow = {
    local_id: 'srv:55',
    server_id: 55,
    organization_server_id: 7,
    full_name: 'Иванов Иван Иванович',
    position: 'Электрик',
    phone: '+79990000002',
    note: null,
  };

  it('maps a row to Employee, resolving organization_id from the join', () => {
    expect(mapEmployeeRow(row)).toEqual<Employee>({
      id: 55,
      organization_id: 7,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    });
  });

  it('employeeToRow keys the row by the resolved organization local_id', () => {
    const employee: Employee = {
      id: 55,
      organization_id: 7,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    };
    const employeeRow = employeeToRow(employee, 'srv:7');
    expect(employeeRow.local_id).toBe('srv:55');
    expect(employeeRow.organization_local_id).toBe('srv:7');
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/organizationMappers.test.ts`
Expected: FAIL — `./organizationMappers` не существует.

- [ ] **Step 3: Написать `db/repositories/organizationMappers.ts`**

```ts
export interface OrganizationRow {
  local_id: string;
  server_id: number;
  name: string;
  full_name: string | null;
  address: string | null;
  phones_json: string;
  schedule_id: number | null;
  time_from: string | null;
  time_end: string | null;
  start_cooperation: string | null;
  end_cooperation: string | null;
  branch_id: number | null;
  note: string | null;
}

export interface EmployeeRow {
  local_id: string;
  server_id: number;
  organization_server_id: number | null;
  full_name: string;
  position: string;
  phone: string;
  note: string | null;
}

export function mapOrganizationRow(row: OrganizationRow): OrganizationDetailed {
  return {
    id: row.server_id,
    name: row.name,
    full_name: row.full_name,
    address: row.address,
    phones: JSON.parse(row.phones_json) as string[],
    schedule_id: row.schedule_id as number,
    time_from: row.time_from as string,
    time_end: row.time_end as string,
    start_cooperation: row.start_cooperation as string,
    end_cooperation: row.end_cooperation,
    branch_id: row.branch_id as number,
    note: row.note,
  };
}

export function organizationToRow(org: OrganizationDetailed): Record<string, unknown> {
  return {
    local_id: `srv:${org.id}`,
    server_id: org.id,
    name: org.name,
    full_name: org.full_name,
    address: org.address,
    phones_json: JSON.stringify(org.phones),
    schedule_id: org.schedule_id,
    time_from: org.time_from,
    time_end: org.time_end,
    start_cooperation: org.start_cooperation,
    end_cooperation: org.end_cooperation,
    branch_id: org.branch_id,
    note: org.note,
    dirty: 0,
  };
}

export function mapEmployeeRow(row: EmployeeRow): Employee {
  return {
    id: row.server_id,
    organization_id: row.organization_server_id as number,
    full_name: row.full_name,
    position: row.position,
    phone: row.phone,
    note: row.note,
  };
}

export function employeeToRow(
  employee: Employee,
  organizationLocalId: string | null,
): Record<string, unknown> {
  return {
    local_id: `srv:${employee.id}`,
    server_id: employee.id,
    organization_local_id: organizationLocalId,
    full_name: employee.full_name,
    position: employee.position,
    phone: employee.phone,
    note: employee.note,
    dirty: 0,
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/organizationMappers.test.ts`
Expected: PASS (4 теста)

- [ ] **Step 5: Написать падающий тест на `organizationsRepository`**

```ts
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
```

- [ ] **Step 6: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/organizationsRepository.test.ts`
Expected: FAIL — `./organizationsRepository` не существует.

- [ ] **Step 7: Написать `db/repositories/organizationsRepository.ts`**

```ts
import type { SqlExecutor } from './types';
import {
  mapOrganizationRow,
  organizationToRow,
  mapEmployeeRow,
  employeeToRow,
  type OrganizationRow,
  type EmployeeRow,
} from './organizationMappers';

export interface OrganizationsRepository {
  getAllSummaries(): Promise<Organization[]>;
  getDetailByServerId(serverId: number): Promise<OrganizationDetailed | null>;
  getEmployeesByOrganizationServerId(organizationServerId: number): Promise<Employee[]>;
  upsertOrganizationFromServer(org: OrganizationDetailed): Promise<void>;
  replaceEmployeesForOrganization(
    organizationServerId: number,
    employees: Employee[],
  ): Promise<void>;
}

export function createOrganizationsRepository(db: SqlExecutor): OrganizationsRepository {
  return {
    async getAllSummaries() {
      const rows = await db.getAllAsync<{ server_id: number; name: string }>(
        'SELECT server_id, name FROM organizations;',
      );
      return rows.map((r) => ({ id: r.server_id, name: r.name }));
    },

    async getDetailByServerId(serverId: number) {
      const row = await db.getFirstAsync<OrganizationRow>(
        'SELECT * FROM organizations WHERE server_id = ?;',
        [serverId],
      );
      return row ? mapOrganizationRow(row) : null;
    },

    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      const rows = await db.getAllAsync<EmployeeRow>(
        `
          SELECT employees.*, organizations.server_id AS organization_server_id
          FROM employees
          LEFT JOIN organizations ON organizations.local_id = employees.organization_local_id
          WHERE organizations.server_id = ?;
        `,
        [organizationServerId],
      );
      return rows.map(mapEmployeeRow);
    },

    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      const row = organizationToRow(org);
      const columns = Object.keys(row);
      await db.runAsync(
        `INSERT OR REPLACE INTO organizations (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
        columns.map((c) => row[c]),
      );
    },

    async replaceEmployeesForOrganization(organizationServerId, employees) {
      const orgRow = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [organizationServerId],
      );
      // В отличие от housesRepository.upsertFromServer (где отсутствие организации
      // даёт organization_local_id = NULL, потому что houses.organization_local_id
      // допускает NULL), employees.organization_local_id объявлена NOT NULL в схеме
      // (Chunk 1) — писать NULL сюда нельзя. Поэтому при отсутствии организации
      // используем то же детерминированное соглашение `srv:${id}`, что и
      // upsertOrganizationFromServer применит для неё же, когда она наконец придёт
      // при первичной загрузке (порядок: организации всегда тянутся раньше
      // сотрудников, см. Chunk 4) — так employees.organization_local_id заранее
      // указывает на строку, которая появится, а не на несуществующий id.
      const organizationLocalId = orgRow?.local_id ?? `srv:${organizationServerId}`;

      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM employees WHERE organization_local_id = ?;', [
          organizationLocalId,
        ]);
        for (const employee of employees) {
          const row = employeeToRow(employee, organizationLocalId);
          const columns = Object.keys(row);
          await db.runAsync(
            `INSERT OR REPLACE INTO employees (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
            columns.map((c) => row[c]),
          );
        }
      });
    },
  };
}
```

- [ ] **Step 8: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/organizationsRepository.test.ts`
Expected: PASS (6 тестов)

- [ ] **Step 9: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — все тесты, написанные до сих пор (Chunk 1, Chunk 2 и этот Chunk 3), проходят вместе без конфликтов между файлами.

- [ ] **Step 10: Commit**

```bash
git add db/repositories/organizationMappers.ts db/repositories/organizationMappers.test.ts db/repositories/organizationsRepository.ts db/repositories/organizationsRepository.test.ts
git commit -m "feat: add organizations and employees repository"
```

---

## Chunk 4: HTTP-клиент, оркестрация первичной загрузки, экран прогресса и маршрутизация

Первичная загрузка в этом плане устроена просто и надёжно за счёт идемпотентности: `upsertFromServer`/`replaceAll` у всех репозиториев пишут по `server_id`/полной замене, поэтому повторный запуск всей загрузки с нуля после обрыва сети безопасен — ничего не задвоится. Из-за этого «пауза/продолжение» из спеки в этом плане реализуется в упрощённом виде: при ошибке сети пользователь видит кнопку «Повторить», которая просто запускает загрузку заново (а не докачивает с той же точки). Полноценный docachivaemый resume (запоминание, какие именно дома уже скачаны) не нужен для того, чтобы первичная загрузка была рабочей и тестируемой уже сейчас, и добавляется отдельно только если реальное использование покажет, что перезапуск с нуля слишком дорог (см. договорённость о поэтапной поставке).

### Task 7: Репозиторий `sync_meta`

**Files:**
- Create: `db/repositories/syncMetaRepository.ts`
- Test: `db/repositories/syncMetaRepository.test.ts`

- [ ] **Step 1: Написать падающий тест**

```ts
// db/repositories/syncMetaRepository.test.ts
import { createSyncMetaRepository } from './syncMetaRepository';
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

describe('createSyncMetaRepository', () => {
  it('get returns null when the key is missing', async () => {
    const db = createMockDb();
    const repo = createSyncMetaRepository(db);
    expect(await repo.get('some_key')).toBeNull();
  });

  it('get returns the stored value', async () => {
    const db = createMockDb();
    db.getFirstAsync.mockResolvedValue({ value: 'hello' });
    const repo = createSyncMetaRepository(db);

    expect(await repo.get('some_key')).toBe('hello');
    expect(db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT value FROM sync_meta WHERE key = ?;',
      ['some_key'],
    );
  });

  it('set writes via INSERT OR REPLACE', async () => {
    const db = createMockDb();
    const repo = createSyncMetaRepository(db);

    await repo.set('some_key', 'hello');

    expect(db.runAsync).toHaveBeenCalledWith(
      'INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?);',
      ['some_key', 'hello'],
    );
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- db/repositories/syncMetaRepository.test.ts`
Expected: FAIL — `./syncMetaRepository` не существует.

- [ ] **Step 3: Написать `db/repositories/syncMetaRepository.ts`**

```ts
import type { SqlExecutor } from './types';

export interface SyncMetaRepository {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export function createSyncMetaRepository(db: SqlExecutor): SyncMetaRepository {
  return {
    async get(key) {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM sync_meta WHERE key = ?;',
        [key],
      );
      return row?.value ?? null;
    },

    async set(key, value) {
      await db.runAsync(
        'INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?);',
        [key, value],
      );
    },
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- db/repositories/syncMetaRepository.test.ts`
Expected: PASS (3 теста)

- [ ] **Step 5: Commit**

```bash
git add db/repositories/syncMetaRepository.ts db/repositories/syncMetaRepository.test.ts
git commit -m "feat: add sync_meta key-value repository"
```

### Task 8: HTTP-клиент для чтения (`sync/httpClient.ts`)

**Files:**
- Create: `sync/httpClient.ts`
- Test: `sync/httpClient.test.ts`

На этом этапе нужен только GET с токеном и понятной ошибкой — классификация 401/422/сетевых ошибок для записи (нужна для push из Plan 2/3) сюда не входит, это отдельная забота будущих планов.

- [ ] **Step 1: Написать падающий тест**

```ts
// sync/httpClient.test.ts
import { apiGetJson } from './httpClient';

describe('apiGetJson', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns parsed JSON on a 2xx response with the auth header set', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 1 }),
    }) as unknown as typeof fetch;

    const result = await apiGetJson<{ id: number }>('https://api.test/houses', 'token123');

    expect(result).toEqual({ id: 1 });
    expect(global.fetch).toHaveBeenCalledWith('https://api.test/houses', {
      headers: { Authorization: 'Bearer token123' },
    });
  });

  it('throws ApiRequestError carrying the status code on a non-2xx response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await expect(apiGetJson('https://api.test/houses', 'bad-token')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('wraps a network-level failure in a plain Error with a Russian message', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));

    await expect(apiGetJson('https://api.test/houses', 'token123')).rejects.toThrow(
      /Сетевая ошибка/,
    );
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- sync/httpClient.test.ts`
Expected: FAIL — `./httpClient` не существует.

- [ ] **Step 3: Написать `sync/httpClient.ts`**

```ts
export class ApiRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

export async function apiGetJson<T>(url: string, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Сетевая ошибка при запросе ${url}: ${message}`);
  }

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      `Запрос ${url} завершился с кодом ${response.status}`,
    );
  }

  return response.json() as Promise<T>;
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- sync/httpClient.test.ts`
Expected: PASS (3 теста)

- [ ] **Step 5: Commit**

```bash
git add sync/httpClient.ts sync/httpClient.test.ts
git commit -m "feat: add read-only HTTP client for sync"
```

### Task 9: Оркестрация первичной загрузки (`sync/initialDownload.ts`)

**Files:**
- Create: `sync/initialDownload.ts`
- Test: `sync/initialDownload.test.ts`

Порядок важен: сначала справочники, потом организации (с их сотрудниками), потом дома — потому что `housesRepository.upsertFromServer` резолвит `organization_id` дома в `organization_local_id`, и это резолвится верно только если соответствующая организация уже сохранена локально (см. Chunk 2, Task 5).

- [ ] **Step 1: Написать падающий тест**

```ts
// sync/initialDownload.test.ts
import {
  runInitialDownload,
  isInitialDownloadComplete,
  type InitialDownloadDeps,
  type DownloadProgress,
} from './initialDownload';
import type { LookupRepository } from '@/db/repositories/types';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';
import type { SyncMetaRepository } from '@/db/repositories/syncMetaRepository';

function createFakeLookupRepository<T>(): LookupRepository<T> {
  let items: T[] = [];
  return {
    async getAll() {
      return items;
    },
    async replaceAll(newItems: T[]) {
      items = newItems;
    },
  };
}

function createFakeHousesRepository(): HousesRepository & { upserted: HouseDetailed[] } {
  return {
    upserted: [],
    async getAllSummaries() {
      return [];
    },
    async getDetailByServerId() {
      return null;
    },
    async getSummariesByOrganizationServerId() {
      return [];
    },
    async upsertFromServer(house: HouseDetailed) {
      this.upserted.push(house);
    },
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
    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      return this.employeesByOrg[organizationServerId] ?? [];
    },
    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      this.upsertedOrganizations.push(org);
    },
    async replaceEmployeesForOrganization(organizationServerId: number, employees: Employee[]) {
      this.employeesByOrg[organizationServerId] = employees;
    },
  };
}

function createFakeSyncMetaRepository(): SyncMetaRepository {
  const store: Record<string, string> = {};
  return {
    async get(key: string) {
      return store[key] ?? null;
    },
    async set(key: string, value: string) {
      store[key] = value;
    },
  };
}

function buildDeps(
  responses: Record<string, unknown>,
  overrides: Partial<InitialDownloadDeps> = {},
): { deps: InitialDownloadDeps; callOrder: string[] } {
  const callOrder: string[] = [];
  const deps: InitialDownloadDeps = {
    fetchJson: async (path: string) => {
      callOrder.push(path);
      if (!(path in responses)) throw new Error(`Unexpected path in test: ${path}`);
      return responses[path];
    },
    lookupRepositories: {
      branches: createFakeLookupRepository(),
      schedules: createFakeLookupRepository(),
      addressTypes: createFakeLookupRepository(),
      resourceOrganizations: createFakeLookupRepository(),
    },
    organizationsRepository: createFakeOrganizationsRepository(),
    housesRepository: createFakeHousesRepository(),
    syncMetaRepository: createFakeSyncMetaRepository(),
    ...overrides,
  };
  return { deps, callOrder };
}

describe('runInitialDownload', () => {
  it('downloads lookups, then organizations with employees, then houses, and marks completion', async () => {
    const housesRepo = createFakeHousesRepository();
    const organizationsRepo = createFakeOrganizationsRepository();
    const syncMetaRepo = createFakeSyncMetaRepository();

    const { deps, callOrder } = buildDeps(
      {
        '/branches': [{ id: 1, name: 'Филиал 1' }],
        '/schedules': [
          { id: 1, working: 5, day_off: 2, start_time: '09:00', end_time: '18:00' },
        ],
        '/address-types': [{ id: 1, name: 'МКД' }],
        '/resource-organizations': [{ id: 1, name: 'Водоканал' }],
        '/organizations': [{ id: 7, name: 'ООО Ромашка' }],
        '/organizations/7': {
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
        },
        '/organizations/7/employees': [
          { id: 55, organization_id: 7, full_name: 'Иванов', position: 'Электрик', phone: '111', note: null },
        ],
        '/houses?per_page=100&page=1': {
          data: [{ id: 100 }],
          meta: { current_page: 1, last_page: 1 },
        },
        '/houses/100': { id: 100, organization_id: 7 },
      },
      {
        organizationsRepository: organizationsRepo,
        housesRepository: housesRepo,
        syncMetaRepository: syncMetaRepo,
      },
    );

    const progressEvents: DownloadProgress[] = [];
    await runInitialDownload(deps, (p) => progressEvents.push(p));

    expect(callOrder.indexOf('/organizations')).toBeLessThan(
      callOrder.indexOf('/houses?per_page=100&page=1'),
    );
    expect(organizationsRepo.upsertedOrganizations).toHaveLength(1);
    expect(organizationsRepo.employeesByOrg[7]).toHaveLength(1);
    expect(housesRepo.upserted.map((h) => h.id)).toEqual([100]);

    expect(
      progressEvents.some((p) => p.stage === 'lookups' && p.completed === p.total && p.total === 4),
    ).toBe(true);
    expect(
      progressEvents.some((p) => p.stage === 'organizations' && p.completed === 1 && p.total === 1),
    ).toBe(true);
    expect(
      progressEvents.some((p) => p.stage === 'houses' && p.completed === 1 && p.total === 1),
    ).toBe(true);

    expect(await syncMetaRepo.get('initial_download_completed_at')).not.toBeNull();
  });

  it('paginates through all house list pages before fetching details', async () => {
    const housesRepo = createFakeHousesRepository();

    const { deps } = buildDeps(
      {
        '/branches': [],
        '/schedules': [],
        '/address-types': [],
        '/resource-organizations': [],
        '/organizations': [],
        '/houses?per_page=100&page=1': {
          data: [{ id: 1 }],
          meta: { current_page: 1, last_page: 2 },
        },
        '/houses?per_page=100&page=2': {
          data: [{ id: 2 }],
          meta: { current_page: 2, last_page: 2 },
        },
        '/houses/1': { id: 1 },
        '/houses/2': { id: 2 },
      },
      { housesRepository: housesRepo },
    );

    await runInitialDownload(deps, () => {});

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([1, 2]);
  });
});

describe('isInitialDownloadComplete', () => {
  it('is false when no completion marker is stored', async () => {
    const repo = createFakeSyncMetaRepository();
    expect(await isInitialDownloadComplete(repo)).toBe(false);
  });

  it('is true once a completion marker is stored', async () => {
    const repo = createFakeSyncMetaRepository();
    await repo.set('initial_download_completed_at', new Date().toISOString());
    expect(await isInitialDownloadComplete(repo)).toBe(true);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- sync/initialDownload.test.ts`
Expected: FAIL — `./initialDownload` не существует.

- [ ] **Step 3: Написать `sync/initialDownload.ts`**

```ts
import { getDb } from '@/db/client';
import {
  getBranchesRepository,
  getSchedulesRepository,
  getAddressTypesRepository,
  getResourceOrganizationsRepository,
} from '@/db/repositories/lookupRepositories';
import type { LookupRepository } from '@/db/repositories/types';
import { createHousesRepository, type HousesRepository } from '@/db/repositories/housesRepository';
import {
  createOrganizationsRepository,
  type OrganizationsRepository,
} from '@/db/repositories/organizationsRepository';
import {
  createSyncMetaRepository,
  type SyncMetaRepository,
} from '@/db/repositories/syncMetaRepository';
import { apiGetJson } from './httpClient';

export interface DownloadProgress {
  stage: 'lookups' | 'organizations' | 'houses';
  completed: number;
  total: number;
}

export interface InitialDownloadDeps {
  fetchJson: <T>(path: string) => Promise<T>;
  lookupRepositories: {
    branches: LookupRepository<Branch>;
    schedules: LookupRepository<Schedule>;
    addressTypes: LookupRepository<AddressType>;
    resourceOrganizations: LookupRepository<ResourceOrganization>;
  };
  organizationsRepository: OrganizationsRepository;
  housesRepository: HousesRepository;
  syncMetaRepository: SyncMetaRepository;
}

const INITIAL_DOWNLOAD_COMPLETED_KEY = 'initial_download_completed_at';

interface PaginatedHouses {
  data: House[];
  meta: { current_page: number; last_page: number };
}

async function fetchAllHouseSummaries(
  fetchJson: InitialDownloadDeps['fetchJson'],
): Promise<House[]> {
  const first = await fetchJson<PaginatedHouses>('/houses?per_page=100&page=1');
  const results = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next = await fetchJson<PaginatedHouses>(`/houses?per_page=100&page=${page}`);
    results.push(...next.data);
  }
  return results;
}

export async function isInitialDownloadComplete(
  syncMetaRepository: SyncMetaRepository,
): Promise<boolean> {
  const value = await syncMetaRepository.get(INITIAL_DOWNLOAD_COMPLETED_KEY);
  return value !== null;
}

export async function runInitialDownload(
  deps: InitialDownloadDeps,
  onProgress: (progress: DownloadProgress) => void,
): Promise<void> {
  onProgress({ stage: 'lookups', completed: 0, total: 4 });
  const [branches, schedules, addressTypes, resourceOrganizations] = await Promise.all([
    deps.fetchJson<Branch[]>('/branches'),
    deps.fetchJson<Schedule[]>('/schedules'),
    deps.fetchJson<AddressType[]>('/address-types'),
    deps.fetchJson<ResourceOrganization[]>('/resource-organizations'),
  ]);
  await deps.lookupRepositories.branches.replaceAll(branches);
  await deps.lookupRepositories.schedules.replaceAll(schedules);
  await deps.lookupRepositories.addressTypes.replaceAll(addressTypes);
  await deps.lookupRepositories.resourceOrganizations.replaceAll(resourceOrganizations);
  onProgress({ stage: 'lookups', completed: 4, total: 4 });

  const organizationSummaries = await deps.fetchJson<Organization[]>('/organizations');
  onProgress({ stage: 'organizations', completed: 0, total: organizationSummaries.length });
  for (let i = 0; i < organizationSummaries.length; i++) {
    const summary = organizationSummaries[i];
    const detail = await deps.fetchJson<OrganizationDetailed>(`/organizations/${summary.id}`);
    await deps.organizationsRepository.upsertOrganizationFromServer(detail);
    const employees = await deps.fetchJson<Employee[]>(
      `/organizations/${summary.id}/employees`,
    );
    await deps.organizationsRepository.replaceEmployeesForOrganization(summary.id, employees);
    onProgress({
      stage: 'organizations',
      completed: i + 1,
      total: organizationSummaries.length,
    });
  }

  const houseSummaries = await fetchAllHouseSummaries(deps.fetchJson);
  onProgress({ stage: 'houses', completed: 0, total: houseSummaries.length });
  for (let i = 0; i < houseSummaries.length; i++) {
    const detail = await deps.fetchJson<HouseDetailed>(`/houses/${houseSummaries[i].id}`);
    await deps.housesRepository.upsertFromServer(detail);
    onProgress({ stage: 'houses', completed: i + 1, total: houseSummaries.length });
  }

  await deps.syncMetaRepository.set(INITIAL_DOWNLOAD_COMPLETED_KEY, new Date().toISOString());
}

export async function createInitialDownloadDeps(token: string): Promise<InitialDownloadDeps> {
  const db = await getDb();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;

  return {
    fetchJson: (path) => apiGetJson(`${apiUrl}${path}`, token),
    lookupRepositories: {
      branches: await getBranchesRepository(),
      schedules: await getSchedulesRepository(),
      addressTypes: await getAddressTypesRepository(),
      resourceOrganizations: await getResourceOrganizationsRepository(),
    },
    organizationsRepository: createOrganizationsRepository(db),
    housesRepository: createHousesRepository(db),
    syncMetaRepository: createSyncMetaRepository(db),
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- sync/initialDownload.test.ts`
Expected: PASS (4 теста)

- [ ] **Step 5: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — все тесты Chunk 1–3 проходят вместе (около 44 тестов).

- [ ] **Step 6: Commit**

```bash
git add sync/initialDownload.ts sync/initialDownload.test.ts
git commit -m "feat: add initial full download orchestration"
```

### Task 10: Экран первичной загрузки и маршрутизация

**Files:**
- Create: `app/initial-download.tsx`
- Create: `hooks/useInitialDownloadStatus.ts`
- Modify: `context/currentUser.tsx`
- Modify: `app/index.tsx`
- Modify: `app/_layout.tsx`

Экран — новый **верхнеуровневый** маршрут (соседний с `app/index.tsx`, `app/+not-found.tsx`), а не часть группы `(auth)`: `app/(auth)/_layout.tsx` сегодня явно рендерит `null`, когда пользователь уже залогинен (строки 7–9), а экран загрузки нужен именно залогиненному пользователю — помещать его в `(auth)` означало бы либо ломать эту логику, либо создавать двусмысленность в том, что означает группа `(auth)`. Проверка «загрузка завершена?» — асинхронная (обращение к SQLite), поэтому логика вынесена в отдельный хук, а не встроена прямо в `app/index.tsx`.

Автотестов для этого таска нет — рендер экранов expo-router в этом проекте ничем не покрыт (React Testing Library / `@testing-library/react-native` не установлены, добавлять их ради одного экрана прогресса — за рамками этого плана), поэтому проверка вручную, шаги — в конце таска.

- [ ] **Step 1: Написать `hooks/useInitialDownloadStatus.ts`**

```ts
import { useEffect, useState } from 'react';
import { getDb } from '@/db/client';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import { isInitialDownloadComplete } from '@/sync/initialDownload';

export function useInitialDownloadStatus(enabled: boolean) {
  const [isChecking, setIsChecking] = useState(true);
  const [isComplete, setIsComplete] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIsChecking(false);
      return;
    }

    let cancelled = false;
    setIsChecking(true);

    (async () => {
      const db = await getDb();
      const repo = createSyncMetaRepository(db);
      const complete = await isInitialDownloadComplete(repo);
      if (!cancelled) {
        setIsComplete(complete);
        setIsChecking(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { isComplete, isChecking };
}
```

- [ ] **Step 2: Написать `app/initial-download.tsx`**

```tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';

import { GeistText } from '@/components/GeistText';
import { routes } from '@/constants/roles';
import { useUser } from '@/context/currentUser';
import {
  createInitialDownloadDeps,
  runInitialDownload,
  type DownloadProgress,
} from '@/sync/initialDownload';

const STAGE_LABELS: Record<DownloadProgress['stage'], string> = {
  lookups: 'Справочники',
  organizations: 'Организации',
  houses: 'Дома',
};

export default function InitialDownloadScreen() {
  const { token } = useUser();
  const router = useRouter();
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runIdRef = useRef(0);

  const start = useCallback(async () => {
    if (!token) return;
    const runId = ++runIdRef.current;
    setError(null);
    setProgress(null);

    try {
      const deps = await createInitialDownloadDeps(token);
      await runInitialDownload(deps, (nextProgress) => {
        if (runIdRef.current === runId) setProgress(nextProgress);
      });
      if (runIdRef.current === runId) {
        router.replace(routes.initial.fs);
      }
    } catch (err) {
      if (runIdRef.current === runId) {
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить данные. Проверьте подключение к интернету.',
        );
      }
    }
  }, [token, router]);

  useEffect(() => {
    start();
  }, [start]);

  return (
    <View style={styles.container}>
      <GeistText weight={600} style={styles.title}>
        Загрузка данных
      </GeistText>

      {error ? (
        <>
          <GeistText style={styles.errorText}>{error}</GeistText>
          <TouchableOpacity style={styles.retryButton} onPress={start}>
            <GeistText weight={600} style={styles.retryButtonText}>
              Повторить
            </GeistText>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color="#007AFF" style={styles.spinner} />
          <GeistText style={styles.stageText}>
            {progress ? STAGE_LABELS[progress.stage] : 'Подготовка...'}
          </GeistText>
          {progress && progress.total > 0 && (
            <GeistText style={styles.countText}>
              {progress.completed} / {progress.total}
            </GeistText>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  title: {
    fontSize: 20,
    color: '#18181B',
    marginBottom: 24,
  },
  spinner: {
    marginBottom: 16,
  },
  stageText: {
    fontSize: 16,
    color: '#52525B',
  },
  countText: {
    fontSize: 14,
    color: '#71717A',
    marginTop: 4,
  },
  errorText: {
    fontSize: 14,
    color: '#FF3B30',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
});
```

- [ ] **Step 3: Обновить `context/currentUser.tsx` — `login()` не должен вести мимо гейта**

`login()` сегодня после успешного входа делает `router.replace(routes.initial.fs)` (`/(tabs)/houses`) напрямую (`context/currentUser.tsx:72`), в обход `app/index.tsx` — а именно там в Step 4 появляется проверка «загрузка завершена?». Если оставить как есть, свежевошедший пользователь никогда не увидит экран первичной загрузки: он попадёт сразу на `/(tabs)/houses`, у которого ещё нет локальных данных. Нужно вести не на конкретный маршрут, а на корневой гейт `/`, который уже решает, куда дальше (логин / первичная загрузка / дома):

```ts
  const login = async (newToken: string, user: User) => {
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    setToken(newToken);
    mutateUser(user);

    router.replace('/');
  };
```

Изменение — последняя строка функции: `router.replace(routes.initial.fs)` → `router.replace('/')`. После этого импорт `import { routes } from '@/constants/roles';` (строка 1) становится нигде не используемым в файле — `logout()` ведёт на `/(auth)/login` напрямой строкой, а не через `routes` — поэтому этот импорт нужно удалить, иначе линтер отметит его как неиспользуемый.

- [ ] **Step 4: Обновить `app/index.tsx`**

```tsx
import LoadingScreen from '@/components/LoadingScreen';
import { routes } from '@/constants/roles';
import { useUser } from '@/context/currentUser';
import { useAppInitialization } from '@/hooks/useAppInitialization';
import { useInitialDownloadStatus } from '@/hooks/useInitialDownloadStatus';
import { Redirect } from 'expo-router';

export default function Index() {
  const { isAppReady, appError, retry } = useAppInitialization();
  const { user, isLoading } = useUser();
  const { isComplete, isChecking } = useInitialDownloadStatus(Boolean(user));

  if (!isAppReady || isLoading) {
    return <LoadingScreen error={appError} onRetry={retry} />;
  }

  if (!user) {
    return <Redirect href={routes.login.fs} />;
  }

  if (isChecking) {
    return <LoadingScreen error={null} onRetry={() => {}} />;
  }

  if (!isComplete) {
    return <Redirect href="/initial-download" />;
  }

  return <Redirect href={routes.initial.fs} />;
}
```

- [ ] **Step 5: Обновить `app/_layout.tsx`**

Добавить в `Stack` новый экран и расширить условие скрытия splash screen (иначе splash останется висеть поверх экрана загрузки, потому что `pathname` никогда не совпадёт с `target.public`):

```tsx
  useEffect(() => {
    if (!isAppReady || appError) return;

    if (pathname === target.public || pathname === '/initial-download') {
      SplashScreen.hideAsync();
    }
  }, [pathname, isAppReady, user, appError, target]);

  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} initialRouteName="index">
        <Stack.Screen name="index" />
        <Stack.Screen name="initial-download" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" />
      </Stack>
    </>
  );
```

- [ ] **Step 6: Прогнать весь набор тестов проекта (регрессия по TS-типам после правок в `app/` и `context/`)**

Run: `npm test`
Expected: PASS — новых тестов этот таск не добавляет, но прогон подтверждает, что правки в `context/currentUser.tsx`/`app/index.tsx`/`app/_layout.tsx` не сломали трансформацию/типы остального проекта.

- [ ] **Step 7: Ручная проверка на устройстве/эмуляторе**

Run: `npx expo start`, открыть на устройстве/эмуляторе.

Проверить:
1. Выйти из аккаунта (если залогинены) и авторизоваться заново → сразу после ввода правильных логина/пароля должен появиться экран «Загрузка данных» с прогрессом по трём стадиям (справочники → организации → дома) и переходом на `/(tabs)/houses` по завершении. Это ключевая проверка на регрессию из Step 3 — без него экран загрузки просто не появился бы после логина.
2. Включить авиарежим на середине загрузки → экран должен показать сообщение об ошибке и кнопку «Повторить»; после выключения авиарежима нажать «Повторить» → загрузка должна пройти успешно с нуля (без дублей — проверить, что счётчики в конце совпадают с количеством записей в СРМ).
3. Перезапустить приложение после успешной загрузки (`Cmd+R`/полный перезапуск) → экран загрузки должен не показываться повторно, приложение сразу открывает `/(tabs)/houses`.

- [ ] **Step 8: Commit**

```bash
git add context/currentUser.tsx app/initial-download.tsx hooks/useInitialDownloadStatus.ts app/index.tsx app/_layout.tsx
git commit -m "feat: add initial download screen and routing gate"
```

---

## Chunk 5: Хуки чтения на локальных репозиториях и обновление кэша после существующих онлайн-сохранений

Экраны создания/редактирования в этом плане **не переводятся на офлайн-очередь** (это Plan 2) — они по-прежнему делают `fetch` напрямую и по-прежнему требуют сеть, как сегодня. Единственное изменение: после успешного онлайн-сохранения экран дополнительно кладёт свежие данные в SQLite, чтобы офлайн-просмотр (который с этого чанка читает только из SQLite) не показывал устаревшую версию. Для удалений — наоборот, запись убирается из SQLite (обновлять с сервера нечего, ресурса больше нет).

Для операций **создания** (`POST /houses`, `POST /organizations`) заранее неизвестен появившийся `id`, а как именно API возвращает созданный ресурс в теле ответа — при изучении фронтенда установить нельзя (нужен реальный ответ backend). Поэтому:
- у дома парсинг ответа сделан «в оба конца»: и как плоский объект, и как `{ data: {...} }` (частый вариант для Laravel API Resource) — если ни один из вариантов не даёт `id`, используется запасной путь: подтягивается **весь** список домов и его новые записи сохраняются локально (дороже, но корректно в любом случае).
- у организации применён сразу запасной путь (полное обновление списка организаций после создания), без попытки распарсить ответ — организаций **на порядок меньше**, чем домов (см. `hooks/useOrganizations.ts` — эндпоинт `/organizations` уже сегодня возвращает всех разом, без пагинации), поэтому полное обновление списка после каждого создания дёшево и не требует гадать формат ответа вовсе.

Это осознанное решение под неопределённость реального формата API-ответов — при реализации стоит свериться с реальным бэкендом и, если формат окажется предсказуемым, упростить парсинг у домов до одного варианта.

### Task 11: Расширить репозитории методами удаления

**Files:**
- Modify: `db/repositories/housesRepository.ts`
- Modify: `db/repositories/organizationsRepository.ts`
- Modify: `db/repositories/housesRepository.test.ts`
- Modify: `db/repositories/organizationsRepository.test.ts`

- [ ] **Step 1: Добавить падающие тесты на удаление дома и сотрудника**

Добавить в конец `describe('createHousesRepository', ...)` в `db/repositories/housesRepository.test.ts`:

```ts
  it('removeByServerId deletes the house and its child rows by local_id', async () => {
    const db = createMockDb();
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
```

Добавить в конец `describe('createOrganizationsRepository', ...)` в `db/repositories/organizationsRepository.test.ts`:

```ts
  it('removeEmployeeByServerId deletes the employee row', async () => {
    const db = createMockDb();
    const repo = createOrganizationsRepository(db);

    await repo.removeEmployeeByServerId(55);

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM employees WHERE server_id = ?;', [
      55,
    ]);
  });
```

- [ ] **Step 2: Запустить тесты и убедиться, что они падают**

Run: `npm test -- db/repositories/housesRepository.test.ts db/repositories/organizationsRepository.test.ts`
Expected: FAIL — `repo.removeByServerId`/`repo.removeEmployeeByServerId` не являются функциями.

- [ ] **Step 3: Добавить методы в интерфейсы и реализации**

В `db/repositories/housesRepository.ts` — добавить в интерфейс `HousesRepository`:

```ts
  removeByServerId(serverId: number): Promise<void>;
```

и в объект, возвращаемый `createHousesRepository`:

```ts
    async removeByServerId(serverId: number) {
      const localId = `srv:${serverId}`;
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM house_files WHERE house_local_id = ?;', [localId]);
        await db.runAsync('DELETE FROM except_service_times WHERE house_local_id = ?;', [
          localId,
        ]);
        await db.runAsync('DELETE FROM house_tariffs WHERE house_local_id = ?;', [localId]);
        await db.runAsync('DELETE FROM houses WHERE local_id = ?;', [localId]);
      });
    },
```

В `db/repositories/organizationsRepository.ts` — добавить в интерфейс `OrganizationsRepository`:

```ts
  removeEmployeeByServerId(employeeServerId: number): Promise<void>;
```

и в объект, возвращаемый `createOrganizationsRepository`:

```ts
    async removeEmployeeByServerId(employeeServerId: number) {
      await db.runAsync('DELETE FROM employees WHERE server_id = ?;', [employeeServerId]);
    },
```

- [ ] **Step 4: Запустить тесты и убедиться, что они проходят**

Run: `npm test -- db/repositories/housesRepository.test.ts db/repositories/organizationsRepository.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add db/repositories/housesRepository.ts db/repositories/organizationsRepository.ts db/repositories/housesRepository.test.ts db/repositories/organizationsRepository.test.ts
git commit -m "feat: add local removal methods for houses and employees"
```

### Task 12: Функции обновления/удаления записи после онлайн-действия (`sync/refreshEntity.ts`)

**Files:**
- Create: `sync/refreshEntity.ts`
- Test: `sync/refreshEntity.test.ts`

- [ ] **Step 1: Написать падающий тест**

```ts
// sync/refreshEntity.test.ts
import {
  refreshHouseFromServer,
  refreshAllHousesFromServer,
  refreshOrganizationFromServer,
  refreshAllOrganizationsFromServer,
} from './refreshEntity';
import type { HousesRepository } from '@/db/repositories/housesRepository';
import type { OrganizationsRepository } from '@/db/repositories/organizationsRepository';

function createFakeHousesRepository(): HousesRepository & { upserted: HouseDetailed[] } {
  return {
    upserted: [],
    async getAllSummaries() {
      return [];
    },
    async getDetailByServerId() {
      return null;
    },
    async getSummariesByOrganizationServerId() {
      return [];
    },
    async upsertFromServer(house: HouseDetailed) {
      this.upserted.push(house);
    },
    async removeByServerId() {},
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
    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      return this.employeesByOrg[organizationServerId] ?? [];
    },
    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      this.upsertedOrganizations.push(org);
    },
    async replaceEmployeesForOrganization(organizationServerId: number, employees: Employee[]) {
      this.employeesByOrg[organizationServerId] = employees;
    },
    async removeEmployeeByServerId() {},
  };
}

describe('refreshHouseFromServer', () => {
  it('fetches the house detail and upserts it into the repository', async () => {
    const housesRepo = createFakeHousesRepository();
    const fetchJson = jest.fn(async (path: string) => {
      expect(path).toBe('/houses/100');
      return { id: 100 } as HouseDetailed;
    });

    await refreshHouseFromServer({ fetchJson, housesRepo }, 100);

    expect(housesRepo.upserted.map((h) => h.id)).toEqual([100]);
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
    const fetchJson = jest.fn(async (path: string) => responses[path]);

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
    const fetchJson = jest.fn(async (path: string) => responses[path]);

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
    const fetchJson = jest.fn(async (path: string) => responses[path]);

    await refreshAllOrganizationsFromServer({ fetchJson, organizationsRepo });

    expect(organizationsRepo.upsertedOrganizations.map((o) => o.id)).toEqual([7]);
  });
});
```

- [ ] **Step 2: Запустить тест и убедиться, что он падает**

Run: `npm test -- sync/refreshEntity.test.ts`
Expected: FAIL — `./refreshEntity` не существует.

- [ ] **Step 3: Написать `sync/refreshEntity.ts`**

```ts
import { getDb } from '@/db/client';
import { createHousesRepository, type HousesRepository } from '@/db/repositories/housesRepository';
import {
  createOrganizationsRepository,
  type OrganizationsRepository,
} from '@/db/repositories/organizationsRepository';
import { apiGetJson } from './httpClient';

interface FetchDeps {
  fetchJson: <T>(path: string) => Promise<T>;
}

interface HousesDeps extends FetchDeps {
  housesRepo: HousesRepository;
}

interface OrganizationsDeps extends FetchDeps {
  organizationsRepo: OrganizationsRepository;
}

interface PaginatedHouses {
  data: House[];
  meta: { current_page: number; last_page: number };
}

export async function refreshHouseFromServer(deps: HousesDeps, serverId: number): Promise<void> {
  const detail = await deps.fetchJson<HouseDetailed>(`/houses/${serverId}`);
  await deps.housesRepo.upsertFromServer(detail);
}

export async function refreshAllHousesFromServer(deps: HousesDeps): Promise<void> {
  const first = await deps.fetchJson<PaginatedHouses>('/houses?per_page=100&page=1');
  const summaries = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next = await deps.fetchJson<PaginatedHouses>(`/houses?per_page=100&page=${page}`);
    summaries.push(...next.data);
  }
  for (const summary of summaries) {
    await refreshHouseFromServer(deps, summary.id);
  }
}

export async function refreshOrganizationFromServer(
  deps: OrganizationsDeps,
  serverId: number,
): Promise<void> {
  const detail = await deps.fetchJson<OrganizationDetailed>(`/organizations/${serverId}`);
  await deps.organizationsRepo.upsertOrganizationFromServer(detail);
  const employees = await deps.fetchJson<Employee[]>(`/organizations/${serverId}/employees`);
  await deps.organizationsRepo.replaceEmployeesForOrganization(serverId, employees);
}

export async function refreshAllOrganizationsFromServer(deps: OrganizationsDeps): Promise<void> {
  const summaries = await deps.fetchJson<Organization[]>('/organizations');
  for (const summary of summaries) {
    await refreshOrganizationFromServer(deps, summary.id);
  }
}

export async function removeHouseLocally(serverId: number): Promise<void> {
  const db = await getDb();
  await createHousesRepository(db).removeByServerId(serverId);
}

export async function removeEmployeeLocally(employeeServerId: number): Promise<void> {
  const db = await getDb();
  await createOrganizationsRepository(db).removeEmployeeByServerId(employeeServerId);
}

// Собирает реальные зависимости (SQLite + сеть) для вызова из компонентов.
export async function createLiveRefreshDeps(
  token: string,
): Promise<HousesDeps & OrganizationsDeps> {
  const db = await getDb();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;
  const fetchJson = <T>(path: string) => apiGetJson<T>(`${apiUrl}${path}`, token);

  return {
    fetchJson,
    housesRepo: createHousesRepository(db),
    organizationsRepo: createOrganizationsRepository(db),
  };
}
```

- [ ] **Step 4: Запустить тест и убедиться, что он проходит**

Run: `npm test -- sync/refreshEntity.test.ts`
Expected: PASS (4 теста)

- [ ] **Step 5: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — все тесты Chunk 1–4 проходят вместе.

- [ ] **Step 6: Commit**

```bash
git add sync/refreshEntity.ts sync/refreshEntity.test.ts
git commit -m "feat: add post-write cache refresh helpers"
```

### Task 13: Общий хук `useLocalQuery` и перевод хуков чтения на локальные репозитории

**Files:**
- Create: `hooks/useLocalQuery.ts`
- Modify: `hooks/useAddressTypes.ts`
- Modify: `hooks/useDeduplicatedSchedules.ts`
- Modify: `hooks/useOrganizations.ts`
- Modify: `hooks/useHouses.ts`
- Modify: `hooks/useHousesList.ts`
- Modify: `hooks/useHouseDetails.ts`
- Modify: `hooks/useOrganizationDetails.tsx`

Для этого таска нет автотестов: рендер хуков в этом проекте ничем не покрыт (`@testing-library/react-native`/`react-test-renderer` не установлены, а добавлять их ради семи хуков — за рамками этого плана, см. то же решение в Task 10). Вся логика, которую эти хуки вызывают (репозитории, `getDb`), уже полностью покрыта тестами в Chunk 1–2. Проверка — вручную, в конце таска.

- [ ] **Step 1: Написать `hooks/useLocalQuery.ts`**

```ts
import { useCallback, useEffect, useRef, useState } from 'react';

export function useLocalQuery<T>(queryFn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const queryFnRef = useRef(queryFn);
  queryFnRef.current = queryFn;

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await queryFnRef.current();
      setData(result);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, isLoading, error, mutate: load };
}
```

- [ ] **Step 2: Переписать `hooks/useAddressTypes.ts`**

```ts
import { useMemo } from 'react';
import { getAddressTypesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useAddressTypes() {
  const { data: addressTypes, isLoading } = useLocalQuery(async () => {
    const repo = await getAddressTypesRepository();
    return repo.getAll();
  }, []);

  const addressTypeMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const type of addressTypes ?? []) {
      map.set(type.id, type.name);
    }
    return map;
  }, [addressTypes]);

  return { addressTypes: addressTypes ?? [], addressTypeMap, isLoading };
}
```

- [ ] **Step 3: Переписать `hooks/useDeduplicatedSchedules.ts`**

```ts
import { useMemo } from 'react';
import { getSchedulesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useDeduplicatedSchedules() {
  const {
    data: schedulesRaw,
    isLoading: schedulesLoading,
    error: schedulesError,
  } = useLocalQuery(async () => {
    const repo = await getSchedulesRepository();
    return repo.getAll();
  }, []);

  const schedules = useMemo(() => {
    if (!schedulesRaw) return [];
    const map = new Map<string, Schedule>();
    for (const s of schedulesRaw) {
      const key = `${s.working}-${s.day_off}-${s.start_time}-${s.end_time}`;
      if (!map.has(key)) map.set(key, s);
    }
    return Array.from(map.values());
  }, [schedulesRaw]);

  return { schedules, schedulesLoading, schedulesError };
}
```

- [ ] **Step 4: Переписать `hooks/useOrganizations.ts`**

```ts
import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { useLocalQuery } from './useLocalQuery';

export function useOrganizations() {
  const {
    data: organizations,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return repo.getAllSummaries();
  }, []);

  const sortedOrganizations = useMemo(
    () => organizations?.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [organizations],
  );

  return {
    organizations: sortedOrganizations,
    error,
    isLoading,
    mutate,
  };
}
```

- [ ] **Step 5: Переписать `hooks/useHouses.ts`**

```ts
import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { sortHouses } from '@/lib/houses';
import { useLocalQuery } from './useLocalQuery';

export function useHouses() {
  const {
    data: houses,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createHousesRepository(db);
    return repo.getAllSummaries();
  }, []);

  const sortedHouses = useMemo(() => sortHouses(houses ?? []), [houses]);

  return {
    houses: sortedHouses,
    error,
    isLoading,
    mutate,
  };
}
```

- [ ] **Step 6: Переписать `hooks/useHousesList.ts`**

Раньше пагинация была сетевой (`useSWRInfinite`, по 15 домов за раз). Теперь все дома уже лежат локально, поэтому «страницы» — это просто увеличивающийся срез по уже загруженному отсортированному массиву; `isLoadingMore` всегда `false`, потому что срез по локальным данным синхронный и не требует отдельного состояния загрузки. **Важно:** `refresh()` не должен сбрасывать `pageCount` — сегодняшний `useSWRInfinite`-вариант `refresh` (`mutate()` на `useSWRInfinite`) ревалидирует все уже подгруженные страницы, не схлопывая список обратно к первым 15 домам; если пользователь долистал до 60 домов и потянул «обновить», список не должен визуально сжаться до 15.

```ts
import { useMemo, useState } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { sortHouses } from '@/lib/houses';
import { useLocalQuery } from './useLocalQuery';

const ITEMS_PER_PAGE = 15;

export function useHousesList() {
  const [pageCount, setPageCount] = useState(1);

  const {
    data: allHouses,
    isLoading,
    error,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createHousesRepository(db);
    return sortHouses(await repo.getAllSummaries());
  }, []);

  const total = allHouses?.length ?? 0;
  const visibleCount = pageCount * ITEMS_PER_PAGE;

  const houses = useMemo(
    () => (allHouses ?? []).slice(0, visibleCount),
    [allHouses, visibleCount],
  );

  const hasMore = visibleCount < total;

  const fetchNextPage = () => {
    if (hasMore) setPageCount((p) => p + 1);
  };

  const refresh = async () => {
    await mutate();
  };

  return {
    houses,
    total,
    pagination: {
      currentPage: pageCount,
      itemsPerPage: ITEMS_PER_PAGE,
      hasMore,
    },
    isLoading,
    isLoadingMore: false,
    error,
    fetchNextPage,
    refresh,
  };
}
```

- [ ] **Step 7: Переписать `hooks/useHouseDetails.ts`**

```ts
import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import {
  getBranchesRepository,
  getAddressTypesRepository,
} from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useHouseDetails(id: string) {
  const houseId = id ? parseInt(id, 10) : NaN;
  const canFetch = Boolean(id) && !Number.isNaN(houseId);

  const {
    data: house,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createHousesRepository(db);
    return (await repo.getDetailByServerId(houseId)) ?? undefined;
  }, [id]);

  const { data: branch } = useLocalQuery(async () => {
    const branchId = house?.house_tariff?.branch_id;
    if (!branchId) return undefined;
    const repo = await getBranchesRepository();
    const branches = await repo.getAll();
    return branches.find((b) => b.id === branchId);
  }, [house?.house_tariff?.branch_id]);

  const { data: organization } = useLocalQuery(async () => {
    const organizationId = house?.house_tariff?.organization_id;
    if (!organizationId) return undefined;
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return (await repo.getDetailByServerId(organizationId)) ?? undefined;
  }, [house?.house_tariff?.organization_id]);

  const { data: foundAddressType } = useLocalQuery(async () => {
    const addressTypeId = house?.address_type_id;
    if (!addressTypeId) return undefined;
    const repo = await getAddressTypesRepository();
    const types = await repo.getAll();
    return types.find((t) => t.id === addressTypeId);
  }, [house?.address_type_id]);

  const addressType = useMemo(() => foundAddressType ?? null, [foundAddressType]);

  return {
    house,
    branch,
    organization,
    addressType,
    error,
    isLoading,
    mutate,
  };
}
```

- [ ] **Step 8: Переписать `hooks/useOrganizationDetails.tsx`**

Раньше дома организации получались в три сетевых шага (id организации → список id домов → параллельный `fetch` по каждому дому). Теперь это один локальный запрос `getSummariesByOrganizationServerId` — see Chunk 2, Task 5.

```tsx
import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { getBranchesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export const useOrganizationDetails = (id: string) => {
  const organizationId = id ? parseInt(id, 10) : NaN;
  const canFetch = Boolean(id) && !Number.isNaN(organizationId);

  const {
    data: organization,
    error: organizationError,
    isLoading,
    mutate: mutateOrganization,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return (await repo.getDetailByServerId(organizationId)) ?? undefined;
  }, [id]);

  const { data: branch } = useLocalQuery(async () => {
    if (!organization?.branch_id) return undefined;
    const repo = await getBranchesRepository();
    const branches = await repo.getAll();
    return branches.find((b) => b.id === organization.branch_id);
  }, [organization?.branch_id]);

  const {
    data: employeesData,
    mutate: mutateEmployees,
    isLoading: isEmployeesLoading,
  } = useLocalQuery(async () => {
    if (!canFetch) return [];
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return repo.getEmployeesByOrganizationServerId(organizationId);
  }, [id]);

  const {
    data: housesData,
    mutate: mutateHouses,
    isLoading: isHousesLoading,
  } = useLocalQuery(async () => {
    if (!canFetch) return [];
    const db = await getDb();
    const repo = createHousesRepository(db);
    return repo.getSummariesByOrganizationServerId(organizationId);
  }, [id]);

  return {
    organization,
    branch,
    employees: employeesData ?? [],
    houses: housesData ?? [],
    isLoading,
    isHousesLoading,
    isEmployeesLoading,
    error: organizationError,
    mutateOrganization,
    mutateHouses,
    mutateEmployees,
  };
};
```

- [ ] **Step 9: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — эти правки не добавляют новых тестов, но подтверждают, что TypeScript-типы во всём проекте остаются согласованными после смены сигнатур внутри хуков (сигнатуры снаружи не менялись).

- [ ] **Step 10: Ручная проверка на устройстве/эмуляторе**

После первичной загрузки (Chunk 4):
1. Включить авиарежим.
2. Открыть вкладку «Дома» → список должен отобразиться полностью (с прокруткой/подгрузкой по 15 штук), поиск по адресу должен работать.
3. Открыть любой дом → детальная информация, тариф, филиал, организация, тип адреса — всё должно отображаться без ошибок и без обращений к сети.
4. Открыть вкладку «Организации» → список должен отобразиться, открыть любую организацию → сотрудники и привязанные дома должны отображаться.
5. Выключить авиарежим — поведение не должно измениться (экраны по-прежнему читают из SQLite, не из сети).

- [ ] **Step 11: Commit**

```bash
git add hooks/useLocalQuery.ts hooks/useAddressTypes.ts hooks/useDeduplicatedSchedules.ts hooks/useOrganizations.ts hooks/useHouses.ts hooks/useHousesList.ts hooks/useHouseDetails.ts hooks/useOrganizationDetails.tsx
git commit -m "feat: read houses, organizations and lookups from local SQLite"
```

### Task 14: Подключить обновление локального кэша к существующим онлайн-сохранениям

**Files:**
- Modify: `app/houses/create.tsx`
- Modify: `components/houses/editHouseTabs/EditInfo.tsx`
- Modify: `components/houses/editHouseTabs/EditOrganization.tsx`
- Modify: `components/houses/editHouseTabs/EditExtra.tsx`
- Modify: `components/houses/editHouseTabs/EditFiles.tsx`
- Modify: `app/organizations/create.tsx`
- Modify: `components/organizations/editOrganizationTabs/EditInfo.tsx`
- Modify: `components/employees/CreateEmployeeBottomSheet.tsx`
- Modify: `components/organizations/editOrganizationTabs/EditEmployees.tsx`
- Modify: `components/organizations/editOrganizationTabs/EditHouses.tsx`

Нет автотестов — это точечные однострочные вставки вызовов уже протестированных функций (Task 12) в существующие экраны; логика, которую они вызывают, уже покрыта тестами. Проверка — вручную, в конце таска.

- [ ] **Step 1: `app/houses/create.tsx` — после успешного создания дома**

Файл уже импортирует `useUser` (`token`). Сегодняшний код (строки 388-435) читает тело ответа **только** внутри ветки ошибки (`const errorData = await response.json();` при 422) — на успешном пути `response.json()` не вызывается вообще. Чтобы достать `id` созданного дома, тело нужно прочитать один раз сразу после `fetch`, а существующую ветку 422 переписать на использование уже прочитанного `data` вместо повторного вызова `response.json()` (второй вызов на теле, которое уже прочитано, бросит `Body has already been read` и полностью сломает обработку 422 — самую частую ошибку у этой формы). Заменить весь блок целиком (строки 400-435: от `const response = await fetch(...)` до `mutate(...)`, включительно):

```ts
import { createLiveRefreshDeps, refreshHouseFromServer, refreshAllHousesFromServer } from '@/sync/refreshEntity';
```

```ts
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/houses`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 422) {
          if (data.errors) {
            const formattedErrors: FormErrors = formatErrors(data.errors);

            setErrors(formattedErrors);

            // Navigate to first step with errors
            if (formattedErrors.organization) {
              setCurrentStep(2);
            } else if (formattedErrors.other) {
              setCurrentStep(3);
            } else if (
              typeof formattedErrors.info === 'object' &&
              formattedErrors.info !== null &&
              'houseTariff' in formattedErrors.info
            ) {
              setCurrentStep(1);
            } else if (formattedErrors.info) {
              setCurrentStep(0);
            }
          }
          throw new Error('Validation error');
        }
        throw new Error('Failed to create house');
      }

      const createdId: number | undefined = data?.id ?? data?.data?.id;
      const refreshDeps = await createLiveRefreshDeps(token as string);
      if (createdId) {
        await refreshHouseFromServer(refreshDeps, createdId);
      } else {
        await refreshAllHousesFromServer(refreshDeps);
      }

      Alert.alert('Успешно', 'Дом создан успешно', [
        {
          text: 'OK',
          onPress: () => router.back(),
        },
      ]);
```

(Единственные смысловые изменения относительно текущего кода: `const data = await response.json();` перенесена сразу после `fetch` — до проверки `!response.ok`, а не только внутри неё; внутри ветки 422 `const errorData = await response.json();` удалена, вместо `errorData.errors` используется уже прочитанный `data.errors`; после успешной проверки добавлены `createdId`/`refreshDeps`/`refreshHouseFromServer`/`refreshAllHousesFromServer`. Замыкающий `mutate(`${process.env.EXPO_PUBLIC_API_URL}/houses`)` (импорт `mutate` из `swr`) убирается вместе с остальным кодом — он обновлял SWR-кэш, которого после перевода `useHousesList`/`useHouses` на локальные репозитории (Task 13) больше не существует; строку `import { mutate } from 'swr';` в шапке файла тоже можно удалить, если `mutate` из `swr` больше нигде в файле не используется.)

- [ ] **Step 2: `components/houses/editHouseTabs/EditInfo.tsx` — после успешного сохранения информации о доме**

После строки `const data = await response.json();` (строка 252) и блока `if (!response.ok) {...}` (до строки 274), перед `Alert.alert('Успешно', 'Информация о доме обновлена', ...)`, добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshHouseFromServer(refreshDeps, parseInt(id));
```

и импорт:

```ts
import { createLiveRefreshDeps, refreshHouseFromServer } from '@/sync/refreshEntity';
```

- [ ] **Step 3: `components/houses/editHouseTabs/EditOrganization.tsx` — после успешного сохранения ОО дома**

Этот эндпоинт (`PUT /houses/{id}/organization`) меняет и данные организации (адрес/телефоны/график/сотрудники — см. `payload.organization` в `handleSave`), и привязку дома к тарифу — поэтому обновить нужно и дом, и организацию. Компонент уже деструктурирует `organization` из `useOrganizationDetails(organizationId)` (строка 52), так что `organization.id` (тип `number`) доступен в области видимости.

После блока `if (!response.ok) {...}` (строки 167-176), перед `Alert.alert('Успешно', 'Данные организации обновлены', ...)` (строка 178), добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshHouseFromServer(refreshDeps, parseInt(id));
      if (organization?.id) {
        await refreshOrganizationFromServer(refreshDeps, organization.id);
      }
```

и импорт:

```ts
import { createLiveRefreshDeps, refreshHouseFromServer, refreshOrganizationFromServer } from '@/sync/refreshEntity';
```

- [ ] **Step 4: `components/houses/editHouseTabs/EditExtra.tsx` — после успешного сохранения прочих данных**

Найти блок сохранения (`handleSave`, эндпоинт `PUT /houses/{id}/extra` — в файле он единственный, других `fetch`-вызовов нет) — после блока `if (!response.ok) {...}` и перед `Alert.alert('Успешно', ...)` (та же структура, что и в Step 2 у `EditInfo.tsx`), добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshHouseFromServer(refreshDeps, parseInt(id));
```

и тот же импорт из `@/sync/refreshEntity`.

- [ ] **Step 5: `components/houses/editHouseTabs/EditFiles.tsx` — после загрузки и после удаления файла**

В `handleSubmitFiles` текущий код (строки 200-203) — после успешной загрузки:

```ts
      Alert.alert('Успешно', 'Файлы загружены');
      bottomSheetRef.current?.dismiss();
      setNewFiles([]);
      mutate();
```

`bottomSheetRef.current?.dismiss()` и `setNewFiles([])` остаются без изменений — новые вызовы вставляются между ними и `mutate()`:

```ts
      Alert.alert('Успешно', 'Файлы загружены');
      bottomSheetRef.current?.dismiss();
      setNewFiles([]);
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshHouseFromServer(refreshDeps, parseInt(id));
      mutate();
```

В `handleDeleteFile`, внутри блока `onPress` после успешного `DELETE`, перед `mutate();` (строка 232):

```ts
            const refreshDeps = await createLiveRefreshDeps(token as string);
            await refreshHouseFromServer(refreshDeps, parseInt(id));
            mutate();
```

и импорт `createLiveRefreshDeps`, `refreshHouseFromServer` из `@/sync/refreshEntity`.

- [ ] **Step 6: `app/organizations/create.tsx` — после успешного создания организации**

После блока `if (!response.ok) {...}` (строки 172-183), перед `resetForm(); router.back();` (строки 184-185), добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshAllOrganizationsFromServer(refreshDeps);
```

и импорт `createLiveRefreshDeps`, `refreshAllOrganizationsFromServer` из `@/sync/refreshEntity`.

- [ ] **Step 7: `components/organizations/editOrganizationTabs/EditInfo.tsx` — после успешного сохранения информации об организации**

После блока `if (!response.ok) {...}` (строки 197-206), перед `Alert.alert('Успешно', 'Информация об организации обновлена', ...)` (строка 208), добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshOrganizationFromServer(refreshDeps, parseInt(id));
```

и импорт `createLiveRefreshDeps`, `refreshOrganizationFromServer` из `@/sync/refreshEntity`.

- [ ] **Step 8: `components/employees/CreateEmployeeBottomSheet.tsx` — после успешного создания сотрудника**

После блока `if (!response.ok) {...}` (строки 101-110), перед `await mutate();` (строка 112), добавить:

```ts
      const refreshDeps = await createLiveRefreshDeps(token as string);
      await refreshOrganizationFromServer(refreshDeps, parseInt(id));
```

и импорт `createLiveRefreshDeps`, `refreshOrganizationFromServer` из `@/sync/refreshEntity`. Компонент уже читает `id` (id организации) через `useLocalSearchParams` и `token` через `useUser` — обе переменные уже в области видимости, новых пропсов не требуется.

- [ ] **Step 9: `components/organizations/editOrganizationTabs/EditEmployees.tsx` — после успешного удаления сотрудника**

В `handleDelete`, после `if (!res.ok) throw new Error('Delete failed');` (строка 72), перед `await mutateEmployees();` (строка 73), добавить:

```ts
              await removeEmployeeLocally(employeeId);
```

и импорт:

```ts
import { removeEmployeeLocally } from '@/sync/refreshEntity';
```

- [ ] **Step 10: `components/organizations/editOrganizationTabs/EditHouses.tsx` — после успешного удаления дома**

В `handleDelete`, после `if (!response.ok) throw new Error('Failed to delete house');` (строка 60), перед `await mutateHouses();` (строка 61), добавить:

```ts
            await removeHouseLocally(houseId);
```

и импорт:

```ts
import { removeHouseLocally } from '@/sync/refreshEntity';
```

- [ ] **Step 11: Прогнать весь набор тестов проекта**

Run: `npm test`
Expected: PASS — новых тестов этот таск не добавляет, прогон подтверждает отсутствие регрессий в типах.

- [ ] **Step 12: Ручная проверка на устройстве/эмуляторе**

При наличии сети:
1. Отредактировать дом (любую вкладку) → сохранить → перейти в авиарежим → открыть тот же дом заново → изменения должны быть видны офлайн.
2. Создать новый дом → перейти в авиарежим → найти его в списке домов → открыть детали — должны отображаться.
3. Удалить дом из вкладки «Дома» организации → перейти в авиарежим → убедиться, что дом больше не отображается ни в общем списке домов, ни в деталях организации.
4. Создать новую организацию → перейти в авиарежим → найти её в списке организаций → открыть детали — должны отображаться.
5. Отредактировать информацию об организации (вкладка «Инфо») → сохранить → перейти в авиарежим → открыть ту же организацию заново → изменения должны быть видны офлайн.
6. Добавить сотрудника организации → перейти в авиарежим → убедиться, что он отображается в списке сотрудников этой организации.
7. Удалить сотрудника организации → перейти в авиарежим → убедиться, что он больше не отображается в списке сотрудников.

- [ ] **Step 13: Commit**

```bash
git add app/houses/create.tsx components/houses/editHouseTabs/EditInfo.tsx components/houses/editHouseTabs/EditOrganization.tsx components/houses/editHouseTabs/EditExtra.tsx components/houses/editHouseTabs/EditFiles.tsx app/organizations/create.tsx components/organizations/editOrganizationTabs/EditInfo.tsx components/employees/CreateEmployeeBottomSheet.tsx components/organizations/editOrganizationTabs/EditEmployees.tsx components/organizations/editOrganizationTabs/EditHouses.tsx
git commit -m "feat: refresh local cache after existing online writes"
```

---

**Plan 1 завершён.** Итог: дома, организации, сотрудники и все справочники хранятся в SQLite на телефоне; после первичной загрузки все экраны просмотра работают полностью офлайн; существующие экраны создания/редактирования продолжают требовать сеть, но теперь обновляют локальный кэш при успехе. Офлайн-редактирование, реальная синхронизация изменений из СРМ и разрешение конфликтов — предмет Plan 2 и Plan 3; офлайн-кэш фото и UI статуса синхронизации — Plan 4.
