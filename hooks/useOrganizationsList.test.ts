import React from 'react';
import { act, create } from 'react-test-renderer';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { useOrganizationsList } from './useOrganizationsList';

jest.mock('@/db/client', () => ({
  getDb: jest.fn(async () => ({})),
}));

jest.mock('@/db/repositories/organizationsRepository', () => ({
  createOrganizationsRepository: jest.fn(),
}));

const mockedCreateOrganizationsRepository = createOrganizationsRepository as jest.Mock;

type OrgSummary = Organization & {
  local_id: string;
  dirty: number;
  end_cooperation: string | null;
};

function makeOrg(overrides: Partial<OrgSummary> & { local_id: string; id: number }): OrgSummary {
  return {
    name: `Org ${overrides.id}`,
    dirty: 0,
    end_cooperation: null,
    ...overrides,
  };
}

type HookResult = ReturnType<typeof useOrganizationsList>;

function TestComponent({ onReady }: { onReady: (result: HookResult) => void }) {
  const result = useOrganizationsList();
  onReady(result);
  return null;
}

describe('useOrganizationsList', () => {
  let getAllSummaries: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-08-13T12:00:00Z'));
    getAllSummaries = jest.fn();
    mockedCreateOrganizationsRepository.mockReturnValue({ getAllSummaries });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function render() {
    let latest: HookResult | undefined;
    let root: ReturnType<typeof create>;
    await act(async () => {
      root = create(
        React.createElement(TestComponent, {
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
      setShowAll: async (value: boolean) => {
        await act(async () => {
          latest!.setShowAll(value);
        });
        await act(async () => {
          root.update(
            React.createElement(TestComponent, {
              onReady: (r) => {
                latest = r;
              },
            }),
          );
        });
      },
    };
  }

  it('defaults to showing only active organizations', async () => {
    getAllSummaries.mockResolvedValue([
      makeOrg({ local_id: 'a', id: 1, end_cooperation: '2026-08-14' }),
      makeOrg({ local_id: 'b', id: 2, end_cooperation: '2026-08-01' }),
    ]);

    const { current } = await render();

    expect(current.organizations.map((o) => o.local_id)).toEqual(['a']);
    expect(current.total).toBe(1);
    expect(current.showAll).toBe(false);
  });

  it('includes inactive organizations once showAll is toggled on', async () => {
    getAllSummaries.mockResolvedValue([
      makeOrg({ local_id: 'a', id: 1, end_cooperation: '2026-08-14' }),
      makeOrg({ local_id: 'b', id: 2, end_cooperation: '2026-08-01' }),
    ]);

    const view = await render();
    await view.setShowAll(true);

    expect(view.current.organizations.map((o) => o.local_id)).toEqual(['a', 'b']);
    expect(view.current.total).toBe(2);
  });

  it('treats organizations with no end date as active', async () => {
    getAllSummaries.mockResolvedValue([
      makeOrg({ local_id: 'a', id: 1, end_cooperation: null }),
    ]);

    const { current } = await render();

    expect(current.organizations.map((o) => o.local_id)).toEqual(['a']);
  });
});
