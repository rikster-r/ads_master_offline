// utils/dates.test.ts
import { isMaintenanceEndOpenEnded } from './dates';

describe('isMaintenanceEndOpenEnded', () => {
  test('returns true when the end date is today', () => {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    const todayDatetime = `${dd}.${mm}.${yyyy} 00:00`;

    expect(isMaintenanceEndOpenEnded(todayDatetime)).toBe(true);
  });

  test('returns false when the end date is in the future', () => {
    expect(isMaintenanceEndOpenEnded('31.12.2999 00:00')).toBe(false);
  });

  test('returns false when the end date is in the past', () => {
    expect(isMaintenanceEndOpenEnded('01.01.2000 00:00')).toBe(false);
  });
});
