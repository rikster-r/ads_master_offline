import type { SqlExecutor, SqlRunResult, EntityType, EntityRef } from '@/db/repositories/types';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
}));

jest.mock('./httpClient', () => ({
  apiPostJson: jest.fn(),
  apiPutJson: jest.fn(),
  apiDeleteJson: jest.fn(),
}));

interface FakeEntityRow {
  local_id: string;
  server_id: number | null;
  dirty: number;
  server_updated_at?: string | null;
}

interface FakePendingOp {
  id: number;
  method: 'POST' | 'PUT' | 'DELETE';
  endpoint_template: string;
  body_json: string;
  created_at: string;
  status: string;
  retry_count: number;
  last_error: string | null;
  primary_entity_type: EntityType;
  primary_entity_local_id: string;
  affected_entities: string;
}

interface FakeState {
  houses: Map<string, FakeEntityRow>;
  organizations: Map<string, FakeEntityRow>;
  employees: Map<string, FakeEntityRow>;
  pendingOperations: FakePendingOp[];
  // entity_server_ids, keyed "type:localId"
  serverIds: Map<string, number>;
}

function createFakeState(): FakeState {
  return {
    houses: new Map(),
    organizations: new Map(),
    employees: new Map(),
    pendingOperations: [],
    serverIds: new Map(),
  };
}

function makeOp(overrides: Partial<FakePendingOp> & { id: number }): FakePendingOp {
  return {
    method: 'PUT',
    endpoint_template: '/entities/1',
    body_json: '{}',
    created_at: 'A',
    status: 'pending',
    retry_count: 0,
    last_error: null,
    primary_entity_type: 'house',
    primary_entity_local_id: 'h-1',
    affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' } as EntityRef]),
    ...overrides,
  };
}

function tableForSql(sql: string, state: FakeState): Map<string, FakeEntityRow> | null {
  if (sql.includes('houses')) return state.houses;
  if (sql.includes('organizations')) return state.organizations;
  if (sql.includes('employees')) return state.employees;
  return null;
}

interface FakeDb extends SqlExecutor {
  getFirstAsyncCalls: { sql: string; params: unknown[] }[];
}

