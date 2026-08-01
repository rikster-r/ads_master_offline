import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { sortHouses } from '@/lib/houses';
import { useLocalQuery } from './useLocalQuery';

export function useHouses() {
  const {
    data: houses,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createHousesRepository(db);
    return repo.getAllSummaries();
  }, []);

  const sortedHouses = useMemo(() => sortHouses(houses ?? []), [houses]);

  return {
    houses: sortedHouses,
    error,
    isLoading,
    mutate,
  };
}
