import { Alert } from 'react-native';
import type { SqlExecutor, EntityRef, LookupRepository } from '@/db/repositories/types';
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
import {
  getBranchesRepository,
  getSchedulesRepository,
  getAddressTypesRepository,
  getResourceOrganizationsRepository,
} from '@/db/repositories/lookupRepositories';
import { getDb } from '@/db/client';
import { apiGetJson } from './httpClient';
import { cleanupStaleFiles } from './fileCache';
import { mapWithConcurrency, createMutex } from './concurrency';

// See sync/initialDownload.ts's FETCH_CONCURRENCY comment — same reasoning:
// network round-trips dominate here, DB writes stay serialized via createMutex.
const FETCH_CONCURRENCY = 4;

// Every pull walks the whole house list (~10k houses), so the page size sets
// how many requests that takes: 20 at 500 rather than 100 at 100. Should the
// server cap per_page lower, meta.last_page reflects the cap and the loop
// still covers every page.
const HOUSES_PAGE_SIZE = 500;

interface PaginatedHouses {
  data: House[];
  meta: { current_page: number; last_page: number };
}

export async function fetchAllHouseSummaries(
  fetchJson: <T>(path: string) => Promise<T>,
): Promise<House[]> {
  const pagePath = (page: number) => `/houses?per_page=${HOUSES_PAGE_SIZE}&page=${page}`;
  const first = await fetchJson<PaginatedHouses>(pagePath(1));
  const results = [...first.data];
  for (let page = 2; page <= first.meta.last_page; page++) {
    const next = await fetchJson<PaginatedHouses>(pagePath(page));
    results.push(...next.data);
  }
  return results;
}

// Every entity mentioned in ANY 'pending' operation's affected_entities,
// keyed "type:localId" — not just each op's primary entity. A house can be a
// secondary affected entity (a composite op elsewhere in the codebase) and
// still needs protecting from Pull's "missing from list = deleted" rule
// (used by a LATER task for organizations/employees — houses deliberately do
// NOT use this to gate their own deletion; see the note above).
export async function getPendingEntityRefKeys(db: SqlExecutor): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ affected_entities: string }>(
    `SELECT affected_entities FROM pending_operations WHERE status = 'pending';`,
    [],
  );
  const keys = new Set<string>();
  for (const row of rows) {
    const refs = JSON.parse(row.affected_entities) as EntityRef[];
    for (const ref of refs) keys.add(`${ref.type}:${ref.localId}`);
  }
  return keys;
}

// Server ids of entities deleted locally whose DELETE hasn't reached the
// server yet. Pull must not re-download them as "new" — they'd reappear in
// the lists until the DELETE goes out. The id comes from entity_server_ids
// (the entity's own row is already gone, see sync/queueOperation.ts).
export async function getPendingDeleteServerIds(
  db: SqlExecutor,
  entityType: EntityRef['type'],
): Promise<Set<number>> {
  const rows = await db.getAllAsync<{ server_id: number }>(
    `SELECT ids.server_id FROM pending_operations ops
     JOIN entity_server_ids ids
       ON ids.entity_type = ops.primary_entity_type AND ids.local_id = ops.primary_entity_local_id
     WHERE ops.method = 'DELETE' AND ops.status = 'pending' AND ops.primary_entity_type = ?;`,
    [entityType],
  );
  return new Set(rows.map((r) => r.server_id));
}

