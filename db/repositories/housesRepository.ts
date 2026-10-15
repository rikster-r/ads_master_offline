import type { SqlExecutor } from './types';
import { cleanupStaleFiles } from '@/sync/fileCache';
import {
  mapHouseListRow,
  mapHouseSummaryRow,
  mapHouseDetailRow,
  houseDetailToRow,
  isOpenEndedTariffTo,
  type HouseListRow,
  type HouseDetailRow,
  type HouseTariffRow,
  type ExceptServiceTimeRow,
  type HouseFileRow,
} from './houseMappers';

const LIST_SELECT = `
  SELECT houses.*, organizations.server_id AS organization_server_id, house_tariffs.date_maintenance_to AS date_maintenance_to, house_tariffs.open_ended AS tariff_open_ended
  FROM houses
  LEFT JOIN organizations ON organizations.local_id = houses.organization_local_id
  LEFT JOIN house_tariffs ON house_tariffs.house_local_id = houses.local_id
`;

// Transaction-agnostic by design — the future local-delete path
// (queueOperation) calls this from inside its own already-open transaction,
// and expo-sqlite doesn't support nested transactions, so this function must
// never open one itself. It's the caller's responsibility to wrap this in a
// transaction when one isn't already open (removeByServerId below does so).
//
// Only collects stale local_paths via cheap SQL and returns them — it must
// never touch the filesystem itself, since it can run inside the
// offline-write-queue's transaction (queueOperation.ts), which needs to stay
// fast and crash-safe. Disk cleanup is the caller's job via the returned list.
export async function removeHouseCascade(db: SqlExecutor, houseLocalId: string): Promise<string[]> {
  const files = await db.getAllAsync<{ local_path: string | null }>(
    'SELECT local_path FROM house_files WHERE house_local_id = ?;',
    [houseLocalId],
  );
  const stalePaths = files.map((f) => f.local_path).filter((p): p is string => !!p);

  await db.runAsync('DELETE FROM house_files WHERE house_local_id = ?;', [houseLocalId]);
  await db.runAsync('DELETE FROM except_service_times WHERE house_local_id = ?;', [houseLocalId]);
  await db.runAsync('DELETE FROM house_tariffs WHERE house_local_id = ?;', [houseLocalId]);
  await db.runAsync('DELETE FROM houses WHERE local_id = ?;', [houseLocalId]);

  return stalePaths;
}

export interface HousesRepository {
  getAllSummaries(): Promise<(House & { local_id: string; date_maintenance_to: string | null })[]>;
  // Sync-internal helper (Pull's dirty-overwrite protection, see
  // pullSync.ts's pullHouses) — deliberately NOT routed through
  // mapHouseListRow like getAllSummaries, since `dirty` is sync bookkeeping
  // that must not leak into the app-facing House type.
  getDirtyFlagsByServerId(): Promise<{ server_id: number; dirty: number }[]>;
  // Synced, non-dirty houses whose tariff's open_ended flag is still unknown
  // (see db/migrations/003_tariff_open_ended.ts) — sync/pullSync.ts's
  // backfillUnknownTariffKinds refetches these.
  getServerIdsWithUnknownTariffKind(): Promise<number[]>;
  getDetailByServerId(
    serverId: number,
  ): Promise<(HouseDetailed & { local_id: string; organization_local_id: string | null }) | null>;
  getDetailByLocalId(
    localId: string,
  ): Promise<(HouseDetailed & { local_id: string; organization_local_id: string | null }) | null>;
  getSummariesByOrganizationServerId(
    organizationServerId: number,
  ): Promise<(House & { date_maintenance_to: string | null })[]>;
  getSummariesByOrganizationLocalId(
    organizationLocalId: string,
  ): Promise<(House & { local_id: string; date_maintenance_to: string | null })[]>;
  upsertFromServer(house: HouseDetailed): Promise<string[]>; // returns stale local_paths to clean up (see sync/fileCache.ts's cleanupStaleFiles)
  removeByServerId(serverId: number): Promise<void>;
  setFileLocalPath(fileServerId: number, localPath: string): Promise<void>;
}

