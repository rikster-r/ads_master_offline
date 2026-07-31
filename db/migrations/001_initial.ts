export interface Migration {
  version: number;
  sql: string;
}

/**
 * Осознанное отклонение от спеки, требует явной фиксации:
 *
 * Спека (раздел «Локальное хранилище») перечисляет `organization_id,
 * address_type_id, branch_id, schedule_id` как примеры связей, которые
 * должны храниться через `local_id`. В этой схеме через `local_id` реально
 * хранятся только связи на `organizations` (`houses.organization_local_id`,
 * `house_tariffs.organization_local_id`, `employees.organization_local_id`)
 * — потому что только `organizations`/`houses`/`employees` можно будет
 * создавать офлайн (Plan 2), и только у них есть проблема «временный id до
 * первой синхронизации». Связи на `address_types`/`branches`/`schedules`/
 * `resource_organizations` (`houses.address_type_id`,
 * `house_tariffs.branch_id`, `organizations.branch_id`,
 * `organizations.schedule_id`) намеренно остаются прямыми серверными
 * `INTEGER`-id без `local_id`-индирекции: это read-only справочники, они
 * никогда не создаются офлайн и их серверный `id` никогда не меняется,
 * поэтому сам их id уже является стабильным локальным идентификатором —
 * индirection была бы избыточной. Это сознательное сужение общего правила
 * из спеки до тех сущностей, где оно реально решает проблему (создание
 * офлайн), а не механическое применение везде, где встречается слово «id».
 *
 * Известный пробел (не устраняется в этом плане):
 *
 * В реальном приложении дом также связан с `resource_organizations` (см.
 * `components/houses/editHouseTabs/EditExtra.tsx`) — но это поле
 * отсутствует в `HouseDetailed` (`global.d.ts`) и экран редактирования
 * сегодня не читает его обратно из `house` (форма всегда инициализирует
 * `resource_organizations: []`, то есть это write-only поле в текущем
 * приложении, GET-эндпоинт его, судя по всему, не возвращает). Раз данных
 * для чтения нет ни в типах, ни в реальном поведении экрана — присоединять
 * join-таблицу в Plan 1 не для чего: сохранять было бы нечего. Если
 * впоследствии окажется, что API всё же отдаёт эту связь при получении
 * дома, потребуется отдельная миграция с join-таблицей
 * `house_resource_organizations(house_local_id, resource_organization_id)`
 * — это сознательно отложено, а не забыто.
 */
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
