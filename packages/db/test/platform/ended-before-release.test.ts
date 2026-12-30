// Migration 5990 on the workspaces that are there when it comes (track TUI26, decisions D5 and D6): nobody
// is shut in that moment, nor before he was told; an end that comes before the pass over Stripe's list is
// through has 14 days. The data part is the file's own text, run on the workspaces of the test alone, in a
// transaction that is rolled back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type Answer,
  CURSOR,
  clock,
  DAY,
  hold,
  onDatabase,
  ownDatabase,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  setPass,
  stored,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/5990_workspace_end.sql', import.meta.url),
  'utf8',
);
const days = (n: number) => n * DAY;
ownDatabase();

/** The data part of the file, for these workspaces only: its two statements, holds and cursor. */
async function release(c: SqlRunner, worlds: World[]): Promise<string | null> {
  const [, data] = MIGRATION.split(/^-- DATA:.*$/m);
  const statements = (data ?? '')
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*(?:\n|$)/)
    .filter((text) => text.trim() !== '');
  expect(statements).toHaveLength(2);
  const only = (table: string, column: string) =>
    `from (select * from ${table} where ${column} = any($1::uuid[]))`;
  await c.query('delete from platform.job_cursors where name = $1', [CURSOR]);
  for (const text of statements) {
    const ours = text
      .replace('from platform.tenants', only('platform.tenants', 'id'))
      .replace('where exists (select 1 from auth.subscription', (all) =>
        all.replace('from auth.subscription', only('auth.subscription', 'reference_id')),
      );
    expect(ours).not.toBe(text);
    await c.query(ours, [worlds.map((w) => w.id)]);
  }
  const [row] = await c.query('select cursor from platform.job_cursors where name = $1', [CURSOR]);
  return (row?.cursor as string | undefined) ?? null;
}
const open = (a: Answer | undefined) => ({
  state: a?.state,
  openUntil: a?.openUntil,
  held: a?.held,
});

const ended = (day: number, more: Partial<Sub> = {}) =>
  sub('canceled', { ended: day, periodEnd: day, ...more });

