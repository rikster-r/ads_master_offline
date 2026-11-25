// db/repositories/houseMappers.test.ts
import {
  mapHouseListRow,
  mapHouseSummaryRow,
  mapHouseDetailRow,
  houseDetailToRow,
  isOpenEndedTariff,
  type HouseListRow,
  type HouseDetailRow,
} from './houseMappers';

const baseListRow: HouseListRow = {
  local_id: 'srv:100',
  server_id: 100,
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
  organization_server_id: 7,
  organization_local_id: 'srv:7',
  address_type_id: 2,
  commercial: 0,
  note: null,
  created_at: '2026-01-01T00:00:00Z',
  server_updated_at: '2026-01-02T00:00:00Z',
  deleted_at: null,
  date_maintenance_to: '31.12.2026 23:59',
  tariff_open_ended: 0,
};

describe('mapHouseListRow', () => {
  it('maps a flat SQLite row to a House, resolving organization_id from the join', () => {
    const house = mapHouseListRow(baseListRow);

    expect(house).toEqual<House & { local_id: string }>({
      local_id: 'srv:100',
      id: 100,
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
    });
  });

  it('maps commercial=1 to true', () => {
    const house = mapHouseListRow({ ...baseListRow, commercial: 1 });
    expect(house.commercial).toBe(true);
  });

  it('maps a null organization join to organization_id: null', () => {
    const house = mapHouseListRow({ ...baseListRow, organization_server_id: null });
    expect(house.organization_id).toBeNull();
  });
});