export async function pullHouses(deps: {
  fetchJson: <T>(path: string) => Promise<T>;
  housesRepo: HousesRepository;
  db: SqlExecutor;
}): Promise<void> {
  const [summaries, localHouses, dirtyFlags, pendingDeletes] = await Promise.all([
    fetchAllHouseSummaries(deps.fetchJson),
    deps.housesRepo.getAllSummaries(),
    deps.housesRepo.getDirtyFlagsByServerId(),
    getPendingDeleteServerIds(deps.db, 'house'),
  ]);

  const localByServerId = new Map(
    localHouses.filter((h) => h.id != null).map((h) => [h.id, h]),
  );
  const dirtyByServerId = new Map(dirtyFlags.map((d) => [d.server_id, d.dirty]));

  const changed = summaries.filter((summary) => {
    if (pendingDeletes.has(summary.id)) return false; // deleted locally, DELETE not sent yet
    const local = localByServerId.get(summary.id);
    if (!local) return true; // new house — always fetch
    if (dirtyByServerId.get(summary.id) === 1) return false; // unsynced local edit — protected
    return local.updated_at !== summary.updated_at;
  });

  const stalePaths: string[] = [];
  try {
    const writeLock = createMutex();
    await mapWithConcurrency(changed, FETCH_CONCURRENCY, async (summary) => {
      const detail = await deps.fetchJson<HouseDetailed>(`/houses/${summary.id}`);
      const stale = await writeLock(() => deps.housesRepo.upsertFromServer(detail));
      stalePaths.push(...stale);
    });
  } finally {
    // Flush whatever was accumulated even if a later iteration throws —
    // each upsertFromServer call already committed its own house update, so
    // an uncleaned stale path here would be permanently orphaned (no future
    // Pull will revisit an already-synced house to retry the cleanup).
    await cleanupStaleFiles(stalePaths);
  }

  const serverIds = new Set(summaries.map((s) => s.id));
  for (const local of localHouses) {
    if (local.id != null && !serverIds.has(local.id)) {
      await deps.housesRepo.removeByServerId(local.id);
      const ops = await deps.db.getAllAsync<{ id: number; affected_entities: string }>(
        `SELECT id, affected_entities FROM pending_operations WHERE status = 'pending';`,
        [],
      );
      for (const op of ops) {
        const refs = JSON.parse(op.affected_entities) as EntityRef[];
        if (refs.some((r) => r.type === 'house' && r.localId === local.local_id)) {
          await deps.db.runAsync(`DELETE FROM pending_operations WHERE id = ?;`, [op.id]);
        }
      }
    }
  }
}

// Refetches one batch of houses whose tariff open_ended flag is still unknown
// (stored before db/migrations/003_tariff_open_ended.ts) so the flag gets
// filled in. Deliberately NOT part of pullHouses: right after the upgrade
// that's every house (~10k detail requests), and inside Pull it would hold
// back the push of the user's own edits until all of them succeeded. Run in
// batches after Push instead (see sync/syncCycle.ts); a failed house is just
// left for a later batch rather than failing the cycle.
export async function backfillUnknownTariffKinds(
  deps: {
    fetchJson: <T>(path: string) => Promise<T>;
    housesRepo: HousesRepository;
    db: SqlExecutor;
  },
  batchSize: number,
): Promise<{ attempted: number; upserted: number; hasMore: boolean }> {
  const ids = await deps.housesRepo.getServerIdsWithUnknownTariffKind();
  const batch = ids.slice(0, batchSize);
  let upserted = 0;
  let failed = 0;

  const stalePaths: string[] = [];
  try {
    const writeLock = createMutex();
    await mapWithConcurrency(batch, FETCH_CONCURRENCY, async (serverId) => {
      let detail: HouseDetailed;
      try {
        detail = await deps.fetchJson<HouseDetailed>(`/houses/${serverId}`);
      } catch {
        failed++;
        return;
      }
      await writeLock(async () => {
        // Re-checked under the write lock: the user may have edited this
        // house (dirty=1) while its detail was being fetched.
        const row = await deps.db.getFirstAsync<{ dirty: number }>(
          'SELECT dirty FROM houses WHERE server_id = ?;',
          [serverId],
        );
        if (!row || row.dirty === 1) return;
        stalePaths.push(...(await deps.housesRepo.upsertFromServer(detail)));
        upserted++;
      });
    });
  } finally {
    await cleanupStaleFiles(stalePaths);
  }

  if (failed > 0) {
    console.warn(`Tariff backfill: ${failed} of ${batch.length} house fetches failed`);
  }
  return { attempted: batch.length, upserted, hasMore: ids.length > batch.length };
}

