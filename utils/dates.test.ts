// utils/dates.test.ts
import { formatMoscowDateTime, isMaintenanceEndOpenEnded, parseMoscowDateTime } from './dates';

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

describe('parseMoscowDateTime', () => {
  test('interprets the string as Moscow time (UTC+3), not device-local time', () => {
    const result = parseMoscowDateTime('13.08.2026 08:39');
    expect(result?.toISOString()).toBe('2026-08-13T05:39:00.000Z');
  });

  test('returns null for an empty string', () => {
    expect(parseMoscowDateTime('')).toBeNull();
  });

  test('accepts a bare date as Moscow midnight, in both DD.MM.YYYY and YYYY-MM-DD', () => {
    expect(parseMoscowDateTime('31.12.2026')?.toISOString()).toBe('2026-12-30T21:00:00.000Z');
    expect(parseMoscowDateTime('2026-12-31')?.toISOString()).toBe('2026-12-30T21:00:00.000Z');
  });

  test('returns null instead of throwing on an unrecognised format', () => {
    expect(parseMoscowDateTime('не дата')).toBeNull();
  });
});

describe('formatMoscowDateTime', () => {
  test('formats in Moscow time and round-trips through parseMoscowDateTime', () => {
    const date = new Date('2026-10-16T22:30:00Z');
    expect(formatMoscowDateTime(date)).toBe('17.10.2026 01:30');
    expect(parseMoscowDateTime(formatMoscowDateTime(date))?.toISOString()).toBe(
      '2026-10-16T22:30:00.000Z',
    );
  });
});
