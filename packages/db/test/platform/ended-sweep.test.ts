// Migrations 5991 and 5992: the sweep stores an ended workspace as shut and never closes it, each notice of
// an end is claimed once and by one region, Stripe is asked about late ends in turns, and a closed workspace
// gets no payment page (track TUI26, decisions D1, D3, D5 to D10 of autobuild/SPEC.md). Times are seconds
// from now (ended-support.ts); the days in the keys are written out from them.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';
import {
  clock,
  DAY,
  dates,
  oldBody,
  onDatabase,
  ownDatabase,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  seedStored,
  stored,
  storedFor,
  sub,
  type Time,
  undone,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

const BIG = 1_000_000;
const HOUR = 3600;
const days = (n: number) => n * DAY;
const ended = (day: number, more: Partial<Sub> = {}) =>
  sub('canceled', { ended: day, periodEnd: day, ...more });
const cancelled = (day: number, more: Partial<Sub> = {}) =>
  sub('active', { periodEnd: day, atPeriodEnd: true, ...more });
/** The hold of the release (5990) for a workspace that ended on `day`. */
const untold = (day: number, at = -60) => ({ for: day, at, until: Infinity });

interface Notice {
  tenant_id: string;
  key: string;
  kind: string;
}
const advance = (c: SqlRunner, limit = BIG) =>
  c.query('select * from platform_api.billing_advance($1::int)', [limit]);
const claimAll = (c: SqlRunner, limit = BIG) =>
  c.query<Notice>('select * from platform_api.billing_notices_claim($1::int)', [limit]);
const claimFor = (c: SqlRunner, region: string, limit = BIG) =>
  c.query<Notice>('select * from platform_api.billing_notices_claim_region($1::text, $2::int)', [
    region,
    limit,
  ]);
const keysOf = (rows: Notice[], w: World) =>
  rows.filter((r) => r.tenant_id === w.id).map((r) => `${r.kind} ${r.key}`);
const sent = (c: SqlRunner, w: World, key: string) =>
  c.query('select platform_api.billing_notice_sent($1::uuid, $2::text)', [w.id, key]);
/** The claims of the workspace lie `secs` further back. */
const age = (c: SqlRunner, w: World, by: number) =>
  c.query(
    `update platform.billing_notices set claimed_at = claimed_at - make_interval(secs => $2::float8)
      where tenant_id = $1::uuid`,
    [w.id, by],
  );
/** Seconds from now of a time the database answers. */
const secs = async (c: SqlRunner, at: unknown): Promise<Time> => {
  const [row] = await c.query(
    'select round(extract(epoch from ($1::timestamptz - now())))::float8 as s',
    [at instanceof Date ? at.toISOString() : at],
  );
  return row?.s as Time;
};
/** The day a notice names, as the database answers it. */
const named = async (c: SqlRunner, w: World, key: string): Promise<Date | null> => {
  const [row] = await c.query('select platform_api.billing_notice_day($1::uuid, $2::text) as day', [
    w.id,
    key,
  ]);
  return (row?.day ?? null) as Date | null;
};
/** `billing_end_told`; the day that stands, in seconds from now. */
const tell = async (c: SqlRunner, w: World, until: Date | string | null): Promise<Time> => {
  const [row] = await c.query(
    'select platform_api.billing_end_told($1::uuid, $2::timestamptz) as day',
    [w.id, until instanceof Date ? until.toISOString() : until],
  );
  return row?.day ? secs(c, row.day) : null;
};
/** The UTC day of a time, `YYYY-MM-DD`, by the clock of the transaction. */
async function calendar(c: SqlRunner): Promise<(at: number) => string> {
  const [row] = await c.query('select extract(epoch from now())::float8 as now');
  const now = Number(row?.now) * 1000;
  return (at) => new Date(now + at * 1000).toISOString().slice(0, 10);
}
/** A time in seconds from now as the database reads it. */
const at = async (c: SqlRunner, t: number): Promise<Date> => {
  const [row] = await c.query('select now() + make_interval(secs => $1::float8) as t', [t]);
  return row?.t as Date;
};
/** What is stored of each: state, `state_since`, the status, and when it was closed. */
async function kept(c: SqlRunner, worlds: World[]) {
  const rows = await c.query(
    `select b.state, round(extract(epoch from (b.state_since - now())))::float8 as since, t.status,
            round(extract(epoch from (t.closed_at - now())))::float8 as closed
       from unnest($1::uuid[]) with ordinality as x(id, n)
       join platform.tenant_billing b on b.tenant_id = x.id join platform.tenants t on t.id = x.id
      order by x.n`,
    [worlds.map((w) => w.id)],
  );
  return rows.map((r) => [r.state, r.state === 'active' ? null : r.since, r.status, r.closed]);
}

describe('the stored state', () => {
  it('an ended workspace is stored shut once, since the day it was open until, and never closed; bought again it is active', async () => {
    await rolledBack(async (c) => {
      const day = -days(5);
      const cases: [string, World, unknown[]][] = [
        ['ended', world([ended(day)]), ['shut', day, 'active', null]],
        ['ended long ago', world([ended(-days(400))]), ['shut', -days(400), 'active', null]],
        [
          'ended after its hold',
          world([ended(-days(40))], { hold: { for: -days(40), at: -days(17), until: -days(3) } }),
          ['shut', -days(3), 'active', null],
        ],
        [
          'ended after a date of staff',
          world([ended(-days(40))], { shut: -days(2) }),
          ['shut', -days(2), 'active', null],
        ],
        [
          'ended beside a leftover',
          world([ended(day), sub('unpaid')]),
          ['shut', day, 'active', null],
        ],
        [
          'ended, owes a last invoice',
          world([ended(day)], { since: -days(4) }),
          ['shut', day, 'active', null],
        ],
        [
          'ended after a card-less trial',
          world([ended(day)], { trialEnds: -days(90) }),
          ['shut', day, 'active', null],
        ],
        [
          'ended and closed by staff',
          world([ended(-days(40))], { closedAt: day }),
          ['closed', day, 'closed', day],
        ],
        [
          'not told yet',
          world([ended(day)], { hold: untold(day) }),
          ['active', null, 'active', null],
        ],
        [
          'ended with time left that was paid',
          world([ended(day, { periodEnd: days(9) })]),
          ['active', null, 'active', null],
        ],
        ['ended on no known day', world([sub('canceled')]), ['active', null, 'active', null]],
        ['its end never told by Stripe', world([cancelled(day)]), ['active', null, 'active', null]],
        [
          'runs beside an ended one',
          world([ended(day), sub('active', { periodEnd: days(9) })]),
          ['active', null, 'active', null],
        ],
        [
          'a debt from before the end',
          world([ended(day)], { since: -days(6) }),
          ['past_due', -days(6), 'active', null],
        ],
        [
          'a card-less trial, over',
          world([], { trialEnds: -days(5) }),
          ['restricted', -days(5), 'active', null],
        ],
        [
          'a card-less trial, closed by its days',
          world([], { trialEnds: -days(45) }),
          ['closed', -days(15), 'closed', 0],
        ],
      ];
      const worlds = cases.map(([, w]) => w);
      await seed(c, worlds);
      const moved = await advance(c);
      const now = await kept(c, worlds);
      expect(Object.fromEntries(cases.map(([name], n) => [name, now[n]]))).toEqual(
        Object.fromEntries(cases.map(([name, , want]) => [name, want])),
      );
      expect(moved.map((r) => r.tenant_id)).toEqual(
        cases
          .filter(([, , want]) => want[0] !== 'active')
          .map(([, w]) => w.id)
          .sort(),
      );
      expect(await advance(c), 'a second sweep').toEqual([]);

      const [again] = worlds as [World];
      await save(c, [[again, sub('active', { periodEnd: days(30) })]]);
      expect(await advance(c)).toEqual([
        { tenant_id: again.id, from_state: 'shut', to_state: 'active' },
      ]);
      expect(await kept(c, [again])).toEqual([['active', null, 'active', null]]);
    });
  });

  it('staff’s later day opens it, and it is stored shut again since that day', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(-days(5))]);
      await seed(c, [w]);
      await advance(c);
      await dates(c, [[w, null, days(3)]]);
      expect(await advance(c)).toMatchObject([{ from_state: 'shut', to_state: 'active' }]);
      await dates(c, [[w, null, -HOUR]]);
      expect(await advance(c)).toMatchObject([{ from_state: 'active', to_state: 'shut' }]);
      expect((await kept(c, [w]))[0]?.[1]).toBe(-HOUR);
    });
  });
});

