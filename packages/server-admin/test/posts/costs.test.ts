// `posts.costs.set` and the costs of `posts.status` (TPO1S10, design part 58 section 8, "Costs"): the
// ceiling of the month now, changed under the lock every reservation takes. The whole test database
// shares it, so this file holds the lock of post-costs-lock.ts. The month turns by a clock put into
// the statements: `clock.at` stands for `clock_timestamp()` in every statement sent from then on.
import type { PostCost, PostsStatus } from '@erp/api-contract-admin';
import { platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withPostCosts } from '../../../db/test/post-costs-lock.ts';
import { type Person, person, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const clock = vi.hoisted(() => ({ at: null as string | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const timed = (conn: SqlRunner): SqlRunner => ({
    query: (text, params) =>
      conn.query(
        clock.at ? text.replaceAll('clock_timestamp()', `'${clock.at}'::timestamptz`) : text,
        params,
      ),
  });
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...timed(db),
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          db.transaction((tx) => fn(timed(tx))),
      };
    },
  };
});

/** The first day of the UTC month `months` after the one now. */
const dayOf = (months = 0, now = new Date()): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, 1))
    .toISOString()
    .slice(0, 10);
const monthOf = (months = 0) => dayOf(months).slice(0, 7);

let tenantId = '';
let release: (() => Promise<void>) | undefined;
const owner = person();
beforeAll(async () => {
  release = await withPostCosts();
  tenantId = (await createTestTenant()).tenantId;
}, 120_000);
beforeEach(async () => {
  clock.at = null;
  await sql('delete from platform.post_cost_limits');
  await sql('delete from platform.post_costs where tenant_id = $1::uuid', [tenantId]);
});
afterAll(async () => {
  try {
    await sql('delete from platform.post_costs where tenant_id = $1::uuid', [tenantId]);
  } finally {
    await release?.();
  }
});

const plant = (months: number, ceiling: number | null, used = 0, rev = 1) =>
  sql(
    `insert into platform.post_cost_limits
       (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by)
     values ('x', $1::date, $2::bigint, $3::bigint, $4::bigint, $5::uuid)`,
    [dayOf(months), ceiling, used, rev, newId()],
  );
/** Every row of X as `[month, ceiling, used, rev]`, the oldest first. */
const rows = async () =>
  (
    await sql(
      `select to_char(l.month, 'YYYY-MM') as month, ceiling_micro_usd as ceiling,
              used_micro_usd as used, rev
         from platform.post_cost_limits l where purpose = 'x' order by l.month`,
    )
  ).map((r) => [
    r.month,
    r.ceiling === null ? null : Number(r.ceiling),
    Number(r.used),
    Number(r.rev),
  ]);
const costX = async () => {
  const { costs } = await owner.ok<PostsStatus>('posts.status');
  expect(costs.map((c) => c.purpose)).toEqual(['x', 'pictures']);
  return costs[0] as PostsStatus['costs'][number];
};
const inputOf = (ceiling: number | null, rev: number, over: Record<string, unknown> = {}) => ({
  purpose: 'x',
  month: monthOf(),
  ceilingMicroUsd: ceiling,
  rev,
  ...over,
});
const set = (ceiling: number | null, rev: number, by: Person = owner) =>
  by.ok<PostCost>('posts.costs.set', { ...inputOf(ceiling, rev), staffId: by.staffId });
const refusedSet = (input: Record<string, unknown>, by: Person = owner) =>
  by.refused('posts.costs.set', { staffId: by.staffId, ...input });
const begin = (amount: number, id = newId()) =>
  platformApi('client').post_cost_begin(id, tenantId, 'x', amount);

/**
 * Holds what `lock` takes, starts each of `calls` once the one before waits, runs `then`, lets go and
 * answers how they ended.
 */
async function whileHeld<T extends readonly (() => Promise<unknown>)[]>(
  lock: (c: SqlRunner) => Promise<unknown>,
  calls: T,
  then: () => void = () => {},
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  return withConn('migrator', 'platform', async (c) => {
    const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await c.query('begin');
    const started: Promise<unknown>[] = [];
    try {
      await lock(c);
      for (const call of calls) {
        const running = call();
        running.catch(() => {});
        started.push(running);
        await vi.waitFor(
          async () =>
            expect(
              await sql(
                `select distinct pid from pg_locks
                  where not granted and $1::int = any(pg_blocking_pids(pid))`,
                [own?.pid],
              ),
            ).toHaveLength(started.length),
          { timeout: 4_000, interval: 20 },
        );
      }
      then();
    } finally {
      await c.query('rollback');
    }
    return (await Promise.all(started)) as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
  });
}
/** In the words of migration 5804. */
const purposeLock = (c: SqlRunner) =>
  c.query(`select pg_catalog.pg_advisory_xact_lock(
             pg_catalog.hashtextextended('platform.post_costs:' || 'x', 0))`);

