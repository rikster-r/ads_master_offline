import type { PullSyncDeps } from './pullSync';

jest.mock('./pullSync', () => ({
  pullSync: jest.fn(),
  backfillUnknownTariffKinds: jest.fn(async () => ({ attempted: 0, upserted: 0, hasMore: false })),
}));

// syncCycle.ts no longer owns its own single-flight flag — it shares the
// lock exported by pushQueue.ts (trySyncLock/releaseSyncLock) and calls the
// raw, unguarded push-pass function directly (not the guarded pushQueue()
// wrapper). These tests mock all three symbols with a small in-memory mutex
// that mirrors the real one in pushQueue.ts, so the tests below can keep
// verifying syncCycle's own ordering/concurrency behavior without pulling in
// pushQueue's DB/HTTP machinery. The real mutex implementation itself is
// covered by pushQueue.test.ts; the fact that pushQueue() and runSyncCycle()
// truly share ONE lock (not two look-alike ones) is covered separately below,
// by the unmocked integration test.
jest.mock('./pushQueue', () => {
  let locked = false;
  return {
    trySyncLock: jest.fn(() => {
      if (locked) return false;
      locked = true;
      return true;
    }),
    releaseSyncLock: jest.fn(() => {
      locked = false;
    }),
    runPushQueuePass: jest.fn(),
  };
});

// runSyncCycle reports sync status transitions via these three functions.
// Mocked here at the top level (outside both describe blocks below) so
// neither block's jest.unmock calls affect it — the second, unmocked-
// pushQueue integration block never calls jest.unmock('./syncStatus'), so it
// stays mocked there too. Without this, every existing test in both blocks
// would break once runSyncCycle starts calling the real
// refreshCounts(deps.db)/refreshLastSyncedAt(deps.db) against deps.db values
// like {} or 'mock-db' that aren't real SqlExecutors.
jest.mock('./syncStatus', () => ({
  setSyncing: jest.fn(),
  refreshCounts: jest.fn(),
  refreshLastSyncedAt: jest.fn(),
}));

