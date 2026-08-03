export interface SqlRunResult {
  changes: number;
  lastInsertRowId: number;
}

// Подмножество SQLiteDatabase из expo-sqlite, которое реально использует
// код репозиториев. Отдельный интерфейс нужен, чтобы в тестах подставлять
// фейковую реализацию вместо реального expo-sqlite (который не запускается
// под Jest без нативных биндингов).
export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: any[]): Promise<SqlRunResult>;
  getAllAsync<T>(sql: string, params: any[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: any[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export interface LookupRepository<T> {
  getAll(): Promise<T[]>;
  replaceAll(items: T[]): Promise<void>;
}

// Общий формат ссылки на сущность, используемый и при постановке операции в
// очередь (sync/queueOperation.ts), и при её обработке (sync/pushQueue.ts).
// Один тип на двоих гарантирует, что JSON-форма affected_entities не
// разъедется между кодом, который её пишет, и кодом, который её читает.
export type EntityType = 'house' | 'organization' | 'employee';

export interface EntityRef {
  type: EntityType;
  localId: string;
  // Only meaningful for type: 'house' refs where a server_id is already known
  // (update/delete ops, or a house appearing as a secondary affected entity
  // in a composite op). Captures houses.server_updated_at at queue time — see
  // spec "Что уже готово" and "Разрешение конфликтов".
  baseUpdatedAt?: string;
}
