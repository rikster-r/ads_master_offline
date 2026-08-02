import type { Migration } from './001_initial';

export const MIGRATION_002: Migration = {
  version: 2,
  sql: `
CREATE TABLE IF NOT EXISTS pending_operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  method TEXT NOT NULL,
  endpoint_template TEXT NOT NULL,
  body_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  primary_entity_type TEXT NOT NULL,
  primary_entity_local_id TEXT NOT NULL,
  affected_entities TEXT NOT NULL
);
`,
};
