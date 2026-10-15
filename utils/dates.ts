export const parseDateTime = (dateTimeString: string) => {
  if (!dateTimeString) return null;
  const [datePart, timePart] = dateTimeString.split(' ');
  const [day, month, year] = datePart.split('.');
  return new Date(`${year}-${month}-${day}T${timePart}:00`);
};

const MOSCOW_UTC_OFFSET_HOURS = 3;

/**
 * Parses a "DD.MM.YYYY HH:mm" string as Moscow time (UTC+3, no DST),
 * which is the timezone the backend emits these naive strings in —
 * unlike parseDateTime, this is correct regardless of device timezone.
 * Also accepts a bare date ("DD.MM.YYYY" or "YYYY-MM-DD", as midnight) —
 * offline-created tariffs are stored in the form's format — and returns
 * null for anything else instead of throwing.
 */
export function parseMoscowDateTime(dateTimeString: string): Date | null {
  if (!dateTimeString) return null;
  const match =
    dateTimeString.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/) ??
    dateTimeString.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT](\d{1,2}):(\d{2}))?/);
  if (!match) return null;
  const isIso = match[1].length === 4;
  const day = isIso ? match[3] : match[1];
  const month = match[2];
  const year = isIso ? match[1] : match[3];
  const hours = match[4] ?? '0';
  const minutes = match[5] ?? '0';
  return new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hours) - MOSCOW_UTC_OFFSET_HOURS,
      Number(minutes),
    ),
  );
}

const MOSCOW_UTC_OFFSET_MS = MOSCOW_UTC_OFFSET_HOURS * 60 * 60 * 1000;

export function moscowCalendarDay(date: Date): string {
  const moscow = new Date(date.getTime() + MOSCOW_UTC_OFFSET_MS);
  return `${moscow.getUTCFullYear()}-${moscow.getUTCMonth()}-${moscow.getUTCDate()}`;
}

/** Inverse of parseMoscowDateTime: formats a Date as "DD.MM.YYYY HH:mm" in Moscow time. */
export function formatMoscowDateTime(date: Date): string {
  const moscow = new Date(date.getTime() + MOSCOW_UTC_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(moscow.getUTCDate())}.${pad(moscow.getUTCMonth() + 1)}.${moscow.getUTCFullYear()} ${pad(moscow.getUTCHours())}:${pad(moscow.getUTCMinutes())}`;
}

export const formatDateTime = (dateTimeString: string) => {
  const date = parseDateTime(dateTimeString);
  if (!date) return { date: '', time: '' };

  return {
    date: date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    time: date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
};

/**
 * Splits a datetime string like "21.01.2026 05:09"
 * into { date, time } or detailed parts.
 */
// Null-safe: locally stored houses can lack these values (offline-created
// houses have no exist_time/arrival_time, tariff dates are optional), and
// the screens call this during render.
export function splitDatetime(datetime: string | null | undefined) {
  if (!datetime) return { date: '', time: '' };
  const [date, time = ''] = datetime.trim().split(' ');
  return { date, time };
}

export function formatDateForAPI(date: string) {
  if (!date) return '';
  const [day, month, year] = date.split('.');
  return `${year}-${month}-${day}`;
}

export function formatDateFromAPI(date: string | null) {
  if (!date) return '';
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

export function isMaintenanceEndOpenEnded(dateTo: string) {
  const date = parseDateTime(dateTo);
  if (!date) return false;

  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export function formatISODateForDisplay(date: string | null) {
  if (!date) return '';
  return new Date(date).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}