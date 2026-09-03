const MOSCOW_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// end_cooperation is a date-only "YYYY-MM-DD" string (unlike house_tariff's
// date_maintenance_to, which carries a time) — so an organization stays
// active through the entirety of its end date. The cutoff is midnight
// Moscow time at the start of the following day; no end date means an
// open-ended contract, which always counts as active.
export const isOrganizationActive = (endCooperation: string | null): boolean => {
  if (!endCooperation) return true;
  const startOfDayUTC = Date.parse(`${endCooperation}T00:00:00Z`);
  if (isNaN(startOfDayUTC)) return true;
  const cutoff = startOfDayUTC + DAY_MS - MOSCOW_UTC_OFFSET_MS;
  return cutoff > Date.now();
};