// lastRuns: sync_meta values, keyed like the real ones. Empty = never pulled,
// so every pull is due.
function makeDeps(
  overrides: Record<string, unknown> = {},
  lastRuns: Record<string, string> = {},
): PullSyncDeps {
  return {
    syncMetaRepository: {
      get: async (key: string) => lastRuns[key] ?? null,
      set: async () => {},
    },
    ...overrides,
  } as unknown as PullSyncDeps;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

describe('syncCycle', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('calls pullSync before runPushQueuePass', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');
    const callOrder: string[] = [];

    pullSync.mockImplementation(async () => {
      callOrder.push('pullSync');
    });
    runPushQueuePass.mockImplementation(async () => {
      callOrder.push('runPushQueuePass');
    });

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = makeDeps();
    await runSyncCycle(mockDeps);

    expect(callOrder).toEqual(['pullSync', 'runPushQueuePass']);
  });

  it('passes the deps argument to pullSync', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');

    pullSync.mockImplementation(async () => {});
    runPushQueuePass.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = makeDeps({ db: 'mock-db' });
    await runSyncCycle(mockDeps);

    expect(pullSync).toHaveBeenCalledWith(mockDeps, { full: true });
  });

  describe('pull spacing', () => {
    function setup() {
      const { pullSync, backfillUnknownTariffKinds } = require('./pullSync');
      const { runPushQueuePass } = require('./pushQueue');
      pullSync.mockImplementation(async () => {});
      runPushQueuePass.mockImplementation(async () => {});
      backfillUnknownTariffKinds.mockImplementation(async () => ({
        attempted: 1,
        upserted: 1,
        hasMore: false,
      }));
      const { runSyncCycle } = require('./syncCycle');
      return { runSyncCycle, pullSync, runPushQueuePass, backfillUnknownTariffKinds };
    }

    it('an automatic cycle soon after the last pull only pushes', async () => {
      const { runSyncCycle, pullSync, runPushQueuePass, backfillUnknownTariffKinds } = setup();

      await runSyncCycle(
        makeDeps({}, { last_pull_completed_at: minutesAgo(5), last_full_pull_completed_at: minutesAgo(5) }),
        'auto',
      );

      expect(pullSync).not.toHaveBeenCalled();
      expect(backfillUnknownTariffKinds).not.toHaveBeenCalled();
      expect(runPushQueuePass).toHaveBeenCalledTimes(1);
    });

    it('an automatic cycle does a light pull once the pull interval has passed', async () => {
      const { runSyncCycle, pullSync } = setup();
      const deps = makeDeps(
        {},
        { last_pull_completed_at: minutesAgo(20), last_full_pull_completed_at: minutesAgo(60) },
      );

      await runSyncCycle(deps, 'auto');

      expect(pullSync).toHaveBeenCalledWith(deps, { full: false });
    });

    it('an automatic cycle does a full pull once the full interval has passed', async () => {
      const { runSyncCycle, pullSync } = setup();
      const deps = makeDeps(
        {},
        { last_pull_completed_at: minutesAgo(20), last_full_pull_completed_at: minutesAgo(7 * 60) },
      );

      await runSyncCycle(deps, 'auto');

      expect(pullSync).toHaveBeenCalledWith(deps, { full: true });
    });

    it('a manual cycle pulls in full well before the automatic intervals, but not twice within a minute', async () => {
      const { runSyncCycle, pullSync } = setup();
      const deps = makeDeps(
        {},
        { last_pull_completed_at: minutesAgo(2), last_full_pull_completed_at: minutesAgo(30) },
      );
      await runSyncCycle(deps, 'manual');
      expect(pullSync).toHaveBeenCalledWith(deps, { full: true });

      pullSync.mockClear();
      await runSyncCycle(
        makeDeps({}, { last_pull_completed_at: new Date().toISOString() }),
        'manual',
      );
      expect(pullSync).not.toHaveBeenCalled();
    });

    it('treats an unreadable or future timestamp as due', async () => {
      const { runSyncCycle, pullSync } = setup();
      const deps = makeDeps(
        {},
        { last_pull_completed_at: 'garbage', last_full_pull_completed_at: minutesAgo(-60) },
      );

      await runSyncCycle(deps, 'auto');

      expect(pullSync).toHaveBeenCalledWith(deps, { full: true });
    });
  });

  it('single-flight: a second concurrent call to runSyncCycle while one is running is a no-op', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');

    let resolvePull: () => void;
    const pullPending = new Promise<void>((resolve) => {
      resolvePull = resolve;
    });
    pullSync.mockImplementation(() => pullPending);
    runPushQueuePass.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = makeDeps();

    const first = runSyncCycle(mockDeps);
    const second = runSyncCycle(mockDeps);

    resolvePull!();
    await first;
    await second;

    expect(pullSync).toHaveBeenCalledTimes(1);
    expect(runPushQueuePass).toHaveBeenCalledTimes(1);
  });

  it('releases the single-flight guard in the finally block, allowing subsequent calls to proceed', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');

    pullSync.mockImplementation(async () => {});
    runPushQueuePass.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = makeDeps();

    // First cycle
    await runSyncCycle(mockDeps);
    expect(pullSync).toHaveBeenCalledTimes(1);
    expect(runPushQueuePass).toHaveBeenCalledTimes(1);

    // Second cycle — should proceed, not be blocked
    await runSyncCycle(mockDeps);
    expect(pullSync).toHaveBeenCalledTimes(2);
    expect(runPushQueuePass).toHaveBeenCalledTimes(2);
  });

  it('releases the guard via finally even when pullSync throws, so a later call still proceeds', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');

    pullSync.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    runPushQueuePass.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');

    const mockDeps = makeDeps();

    // First call throws — should reject
    await expect(runSyncCycle(mockDeps)).rejects.toThrow('boom');

    // Guard should be released despite the error, so mock pullSync to succeed and try again
    pullSync.mockImplementation(async () => {});
    await runSyncCycle(mockDeps);

    // If guard wasn't released via finally, second call would be blocked (pullSync called once).
    // With proper finally handling, it should be called twice.
    expect(pullSync).toHaveBeenCalledTimes(2);
  });

  it('sets syncing true at the start and false in a finally, even when pullSync throws', async () => {
    const { pullSync } = require('./pullSync');
    const { setSyncing } = require('./syncStatus');

    pullSync.mockImplementation(async () => {
      throw new Error('boom');
    });

    const { runSyncCycle } = require('./syncCycle');
    const mockDeps = makeDeps();

    await expect(runSyncCycle(mockDeps)).rejects.toThrow('boom');

    expect(setSyncing).toHaveBeenNthCalledWith(1, true);
    expect(setSyncing).toHaveBeenLastCalledWith(false);
  });

  it('refreshes counts and last-synced-at after a successful cycle, using deps.db', async () => {
    const { pullSync } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');
    const { refreshCounts, refreshLastSyncedAt } = require('./syncStatus');

    pullSync.mockImplementation(async () => {});
    runPushQueuePass.mockImplementation(async () => {});

    const { runSyncCycle } = require('./syncCycle');
    const mockDeps = makeDeps({ db: 'mock-db' });

    await runSyncCycle(mockDeps);

    expect(refreshCounts).toHaveBeenCalledWith('mock-db');
    expect(refreshLastSyncedAt).toHaveBeenCalledWith('mock-db');
  });

  it('runs the tariff backfill only after the push, and pushes again after each batch that had work', async () => {
    const { pullSync, backfillUnknownTariffKinds } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');
    const callOrder: string[] = [];

    pullSync.mockImplementation(async () => {
      callOrder.push('pullSync');
    });
    runPushQueuePass.mockImplementation(async () => {
      callOrder.push('push');
    });
    backfillUnknownTariffKinds
      .mockImplementationOnce(async () => {
        callOrder.push('backfill');
        return { attempted: 100, upserted: 100, hasMore: true };
      })
      .mockImplementationOnce(async () => {
        callOrder.push('backfill');
        return { attempted: 40, upserted: 40, hasMore: false };
      });

    const { runSyncCycle } = require('./syncCycle');
    await runSyncCycle(makeDeps());

    expect(callOrder).toEqual(['pullSync', 'push', 'backfill', 'push', 'backfill', 'push']);
  });

  it('stops the backfill when a batch makes no progress (e.g. offline)', async () => {
    const { pullSync, backfillUnknownTariffKinds } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');

    pullSync.mockImplementation(async () => {});
    runPushQueuePass.mockImplementation(async () => {});
    backfillUnknownTariffKinds.mockImplementation(async () => ({
      attempted: 100,
      upserted: 0,
      hasMore: true,
    }));

    const { runSyncCycle } = require('./syncCycle');
    await runSyncCycle(makeDeps());

    expect(backfillUnknownTariffKinds).toHaveBeenCalledTimes(1);
  });

  it('a failing backfill does not fail the cycle', async () => {
    const { pullSync, backfillUnknownTariffKinds } = require('./pullSync');
    const { runPushQueuePass } = require('./pushQueue');
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    pullSync.mockImplementation(async () => {});
    runPushQueuePass.mockImplementation(async () => {});
    backfillUnknownTariffKinds.mockImplementation(async () => {
      throw new Error('boom');
    });

    const { runSyncCycle } = require('./syncCycle');
    await expect(runSyncCycle(makeDeps())).resolves.toBeUndefined();
    consoleErrorSpy.mockRestore();
  });
});

