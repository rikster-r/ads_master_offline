import React from 'react';
import { act, create } from 'react-test-renderer';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { useHousesList } from './useHousesList';

jest.mock('@/db/client', () => ({
  getDb: jest.fn(async () => ({})),
}));

jest.mock('@/db/repositories/housesRepository', () => ({
  createHousesRepository: jest.fn(),
}));

const mockedCreateHousesRepository = createHousesRepository as jest.Mock;

type HouseSummary = House & { local_id: string; date_maintenance_to: string | null };

const FAR_FUTURE = '31.12.2099 23:59';

function makeHouse(overrides: Partial<HouseSummary> & { local_id: string }): HouseSummary {
  return {
    id: Number(overrides.local_id.replace(/\D/g, '')) || 0,
    city: 'Воронеж',
    street: 'Кропоткина',
    number: '1',
    full_address: 'Кропоткина, 1',
    region: null,
    area: null,
    complex: null,
    frame: null,
    building: null,
    count_entrance: null,
    count_floor: null,
    count_apartment: null,
    square: null,
    intercom_code: null,
    key_location: null,
    maintenance_from: '00:00',
    maintenance_to: '23:59',
    lat: '0',
    long: '0',
    organization_id: null,
    address_type_id: 1,
    commercial: false,
    note: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    files: [],
    date_maintenance_to: FAR_FUTURE,
    ...overrides,
  };
}

// Alphabetically-ordinary street names ("Кропоткина") sort after the
// numeric-leading target address in sortHouses, so filler houses land
// ahead of it in the sorted list and push it past the first page.
function makeFillerHouses(count: number): HouseSummary[] {
  return Array.from({ length: count }, (_, i) =>
    makeHouse({
      local_id: `filler-${i}`,
      street: 'Кропоткина',
      number: String(i + 1),
      full_address: `Кропоткина, ${i + 1}`,
    }),
  );
}

type HookResult = ReturnType<typeof useHousesList>;

function TestComponent({
  searchQuery,
  onReady,
}: {
  searchQuery: string;
  onReady: (result: HookResult) => void;
}) {
  const result = useHousesList(searchQuery);
  onReady(result);
  return null;
}

describe('useHousesList', () => {
  let getAllSummaries: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    getAllSummaries = jest.fn();
    mockedCreateHousesRepository.mockReturnValue({ getAllSummaries });
  });

  async function render(searchQuery: string) {
    let latest: HookResult | undefined;
    let root: ReturnType<typeof create>;
    await act(async () => {
      root = create(
        React.createElement(TestComponent, {
          searchQuery,
          onReady: (r) => {
            latest = r;
          },
        }),
      );
    });
    return {
      get current() {
        return latest!;
      },
      rerender: async (nextQuery: string) => {
        await act(async () => {
          root.update(
            React.createElement(TestComponent, {
              searchQuery: nextQuery,
              onReady: (r) => {
                latest = r;
              },
            }),
          );
        });
      },
    };
  }

  it('finds a house that is outside the first page of results (regression: search must scan the full dataset, not the paginated slice)', async () => {
    // 20 filler houses (> ITEMS_PER_PAGE=15) sort ahead of "40 лет Октября"
    // alphabetically, so on page 1 alone the target house would not be
    // present yet — reproducing the reported "Дома не найдены" bug.
    const target = makeHouse({
      local_id: 'target',
      street: '40 лет Октября',
      number: '10',
      full_address: '40 лет Октября, 10',
    });
    getAllSummaries.mockResolvedValue([...makeFillerHouses(20), target]);

    const { current } = await render('40 лет');

    expect(current.houses.map((h) => h.local_id)).toEqual(['target']);
    expect(current.total).toBe(1);
  });

  it('matches case-insensitively against full_address, street, or number', async () => {
    const target = makeHouse({
      local_id: 'target',
      street: '40 лет Октября',
      number: '10',
      full_address: '40 лет Октября, 10',
    });
    getAllSummaries.mockResolvedValue([target]);

    const { current } = await render('ОКТЯБРЯ');

    expect(current.houses.map((h) => h.local_id)).toEqual(['target']);
  });

  it('returns the full activity-filtered set, paginated, when the search query is empty', async () => {
    getAllSummaries.mockResolvedValue(makeFillerHouses(20));

    const { current } = await render('');

    expect(current.total).toBe(20);
    expect(current.houses.length).toBe(15);
    expect(current.pagination.hasMore).toBe(true);
  });

  it('resets pagination to page 1 when the search query changes', async () => {
    getAllSummaries.mockResolvedValue(makeFillerHouses(20));

    const view = await render('');
    await act(async () => {
      view.current.fetchNextPage();
    });
    expect(view.current.pagination.currentPage).toBe(2);

    await view.rerender('Кропоткина');
    expect(view.current.pagination.currentPage).toBe(1);
  });
});
