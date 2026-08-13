// lib/houses.test.ts
import { sortHouses, buildFullAddress, isHouseTariffActive } from './houses';

const sampleHouse: House = {
  id: 1,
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
};

describe('sortHouses', () => {
  it('preserves extra fields (e.g. local_id) on each house through sorting', () => {
    const input = [
      { ...sampleHouse, street: 'ул. Б', local_id: 'b' },
      { ...sampleHouse, street: 'ул. А', local_id: 'a' },
    ];
    const result = sortHouses(input);
    expect(result.map((h) => h.local_id)).toEqual(['a', 'b']);
  });
});

describe('buildFullAddress', () => {
  it('joins all provided parts in field order with their labels', () => {
    const result = buildFullAddress({
      city: 'Москва',
      street: 'Ленина',
      number: '5',
      frame: '2',
      building: '1',
    });
    expect(result).toBe('г Москва, ул Ленина, д 5, к 2, стр 1');
  });

  it('omits empty parts instead of leaving gaps', () => {
    const result = buildFullAddress({
      city: 'Москва',
      street: 'Ленина',
      number: '5',
      frame: '',
      building: '',
    });
    expect(result).toBe('г Москва, ул Ленина, д 5');
  });

  it('returns null when every part is empty', () => {
    const result = buildFullAddress({
      city: '',
      street: '',
      number: '',
      frame: '',
      building: '',
    });
    expect(result).toBeNull();
  });
});

describe('isHouseTariffActive', () => {
  beforeEach(() => {
    // Fixed "now": 2026-08-13T12:00:00Z = 15:00 Moscow time.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-13T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns false when there is no tariff end date', () => {
    expect(isHouseTariffActive(null)).toBe(false);
  });

  it('returns true when the end date is in the future', () => {
    expect(isHouseTariffActive('14.08.2026 08:39')).toBe(true);
  });

  it('returns false when the end date is in the past', () => {
    expect(isHouseTariffActive('01.01.2026 00:00')).toBe(false);
  });

  it('returns true when the end date is earlier today (Moscow time), even though that clock time has already passed', () => {
    // 05:39 UTC / 08:39 Moscow — already passed relative to the fake 15:00 Moscow "now",
    // but still today, so this counts as an open-ended/just-created contract, not expired.
    expect(isHouseTariffActive('13.08.2026 08:39')).toBe(true);
  });
});