describe('the ceiling', () => {
  it('is set for the first time with what the page showed: no ceiling, `rev` 0', async () => {
    const by = person();
    const shown = await costX();
    expect(shown).toEqual({
      purpose: 'x',
      month: monthOf(),
      ceilingMicroUsd: null,
      usedMicroUsd: 0,
      unsettledMicroUsd: 0,
      rev: 0,
    });
    const stored = await set(12_340_000, shown.rev, by);
    expect(stored).toEqual({
      purpose: 'x',
      month: monthOf(),
      ceilingMicroUsd: 12_340_000,
      usedMicroUsd: 0,
      rev: 1,
    });
    expect(await rows()).toEqual([[monthOf(), 12_340_000, 0, 1]]);
    expect(await costX()).toEqual({ ...stored, unsettledMicroUsd: 0 });
    expect(await by.audit()).toEqual([
      {
        action: 'posts.costs.set',
        target: 'post_costs:x',
        detail: expect.objectContaining({
          input: { ...inputOf(12_340_000, 0), staffId: by.staffId },
          previousCeilingMicroUsd: null,
        }),
      },
    ]);
  });

  it('with only the row of an earlier month: shown with nothing used, and changed in a row of its own', async () => {
    await plant(-3, 5, 5, 2);
    await plant(-1, 100, 40, 3);
    // Only a change by hand can write one of a month to come.
    await plant(1, 9, 9, 9);
    const shown = await costX();
    expect(shown).toMatchObject({
      month: monthOf(),
      ceilingMicroUsd: 100,
      usedMicroUsd: 0,
      unsettledMicroUsd: 0,
      rev: 3,
    });
    expect(await set(70, shown.rev)).toMatchObject({
      ceilingMicroUsd: 70,
      usedMicroUsd: 0,
      rev: 4,
    });
    expect(await rows()).toEqual([
      [monthOf(-3), 5, 5, 2],
      [monthOf(-1), 100, 40, 3],
      [monthOf(), 70, 0, 4],
      [monthOf(1), 9, 9, 9],
    ]);
  });

  it('never changes what is used, and shows what of it is not settled', async () => {
    await set(100, 0);
    const settled = newId();
    await begin(40, settled);
    await begin(30);
    expect(await platformApi('client').post_cost_end(settled, tenantId, 25)).toBe(true);
    expect(await costX()).toMatchObject({ usedMicroUsd: 55, unsettledMicroUsd: 30, rev: 1 });
    // Lower than what is used: nothing more is spent from now on.
    expect(await set(10, 1)).toMatchObject({ ceilingMicroUsd: 10, usedMicroUsd: 55, rev: 2 });
    expect(await begin(1)).toBeNull();
    expect(await set(null, 2)).toMatchObject({ ceilingMicroUsd: null, usedMicroUsd: 55, rev: 3 });
    expect(await begin(1)).toBeNull();
    expect(await rows()).toEqual([[monthOf(), null, 55, 3]]);
  });

  it('refuses the page of last month, whose `rev` is right, and changes no row', async () => {
    await plant(-1, 100, 40, 3);
    const by = person();
    expect(await refusedSet(inputOf(0, 3, { month: monthOf(-1) }), by)).toEqual([
      'CONFLICT',
      'month_over',
    ]);
    expect(await rows()).toEqual([[monthOf(-1), 100, 40, 3]]);
    expect(await by.audit()).toEqual([]);
  });

  it('two staff members with the same `rev`: one change, one `stale`', async () => {
    await set(100, 0);
    const people = [person(), person()];
    const answers = await Promise.all(
      people.map((by, i) =>
        by.app.call('posts.costs.set', { ...inputOf(200 + i, 1), staffId: by.staffId }),
      ),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const lost = answers.find((a) => a.status === 409);
    expect(lost?.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'stale' } });
    const won = answers.findIndex((a) => a.status === 200);
    expect(await rows()).toEqual([[monthOf(), 200 + won, 0, 2]]);
    expect(await Promise.all(people.map(async (by) => (await by.audit()).length))).toEqual(
      won === 0 ? [1, 0] : [0, 1],
    );
  });

  it('a wrong `rev` leaves no row behind, also not the one of a new month', async () => {
    expect(await refusedSet(inputOf(5, 1))).toEqual(['CONFLICT', 'stale']);
    expect(await rows()).toEqual([]);
    await plant(-1, 100, 40, 3);
    for (const rev of [0, 2, 4]) {
      expect(await refusedSet(inputOf(5, rev)), String(rev)).toEqual(['CONFLICT', 'stale']);
    }
    expect(await rows()).toEqual([[monthOf(-1), 100, 40, 3]]);
  });

  it('refuses a change another one typed, one nobody signed, and what is no input', async () => {
    const by = person();
    expect(await refusedSet({ ...inputOf(5, 0), staffId: owner.staffId }, by)).toEqual([
      'CONFLICT',
      'other_staff',
    ]);
    expect(await by.refused('posts.costs.set', inputOf(5, 0))).toEqual([
      'VALIDATION',
      'staffId required',
    ]);
    for (const month of ['', '2026-13', '2026-1', dayOf()]) {
      expect(await refusedSet(inputOf(5, 0, { month }), by), month).toEqual([
        'VALIDATION',
        'month format',
      ]);
    }
    const { ceilingMicroUsd: _, ...without } = inputOf(5, 0);
    for (const input of [
      without,
      inputOf(-1, 0),
      inputOf(0.5, 0),
      { ...inputOf(5, 0), note: 'x' },
    ]) {
      const { status } = await by.app.call('posts.costs.set', { ...input, staffId: by.staffId });
      expect(status, JSON.stringify(input)).toBe(400);
    }
    expect(await rows()).toEqual([]);
    expect(await by.audit()).toEqual([]);
  });

  it('stores no ceiling when its audit row fails, and gives its lock back when it is left alone', async () => {
    let limit: unknown;
    const by = person({
      audit: async (_, conn) => {
        limit = (await conn?.query(`show idle_in_transaction_session_timeout`))?.[0];
        throw new Error('the audit row cannot be written');
      },
    });
    await plant(-1, 100, 40, 3);
    const { status } = await by.app.call('posts.costs.set', {
      ...inputOf(0, 3),
      staffId: by.staffId,
    });
    expect(status).toBe(500);
    expect(limit).toEqual({ idle_in_transaction_session_timeout: '5s' });
    expect(await rows()).toEqual([[monthOf(-1), 100, 40, 3]]);
  });
});

