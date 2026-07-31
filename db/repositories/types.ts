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
  runAsync(sql: string, params?: unknown[]): Promise<SqlRunResult>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export interface LookupRepository<T> {
  getAll(): Promise<T[]>;
  replaceAll(items: T[]): Promise<void>;
}
