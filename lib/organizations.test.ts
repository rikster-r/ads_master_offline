// lib/organizations.test.ts
import { isOrganizationActive } from './organizations';

describe('isOrganizationActive', () => {
  beforeEach(() => {
    // Fixed "now": 2026-08-13T12:00:00Z = 15:00 Moscow time.
    jest.useFakeTimers().setSystemTime(new Date('2026-08-13T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns true when there is no cooperation end date (open-ended)', () => {
    expect(isOrganizationActive(null)).toBe(true);
  });

  it('returns true when the end date is in the future', () => {
    expect(isOrganizationActive('2026-08-14')).toBe(true);
  });

  it('returns false when the end date is in the past', () => {
    expect(isOrganizationActive('2026-08-12')).toBe(false);
  });

  it('returns true when the end date is today, even late in the Moscow day', () => {
    expect(isOrganizationActive('2026-08-13')).toBe(true);
  });
});
