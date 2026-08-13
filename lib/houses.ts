import { parseMoscowDateTime } from '@/utils/dates';

const ruCollator = new Intl.Collator('ru', { sensitivity: 'base' });

const MOSCOW_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

function moscowCalendarDay(date: Date) {
  const moscow = new Date(date.getTime() + MOSCOW_UTC_OFFSET_MS);
  return `${moscow.getUTCFullYear()}-${moscow.getUTCMonth()}-${moscow.getUTCDate()}`;
}

// A house's maintenance contract counts as active if its end date hasn't
// passed yet — except the backend also emits date_maintenance_from ===
// date_maintenance_to === "today" for freshly-created/open-ended contracts,
// which must still count as active even after that exact clock time has
// passed today (mirrors utils/dates.ts's isMaintenanceEndOpenEnded, but
// compared against the Moscow calendar day rather than the device's).
export const isHouseTariffActive = (dateMaintenanceTo: string | null): boolean => {
  const end = parseMoscowDateTime(dateMaintenanceTo ?? '');
  if (!end) return false;
  if (moscowCalendarDay(end) === moscowCalendarDay(new Date())) return true;
  return end.getTime() >= Date.now();
};

const parseStreet = (street: string) => {
  const stripped = street.replace(/^(ул\.|пр\.|пер\.|пл\.|бул\.|ш\.|наб\.)\s*/i, '').trim();
  const m = stripped.match(/^(\d+)/);
  return m
    ? { isNumeric: true, num: parseInt(m[1]), full: stripped }
    : { isNumeric: false, num: 0, full: stripped };
};

const naturalCompareHouseNumber = (a: string, b: string): number => {
  const tokens = (s: string) => s.match(/\d+|\D+/g) ?? [];
  const ta = tokens(a);
  const tb = tokens(b);
  for (let i = 0; i < Math.max(ta.length, tb.length); i++) {
    if (i >= ta.length) return -1;
    if (i >= tb.length) return 1;
    const na = parseInt(ta[i]);
    const nb = parseInt(tb[i]);
    if (!isNaN(na) && !isNaN(nb)) {
      if (na !== nb) return na - nb;
    } else {
      const c = ruCollator.compare(ta[i], tb[i]);
      if (c !== 0) return c;
    }
  }
  return 0;
};

export const compareHouses = (a: House, b: House): number => {
  const sa = parseStreet(a.street);
  const sb = parseStreet(b.street);
  if (sa.isNumeric !== sb.isNumeric) return sa.isNumeric ? -1 : 1;
  if (sa.isNumeric && sa.num !== sb.num) return sa.num - sb.num;
  const streetCmp = ruCollator.compare(sa.full, sb.full);
  if (streetCmp !== 0) return streetCmp;
  return naturalCompareHouseNumber(a.number, b.number);
};

export const sortHouses = <T extends House>(houses: T[]): T[] => {
  const keyed = houses.map((h) => ({ h, key: parseStreet(h.street) }));
  keyed.sort((a, b) => {
    const sa = a.key, sb = b.key;
    if (sa.isNumeric !== sb.isNumeric) return sa.isNumeric ? -1 : 1;
    if (sa.isNumeric && sa.num !== sb.num) return sa.num - sb.num;
    const streetCmp = ruCollator.compare(sa.full, sb.full);
    if (streetCmp !== 0) return streetCmp;
    return naturalCompareHouseNumber(a.h.number, b.h.number);
  });
  return keyed.map((x) => x.h);
};

export const getShortHouseAddress = (house: House | string) => {
  if (typeof house === 'string') return house;

  const cityPattern = new RegExp(`^г\\s*${house.city},\\s*`, 'i');
  return house.full_address.replace(cityPattern, '');
};

interface AddressParts {
  city: string;
  street: string;
  number: string;
  frame: string;
  building: string;
}

// Shared display-address builder used both by HouseReviewStep (to show the
// user what will be sent) and by app/houses/create.tsx's applyLocally (to
// derive the locally-stored full_address for offline house creation, as a
// best-effort approximation of the server's geocoding-derived value). Single
// implementation so the two never drift apart — field order/labels here are
// exactly what the user reviewed and confirmed before creating the house.
export const buildFullAddress = (parts: AddressParts): string | null => {
  const pieces: string[] = [];
  if (parts.city) pieces.push(`г ${parts.city}`);
  if (parts.street) pieces.push(`ул ${parts.street}`);
  if (parts.number) pieces.push(`д ${parts.number}`);
  if (parts.frame) pieces.push(`к ${parts.frame}`);
  if (parts.building) pieces.push(`стр ${parts.building}`);
  return pieces.length > 0 ? pieces.join(', ') : null;
};
