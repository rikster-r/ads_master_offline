import { useEffect, useMemo, useState } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { sortHouses, isHouseTariffActive } from '@/lib/houses';
import { useLocalQuery } from './useLocalQuery';

const ITEMS_PER_PAGE = 15;

const matchesQuery = (house: House, query: string) =>
  (house.full_address?.toLowerCase().includes(query) ?? false) ||
  (house.street?.toLowerCase().includes(query) ?? false) ||
  (house.number?.toLowerCase().includes(query) ?? false);

export function useHousesList(searchQuery: string = '') {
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

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredBySearch = useMemo(
    () =>
      trimmedQuery
        ? filteredByActivity.filter((h) => matchesQuery(h, trimmedQuery))
        : filteredByActivity,
    [filteredByActivity, trimmedQuery],
  );

  // Search/activity-toggle changes define a new result set, so pagination
  // must restart from page 1 — otherwise a page count built up while
  // scrolling the unfiltered list would let stale results leak into (or
  // hide part of) the freshly filtered set on the same render.
  useEffect(() => {
    setPageCount(1);
  }, [trimmedQuery, showAll]);

  const total = filteredBySearch.length;
  const visibleCount = pageCount * ITEMS_PER_PAGE;

  const houses = useMemo(
    () => filteredBySearch.slice(0, visibleCount),
    [filteredBySearch, visibleCount],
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
