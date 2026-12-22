// T06AS05: the shared heads of the change feed (docs/design/part-06.md 2.3, 4.1 `heads.ts`). Every
// case takes its own `createFeedHeads` instance with an injected clock and read (never the
// process's one), so nothing here depends on the database or on another file.
import type { TenantDb } from '@erp/db';
import { describe, expect, it } from 'vitest';
import {
  createFeedHeads,
  FEED_EPOCH_MS,
  FEED_HEADS_MAX,
  FEED_HEADS_MS,
  type FeedHeadsRead,
} from '../../src/feed/heads.ts';

const DB = 'main';
const T1 = '0190d6a0-0000-7000-8000-0000000000b1';
const T2 = '0190d6a0-0000-7000-8000-0000000000b2';

/** A read that answers the queued results in order and records the `fromTxid` of each call. */
function scripted(results: { horizon: bigint; heads: [string, bigint][] }[]) {
  const calls: (bigint | null)[] = [];
  const read: FeedHeadsRead = async (_databaseId, fromTxid) => {
    calls.push(fromTxid);
    const next = results.shift();
    if (!next) throw new Error('no more reads scripted');
    return { horizon: next.horizon, heads: new Map(next.heads) };
  };
  return { read, calls };
}

describe('FeedHeads', () => {
  it('makes one read for ten concurrent fresh calls, and they all see it', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const heads = createFeedHeads({
      now: () => 0,
      read: async () => {
        reads += 1;
        await gate;
        return { horizon: 100n, heads: new Map([[T1, 90n]]) };
      },
    });
    const all = Promise.all(Array.from({ length: 10 }, () => heads.fresh(DB)));
    release();
    const views = await all;
    expect(reads).toBe(1);
    for (const view of views) {
      expect(view?.horizon).toBe(100n);
      expect(view?.heads.get(T1)).toBe(90n);
    }
  });

  it('reads at most once per FEED_HEADS_MS, only when asked, from the last horizon', async () => {
    let clock = 10_000;
    const { read, calls } = scripted([
      { horizon: 100n, heads: [[T1, 90n]] },
      { horizon: 120n, heads: [[T1, 110n]] },
    ]);
    const heads = createFeedHeads({ now: () => clock, read });
    expect((await heads.fresh(DB))?.base).toBe(100n);
    clock += FEED_HEADS_MS - 1;
    expect((await heads.fresh(DB))?.horizon).toBe(100n);
    expect(calls).toEqual([null]);
    clock += 1;
    const view = await heads.fresh(DB);
    expect(calls).toEqual([null, 100n]);
    expect(view).toMatchObject({ base: 100n, horizon: 120n });
    expect(view?.heads.get(T1)).toBe(110n);
  });

  it('merges a refresh, keeping the higher head of each tenant, and notes when a head rose', async () => {
    let clock = 0;
    const { read } = scripted([
      { horizon: 100n, heads: [[T1, 90n]] },
      { horizon: 130n, heads: [[T2, 120n]] },
      { horizon: 140n, heads: [[T1, 80n]] },
    ]);
    const heads = createFeedHeads({ now: () => clock, read });
    const first = await heads.fresh(DB);
    expect(first?.changedAt(T1)).toBe(0);
    clock = 5_000;
    const second = await heads.fresh(DB);
    expect(second?.heads.get(T1)).toBe(90n);
    expect(second?.heads.get(T2)).toBe(120n);
    expect(second?.changedAt(T2)).toBe(5_000);
    expect(second?.changedAt(T1)).toBe(0);
    clock = 7_000;
    const third = await heads.fresh(DB);
    // A lower tick never lowers a head, nor counts as a change.
    expect(third?.heads.get(T1)).toBe(90n);
    expect(third?.changedAt(T1)).toBe(0);
    expect(heads.headOf(T1)).toBe(90n);
    expect(heads.headOf(T2)).toBe(120n);
    expect(heads.headOf('0190d6a0-0000-7000-8000-0000000000ff')).toBeNull();
  });

  it('a horizon lower than the last one (a restore) empties the map and sets base again', async () => {
    let clock = 0;
    const { read } = scripted([
      { horizon: 500n, heads: [[T1, 490n]] },
      { horizon: 300n, heads: [[T2, 499n]] },
      { horizon: 310n, heads: [[T2, 305n]] },
    ]);
    const heads = createFeedHeads({ now: () => clock, read });
    await heads.fresh(DB);
    heads.rememberEpoch(DB, T1, 1);
    clock = 2_000;
    const back = await heads.fresh(DB);
    expect(back).toMatchObject({ base: 300n, horizon: 300n, baseAt: 2_000 });
    expect(back?.heads.size).toBe(0);
    expect(heads.headOf(T1)).toBeNull();
    // Every tenant counts as changed when base was set again.
    expect(back?.changedAt(T1)).toBe(2_000);
    clock = 4_000;
    const after = await heads.fresh(DB);
    expect(after?.heads.get(T2)).toBe(305n);
    // The kept epochs went with the rest: the next epoch is read through the tenant.
    let epochReads = 0;
    const db = {
      tenantId: T1,
      read: async () => {
        epochReads += 1;
        return { epoch: 2, horizon: 0n, rows: [], overflow: false };
      },
    } as unknown as TenantDb;
    expect(await heads.epochOf(DB, db)).toBe(2);
    expect(epochReads).toBe(1);
  });

  it(`above ${FEED_HEADS_MAX} tenants: base = horizon and the map is emptied`, async () => {
    const many = (count: number, txid: bigint): [string, bigint][] =>
      Array.from({ length: count }, (_, i) => [`tenant-${i}`, txid]);
    let clock = 0;
    const { read } = scripted([
      { horizon: 100n, heads: many(FEED_HEADS_MAX, 90n) },
      { horizon: 200n, heads: [[T1, 150n]] },
    ]);
    const heads = createFeedHeads({ now: () => clock, read });
    const full = await heads.fresh(DB);
    expect(full?.heads.size).toBe(FEED_HEADS_MAX);
    expect(full?.base).toBe(100n);
    clock = 1_000;
    const over = await heads.fresh(DB);
    expect(over).toMatchObject({ base: 200n, horizon: 200n, baseAt: 1_000 });
    expect(over?.heads.size).toBe(0);
  });

  it('a new instance reads again; a failed read keeps the old memory and answers null', async () => {
    let clock = 0;
    let fail = false;
    let reads = 0;
    const read: FeedHeadsRead = async () => {
      reads += 1;
      if (fail) throw new Error('database down');
      return { horizon: 100n + BigInt(reads), heads: new Map([[T1, 50n + BigInt(reads)]]) };
    };
    const one = createFeedHeads({ now: () => clock, read });
    await one.fresh(DB);
    const other = createFeedHeads({ now: () => clock, read });
    await other.fresh(DB);
    expect(reads).toBe(2);

    fail = true;
    clock = FEED_HEADS_MS;
    expect(await one.fresh(DB)).toBeNull();
    expect(reads).toBe(3);
    // The memory is as it was: the same head, and no second try within FEED_HEADS_MS.
    expect(one.headOf(T1)).toBe(51n);
    expect(await one.fresh(DB)).toBeNull();
    expect(reads).toBe(3);

    fail = false;
    clock = 2 * FEED_HEADS_MS;
    const back = await one.fresh(DB);
    expect(back).toMatchObject({ base: 101n, horizon: 104n });
    expect(back?.heads.get(T1)).toBe(54n);
  });

  it(`keeps a tenant's epoch for ${FEED_EPOCH_MS} ms, then reads it through the tenant`, async () => {
    let clock = 0;
    let epochReads = 0;
    const heads = createFeedHeads({
      now: () => clock,
      read: async () => ({ horizon: 1n, heads: new Map() }),
    });
    const db = {
      tenantId: T1,
      read: async () => {
        epochReads += 1;
        return { epoch: 3, horizon: 0n, rows: [], overflow: false };
      },
    } as unknown as TenantDb;
    heads.rememberEpoch(DB, T1, 2);
    clock = FEED_EPOCH_MS - 1;
    expect(await heads.epochOf(DB, db)).toBe(2);
    expect(epochReads).toBe(0);
    clock = FEED_EPOCH_MS;
    expect(await heads.epochOf(DB, db)).toBe(3);
    expect(epochReads).toBe(1);
    expect(await heads.epochOf(DB, db)).toBe(3);
    expect(epochReads).toBe(1);
  });
});
