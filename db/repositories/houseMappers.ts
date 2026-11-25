import { formatMoscowDateTime } from '@/utils/dates';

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
  organization_local_id: string | null;
  address_type_id: number | null;
  commercial: number;
  note: string | null;
  created_at: string | null;
  server_updated_at: string | null;
  deleted_at: string | null;
  date_maintenance_to: string | null;
  tariff_open_ended: number | null;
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
  open_ended?: number | null;
}

// Open-ended tariffs (db/migrations/003_tariff_open_ended.ts) read back as
// "now", so every consumer (the list's active filter, ViewInfo/EditInfo)
// treats them as running through today, every day.
function resolveMaintenanceTo(
  storedTo: string | null,
  openEnded: number | null | undefined,
): string | null {
  return openEnded === 1 ? formatMoscowDateTime(new Date()) : storedTo;
}

// The backend returns date_maintenance_to: null for a contract without an end
// date. A house with no tariff at all (house_tariff: null) is not open-ended,
// and neither is an empty tariff row (no start date either) — the server
// returns those for houses that were never put under contract and doesn't
// count them as active (is_active=true), so treating them as open-ended
// inflated the offline "active" count. See
// db/migrations/006_tariff_open_ended_requires_start.ts.
export function isOpenEndedTariff(
  tariff:
    | { date_maintenance_from?: string | null; date_maintenance_to?: string | null }
    | null
    | undefined,
): boolean {
  return tariff != null && !!tariff.date_maintenance_from && !tariff.date_maintenance_to;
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
  local_path: string | null;
}

export function mapHouseListRow(row: HouseListRow): House & { local_id: string } {
  return {
    local_id: row.local_id,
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

// List-only: adds the house_tariffs join's date_maintenance_to for the
// houses-list "active" filter, without polluting the detail path's House
// type (mapHouseDetailRow gets the canonical tariff data from its own
// dedicated house_tariffs row fetch instead).
export function mapHouseSummaryRow(
  row: HouseListRow,
): House & { local_id: string; date_maintenance_to: string | null } {
  return {
    ...mapHouseListRow(row),
    date_maintenance_to: resolveMaintenanceTo(row.date_maintenance_to, row.tariff_open_ended),
  };
}

export function mapHouseDetailRow(
  row: HouseDetailRow,
  tariffRow: HouseTariffRow,
  exceptTimes: ExceptServiceTimeRow[],
  files: HouseFileRow[],
): HouseDetailed & { local_id: string; organization_local_id: string | null } {
  const base = mapHouseListRow(row);
  return {
    ...base,
    organization_local_id: row.organization_local_id,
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
      date_maintenance_to: resolveMaintenanceTo(
        tariffRow.date_maintenance_to,
        tariffRow.open_ended,
      ) as string,
      rate: tariffRow.rate === 1,
      sum_rate: tariffRow.sum_rate,
      open_ended: tariffRow.open_ended === 1,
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
      local_path: f.local_path,
    })),
  };
}

// organizationLocalId — local_id организации, к которой относится дом,
// уже разрешённый вызывающим кодом (см. housesRepository.upsertFromServer),
// или null, если организация ещё не загружена локально.
export function houseDetailToRow(
  house: HouseDetailed,
  organizationLocalId: string | null,
  existingLocalId?: string | null,
): Record<string, unknown> {
  // The API types (global.d.ts) claim every one of these "descriptive"
  // fields is always present, but in practice real house records can have
  // any of them come back null/missing (full_address is geocoding-derived
  // and already confirmed doing this — "NOT NULL constraint failed:
  // houses.full_address" — and there's no reason to assume the rest of this
  // group is any more reliable). All of them are NOT NULL columns
  // (db/migrations/001_initial.ts) with no meaningful non-crashing default
  // of their own, so every one is coerced here: '' for text, 0 for
  // address_type_id (ids from the API start at 1, and the column has no FK
  // constraint, so 0 safely reads back as "no type selected" rather than
  // colliding with a real address type).
  return {
    local_id: existingLocalId ?? `srv:${house.id}`,
    server_id: house.id,
    city: house.city ?? '',
    street: house.street ?? '',
    number: house.number ?? '',
    full_address: house.full_address ?? '',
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
    maintenance_from: house.maintenance_from ?? '',
    maintenance_to: house.maintenance_to ?? '',
    lat: house.lat ?? '',
    long: house.long ?? '',
    organization_local_id: organizationLocalId,
    address_type_id: house.address_type_id ?? 0,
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
