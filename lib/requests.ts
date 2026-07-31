export const filterByStatus =
  (status: string, statusMap: Record<string, string[]>) => (r: Request) => {
    const allowedStatuses = statusMap[status] ?? [status];
    return allowedStatuses.includes(r.status);
  };

export const filterByShiftsHistory =
  (pastShifts: number[], currentShift: number[], status: string) =>
  (r: Request) =>
    status === 'Выполнена'
      ? currentShift.includes(r.id)
      : !pastShifts.includes(r.id);

export const sortActiveFirst =
  (activeStatuses: string[]) => (a: Request, b: Request) =>
    Number(!activeStatuses.includes(a.status)) -
    Number(!activeStatuses.includes(b.status));
