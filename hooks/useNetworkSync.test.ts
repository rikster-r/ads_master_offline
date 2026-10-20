import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert, AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';
import { getDb } from '@/db/client';
import { setPushQueueFailureListener } from '@/sync/pushQueue';
import { createPullSyncDeps } from '@/sync/pullSync';
import { runSyncCycle } from '@/sync/syncCycle';
import { isInitialDownloadComplete } from '@/sync/initialDownload';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import { setOnline } from '@/sync/syncStatus';
import { useNetworkSync } from './useNetworkSync';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(),
    addEventListener: jest.fn(),
  },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
}));

jest.mock('@/db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('@/sync/pushQueue', () => ({
  setPushQueueFailureListener: jest.fn(),
}));

jest.mock('@/sync/pullSync', () => ({
  createPullSyncDeps: jest.fn(),
}));

jest.mock('@/sync/syncCycle', () => ({
  runSyncCycle: jest.fn(),
}));

jest.mock('@/sync/initialDownload', () => ({
  isInitialDownloadComplete: jest.fn(),
}));

jest.mock('@/db/repositories/syncMetaRepository', () => ({
  createSyncMetaRepository: jest.fn(),
}));

jest.mock('@/sync/syncStatus', () => ({
  setOnline: jest.fn(),
}));

const mockedFetch = NetInfo.fetch as jest.Mock;
const mockedAddEventListener = NetInfo.addEventListener as jest.Mock;
const mockedGetItemAsync = SecureStore.getItemAsync as jest.Mock;
const mockedGetDb = getDb as jest.Mock;
const mockedSetPushQueueFailureListener = setPushQueueFailureListener as jest.Mock;
const mockedCreatePullSyncDeps = createPullSyncDeps as jest.Mock;
const mockedRunSyncCycle = runSyncCycle as jest.Mock;
const mockedIsInitialDownloadComplete = isInitialDownloadComplete as jest.Mock;
const mockedCreateSyncMetaRepository = createSyncMetaRepository as jest.Mock;
const mockedSetOnline = setOnline as jest.Mock;

// Lets the (un-awaited, fire-and-forget) async IIFE inside the hook's
// useEffect drain its awaited promise chain (NetInfo.fetch -> SecureStore ->
// getDb -> createSyncMetaRepository -> isInitialDownloadComplete ->
// createPullSyncDeps -> runSyncCycle) before assertions run.
async function flush(times = 10): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

function TestComponent() {
  useNetworkSync();
  return null;
}

const FAKE_DEPS = { fake: 'deps' };
const FAKE_DB = { fake: 'db' };
const FAKE_SYNC_META_REPO = { fake: 'syncMetaRepo' };

// Configures the two preconditions (stored token + completed initial
// download) that both triggers must satisfy before running a cycle.
function mockGuards(opts: { token: string | null; downloadComplete: boolean }) {
  mockedGetItemAsync.mockResolvedValue(opts.token);
  mockedGetDb.mockResolvedValue(FAKE_DB);
  mockedCreateSyncMetaRepository.mockReturnValue(FAKE_SYNC_META_REPO);
  mockedIsInitialDownloadComplete.mockResolvedValue(opts.downloadComplete);
  mockedCreatePullSyncDeps.mockResolvedValue(FAKE_DEPS);
}

