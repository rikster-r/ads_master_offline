import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import {
  getBranchesRepository,
  getAddressTypesRepository,
} from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useHouseDetails(id: string) {
  const houseId = id ? parseInt(id, 10) : NaN;
  const canFetch = Boolean(id) && !Number.isNaN(houseId);

  const {
    data: house,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createHousesRepository(db);
    return (await repo.getDetailByServerId(houseId)) ?? undefined;
  }, [id]);

  const { data: branch } = useLocalQuery(async () => {
    const branchId = house?.house_tariff?.branch_id;
    if (!branchId) return undefined;
    const parsedBranchId = parseInt(branchId, 10);
    if (Number.isNaN(parsedBranchId)) return undefined;
    const repo = await getBranchesRepository();
    const branches = await repo.getAll();
    return branches.find((b) => b.id === parsedBranchId);
  }, [house?.house_tariff?.branch_id]);

  const { data: organization } = useLocalQuery(async () => {
    const organizationId = house?.house_tariff?.organization_id;
    if (!organizationId) return undefined;
    const parsedOrganizationId = parseInt(organizationId, 10);
    if (Number.isNaN(parsedOrganizationId)) return undefined;
    const db = await getDb();
    const repo = createOrganizationsRepository(db);
    return (await repo.getDetailByServerId(parsedOrganizationId)) ?? undefined;
  }, [house?.house_tariff?.organization_id]);

  const { data: foundAddressType } = useLocalQuery(async () => {
    const addressTypeId = house?.address_type_id;
    if (!addressTypeId) return undefined;
    const repo = await getAddressTypesRepository();
    const types = await repo.getAll();
    return types.find((t) => t.id === addressTypeId);
  }, [house?.address_type_id]);

  const addressType = useMemo(() => foundAddressType ?? null, [foundAddressType]);

  return {
    house,
    branch,
    organization,
    addressType,
    error,
    isLoading,
    mutate,
  };
}
