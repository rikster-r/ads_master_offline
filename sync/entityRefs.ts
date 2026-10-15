import type { SqlExecutor, EntityType, EntityRef } from '@/db/repositories/types';

export const ENTITY_TABLE: Record<EntityType, string> = {
  house: 'houses',
  organization: 'organizations',
  employee: 'employees',
};

// Resolves an entity's current server_id, or null if it was never synced.
// Falls back to entity_server_ids (db/migrations/004_entity_server_ids.ts)
// when the entity's own row is already gone locally — e.g. a queued DELETE,
// whose applyLocally removed the row before the DELETE was sent.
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
  const serverId =
    row?.server_id ??
    (
      await db.getFirstAsync<{ server_id: number }>(
        'SELECT server_id FROM entity_server_ids WHERE entity_type = ? AND local_id = ?;',
        [entityType, localId],
      )
    )?.server_id ??
    null;
  if (serverId != null) {
    cache?.set(key, serverId);
  }
  return serverId;
}

export async function recordEntityServerId(
  db: SqlExecutor,
  entityType: EntityType,
  localId: string,
  serverId: number,
): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO entity_server_ids (entity_type, local_id, server_id) VALUES (?, ?, ?);',
    [entityType, localId, serverId],
  );
}

// Copies an entity's server_id (if it has one yet) into entity_server_ids,
// so it stays resolvable after its row is deleted locally.
export async function snapshotEntityServerId(
  db: SqlExecutor,
  entityType: EntityType,
  localId: string,
): Promise<void> {
  const table = ENTITY_TABLE[entityType];
  await db.runAsync(
    `INSERT OR REPLACE INTO entity_server_ids (entity_type, local_id, server_id)
     SELECT ?, local_id, server_id FROM ${table} WHERE local_id = ? AND server_id IS NOT NULL;`,
    [entityType, localId],
  );
}

// True when an unresolvable entity can never become resolvable: its row is
// gone locally (deleted, or removed by a parent's cascade) and no create for
// it is still waiting to be sent. Operations that depend on such an entity
// are obsolete — there is nothing left to address on the server.
export async function isEntityGoneForGood(
  db: SqlExecutor,
  entityType: EntityType,
  localId: string,
): Promise<boolean> {
  const table = ENTITY_TABLE[entityType];
  const row = await db.getFirstAsync<{ local_id: string }>(
    `SELECT local_id FROM ${table} WHERE local_id = ?;`,
    [localId],
  );
  if (row) return false;
  const createOp = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM pending_operations
     WHERE method = 'POST' AND primary_entity_type = ? AND primary_entity_local_id = ?
     LIMIT 1;`,
    [entityType, localId],
  );
  return !createOp;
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
