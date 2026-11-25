import { MIGRATION_001, type Migration } from './001_initial';
import { MIGRATION_002 } from './002_pending_operations';
import { MIGRATION_003 } from './003_tariff_open_ended';
import { MIGRATION_004 } from './004_entity_server_ids';
import { MIGRATION_005 } from './005_tariff_open_ended_null';
import { MIGRATION_006 } from './006_tariff_open_ended_requires_start';

export const MIGRATIONS: Migration[] = [
  MIGRATION_001,
  MIGRATION_002,
  MIGRATION_003,
  MIGRATION_004,
  MIGRATION_005,
  MIGRATION_006,
];
export type { Migration };
