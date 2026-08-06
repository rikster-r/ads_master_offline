import type { SqlExecutor, EntityType, EntityRef } from '@/db/repositories/types';
import { resolveEntityServerId, getReferencedRefs } from './entityRefs';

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
    if (!resolved) continue; // entity join found nothing — drop (stale sibling, defensive)

    const affected = JSON.parse(row.affected_entities) as EntityRef[];
    // Only entities OTHER than the primary count as "referenced" here: the
    // primary is what this op is pushing (its own sync state isn't a
    // prerequisite for itself), so self-matching entries — which
    // affected_entities may legitimately include alongside true siblings,
    // see e.g. the composite house+organization op case — are excluded.
    const refs = getReferencedRefs(row, affected, true).filter(
      (ref) => !(ref.type === row.primary_entity_type && ref.localId === row.primary_entity_local_id),
    );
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
      label: resolved.label,
      allReferencedResolved,
      parentOrganizationLocalId: resolved.parentOrganizationLocalId,
    });
  }

  return results;
}