// Organizations and employees carry no server updated_at anywhere in the
// API, so there's no way to tell whether the server's version actually
// changed since the last pull. Given that, any entity referenced by a
// pending operation is left completely untouched by Pull — no upsert, no
// employee replace, no delete — local always wins unconditionally while a
// pending op exists for it. This is the opposite of pullHouses above, where
// updated_at lets Pull compare versions and houses are always removed when
// missing from the server list regardless of pending ops.
//
// Refetching every organization costs two requests each, so it's only done
// with refreshExisting (a full pull, see pullSync below). Otherwise only
// organizations new to this device are fetched — houses pulled right after
// may already reference them — and removals still apply, both from the one
// list request.
export async function pullOrganizationsAndEmployees(
  deps: {
    fetchJson: <T>(path: string) => Promise<T>;
    organizationsRepo: OrganizationsRepository;
    db: SqlExecutor;
  },
  { refreshExisting }: { refreshExisting: boolean } = { refreshExisting: true },
): Promise<void> {
  const [summaries, localOrgs, pendingKeys, pendingOrgDeletes, pendingEmployeeDeletes] =
    await Promise.all([
      deps.fetchJson<Organization[]>('/organizations'),
      deps.organizationsRepo.getAllSummaries(),
      getPendingEntityRefKeys(deps.db),
      getPendingDeleteServerIds(deps.db, 'organization'),
      getPendingDeleteServerIds(deps.db, 'employee'),
    ]);

  const serverIds = new Set(summaries.map((s) => s.id));

  // pendingKeys alone is not a complete "has an unsynced local edit" check:
  // a composite op (see EditOrganization.tsx) writes dirty=1 to this
  // organization's row synchronously, inside queueOperation's transaction,
  // the moment it's queued — well before it's ever sent. If that op is
  // later dropped WHOLESALE (its house ref conflicts in resolveConflicts,
  // or the house it references is deleted server-side in pullHouses), the
  // pending_operations row — and with it the organization ref that used to
  // show up in pendingKeys — is gone too, even though the edit was NEVER
  // sent to the server. dirty is the more fundamental signal (pushQueue.ts
  // treats it the same way for houses) and must be checked on its own so
  // this orphaned edit isn't silently overwritten by stale server data on
  // the very next Pull cycle. Filtered up front (no network needed) so
  // "local always wins" orgs never even get fetched below.
  const toSync = summaries
    .map((summary) => ({ summary, local: localOrgs.find((o) => o.id === summary.id) }))
    .filter(
      ({ summary, local }) =>
        !pendingOrgDeletes.has(summary.id) &&
        (refreshExisting || !local) &&
        !(local && (pendingKeys.has(`organization:${local.local_id}`) || local.dirty === 1)),
    );

  const writeLock = createMutex();
  await mapWithConcurrency(toSync, FETCH_CONCURRENCY, async ({ summary, local }) => {
    const [detail, employees] = await Promise.all([
      deps.fetchJson<OrganizationDetailed>(`/organizations/${summary.id}`),
      deps.fetchJson<Employee[]>(`/organizations/${summary.id}/employees`),
    ]);

    // pendingKeys is keyed by LOCAL id, but the server employee list only has
    // server ids — there's no way to filter the server list directly. Instead
    // resolve the LOCAL employees already under this org (typed with
    // local_id, unlike a server-id-keyed lookup) and keep only the ones a
    // pending op actually references OR that are themselves dirty=1 — same
    // orphaned-composite-op reasoning as the organization filter above applies
    // per-employee (an employee ref can be dropped from the same op).
    const employeeDirtyFlags = local
      ? await deps.organizationsRepo.getEmployeeDirtyFlagsByOrganizationLocalId(local.local_id)
      : [];
    const protectedLocalIds = new Set(
      employeeDirtyFlags
        .filter((e) => pendingKeys.has(`employee:${e.local_id}`) || e.dirty === 1)
        .map((e) => e.local_id),
    );

    await writeLock(async () => {
      await deps.organizationsRepo.upsertOrganizationFromServer(detail);
      await deps.organizationsRepo.replaceEmployeesForOrganizationPreservingPending(
        summary.id,
        employees.filter((e) => !pendingEmployeeDeletes.has(e.id)),
        protectedLocalIds,
      );
    });
  });

  for (const local of localOrgs) {
    if (
      local.id != null &&
      !serverIds.has(local.id) &&
      !pendingKeys.has(`organization:${local.local_id}`)
    ) {
      await deps.organizationsRepo.removeByServerId(local.id);
    }
  }
}

