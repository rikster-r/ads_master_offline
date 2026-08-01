import { useMemo } from 'react';
import { getAddressTypesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useAddressTypes() {
  const { data: addressTypes, isLoading } = useLocalQuery(async () => {
    const repo = await getAddressTypesRepository();
    return repo.getAll();
  }, []);

  const addressTypeMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const type of addressTypes ?? []) {
      map.set(type.id, type.name);
    }
    return map;
  }, [addressTypes]);

  return { addressTypes: addressTypes ?? [], addressTypeMap, isLoading };
}