describe('the data part', () => {
  /** Workspaces of each sort, with the state each has in the servers of before (0641). */
  const sorts = (): [string, World, string][] => [
    ['ended long ago', world([ended(days(-200))]), 'active'],
    [
      'ended with time left that was paid',
      world([ended(days(-2), { periodEnd: days(9) })]),
      'active',
    ],
    ['ended on no known day', world([sub('canceled')]), 'active'],
    ['ended beside a leftover', world([ended(days(-20)), sub('unpaid')]), 'active'],
    ['ended, an old date of staff', world([ended(days(-20))], { shut: days(-9) }), 'active'],
    ['ended, a date of staff two days on', world([ended(days(-20))], { shut: days(2) }), 'active'],
    ['ended after a trial', world([ended(days(-20))], { trialEnds: days(-90) }), 'active'],
    ['ended and owes, lately', world([ended(days(-2))], { since: days(-3) }), 'past_due'],
    ['ended and owes', world([ended(days(-20))], { since: days(-21) }), 'restricted'],
    ['ended and owes, long ago', world([ended(days(-80))], { since: days(-90) }), 'shut'],
    [
      'ended, owes a last invoice, lately',
      world([ended(days(-3))], { since: days(-2) }),
      'past_due',
    ],
    ['ended, owes a last invoice', world([ended(days(-40))], { since: days(-39) }), 'shut'],
    [
      'ended beside a leftover, owes',
      world([ended(days(-9)), sub('unpaid')], { since: days(-5) }),
      'past_due',
    ],
    ['ended and closed', world([ended(days(-20))], { closedAt: days(-9) }), 'closed'],
    [
      'cancelled to a day soon',
      world([sub('active', { periodEnd: days(3), atPeriodEnd: true })]),
      'active',
    ],
    [
      'cancelled to a day far off',
      world([sub('active', { periodEnd: days(300), atPeriodEnd: true })]),
      'active',
    ],
    [
      'cancelled, its end never told',
      world([sub('active', { periodEnd: days(-5), atPeriodEnd: true })]),
      'active',
    ],
    [
      'a trial with a card, cancelled',
      world([sub('trialing', { periodEnd: days(5), atPeriodEnd: true })]),
      'trialing',
    ],
    [
      'cancelled, on a day we do not hold',
      world([sub('active', { periodEnd: days(5), canceledAt: days(-1) })]),
      'active',
    ],
    ['runs', world([sub('active', { periodEnd: days(5) })]), 'active'],
    [
      'runs beside an ended one',
      world([ended(days(-20)), sub('active', { periodEnd: days(5) })]),
      'active',
    ],
    ['unpaid', world([sub('unpaid')], { since: days(-5) }), 'past_due'],
    ['staff’s own', world(), 'active'],
    ['a trial without a card, over', world([], { trialEnds: days(-5) }), 'restricted'],
    ['a trial without a card, closed by its days', world([], { trialEnds: days(-45) }), 'closed'],
  ];

  it('nobody’s state changes in the moment of the migration; who is over or cancelled has a hold', async () => {
    await rolledBack(async (c) => {
      const all = sorts();
      const worlds = all.map(([, w]) => w);
      await seed(c, worlds);
      // The first two have no billing row at all.
      const bare = worlds.slice(0, 2).map((w) => w.id);
      await c.query('delete from platform.tenant_billing where tenant_id = any($1::uuid[])', [
        bare,
      ]);
      const cursor = await release(c, worlds);
      const said = await read(c, worlds);
      expect(Object.fromEntries(all.map(([name], n) => [name, said[n]?.state]))).toEqual(
        Object.fromEntries(all.map(([name, , state]) => [name, state])),
      );
      const of = Object.fromEntries((await stored(c, worlds)).map((s, n) => [all[n]?.[0], s.hold]));
      const untold = (day: Time) => ({ for: day, at: 0, until: Infinity });
      const dated = (day: number, until: number) => ({ for: day, at: 0, until });
      expect(of).toEqual({
        'ended long ago': untold(days(-200)),
        'ended with time left that was paid': untold(days(9)),
        'ended on no known day': untold(0),
        'ended beside a leftover': untold(days(-20)),
        'ended, an old date of staff': untold(days(-20)),
        'ended, a date of staff two days on': untold(days(-20)),
        'ended after a trial': untold(days(-20)),
        'ended and owes, lately': untold(days(-2)),
        'ended and owes': untold(days(-20)),
        'ended and owes, long ago': untold(days(-80)),
        'ended, owes a last invoice, lately': untold(days(-3)),
        'ended, owes a last invoice': untold(days(-40)),
        'ended beside a leftover, owes': untold(days(-9)),
        'ended and closed': untold(days(-20)),
        'cancelled to a day soon': dated(days(14), days(14)),
        'cancelled to a day far off': dated(days(300), days(300)),
        'cancelled, its end never told': dated(days(14), days(14)),
        'a trial with a card, cancelled': dated(days(14), days(14)),
        'cancelled, on a day we do not hold': dated(days(14), days(14)),
        runs: null,
        'runs beside an ended one': null,
        unpaid: null,
        'staff’s own': null,
        'a trial without a card, over': null,
        'a trial without a card, closed by its days': null,
      });
      // The pass begins an hour later, by the clock of the database.
      const [{ due } = {}] = await c.query(
        `select 'from:' || to_char(now() + '1 hour'::interval, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due`,
      );
      expect(cursor).toBe(due);
      expect(new Date(String(cursor).slice('from:'.length)).getTime()).toBeGreaterThan(Date.now());
      // Half a year on nobody who was not told is shut by it; the debts went their way.
      await pass(
        c,
        worlds.map((w) => [w, days(180)]),
      );
      const later = Object.fromEntries((await read(c, worlds)).map((a, n) => [all[n]?.[0], a]));
      for (const name of [
        'ended long ago',
        'ended with time left that was paid',
        'ended on no known day',
        'ended beside a leftover',
        'ended, an old date of staff',
        'ended after a trial',
      ]) {
        expect(later[name], name).toMatchObject({ state: 'active', openUntil: null, goneAt: null });
      }
    });
  });

  it('no cursor where every current row holds its end, or none is current', async () => {
    await rolledBack(async (c) => {
      const worlds = [
        world([ended(days(-3))]),
        world([sub('active', { periodEnd: days(3), atPeriodEnd: true })]),
        world([sub('active', { periodEnd: days(3), cancelAt: days(8) })]),
      ];
      await seed(c, worlds);
      expect(await release(c, worlds)).toBeNull();
    });
  });

  it('a date of staff two days after the release: open for 14 days from it, then shut', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(days(-50))], { shut: days(2) });
      await seed(c, [w]);
      await release(c, [w]);
      expect(open((await read(c, [w]))[0])).toEqual({
        state: 'active',
        openUntil: days(14),
        held: false,
      });
      await pass(c, [[w, days(14) - 1]]);
      expect((await read(c, [w]))[0]).toMatchObject({ state: 'active', openUntil: 1 });
      await pass(c, [[w, 1]]);
      expect((await read(c, [w]))[0]).toMatchObject({ state: 'shut', shut: 0 });
    });
  });

  it('a leftover that is cancelled after it takes nothing back: open until it was told', async () => {
    await rolledBack(async (c) => {
      for (const status of ['unpaid', 'paused']) {
        const left = sub(status, { periodEnd: days(-30) });
        const w = world([ended(days(-20)), left]);
        await seed(c, [w]);
        await release(c, [w]);
        await pass(c, [[w, days(2)]]);
        await save(c, [[w, { ...left, status: 'canceled', ended: 0, periodEnd: days(-32) }]]);
        const [now] = await read(c, [w]);
        expect(open(now), status).toEqual({ state: 'active', openUntil: null, held: true });
      }
    });
  });

  it('cancelled to a day, and ended later than that by our own clock: open for the 14 days all the same', async () => {
    await rolledBack(async (c) => {
      // Stripe has no such subscription any more, so the server writes the end when it learns of it.
      const s = sub('active', { periodEnd: days(3), atPeriodEnd: true });
      const w = world([s]);
      await seed(c, [w]);
      await release(c, [w]);
      await pass(c, [[w, days(4)]]);
      await save(c, [[w, { ...s, status: 'canceled', ended: 0, periodEnd: days(-1) }]]);
      expect(open((await read(c, [w]))[0])).toEqual({
        state: 'active',
        openUntil: days(10),
        held: false,
      });
    });
  });

  it('a debt from before the release that is forgiven or paid opens it until it was told', async () => {
    await rolledBack(async (c) => {
      const worlds = [days(-90), days(-79)].map((since) => world([ended(days(-80))], { since }));
      const [paid, forgiven] = worlds as [World, World];
      await seed(c, worlds);
      await release(c, worlds);
      expect((await read(c, worlds)).map((a) => [a.state, a.payOpensDays])).toEqual([
        ['shut', 14],
        ['shut', 14],
      ]);
      await hold(c, [[paid, null]]);
      await clock(
        c,
        worlds.map((w) => [w, null]),
      );
      for (const a of await read(c, [paid, forgiven])) {
        expect(open(a)).toEqual({ state: 'active', openUntil: null, held: true });
      }
    });
  });
});