// Regression test for the bug this refactor fixes: pushQueue.ts and
// syncCycle.ts used to each keep their OWN independent module-level
// `isRunning` flag. queueOperation.ts calls pushQueue() directly
// (fire-and-forget) after every online local write; useNetworkSync.ts calls
// runSyncCycle() (Pull-then-Push) on launch/reconnect. Because the two
// entry points checked DIFFERENT flags, a pushQueue() fired by a live edit
// could race ahead of an in-flight runSyncCycle()'s Pull phase and push
// stale/pre-conflict-resolution data. This suite deliberately does NOT mock
// './pushQueue' — it uses the real module (real trySyncLock/releaseSyncLock,
// real push-pass logic) alongside the real syncCycle.ts, faking only
// pushQueue's own external dependencies (db, auth token, HTTP), the same way
// pushQueue.test.ts does. It proves the two entry points now contend for one
// shared lock.
describe('syncCycle + pushQueue integration: shared single-flight lock', () => {
  beforeEach(() => {
    jest.resetModules();
    // Use the REAL pushQueue.ts for this suite — the top-level jest.mock
    // above stubs it out for the unit tests in the describe block above, but
    // this suite needs the genuine trySyncLock/releaseSyncLock/pushQueue
    // implementations to prove they're truly shared with syncCycle.ts.
    jest.unmock('./pushQueue');
  });

  function makePendingOp() {
    return {
      id: 1,
      method: 'PUT' as const,
      endpoint_template: '/houses/h-1',
      body_json: '{}',
      created_at: 'A',
      status: 'pending',
      retry_count: 0,
      last_error: null,
      primary_entity_type: 'house' as const,
      primary_entity_local_id: 'h-1',
      affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
    };
  }

  function setupRealPushQueueDeps(pendingOps: ReturnType<typeof makePendingOp>[]) {
    jest.doMock('expo-secure-store', () => ({
      getItemAsync: jest.fn().mockResolvedValue('token'),
    }));

    const apiPutJson = jest.fn().mockResolvedValue({ ok: true, data: {} });
    jest.doMock('./httpClient', () => ({
      apiPostJson: jest.fn(),
      apiPutJson,
      apiDeleteJson: jest.fn(),
    }));

    const fakeDb = {
      execAsync: jest.fn(async () => {}),
      getAllAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations')) {
          return pendingOps.filter((op) => op.status === 'pending');
        }
        return [];
      }),
      getFirstAsync: jest.fn(async (sql: string) => {
        // Resolve the house's server_id immediately so the queued PUT is
        // eligible to send on the very first pass.
        if (sql.includes('SELECT server_id FROM')) return { server_id: 10 };
        return null;
      }),
      runAsync: jest.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
        await task();
      }),
    };
    jest.doMock('@/db/client', () => ({
      getDb: jest.fn().mockResolvedValue(fakeDb),
    }));
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test';

    return { apiPutJson };
  }

  it('a pushQueue() call fired while runSyncCycle is mid-flight (blocked in pullSync) is a no-op — the queued operation is not sent until the cycle finishes and releases the shared lock', async () => {
    const pendingOps = [makePendingOp()];
    const { apiPutJson } = setupRealPushQueueDeps(pendingOps);

    let resolvePull: () => void;
    const pullPending = new Promise<void>((resolve) => {
      resolvePull = resolve;
    });
    jest.doMock('./pullSync', () => ({
      pullSync: jest.fn(() => pullPending),
      backfillUnknownTariffKinds: jest.fn(async () => ({ attempted: 0, upserted: 0, hasMore: false })),
    }));

    const { runSyncCycle } = require('./syncCycle');
    const { pushQueue } = require('./pushQueue');

    const mockDeps = makeDeps();

    // Start the cycle: it acquires the shared lock and is now blocked inside
    // pullSync, i.e. BEFORE its own push phase has run — exactly the window
    // the bug exploited.
    const cyclePromise = runSyncCycle(mockDeps);

    // Simulate queueOperation.ts's fire-and-forget pushQueue() call, made
    // while the cycle above is still mid-Pull.
    await pushQueue();

    // The shared lock was already held by runSyncCycle — this direct
    // pushQueue() call must have been turned away as a no-op, so the queued
    // operation must NOT have been sent to the server yet.
    expect(apiPutJson).not.toHaveBeenCalled();

    // Now let the cycle's Pull phase finish; its own push phase runs next
    // and finally sends the queued operation.
    resolvePull!();
    await cyclePromise;

    expect(apiPutJson).toHaveBeenCalledTimes(1);
  });

  it('sanity check: with no cycle in flight, pushQueue() runs normally and sends the queued operation', async () => {
    const pendingOps = [makePendingOp()];
    const { apiPutJson } = setupRealPushQueueDeps(pendingOps);
    jest.doMock('./pullSync', () => ({
      pullSync: jest.fn(async () => {}),
      backfillUnknownTariffKinds: jest.fn(async () => ({ attempted: 0, upserted: 0, hasMore: false })),
    }));

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(apiPutJson).toHaveBeenCalledTimes(1);
  });
});
