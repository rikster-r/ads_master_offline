import { useMemo } from 'react';
import { getSchedulesRepository } from '@/db/repositories/lookupRepositories';
import { useLocalQuery } from './useLocalQuery';

export function useDeduplicatedSchedules() {
  const {
    data: schedulesRaw,
    isLoading: schedulesLoading,
    error: schedulesError,
  } = useLocalQuery(async () => {
    const repo = await getSchedulesRepository();
    return repo.getAll();
  }, []);

  const schedules = useMemo(() => {
    if (!schedulesRaw) return [];
    const map = new Map<string, Schedule>();
    for (const s of schedulesRaw) {
      const key = `${s.working}-${s.day_off}-${s.start_time}-${s.end_time}`;
      if (!map.has(key)) map.set(key, s);
    }
    return Array.from(map.values());
  }, [schedulesRaw]);

  return { schedules, schedulesLoading, schedulesError };
}