describe('debts and trials', () => {
  it('move and are told as by the bodies of 0644 and 3110: the same rows in the same order, whatever the limit', async () => {
    await rolledBack(async (c) => {
      await oldBody(c, '0644_billing_notices.sql', 'billing_advance', 'ended_old');
      await oldBody(c, '0644_billing_notices.sql', 'billing_notices_claim', 'ended_old');
      await oldBody(c, '3110_regions.sql', 'billing_notices_claim_region', 'ended_old');
      const runs = () => sub('active', { periodEnd: days(9) });
      const worlds = [
        ...[0, 1, 4, 8, 13, 20, 60, 400].flatMap((n) => [
          world([runs()], { since: -days(n) - 60 }),
          world([sub('unpaid')], { since: -days(n) - 60 }),
          // The subscription ended after the debt began: the debt's rule decides.
          world([ended(-days(n))], { since: -days(n) - 60 }),
        ]),
        ...[-45, -10, 0.5, 5, 12].map((n) => world([], { trialEnds: days(n) })),
        world([runs()], { closedAt: -days(3) }),
        world([runs()]),
        world(),
      ];
      await seed(c, worlds);
      const card = world([sub('trialing', { periodEnd: days(3) })]);
      await seed(c, [card]);
      await c.query(
        'update auth.subscription set trial_end = period_end where reference_id = $1::uuid',
        [card.id],
      );
      const run = async (schema: string, limit: number) => {
        await c.query('savepoint sweep');
        const answers: unknown[] = [];
        for (const call of [
          `billing_advance(${limit})`,
          `billing_advance(${BIG})`,
          `billing_notices_claim(${limit})`,
          `billing_notices_claim_region('na', ${BIG})`,
          `billing_notices_claim_region('eu', ${limit})`,
          `billing_notices_claim_region('eu', ${BIG})`,
        ]) {
          answers.push(await c.query(`select * from ${schema}.${call}`));
        }
        await c.query(
          `update platform.billing_notices set claimed_at = now() - interval '2 hours'`,
        );
        answers.push(await c.query(`select * from ${schema}.billing_notices_claim(${limit})`));
        const after = await c.query('select * from platform.billing_notices order by 1, 2');
        const states = await kept(c, [...worlds, card]);
        await c.query('rollback to savepoint sweep');
        return { answers, after, states };
      };
      for (const limit of [0, 3, BIG]) {
        const old = await run('ended_old', limit);
        expect(await run('platform_api', limit), `limit ${limit}`).toEqual(old);
        expect(old.after.length).toBeGreaterThan(30);
        expect(new Set(old.after.map((n) => n.kind)).size).toBe(5);
      }
    });
  });
});

