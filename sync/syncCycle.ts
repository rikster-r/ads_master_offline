import { pullSync, type PullSyncDeps } from './pullSync';
import { pushQueue } from './pushQueue';

let isRunning = false;

export async function runSyncCycle(deps: PullSyncDeps): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  try {
    await pullSync(deps);
    await pushQueue();
  } finally {
    isRunning = false;
  }
}
