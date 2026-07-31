import { useUser } from '@/context/currentUser';
import { fetcherWithToken } from '@/lib/fetcher';
import { sortHouses } from '@/lib/houses';
import useSWRNative from '@nandorojo/swr-react-native';
import { useMemo } from 'react';

interface PaginatedHouses {
  data: House[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number;
    to: number;
    path: string;
  };
}

async function fetchAllHouses(url: string, token: string): Promise<House[]> {
  const first: PaginatedHouses = await fetcherWithToken(`${url}?per_page=100&page=1`, token);
  const results: House[] = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next: PaginatedHouses = await fetcherWithToken(`${url}?per_page=100&page=${page}`, token);
    results.push(...next.data);
  }
  return results;
}

export function useHouses() {
  const { user, token } = useUser();

  const {
    data: houses,
    error,
    isLoading,
    mutate,
  } = useSWRNative<House[]>(
    user && token ? [`${process.env.EXPO_PUBLIC_API_URL}/houses`, token] : null,
    ([url, token]) => fetchAllHouses(url, token),
  );

  const sortedHouses = useMemo(() => sortHouses(houses ?? []), [houses]);

  return {
    houses: sortedHouses,
    error,
    isLoading,
    mutate,
  };
}
