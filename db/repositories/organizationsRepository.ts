import type { SqlExecutor } from './types';
import {
  mapOrganizationRow,
  organizationToRow,
  mapEmployeeRow,
  employeeToRow,
  type OrganizationRow,
  type EmployeeRow,
} from './organizationMappers';

export interface OrganizationsRepository {
  getAllSummaries(): Promise<
    (Organization & { local_id: string; dirty: number; end_cooperation: string | null })[]
  >;
  getDetailByServerId(serverId: number): Promise<(OrganizationDetailed & { local_id: string }) | null>;
  getDetailByLocalId(localId: string): Promise<(OrganizationDetailed & { local_id: string }) | null>;
  getLocalIdByServerId(serverId: number): Promise<string | null>;
  getEmployeesByOrganizationServerId(organizationServerId: number): Promise<Employee[]>;
  getEmployeesByOrganizationLocalId(
    organizationLocalId: string,
  ): Promise<(Employee & { local_id: string })[]>;
  // Sync-internal helper (Pull's dirty-overwrite protection, see pullSync.ts)
  // — deliberately NOT routed through mapEmployeeRow like the method above,
  // since `dirty` is a sync bookkeeping detail that must not leak into the
  // app-facing Employee type.
  getEmployeeDirtyFlagsByOrganizationLocalId(
    organizationLocalId: string,
  ): Promise<{ local_id: string; dirty: number }[]>;
  upsertOrganizationFromServer(org: OrganizationDetailed): Promise<void>;
  replaceEmployeesForOrganization(
    organizationServerId: number,
    employees: Employee[],
  ): Promise<void>;
  replaceEmployeesForOrganizationPreservingPending(
    organizationServerId: number,
    employees: Employee[],
    protectedLocalIds: Set<string>,
  ): Promise<void>;
  removeEmployeeByServerId(employeeServerId: number): Promise<void>;
  // Companion to removeEmployeeByServerId for an employee that was never
  // synced (server_id null — an offline create whose own POST failed). See
  // sync/failedOperations.ts's discardFailedOperation.
  removeEmployeeByLocalId(employeeLocalId: string): Promise<void>;
  removeByServerId(serverId: number): Promise<void>;
}

// Extracted so callers that already hold an open transaction (e.g. the
// offline write queue's queueOperation, see Chunk 4) can run this cascade
// without nesting a second withTransactionAsync inside their own. Mirrors
// removeHouseCascade (Task 3) — see its comment for why db.withTransactionAsync
// isn't called here: it's the caller's responsibility to wrap this in a
// transaction when one isn't already open (removeByServerId below does so).
export async function removeOrganizationCascade(
  db: SqlExecutor,
  organizationLocalId: string,
): Promise<void> {
  // employees.organization_local_id is NOT NULL, so employees referencing
  // this organization must be deleted before the organization row itself
  // (otherwise deleting the organization would leave a dangling FK).
  // houses.organization_local_id / house_tariffs.organization_local_id are
  // nullable, so those rows are kept and just detached from the org.
  await db.runAsync('DELETE FROM employees WHERE organization_local_id = ?;', [
    organizationLocalId,
  ]);
  await db.runAsync(
    'UPDATE houses SET organization_local_id = NULL WHERE organization_local_id = ?;',
    [organizationLocalId],
  );
  await db.runAsync(
    'UPDATE house_tariffs SET organization_local_id = NULL WHERE organization_local_id = ?;',
    [organizationLocalId],
  );
  await db.runAsync('DELETE FROM organizations WHERE local_id = ?;', [organizationLocalId]);
}

const EMPLOYEES_SELECT = `
  SELECT employees.*, organizations.server_id AS organization_server_id
  FROM employees
  LEFT JOIN organizations ON organizations.local_id = employees.organization_local_id
`;

