import type { SqlExecutor, EntityType, EntityRef } from '@/db/repositories/types';
import { resolveEntityServerId, getReferencedRefs, ENTITY_TABLE } from './entityRefs';
import { removeHouseCascade } from '@/db/repositories/housesRepository';
import {
  removeOrganizationCascade,
  createOrganizationsRepository,
} from '@/db/repositories/organizationsRepository';
import { cleanupStaleFiles } from './fileCache';
import { refreshCounts } from './syncStatus';

const DELETED_ENTITY_LABELS: Record<EntityType, string> = {
  house: 'Дом (запись удалена)',
  organization: 'Организация (запись удалена)',
  employee: 'Сотрудник (запись удалена)',
};

export interface FailedOperation {
  id: number;
  type: EntityType;
  method: 'POST' | 'PUT' | 'DELETE';
  localId: string;
  lastError: string | null;
  label: string;
  allReferencedResolved: boolean;
  parentOrganizationLocalId: string | null; // only meaningful for type: 'employee'
}

interface FailedOperationRow {
  id: number;
  method: 'POST' | 'PUT' | 'DELETE';
  primary_entity_type: EntityType;
  primary_entity_local_id: string;
  last_error: string | null;
  endpoint_template: string;
  body_json: string;
  affected_entities: string;
}

async function resolveLabel(
  db: SqlExecutor,
  type: EntityType,
  localId: string,
): Promise<{ label: string; parentOrganizationLocalId: string | null } | null> {
  if (type === 'house') {
    const row = await db.getFirstAsync<{
      full_address: string;
      city: string;
      street: string;
      number: string;
    }>('SELECT full_address, city, street, number FROM houses WHERE local_id = ?;', [localId]);
    if (!row) return null;
    const label = row.full_address || [row.city, row.street, row.number].filter(Boolean).join(', ');
    return { label, parentOrganizationLocalId: null };
  }
  if (type === 'organization') {
    const row = await db.getFirstAsync<{ name: string }>(
      'SELECT name FROM organizations WHERE local_id = ?;',
      [localId],
    );
    if (!row) return null;
    return { label: row.name, parentOrganizationLocalId: null };
  }
  const row = await db.getFirstAsync<{ full_name: string; organization_local_id: string }>(
    'SELECT full_name, organization_local_id FROM employees WHERE local_id = ?;',
    [localId],
  );
  if (!row) return null;
  return { label: row.full_name, parentOrganizationLocalId: row.organization_local_id };
}

export async function getFailedOperations(db: SqlExecutor): Promise<FailedOperation[]> {
  const rows = await db.getAllAsync<FailedOperationRow>(
    `SELECT id, method, primary_entity_type, primary_entity_local_id, last_error, endpoint_template, body_json, affected_entities
     FROM pending_operations WHERE status = 'failed';`,
    [],
  );

  const results: FailedOperation[] = [];

  for (const row of rows) {
    const resolved = await resolveLabel(db, row.primary_entity_type, row.primary_entity_local_id);
    if (!resolved && row.method !== 'DELETE') continue; // entity join found nothing — drop (stale sibling, defensive)

    // For a failed DELETE, the local row is normally already gone — it was
    // removed optimistically by applyLocally when the delete was queued,
    // before the server ever confirmed it. That's expected, not stale data,
    // so fall back to a generic label instead of dropping the row.
    const label = resolved ? resolved.label : DELETED_ENTITY_LABELS[row.primary_entity_type];
    const parentOrganizationLocalId = resolved ? resolved.parentOrganizationLocalId : null;

    const affected = JSON.parse(row.affected_entities) as EntityRef[];
    const refs = getReferencedRefs(row, affected, true);
    let allReferencedResolved = true;
    for (const ref of refs) {
      const serverId = await resolveEntityServerId(db, ref.type, ref.localId);
      if (serverId === null) {
        allReferencedResolved = false;
        break;
      }
    }

    results.push({
      id: row.id,
      type: row.primary_entity_type,
      method: row.method,
      localId: row.primary_entity_local_id,
      lastError: row.last_error,
      label,
      allReferencedResolved,
      parentOrganizationLocalId,
    });
  }

  return results;
}

interface DiscardOpRow {
  method: 'POST' | 'PUT' | 'DELETE';
  primary_entity_type: EntityType;
  primary_entity_local_id: string;
}

export async function discardFailedOperation(db: SqlExecutor, opId: number): Promise<void> {
  const op = await db.getFirstAsync<DiscardOpRow>(
    'SELECT method, primary_entity_type, primary_entity_local_id FROM pending_operations WHERE id = ?;',
    [opId],
  );
  if (!op) return; // already discarded/gone

  let stalePaths: string[] = [];

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM pending_operations WHERE id = ?;', [opId]);

    if (op.method === 'POST') {
      if (op.primary_entity_type === 'house') {
        stalePaths = await removeHouseCascade(db, op.primary_entity_local_id);
      } else if (op.primary_entity_type === 'organization') {
        await removeOrganizationCascade(db, op.primary_entity_local_id);
      } else {
        await createOrganizationsRepository(db).removeEmployeeByLocalId(op.primary_entity_local_id);
      }

      // Purge any other pending_operations row still referencing this
      // now-deleted entity — mirrors pullHouses's server-deleted-house
      // cleanup in sync/pullSync.ts. Scoped to 'pending' only, same as that
      // existing precedent (a lingering 'failed' sibling is harmless: it's
      // simply dropped by getFailedOperations's missing-entity fallback).
      const others = await db.getAllAsync<{ id: number; affected_entities: string }>(
        `SELECT id, affected_entities FROM pending_operations WHERE status = 'pending';`,
        [],
      );
      for (const other of others) {
        const refs = JSON.parse(other.affected_entities) as EntityRef[];
        if (
          refs.some(
            (r) => r.type === op.primary_entity_type && r.localId === op.primary_entity_local_id,
          )
        ) {
          await db.runAsync('DELETE FROM pending_operations WHERE id = ?;', [other.id]);
        }
      }
    } else if (op.primary_entity_type === 'house') {
      // §3a: revert the abandoned edit's data by forcing the next Pull to
      // treat this house as changed, regardless of whether updated_at
      // actually differs — the failed PUT never reached the server, so
      // server_updated_at was never touched and still matches, which would
      // otherwise make pullHouses skip it forever.
      await db.runAsync('UPDATE houses SET server_updated_at = NULL WHERE local_id = ?;', [
        op.primary_entity_local_id,
      ]);
    }

    const table = ENTITY_TABLE[op.primary_entity_type];
    const otherActive = await db.getFirstAsync<{ id: number }>(
      `SELECT id FROM pending_operations
       WHERE primary_entity_type = ? AND primary_entity_local_id = ? AND status IN ('pending', 'failed')
       LIMIT 1;`,
      [op.primary_entity_type, op.primary_entity_local_id],
    );
    if (!otherActive) {
      await db.runAsync(`UPDATE ${table} SET dirty = 0 WHERE local_id = ?;`, [
        op.primary_entity_local_id,
      ]);
    }
  });

  if (stalePaths.length > 0) await cleanupStaleFiles(stalePaths);
  await refreshCounts(db);
}
