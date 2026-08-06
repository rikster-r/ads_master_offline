import type { SqlExecutor, EntityType, EntityRef } from '@/db/repositories/types';

export const ENTITY_TABLE: Record<EntityType, string> = {
  house: 'houses',
  organization: 'organizations',
  employee: 'employees',
};

// Resolves an entity's current server_id, or null if it was never synced.
// `cache` is optional — pushQueue.ts's runPushQueuePass passes a per-pass
// Map to avoid redundant lookups across multiple refs/ops in the same
// push cycle (see resolvedThisPass there); a one-off caller like
// getFailedOperations can omit it.
export async function resolveEntityServerId(
  db: SqlExecutor,
  entityType: EntityType,
  localId: string,
  cache?: Map<string, number>,
): Promise<number | null> {
  const key = `${entityType}:${localId}`;
  if (cache?.has(key)) return cache.get(key)!;

  const table = ENTITY_TABLE[entityType];
  const row = await db.getFirstAsync<{ server_id: number | null }>(
    `SELECT server_id FROM ${table} WHERE local_id = ?;`,
    [localId],
  );
  if (row?.server_id != null) {
    cache?.set(key, row.server_id);
    return row.server_id;
  }
  return null;
}

// Non-primary affected_entities refs that literally appear as text in this
// op's endpoint/body. Literal presence (not just being listed in
// affected_entities) is the bar — pushQueue.ts's runPushQueuePass only
// substitutes/depends on refs that actually appear in the request.
export function getNonPrimaryReferencedRefs(
  op: { endpoint_template: string; body_json: string },
  affected: EntityRef[],
): EntityRef[] {
  return affected.filter(
    (ref) => op.endpoint_template.includes(ref.localId) || op.body_json.includes(ref.localId),
  );
}

// Every entity a "can this op currently be resolved" check must consider:
// the primary (when includePrimary is true) plus every literally-referenced
// non-primary ref. pushQueue.ts's runPushQueuePass passes
// includePrimary = op.method !== 'POST' (a create's own not-yet-existing
// primary must never block itself — see the comment there); callers that
// want a plain "is this fully resolvable right now" check (e.g.
// getFailedOperations) pass includePrimary = true unconditionally.
export function getReferencedRefs(
  op: {
    endpoint_template: string;
    body_json: string;
    primary_entity_type: EntityType;
    primary_entity_local_id: string;
  },
  affected: EntityRef[],
  includePrimary: boolean,
): EntityRef[] {
  const nonPrimary = getNonPrimaryReferencedRefs(op, affected);
  return includePrimary
    ? [{ type: op.primary_entity_type, localId: op.primary_entity_local_id }, ...nonPrimary]
    : nonPrimary;
}
