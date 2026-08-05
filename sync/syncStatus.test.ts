import { getSyncStatus, subscribe, setSyncing, setOnline, __resetSyncStatusForTests } from './syncStatus';

beforeEach(() => {
  __resetSyncStatusForTests();
});

describe('syncStatus pub-sub core', () => {
  it('starts idle, online, with zero counts and no last-synced time', () => {
    expect(getSyncStatus()).toEqual({
      state: 'idle',
      isOnline: true,
      pendingCount: 0,
      failedCount: 0,
      lastSyncedAt: null,
    });
  });

  it('setSyncing updates state and notifies subscribers', () => {
    const listener = jest.fn();
    subscribe(listener);

    setSyncing(true);

    expect(getSyncStatus().state).toBe('syncing');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ state: 'syncing' }));
  });

  it('setOnline updates isOnline and notifies subscribers', () => {
    const listener = jest.fn();
    subscribe(listener);

    setOnline(false);

    expect(getSyncStatus().isOnline).toBe(false);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ isOnline: false }));
  });

  it('unsubscribe stops further notifications', () => {
    const listener = jest.fn();
    const unsubscribe = subscribe(listener);
    unsubscribe();

    setSyncing(true);

    expect(listener).not.toHaveBeenCalled();
  });
});
