import { useUser } from '@/context/currentUser';
import { fetcherWithToken } from '@/lib/fetcher';
import useSWRNative from '@nandorojo/swr-react-native';
import { useMemo } from 'react';

export function useAddressTypes() {
  const { user, token } = useUser();

  const { data: addressTypes, isLoading } = useSWRNative<AddressType[]>(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/address-types`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const addressTypeMap = useMemo(() => {
    const map = new Map<number, string>();
    if (addressTypes) {
      for (const type of addressTypes) {
        map.set(type.id, type.name);
      }
    }
    return map;
  }, [addressTypes]);

  return { addressTypes: addressTypes ?? [], addressTypeMap, isLoading };
}
