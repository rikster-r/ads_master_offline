import { useCallback } from 'react';
import { Alert } from 'react-native';
import { queueOperation } from '@/sync/queueOperation';
import type { SqlExecutor, EntityType } from '@/db/repositories/types';

// Shared by the ~6 "delete this entity" call sites introduced across Chunk 4
// (houses, organizations, employees — both their live detail/edit screens and
// a couple of not-yet-wired-up card components). Every one of them showed the
// same confirmation Alert, queued the same shape of DELETE operation, and
// handled failure the same generic way; only the copy, the entity type, the
// endpoint, the local-write cascade, and what happens after success actually
// differed. This hook centralizes everything except those genuine
// differences.
export interface UseQueuedDeleteOptions {
  entityType: EntityType;
  confirmTitle: string;
  confirmMessage: string;
  failureMessage: string;
}

// What the caller resolves once the user has confirmed the deletion. Built
// lazily (inside a callback) rather than passed as plain values up front so
// that a call site's own "entity not actually loaded" guard — e.g.
// `if (!house) throw new Error('Дом не загружен')` — keeps running at the
// exact same point in time it used to: after the user taps "Удалить", inside
// the try/catch, not before the confirmation Alert is even shown. This also
// preserves each call site's existing TypeScript narrowing of its (possibly
// undefined) entity, since the guard and the code that dereferences the
// entity now live in the same closure, same as before extraction.
export interface QueuedDeleteTarget {
  localId: string;
  endpointTemplate: string;
  applyLocally: (db: SqlExecutor) => Promise<void>;
  baseUpdatedAt?: string;
}

export interface UseQueuedDeleteResult {
  confirmDelete: (
    resolveTarget: () => QueuedDeleteTarget,
    onSuccess: () => void | Promise<void>,
  ) => void;
}

export function useQueuedDelete(
  options: UseQueuedDeleteOptions,
): UseQueuedDeleteResult {
  const { entityType, confirmTitle, confirmMessage, failureMessage } = options;

  const confirmDelete = useCallback(
    (
      resolveTarget: () => QueuedDeleteTarget,
      onSuccess: () => void | Promise<void>,
    ) => {
      Alert.alert(confirmTitle, confirmMessage, [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            try {
              const { localId, endpointTemplate, applyLocally, baseUpdatedAt } =
                resolveTarget();

              await queueOperation({
                primaryEntity: { type: entityType, localId },
                affectedEntities: [
                  {
                    type: entityType,
                    localId,
                    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
                  },
                ],
                method: 'DELETE',
                endpointTemplate,
                // No request body for a DELETE — queueOperation stores
                // JSON.stringify(body ?? {}) so `undefined` here is safe and
                // ends up as '{}' in pending_operations.body_json.
                body: undefined,
                applyLocally,
              });

              await onSuccess();
            } catch (err) {
              Alert.alert('Ошибка', failureMessage);
              console.error('Delete error:', err);
            }
          },
        },
      ]);
    },
    [entityType, confirmTitle, confirmMessage, failureMessage],
  );

  return { confirmDelete };
}