export function createOrganizationsRepository(db: SqlExecutor): OrganizationsRepository {
  return {
    async getAllSummaries() {
      const rows = await db.getAllAsync<{
        local_id: string;
        server_id: number;
        name: string;
        dirty: number;
        end_cooperation: string | null;
      }>('SELECT local_id, server_id, name, dirty, end_cooperation FROM organizations;', []);
      return rows.map((r) => ({
        local_id: r.local_id,
        id: r.server_id,
        name: r.name,
        dirty: r.dirty,
        end_cooperation: r.end_cooperation,
      }));
    },

    async getDetailByServerId(serverId: number) {
      const row = await db.getFirstAsync<OrganizationRow>(
        'SELECT * FROM organizations WHERE server_id = ?;',
        [serverId],
      );
      return row ? mapOrganizationRow(row) : null;
    },

    async getDetailByLocalId(localId: string) {
      const row = await db.getFirstAsync<OrganizationRow>(
        'SELECT * FROM organizations WHERE local_id = ?;',
        [localId],
      );
      return row ? mapOrganizationRow(row) : null;
    },

    async getLocalIdByServerId(serverId: number) {
      const row = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [serverId],
      );
      return row?.local_id ?? null;
    },

    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      const rows = await db.getAllAsync<EmployeeRow>(
        `${EMPLOYEES_SELECT} WHERE organizations.server_id = ?;`,
        [organizationServerId],
      );
      return rows.map(mapEmployeeRow);
    },

    async getEmployeesByOrganizationLocalId(organizationLocalId: string) {
      const rows = await db.getAllAsync<EmployeeRow>(
        `${EMPLOYEES_SELECT} WHERE employees.organization_local_id = ?;`,
        [organizationLocalId],
      );
      return rows.map(mapEmployeeRow);
    },

    async getEmployeeDirtyFlagsByOrganizationLocalId(organizationLocalId: string) {
      return db.getAllAsync<{ local_id: string; dirty: number }>(
        'SELECT local_id, dirty FROM employees WHERE organization_local_id = ?;',
        [organizationLocalId],
      );
    },

    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      const existing = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [org.id],
      );
      const row = organizationToRow(org, existing?.local_id ?? null);
      const columns = Object.keys(row);
      await db.runAsync(
        `INSERT OR REPLACE INTO organizations (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
        columns.map((c) => row[c]),
      );
    },

    async replaceEmployeesForOrganization(organizationServerId, employees) {
      const orgRow = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [organizationServerId],
      );

      // В отличие от housesRepository.upsertFromServer (где отсутствие организации
      // даёт organization_local_id = NULL, потому что houses.organization_local_id
      // допускает NULL), employees.organization_local_id объявлена NOT NULL со
      // ссылкой REFERENCES organizations(local_id), а db/client.ts включает
      // PRAGMA foreign_keys = ON — SQLite проверяет внешний ключ прямо при INSERT.
      // Ранее здесь стоял детерминированный fallback `srv:${id}` в расчёте на то,
      // что организация «появится позже» — но это ломается сразу: INSERT с
      // несуществующим local_id падает с SQLITE_CONSTRAINT_FOREIGNKEY, а не
      // «резолвится потом», как предполагал старый комментарий. Валидного
      // fallback-значения для NOT NULL FK не существует, поэтому при отсутствии
      // организации локально этот вызов просто ничего не делает для неё: ни
      // DELETE, ни INSERT. Сотрудники этой организации будут записаны при
      // следующем вызове replaceEmployeesForOrganization после того, как
      // организация синхронизируется (по порядку синка организации всегда идут
      // раньше сотрудников, см. Chunk 4) — до этого момента эта ветка почти не
      // должна срабатывать на практике, это защитный случай.
      if (!orgRow) return;
      const organizationLocalId = orgRow.local_id;

      // Собираем local_id уже существующих сотрудников ДО DELETE ниже — иначе
      // лукап по server_id внутри employeeToRow не найдёт уже удалённую строку
      // и всегда переключит local_id офлайн-созданного-и-синхронизированного
      // сотрудника на srv:<id>.
      const existingEmployees = await db.getAllAsync<{
        local_id: string;
        server_id: number | null;
      }>('SELECT local_id, server_id FROM employees WHERE organization_local_id = ?;', [
        organizationLocalId,
      ]);
      const existingLocalIdByServerId = new Map(
        existingEmployees
          .filter((e) => e.server_id !== null)
          .map((e) => [e.server_id as number, e.local_id]),
      );

      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM employees WHERE organization_local_id = ?;', [
          organizationLocalId,
        ]);
        for (const employee of employees) {
          const existingLocalId = existingLocalIdByServerId.get(employee.id) ?? null;
          const row = employeeToRow(employee, organizationLocalId, existingLocalId);
          const columns = Object.keys(row);
          await db.runAsync(
            `INSERT OR REPLACE INTO employees (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
            columns.map((c) => row[c]),
          );
        }
      });
    },

    // Same shape as replaceEmployeesForOrganization above (see its comment for
    // why the local_id lookup must happen before the DELETE), but used by Pull
    // instead: employees/organizations carry no server updated_at, so an
    // offline-created-but-never-synced employee (server_id null) can't be
    // told apart from "deleted on the server" by data alone — it simply won't
    // appear in any server-returned list. The plain replace above would wipe
    // it out. Here the caller (Pull) passes the local_ids of such pending
    // employees so they're excluded from the DELETE, and — just as
    // importantly — skipped in the subsequent INSERT OR REPLACE loop too:
    // otherwise a protected row that happens to share a server_id with an
    // incoming server employee would survive the delete only to be
    // immediately overwritten by the server's version, which isn't "local
    // wins" at all.
    async replaceEmployeesForOrganizationPreservingPending(
      organizationServerId,
      employees,
      protectedLocalIds,
    ) {
      const orgRow = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [organizationServerId],
      );
      if (!orgRow) return;
      const organizationLocalId = orgRow.local_id;

      const existingEmployees = await db.getAllAsync<{
        local_id: string;
        server_id: number | null;
      }>('SELECT local_id, server_id FROM employees WHERE organization_local_id = ?;', [
        organizationLocalId,
      ]);
      const existingLocalIdByServerId = new Map(
        existingEmployees
          .filter((e) => e.server_id !== null)
          .map((e) => [e.server_id as number, e.local_id]),
      );

      await db.withTransactionAsync(async () => {
        if (protectedLocalIds.size > 0) {
          const protectedIds = Array.from(protectedLocalIds);
          const placeholders = protectedIds.map(() => '?').join(', ');
          await db.runAsync(
            `DELETE FROM employees WHERE organization_local_id = ? AND local_id NOT IN (${placeholders});`,
            [organizationLocalId, ...protectedIds],
          );
        } else {
          await db.runAsync('DELETE FROM employees WHERE organization_local_id = ?;', [
            organizationLocalId,
          ]);
        }
        for (const employee of employees) {
          const existingLocalId = existingLocalIdByServerId.get(employee.id) ?? null;
          if (existingLocalId !== null && protectedLocalIds.has(existingLocalId)) {
            // Survived the DELETE precisely because it's protected — must not
            // then be overwritten by the fresh server version.
            continue;
          }
          const row = employeeToRow(employee, organizationLocalId, existingLocalId);
          const columns = Object.keys(row);
          await db.runAsync(
            `INSERT OR REPLACE INTO employees (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
            columns.map((c) => row[c]),
          );
        }
      });
    },

    async removeEmployeeByServerId(employeeServerId: number) {
      await db.runAsync('DELETE FROM employees WHERE server_id = ?;', [employeeServerId]);
    },

    async removeEmployeeByLocalId(employeeLocalId: string) {
      await db.runAsync('DELETE FROM employees WHERE local_id = ?;', [employeeLocalId]);
    },

    async removeByServerId(serverId: number) {
      const orgRow = await db.getFirstAsync<{ local_id: string }>(
        'SELECT local_id FROM organizations WHERE server_id = ?;',
        [serverId],
      );
      if (!orgRow) return;
      await db.withTransactionAsync(async () => {
        await removeOrganizationCascade(db, orgRow.local_id);
      });
    },
  };
}
