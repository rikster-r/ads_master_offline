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
  getAllSummaries(): Promise<Organization[]>;
  getDetailByServerId(serverId: number): Promise<OrganizationDetailed | null>;
  getEmployeesByOrganizationServerId(organizationServerId: number): Promise<Employee[]>;
  upsertOrganizationFromServer(org: OrganizationDetailed): Promise<void>;
  replaceEmployeesForOrganization(
    organizationServerId: number,
    employees: Employee[],
  ): Promise<void>;
}

export function createOrganizationsRepository(db: SqlExecutor): OrganizationsRepository {
  return {
    async getAllSummaries() {
      const rows = await db.getAllAsync<{ server_id: number; name: string }>(
        'SELECT server_id, name FROM organizations;',
        [],
      );
      return rows.map((r) => ({ id: r.server_id, name: r.name }));
    },

    async getDetailByServerId(serverId: number) {
      const row = await db.getFirstAsync<OrganizationRow>(
        'SELECT * FROM organizations WHERE server_id = ?;',
        [serverId],
      );
      return row ? mapOrganizationRow(row) : null;
    },

    async getEmployeesByOrganizationServerId(organizationServerId: number) {
      const rows = await db.getAllAsync<EmployeeRow>(
        `
          SELECT employees.*, organizations.server_id AS organization_server_id
          FROM employees
          LEFT JOIN organizations ON organizations.local_id = employees.organization_local_id
          WHERE organizations.server_id = ?;
        `,
        [organizationServerId],
      );
      return rows.map(mapEmployeeRow);
    },

    async upsertOrganizationFromServer(org: OrganizationDetailed) {
      const row = organizationToRow(org);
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
      // допускает NULL), employees.organization_local_id объявлена NOT NULL в схеме
      // (Chunk 1) — писать NULL сюда нельзя. Поэтому при отсутствии организации
      // используем то же детерминированное соглашение `srv:${id}`, что и
      // upsertOrganizationFromServer применит для неё же, когда она наконец придёт
      // при первичной загрузке (порядок: организации всегда тянутся раньше
      // сотрудников, см. Chunk 4) — так employees.organization_local_id заранее
      // указывает на строку, которая появится, а не на несуществующий id.
      const organizationLocalId = orgRow?.local_id ?? `srv:${organizationServerId}`;

      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM employees WHERE organization_local_id = ?;', [
          organizationLocalId,
        ]);
        for (const employee of employees) {
          const row = employeeToRow(employee, organizationLocalId);
          const columns = Object.keys(row);
          await db.runAsync(
            `INSERT OR REPLACE INTO employees (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')});`,
            columns.map((c) => row[c]),
          );
        }
      });
    },
  };
}
