import { getFailedOperations, discardFailedOperation } from './failedOperations';
import type { SqlExecutor } from '@/db/repositories/types';

function createFakeDb(overrides: Record<string, unknown> = {}): SqlExecutor {
  return {
    execAsync: jest.fn(),
    runAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (task) => task()),
    getAllAsync: jest.fn().mockResolvedValue([]),
    getFirstAsync: jest.fn().mockResolvedValue(null),
    ...overrides,
  } as unknown as SqlExecutor;
}

describe('getFailedOperations', () => {
  it('resolves a house label from full_address', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 1,
          method: 'PUT',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-1',
          last_error: 'Validation failed',
          endpoint_template: '/houses/h-1/info',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM')) return { server_id: 10 }; // resolvable
        if (sql.includes('FROM houses'))
          return { full_address: 'ул. Ленина, 5', city: 'Москва', street: '', number: '' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result).toEqual([
      {
        id: 1,
        type: 'house',
        method: 'PUT',
        localId: 'h-1',
        lastError: 'Validation failed',
        label: 'ул. Ленина, 5',
        allReferencedResolved: true,
        parentOrganizationLocalId: null,
      },
    ]);
  });

  it('falls back to city/street/number when a house has no full_address', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 1,
          method: 'PUT',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-1',
          last_error: null,
          endpoint_template: '/houses/h-1/info',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM')) return { server_id: 10 };
        if (sql.includes('FROM houses'))
          return { full_address: '', city: 'Москва', street: 'ул. Ленина', number: '5' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].label).toBe('Москва, ул. Ленина, 5');
  });

  it('resolves an organization label from name', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 1,
          method: 'PUT',
          primary_entity_type: 'organization',
          primary_entity_local_id: 'org-1',
          last_error: 'boom',
          endpoint_template: '/organizations/org-1',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'organization', localId: 'org-1' }]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM')) return { server_id: 10 };
        if (sql.includes('FROM organizations')) return { name: 'ООО Ромашка' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].label).toBe('ООО Ромашка');
    expect(result[0].parentOrganizationLocalId).toBeNull();
  });

  it('resolves an employee label from full_name and its parent organization local_id', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 1,
          method: 'PUT',
          primary_entity_type: 'employee',
          primary_entity_local_id: 'emp-1',
          last_error: 'boom',
          endpoint_template: '/employees/emp-1',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'employee', localId: 'emp-1' }]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM')) return { server_id: 10 };
        if (sql.includes('FROM employees'))
          return { full_name: 'Иванов И.И.', organization_local_id: 'org-1' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].label).toBe('Иванов И.И.');
    expect(result[0].parentOrganizationLocalId).toBe('org-1');
  });

  it('drops a row whose primary entity no longer exists locally', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 1,
          method: 'PUT',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-gone',
          last_error: null,
          endpoint_template: '/houses/h-gone/info',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-gone' }]),
        },
      ]),
      getFirstAsync: jest.fn().mockResolvedValue(null), // entity join finds nothing
    });

    const result = await getFailedOperations(db);

    expect(result).toEqual([]);
  });

  it('keeps a failed DELETE row whose primary entity is already gone locally, with a fallback label', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 5,
          method: 'DELETE',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-deleted',
          last_error: 'Server rejected delete: 422',
          endpoint_template: '/houses/h-deleted',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-deleted' }]),
        },
      ]),
      getFirstAsync: jest.fn().mockResolvedValue(null), // entity row was already removed optimistically
    });

    const result = await getFailedOperations(db);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 5,
      type: 'house',
      method: 'DELETE',
      localId: 'h-deleted',
      lastError: 'Server rejected delete: 422',
      parentOrganizationLocalId: null,
    });
    expect(result[0].label).toEqual(expect.stringContaining('удал'));
  });

  it('sets allReferencedResolved to false when a non-primary referenced entity has no server_id', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 2,
          method: 'PUT',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-1',
          last_error: null,
          endpoint_template: '/houses/h-1/organization',
          body_json: '{"organization_id":"org-1"}',
          affected_entities: JSON.stringify([
            { type: 'house', localId: 'h-1' },
            { type: 'organization', localId: 'org-1' },
          ]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM organizations')) return { server_id: null };
        if (sql.includes('SELECT server_id FROM houses')) return { server_id: 10 };
        if (sql.includes('FROM houses'))
          return { full_address: 'addr', city: '', street: '', number: '' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].allReferencedResolved).toBe(false);
  });

  it('sets allReferencedResolved to false when the primary entity itself has no server_id (blocked by its own unresolved create)', async () => {
    const db = createFakeDb({
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 3,
          method: 'PUT',
          primary_entity_type: 'house',
          primary_entity_local_id: 'h-1',
          last_error: null,
          endpoint_template: '/houses/h-1/info',
          body_json: '{}',
          affected_entities: JSON.stringify([{ type: 'house', localId: 'h-1' }]),
        },
      ]),
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT server_id FROM houses')) return { server_id: null }; // primary's own create never synced
        if (sql.includes('FROM houses'))
          return { full_address: 'addr', city: '', street: '', number: '' };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].allReferencedResolved).toBe(false);
  });
});