describe('the notices of an end', () => {
  it('each sort has its key, claimed once', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const last = -days(5);
      const D = day(last);
      const cases: [string, World, string[]][] = [
        ['cancelled', world([cancelled(days(20))]), [`ending ending:${day(days(20))}`]],
        [
          'cancelled to a day of its own',
          world([sub('active', { periodEnd: days(20), cancelAt: days(50) })]),
          [`ending ending:${day(days(50))}`],
        ],
        [
          'cancelled before the release, open longer than paid',
          world([cancelled(days(3))], { hold: { for: days(14), at: 0, until: days(14) } }),
          [`ending ending:${day(days(3))}`],
        ],
        [
          'one of two cancelled',
          world([cancelled(days(20)), sub('active', { periodEnd: days(9) })]),
          [],
        ],
        ['runs', world([sub('active', { periodEnd: days(9) })]), []],
        ['its end never told by Stripe', world([cancelled(last)]), []],
        [
          'a trial with a card, cancelled',
          world([sub('trialing', { periodEnd: days(9), atPeriodEnd: true })]),
          [],
        ],
        [
          'cancelled while a debt runs',
          world([cancelled(days(20))], { since: -60 }),
          [`payment_failed past_due:${day(-60)}:d0`],
        ],
        ['not told yet', world([ended(last)], { hold: untold(last) }), [`ending ending:${D}:held`]],
        ['not told, on no known day', world([sub('canceled')], { hold: untold(0) }), []],
        [
          'not told, but staff gave a day',
          world([ended(last)], { hold: untold(last), shut: days(30) }),
          [`ending ending:${D}:open:${day(days(30))}`],
        ],
        [
          'paid a debt after the end',
          world([ended(last)], { hold: { for: last, at: 0, until: days(14) } }),
          [`ending ending:${D}:open:${day(days(14))}`],
        ],
        [
          'a day of staff',
          world([ended(last)], { shut: days(30) }),
          [`ending ending:${D}:open:${day(days(30))}`],
        ],
        [
          'cancelled at once, paid for longer',
          world([ended(last, { periodEnd: days(8) })]),
          [`ending ending:${day(days(8))}:open:${day(days(8))}`],
        ],
        ['ended', world([ended(last)]), [`ended ended:${D}`]],
        [
          'ended after its hold',
          world([ended(-days(40))], { hold: { for: -days(40), at: -days(17), until: -days(3) } }),
          [`ended ended:${day(-days(3))}`],
        ],
        [
          'ended, owes a last invoice',
          world([ended(last)], { since: -days(4) }),
          [`ended ended:${D}`],
        ],
        [
          'ended, and a debt decides',
          world([ended(last)], { since: -days(60) }),
          [`payment_failed past_due:${day(-days(60))}:d12`, `shut shut:${day(-days(30))}`],
        ],
        ['closed', world([ended(-days(40))], { closedAt: last }), [`closed closed:${D}`]],
      ];
      const worlds = cases.map(([, w]) => w);
      await seed(c, worlds);
      await advance(c);
      const rows = await claimAll(c);
      expect(Object.fromEntries(cases.map(([name, w]) => [name, keysOf(rows, w)]))).toEqual(
        Object.fromEntries(cases.map(([name, , want]) => [name, want])),
      );
      expect(await claimAll(c), 'a second claim').toEqual([]);
      expect(await claimFor(c, 'eu'), 'the other claim').toEqual([]);
    });
  });

  it('of a life: cancelled, taken back, cancelled again, ended, bought again, ended again', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const s = cancelled(days(20));
      const w = world([s]);
      await seed(c, [w]);
      const turn = async (change: Partial<Sub>) => {
        Object.assign(s, change);
        await save(c, [[w, s]]);
        await advance(c);
        return keysOf(await claimAll(c), w);
      };
      await advance(c);
      expect(keysOf(await claimAll(c), w)).toEqual([`ending ending:${day(days(20))}`]);
      expect(await turn({ atPeriodEnd: false })).toEqual([]);
      expect(await turn({ atPeriodEnd: true }), 'the same day is told once').toEqual([]);
      // Staff cancel it at once; it stays open until the day he was told: no second mail about that day.
      expect(await turn({ status: 'canceled', ended: 0 })).toEqual([]);
      expect(await turn({ ended: -days(1), periodEnd: -days(1) })).toEqual([
        `ended ended:${day(-days(1))}`,
      ]);
      const next = sub('active', { periodEnd: days(30) });
      await save(c, [[w, next]]);
      await advance(c);
      expect(await claimAll(c)).toEqual([]);
      Object.assign(next, { status: 'canceled', ended: 0, periodEnd: 0, atPeriodEnd: true });
      await save(c, [[w, next]]);
      await advance(c);
      expect(keysOf(await claimAll(c), w)).toEqual([`ended ended:${day(0)}`]);
    });
  });

  it('a workspace that is cancelled while it owes is told its last day once the debt is paid', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const w = world([cancelled(days(20))], { since: -60 });
      await seed(c, [w]);
      expect(keysOf(await claimAll(c), w)).toEqual([`payment_failed past_due:${day(-60)}:d0`]);
      await clock(c, [[w, null]]);
      expect(keysOf(await claimAll(c), w)).toEqual([`ending ending:${day(days(20))}`]);
    });
  });

  it('a day whose mail failed three times before the end is told after it', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const s = cancelled(days(8));
      const w = world([s]);
      await seed(c, [w]);
      const key = `ending:${day(days(8))}`;
      expect(keysOf(await claimAll(c), w)).toEqual([`ending ${key}`]);
      Object.assign(s, { status: 'canceled', ended: 0 });
      await save(c, [[w, s]]);
      expect(await claimAll(c), 'still tried').toEqual([]);
      for (const attempt of [2, 3]) {
        await age(c, w, HOUR + 1);
        expect(keysOf(await claimAll(c), w)[0], `attempt ${attempt}`).toBe(`ending ${key}`);
      }
      await age(c, w, HOUR + 1);
      expect(keysOf(await claimAll(c), w)).toEqual([`ending ${key}:open:${day(days(8))}`]);
    });
  });

  it('nobody is told `closed`, new or again, while a deletion is past its line', async () => {
    await rolledBack(async (c) => {
      const mark = { removalStartedAt: '2026-01-01T00:00:00Z' };
      const cases: [string, string, string, object, boolean][] = [
        ['past the line', 'delete', 'running', mark, false],
        ['past the line, waiting', 'delete', 'queued', mark, false],
        ['past the line, failed', 'delete', 'failed', mark, false],
        ['of an older release, by its phase', 'delete', 'running', { phase: 'purge' }, false],
        ['waiting for its names, by its phase', 'delete', 'running', { phase: 'names' }, false],
        ['of an older release, by its files', 'delete', 'running', { filesRemoved: 3 }, false],
        ['before the line', 'delete', 'running', { phase: 'retain' }, true],
        ['cancelled', 'delete', 'cancelled', mark, true],
        ['an export', 'export', 'running', { phase: 'platform' }, true],
      ];
      const plant = async () => {
        const worlds = cases.map(() => world([ended(-days(100))], { closedAt: -days(1) }));
        await seed(c, worlds);
        await advance(c);
        return worlds;
      };
      const operate = async (worlds: World[]) => {
        for (const [n, [, kind, state, cursor]] of cases.entries()) {
          await c.query(
            `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
             values ($1::uuid, $2::uuid, $3, $4, $5::text::jsonb)`,
            [uuid(), worlds[n]?.id, kind, state, JSON.stringify(cursor)],
          );
        }
      };
      const told = (rows: Notice[], worlds: World[]) =>
        Object.fromEntries(
          cases.map(([name], n) => [name, keysOf(rows, worlds[n] as World).length === 1]),
        );
      const want = Object.fromEntries(cases.map(([name, , , , yes]) => [name, yes]));
      const fresh = await plant();
      await operate(fresh);
      expect(told(await claimAll(c), fresh)).toEqual(want);
      const claimed = await plant();
      expect(Object.values(told(await claimAll(c), claimed))).not.toContain(false);
      await operate(claimed);
      for (const w of claimed) await age(c, w, HOUR + 1);
      expect(told(await claimAll(c), claimed)).toEqual(want);
    });
  });

  it('each key is claimed once and by the region that serves the tenant, by servers that claim at the same moment', async () => {
    const worlds = Array.from({ length: 40 }, (_, n) =>
      [
        () => world([cancelled(days(20))]),
        () => world([ended(-days(5))], { hold: untold(-days(5)) }),
        () => world([ended(-days(5))], { shut: days(30) }),
        () => world([ended(-days(5))]),
      ][n % 4]?.(),
    ) as World[];
    const inNa = new Set(worlds.filter((_, n) => n % 8 < 4).map((w) => w.id));
    await onDatabase(async (c) => {
      await seed(c, worlds);
      await c.query(`update platform.tenants set region = 'na' where id = any($1::uuid[])`, [
        [...inNa],
      ]);
      await advance(c);
      await c.query('analyze platform.tenant_billing');
    });
    try {
      const claims = await Promise.all(
        ['eu', 'na', 'eu', 'na', 'eu', 'ca'].map((region) =>
          onDatabase(async (c) => {
            const mine: [string, Notice][] = [];
            for (let round = 0; round < 12; round += 1) {
              for (const row of await claimFor(c, region, 3)) mine.push([region, row]);
            }
            return mine;
          }),
        ),
      );
      const all = claims.flat();
      for (const [region, row] of all) {
        expect(region).toBe(inNa.has(row.tenant_id) ? 'na' : 'eu');
      }
      expect(all.map(([, row]) => row.tenant_id).sort()).toEqual(worlds.map((w) => w.id).sort());
      expect(new Set(all.map(([, row]) => `${row.tenant_id} ${row.key}`)).size).toBe(40);
    } finally {
      await forget(worlds);
    }
  });

  it('a server that does not know the kind leaves the notice, and it is claimed again after an hour', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(-days(5))], { hold: untold(-days(5)) });
      const shut = world([ended(-days(5))]);
      await seed(c, [w, shut]);
      await advance(c);
      const first = await claimFor(c, 'eu');
      expect(first.map((r) => r.kind).sort()).toEqual(['ended', 'ending']);
      await age(c, w, HOUR - 60);
      await age(c, shut, HOUR - 60);
      expect(await claimFor(c, 'eu')).toEqual([]);
      await age(c, w, 61);
      await age(c, shut, 61);
      expect(await claimFor(c, 'na')).toEqual([]);
      expect(await claimFor(c, 'eu')).toEqual(first);
    });
  });
});

