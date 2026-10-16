import type { Migration } from './001_initial';

// The backend now returns date_maintenance_to: null for an open-ended
// contract instead of "today", which upsertFromServer didn't recognize — such
// tariffs were stored with open_ended = 0 and a NULL end date, so they all
// dropped out of the "active" houses list. Marks them open-ended. A row with
// neither a tariff id nor a start date is a house without any tariff, which
// stays as is. The NULL-flag backfill (sync/pullSync.ts) never revisits
// open_ended = 0 rows, so this can't be left to sync.
export const MIGRATION_005: Migration = {
  version: 5,
  sql: `
UPDATE house_tariffs SET open_ended = 1
WHERE date_maintenance_to IS NULL
  AND (server_id IS NOT NULL OR date_maintenance_from IS NOT NULL);
`,
};
