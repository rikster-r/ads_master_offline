import { getDb } from '../client';
import { createLookupRepository } from './lookupRepository';
import {
  branchesLookupConfig,
  schedulesLookupConfig,
  addressTypesLookupConfig,
  resourceOrganizationsLookupConfig,
} from './lookups';
import type { LookupRepository } from './types';

export async function getBranchesRepository(): Promise<LookupRepository<Branch>> {
  const db = await getDb();
  return createLookupRepository<Branch>(db, branchesLookupConfig);
}

export async function getSchedulesRepository(): Promise<LookupRepository<Schedule>> {
  const db = await getDb();
  return createLookupRepository<Schedule>(db, schedulesLookupConfig);
}

export async function getAddressTypesRepository(): Promise<LookupRepository<AddressType>> {
  const db = await getDb();
  return createLookupRepository<AddressType>(db, addressTypesLookupConfig);
}

export async function getResourceOrganizationsRepository(): Promise<
  LookupRepository<ResourceOrganization>
> {
  const db = await getDb();
  return createLookupRepository<ResourceOrganization>(
    db,
    resourceOrganizationsLookupConfig,
  );
}
