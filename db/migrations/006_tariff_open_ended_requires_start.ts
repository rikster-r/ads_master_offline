import type { Migration } from './001_initial';

// MIGRATION_005 marked every synced tariff with a NULL end date as open-ended,
// including empty tariff rows that have no start date either. The server
// returns such rows for houses that were never put under contract and doesn't
// count them as active, so the offline list showed more active houses than
// the CRM. Open-ended now also requires a start date (houseMappers.ts's
// isOpenEndedTariff); this clears the flag on rows already stored. Pull sync
// only refetches houses changed on the server, so it can't be left to sync.
export const MIGRATION_006: Migration = {
  version: 6,
  sql: `
UPDATE house_tariffs SET open_ended = 0
WHERE open_ended = 1
  AND (date_maintenance_to IS NULL OR date_maintenance_to = '')
  AND (date_maintenance_from IS NULL OR date_maintenance_from = '');
`,
};