describe('the held notice', () => {
  const last = -days(5);
  const held = () => world([ended(last)], { hold: untold(last) });

  it('names the UTC day 15 days on, the same after a repeat across midnight; told, it is open at least 14 days and no second mail names that day', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const w = held();
      await seed(c, [w]);
      const [notice] = await claimAll(c);
      const key = String(notice?.key);
      expect(key).toBe(`ending:${day(last)}:held`);
      expect((await named(c, w, key))?.toISOString()).toBe(`${day(days(15))}T00:00:00.000Z`);

      // The process died; the first claim was yesterday.
      await c.query(
        `update platform.billing_notices
            set claimed_at = claimed_at - interval '1 day', names_day = names_day - interval '1 day'`,
      );
      expect(await claimAll(c)).toEqual([notice]);
      const mailed = (await named(c, w, key)) as Date;
      expect(mailed.toISOString()).toBe(`${day(days(14))}T00:00:00.000Z`);
      expect((await read(c, [w]))[0]).toMatchObject({ state: 'active', held: true });

      // He read "until <day>"; what stands is that day, and never less than 14 days from the telling.
      expect(await tell(c, w, mailed)).toBe(days(14));
      expect((await read(c, [w]))[0]).toMatchObject({ held: false, openUntil: days(14) });
      // Died again before the notice was marked as sent: the day stays.
      expect(await tell(c, w, mailed)).toBe(days(14));
      await sent(c, w, key);
      await age(c, w, 2 * HOUR);
      expect(await claimAll(c)).toEqual([]);
      const rows = await c.query(
        `select key, sent_at is not null as sent, names_day is not null as names
           from platform.billing_notices order by key`,
      );
      expect(rows).toEqual([
        { key, sent: true, names: true },
        { key: `ending:${day(last)}:open:${day(days(14))}`, sent: true, names: false },
      ]);
    });
  });

  it('of a workspace that is paid for longer names that day', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(last, { periodEnd: days(200) })], { hold: untold(days(200)) });
      await seed(c, [w]);
      const [notice] = await claimAll(c);
      const mailed = (await named(c, w, String(notice?.key))) as Date;
      expect(await secs(c, mailed)).toBe(days(200));
      expect(await tell(c, w, mailed)).toBe(days(200));
      await sent(c, w, String(notice?.key));
      expect(await claimAll(c)).toEqual([]);
    });
  });

  it('after three failed sends it stays open; a date of staff brings the notice anew, with that day', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const w = held();
      await seed(c, [w]);
      for (const attempt of [1, 2, 3]) {
        expect(await claimAll(c), `attempt ${attempt}`).toHaveLength(1);
        await age(c, w, HOUR + 1);
      }
      expect(await claimAll(c)).toEqual([]);
      await advance(c);
      expect((await read(c, [w]))[0]).toMatchObject({ state: 'active', held: true });
      // Two days on is too near to tell anybody: 14 days from the hold.
      await dates(c, [[w, null, days(2)]]);
      const from = days(14) - 60;
      expect(keysOf(await claimAll(c), w)).toEqual([
        `ending ending:${day(last)}:open:${day(from)}`,
      ]);
      await dates(c, [[w, null, days(30)]]);
      const next = `ending:${day(last)}:open:${day(days(30))}`;
      expect(keysOf(await claimAll(c), w)).toEqual([`ending ${next}`]);
      expect(await named(c, w, next), 'only a held notice stores its day').toBeNull();
    });
  });

  it('a told day is not claimed again; a day staff moved meanwhile is', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const [paid, planned, moved, later] = [
        world([ended(last)], { hold: { for: last, at: 0, until: days(14) } }),
        world([cancelled(days(3))], { hold: { for: days(14), at: 0, until: days(14) } }),
        world([ended(last)], { shut: days(30) }),
        held(),
      ];
      await seed(c, [paid, planned, moved, later]);
      // The mail of a plain cancellation names the day it is open until: it is told that day.
      expect(await tell(c, planned, await at(c, days(14)))).toBe(days(14));
      expect(await tell(c, paid, await at(c, days(14)))).toBe(days(14));
      const told = await at(c, days(30));
      await dates(c, [
        [moved, null, days(40)],
        [later, null, days(60)],
      ]);
      expect(await tell(c, moved, told)).toBe(days(40));
      expect(await tell(c, later, await at(c, days(15)))).toBe(days(60));
      const rows = await claimAll(c);
      expect(keysOf(rows, paid)).toEqual([]);
      expect(keysOf(rows, moved)).toEqual([`ending ending:${day(last)}:open:${day(days(40))}`]);
      expect(keysOf(rows, later)).toEqual([`ending ending:${day(last)}:open:${day(days(60))}`]);
      expect(keysOf(rows, planned)).toEqual([`ending ending:${day(days(3))}`]);
      Object.assign(planned.subs[0] as Sub, { status: 'canceled', ended: 0, periodEnd: days(3) });
      await save(c, [[planned, planned.subs[0] as Sub]]);
      expect((await read(c, [planned]))[0]).toMatchObject({ openUntil: days(14) });
      expect(await claimAll(c), 'it ended, open until the day he was told').toEqual([]);
    });
  });

  it('a told day is not told again when the last paid day moves', async () => {
    await rolledBack(async (c) => {
      const day = await calendar(c);
      const hold = (last: number) => ({ for: last, at: 0, until: days(14) });
      const [late, leftover] = [
        world([cancelled(days(3))], { hold: hold(days(14)) }),
        world([ended(last), sub('unpaid')], { hold: hold(last) }),
      ];
      await seed(c, [late, leftover]);
      for (const { tenant_id, key } of await claimAll(c)) {
        const w = [late, leftover].find((x) => x.id === tenant_id) as World;
        expect(await tell(c, w, await at(c, days(14)))).toBe(days(14));
        await sent(c, w, key);
      }
      // One ends a day later than planned; what was left behind beside the other is cancelled.
      Object.assign(late.subs[0] as Sub, { status: 'canceled', ended: days(4) });
      Object.assign(leftover.subs[1] as Sub, { status: 'canceled', ended: 0 });
      await save(c, [
        [late, late.subs[0] as Sub],
        [leftover, leftover.subs[1] as Sub],
      ]);
      expect(await read(c, [late, leftover])).toMatchObject([
        { endedAt: days(4), openUntil: days(14) },
        { endedAt: 0, openUntil: days(14) },
      ]);
      expect(await claimAll(c)).toEqual([]);
      // Another day is told, under the last paid day of now.
      await dates(c, [[leftover, null, days(30)]]);
      expect(keysOf(await claimAll(c), leftover)).toEqual([
        `ending ending:${day(0)}:open:${day(days(30))}`,
      ]);
    });
  });

  it('a told day counts as told beside a hold that belongs to an earlier end', async () => {
    await rolledBack(async (c) => {
      // Never told before the release, bought again, cancelled again, and staff gave ten days.
      const w = world([ended(-days(40)), cancelled(days(5))], {
        hold: untold(-days(40)),
        shut: days(10),
      });
      await seed(c, [w]);
      const [notice] = await claimAll(c);
      expect(await tell(c, w, await at(c, days(10)))).toBe(days(10));
      await sent(c, w, String(notice?.key));
      Object.assign(w.subs[1] as Sub, { status: 'canceled', ended: 0 });
      await save(c, [[w, w.subs[1] as Sub]]);
      expect((await read(c, [w]))[0]).toMatchObject({ endedAt: days(5), openUntil: days(10) });
      expect(await claimAll(c)).toEqual([]);
    });
  });

  it('telling shortens no hold that has a day, gives none without a day, and does nothing for a stranger', async () => {
    await rolledBack(async (c) => {
      const dated = world([ended(last)], { hold: { for: last, at: 0, until: days(40) } });
      const [near, none, closed, owes] = [held(), held(), held(), held()];
      closed.closedAt = -days(1);
      owes.since = -days(6);
      await seed(c, [dated, near, none, closed, owes]);
      expect(await tell(c, dated, await at(c, days(3)))).toBe(days(40));
      expect(await tell(c, near, await at(c, days(3))), 'never less than 14 days').toBe(days(14));
      expect(await tell(c, none, null)).toBeNull();
      expect(await tell(c, none, 'infinity')).toBeNull();
      expect(await tell(c, world(), await at(c, days(20)))).toBeNull();
      // Told all the same: the day counts when it is opened again, or the debt is paid.
      expect(await tell(c, closed, await at(c, days(20)))).toBeNull();
      expect(await tell(c, owes, await at(c, days(20)))).toBeNull();
      const until = (await stored(c, [dated, near, none, closed, owes])).map((s) => s.hold?.until);
      expect(until).toEqual([days(40), days(14), Infinity, days(20), days(20)]);
      expect((await claimAll(c)).filter((r) => r.tenant_id === none.id)).toHaveLength(1);
    });
  });
});

