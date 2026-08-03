import type { PullSyncDeps } from './pullSync';

jest.mock('./pullSync', () => ({
  pullSync: jest.fn(),
}));

jest.mock('./pushQueue', () => ({
  pushQueue: jest.fn(),
}));

describe('syncCycle', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('calls pullSync before pushQueue', async () => {
    const { pullSync } = require('./pullSync');
    const { pushQueue } = require('./pushQueue');
    const callOrder: string[] = [];

    pullSync.mockImplementation(async () => {
      callOrder.push('pullSync');
    });
    pushQueue.mockImplementation(async () => {
      callOrder.push('pushQueue');
    });

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = {} as PullSyncDeps;
    await runSyncCycle(mockDeps);

    expect(callOrder).toEqual(['pullSync', 'pushQueue']);
  });

  it('passes the deps argument to pullSync', async () => {
    const { pullSync } = require('./pullSync');
    const { pushQueue } = require('./pushQueue');

    pullSync.mockImplementation(async () => {});
    pushQueue.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = { db: 'mock-db' } as unknown as PullSyncDeps;
    await runSyncCycle(mockDeps);

    expect(pullSync).toHaveBeenCalledWith(mockDeps);
  });

  it('single-flight: a second concurrent call to runSyncCycle while one is running is a no-op', async () => {
    const { pullSync } = require('./pullSync');
    const { pushQueue } = require('./pushQueue');

    let resolvePull: () => void;
    const pullPending = new Promise<void>((resolve) => {
      resolvePull = resolve;
    });
    pullSync.mockImplementation(() => pullPending);
    pushQueue.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = {} as PullSyncDeps;

    const first = runSyncCycle(mockDeps);
    const second = runSyncCycle(mockDeps);

    resolvePull!();
    await first;
    await second;

    expect(pullSync).toHaveBeenCalledTimes(1);
    expect(pushQueue).toHaveBeenCalledTimes(1);
  });

  it('releases the single-flight guard in the finally block, allowing subsequent calls to proceed', async () => {
    const { pullSync } = require('./pullSync');
    const { pushQueue } = require('./pushQueue');

    pullSync.mockImplementation(async () => {});
    pushQueue.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = {} as PullSyncDeps;

    // First cycle
    await runSyncCycle(mockDeps);
    expect(pullSync).toHaveBeenCalledTimes(1);
    expect(pushQueue).toHaveBeenCalledTimes(1);

    // Second cycle — should proceed, not be blocked
    await runSyncCycle(mockDeps);
    expect(pullSync).toHaveBeenCalledTimes(2);
    expect(pushQueue).toHaveBeenCalledTimes(2);
  });

  it('releases the guard via finally even when pullSync throws, so a later call still proceeds', async () => {
    const { pullSync } = require('./pullSync');
    const { pushQueue } = require('./pushQueue');

    pullSync.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    pushQueue.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = {} as PullSyncDeps;

    // First call throws — should reject
    await expect(runSyncCycle(mockDeps)).rejects.toThrow('boom');

    // Guard should be released despite the error, so mock pullSync to succeed and try again
    pullSync.mockImplementation(async () => {});
    await runSyncCycle(mockDeps);

    // If guard wasn't released via finally, second call would be blocked (pullSync called once).
    // With proper finally handling, it should be called twice.
    expect(pullSync).toHaveBeenCalledTimes(2);
  });
});
