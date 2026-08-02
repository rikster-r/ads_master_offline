import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { getBranchesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export const useOrganizationDetails = (localId: string) => {
  const canFetch = Boolean(localId);

  const {
    data: organization,
    error: organizationError,
    isLoading,
    mutate: mutateOrganization,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return (await repo.getDetailByLocalId(localId)) ?? undefined;
  }, [localId]);

  const { data: branch } = useLocalQuery(async () => {
    // branch_id here is organization's server id (a read-only lookup
    // reference), not the organization's own local_id — keep this as a server-id lookup.
    if (!organization?.branch_id) return undefined;
    const repo = await getBranchesRepository();
    const branches = await repo.getAll();
    return branches.find((b) => b.id === organization.branch_id);
  }, [organization?.branch_id]);

  const {
    data: employeesData,
    mutate: mutateEmployees,
    isLoading: isEmployeesLoading,
  } = useLocalQuery(async () => {
    if (!canFetch) return [];
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return repo.getEmployeesByOrganizationLocalId(localId);
  }, [localId]);

  const {
    data: housesData,
    mutate: mutateHouses,
    isLoading: isHousesLoading,
  } = useLocalQuery(async () => {
    if (!canFetch) return [];
    const db = await getDb();
    const repo = createHousesRepository(db);
    return repo.getSummariesByOrganizationLocalId(localId);
  }, [localId]);

  return {
    organization,
    branch,
    employees: employeesData ?? [],
    houses: housesData ?? [],
    isLoading,
    isHousesLoading,
    isEmployeesLoading,
    error: organizationError,
    mutateOrganization,
    mutateHouses,
    mutateEmployees,
  };
};
