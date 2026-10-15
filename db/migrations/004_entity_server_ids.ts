import type { Migration } from './001_initial';

// local_id -> server_id for entities whose own row is gone locally but which
// queued operations still have to address on the server. A DELETE's
// applyLocally removes the row before the DELETE is sent, and an offline
// create can be deleted before its POST goes out — without this table
// sync/entityRefs.ts's resolveEntityServerId could never resolve those
// operations again and they would stay pending forever. Written by
// sync/queueOperation.ts (when a DELETE is queued) and sync/pushQueue.ts
// (when a POST succeeds).
export const MIGRATION_004: Migration = {
  version: 4,
  sql: `
CREATE TABLE IF NOT EXISTS entity_server_ids (
  entity_type TEXT NOT NULL,
  local_id TEXT NOT NULL,
  server_id INTEGER NOT NULL,
  PRIMARY KEY (entity_type, local_id)
);
`,
};
