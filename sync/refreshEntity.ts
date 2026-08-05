import { getDb } from '@/db/client';
import { createHousesRepository, type HousesRepository } from '@/db/repositories/housesRepository';
import {
  createOrganizationsRepository,
  type OrganizationsRepository,
} from '@/db/repositories/organizationsRepository';
import { apiGetJson } from './httpClient';
import { cleanupStaleFiles } from './fileCache';

interface FetchDeps {
  fetchJson: <T>(path: string) => Promise<T>;
}

interface HousesDeps extends FetchDeps {
  housesRepo: HousesRepository;
}

interface OrganizationsDeps extends FetchDeps {
  organizationsRepo: OrganizationsRepository;
}

interface PaginatedHouses {
  data: House[];
  meta: { current_page: number; last_page: number };
}

export async function refreshHouseFromServer(deps: HousesDeps, serverId: number): Promise<void> {
  const detail = await deps.fetchJson<HouseDetailed>(`/houses/${serverId}`);
  const stalePaths = await deps.housesRepo.upsertFromServer(detail);
  await cleanupStaleFiles(stalePaths);
}

export async function refreshAllHousesFromServer(deps: HousesDeps): Promise<void> {
  const first = await deps.fetchJson<PaginatedHouses>('/houses?per_page=100&page=1');
  const summaries = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next = await deps.fetchJson<PaginatedHouses>(`/houses?per_page=100&page=${page}`);
    summaries.push(...next.data);
  }
  for (const summary of summaries) {
    await refreshHouseFromServer(deps, summary.id);
  }
}

export async function refreshOrganizationFromServer(
  deps: OrganizationsDeps,
  serverId: number,
): Promise<void> {
  const detail = await deps.fetchJson<OrganizationDetailed>(`/organizations/${serverId}`);
  await deps.organizationsRepo.upsertOrganizationFromServer(detail);
  const employees = await deps.fetchJson<Employee[]>(`/organizations/${serverId}/employees`);
  await deps.organizationsRepo.replaceEmployeesForOrganization(serverId, employees);
}

export async function refreshAllOrganizationsFromServer(deps: OrganizationsDeps): Promise<void> {
  const summaries = await deps.fetchJson<Organization[]>('/organizations');
  for (const summary of summaries) {
    await refreshOrganizationFromServer(deps, summary.id);
  }
}

export async function removeHouseLocally(serverId: number): Promise<void> {
  const db = await getDb();
  await createHousesRepository(db).removeByServerId(serverId);
}

export async function removeEmployeeLocally(employeeServerId: number): Promise<void> {
  const db = await getDb();
  await createOrganizationsRepository(db).removeEmployeeByServerId(employeeServerId);
}

export async function removeOrganizationLocally(serverId: number): Promise<void> {
  const db = await getDb();
  await createOrganizationsRepository(db).removeByServerId(serverId);
}

// Собирает реальные зависимости (SQLite + сеть) для вызова из компонентов.
export async function createLiveRefreshDeps(
  token: string,
): Promise<HousesDeps & OrganizationsDeps> {
  const db = await getDb();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;
  const fetchJson = <T>(path: string) => apiGetJson<T>(`${apiUrl}${path}`, token);

  return {
    fetchJson,
    housesRepo: createHousesRepository(db),
    organizationsRepo: createOrganizationsRepository(db),
  };
}
