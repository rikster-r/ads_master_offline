import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getDb } from '@/db/client';
import { pushQueue, setPushQueueFailureListener } from '@/sync/pushQueue';
import { useNetworkSync } from './useNetworkSync';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(),
    addEventListener: jest.fn(),
  },
}));

jest.mock('@/db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('@/sync/pushQueue', () => ({
  pushQueue: jest.fn(),
  setPushQueueFailureListener: jest.fn(),
}));

const mockedFetch = NetInfo.fetch as jest.Mock;
const mockedAddEventListener = NetInfo.addEventListener as jest.Mock;
const mockedGetDb = getDb as jest.Mock;
const mockedPushQueue = pushQueue as jest.Mock;
const mockedSetPushQueueFailureListener = setPushQueueFailureListener as jest.Mock;

// Lets the (un-awaited, fire-and-forget) async IIFE inside the hook's
// useEffect drain its awaited promise chain (NetInfo.fetch -> getDb ->
// getFirstAsync) before assertions run.
async function flush(times = 6): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

function TestComponent() {
  useNetworkSync();
  return null;
}

function mockDb(count: number) {
  const getFirstAsync = jest.fn().mockResolvedValue({ count });
  mockedGetDb.mockResolvedValue({ getFirstAsync });
  return getFirstAsync;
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
    mockedPushQueue.mockResolvedValue(undefined);
  });

  it('calls pushQueue on mount if online and the queue is non-empty', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockDb(1);

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(pushQueue).toHaveBeenCalledTimes(1);
  });

  it('does not call pushQueue on mount if the queue is empty', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockDb(0);

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(pushQueue).not.toHaveBeenCalled();
  });

  it('calls pushQueue on an offline -> online NetInfo transition', async () => {
    mockedFetch.mockResolvedValue({ isConnected: false });

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    // getDb should never be touched while offline.
    expect(getDb).not.toHaveBeenCalled();
    expect(pushQueue).not.toHaveBeenCalled();

    act(() => {
      listener?.({ isConnected: false });
    });
    act(() => {
      listener?.({ isConnected: true });
    });

    expect(pushQueue).toHaveBeenCalledTimes(1);
  });

  it('does not call pushQueue on an online -> online transition (no-op re-fire)', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockDb(0);

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(pushQueue).not.toHaveBeenCalled();

    act(() => {
      listener?.({ isConnected: true });
    });

    expect(pushQueue).not.toHaveBeenCalled();
  });

  it('unsubscribes from NetInfo on unmount', async () => {
    mockedFetch.mockResolvedValue({ isConnected: true });
    mockDb(0);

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
    mockDb(0);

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
    mockDb(0);

    await act(async () => {
      create(React.createElement(TestComponent));
      await flush();
    });

    expect(mockedSetPushQueueFailureListener).toHaveBeenCalledWith(expect.any(Function));
    const registeredListener = mockedSetPushQueueFailureListener.mock.calls[0][0] as (message: string) => void;

    registeredListener('boom');

    expect(alertSpy).toHaveBeenCalledWith('Не удалось сохранить изменения', 'boom');
  });
});
