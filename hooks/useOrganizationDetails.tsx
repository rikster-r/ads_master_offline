import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { getBranchesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export const useOrganizationDetails = (id: string) => {
  const organizationId = id ? parseInt(id, 10) : NaN;
  const canFetch = Boolean(id) && !Number.isNaN(organizationId);

  const {
    data: organization,
    error: organizationError,
    isLoading,
    mutate: mutateOrganization,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return (await repo.getDetailByServerId(organizationId)) ?? undefined;
  }, [id]);

  const { data: branch } = useLocalQuery(async () => {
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
    return repo.getEmployeesByOrganizationServerId(organizationId);
  }, [id]);

  const {
    data: housesData,
    mutate: mutateHouses,
    isLoading: isHousesLoading,
  } = useLocalQuery(async () => {
    if (!canFetch) return [];
    const db = await getDb();
    const repo = createHousesRepository(db);
    return repo.getSummariesByOrganizationServerId(organizationId);
  }, [id]);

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
