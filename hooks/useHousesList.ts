import { useMemo, useState } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { sortHouses, isHouseTariffActive } from '@/lib/houses';
import { useLocalQuery } from './useLocalQuery';

const ITEMS_PER_PAGE = 15;

export function useHousesList() {
  const [pageCount, setPageCount] = useState(1);
  const [showAll, setShowAll] = useState(false);

  const {
    data: allHouses,
    isLoading,
    error,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createHousesRepository(db);
    return sortHouses(await repo.getAllSummaries());
  }, []);

  const filteredByActivity = useMemo(
    () =>
      showAll
        ? (allHouses ?? [])
        : (allHouses ?? []).filter((h) => isHouseTariffActive(h.date_maintenance_to)),
    [allHouses, showAll],
  );

  const total = filteredByActivity.length;
  const visibleCount = pageCount * ITEMS_PER_PAGE;

  const houses = useMemo(
    () => filteredByActivity.slice(0, visibleCount),
    [filteredByActivity, visibleCount],
  );

  const hasMore = visibleCount < total;

  const fetchNextPage = () => {
    if (hasMore) setPageCount((p) => p + 1);
  };

  const refresh = async () => {
    await mutate();
  };

  return {
    houses,
    total,
    showAll,
    setShowAll,
    pagination: {
      currentPage: pageCount,
      itemsPerPage: ITEMS_PER_PAGE,
      hasMore,
    },
    isLoading,
    isLoadingMore: false,
    error,
    fetchNextPage,
    refresh,
  };
}
