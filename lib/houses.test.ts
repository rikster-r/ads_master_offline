// lib/houses.test.ts
import { sortHouses, buildFullAddress } from './houses';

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
