export interface SyncStatus {
  state: 'idle' | 'syncing';
  isOnline: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
}

function initialStatus(): SyncStatus {
  return {
    state: 'idle',
    isOnline: true, // optimistic default until useNetworkSync's first NetInfo check reports otherwise
    pendingCount: 0,
    failedCount: 0,
    lastSyncedAt: null,
  };
}

let status: SyncStatus = initialStatus();
type Listener = (status: SyncStatus) => void;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) listener(status);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSyncing(syncing: boolean): void {
  status = { ...status, state: syncing ? 'syncing' : 'idle' };
  notify();
}

export function setOnline(isOnline: boolean): void {
  status = { ...status, isOnline };
  notify();
}

// Module-level state has no natural full-reset point in normal app flow (unlike
// e.g. pushQueue.ts's isRunning flag, which is always paired release/acquire) —
// exported strictly for test isolation between test files/cases.
export function __resetSyncStatusForTests(): void {
  status = initialStatus();
  listeners.clear();
}
