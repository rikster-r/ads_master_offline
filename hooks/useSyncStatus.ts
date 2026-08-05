import { useSyncExternalStore } from 'react';
import { getSyncStatus, subscribe, type SyncStatus } from '@/sync/syncStatus';

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribe, getSyncStatus);
}