// By the time this runs, pullHouses (above) has already refreshed any
// externally-changed house's local server_updated_at (exposed here via
// getAllSummaries()) to match the server -- so "did this house change since
// a pending op was queued" is answered purely by comparing the op's stored
// EntityRef.baseUpdatedAt against that current local value, no extra network
// call needed. getAllSummaries() is a single cheap query (unlike
// getDetailByLocalId, which joins in tariffs/except-times/files per call)
// and already carries updated_at/full_address/city -- everything this
// function needs -- so it's fetched once up front and looked up in-memory,
// the same pattern pullHouses uses above. A composite op (house +
// organization refs, say) is dropped in full on a house conflict -- it's one
// HTTP request, it can't be partially sent. Refs with no baseUpdatedAt
// (creates, or non-house refs) have nothing to compare and are left alone.
export async function resolveConflicts(deps: {
  db: SqlExecutor;
  housesRepo: HousesRepository;
  onConflict: (message: string) => void;
}): Promise<void> {
  const [houseSummaries, ops] = await Promise.all([
    deps.housesRepo.getAllSummaries(),
    deps.db.getAllAsync<{ id: number; affected_entities: string }>(
      `SELECT id, affected_entities FROM pending_operations WHERE status = 'pending';`,
      [],
    ),
  ]);
  const houseByLocalId = new Map(houseSummaries.map((h) => [h.local_id, h]));

  for (const op of ops) {
    const refs = JSON.parse(op.affected_entities) as EntityRef[];
    const houseRefs = refs.filter((r) => r.type === 'house' && r.baseUpdatedAt);
    if (houseRefs.length === 0) continue;

    for (const ref of houseRefs) {
      const house = houseByLocalId.get(ref.localId);
      if (house && house.updated_at !== ref.baseUpdatedAt) {
        await deps.db.runAsync(`DELETE FROM pending_operations WHERE id = ?;`, [op.id]);
        deps.onConflict(
          `Изменения по дому ${house.full_address ?? house.city} перезаписаны данными из СРМ`,
        );
        break; // whole op dropped, no need to check its other refs
      }
    }
  }
}

export interface PullSyncDeps {
  fetchJson: <T>(path: string) => Promise<T>;
  db: SqlExecutor;
  housesRepo: HousesRepository;
  organizationsRepo: OrganizationsRepository;
  lookupRepositories: {
    branches: LookupRepository<Branch>;
    schedules: LookupRepository<Schedule>;
    addressTypes: LookupRepository<AddressType>;
    resourceOrganizations: LookupRepository<ResourceOrganization>;
  };
  syncMetaRepository: SyncMetaRepository;
  onConflict: (message: string) => void;
}

// A full pull also refreshes the lookups and refetches every organization —
// data that rarely changes and, for organizations, can't be checked for
// changes — so sync/syncCycle.ts runs one far less often than a light pull.
export async function pullSync(
  deps: PullSyncDeps,
  { full }: { full: boolean } = { full: true },
): Promise<void> {
  if (full) {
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
  }

  await pullOrganizationsAndEmployees(deps, { refreshExisting: full });
  await pullHouses(deps);
  await resolveConflicts(deps);

  const completedAt = new Date().toISOString();
  await deps.syncMetaRepository.set(LAST_PULL_COMPLETED_KEY, completedAt);
  if (full) await deps.syncMetaRepository.set(LAST_FULL_PULL_COMPLETED_KEY, completedAt);
}

export async function createPullSyncDeps(token: string): Promise<PullSyncDeps> {
  const db = await getDb();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;

  return {
    fetchJson: (path) => apiGetJson(`${apiUrl}${path}`, token),
    db,
    housesRepo: createHousesRepository(db),
    organizationsRepo: createOrganizationsRepository(db),
    lookupRepositories: {
      branches: await getBranchesRepository(),
      schedules: await getSchedulesRepository(),
      addressTypes: await getAddressTypesRepository(),
      resourceOrganizations: await getResourceOrganizationsRepository(),
    },
    syncMetaRepository: createSyncMetaRepository(db),
    onConflict: (message) => Alert.alert('Внимание', message),
  };
}