describe('the ceiling beside reservations', () => {
  it('set beside 20 begins: none passes the ceiling in force when it began', async () => {
    await set(150, 0);
    const [booked, change] = await Promise.all([
      Promise.all(Array.from({ length: 20 }, () => begin(10))),
      set(50, 1),
    ]);
    // Before the change up to 150 fit, after it only what 50 leaves.
    const used = Math.max(change.usedMicroUsd, 50);
    expect(change.usedMicroUsd).toBeLessThanOrEqual(150);
    expect(booked.filter((id) => id !== null)).toHaveLength(used / 10);
    expect(await rows()).toEqual([[monthOf(), 50, used, 2]]);
  });

  it('set to 0 before the first begin of a month: the begin waits and gets nothing', async () => {
    await plant(-1, 100, 40, 3);
    const [change, booked] = await whileHeld(purposeLock, [() => set(0, 3), () => begin(10)]);
    expect(change).toMatchObject({ ceilingMicroUsd: 0, usedMicroUsd: 0, rev: 4 });
    expect(booked).toBeNull();
    expect(await rows()).toEqual([
      [monthOf(-1), 100, 40, 3],
      [monthOf(), 0, 0, 4],
    ]);
  });

  it('set to 0 after the first begin of a month: that one is booked, the next gets nothing', async () => {
    await plant(-1, 100, 40, 3);
    const id = newId();
    const [booked, change] = await whileHeld(purposeLock, [() => begin(10, id), () => set(0, 3)]);
    expect(booked).toBe(id);
    expect(change).toMatchObject({ ceilingMicroUsd: 0, usedMicroUsd: 10, rev: 4 });
    expect(await begin(1)).toBeNull();
    expect(await rows()).toEqual([
      [monthOf(-1), 100, 40, 3],
      [monthOf(), 0, 10, 4],
    ]);
  });

  it.each([
    ['the lock of the purpose', purposeLock],
    [
      'the row of the month',
      (c: SqlRunner) =>
        c.query('select 1 from platform.post_cost_limits where month = $1::date for update', [
          dayOf(),
        ]),
    ],
  ])(
    'the month ends while the change waits for %s: `month_over`, no row changed',
    async (_, lock) => {
      await plant(0, 100, 40, 3);
      const by = person();
      const [said] = await whileHeld(lock, [() => refusedSet(inputOf(0, 3), by)], () => {
        clock.at = `${dayOf(1)}T00:00:00Z`;
      });
      expect(said).toEqual(['CONFLICT', 'month_over']);
      expect(await rows()).toEqual([[monthOf(), 100, 40, 3]]);
      expect(await by.audit()).toEqual([]);
    },
  );
});