describe('an end that comes before the pass is through', () => {
  /** The state after the event of the end of a current subscription, with the cursor as given. */
  const endWith = (cursor: string | null, before: Partial<Sub>, status = 'active') =>
    rolledBack(async (c) => {
      const s = sub(status, { periodEnd: days(-1), ...before });
      const w = world([s]);
      await seed(c, [w]);
      await c.query('delete from platform.tenant_billing where tenant_id = $1::uuid', [w.id]);
      await setPass(c, cursor);
      // An old server: it names no `cancel_at`.
      await save(
        c,
        [[w, { ...s, status: 'canceled', ended: days(-1), canceledAt: days(-1) }]],
        true,
      );
      return open((await read(c, [w]))[0]);
    });
  const FORTNIGHT = { state: 'active', openUntil: days(14), held: false };
  const NONE = { state: 'shut', openUntil: days(-1), held: false };

  it.each<[string, string | null, Partial<Sub>, string, object]>([
    [
      'with the time of a cancellation',
      'from:2026-12-30T00:00:00Z',
      { canceledAt: days(-9) },
      'active',
      FORTNIGHT,
    ],
    ['without one', 'from:2026-12-30T00:00:00Z', {}, 'active', FORTNIGHT],
    ['of a trial, while the pass is on its way', 'after:sub_1', {}, 'trialing', FORTNIGHT],
    ['of an overdue one', 'after:sub_1', {}, 'past_due', FORTNIGHT],
    [
      'when our row held the end of the period',
      'after:sub_1',
      { atPeriodEnd: true },
      'active',
      NONE,
    ],
    ['when our row held a day', 'after:sub_1', { cancelAt: days(-1) }, 'active', NONE],
    // No mark in our row nor in the event: nobody asked, so 14 days whether the pass is through or not
    // (D15 as ruled on 30 December, TUI26S02d).
    ['of one that was not current', 'after:sub_1', {}, 'unpaid', FORTNIGHT],
    ['the pass is done', 'done', {}, 'active', FORTNIGHT],
    ['the pass is done, our row held the end', 'done', { atPeriodEnd: true }, 'active', NONE],
    ['the pass is done, our row held a day', 'done', { cancelAt: days(-1) }, 'active', NONE],
    [
      'the pass is done, with the time of a cancellation',
      'done',
      { canceledAt: days(-9) },
      'active',
      FORTNIGHT,
    ],
    ['there was no pass to make', null, {}, 'active', FORTNIGHT],
  ])('%s', async (_, cursor, before, status, want) => {
    expect(await endWith(cursor, before, status)).toEqual(want);
  });

  it('the release itself covers a cancellation whose day it does not hold, when that comes within 14 days', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(2), canceledAt: days(-5) });
      const w = world([s]);
      await seed(c, [w]);
      await release(c, [w]);
      await setPass(c, 'done');
      await pass(c, [[w, days(6)]]);
      // The event of the end names the day: it was asked for, so nothing but that hold opens it.
      const end = { status: 'canceled', ended: 0, cancelAt: 0, periodEnd: days(-4) };
      await save(c, [[w, { ...s, ...end }]]);
      expect(open((await read(c, [w]))[0])).toEqual({
        state: 'active',
        openUntil: days(8),
        held: false,
      });
    });
  });

  it('told twice, the day does not move', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-1) });
      const w = world([s]);
      await seed(c, [w]);
      await setPass(c, 'after:sub_1');
      const over = { ...s, status: 'canceled', ended: days(-1) };
      await save(c, [[w, over]]);
      await pass(c, [[w, days(3)]]);
      await save(c, [[w, { ...over, ended: days(-4), periodEnd: days(-4) }]]);
      expect((await read(c, [w]))[0]?.openUntil).toBe(days(11));
    });
  });
});

