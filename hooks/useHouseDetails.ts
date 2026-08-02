import { useMemo } from 'react';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import {
  getBranchesRepository,
  getAddressTypesRepository,
} from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useHouseDetails(localId: string) {
  const canFetch = Boolean(localId);

  const {
    data: house,
    error,
    isLoading,
    mutate,
  } = useLocalQuery(async () => {
    if (!canFetch) return undefined;
    const db = await getDb();
    const repo = createHousesRepository(db);
    return (await repo.getDetailByLocalId(localId)) ?? undefined;
  }, [localId]);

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
    // organization_id here is house_tariff's server id (a read-only lookup
    // reference), not the house's own local_id — keep this as a server-id lookup.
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