function createFakeDb(state: FakeState): FakeDb {
  const getFirstAsyncCalls: { sql: string; params: unknown[] }[] = [];

  const getFirstAsync = jest.fn(async (sql: string, params: unknown[]) => {
    getFirstAsyncCalls.push({ sql, params });

    if (sql.includes('FROM entity_server_ids')) {
      const [entityType, localId] = params as [EntityType, string];
      const serverId = state.serverIds.get(`${entityType}:${localId}`);
      return serverId != null ? { server_id: serverId } : null;
    }

    if (sql.includes('SELECT local_id FROM')) {
      const table = tableForSql(sql, state);
      const localId = params[0] as string;
      return table?.has(localId) ? { local_id: localId } : null;
    }

    if (sql.includes('SELECT server_id FROM')) {
      const table = tableForSql(sql, state);
      const localId = params[0] as string;
      const row = table?.get(localId);
      return row ? { server_id: row.server_id } : null;
    }

    if (sql.includes('FROM pending_operations') && sql.includes("method = 'POST'")) {
      const [entityType, localId] = params as [EntityType, string];
      const matches = state.pendingOperations
        .filter(
          (op) =>
            op.method === 'POST' &&
            op.primary_entity_type === entityType &&
            op.primary_entity_local_id === localId,
        )
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      return matches[0] ? { status: matches[0].status } : null;
    }

    if (
      sql.includes('SELECT id FROM pending_operations') &&
      sql.includes("status IN ('pending', 'failed')")
    ) {
      const [entityType, localId, excludeId] = params as [EntityType, string, number];
      const match = state.pendingOperations.find(
        (op) =>
          op.primary_entity_type === entityType &&
          op.primary_entity_local_id === localId &&
          (op.status === 'pending' || op.status === 'failed') &&
          op.id !== excludeId,
      );
      return match ? { id: match.id } : null;
    }

    return null;
  });

  const runAsync = jest.fn(async (sql: string, params: unknown[]): Promise<SqlRunResult> => {
    if (sql.includes('INSERT OR REPLACE INTO entity_server_ids')) {
      const [entityType, localId, serverId] = params as [EntityType, string, number];
      state.serverIds.set(`${entityType}:${localId}`, serverId);
    } else if (sql.includes("UPDATE pending_operations SET status = 'failed'")) {
      const [lastError, id] = params as [string, number];
      const op = state.pendingOperations.find((o) => o.id === id);
      if (op) {
        op.status = 'failed';
        op.last_error = lastError;
      }
    } else if (sql.includes('SET dirty = 0')) {
      const table = tableForSql(sql, state);
      const localId = params[0] as string;
      const row = table?.get(localId);
      if (row) row.dirty = 0;
    } else if (sql.includes('SET server_id = ?')) {
      const table = tableForSql(sql, state);
      const [serverId, localId] = params as [number, string];
      const row = table?.get(localId);
      if (row) row.server_id = serverId;
    } else if (sql.includes('DELETE FROM pending_operations')) {
      const [id] = params as [number];
      state.pendingOperations = state.pendingOperations.filter((o) => o.id !== id);
    } else if (sql.includes('SET server_updated_at')) {
      const table = tableForSql(sql, state);
      const [newUpdatedAt, localId] = params as [string, string];
      const row = table?.get(localId);
      if (row) row.server_updated_at = newUpdatedAt;
    } else if (sql.includes('SET affected_entities')) {
      const [affectedEntities, id] = params as [string, number];
      const op = state.pendingOperations.find((o) => o.id === id);
      if (op) op.affected_entities = affectedEntities;
    }
    return { changes: 1, lastInsertRowId: 1 };
  });

  const getAllAsync = jest.fn(async (sql: string, params: unknown[]) => {
    if (sql.includes('affected_entities LIKE')) {
      const [excludeId, likePattern] = params as [number, string];
      // Strip the '%...%' SQL LIKE wrapper down to the raw substring, mirroring
      // the real query's cheap pre-filter (real correctness check is the
      // JSON-parse loop in production code, not this fake).
      const needle = likePattern.replace(/^%|%$/g, '');
      return state.pendingOperations
        .filter(
          (op) =>
            op.status === 'pending' && op.id !== excludeId && op.affected_entities.includes(needle),
        )
        .map((op) => ({ id: op.id, affected_entities: op.affected_entities }));
    }
    if (sql.includes('FROM pending_operations')) {
      return state.pendingOperations
        .filter((op) => op.status === 'pending')
        .slice()
        .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    }
    return [];
  });

  const withTransactionAsync = jest.fn(async (task: () => Promise<void>) => {
    await task();
  });

  return {
    execAsync: jest.fn(async () => {}),
    runAsync,
    getAllAsync,
    getFirstAsync,
    withTransactionAsync,
    getFirstAsyncCalls,
  } as unknown as FakeDb;
}

function setupModules(db: SqlExecutor, token: string | null): void {
  jest.doMock('@/db/client', () => ({
    getDb: jest.fn().mockResolvedValue(db),
  }));
  const secureStore = require('expo-secure-store');
  secureStore.getItemAsync.mockResolvedValue(token);
  process.env.EXPO_PUBLIC_API_URL = 'https://api.test';
}

