// The share of a pool (platform-share.ts): whoever gives up, at any moment, gives back twice or gets
// no connection, no turn is lost and none is given twice. A stand-in for the driver's pool: no
// database.
import { describe, expect, it } from 'vitest';
import type { LeasingPool } from '../src/platform-api.ts';
import { shareOf } from '../src/platform-share.ts';

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A pool that gives each connection after `wait()` ms, or fails, and counts what is out. */
function pool(wait: () => number, fails: () => 'at once' | 'later' | null = () => null) {
  const seen = { asked: 0, out: 0, most: 0, returned: 0 };
  const reserve = () => {
    seen.asked += 1;
    const how = fails();
    if (how === 'at once') throw new Error('refused at once');
    let cancelled = false;
    const lease = pause(wait()).then(() => {
      if (cancelled) throw new Error('cancelled');
      if (how) throw new Error('refused');
      seen.out += 1;
      seen.most = Math.max(seen.most, seen.out);
      return {
        release() {
          seen.out -= 1;
          seen.returned += 1;
        },
      };
    });
    return Object.assign(lease, {
      cancel: async () => {
        cancelled = true;
      },
    });
  };
  return { seen, pool: { reserve } as unknown as LeasingPool };
}

describe('shareOf', () => {
  it('gives out at most its share, in order of arrival', async () => {
    const { seen, pool: whole } = pool(() => 1);
    const share = shareOf(whole, 2);
    const order: number[] = [];
    await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const conn = await share.reserve();
        order.push(i);
        await pause(2);
        conn.release();
        conn.release();
      }),
    );
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(seen).toEqual({ asked: 10, out: 0, most: 2, returned: 10 });
  });

  it('one that gives up in the moment of its turn does not ask the pool, and the next one goes', async () => {
    const { seen, pool: whole } = pool(() => 1);
    const share = shareOf(whole, 1);
    const first = share.reserve();
    void first.cancel();
    await expect(first).rejects.toThrow('given up');
    expect(seen.asked).toBe(0);

    const held = await share.reserve();
    const behind = share.reserve();
    const last = share.reserve();
    // Its turn comes with this, and it gives up before it could take it.
    held.release();
    void behind.cancel();
    await expect(behind).rejects.toThrow('given up');
    (await last).release();
    expect(seen).toEqual({ asked: 2, out: 0, most: 1, returned: 2 });
  });

  it('keeps every turn over any mix of failures, late cancels and double releases', async () => {
    const { seen, pool: whole } = pool(
      () => Math.random() * 4,
      () => (Math.random() < 0.1 ? 'at once' : Math.random() < 0.1 ? 'later' : null),
    );
    const share = shareOf(whole, 2);
    let got = 0;
    const one = async (): Promise<void> => {
      await pause(Math.random() * 200);
      const lease = share.reserve();
      const early = Math.random();
      if (early < 0.1) void lease.cancel();
      else if (early < 0.3) setTimeout(() => void lease.cancel(), Math.random() * 30);
      try {
        const conn = await lease;
        got += 1;
        await pause(Math.random() * 2);
        conn.release();
        conn.release();
      } catch {
        // Given up or refused.
      }
    };
    await Promise.all(Array.from({ length: 400 }, one));
    expect(got).toBeGreaterThan(50);
    expect(seen.most).toBe(2);
    expect(seen.out).toBe(0);
    // Both turns are there still: two are out at once, and a third waits.
    const both: { release(): void }[] = [];
    while (both.length < 2) {
      const conn = await share.reserve().catch(() => null);
      if (conn) both.push(conn);
    }
    const third = share.reserve();
    const asked = seen.asked;
    await pause(10);
    expect(seen.asked).toBe(asked);
    expect(seen.out).toBe(2);
    void third.cancel();
    await expect(third).rejects.toThrow('given up');
    for (const conn of both) conn.release();
  });
});
