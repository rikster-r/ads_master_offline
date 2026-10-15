import type { Migration } from './001_initial';

// The backend has no explicit "open-ended contract" marker: for a tariff
// without an end date it returns date_maintenance_to as "today" (the moment of
// the request) — see lib/houses.ts's isHouseTariffActive. Stored offline, that
// "today" froze at download time and turned into a real past date, so nearly
// every open-ended house dropped out of the "active" list. open_ended records
// the fact at download time instead (housesRepository.upsertFromServer):
//   1    — open-ended, reads back as "today" (houseMappers.ts)
//   0    — a real end date
//   NULL — unknown (rows written before this migration, offline-created
//          houses); pullHouses refetches such houses to fill it in.
export const MIGRATION_003: Migration = {
  version: 3,
  sql: `
ALTER TABLE house_tariffs ADD COLUMN open_ended INTEGER;
`,
};