interface Late {
  tenant_id: string;
  stripe_subscription_id: string;
  planned_end: Date | null;
  report: boolean;
}
const late = (c: SqlRunner, limit = BIG, region = 'eu') =>
  c.query<Late>('select * from platform_api.billing_ends_to_check($1::text, $2::int)', [
    region,
    limit,
  ]);
const answered = (c: SqlRunner, id: string) =>
  c.query('select platform_api.billing_end_answered($1::text)', [id]);
/** Time passes for what is noted about the questions, and for nothing else. */
const later = (c: SqlRunner, by: number) =>
  c.query(
    `update platform.billing_end_checks
        set first_asked_at = first_asked_at - make_interval(secs => $1::float8),
            asked_at = asked_at - make_interval(secs => $1::float8),
            answered_at = answered_at - make_interval(secs => $1::float8),
            reported_at = reported_at - make_interval(secs => $1::float8)`,
    [by],
  );
/** Removes committed workspaces again. */
const forget = (worlds: World[]) =>
  onDatabase(async (c) => {
    const ids = [worlds.map((w) => w.id)];
    await c.query(
      `delete from platform.billing_end_checks where stripe_subscription_id in
         (select stripe_subscription_id from auth.subscription where reference_id = any($1::uuid[]))`,
      ids,
    );
    await c.query('delete from auth.subscription where reference_id = any($1::uuid[])', ids);
    await c.query('delete from auth.organization where id = any($1::uuid[])', ids);
    for (const table of ['billing_notices', 'tenant_overrides', 'tenant_billing']) {
      await c.query(`delete from platform.${table} where tenant_id = any($1::uuid[])`, ids);
    }
    await c.query('delete from platform.tenants where id = any($1::uuid[])', ids);
  });