describe('mapHouseSummaryRow', () => {
  it('includes date_maintenance_to from the house_tariffs join on top of the base House fields', () => {
    const summary = mapHouseSummaryRow(baseListRow);
    expect(summary.date_maintenance_to).toBe('31.12.2026 23:59');
    expect(summary.id).toBe(100);
  });

  it('maps a missing tariff join to date_maintenance_to: null', () => {
    const summary = mapHouseSummaryRow({ ...baseListRow, date_maintenance_to: null });
    expect(summary.date_maintenance_to).toBeNull();
  });

  describe('open-ended tariffs', () => {
    beforeEach(() => {
      // 2026-10-16T12:00:00Z = 15:00 Moscow time.
      jest.useFakeTimers().setSystemTime(new Date('2026-10-16T12:00:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('re-emits an open-ended tariff end date as "now" instead of the frozen download-day value', () => {
      const summary = mapHouseSummaryRow({
        ...baseListRow,
        date_maintenance_to: '13.08.2026 10:00',
        tariff_open_ended: 1,
      });
      expect(summary.date_maintenance_to).toBe('16.10.2026 15:00');
    });

    it('keeps the stored end date when the open_ended flag is unknown (NULL)', () => {
      const summary = mapHouseSummaryRow({
        ...baseListRow,
        date_maintenance_to: '13.08.2026 10:00',
        tariff_open_ended: null,
      });
      expect(summary.date_maintenance_to).toBe('13.08.2026 10:00');
    });
  });
});

describe('isOpenEndedTariff', () => {
  it('is true for a started tariff whose end date is null', () => {
    expect(
      isOpenEndedTariff({ date_maintenance_from: '01.01.2026 00:00', date_maintenance_to: null }),
    ).toBe(true);
  });

  it('is false for an empty tariff row with neither a start nor an end date', () => {
    // The server returns these for houses never put under contract and
    // excludes them from is_active=true.
    expect(isOpenEndedTariff({ date_maintenance_from: null, date_maintenance_to: null })).toBe(
      false,
    );
    expect(isOpenEndedTariff({ date_maintenance_from: '', date_maintenance_to: '' })).toBe(false);
  });

  it('is false for a tariff with a real end date, including one ending today', () => {
    expect(
      isOpenEndedTariff({
        date_maintenance_from: '01.01.2026 00:00',
        date_maintenance_to: '31.12.2026 23:59',
      }),
    ).toBe(false);
    expect(
      isOpenEndedTariff({
        date_maintenance_from: '01.01.2026 00:00',
        date_maintenance_to: '16.10.2026 00:00',
      }),
    ).toBe(false);
  });

  it('is false when the house has no tariff at all', () => {
    expect(isOpenEndedTariff(null)).toBe(false);
    expect(isOpenEndedTariff(undefined)).toBe(false);
  });
});

describe('mapHouseDetailRow', () => {
  const detailRow: HouseDetailRow = {
    ...baseListRow,
    exist_time: '01.01.2026 08:00',
    arrival_time: '01.01.2026 09:00',
    barrier: 1,
    basement: 0,
    technical_floor: 1,
    vru: 'подвал',
    dhw: null,
    cws: null,
    heating_unit: null,
    pump: null,
  };

  const tariffRow = {
    server_id: 55,
    branch_id: 3,
    organization_server_id: 7,
    date_maintenance_from: '2026-01-01',
    date_maintenance_to: '2026-12-31',
    rate: 1,
    sum_rate: '150.00',
  };

  it('maps detail row + tariff + except times + files into a HouseDetailed', () => {
    const houseDetailed = mapHouseDetailRow(detailRow, tariffRow, [
      { server_id: 1, day: 1, time_from: '12:00', time_to: '13:00' },
    ], [
      {
        server_id: 900,
        name: 'фасад.jpg',
        format: 'jpg',
        mime_type: 'image/jpeg',
        size: 2048,
        url: 'https://ads.demolongcat.ru/files/900',
        local_path: null,
      },
    ]);

    expect(houseDetailed.id).toBe(100);
    expect(houseDetailed.local_id).toBe('srv:100');
    expect(houseDetailed.organization_local_id).toBe('srv:7');
    expect(houseDetailed.barrier).toBe(true);
    expect(houseDetailed.basement).toBe(false);
    expect(houseDetailed.house_tariff).toEqual({
      id: 55,
      house_id: 100,
      branch_id: '3',
      organization_id: '7',
      date_maintenance_from: '2026-01-01',
      date_maintenance_to: '2026-12-31',
      rate: true,
      sum_rate: '150.00',
      open_ended: false,
    });
    expect(houseDetailed.execpt_service_times).toEqual([
      { id: 1, day: 1, time_from: '12:00', time_to: '13:00' },
    ]);
    expect(houseDetailed.files).toEqual([
      {
        id: 900,
        name: 'фасад.jpg',
        format: 'jpg',
        mime_type: 'image/jpeg',
        size: 2048,
        file: 'https://ads.demolongcat.ru/files/900',
        local_path: null,
      },
    ]);
  });
});

describe('houseDetailToRow', () => {
  it('converts a HouseDetailed from the API into row values keyed by organization local_id', () => {
    const apiHouse: HouseDetailed = {
      id: 100,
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
      exist_time: '01.01.2026 08:00',
      arrival_time: '01.01.2026 09:00',
      execpt_service_times: [],
      house_tariff: {
        id: 55,
        house_id: 100,
        branch_id: '3',
        organization_id: '7',
        date_maintenance_from: '2026-01-01',
        date_maintenance_to: '2026-12-31',
        rate: true,
        sum_rate: '150.00',
      },
      barrier: true,
      basement: false,
      technical_floor: true,
      vru: 'подвал',
      dhw: null,
      cws: null,
      heating_unit: null,
      pump: null,
    };

    const row = houseDetailToRow(apiHouse, 'srv:7');

    expect(row.local_id).toBe('srv:100');
    expect(row.server_id).toBe(100);
    expect(row.organization_local_id).toBe('srv:7');
    expect(row.commercial).toBe(0);
    expect(row.barrier).toBe(1);
    expect(row.basement).toBe(0);
    expect(row.server_updated_at).toBe('2026-01-02T00:00:00Z');
  });

  it('writes organization_local_id as null when no local organization is passed', () => {
    const apiHouse = { organization_id: 7 } as HouseDetailed;
    const row = houseDetailToRow(apiHouse, null);
    expect(row.organization_local_id).toBeNull();
  });

  it('uses the provided existingLocalId instead of computing srv:<id>', () => {
    const apiHouse: HouseDetailed = {
      id: 100,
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
      exist_time: '01.01.2026 08:00',
      arrival_time: '01.01.2026 09:00',
      execpt_service_times: [],
      house_tariff: {
        id: 55,
        house_id: 100,
        branch_id: '3',
        organization_id: '7',
        date_maintenance_from: '2026-01-01',
        date_maintenance_to: '2026-12-31',
        rate: true,
        sum_rate: '150.00',
      },
      barrier: true,
      basement: false,
      technical_floor: true,
      vru: 'подвал',
      dhw: null,
      cws: null,
      heating_unit: null,
      pump: null,
    };

    const row = houseDetailToRow(apiHouse, null, 'local-uuid-123');
    expect(row.local_id).toBe('local-uuid-123');
  });

  it('falls back to srv:<id> when no existingLocalId is given', () => {
    const apiHouse = { id: 100 } as HouseDetailed;
    const row = houseDetailToRow(apiHouse, null);
    expect(row.local_id).toBe('srv:100');
  });
});
