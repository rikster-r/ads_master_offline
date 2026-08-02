import { MIGRATION_001, type Migration } from './001_initial';
import { MIGRATION_002 } from './002_pending_operations';

export const MIGRATIONS: Migration[] = [MIGRATION_001, MIGRATION_002];
export type { Migration };
