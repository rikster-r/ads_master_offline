import NetInfo from '@react-native-community/netinfo';
import { getDb } from '@/db/client';
import type { SqlExecutor, EntityRef } from '@/db/repositories/types';
import { pushQueue } from './pushQueue';
import { refreshCounts } from './syncStatus';

export interface QueueOperationParams {
  primaryEntity: EntityRef;
  affectedEntities: EntityRef[];
  method: 'POST' | 'PUT' | 'DELETE';
  endpointTemplate: string;
  body: unknown;
  applyLocally: (db: SqlExecutor) => Promise<void>;
}

// Applies an optimistic local write and records it as a pending operation to
// replay against the server, all inside one SQLite transaction — so a crash
// or interruption can never leave the local write applied without a matching
// queue entry (or vice versa). After the transaction commits, kicks off
// pushQueue() without awaiting it when the device currently has connectivity
// (fire-and-forget: the caller shouldn't block on network I/O, and the queue
// will also get drained by whatever else calls pushQueue, e.g. on
// reconnect).
export async function queueOperation(params: QueueOperationParams): Promise<void> {
  const db = await getDb();

  await db.withTransactionAsync(async () => {
    await params.applyLocally(db);

    await db.runAsync(
      `INSERT INTO pending_operations
        (method, endpoint_template, body_json, created_at, status, retry_count, primary_entity_type, primary_entity_local_id, affected_entities)
       VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?);`,
      [
        params.method,
        params.endpointTemplate,
        // body_json is TEXT NOT NULL (see db/migrations/002_pending_operations.ts).
        // Bodyless operations (e.g. DELETE) legitimately pass `undefined`/`null`
        // for params.body, but JSON.stringify(undefined) returns the JS value
        // `undefined` (not a string), which would violate that NOT NULL
        // constraint. Fall back to '{}' so every call site — including
        // bodyless ones — is safe by construction.
        JSON.stringify(params.body ?? {}),
        new Date().toISOString(),
        params.primaryEntity.type,
        params.primaryEntity.localId,
        JSON.stringify(params.affectedEntities),
      ],
    );
  });

  await refreshCounts(db);

  const netState = await NetInfo.fetch();
  if (netState.isConnected) {
    pushQueue().catch((error) => {
      console.error('pushQueue failed after queueOperation:', error);
    });
  }
}