it('the save of an end, a hold and a clock that stops at the same time end without a deadlock', async () => {
  const s = sub('active', { periodEnd: days(-1) });
  const w = world([s], { since: days(-3), shut: days(5) });
  await onDatabase(async (c) => {
    await seed(c, [w]);
  });
  const inOwn = (work: (c: SqlRunner) => Promise<unknown>) =>
    onDatabase(async (c) => {
      await c.query('begin');
      try {
        await work(c);
        await c.query('commit');
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
  for (let round = 0; round < 25; round += 1) {
    await inOwn((c) => save(c, [[w, s]]));
    await Promise.all([
      inOwn(async (c) => {
        await setPass(c, 'after:sub_1');
        await save(c, [[w, { ...s, status: 'canceled', ended: days(-1) }]]);
        await c.query('delete from platform.job_cursors where name = $1', [CURSOR]);
      }),
      inOwn((c) => hold(c, [[w, days(-1)]])),
      inOwn((c) => hold(c, [[w, null]])),
      inOwn((c) =>
        c.query(
          `select platform_api.billing_clock_save($1::uuid, case when $2::int % 2 = 0 then null
                    else now() - '3 days'::interval end, platform_api.billing_clock_at($1::uuid), now())`,
          [w.id, round],
        ),
      ),
    ]);
  }
  await onDatabase(async (c) => {
    expect((await read(c, [w]))[0]?.openUntil).toBeGreaterThan(days(13));
  });
}, 60_000);
