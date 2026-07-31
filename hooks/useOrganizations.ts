import { useUser } from '@/context/currentUser';
import { fetcherWithToken } from '@/lib/fetcher';
import useSWRNative from '@nandorojo/swr-react-native';
import { useMemo } from 'react';

export function useOrganizations() {
  const { user, token } = useUser();

  const {
    data: organizations,
    error,
    isLoading,
    mutate,
  } = useSWRNative<Organization[]>(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/organizations`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const sortedOrganizations = useMemo(
    () => organizations?.sort((a, b) => a.name.localeCompare(b.name)),
    [organizations],
  );

  return {
    organizations: sortedOrganizations,
    error,
    isLoading,
    mutate,
  };
}
