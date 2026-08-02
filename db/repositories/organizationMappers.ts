export interface OrganizationRow {
  local_id: string;
  server_id: number;
  name: string;
  full_name: string | null;
  address: string | null;
  phones_json: string;
  schedule_id: number | null;
  time_from: string | null;
  time_end: string | null;
  start_cooperation: string | null;
  end_cooperation: string | null;
  branch_id: number | null;
  note: string | null;
}

export interface EmployeeRow {
  local_id: string;
  server_id: number;
  organization_server_id: number | null;
  full_name: string;
  position: string;
  phone: string;
  note: string | null;
}

function parsePhones(phonesJson: string): string[] {
  try {
    const parsed = JSON.parse(phonesJson);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

export function mapOrganizationRow(
  row: OrganizationRow,
): OrganizationDetailed & { local_id: string } {
  return {
    local_id: row.local_id,
    id: row.server_id,
    name: row.name,
    full_name: row.full_name,
    address: row.address,
    phones: parsePhones(row.phones_json),
    schedule_id: row.schedule_id as number,
    time_from: row.time_from as string,
    time_end: row.time_end as string,
    start_cooperation: row.start_cooperation as string,
    end_cooperation: row.end_cooperation,
    branch_id: row.branch_id as number,
    note: row.note,
  };
}

export function organizationToRow(
  org: OrganizationDetailed,
  existingLocalId?: string | null,
): Record<string, unknown> {
  return {
    local_id: existingLocalId ?? `srv:${org.id}`,
    server_id: org.id,
    name: org.name,
    full_name: org.full_name,
    address: org.address,
    phones_json: JSON.stringify(org.phones),
    schedule_id: org.schedule_id,
    time_from: org.time_from,
    time_end: org.time_end,
    start_cooperation: org.start_cooperation,
    end_cooperation: org.end_cooperation,
    branch_id: org.branch_id,
    note: org.note,
    dirty: 0,
  };
}

export function mapEmployeeRow(row: EmployeeRow): Employee & { local_id: string } {
  return {
    local_id: row.local_id,
    id: row.server_id,
    organization_id: row.organization_server_id as number,
    full_name: row.full_name,
    position: row.position,
    phone: row.phone,
    note: row.note,
  };
}

export function employeeToRow(
  employee: Employee,
  organizationLocalId: string | null,
  existingLocalId?: string | null,
): Record<string, unknown> {
  return {
    local_id: existingLocalId ?? `srv:${employee.id}`,
    server_id: employee.id,
    organization_local_id: organizationLocalId,
    full_name: employee.full_name,
    position: employee.position,
    phone: employee.phone,
    note: employee.note,
    dirty: 0,
  };
}