describe('useNetworkSync', () => {
  let unsubscribe: jest.Mock;
  let listener: ((state: { isConnected: boolean | null }) => void) | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    unsubscribe = jest.fn();
    listener = undefined;
    mockedAddEventListener.mockImplementation((cb: (state: { isConnected: boolean | null }) => void) => {
      listener = cb;
      return unsubscribe;
    });
    mockedRunSyncCycle.mockResolvedValue(undefined);
    mockGuards({ token: 'a-token', downloadComplete: true });
  });

  it('calls runSyncCycle on mount when online, token present, and initial download complete', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(createPullSyncDeps).toHaveBeenCalledWith('a-token');
    expect(runSyncCycle).toHaveBeenCalledWith(FAKE_DEPS, 'auto');
  });

  it('does not call runSyncCycle on mount when offline, even with token and completed download', async () => {
    mockedFetch.mockResolvedValue({ isConnected: false });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    // getDb/isInitialDownloadComplete should never be touched while offline.
    expect(getDb).not.toHaveBeenCalled();
    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('does not call runSyncCycle on mount when no auth token is stored', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockGuards({ token: null, downloadComplete: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(isInitialDownloadComplete).not.toHaveBeenCalled();
    expect(createPullSyncDeps).not.toHaveBeenCalled();
    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('does not call runSyncCycle on mount when initial download has not completed, even with a valid token', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockGuards({ token: 'a-token', downloadComplete: false });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(createPullSyncDeps).not.toHaveBeenCalled();
    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('calls runSyncCycle on an offline -> online NetInfo transition when token present and download complete', async () => {
    mockedFetch.mockResolvedValue({ isConnected: false });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();

    act(() => {
      listener?.({ isConnected: false });
    });
    act(() => {
      listener?.({ isConnected: true });
    });
    await act(async () => {
      await flush();
    });

    expect(createPullSyncDeps).toHaveBeenCalledWith('a-token');
    expect(runSyncCycle).toHaveBeenCalledWith(FAKE_DEPS, 'auto');
  });

  it('does not call runSyncCycle on an offline -> online transition when no auth token is stored', async () => {
    mockedFetch.mockResolvedValue({ isConnected: false });
    mockGuards({ token: null, downloadComplete: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    act(() => {
      listener?.({ isConnected: false });
    });
    act(() => {
      listener?.({ isConnected: true });
    });
    await act(async () => {
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('does not call runSyncCycle on an offline -> online transition when initial download has not completed', async () => {
    mockedFetch.mockResolvedValue({ isConnected: false });
    mockGuards({ token: 'a-token', downloadComplete: false });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    act(() => {
      listener?.({ isConnected: false });
    });
    act(() => {
      listener?.({ isConnected: true });
    });
    await act(async () => {
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('does not call runSyncCycle on an online -> online transition (no-op re-fire)', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    mockedCreatePullSyncDeps.mockClear();
    mockedRunSyncCycle.mockClear();

    act(() => {
      listener?.({ isConnected: true });
    });
    await act(async () => {
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('unsubscribes from NetInfo on unmount', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(TestComponent));
      await flush();
    });

    act(() => {
      renderer?.unmount();
    });

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('clears the pushQueue failure listener on unmount', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(TestComponent));
      await flush();
    });

    act(() => {
      renderer?.unmount();
    });

    expect(mockedSetPushQueueFailureListener).toHaveBeenLastCalledWith(null);
  });

  it('registers a pushQueue failure listener on mount that shows an Alert', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockedFetch.mockResolvedValue({ isConnected: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(mockedSetPushQueueFailureListener).toHaveBeenCalledWith(expect.any(Function));
    const registeredListener = mockedSetPushQueueFailureListener.mock.calls[0][0] as (message: string) => void;

    registeredListener('boom');

    expect(alertSpy).toHaveBeenCalledWith('Ошибка синхронизации', 'boom');
  });

  it('calls setOnline with the initial connectivity state on mount', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(mockedSetOnline).toHaveBeenCalledWith(true);
  });

  it('calls setOnline on every NetInfo transition, not just online -> online transitions that trigger a sync', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });
    mockedSetOnline.mockClear();

    act(() => {
      listener?.({ isConnected: false });
    });
    await act(async () => {
      await flush();
    });

    expect(mockedSetOnline).toHaveBeenCalledWith(false);
  });
});

describe('periodic sync timer', () => {
  let appStateListener: ((state: string) => void) | undefined;
  let appStateRemove: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockedAddEventListener.mockImplementation(
      (_cb: (state: { isConnected: boolean | null }) => void) => jest.fn(),
    );
    appStateRemove = jest.fn();
    appStateListener = undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, cb) => {
      appStateListener = cb as (state: string) => void;
      return { remove: appStateRemove } as ReturnType<typeof AppState.addEventListener>;
    });
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    mockGuards({ token: 'a-token', downloadComplete: true });
    mockedRunSyncCycle.mockResolvedValue(undefined);
    mockedFetch.mockResolvedValue({ isConnected: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('calls maybeRunSyncCycle (via runSyncCycle) every 5 minutes while the app is active', async () => {
    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });
    mockedRunSyncCycle.mockClear();

    await act(async () => {
      jest.advanceTimersByTime(5 * 60 * 1000);
      await flush();
    });

    expect(runSyncCycle).toHaveBeenCalled();
  });

  it('stops the timer when the app backgrounds, and does not fire while backgrounded', async () => {
    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });
    mockedRunSyncCycle.mockClear();

    act(() => {
      appStateListener?.('background');
    });

    await act(async () => {
      jest.advanceTimersByTime(5 * 60 * 1000);
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();
  });

  it('restarts the timer and fires immediately when the app foregrounds again', async () => {
    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });
    act(() => {
      appStateListener?.('background');
    });
    mockedRunSyncCycle.mockClear();

    await act(async () => {
      appStateListener?.('active');
      await flush();
    });

    expect(runSyncCycle).toHaveBeenCalledTimes(1); // the immediate foreground call

    mockedRunSyncCycle.mockClear();
    await act(async () => {
      jest.advanceTimersByTime(5 * 60 * 1000);
      await flush();
    });

    expect(runSyncCycle).toHaveBeenCalled(); // proves the interval was actually recreated, not just the one-shot call
  });

  it('removes the AppState subscription on unmount', async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(TestComponent));
      await flush();
    });

    act(() => {
      renderer?.unmount();
    });

    expect(appStateRemove).toHaveBeenCalled();
  });

  it('stops the interval timer (not just the AppState subscription) on unmount', async () => {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
      renderer = create(React.createElement(TestComponent));
      await flush();
    });
    mockedRunSyncCycle.mockClear();

    act(() => {
      renderer?.unmount();
    });

    await act(async () => {
      jest.advanceTimersByTime(5 * 60 * 1000);
      await flush();
    });

    expect(runSyncCycle).not.toHaveBeenCalled();
  });
});