describe('the ends Stripe is asked about', () => {
  it('are of two sorts, of current subscriptions and of the region alone: a passed end each time, a lost renewal once a day', async () => {
    await rolledBack(async (c) => {
      const MIN = 60;
      const cases: [string, World, Time | 'not'][] = [
        ['its end passed', world([cancelled(-11 * MIN)]), -11 * MIN],
        [
          'its own day passed',
          world([sub('past_due', { periodEnd: -days(9), cancelAt: -days(1) })]),
          -days(1),
        ],
        [
          'a trial, cancelled',
          world([sub('trialing', { periodEnd: -days(2), atPeriodEnd: true })]),
          -days(2),
        ],
        ['its end passed a moment ago', world([cancelled(-9 * MIN)]), 'not'],
        ['its end is to come', world([cancelled(days(3))]), 'not'],
        [
          'its period is long over, its day to come',
          world([sub('active', { periodEnd: -days(9), cancelAt: days(3) })]),
          'not',
        ],
        ['its renewal is late', world([sub('active', { periodEnd: -days(3) - MIN })]), null],
        ['its renewal is late by two days', world([sub('active', { periodEnd: -days(2) })]), 'not'],
        ['it is over', world([ended(-days(9))]), 'not'],
        ['unpaid', world([sub('unpaid', { periodEnd: -days(9) })]), 'not'],
        ['no day at all', world([sub('active')]), 'not'],
      ];
      const elsewhere = world([cancelled(-days(1))]);
      const worlds = cases.map(([, w]) => w);
      await seed(c, [...worlds, elsewhere]);
      await c.query(`update platform.tenants set region = 'na' where id = $1::uuid`, [
        elsewhere.id,
      ]);
      const ask = async (region = 'eu') => {
        const out: Record<string, Time> = {};
        for (const r of await late(c, BIG, region)) {
          const [name] = cases.find(([, w]) => w.id === r.tenant_id) ?? ['elsewhere'];
          out[name] = r.planned_end === null ? null : await secs(c, r.planned_end);
        }
        return out;
      };
      const want = Object.fromEntries(
        cases.filter(([, , t]) => t !== 'not').map(([name, , t]) => [name, t]),
      );
      const { 'its renewal is late': _daily, ...each } = want;
      expect(await late(c, 0)).toEqual([]);
      expect(await ask()).toEqual(want);
      await later(c, 600);
      expect(await ask(), 'ten minutes later').toEqual(each);
      await later(c, DAY - 600);
      expect(await ask(), 'a day later').toEqual(want);
      expect(await ask('na')).toEqual({ elsewhere: -days(1) });
      expect(await ask('ca')).toEqual({});
    });
  });

  it('300 come in turns, none twice before each had its turn, and no two servers get the same', async () => {
    const worlds = Array.from({ length: 300 }, (_, n) =>
      world([n % 3 === 0 ? sub('active', { periodEnd: -days(4) - n }) : cancelled(-days(1) - n)]),
    );
    const all = worlds.map((w) => w.subs[0]?.id as string).sort();
    const daily = new Set(worlds.filter((_, n) => n % 3 === 0).map((w) => w.subs[0]?.id));
    await onDatabase((c) => seed(c, worlds));
    try {
      // Each call is a transaction of its own; three servers at the same moment.
      const first: string[] = [];
      for (let round = 0; round < 5; round += 1) {
        const got = await Promise.all([1, 2, 3].map(() => onDatabase((c) => late(c, 20))));
        for (const row of got.flat()) first.push(row.stripe_subscription_id);
      }
      expect(first.sort()).toEqual(all);
      // The lost renewals had their turn for today; the 200 others start again, the longest not asked first.
      const second: string[] = [];
      for (let round = 0; round < 10; round += 1) {
        const before = await onDatabase((c) =>
          c.query(
            'select stripe_subscription_id as id, asked_at::text as asked from platform.billing_end_checks',
          ),
        );
        const got = (await onDatabase((c) => late(c, 20))).map((r) => r.stripe_subscription_id);
        expect(got).toHaveLength(20);
        const askedOf = (mine: boolean) =>
          before
            .filter((r) => !daily.has(r.id as string) && got.includes(r.id as string) === mine)
            .map((r) => String(r.asked))
            .sort();
        const [longest] = askedOf(false);
        expect(String(askedOf(true).at(-1)) <= String(longest), `round ${round}`).toBe(true);
        second.push(...got);
      }
      expect(second.sort()).toEqual(all.filter((id) => !daily.has(id)));
    } finally {
      await forget(worlds);
    }
  });

  it('a row without an answer for more than a day is reported, once a day; one that was answered is not', async () => {
    await rolledBack(async (c) => {
      const [silent, answers, renewal] = [
        cancelled(-days(1)),
        cancelled(-days(1)),
        sub('active', { periodEnd: -days(9) }),
      ];
      await seed(
        c,
        [silent, answers, renewal].map((s) => world([s])),
      );
      const reported = async (answer = true) => {
        const rows = await late(c);
        if (answer) await answered(c, answers.id);
        const name = (id: string) =>
          id === silent.id ? 'silent' : id === answers.id ? 'answers' : 'renewal';
        return rows
          .filter((r) => r.report)
          .map((r) => name(r.stripe_subscription_id))
          .sort();
      };
      expect(await reported()).toEqual([]);
      await later(c, DAY);
      expect(await reported(), 'a day, not more').toEqual([]);
      await later(c, 600);
      expect(await reported()).toEqual(['silent']);
      await later(c, 600);
      expect(await reported()).toEqual([]);
      await later(c, DAY - 600);
      expect(await reported()).toEqual(['renewal', 'silent']);
      // It falls silent after an answer: a day from the first question without one.
      await later(c, 600);
      expect(await reported(false)).toEqual([]);
      await later(c, DAY - 60);
      expect(await reported(false)).toEqual(['renewal', 'silent']);
      await later(c, 120);
      expect(await reported(false)).toEqual(['answers']);
    });
  });

  it('silence about an earlier end is not reported at the first question about a later one', async () => {
    await rolledBack(async (c) => {
      const [end, renewal] = [cancelled(-days(1)), sub('active', { periodEnd: -days(4) })];
      const [a, b] = [world([end]), world([renewal])];
      await seed(c, [a, b]);
      const periods = (endAt: number, renewalAt: number) => {
        Object.assign(end, { periodEnd: endAt });
        Object.assign(renewal, { periodEnd: renewalAt });
        return save(c, [
          [a, end],
          [b, renewal],
        ]);
      };
      expect(await late(c)).toHaveLength(2);
      // The news came by events, no question was answered; 40 days on the next period is late.
      await later(c, days(40));
      await periods(-HOUR, -days(4));
      expect((await late(c)).map((r) => r.report)).toEqual([false, false]);
      // A day passes, for the periods too.
      await later(c, DAY + 60);
      await periods(-HOUR - DAY - 60, -days(5) - 60);
      expect((await late(c)).map((r) => r.report)).toEqual([true, true]);
    });
  });

  it('what is noted leaves the token of the subscription and an unpaid period as they were', async () => {
    await rolledBack(async (c) => {
      const s = cancelled(-days(1));
      await seed(c, [world([s])]);
      await c.query(
        `insert into platform.billing_end_checks (stripe_subscription_id, period_unpaid) values ($1, true)`,
        [s.id],
      );
      const token = () =>
        c.query('select * from platform.billing_subscription_state($1::text)', [s.id]);
      const before = await token();
      expect(before).toHaveLength(1);
      expect(await late(c)).toHaveLength(1);
      await answered(c, s.id);
      expect(await token()).toEqual(before);
      await answered(c, 'sub_never_asked');
      const notes = await c.query(
        `select stripe_subscription_id as id, period_unpaid, answered_at = now() as answered
           from platform.billing_end_checks`,
      );
      expect(notes).toEqual([{ id: s.id, period_unpaid: true, answered: true }]);
    });
  });

  it('INVALID_LIMIT for null and a negative limit', async () => {
    for (const limit of [null, -1]) {
      const failed = onDatabase((c) => late(c, limit as number));
      await expect(failed).rejects.toThrow('INVALID_LIMIT');
    }
  });
});

