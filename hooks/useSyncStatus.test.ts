import React from 'react';
import { act, create } from 'react-test-renderer';
import { useSyncStatus } from './useSyncStatus';
import { setSyncing, __resetSyncStatusForTests, type SyncStatus } from '@/sync/syncStatus';

beforeEach(() => {
  __resetSyncStatusForTests();
});

function TestComponent({ onStatus }: { onStatus: (status: SyncStatus) => void }) {
  const status = useSyncStatus();
  onStatus(status);
  return null;
}

it('reflects the current sync status and re-renders on change', () => {
  const onStatus = jest.fn();

  act(() => {
    create(React.createElement(TestComponent, { onStatus }));
  });

  expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'idle' }));

  act(() => {
    setSyncing(true);
  });

  expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'syncing' }));
});
