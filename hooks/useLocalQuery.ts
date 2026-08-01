import { useCallback, useEffect, useRef, useState } from 'react';

export function useLocalQuery<T>(queryFn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const queryFnRef = useRef(queryFn);
  queryFnRef.current = queryFn;
  const hasLoadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }
    try {
      const result = await queryFnRef.current();
      setData(result);
      setError(null);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, isLoading, error, mutate: load };
}