describe('the payment page of a closed workspace (5992)', () => {
  const TERMS = 'a'.repeat(64);
  const store = async (c: SqlRunner, w: World, version: number, session: string | null) => {
    const [row] = await c.query(
      'select platform_api.billing_checkout_store($1::uuid, $2::int, $3::text, $4::text) as ok',
      [w.id, version, session, session === null ? null : TERMS],
    );
    return row?.ok;
  };
  const session = async (c: SqlRunner, w: World) => {
    const [row] = await c.query('select * from platform_api.billing_checkout_session($1::uuid)', [
      w.id,
    ]);
    return [row?.session_id, row?.version];
  };
  const close = (c: SqlRunner, w: World) =>
    c.query(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [w.id],
    );
  const pidOf = async (c: SqlRunner) =>
    Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);
  const waits = async (c: SqlRunner, pid: number) => {
    for (let n = 0; n < 250; n += 1) {
      const [row] = await c.query(
        'select exists (select 1 from pg_locks where pid = $1::int and not granted) as waits',
        [pid],
      );
      if (row?.waits) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`backend ${pid} never waited`);
  };

  it('is not stored; one that is there is forgotten; an ended workspace that is only shut can buy', async () => {
    await rolledBack(async (c) => {
      const w = world([ended(-days(5))]);
      await seed(c, [w]);
      await advance(c);
      expect(await store(c, w, 0, 'cs_test_1')).toBe(true);
      await close(c, w);
      expect(await store(c, w, 1, 'cs_test_2')).toBe(false);
      expect(await session(c, w)).toEqual(['cs_test_1', 1]);
      expect(await store(c, w, 1, null)).toBe(true);
      expect(await session(c, w)).toEqual([null, 2]);
      expect(await store(c, w, 2, 'cs_test_3')).toBe(false);
    });
  });

  it('is refused while the closing is not committed yet, and stored when the closing is taken back', async () => {
    const [closes, stays] = [world([ended(-days(5))]), world([ended(-days(5))])];
    await onDatabase((c) => seed(c, [closes, stays]));
    try {
      for (const [w, end, ok] of [
        [closes, 'commit', false],
        [stays, 'rollback', true],
      ] as const) {
        await onDatabase((closer) =>
          onDatabase(async (buyer) => {
            const pid = await pidOf(buyer);
            await closer.query('begin');
            await close(closer, w);
            const stored = store(buyer, w, 0, 'cs_test_1');
            await waits(closer, pid);
            await closer.query(end);
            expect(await stored).toBe(ok);
          }),
        );
      }
    } finally {
      await forget([closes, stays]);
    }
  });

  it('a deletion that wants the row waits for a purchase under way and then sees its session', async () => {
    const w = world([ended(-days(5))]);
    await onDatabase((c) => seed(c, [w]));
    try {
      await onDatabase((line) =>
        onDatabase(async (buyer) => {
          const pid = await pidOf(line);
          await buyer.query('begin');
          expect(await store(buyer, w, 0, 'cs_test_1')).toBe(true);
          await line.query('begin');
          // As `lockTenant` of packages/server-admin/src/tenant-lock.ts.
          const locked = line.query(
            'select status from platform.tenants where id = $1::uuid for update',
            [w.id],
          );
          await waits(buyer, pid);
          await buyer.query('commit');
          await locked;
          expect(await session(line, w)).toEqual(['cs_test_1', 1]);
          await line.query('rollback');
        }),
      );
    } finally {
      await forget([w]);
    }
  });
});