describe('discardFailedOperation', () => {
  // Some tests below (the POST/cascade-delete ones) use jest.doMock to
  // substitute a fake repository module for just that one test. Cleanup
  // lives here, not as the last line of each test body, so a mock can never
  // leak into later tests even if an earlier assertion in the same test
  // throws first.
  afterEach(() => {
    jest.dontMock('@/db/repositories/housesRepository');
    jest.dontMock('@/db/repositories/organizationsRepository');
    jest.dontMock('./fileCache');
  });

  function createDiscardFakeDb(overrides: Record<string, unknown> = {}): SqlExecutor & {
    deletedOpIds: number[];
    runCalls: { sql: string; params: unknown[] }[];
  } {
    const deletedOpIds: number[] = [];
    const runCalls: { sql: string; params: unknown[] }[] = [];
    const runAsync = jest.fn(async (sql: string, params: unknown[]) => {
      runCalls.push({ sql, params });
      if (sql.includes('DELETE FROM pending_operations WHERE id = ?')) {
        deletedOpIds.push(params[0] as number);
      }
      return { changes: 1, lastInsertRowId: 1 };
    });
    return {
      execAsync: jest.fn(),
      runAsync,
      withTransactionAsync: jest.fn(async (task) => task()),
      getAllAsync: jest.fn().mockResolvedValue([]),
      getFirstAsync: jest.fn().mockResolvedValue(null),
      deletedOpIds,
      runCalls,
      ...overrides,
    } as unknown as SqlExecutor & { deletedOpIds: number[]; runCalls: { sql: string; params: unknown[] }[] };
  }

  it('a resolved PUT/DELETE failure: deletes the op and clears dirty when nothing else remains active for the entity', async () => {
    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'PUT', primary_entity_type: 'organization', primary_entity_local_id: 'org-1' };
        if (sql.includes("status IN ('pending', 'failed')")) return null; // nothing else active
        return null;
      }),
    });

    await discardFailedOperation(db, 42);

    expect(db.deletedOpIds).toContain(42);
    expect(db.runCalls.some((c) => c.sql.includes('UPDATE organizations SET dirty = 0'))).toBe(true);
  });

  it('a resolved PUT/DELETE failure: does NOT clear dirty when another active op remains for the entity', async () => {
    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'PUT', primary_entity_type: 'organization', primary_entity_local_id: 'org-1' };
        if (sql.includes("status IN ('pending', 'failed')")) return { id: 99 }; // still active
        return null;
      }),
    });

    await discardFailedOperation(db, 42);

    expect(db.runCalls.some((c) => c.sql.includes('UPDATE organizations SET dirty = 0'))).toBe(false);
  });

  it('a resolved PUT failure on a house: clears server_updated_at to NULL so the next Pull re-fetches it', async () => {
    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'PUT', primary_entity_type: 'house', primary_entity_local_id: 'h-1' };
        return null;
      }),
    });

    await discardFailedOperation(db, 42);

    expect(
      db.runCalls.some(
        (c) =>
          c.sql.includes('UPDATE houses SET server_updated_at = NULL') &&
          (c.params as unknown[])[0] === 'h-1',
      ),
    ).toBe(true);
  });

  it('a resolved PUT failure on an organization: does NOT touch server_updated_at (organizations self-heal via Pull already)', async () => {
    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'PUT', primary_entity_type: 'organization', primary_entity_local_id: 'org-1' };
        return null;
      }),
    });

    await discardFailedOperation(db, 42);

    expect(db.runCalls.some((c) => c.sql.includes('server_updated_at'))).toBe(false);
  });

  it('a failed POST (house create): cascade-deletes the orphaned house and purges sibling pending ops referencing it', async () => {
    const removedLocalIds: string[] = [];
    jest.doMock('@/db/repositories/housesRepository', () => ({
      removeHouseCascade: jest.fn(async (_db: unknown, localId: string) => {
        removedLocalIds.push(localId);
        return ['file:///cache/stale.jpg'];
      }),
    }));
    jest.resetModules();
    const { discardFailedOperation: discard } = require('./failedOperations');

    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'POST', primary_entity_type: 'house', primary_entity_local_id: 'h-orphan' };
        return null;
      }),
      getAllAsync: jest.fn(async (sql: string) => {
        if (sql.includes("status = 'pending'")) {
          return [
            {
              id: 7,
              affected_entities: JSON.stringify([{ type: 'house', localId: 'h-orphan' }]),
            },
            {
              id: 8,
              affected_entities: JSON.stringify([{ type: 'house', localId: 'unrelated' }]),
            },
          ];
        }
        return [];
      }),
    });

    await discard(db, 42);

    expect(removedLocalIds).toEqual(['h-orphan']);
    // The sibling referencing the deleted house (id 7) is purged; the
    // unrelated one (id 8) is left alone.
    expect(db.deletedOpIds).toEqual(expect.arrayContaining([42, 7]));
    expect(db.deletedOpIds).not.toContain(8);
  });

  it('a failed POST (house create): calls cleanupStaleFiles with the cascade-deleted house_files paths', async () => {
    jest.doMock('@/db/repositories/housesRepository', () => ({
      removeHouseCascade: jest.fn().mockResolvedValue(['file:///cache/stale.jpg']),
    }));
    const mockCleanup = jest.fn();
    jest.doMock('./fileCache', () => ({ cleanupStaleFiles: mockCleanup }));
    jest.resetModules();
    const { discardFailedOperation: discard } = require('./failedOperations');

    const db = createDiscardFakeDb({
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql.includes('FROM pending_operations WHERE id'))
          return { method: 'POST', primary_entity_type: 'house', primary_entity_local_id: 'h-orphan' };
        return null;
      }),
    });

    await discard(db, 42);

    expect(mockCleanup).toHaveBeenCalledWith(['file:///cache/stale.jpg']);
  });
});
