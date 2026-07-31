import type { LookupRowConfig } from './lookupRepository';

export const branchesLookupConfig: LookupRowConfig<Branch> = {
  tableName: 'branches',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const addressTypesLookupConfig: LookupRowConfig<AddressType> = {
  tableName: 'address_types',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const resourceOrganizationsLookupConfig: LookupRowConfig<ResourceOrganization> = {
  tableName: 'resource_organizations',
  columns: ['id', 'name'],
  toRow: (item) => ({ id: item.id, name: item.name }),
  fromRow: (row) => ({ id: row.id as number, name: row.name as string }),
};

export const schedulesLookupConfig: LookupRowConfig<Schedule> = {
  tableName: 'schedules',
  columns: ['id', 'working', 'day_off', 'start_time', 'end_time'],
  toRow: (item) => ({
    id: item.id,
    working: item.working,
    day_off: item.day_off,
    start_time: item.start_time,
    end_time: item.end_time,
  }),
  fromRow: (row) => ({
    id: row.id as number,
    working: row.working as number,
    day_off: row.day_off as number,
    start_time: row.start_time as string,
    end_time: row.end_time as string,
  }),
};
