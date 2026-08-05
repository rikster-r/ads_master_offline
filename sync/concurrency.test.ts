import { mapWithConcurrency, createMutex } from './concurrency';

describe('mapWithConcurrency', () => {
  it('returns results in input order even when tasks resolve out of order', async () => {
    const delays = [30, 10, 20];
    const result = await mapWithConcurrency(delays, 3, (ms) => {
      return new Promise<number>((resolve) => setTimeout(() => resolve(ms), ms));
    });

    expect(result).toEqual([30, 10, 20]);
  });

  it('never runs more than `concurrency` tasks at the same time', async () => {
    let active = 0;
    let maxActive = 0;
    const items = Array.from({ length: 10 }, (_, i) => i);

    await mapWithConcurrency(items, 3, async (i) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return i;
    });

    expect(maxActive).toBeLessThanOrEqual(3);
    expect(maxActive).toBeGreaterThan(1); // proves it actually parallelizes, not accidentally serial
  });

  it('propagates a task error', async () => {
    await expect(
      mapWithConcurrency([1, 2, 3], 2, async (i) => {
        if (i === 2) throw new Error('boom');
        return i;
      }),
    ).rejects.toThrow('boom');
  });

  it('caps concurrency at the item count when concurrency exceeds it', async () => {
    const result = await mapWithConcurrency([1, 2], 10, async (i) => i * 2);
    expect(result).toEqual([2, 4]);
  });

  it('lets already-in-flight items finish (side effects included) instead of abandoning them when a sibling throws', async () => {
    const completed: number[] = [];
    const items = [1, 2, 3, 4];

    await expect(
      mapWithConcurrency(items, 4, async (i) => {
        if (i === 1) throw new Error('boom'); // rejects immediately, before siblings finish their delay
        await new Promise((resolve) => setTimeout(resolve, 10));
        completed.push(i);
        return i;
      }),
    ).rejects.toThrow('boom');

    // Items 2-4 were already in flight (all 4 workers start immediately,
    // concurrency === items.length) when item 1 rejected — they must still
    // be allowed to finish, not get silently dropped.
    expect(completed.sort()).toEqual([2, 3, 4]);
  });

  it('stops starting new items once an earlier one has failed', async () => {
    const started: number[] = [];
    const items = [1, 2, 3, 4, 5];

    await expect(
      mapWithConcurrency(items, 1, async (i) => {
        started.push(i);
        if (i === 2) throw new Error('boom');
        return i;
      }),
    ).rejects.toThrow('boom');

    // concurrency=1 is strictly sequential, so nothing after the failure
    // should ever have been started.
    expect(started).toEqual([1, 2]);
  });
});

describe('createMutex', () => {
  it('never overlaps two locked callbacks', async () => {
    const withLock = createMutex();
    let active = 0;
    let sawOverlap = false;

    const run = (id: number) =>
      withLock(async () => {
        active++;
        if (active > 1) sawOverlap = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        return id;
      });

    await Promise.all([run(1), run(2), run(3)]);

    expect(sawOverlap).toBe(false);
  });

  it('runs callbacks in call order', async () => {
    const withLock = createMutex();
    const order: number[] = [];

    await Promise.all([
      withLock(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        order.push(1);
      }),
      withLock(async () => {
        order.push(2);
      }),
      withLock(async () => {
        order.push(3);
      }),
    ]);

    expect(order).toEqual([1, 2, 3]);
  });

  it('keeps processing queued callbacks after one rejects', async () => {
    const withLock = createMutex();

    const first = withLock(async () => {
      throw new Error('boom');
    });
    const second = withLock(async () => 'ok');

    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe('ok');
  });
});
