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
 */
export function parseMoscowDateTime(dateTimeString: string): Date | null {
  if (!dateTimeString) return null;
  const [datePart, timePart] = dateTimeString.split(' ');
  const [day, month, year] = datePart.split('.');
  const [hours, minutes] = timePart.split(':');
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
export function splitDatetime(datetime: string) {
  const [date, time] = datetime.trim().split(' ');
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