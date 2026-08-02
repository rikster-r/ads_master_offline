// db/repositories/organizationMappers.test.ts
import {
  mapOrganizationRow,
  organizationToRow,
  mapEmployeeRow,
  employeeToRow,
  type OrganizationRow,
  type EmployeeRow,
} from './organizationMappers';

describe('mapOrganizationRow / organizationToRow', () => {
  const row: OrganizationRow = {
    local_id: 'srv:7',
    server_id: 7,
    name: 'ООО Ромашка',
    full_name: 'Общество с ограниченной ответственностью "Ромашка"',
    address: 'г. Москва, ул. Мира, 1',
    phones_json: '["+79990000000","+79990000001"]',
    schedule_id: 3,
    time_from: '09:00',
    time_end: '18:00',
    start_cooperation: '2025-01-01',
    end_cooperation: null,
    branch_id: 2,
    note: null,
  };

  it('maps a row to OrganizationDetailed, parsing phones_json', () => {
    const org = mapOrganizationRow(row);
    expect(org).toEqual<OrganizationDetailed & { local_id: string }>({
      local_id: 'srv:7',
      id: 7,
      name: 'ООО Ромашка',
      full_name: 'Общество с ограниченной ответственностью "Ромашка"',
      address: 'г. Москва, ул. Мира, 1',
      phones: ['+79990000000', '+79990000001'],
      schedule_id: 3,
      time_from: '09:00',
      time_end: '18:00',
      start_cooperation: '2025-01-01',
      end_cooperation: null,
      branch_id: 2,
      note: null,
    });
  });

  it('round-trips through organizationToRow', () => {
    const org = mapOrganizationRow(row);
    const rebuilt = organizationToRow(org);
    expect(rebuilt.phones_json).toBe('["+79990000000","+79990000001"]');
    expect(rebuilt.local_id).toBe('srv:7');
    expect(rebuilt.server_id).toBe(7);
  });

  it('falls back to an empty array when phones_json is malformed', () => {
    const org = mapOrganizationRow({ ...row, phones_json: 'not valid json' });
    expect(org.phones).toEqual([]);
  });

  it('organizationToRow uses existingLocalId when given', () => {
    const org = mapOrganizationRow(row);
    const rebuilt = organizationToRow(org, 'local-uuid-1');
    expect(rebuilt.local_id).toBe('local-uuid-1');
  });
});

describe('mapEmployeeRow / employeeToRow', () => {
  const row: EmployeeRow = {
    local_id: 'srv:55',
    server_id: 55,
    organization_server_id: 7,
    full_name: 'Иванов Иван Иванович',
    position: 'Электрик',
    phone: '+79990000002',
    note: null,
  };

  it('maps a row to Employee, resolving organization_id from the join', () => {
    expect(mapEmployeeRow(row)).toEqual<Employee & { local_id: string }>({
      local_id: 'srv:55',
      id: 55,
      organization_id: 7,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    });
  });

  it('employeeToRow keys the row by the resolved organization local_id', () => {
    const employee: Employee = {
      id: 55,
      organization_id: 7,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    };
    const employeeRow = employeeToRow(employee, 'srv:7');
    expect(employeeRow.local_id).toBe('srv:55');
    expect(employeeRow.organization_local_id).toBe('srv:7');
  });

  it('maps a null joined organization_server_id to organization_id: null, without crashing', () => {
    expect(mapEmployeeRow({ ...row, organization_server_id: null })).toEqual<
      Employee & { local_id: string }
    >({
      local_id: 'srv:55',
      id: 55,
      organization_id: null,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    });
  });

  it('employeeToRow uses existingLocalId when given', () => {
    const employee: Employee = {
      id: 55,
      organization_id: 7,
      full_name: 'Иванов Иван Иванович',
      position: 'Электрик',
      phone: '+79990000002',
      note: null,
    };
    const employeeRow = employeeToRow(employee, 'org-local-id', 'local-uuid-2');
    expect(employeeRow.local_id).toBe('local-uuid-2');
  });
});