describe('through platformApi(), as the role of the servers', () => {
  it('the day of a notice, the telling of it, the question to Stripe and its answer', async () => {
    const api = platformApi('client');
    const { tenantId } = await createTestTenant();
    // A region of its own, in the shared database: no other tenant is asked about.
    const region = `t${tenantId.replaceAll('-', '').slice(-10)}`;
    const [over, late] = [`sub_over_${uuid()}`, `sub_late_${uuid()}`];
    const sql = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    try {
      await sql('update platform.tenants set region = $2 where id = $1::uuid', [tenantId, region]);
      await sql(
        `insert into auth.organization (id, name, slug, created_at)
         values ($1::uuid, 'E', 'ended-' || $1, now()) on conflict (id) do nothing`,
        [tenantId],
      );
      await sql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, ended_at)
         values ($1::uuid, 'standard', $2::uuid, $3, 'canceled', now() - interval '5 days')`,
        [uuid(), tenantId, over],
      );
      await sql(
        `insert into platform.tenant_billing (tenant_id, end_hold_for, end_hold_at, end_hold_until)
         values ($1::uuid, now(), now(), 'infinity')
         on conflict (tenant_id) do update
           set end_hold_for = excluded.end_hold_for, end_hold_at = excluded.end_hold_at,
               end_hold_until = excluded.end_hold_until`,
        [tenantId],
      );
      const [notice, ...more] = await api.billing_notices_claim_region(region, 10);
      expect(more).toEqual([]);
      expect(notice).toMatchObject({ tenantId, kind: 'ending' });
      const day = await api.billing_notice_day(tenantId, String(notice?.key));
      expect(day?.toISOString()).toMatch(/T00:00:00.000Z$/);
      expect(await api.billing_notice_day(tenantId, 'ending:2000-01-01:held')).toBeNull();
      expect((await api.workspace_end(tenantId)).held).toBe(true);
      expect(await api.billing_end_told(tenantId, day as Date)).toEqual(day);
      expect(await api.workspace_end(tenantId)).toMatchObject({ held: false, openUntil: day });
      expect(await api.billing_end_told(uuid(), day as Date)).toBeNull();

      const end = new Date(Date.now() - 3_600_000);
      await sql(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end)
         values ($1::uuid, 'standard', $2::uuid, $3, 'active', $4::timestamptz, true)`,
        [uuid(), tenantId, late, end.toISOString()],
      );
      expect(await api.billing_ends_to_check(region, 0)).toEqual([]);
      expect(await api.billing_ends_to_check(region, 10)).toEqual([
        { tenantId, subscriptionId: late, plannedEnd: end, report: false },
      ]);
      await api.billing_end_answered(late);
      const [row] = await sql(
        `select asked_at is not null as asked, answered_at is not null as answered
           from platform.billing_end_checks where stripe_subscription_id = $1`,
        [late],
      );
      expect(row).toEqual({ asked: true, answered: true });
      await expect(api.billing_ends_to_check(region, -1)).rejects.toMatchObject({
        code: 'INVALID_LIMIT',
      });
    } finally {
      await sql('delete from platform.billing_end_checks where stripe_subscription_id = $1', [
        late,
      ]);
      await sql('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
      await sql(`update platform.tenants set region = 'eu' where id = $1::uuid`, [tenantId]);
    }
  });
});

describe('how the sweep finds its workspaces (migration 6004)', () => {
  it('moves the same workspaces to the same states as the body of 5991, whatever they hold', async () => {
    const STATUSES = [
      'active',
      'trialing',
      'past_due',
      'canceled',
      'unpaid',
      'paused',
      'incomplete',
    ];
    STATUSES.push('incomplete_expired', 'one Stripe adds one day');
    const pairs = STATUSES.flatMap((one, n) => [
      [one],
      ...STATUSES.slice(n).map((two) => [one, two]),
    ]);
    const triples = STATUSES.map(
      (one, n) => [one, STATUSES[(n + 2) % 9], STATUSES[(n + 5) % 9]] as string[],
    );
    const worlds: World[] = [];
    const states: string[] = [];
    for (const statuses of [[], ...pairs, ...triples])
      for (const since of [null, days(-5), days(-60)])
        for (const trialEnds of [null, days(-40), days(5)])
          for (const closedAt of [null, days(-1)])
            for (const state of [
              'active',
              'past_due',
              'shut',
              'trialing',
              'restricted',
              'closed',
            ]) {
              const day = days(-3 - (worlds.length % 7));
              const subs = statuses.map((status) =>
                status === 'canceled' ? ended(day) : sub(status, { periodEnd: days(9) }),
              );
              worlds.push(
                world(subs, {
                  since,
                  trialEnds,
                  closedAt,
                  // One in five has a hold, one in seven a date of staff's.
                  hold: worlds.length % 5 === 0 ? untold(day) : null,
                  shut: worlds.length % 7 === 0 ? days(2) : null,
                }),
              );
              states.push(state);
            }
    // Stored, and each pair of calls in a short transaction: one that writes for long holds up the change
    // feed of every database of the server (F-KEEPER57-1).
    await storedFor(async (c) => {
      await seedStored(c, worlds);
      await c.query(
        `update platform.tenant_billing b set state = x.state
           from unnest($1::uuid[], $2::text[]) x(id, state) where b.tenant_id = x.id`,
        [worlds.map((w) => w.id), states],
      );
      // And some without a billing row.
      await c.query('delete from platform.tenant_billing where tenant_id = any($1::uuid[])', [
        worlds.filter((_, n) => n % 50 === 49).map((w) => w.id),
      ]);
      await oldBody(c, '5991_workspace_end_sweep.sql', 'billing_advance', 'ended_cost');
      await c.query('analyze platform.tenants, platform.tenant_billing, auth.subscription');
      const done = async (schema: string, limit: number) => {
        await c.query('savepoint one');
        const moved = await c.query(`select * from ${schema}.billing_advance($1::int)`, [limit]);
        const left = await c.query(
          `select b.tenant_id, b.state, b.state_since, t.status, t.closed_at
             from platform.tenant_billing b join platform.tenants t on t.id = b.tenant_id
            order by b.tenant_id`,
        );
        await c.query('rollback to savepoint one');
        return { moved, left };
      };
      for (const limit of [BIG, 100, 0]) {
        const { before, after } = await undone(c, async () => ({
          before: await done('ended_cost', limit),
          after: await done('platform_api', limit),
        }));
        expect(after).toEqual(before);
        if (limit === BIG) {
          // A hold keeps an ended workspace open, for both bodies: of those with nothing but their end,
          // each one that has a hold, and none of the others.
          const over = worlds.filter(
            (w) =>
              w.subs.length > 0 &&
              w.subs.every((s) => s.status === 'canceled') &&
              [w.since, w.trialEnds, w.closedAt, w.shut].every((at) => at === null),
          );
          const open = (rows: typeof before.left) => {
            const states = new Map(rows.map((row) => [row.tenant_id, row.state]));
            return over
              .filter((w) => states.has(w.id) && states.get(w.id) !== 'shut')
              .map((w) => w.id);
          };
          const held = over.filter((w) => w.hold).map((w) => w.id);
          expect(held.length).toBeGreaterThan(0);
          expect(held.length).toBeLessThan(over.length);
          expect(open(before.left)).toEqual(held);
          expect(open(after.left)).toEqual(held);
          expect(new Set(before.moved.map((m) => `${m.from_state} ${m.to_state}`)).size).toBe(30);
          expect(before.moved.length).toBeLessThan(worlds.length);
        }
      }
    });
  }, 120_000);
});
