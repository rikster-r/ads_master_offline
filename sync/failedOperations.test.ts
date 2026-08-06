import { getFailedOperations } from './failedOperations';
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
        if (sql.includes('FROM houses'))
          return { full_address: 'ул. Ленина, 5', city: 'Москва', street: '', number: '' };
        return { server_id: 10 }; // resolvable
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
        if (sql.includes('FROM houses'))
          return { full_address: '', city: 'Москва', street: 'ул. Ленина', number: '5' };
        return { server_id: 10 };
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
        if (sql.includes('FROM organizations')) return { name: 'ООО Ромашка' };
        return { server_id: 10 };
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
        if (sql.includes('FROM employees'))
          return { full_name: 'Иванов И.И.', organization_local_id: 'org-1' };
        return { server_id: 10 };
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
      getFirstAsync: jest.fn(async (sql: string, params: unknown[]) => {
        if (sql.includes('FROM houses'))
          return { full_address: 'addr', city: '', street: '', number: '' };
        if (sql.includes('server_id') && sql.includes('organizations')) return { server_id: null };
        if (sql.includes('server_id') && sql.includes('houses')) return { server_id: 10 };
        return null;
      }),
    });

    const result = await getFailedOperations(db);

    expect(result[0].allReferencedResolved).toBe(false);
  });
});
