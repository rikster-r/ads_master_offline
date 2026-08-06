import { resolveEntityServerId, getNonPrimaryReferencedRefs, getReferencedRefs } from './entityRefs';
import type { SqlExecutor, EntityRef } from '@/db/repositories/types';

function createFakeDb(serverIdsByKey: Record<string, number>): SqlExecutor {
  return {
    execAsync: jest.fn(),
    runAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (task) => task()),
    getAllAsync: jest.fn().mockResolvedValue([]),
    getFirstAsync: jest.fn(async (sql: string, params: unknown[]) => {
      const localId = params[0] as string;
      const table = sql.includes('houses')
        ? 'house'
        : sql.includes('organizations')
          ? 'organization'
          : 'employee';
      const key = `${table}:${localId}`;
      return key in serverIdsByKey ? { server_id: serverIdsByKey[key] } : { server_id: null };
    }),
  } as unknown as SqlExecutor;
}

describe('resolveEntityServerId', () => {
  it('returns the server_id when the entity is resolved', async () => {
    const db = createFakeDb({ 'house:h-1': 10 });

    const result = await resolveEntityServerId(db, 'house', 'h-1');

    expect(result).toBe(10);
  });

  it('returns null when the entity has no server_id yet', async () => {
    const db = createFakeDb({});

    const result = await resolveEntityServerId(db, 'house', 'h-1');

    expect(result).toBeNull();
  });

  it('reuses a cached resolution instead of querying again', async () => {
    const db = createFakeDb({ 'house:h-1': 10 });
    const cache = new Map<string, number>();

    await resolveEntityServerId(db, 'house', 'h-1', cache);
    await resolveEntityServerId(db, 'house', 'h-1', cache);

    expect(db.getFirstAsync).toHaveBeenCalledTimes(1);
  });

  it('populates the cache after a successful resolution', async () => {
    const db = createFakeDb({ 'house:h-1': 10 });
    const cache = new Map<string, number>();

    await resolveEntityServerId(db, 'house', 'h-1', cache);

    expect(cache.get('house:h-1')).toBe(10);
  });
});

describe('getNonPrimaryReferencedRefs', () => {
  it('keeps only refs whose local_id literally appears in endpoint_template or body_json', () => {
    const op = { endpoint_template: '/houses/h-1/organization', body_json: '{"organization_id":"org-1"}' };
    const affected: EntityRef[] = [
      { type: 'house', localId: 'h-1' },
      { type: 'organization', localId: 'org-1' },
      { type: 'employee', localId: 'emp-unrelated' },
    ];

    const result = getNonPrimaryReferencedRefs(op, affected);

    expect(result).toEqual([
      { type: 'house', localId: 'h-1' },
      { type: 'organization', localId: 'org-1' },
    ]);
  });
});

describe('getReferencedRefs', () => {
  it('includes the primary entity when includePrimary is true', () => {
    const op = {
      endpoint_template: '/houses/h-1/organization',
      body_json: '{"organization_id":"org-1"}',
      primary_entity_type: 'house' as const,
      primary_entity_local_id: 'h-1',
    };
    const affected: EntityRef[] = [{ type: 'organization', localId: 'org-1' }];

    const result = getReferencedRefs(op, affected, true);

    expect(result).toEqual([
      { type: 'house', localId: 'h-1' },
      { type: 'organization', localId: 'org-1' },
    ]);
  });

  it('excludes the primary entity when includePrimary is false', () => {
    const op = {
      endpoint_template: '/houses',
      body_json: '{}',
      primary_entity_type: 'house' as const,
      primary_entity_local_id: 'h-new',
    };
    const affected: EntityRef[] = [];

    const result = getReferencedRefs(op, affected, false);

    expect(result).toEqual([]);
  });
});
