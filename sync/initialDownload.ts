import { getDb } from '@/db/client';
import {
  getBranchesRepository,
  getSchedulesRepository,
  getAddressTypesRepository,
  getResourceOrganizationsRepository,
} from '@/db/repositories/lookupRepositories';
import type { LookupRepository } from '@/db/repositories/types';
import { createHousesRepository, type HousesRepository } from '@/db/repositories/housesRepository';
import {
  createOrganizationsRepository,
  type OrganizationsRepository,
} from '@/db/repositories/organizationsRepository';
import {
  createSyncMetaRepository,
  type SyncMetaRepository,
} from '@/db/repositories/syncMetaRepository';
import { apiGetJson } from './httpClient';
import { mapWithConcurrency, createMutex } from './concurrency';

// Network round-trips (not local DB writes) dominate download time, so detail
// fetches run with this many in flight at once. DB writes stay serialized
// via createMutex regardless — expo-sqlite's withTransactionAsync is not
// safe to call concurrently on a single connection.
const FETCH_CONCURRENCY = 8;

export interface DownloadProgress {
  stage: 'lookups' | 'organizations' | 'houses';
  completed: number;
  total: number;
}

export interface InitialDownloadDeps {
  fetchJson: <T>(path: string) => Promise<T>;
  lookupRepositories: {
    branches: LookupRepository<Branch>;
    schedules: LookupRepository<Schedule>;
    addressTypes: LookupRepository<AddressType>;
    resourceOrganizations: LookupRepository<ResourceOrganization>;
  };
  organizationsRepository: OrganizationsRepository;
  housesRepository: HousesRepository;
  syncMetaRepository: SyncMetaRepository;
}

const INITIAL_DOWNLOAD_COMPLETED_KEY = 'initial_download_completed_at';

interface PaginatedHouses {
  data: House[];
  meta: { current_page: number; last_page: number };
}

async function fetchAllHouseSummaries(
  fetchJson: InitialDownloadDeps['fetchJson'],
): Promise<House[]> {
  const first = await fetchJson<PaginatedHouses>('/houses?per_page=100&page=1');
  const results = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next = await fetchJson<PaginatedHouses>(`/houses?per_page=100&page=${page}`);
    results.push(...next.data);
  }
  return results;
}

export async function isInitialDownloadComplete(
  syncMetaRepository: SyncMetaRepository,
): Promise<boolean> {
  const value = await syncMetaRepository.get(INITIAL_DOWNLOAD_COMPLETED_KEY);
  return value !== null;
}

export async function runInitialDownload(
  deps: InitialDownloadDeps,
  onProgress: (progress: DownloadProgress) => void,
): Promise<void> {
  onProgress({ stage: 'lookups', completed: 0, total: 4 });
  const [branches, schedules, addressTypes, resourceOrganizations] = await Promise.all([
    deps.fetchJson<Branch[]>('/branches'),
    deps.fetchJson<Schedule[]>('/schedules'),
    deps.fetchJson<AddressType[]>('/address-types'),
    deps.fetchJson<ResourceOrganization[]>('/resource-organizations'),
  ]);
  await deps.lookupRepositories.branches.replaceAll(branches);
  await deps.lookupRepositories.schedules.replaceAll(schedules);
  await deps.lookupRepositories.addressTypes.replaceAll(addressTypes);
  await deps.lookupRepositories.resourceOrganizations.replaceAll(resourceOrganizations);
  onProgress({ stage: 'lookups', completed: 4, total: 4 });

  const organizationSummaries = await deps.fetchJson<Organization[]>('/organizations');
  onProgress({ stage: 'organizations', completed: 0, total: organizationSummaries.length });
  {
    const writeLock = createMutex();
    let completed = 0;
    await mapWithConcurrency(organizationSummaries, FETCH_CONCURRENCY, async (summary) => {
      const [detail, employees] = await Promise.all([
        deps.fetchJson<OrganizationDetailed>(`/organizations/${summary.id}`),
        deps.fetchJson<Employee[]>(`/organizations/${summary.id}/employees`),
      ]);
      await writeLock(async () => {
        await deps.organizationsRepository.upsertOrganizationFromServer(detail);
        await deps.organizationsRepository.replaceEmployeesForOrganization(summary.id, employees);
      });
      completed++;
      onProgress({
        stage: 'organizations',
        completed,
        total: organizationSummaries.length,
      });
    });
  }

  // A failed attempt (network drop, app killed) leaves the houses it already
  // stored in place, and at the server's rate limit (see sync/httpClient.ts)
  // ~10k detail fetches take over half an hour — so a retry skips houses
  // already stored at the server's current updated_at rather than starting
  // over. Nothing local can be dirty yet: edits need a completed download.
  const [houseSummaries, storedHouses] = await Promise.all([
    fetchAllHouseSummaries(deps.fetchJson),
    deps.housesRepository.getAllSummaries(),
  ]);
  const storedUpdatedAt = new Map(storedHouses.map((h) => [h.id, h.updated_at]));
  const housesToFetch = houseSummaries.filter(
    (summary) =>
      !storedUpdatedAt.has(summary.id) || storedUpdatedAt.get(summary.id) !== summary.updated_at,
  );
  const alreadyStored = houseSummaries.length - housesToFetch.length;
  onProgress({ stage: 'houses', completed: alreadyStored, total: houseSummaries.length });
  {
    const writeLock = createMutex();
    let completed = alreadyStored;
    await mapWithConcurrency(housesToFetch, FETCH_CONCURRENCY, async (summary) => {
      const detail = await deps.fetchJson<HouseDetailed>(`/houses/${summary.id}`);
      await writeLock(() => deps.housesRepository.upsertFromServer(detail));
      completed++;
      onProgress({ stage: 'houses', completed, total: houseSummaries.length });
    });
  }

  await deps.syncMetaRepository.set(INITIAL_DOWNLOAD_COMPLETED_KEY, new Date().toISOString());
}

export async function createInitialDownloadDeps(token: string): Promise<InitialDownloadDeps> {
  const db = await getDb();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;

  return {
    fetchJson: (path) => apiGetJson(`${apiUrl}${path}`, token),
    lookupRepositories: {
      branches: await getBranchesRepository(),
      schedules: await getSchedulesRepository(),
      addressTypes: await getAddressTypesRepository(),
      resourceOrganizations: await getResourceOrganizationsRepository(),
    },
    organizationsRepository: createOrganizationsRepository(db),
    housesRepository: createHousesRepository(db),
    syncMetaRepository: createSyncMetaRepository(db),
  };
}