describe('pushQueue', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  describe('DELETE of an entity whose row is already gone locally', () => {
    function makeDeleteOp(overrides: Partial<FakePendingOp> & { id: number }) {
      return makeOp({
        method: 'DELETE',
        endpoint_template: '/houses/h-del',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-del',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-del' }]),
        ...overrides,
      });
    }

    it('resolves the server id from entity_server_ids and sends the DELETE', async () => {
      const state = createFakeState();
      state.serverIds.set('house:h-del', 500);
      state.pendingOperations.push(makeDeleteOp({ id: 1 }));
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiDeleteJson.mockResolvedValue({ ok: true, data: undefined });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      expect(httpClient.apiDeleteJson).toHaveBeenCalledWith('https://api.test/houses/500', 'token');
      expect(state.pendingOperations).toHaveLength(0);
    });

    it('waits (does not drop) while the entity\'s own create is still queued, then sends after the create succeeds in the same pass', async () => {
      const state = createFakeState();
      state.pendingOperations.push(
        makeOp({
          id: 1,
          method: 'POST',
          created_at: 'A',
          endpoint_template: '/houses',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-del',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-del' }]),
        }),
        makeDeleteOp({ id: 2, created_at: 'B' }),
      );
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiPostJson.mockResolvedValue({ ok: true, data: { id: 77 } });
      httpClient.apiDeleteJson.mockResolvedValue({ ok: true, data: undefined });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      // The POST's id is recorded even though the house row is gone.
      expect(state.serverIds.get('house:h-del')).toBe(77);
      expect(httpClient.apiDeleteJson).toHaveBeenCalledWith('https://api.test/houses/77', 'token');
      expect(state.pendingOperations).toHaveLength(0);
    });

    it('keeps an op pending (not obsolete) while the create it depends on is still queued and unsent', async () => {
      const state = createFakeState();
      state.pendingOperations.push(
        makeDeleteOp({ id: 1, created_at: 'A' }),
        makeOp({
          id: 2,
          method: 'POST',
          created_at: 'B',
          endpoint_template: '/houses',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-del',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-del' }]),
        }),
      );
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiPostJson.mockResolvedValue({ ok: false, kind: 'network', error: 'offline' });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      expect(httpClient.apiDeleteJson).not.toHaveBeenCalled();
      expect(state.pendingOperations.map((o) => o.id)).toEqual([1, 2]);
    });

    it('drops an op that can never be resolved (row gone, no id recorded, no create queued) and carries on with the queue', async () => {
      const state = createFakeState();
      state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
      state.pendingOperations.push(
        makeDeleteOp({ id: 1, created_at: 'A' }),
        makeOp({ id: 2, created_at: 'B', endpoint_template: '/houses/h-1' }),
      );
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      expect(httpClient.apiDeleteJson).not.toHaveBeenCalled();
      expect(httpClient.apiPutJson).toHaveBeenCalledWith('https://api.test/houses/10', 'token', {});
      expect(state.pendingOperations).toHaveLength(0);
    });

    it('treats a 404 on DELETE as already deleted: removes the op and carries on instead of blocking the queue', async () => {
      const state = createFakeState();
      state.serverIds.set('house:h-del', 500);
      state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
      state.pendingOperations.push(
        makeDeleteOp({ id: 1, created_at: 'A' }),
        makeOp({ id: 2, created_at: 'B', endpoint_template: '/houses/h-1' }),
      );
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiDeleteJson.mockResolvedValue({
        ok: false,
        kind: 'network',
        status: 404,
        error: 'not found',
      });
      httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
      expect(state.pendingOperations).toHaveLength(0);
    });

    it('still aborts the pass on a 404 for a non-DELETE operation', async () => {
      const state = createFakeState();
      state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
      state.pendingOperations.push(makeOp({ id: 1, endpoint_template: '/houses/h-1' }));
      const db = createFakeDb(state);
      setupModules(db, 'token');

      const httpClient = require('./httpClient');
      httpClient.apiPutJson.mockResolvedValue({
        ok: false,
        kind: 'network',
        status: 404,
        error: 'not found',
      });

      const { pushQueue } = require('./pushQueue');
      await pushQueue();

      expect(state.pendingOperations.map((o) => o.id)).toEqual([1]);
    });
  });

  it('processes pending operations in created_at (FIFO) order', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(
      makeOp({ id: 2, created_at: 'B', endpoint_template: '/entities/b' }),
      makeOp({ id: 1, created_at: 'A', endpoint_template: '/entities/a' }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    const calledUrls: string[] = [];
    httpClient.apiPutJson.mockImplementation(async (url: string) => {
      calledUrls.push(url);
      return { ok: true, data: {} };
    });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(calledUrls).toEqual([
      'https://api.test/entities/a',
      'https://api.test/entities/b',
    ]);
  });

  it('substitutes a resolved local_id (from the same table row, cross-pass) into endpoint_template and body_json before sending', async () => {
    const state = createFakeState();
    state.houses.set('h-uuid', { local_id: 'h-uuid', server_id: 42, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        endpoint_template: '/houses/h-uuid',
        body_json: '{"note":"x"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-uuid' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
    const [url] = httpClient.apiPutJson.mock.calls[0];
    expect(url).toBe('https://api.test/houses/42');
    expect(url).not.toContain('h-uuid');
  });

  it('resolves a local_id created earlier in the same pass via the in-memory map, without an extra SELECT', async () => {
    const state = createFakeState();
    // No pre-existing house row: this local_id only comes into existence via
    // operation 1's own POST succeeding within this pass.
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        created_at: 'A',
        endpoint_template: '/houses',
        body_json: '{"city":"Moscow"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-uuid' }]),
      }),
      makeOp({
        id: 2,
        method: 'PUT',
        created_at: 'B',
        endpoint_template: '/houses/h-uuid',
        body_json: '{"note":"y"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-uuid' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPostJson.mockResolvedValue({ ok: true, data: { id: 42 } });
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPostJson).toHaveBeenCalledTimes(1);
    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
    const [putUrl] = httpClient.apiPutJson.mock.calls[0];
    expect(putUrl).toBe('https://api.test/houses/42');

    // No SELECT server_id FROM houses WHERE local_id = 'h-uuid' was ever
    // issued: op1 never needs to resolve its own local_id (self-reference
    // never appears in its own request), and op2 resolves it purely from
    // the in-memory map populated by op1's success.
    const selectsForHUuid = db.getFirstAsyncCalls.filter(
      (call) => call.sql.includes('SELECT server_id FROM houses') && call.params[0] === 'h-uuid',
    );
    expect(selectsForHUuid).toHaveLength(0);
  });

  it('on 2xx: removes the operation, clears dirty, and for a create operation stores the returned server_id', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: null, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        endpoint_template: '/houses',
        body_json: '{"city":"Moscow"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: '[]',
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPostJson.mockResolvedValue({ ok: true, data: { id: 99 } });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.pendingOperations).toHaveLength(0);
    const house = state.houses.get('h-1')!;
    expect(house.dirty).toBe(0);
    expect(house.server_id).toBe(99);
  });

  it('on 2xx: does NOT clear dirty when another operation for the same entity is still pending (e.g. EditInfo.tsx + EditExtra.tsx queued offline for the same house)', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/houses/h-1/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/houses/h-1/extra',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson
      // op 1 (EditInfo) succeeds...
      .mockResolvedValueOnce({ ok: true, data: {} })
      // ...but op 2 (EditExtra) hits a network error and stays pending —
      // it must NOT look like the house is fully synced.
      .mockResolvedValueOnce({ ok: false, kind: 'network', error: 'Сетевая ошибка' });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.pendingOperations.find((o) => o.id === 1)).toBeUndefined();
    expect(state.pendingOperations.find((o) => o.id === 2)?.status).toBe('pending');
    expect(state.houses.get('h-1')!.dirty).toBe(1);
  });

  it('on 2xx: clears dirty once the successful operation was the last pending operation remaining for that entity', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/houses/h-1/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/houses/h-1/extra',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.pendingOperations).toHaveLength(0);
    expect(state.houses.get('h-1')!.dirty).toBe(0);
  });

  it("on 2xx: does NOT clear dirty while another operation for the same entity still has status 'failed' — a failed sibling must keep the entity protected until explicitly resolved", async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
    state.pendingOperations.push(
      // A prior operation on this same house already failed terminally
      // (e.g. a 422) and is still sitting in pending_operations. Unlike the
      // old behavior, this now KEEPS the entity dirty — it represents an
      // edit that never reached the server, and only discarding it (see
      // sync/failedOperations.ts's discardFailedOperation) should be able
      // to clear that protection.
      makeOp({
        id: 1,
        created_at: 'A',
        status: 'failed',
        last_error: 'validation failed',
        endpoint_template: '/houses/h-1/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      // This second, still-pending operation on the same house is the one
      // this pass will send, and it succeeds.
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/houses/h-1/extra',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    // Only the pending op (id 2) was ever sent — the failed op (id 1) is
    // excluded from the 'pending'-only work-queue query.
    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
    // The failed op remains untouched; the succeeded op is removed.
    expect(state.pendingOperations.find((o) => o.id === 1)?.status).toBe('failed');
    expect(state.pendingOperations.find((o) => o.id === 2)).toBeUndefined();
    // The failed sibling now DOES block the dirty-clear.
    expect(state.houses.get('h-1')!.dirty).toBe(1);
  });

  it('sends a create (POST) operation even though the entity being created has no server_id yet — its own local_id never appears in its own request, so it must not require self-resolution', async () => {
    const state = createFakeState();
    state.houses.set('h-new', { local_id: 'h-new', server_id: null, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        endpoint_template: '/houses',
        body_json: '{"city":"Moscow"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-new',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-new' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPostJson.mockResolvedValue({ ok: true, data: { id: 5 } });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPostJson).toHaveBeenCalledTimes(1);
    expect(state.pendingOperations).toHaveLength(0);
    expect(state.houses.get('h-new')!.server_id).toBe(5);
  });

  it('on 2xx for a create: the dirty-clear, server_id write, and pending_operations delete happen inside one transaction', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: null, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        endpoint_template: '/houses',
        body_json: '{}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: '[]',
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const calls: string[] = [];
    (db.withTransactionAsync as jest.Mock).mockImplementation(async (task: () => Promise<void>) => {
      calls.push('tx-start');
      await task();
      calls.push('tx-end');
    });
    (db.runAsync as jest.Mock).mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes('SET dirty = 0')) {
        calls.push('dirty');
        state.houses.get(params[0] as string)!.dirty = 0;
      } else if (sql.includes('SET server_id = ?')) {
        calls.push('server_id');
        const [serverId, localId] = params as [number, string];
        state.houses.get(localId)!.server_id = serverId;
      } else if (sql.includes('DELETE FROM pending_operations')) {
        calls.push('delete');
        state.pendingOperations = [];
      }
      return { changes: 1, lastInsertRowId: 1 };
    });

    const httpClient = require('./httpClient');
    httpClient.apiPostJson.mockResolvedValue({ ok: true, data: { id: 7 } });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(calls).toEqual(['tx-start', 'server_id', 'delete', 'dirty', 'tx-end']);
  });

  it('on 422: marks the operation failed with last_error, and continues to the next operation', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.houses.set('h-2', { local_id: 'h-2', server_id: 20, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/entities/1',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/entities/2',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-2',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-2' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson
      .mockResolvedValueOnce({ ok: false, kind: '422', status: 422, error: 'validation failed' })
      .mockResolvedValueOnce({ ok: true, data: {} });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    const op1 = state.pendingOperations.find((o) => o.id === 1);
    expect(op1?.status).toBe('failed');
    expect(op1?.last_error).toBe('validation failed');
    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(2);
    expect(state.pendingOperations.find((o) => o.id === 2)).toBeUndefined();
  });

  it('on 401: aborts the whole pass immediately, leaves remaining (including the failing) operations pending', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.houses.set('h-2', { local_id: 'h-2', server_id: 20, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-2',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-2' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: false, kind: '401', status: 401 });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
    expect(state.pendingOperations).toHaveLength(2);
    expect(state.pendingOperations.every((o) => o.status === 'pending')).toBe(true);
  });

  it('on network error: aborts the pass, leaves the operation pending', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.houses.set('h-2', { local_id: 'h-2', server_id: 20, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-2',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-2' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({
      ok: false,
      kind: 'network',
      error: 'Сетевая ошибка',
    });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
    expect(state.pendingOperations).toHaveLength(2);
    expect(state.pendingOperations.find((o) => o.id === 1)?.status).toBe('pending');
  });

  it('blocks a dependent operation when the local_id it references belongs to a failed (not pending) create', async () => {
    const state = createFakeState();
    // The create for 'h-uuid' already failed on a prior pass; it's still
    // present in pending_operations (as 'failed', not deleted) but no longer
    // returned by the 'pending'-only query.
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        created_at: 'A',
        status: 'failed',
        last_error: 'network',
        endpoint_template: '/houses',
        body_json: '{}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-uuid' }]),
      }),
      makeOp({
        id: 2,
        method: 'PUT',
        created_at: 'B',
        endpoint_template: '/houses/h-uuid',
        body_json: '{"note":"y"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-uuid' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).not.toHaveBeenCalled();
    expect(httpClient.apiPostJson).not.toHaveBeenCalled();
    const op2 = state.pendingOperations.find((o) => o.id === 2);
    expect(op2?.status).toBe('failed');
    expect(op2?.last_error).toBe('blocked: parent create failed');
  });

  it("checks blocking against every local_id referenced (primary and non-primary), not just primary_entity_local_id", async () => {
    const state = createFakeState();
    // The house (primary) is already synced; the organization (referenced
    // only in the body, as a non-primary affected entity) has a failed
    // create — the composite PUT must still be blocked.
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        created_at: 'A',
        status: 'failed',
        endpoint_template: '/organizations',
        body_json: '{}',
        primary_entity_type: 'organization',
        primary_entity_local_id: 'org-uuid',
        affected_entities: JSON.stringify([{ type: 'organization', localId: 'org-uuid' }]),
      }),
      makeOp({
        id: 2,
        method: 'PUT',
        created_at: 'B',
        endpoint_template: '/houses/h-1/organization',
        body_json: '{"organization_id":"org-uuid"}',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-1' },
          { type: 'organization', localId: 'org-uuid' },
        ]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).not.toHaveBeenCalled();
    const op2 = state.pendingOperations.find((o) => o.id === 2);
    expect(op2?.status).toBe('failed');
    expect(op2?.last_error).toBe('blocked: parent create failed');
  });

  it("resolves and blocking-checks a non-POST operation's own primaryEntity even when its local_id never appears as literal text in endpoint_template/body_json", async () => {
    const state = createFakeState();
    // house is resolved (already synced); organization is primary but its
    // create failed, and its local_id never appears as text anywhere in
    // this operation — exactly EditOrganization.tsx's (Task 18) shape.
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        method: 'POST',
        created_at: 'A',
        status: 'failed',
        endpoint_template: '/organizations',
        body_json: '{}',
        primary_entity_type: 'organization',
        primary_entity_local_id: 'org-uuid',
        affected_entities: JSON.stringify([{ type: 'organization', localId: 'org-uuid' }]),
      }),
      makeOp({
        id: 2,
        method: 'PUT',
        created_at: 'B',
        endpoint_template: '/houses/h-1/organization',
        body_json: JSON.stringify({
          organization: {
            address: 'x',
            phones: [],
            schedule_id: 1,
            employees: null,
          },
        }),
        primary_entity_type: 'organization',
        primary_entity_local_id: 'org-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-1' },
          { type: 'organization', localId: 'org-uuid' },
        ]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    // Sanity check on the test's own fixture: the primary's local_id really
    // is absent from both endpoint_template and body_json, so a text-scan-only
    // implementation would never even consider resolving/blocking-checking it.
    const op2Fixture = state.pendingOperations[1];
    expect(op2Fixture.endpoint_template).not.toContain('org-uuid');
    expect(op2Fixture.body_json).not.toContain('org-uuid');

    const httpClient = require('./httpClient');

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(httpClient.apiPutJson).not.toHaveBeenCalled();
    const op2 = state.pendingOperations.find((o) => o.id === 2);
    expect(op2?.status).toBe('failed');
    expect(op2?.last_error).toBe('blocked: parent create failed');
  });

  it('single-flight: a second concurrent call to pushQueue while one is running is a no-op', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(makeOp({ id: 1 }));
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    let resolveFetch: (value: { ok: true; data: Record<string, never> }) => void;
    const pending = new Promise<{ ok: true; data: Record<string, never> }>((resolve) => {
      resolveFetch = resolve;
    });
    httpClient.apiPutJson.mockImplementation(() => pending);

    const { pushQueue } = require('./pushQueue');

    const first = pushQueue();
    const second = pushQueue();

    resolveFetch!({ ok: true, data: {} });
    await first;
    await second;

    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
  });

  it("on 2xx for a house op whose response carries updated_at: refreshes the house's server_updated_at and the baseUpdatedAt of a still-pending sibling operation on the same house (e.g. EditInfo.tsx and EditExtra.tsx queued offline)", async () => {
    const state = createFakeState();
    state.houses.set('h-uuid', {
      local_id: 'h-uuid',
      server_id: 42,
      dirty: 1,
      server_updated_at: 'T0',
    });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/houses/h-uuid/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T0' },
        ]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/houses/h-uuid/extra',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T1' },
        ]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson
      // op 1 (EditInfo) succeeds, and the server reports the house's new updated_at...
      .mockResolvedValueOnce({ ok: true, data: { updated_at: 'T2' } })
      // ...op 2 (EditExtra) is attempted next in the same pass but hits a
      // network error, so it stays pending — exactly the "not yet pushed"
      // state we need to inspect.
      .mockResolvedValueOnce({ ok: false, kind: 'network', error: 'Сетевая ошибка' });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.houses.get('h-uuid')!.server_updated_at).toBe('T2');

    const op2 = state.pendingOperations.find((o) => o.id === 2)!;
    expect(op2.status).toBe('pending');
    const op2Refs = JSON.parse(op2.affected_entities) as EntityRef[];
    expect(
      op2Refs.find((r) => r.type === 'house' && r.localId === 'h-uuid')?.baseUpdatedAt,
    ).toBe('T2');
  });

  it("on 2xx for a house op: does NOT refresh baseUpdatedAt of a sibling operation whose status is 'failed' — a terminal (e.g. 422'd) sibling is not 'still resolving' and must be left untouched, unlike the dirty-clear check, which now treats a failed sibling as blocking", async () => {
    const state = createFakeState();
    state.houses.set('h-uuid', {
      local_id: 'h-uuid',
      server_id: 42,
      dirty: 1,
      server_updated_at: 'T0',
    });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/houses/h-uuid/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T0' },
        ]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        status: 'failed',
        last_error: 'validation failed',
        endpoint_template: '/houses/h-uuid/extra',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T1' },
        ]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: { updated_at: 'T2' } });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.houses.get('h-uuid')!.server_updated_at).toBe('T2');

    const op2 = state.pendingOperations.find((o) => o.id === 2)!;
    expect(op2.status).toBe('failed');
    const op2Refs = JSON.parse(op2.affected_entities) as EntityRef[];
    expect(
      op2Refs.find((r) => r.type === 'house' && r.localId === 'h-uuid')?.baseUpdatedAt,
    ).toBe('T1');
  });

  it('on 2xx for a house op: in a sibling with a MULTI-ref affected_entities (e.g. a composite house+organization op), only the house ref gets its baseUpdatedAt refreshed — the organization ref is left byte-for-byte untouched', async () => {
    const state = createFakeState();
    state.houses.set('h-uuid', {
      local_id: 'h-uuid',
      server_id: 42,
      dirty: 1,
      server_updated_at: 'T0',
    });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        created_at: 'A',
        endpoint_template: '/houses/h-uuid/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T0' },
        ]),
      }),
      makeOp({
        id: 2,
        created_at: 'B',
        endpoint_template: '/houses/h-uuid/organization',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-uuid',
        affected_entities: JSON.stringify([
          { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T1' },
          { type: 'organization', localId: 'org-uuid' },
        ]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson
      // op 1 succeeds and reports the house's new updated_at...
      .mockResolvedValueOnce({ ok: true, data: { updated_at: 'T2' } })
      // ...op 2 (the composite house+organization sibling) hits a network
      // error next in the same pass, so it stays pending for us to inspect.
      .mockResolvedValueOnce({ ok: false, kind: 'network', error: 'Сетевая ошибка' });

    const { pushQueue } = require('./pushQueue');
    await pushQueue();

    expect(state.houses.get('h-uuid')!.server_updated_at).toBe('T2');

    const op2 = state.pendingOperations.find((o) => o.id === 2)!;
    expect(op2.status).toBe('pending');
    const op2Refs = JSON.parse(op2.affected_entities) as EntityRef[];
    expect(op2Refs).toEqual([
      { type: 'house', localId: 'h-uuid', baseUpdatedAt: 'T2' },
      { type: 'organization', localId: 'org-uuid' },
    ]);
  });

  it('refreshes counts after an operation succeeds', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 1 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        endpoint_template: '/houses/h-1/info',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const syncStatus = require('./syncStatus');
    const refreshCountsSpy = jest.spyOn(syncStatus, 'refreshCounts').mockResolvedValue(undefined);

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { runPushQueuePass } = require('./pushQueue');
    await runPushQueuePass();

    expect(refreshCountsSpy).toHaveBeenCalled();
  });

  it('refreshes counts after an operation is marked failed (422)', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(
      makeOp({
        id: 1,
        endpoint_template: '/entities/1',
        primary_entity_type: 'house',
        primary_entity_local_id: 'h-1',
        affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
      }),
    );
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const syncStatus = require('./syncStatus');
    const refreshCountsSpy = jest.spyOn(syncStatus, 'refreshCounts').mockResolvedValue(undefined);

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({
      ok: false,
      kind: '422',
      status: 422,
      error: 'validation failed',
    });

    const { runPushQueuePass } = require('./pushQueue');
    await runPushQueuePass();

    expect(refreshCountsSpy).toHaveBeenCalled();
  });
});

