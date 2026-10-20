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
  LAST_PULL_COMPLETED_KEY,
  LAST_FULL_PULL_COMPLETED_KEY,
  type SyncMetaRepository,
} from '@/db/repositories/syncMetaRepository';
import { apiGetJson } from './httpClient';
import { mapWithConcurrency, createMutex } from './concurrency';
import { fetchAllHouseSummaries } from './pullSync';

// Network round-trips (not local DB writes) dominate download time, so detail
// fetches run with this many in flight at once. DB writes stay serialized
// via createMutex regardless — expo-sqlite's withTransactionAsync is not
// safe to call concurrently on a single connection. Kept low: the server's
// rate limit (see sync/httpClient.ts) caps throughput anyway, so more in
// flight only makes the bursts against the server sharper.
const FETCH_CONCURRENCY = 4;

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

  // Everything a full pull fetches was just downloaded, so the sync cycles
  // that follow count from now instead of immediately pulling it all again.
  const completedAt = new Date().toISOString();
  await deps.syncMetaRepository.set(LAST_PULL_COMPLETED_KEY, completedAt);
  await deps.syncMetaRepository.set(LAST_FULL_PULL_COMPLETED_KEY, completedAt);
  await deps.syncMetaRepository.set(INITIAL_DOWNLOAD_COMPLETED_KEY, completedAt);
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