// Shared by getDetailByServerId/getDetailByLocalId — both resolve a
// HouseDetailRow by different WHERE clauses, then assemble the rest of a
// HouseDetailed (tariff/except-times/files) identically from there.
async function fetchHouseDetailFromRow(db: SqlExecutor, row: HouseDetailRow) {
  const localId = row.local_id;

  const tariffRow = (await db.getFirstAsync<HouseTariffRow>(
    `
      SELECT house_tariffs.*, organizations.server_id AS organization_server_id
      FROM house_tariffs
      LEFT JOIN organizations ON organizations.local_id = house_tariffs.organization_local_id
      WHERE house_tariffs.house_local_id = ?;
    `,
    [localId],
  )) ?? {
    server_id: null,
    branch_id: null,
    organization_server_id: null,
    date_maintenance_from: null,
    date_maintenance_to: null,
    rate: 0,
    sum_rate: null,
  };

  const exceptTimes = await db.getAllAsync<ExceptServiceTimeRow>(
    'SELECT server_id, day, time_from, time_to FROM except_service_times WHERE house_local_id = ?;',
    [localId],
  );

  const files = await db.getAllAsync<HouseFileRow>(
    'SELECT server_id, name, format, mime_type, size, url, local_path FROM house_files WHERE house_local_id = ?;',
    [localId],
  );

  return mapHouseDetailRow(row, tariffRow, exceptTimes, files);
}

