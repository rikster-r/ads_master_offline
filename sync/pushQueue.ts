import { getDb } from '@/db/client';
import type { SqlExecutor, EntityType, EntityRef } from '@/db/repositories/types';
import { apiPostJson, apiPutJson, apiDeleteJson, type ApiSendResult } from './httpClient';
import * as SecureStore from 'expo-secure-store';
import { refreshCounts } from './syncStatus';
import {
  ENTITY_TABLE,
  resolveEntityServerId,
  getReferencedRefs,
  recordEntityServerId,
  isEntityGoneForGood,
} from './entityRefs';

interface PendingOperationRow {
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

type FailureListener = (message: string) => void;
let failureListener: FailureListener | null = null;
export function setPushQueueFailureListener(listener: FailureListener | null): void {
  failureListener = listener;
}

let isRunning = false;

// Single-flight: expo-sqlite/этот процесс всегда один, персистентный лок не
// нужен — простой module-level флаг достаточен (см. спеку, "Single-flight").
//
// Этот лок — единственный на весь модуль синхронизации: syncCycle.ts
// (Pull, затем Push) переиспользует ИМЕННО эти trySyncLock/releaseSyncLock,
// а не собственный флаг (спека, "Не более одного цикла одновременно —
// переиспользуем существующий single-flight guard из pushQueue.ts"). Это
// гарантирует, что прямой fire-and-forget вызов pushQueue() из
// queueOperation.ts не может обогнать ещё не завершённую фазу Pull
// запущенного runSyncCycle() — он просто увидит лок занятым и станет no-op,
// а не отправит данные до resolveConflicts.
export function trySyncLock(): boolean {
  if (isRunning) return false;
  isRunning = true;
  return true;
}

export function releaseSyncLock(): void {
  isRunning = false;
}

export async function pushQueue(): Promise<void> {
  if (!trySyncLock()) return;
  try {
    await runPushQueuePass();
  } finally {
    releaseSyncLock();
  }
}

async function isBlockedByFailedCreate(
  db: SqlExecutor,
  entityType: EntityType,
  localId: string,
  resolvedThisPass: Map<string, number>,
): Promise<boolean> {
  const resolved = await resolveEntityServerId(db, entityType, localId, resolvedThisPass);
  if (resolved !== null) return false;

  // Не резолвится — либо create ещё pending (нормально, попробуем в
  // следующий раз без пометки failed), либо create уже провалился (тогда
  // блокируем явно).
  const createOp = await db.getFirstAsync<{ status: string }>(
    `SELECT status FROM pending_operations
     WHERE method = 'POST' AND primary_entity_type = ? AND primary_entity_local_id = ?
     ORDER BY created_at DESC LIMIT 1;`,
    [entityType, localId],
  );
  return createOp?.status === 'failed';
}

// Raw substring substitution (no word-boundary/regex matching) — safe ONLY
// because local_ids are UUIDs, which are never substrings of one another.
// If local_id generation ever changes to a non-collision-free scheme, this
// will silently corrupt unrelated endpoint/body text.
function substitute(text: string, localId: string, serverId: number, quoted: boolean): string {
  const needle = quoted ? `"${localId}"` : localId;
  return text.split(needle).join(String(serverId));
}

// Exported (in addition to being used internally by the guarded pushQueue()
// wrapper above) so syncCycle.ts can invoke the raw, unguarded push work
// directly — it acquires the shared lock itself via trySyncLock() before
// calling this, so going through the guarded pushQueue() wrapper here too
// would deadlock/no-op against its own already-held lock.
export async function runPushQueuePass(): Promise<void> {
  const db = await getDb();
  const token = await SecureStore.getItemAsync('authToken');
  if (!token) return;
  const apiUrl = process.env.EXPO_PUBLIC_API_URL as string;

  const ops = await db.getAllAsync<PendingOperationRow>(
    `SELECT * FROM pending_operations WHERE status = 'pending' ORDER BY created_at ASC;`,
    [],
  );

  const resolvedThisPass = new Map<string, number>();

  for (const op of ops) {
    const affected = JSON.parse(op.affected_entities) as EntityRef[];

    // Резолв (и, соответственно, блокировка по проваленному create) primary
    // требуется ВСЕГДА, кроме операций create (POST) — не через сканирование
    // текста для primary. Причина: у составных операций primary не обязан
    // быть адресуемой сущностью в URL/теле — например, EditOrganization.tsx
    // (Task 18) шлёт PUT /houses/{id}/organization с primaryEntity =
    // организация, но ни endpoint_template (адресует дом), ни body
    // (address/phones/schedule_id/employees, без id самой организации) нигде
    // не содержат текстом local_id организации. Если резолвить primary
    // только по факту вхождения текста, такая операция никогда не будет
    // проверена на блокировку — проваленный create организации не остановит
    // отправку PUT, который неизбежно упадёт на сервере (сущность не
    // найдена), и поскольку non-2xx/401/422 ответы (Task 13) классифицируются
    // как 'network' (прерывает весь проход, не помечает failed), эта
    // операция зависнет в голове очереди навсегда, блокируя вообще все
    // последующие операции.
    //
    // Для create (POST) собственный local_id primary исключается
    // безусловно — это создаваемая сущность, у которой server_id по
    // определению ещё нет, и в теле/URL её собственного запроса на создание
    // её же local_id никогда не упоминается (сервер сам присвоит id).
    // Требовать резолва primary для create заблокировало бы его самого себя
    // навечно ещё до первой отправки.
    //
    // Прочие ссылки (affected_entities) по-прежнему требуют резолва только
    // если их local_id реально встречается текстом в endpoint_template/
    // body_json этой операции — они не обязаны быть primary, чтобы иметь
    // значение (пример: house/employee ссылки в том же составном PUT выше).
    const referencedRefs = getReferencedRefs(op, affected, op.method !== 'POST');

    let blocked = false;
    for (const ref of referencedRefs) {
      if (await isBlockedByFailedCreate(db, ref.type, ref.localId, resolvedThisPass)) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      await db.runAsync(
        `UPDATE pending_operations SET status = 'failed', last_error = ? WHERE id = ?;`,
        ['blocked: parent create failed', op.id],
      );
      continue;
    }

    // Если хотя бы одна ссылка ещё не резолвится (create ещё pending, не
    // failed) — пропускаем эту операцию в этом проходе, но не помечаем
    // failed. FIFO-порядок гарантирует, что при обычном ходе событий create
    // уже был обработан раньше в этом же цикле (см. resolvedThisPass) — сюда
    // попадаем только если create ещё не дошёл до сервера (например,
    // предыдущая операция в очереди сама прервала проход по 401/сети).
    //
    // Исключение — сущность, которая уже никогда не зарезолвится: её строки
    // локально нет (удалена, в т.ч. каскадом родителя) и create для неё в
    // очереди нет. Такая операция устарела — адресовать на сервере нечего, —
    // и без удаления она висела бы pending вечно.
    let allResolved = true;
    let obsolete = false;
    const resolutions: { localId: string; serverId: number }[] = [];
    for (const ref of referencedRefs) {
      const serverId = await resolveEntityServerId(db, ref.type, ref.localId, resolvedThisPass);
      if (serverId === null) {
        allResolved = false;
        obsolete = await isEntityGoneForGood(db, ref.type, ref.localId);
        break;
      }
      resolutions.push({ localId: ref.localId, serverId });
    }
    if (obsolete) {
      await db.runAsync(`DELETE FROM pending_operations WHERE id = ?;`, [op.id]);
      await refreshCounts(db);
      continue;
    }
    if (!allResolved) continue;

    let endpoint = op.endpoint_template;
    let body = op.body_json;
    for (const { localId, serverId } of resolutions) {
      endpoint = substitute(endpoint, localId, serverId, false);
      body = substitute(body, localId, serverId, true);
    }

    const url = `${apiUrl}${endpoint}`;
    const parsedBody = op.method === 'DELETE' ? undefined : JSON.parse(body);

    const result: ApiSendResult<{ id?: number; updated_at?: string }> =
      op.method === 'POST'
        ? await apiPostJson(url, token, parsedBody)
        : op.method === 'PUT'
          ? await apiPutJson(url, token, parsedBody)
          : await apiDeleteJson(url, token);

    // 404 на DELETE — сущности на сервере уже нет (например, её удалил
    // другой пользователь): цель операции достигнута. Иначе она, как любой
    // non-2xx, прерывала бы проход и навсегда блокировала всю очередь.
    const alreadyDeleted =
      op.method === 'DELETE' && !result.ok && result.kind === 'network' && result.status === 404;

    if (result.ok || alreadyDeleted) {
      const data = result.ok ? result.data : undefined;
      const table = ENTITY_TABLE[op.primary_entity_type];
      const newServerId = op.method === 'POST' ? (data?.id ?? null) : null;

      // Тот же приём, что и в queueOperation (Task 14): запись server_id и
      // удаление отправленной строки из очереди — в одной транзакции. Если
      // приложение убьют между этими записями, следующий проход иначе нашёл
      // бы ту же операцию всё ещё pending, но уже с записанным server_id — и
      // отправил бы тот же POST повторно, получив либо дубликат сущности на
      // сервере, либо SQLITE_CONSTRAINT на втором присвоении server_id
      // (колонка UNIQUE).
      //
      // dirty очищается ПОСЛЕ удаления текущей строки и только если для той
      // же сущности (primary_entity_type/primary_entity_local_id) не
      // осталось ДРУГИХ активных операций — 'pending' ИЛИ 'failed'. Ранее
      // 'failed' сознательно не считался блокирующим (терминальная 422
      // рассматривалась как инертный артефакт без способа на неё повлиять).
      // Теперь способ есть: sync/failedOperations.ts's discardFailedOperation
      // даёт пользователю явно разрешить проваленную операцию (retry через
      // повторное редактирование или полный отказ). Пока проваленная правка
      // не разрешена явно, сущность обязана оставаться dirty — иначе она
      // выглядела бы "полностью синхронизированной" при том, что часть её
      // локальных изменений никогда не долетела до сервера и рискует быть
      // молча перезаписана следующим Pull (для домов) или просто зависнуть
      // невидимо (для организаций/сотрудников) — см. design spec, §1.
      await db.withTransactionAsync(async () => {
        if (newServerId != null) {
          await db.runAsync(`UPDATE ${table} SET server_id = ? WHERE local_id = ?;`, [
            newServerId,
            op.primary_entity_local_id,
          ]);
          // The row may already be gone (created offline, then deleted
          // before this POST went out) — the queued DELETE still needs the id.
          await recordEntityServerId(db, op.primary_entity_type, op.primary_entity_local_id, newServerId);
        }
        await db.runAsync(`DELETE FROM pending_operations WHERE id = ?;`, [op.id]);

        // `AND id != ?` is a defensive filter, not a load-bearing dependency
        // on the DELETE above having already run: it makes this query
        // correct regardless of statement order, so a future refactor that
        // moves this check before the DELETE (or removes the DELETE-first
        // ordering entirely) can't reintroduce the current op's own row as a
        // false "other active operation" and get an entity stuck dirty=1
        // forever.
        const otherActive = await db.getFirstAsync<{ id: number }>(
          `SELECT id FROM pending_operations
           WHERE primary_entity_type = ? AND primary_entity_local_id = ? AND status IN ('pending', 'failed') AND id != ?
           LIMIT 1;`,
          [op.primary_entity_type, op.primary_entity_local_id, op.id],
        );
        if (!otherActive) {
          await db.runAsync(`UPDATE ${table} SET dirty = 0 WHERE local_id = ?;`, [
            op.primary_entity_local_id,
          ]);
        }

        // Only for direct house ops whose 2xx response actually carries the house's
        // fresh updated_at (POST/PUT/DELETE /houses directly) — composite ops like
        // PUT /houses/{id}/organization don't return this and are skipped; this is
        // an accepted, documented limitation (design spec, "Известные ограничения",
        // item 5), not something this task fixes.
        if (op.primary_entity_type === 'house' && data?.updated_at) {
          const newUpdatedAt = data.updated_at as string;
          await db.runAsync(`UPDATE houses SET server_updated_at = ? WHERE local_id = ?;`, [
            newUpdatedAt,
            op.primary_entity_local_id,
          ]);

          const siblings = await db.getAllAsync<{ id: number; affected_entities: string }>(
            `SELECT id, affected_entities FROM pending_operations
             WHERE status = 'pending' AND id != ? AND affected_entities LIKE ?;`,
            [op.id, `%"localId":"${op.primary_entity_local_id}"%`],
          );
          for (const sibling of siblings) {
            const refs = JSON.parse(sibling.affected_entities) as EntityRef[];
            let changed = false;
            for (const ref of refs) {
              if (ref.type === 'house' && ref.localId === op.primary_entity_local_id && ref.baseUpdatedAt) {
                ref.baseUpdatedAt = newUpdatedAt;
                changed = true;
              }
            }
            if (changed) {
              await db.runAsync(`UPDATE pending_operations SET affected_entities = ? WHERE id = ?;`, [
                JSON.stringify(refs),
                sibling.id,
              ]);
            }
          }
        }
      });

      if (newServerId != null) {
        resolvedThisPass.set(`${op.primary_entity_type}:${op.primary_entity_local_id}`, newServerId);
      }
      await refreshCounts(db);
      continue;
    }

    if (result.kind === '422') {
      await db.runAsync(
        `UPDATE pending_operations SET status = 'failed', last_error = ? WHERE id = ?;`,
        [result.error, op.id],
      );
      failureListener?.(`Не удалось сохранить изменения. Попробуйте ещё раз позже.`);
      await refreshCounts(db);
      continue;
    }

    // 401 или сетевая ошибка — прерываем весь проход, оставляя эту и все
    // последующие операции pending для следующего триггера.
    return;
  }
}
