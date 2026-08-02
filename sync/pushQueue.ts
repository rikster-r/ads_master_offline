// STUB — real FIFO/local_id-substitution/blocking logic is implemented in a
// later task. This file exists only so sync/queueOperation.ts (Task 14) has
// something to import and call; queueOperation's own tests mock/spy on
// pushQueue directly, so this stub's behavior is never exercised by them.
export async function pushQueue(): Promise<void> {
  // TODO: implemented in a later task.
}
