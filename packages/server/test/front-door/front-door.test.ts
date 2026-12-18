// T06CS11a (KL1, docs/DECISIONS.md): the front door, the cap on a tenant's requests of `/api/rpc`
// in flight in one app (`limits/front-door.ts`). Derived from `db.concurrent` and
// `limits.enforce`: the full `db.concurrent` while the tenant is alone, its share beside an active
// neighbour; a place is free only from the next turn; in enforce a request waits and is then
// refused, in observe it never waits and counts. Each test makes its own door with its own clock.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FRONT_DOOR_ACTIVE_MS,
  FRONT_DOOR_SHARE,
  type FrontDoorEntry,
  type FrontDoorPlace,
  frontDoor,
  frontDoorMax,
} from '../../src/limits/front-door.ts';

afterEach(() => {
  vi.useRealTimers();
});

const ENFORCE = { 'limits.enforce': 1 };
const OBSERVE = { 'limits.enforce': 0 };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    add: (ms: number) => {
      t += ms;
    },
  };
}

const placeOf = (entry: FrontDoorEntry): FrontDoorPlace => {
  if (!entry.ok) throw new Error('refused');
  return entry.place;
};

/** Enters `n` times; answers the entries already settled and the pending ones. */
async function enterMany(
  door: ReturnType<typeof frontDoor>,
  tenantId: string,
  limits: Record<string, number>,
  n: number,
) {
  const settled: FrontDoorEntry[] = [];
  const all = Array.from({ length: n }, () =>
    door.enter(tenantId, limits).then((entry) => {
      settled.push(entry);
      return entry;
    }),
  );
  await Promise.resolve();
  await Promise.resolve();
  return { settled, all };
}

describe('front door: the cap', () => {
  it('derives the cap from db.concurrent: full alone, the share beside a neighbour (at least 1)', () => {
    expect(frontDoorMax({ max: 4, enforce: true }, false)).toBe(4);
    expect(frontDoorMax({ max: 4, enforce: true }, true)).toBe(Math.max(1, 4 / FRONT_DOOR_SHARE));
    expect(frontDoorMax({ max: 8, enforce: true }, true)).toBe(2);
    expect(frontDoorMax({ max: 1, enforce: true }, true)).toBe(1);
  });

  it('alone, a tenant runs up to its db.concurrent at once; the next waits for a place', async () => {
    const door = frontDoor({ now: clock().now });
    const { settled, all } = await enterMany(door, 'a', { ...ENFORCE, 'db.concurrent': 3 }, 5);
    expect(settled).toHaveLength(3);
    expect(door.inFlight('a')).toBe(3);
    expect(door.waiting('a')).toBe(2);
    placeOf(settled[0] as FrontDoorEntry).release();
    // The place is free only from the next turn on.
    await Promise.resolve();
    expect(settled).toHaveLength(3);
    await turn();
    expect(settled).toHaveLength(4);
    expect(door.inFlight('a')).toBe(3);
    for (const entry of settled.slice(1)) placeOf(entry).release();
    await turn();
    const entries = await Promise.all(all);
    for (const entry of entries.slice(4)) placeOf(entry).release();
    await turn();
    expect(door.inFlight('a')).toBe(0);
    expect(door.waiting('a')).toBe(0);
  });

  it('beside an active neighbour a tenant runs its share; alone again, its full cap', async () => {
    const time = clock();
    const door = frontDoor({ now: time.now });
    const b = placeOf(await door.enter('b', ENFORCE));
    const { settled } = await enterMany(door, 'a', ENFORCE, 4);
    expect(settled, 'one place of four beside B').toHaveLength(1);
    b.release();
    await turn();
    // B was active within the last second: A still gets one place at a time.
    time.add(FRONT_DOOR_ACTIVE_MS - 1);
    placeOf(settled[0] as FrontDoorEntry).release();
    await turn();
    expect(settled).toHaveLength(2);
    expect(door.inFlight('a')).toBe(1);
    // B quiet for a second: A's next place given back admits up to its full cap.
    time.add(1);
    placeOf(settled[1] as FrontDoorEntry).release();
    await turn();
    expect(settled).toHaveLength(4);
    expect(door.inFlight('a')).toBe(2);
    // B's own request is never held back by A's: it is within its own cap.
    const { settled: ofB } = await enterMany(door, 'b', ENFORCE, 1);
    expect(ofB).toHaveLength(1);
  });

  it('a place given back within a turn is not taken again in that turn (a refusal holds it until the turn ends)', async () => {
    const door = frontDoor({ now: clock().now });
    const limits = { ...ENFORCE, 'db.concurrent': 1 };
    const first = placeOf(await door.enter('a', limits));
    first.release();
    first.release();
    const { settled } = await enterMany(door, 'a', limits, 1);
    expect(settled).toHaveLength(0);
    await turn();
    expect(settled).toHaveLength(1);
    expect(door.inFlight('a')).toBe(1);
  });

  it('enforce: a request that waited its whole wait is refused with a retry time, and takes nothing', async () => {
    const door = frontDoor({ now: clock().now, waitMs: 20 });
    const limits = { ...ENFORCE, 'db.concurrent': 1 };
    const held = placeOf(await door.enter('a', limits));
    const refused = await door.enter('a', limits);
    expect(refused).toEqual({ ok: false, retryAfterSeconds: 1 });
    expect(door.waiting('a')).toBe(0);
    expect(door.inFlight('a')).toBe(1);
    held.release();
    await turn();
    expect(door.inFlight('a')).toBe(0);
  });

  it('observe: nothing waits; a request that finds the full db.concurrent taken is marked over', async () => {
    const time = clock();
    const door = frontDoor({ now: time.now });
    placeOf(await door.enter('b', OBSERVE));
    const entries: FrontDoorEntry[] = [];
    for (let i = 0; i < 6; i++) entries.push(await door.enter('a', OBSERVE));
    expect(entries.every((e) => e.ok)).toBe(true);
    expect(entries.map((e) => e.ok && e.over)).toEqual([false, false, false, false, true, true]);
    expect(door.waiting('a')).toBe(0);
    expect(door.inFlight('a')).toBe(6);
  });

  it('without limits.enforce the mode is LIMITS_ENFORCE of the environment', async () => {
    const enforced = frontDoor({ now: clock().now, env: { LIMITS_ENFORCE: '1' } });
    const { settled } = await enterMany(enforced, 'a', { 'db.concurrent': 1 }, 2);
    expect(settled).toHaveLength(1);
    const observed = frontDoor({ now: clock().now, env: {} });
    const { settled: all } = await enterMany(observed, 'a', { 'db.concurrent': 1 }, 2);
    expect(all).toHaveLength(2);
  });
});
