import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { useLocalQuery } from './useLocalQuery';

export function useOrganizations() {
  const {
    data: organizations,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return repo.getAllSummaries();
  }, []);

  const sortedOrganizations = useMemo(
    () => organizations?.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [organizations],
  );

  return {
    organizations: sortedOrganizations,
    error,
    isLoading,
    mutate,
  };
}
