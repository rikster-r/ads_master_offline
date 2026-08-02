import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getDb } from '@/db/client';
import { pushQueue, setPushQueueFailureListener } from '@/sync/pushQueue';

// Mounted once, app-wide (app/_layout.tsx), for the two triggers that don't
// already push the queue elsewhere: catching up on a launch where operations
// were queued while the app was closed/offline (queueOperation, Task 14,
// only fires pushQueue for writes made *while mounted*), and resuming after
// an offline -> online transition detected mid-session. Both call sites are
// safe to run before login/initial-download complete: pushQueue() itself
// no-ops without a stored authToken, and the pending_operations table is
// otherwise empty until the authenticated app (where writes are queued) has
// been reached.
export function useNetworkSync(): void {
  const wasConnectedRef = useRef<boolean | null>(null);

  useEffect(() => {
    (async () => {
      const state = await NetInfo.fetch();
      wasConnectedRef.current = !!state.isConnected;
      if (!state.isConnected) return;

      const db = await getDb();
      const row = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM pending_operations WHERE status = 'pending';`,
        [],
      );
      if ((row?.count ?? 0) > 0) {
        pushQueue().catch((error) => console.error('pushQueue (launch trigger) failed:', error));
      }
    })();

    const unsubscribe = NetInfo.addEventListener((state) => {
      const isConnected = !!state.isConnected;
      const wasConnected = wasConnectedRef.current;
      wasConnectedRef.current = isConnected;
      if (wasConnected === false && isConnected === true) {
        pushQueue().catch((error) => console.error('pushQueue (reconnect trigger) failed:', error));
      }
    });

    setPushQueueFailureListener((message) => {
      Alert.alert('Не удалось сохранить изменения', message);
    });

    return () => {
      unsubscribe();
      setPushQueueFailureListener(null);
    };
  }, []);
}
