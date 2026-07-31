import type { LookupRepository, SqlExecutor } from './types';

export interface LookupRowConfig<T> {
  tableName: string;
  columns: string[];
  toRow: (item: T) => Record<string, unknown>;
  fromRow: (row: Record<string, unknown>) => T;
}

export function createLookupRepository<T>(
  db: SqlExecutor,
  config: LookupRowConfig<T>,
): LookupRepository<T> {
  return {
    async getAll() {
      const rows = await db.getAllAsync<Record<string, unknown>>(
        `SELECT * FROM ${config.tableName};`,
        [],
      );
      return rows.map(config.fromRow);
    },

    async replaceAll(items: T[]) {
      await db.withTransactionAsync(async () => {
        await db.runAsync(`DELETE FROM ${config.tableName};`, []);
        const placeholders = config.columns.map(() => '?').join(', ');
        for (const item of items) {
          const row = config.toRow(item);
          const values = config.columns.map((column) => row[column]);
          await db.runAsync(
            `INSERT INTO ${config.tableName} (${config.columns.join(', ')}) VALUES (${placeholders});`,
            values,
          );
        }
      });
    },
  };
}
