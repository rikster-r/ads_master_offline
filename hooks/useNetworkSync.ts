import { useEffect, useRef } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';
import { getDb } from '@/db/client';
import { setPushQueueFailureListener } from '@/sync/pushQueue';
import { createPullSyncDeps } from '@/sync/pullSync';
import { runSyncCycle, type SyncTrigger } from '@/sync/syncCycle';
import { isInitialDownloadComplete } from '@/sync/initialDownload';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import { setOnline } from '@/sync/syncStatus';

// Both preconditions below must hold before either trigger runs a cycle:
// pullSync (unlike pushQueue) has no auth-token guard of its own, and
// useNetworkSync mounts app-wide, including before login -- so a missing
// token must short-circuit here. Likewise, runInitialDownload populates the
// very tables pullSync diffs against, so running a cycle before that first
// download has completed would race it and do redundant/conflicting work.
// The timer mainly retries queued edits; how often a cycle actually pulls is
// decided in sync/syncCycle.ts.
const SYNC_INTERVAL_MS = 5 * 60 * 1000;

export async function maybeRunSyncCycle(trigger: SyncTrigger = 'auto'): Promise<void> {
  const token = await SecureStore.getItemAsync('authToken');
  if (!token) return;

  const db = await getDb();
  const syncMetaRepository = createSyncMetaRepository(db);
  if (!(await isInitialDownloadComplete(syncMetaRepository))) return;

  const deps = await createPullSyncDeps(token);
  runSyncCycle(deps, trigger).catch((error) => console.error('runSyncCycle failed:', error));
}

// Mounted once, app-wide (app/_layout.tsx), for the two triggers that don't
// already run a cycle elsewhere: catching up on a launch where the app was
// closed/offline (every launch now attempts a cycle, not just when
// operations happen to be queued locally -- a third party may have changed
// data on the server even with an empty local queue), and resuming after an
// offline -> online transition detected mid-session. Both call sites are
// safe to run before login/initial-download complete: maybeRunSyncCycle
// no-ops without a stored authToken or before the initial download has
// completed.
export function useNetworkSync(): void {
  const wasConnectedRef = useRef<boolean | null>(null);

  useEffect(() => {
    (async () => {
      const state = await NetInfo.fetch();
      wasConnectedRef.current = !!state.isConnected;
      setOnline(!!state.isConnected);
      if (!state.isConnected) return;

      await maybeRunSyncCycle().catch((error) =>
        console.error('maybeRunSyncCycle (launch trigger) failed:', error),
      );
    })();

    const unsubscribe = NetInfo.addEventListener((state) => {
      const isConnected = !!state.isConnected;
      const wasConnected = wasConnectedRef.current;
      wasConnectedRef.current = isConnected;
      setOnline(isConnected);
      if (wasConnected === false && isConnected === true) {
        maybeRunSyncCycle().catch((error) =>
          console.error('maybeRunSyncCycle (reconnect trigger) failed:', error),
        );
      }
    });

    setPushQueueFailureListener((message) => {
      Alert.alert('Ошибка синхронизации', message);
    });

    return () => {
      unsubscribe();
      setPushQueueFailureListener(null);
    };
  }, []);

  useEffect(() => {
    const intervalRef = { current: null as ReturnType<typeof setInterval> | null };

    const startInterval = () => {
      if (intervalRef.current) return;
      intervalRef.current = setInterval(() => {
        maybeRunSyncCycle().catch((error) =>
          console.error('maybeRunSyncCycle (timer) failed:', error),
        );
      }, SYNC_INTERVAL_MS);
    };
    const stopInterval = () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };

    if (AppState.currentState === 'active') startInterval();

    const appStateSubscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') {
        startInterval();
        maybeRunSyncCycle().catch((error) =>
          console.error('maybeRunSyncCycle (foreground) failed:', error),
        );
      } else {
        stopInterval();
      }
    });

    return () => {
      stopInterval();
      appStateSubscription.remove();
    };
  }, []);
}
