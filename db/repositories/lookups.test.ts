// db/repositories/lookups.test.ts
import {
  branchesLookupConfig,
  schedulesLookupConfig,
  addressTypesLookupConfig,
  resourceOrganizationsLookupConfig,
} from './lookups';

describe('lookup configs', () => {
  it('branchesLookupConfig round-trips a Branch through toRow/fromRow', () => {
    const branch: Branch = { id: 5, name: 'Северный филиал' };
    expect(branchesLookupConfig.fromRow(branchesLookupConfig.toRow(branch))).toEqual(branch);
  });

  it('addressTypesLookupConfig round-trips an AddressType', () => {
    const addressType: AddressType = { id: 2, name: 'Многоквартирный дом' };
    expect(
      addressTypesLookupConfig.fromRow(addressTypesLookupConfig.toRow(addressType)),
    ).toEqual(addressType);
  });

  it('resourceOrganizationsLookupConfig round-trips a ResourceOrganization', () => {
    const org: ResourceOrganization = { id: 9, name: 'Водоканал' };
    expect(
      resourceOrganizationsLookupConfig.fromRow(resourceOrganizationsLookupConfig.toRow(org)),
    ).toEqual(org);
  });

  it('schedulesLookupConfig round-trips a Schedule', () => {
    const schedule: Schedule = {
      id: 3,
      working: 5,
      day_off: 2,
      start_time: '09:00',
      end_time: '18:00',
    };
    expect(schedulesLookupConfig.fromRow(schedulesLookupConfig.toRow(schedule))).toEqual(schedule);
  });
});
