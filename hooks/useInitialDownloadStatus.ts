import { useEffect, useState } from 'react';
import { getDb } from '@/db/client';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import { isInitialDownloadComplete } from '@/sync/initialDownload';

export function useInitialDownloadStatus(enabled: boolean) {
  const [isChecking, setIsChecking] = useState(true);
  const [isComplete, setIsComplete] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIsChecking(false);
      return;
    }

    let cancelled = false;
    setIsChecking(true);

    (async () => {
      try {
        const db = await getDb();
        const repo = createSyncMetaRepository(db);
        const complete = await isInitialDownloadComplete(repo);
        if (!cancelled) {
          setIsComplete(complete);
          setIsChecking(false);
        }
      } catch {
        if (!cancelled) {
          setIsComplete(false);
          setIsChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { isComplete, isChecking };
}