export function createHousesRepository(db: SqlExecutor): HousesRepository {
  return {
    async getAllSummaries() {
      const rows = await db.getAllAsync<HouseListRow>(`${LIST_SELECT};`, []);
      return rows.map(mapHouseSummaryRow);
    },

    async getDirtyFlagsByServerId() {
      return db.getAllAsync<{ server_id: number; dirty: number }>(
        'SELECT server_id, dirty FROM houses WHERE server_id IS NOT NULL;',
        [],
      );
    },

    async getServerIdsWithUnknownTariffKind() {
      const rows = await db.getAllAsync<{ server_id: number }>(
        `SELECT houses.server_id FROM houses
         LEFT JOIN house_tariffs ON house_tariffs.house_local_id = houses.local_id
         WHERE houses.server_id IS NOT NULL AND houses.dirty = 0 AND house_tariffs.open_ended IS NULL;`,
        [],
      );
      return rows.map((r) => r.server_id);
    },

    async getSummariesByOrganizationServerId(organizationServerId: number) {
      const rows = await db.getAllAsync<HouseListRow>(
        `${LIST_SELECT} WHERE organizations.server_id = ?;`,
        [organizationServerId],
      );
      return rows.map(mapHouseSummaryRow);
    },

    async getDetailByServerId(serverId: number) {
      const row = await db.getFirstAsync<HouseDetailRow>(
        `${LIST_SELECT} WHERE houses.server_id = ?;`,
        [serverId],
      );
      if (!row) return null;
      return fetchHouseDetailFromRow(db, row);
    },

    async getDetailByLocalId(localId: string) {
      const row = await db.getFirstAsync<HouseDetailRow>(
        `${LIST_SELECT} WHERE houses.local_id = ?;`,
        [localId],
      );
      if (!row) return null;
      return fetchHouseDetailFromRow(db, row);
    },

    async getSummariesByOrganizationLocalId(organizationLocalId: string) {
      const rows = await db.getAllAsync<HouseListRow>(
        `${LIST_SELECT} WHERE houses.organization_local_id = ?;`,
        [organizationLocalId],
      );
      return rows.map(mapHouseSummaryRow);
    },

    async upsertFromServer(house: HouseDetailed) {
      const existingRow = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM houses WHERE server_id = ?;',
        [house.id],
      );
      const localId = existingRow?.local_id ?? `srv:${house.id}`;

      const organizationRow = house.organization_id
        ? await db.getFirstAsync<{ local_id: string }>(
            'SELECT local_id FROM organizations WHERE server_id = ?;',
            [house.organization_id],
          )
        : null;
      const organizationLocalId = organizationRow?.local_id ?? null;

      const row = houseDetailToRow(house, organizationLocalId, localId);
      const houseColumns = Object.keys(row);

      const stalePaths: string[] = [];

      await db.withTransactionAsync(async () => {
        // Read inside the transaction — setFileLocalPath (sync/fileCache.ts's
        // ensureFileCached) is a bare, untransacted UPDATE that can land at
        // any time, independent of sync cycles (e.g. a user opening a photo
        // viewer). Reading this "before" snapshot outside the transaction
        // would open a TOCTOU window: a concurrent setFileLocalPath landing
        // between the read and this transaction's DELETE/INSERT could leave
        // a freshly-cached file's local_path silently overwritten, or — in
        // the changed-URL case — never reported as stale, permanently
        // orphaning it on disk. Reading here, on the same shared connection,
        // closes that window.
        const existingFiles = await db.getAllAsync<{ server_id: number; url: string; local_path: string | null }>(
          'SELECT server_id, url, local_path FROM house_files WHERE house_local_id = ?;',
          [localId],
        );
        const existingByServerId = new Map(existingFiles.map((f) => [f.server_id, f]));
        const incomingIds = new Set((house.files ?? []).map((f) => f.id));

        for (const existing of existingFiles) {
          if (!incomingIds.has(existing.server_id) && existing.local_path) {
            stalePaths.push(existing.local_path);
          }
        }

        await db.runAsync(
          `INSERT OR REPLACE INTO houses (${houseColumns.join(', ')}) VALUES (${houseColumns.map(() => '?').join(', ')});`,
          houseColumns.map((c) => row[c]),
        );

        await db.runAsync(
          'INSERT OR REPLACE INTO house_tariffs (house_local_id, server_id, branch_id, organization_local_id, date_maintenance_from, date_maintenance_to, rate, sum_rate, open_ended) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
          [
            localId,
            house.house_tariff?.id ?? null,
            // house.house_tariff.branch_id — string по API-контракту (global.d.ts),
            // а колонка branch_id в house_tariffs — INTEGER, поэтому парсим.
            house.house_tariff?.branch_id ? parseInt(house.house_tariff.branch_id, 10) : null,
            organizationLocalId,
            house.house_tariff?.date_maintenance_from ?? null,
            house.house_tariff?.date_maintenance_to ?? null,
            house.house_tariff?.rate ? 1 : 0,
            house.house_tariff?.sum_rate ?? null,
            isOpenEndedTariffTo(house.house_tariff?.date_maintenance_to) ? 1 : 0,
          ],
        );

        await db.runAsync(
          'DELETE FROM except_service_times WHERE house_local_id = ?;',
          [localId],
        );
        for (const time of house.execpt_service_times ?? []) {
          await db.runAsync(
            'INSERT INTO except_service_times (house_local_id, server_id, day, time_from, time_to) VALUES (?, ?, ?, ?, ?);',
            [localId, time.id ?? null, time.day, time.time_from, time.time_to],
          );
        }

        // Diff-aware: delete only files genuinely gone from the server list,
        // and for files present in both, carry local_path forward only if the
        // url is unchanged (a changed url means the underlying file content
        // may have changed, so the old cached copy — if any — is stale too).
        await db.runAsync(
          'DELETE FROM house_files WHERE house_local_id = ?;',
          [localId],
        );
        for (const file of house.files ?? []) {
          const existing = existingByServerId.get(file.id);
          const preservedLocalPath =
            existing && existing.url === file.file ? existing.local_path : null;
          if (existing && existing.url !== file.file && existing.local_path) {
            stalePaths.push(existing.local_path);
          }
          await db.runAsync(
            'INSERT OR REPLACE INTO house_files (server_id, house_local_id, name, format, mime_type, size, url, local_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?);',
            [file.id, localId, file.name, file.format, file.mime_type, file.size, file.file, preservedLocalPath],
          );
        }
      });

      return stalePaths;
    },

    async removeByServerId(serverId: number) {
      const row = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM houses WHERE server_id = ?;',
        [serverId],
      );
      if (!row) return;
      let stalePaths: string[] = [];
      await db.withTransactionAsync(async () => {
        stalePaths = await removeHouseCascade(db, row.local_id);
      });
      await cleanupStaleFiles(stalePaths);
    },

    async setFileLocalPath(fileServerId: number, localPath: string) {
      await db.runAsync('UPDATE house_files SET local_path = ? WHERE server_id = ?;', [
        localPath,
        fileServerId,
      ]);
    },
  };
}