describe('trySyncLock / releaseSyncLock (shared single-flight mutex)', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('acts as a basic mutex: first trySyncLock() succeeds, a second concurrent call fails, and after releaseSyncLock() a new call succeeds again', () => {
    const { trySyncLock, releaseSyncLock } = require('./pushQueue');

    expect(trySyncLock()).toBe(true);
    // Lock is already held — a second caller must be turned away.
    expect(trySyncLock()).toBe(false);
    // Still held — releasing once is enough to free it for the next caller.
    expect(trySyncLock()).toBe(false);

    releaseSyncLock();

    expect(trySyncLock()).toBe(true);
  });

  it('is the SAME lock that pushQueue() itself uses: holding it via trySyncLock() directly makes a concurrent pushQueue() call a no-op', async () => {
    const state = createFakeState();
    state.houses.set('h-1', { local_id: 'h-1', server_id: 10, dirty: 0 });
    state.pendingOperations.push(makeOp({ id: 1 }));
    const db = createFakeDb(state);
    setupModules(db, 'token');

    const httpClient = require('./httpClient');
    httpClient.apiPutJson.mockResolvedValue({ ok: true, data: {} });

    const { pushQueue, trySyncLock, releaseSyncLock } = require('./pushQueue');

    expect(trySyncLock()).toBe(true);
    await pushQueue();
    expect(httpClient.apiPutJson).not.toHaveBeenCalled();

    releaseSyncLock();
    await pushQueue();
    expect(httpClient.apiPutJson).toHaveBeenCalledTimes(1);
  });
});
