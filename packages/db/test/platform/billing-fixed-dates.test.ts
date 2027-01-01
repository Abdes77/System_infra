// Migration 5985 (TUI08S07b, server repair): a fixed date staff gave (`tenant_overrides.grace_until`,
// `shut_until`) belongs to one debt. When the clock of an overdue payment stops both are cleared,
// whoever stops it (but for a workspace whose subscriptions are over, migration 5990: a date to come is a
// later end staff promised); when it starts, those from before the start of that debt. The dates that are stored
// are cleared once by the file itself, which runs here on temporary copies of the two tables, so it
// changes no row another test reads. With the staff API and the events of Stripe:
// packages/server-admin/test/overrides/fixed-dates.test.ts.
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { authDb, platformApi, type SqlRunner } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/5985_billing_fixed_dates_settled.sql', import.meta.url),
  'utf8',
);
/** Its statements; an empty line ends each, none stands inside a function. */
const STATEMENTS = MIGRATION.replace(/^--.*$/gm, '')
  .split(/;\n\s*\n|;\s*$/)
  .filter((text) => text.trim() !== '');
const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const subscribed: string[] = [];
/** A subscription of the customer in `status`, with the organization its row needs. */
async function subscribe(id: string, status: string): Promise<string> {
  subscribed.push(id);
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Dates', $2, now()) on conflict (id) do nothing`,
    [id, `dates-${id}`],
  );
  await sql(
    `insert into auth.subscription (id, plan, reference_id, status) values ($1::uuid, 'standard', $2::uuid, $3)`,
    [uuid(), id, status],
  );
  return id;
}
afterAll(async () => {
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [subscribed]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [subscribed]);
});
const at = (seconds: number) => new Date(Math.floor(Date.now() / 1000 + seconds) * 1000);

describe('the clock of an overdue payment and the fixed dates', () => {
  /** A customer with both dates and terms of its own; `clock`: a payment is overdue. */
  async function customer(clock: boolean): Promise<string> {
    const { tenantId } = await createTestTenant();
    await sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, case when $2::boolean then now() - '3 days'::interval end)
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [tenantId, clock],
    );
    await sql(
      `insert into platform.tenant_overrides
         (tenant_id, billing_policy, grace_days, shut_days, grace_until, shut_until, override_reason)
       values ($1::uuid, 'default', 21, 44, now() + '7 days'::interval, now() + '20 days'::interval, 'why')
       on conflict (tenant_id) do update
         set billing_policy = excluded.billing_policy, grace_days = excluded.grace_days,
             shut_days = excluded.shut_days, grace_until = excluded.grace_until,
             shut_until = excluded.shut_until, override_reason = excluded.override_reason`,
      [tenantId],
    );
    return tenantId;
  }
  const stored = async (tenantId: string) =>
    (
      await sql(
        `select o.billing_policy as policy, o.grace_days, o.shut_days, o.override_reason as reason,
                o.grace_until is not null as grace, o.shut_until is not null as shut,
                b.past_due_since is not null as clock
           from platform.tenant_overrides o join platform.tenant_billing b on b.tenant_id = o.tenant_id
          where o.tenant_id = $1::uuid`,
        [tenantId],
      )
    )[0];
  const TERMS = { policy: 'default', grace_days: 21, shut_days: 44, reason: 'why' };
  const CLEARED = { ...TERMS, grace: false, shut: false, clock: false };

  it.each<[string, (tenantId: string) => Promise<unknown>]>([
    ['billing_set_past_due (an old server)', (t) => api().billing_set_past_due(t, null)],
    [
      'billing_clock_save (a paid invoice)',
      async (t) =>
        expect(
          await api().billing_clock_save(t, null, await api().billing_clock_at(t), at(1)),
        ).toBe(true),
    ],
    [
      'a statement of the staff role',
      (t) =>
        withConn('admin', 'platform', (c) =>
          c.query(
            'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
            [t],
          ),
        ),
    ],
  ])(
    '%s stops it: both dates go, the terms of the customer and its neighbour stay',
    async (_, stop) => {
      const [t, neighbour] = [await customer(true), await customer(true)];
      await stop(t);
      expect(await stored(t)).toEqual(CLEARED);
      expect(await stored(neighbour)).toEqual({ ...TERMS, grace: true, shut: true, clock: true });
    },
  );

  it('a clock that keeps running, or that somebody else wrote since, clears nothing', async () => {
    const t = await customer(true);
    const kept = { ...TERMS, grace: true, shut: true, clock: true };
    await api().billing_set_past_due(t, at(0));
    expect(await stored(t)).toEqual(kept);
    expect(await api().billing_clock_save(t, null, at(-900), at(1))).toBe(false);
    expect(await stored(t)).toEqual(kept);
  });

  it('a clock that does not run: a payment and the start of a debt leave the dates given before', async () => {
    const t = await customer(false);
    const kept = { ...TERMS, grace: true, shut: true };
    await api().billing_set_past_due(t, null);
    expect(await stored(t)).toEqual({ ...kept, clock: false });
    await api().billing_set_past_due(t, at(0));
    expect(await stored(t)).toEqual({ ...kept, clock: true });
  });

  describe('a clock that starts', () => {
    /** The dates `days` from now (the lock date, the shut date) of a customer who owes nothing. */
    async function owingNothing(days: [number, number], trial: number | null = null) {
      const t = await customer(false);
      await sql(
        `update platform.tenant_overrides
            set grace_until = now() + make_interval(days => $2::int),
                shut_until = now() + make_interval(days => $3::int)
          where tenant_id = $1::uuid`,
        [t, ...days],
      );
      await sql(
        `update platform.tenant_billing set trial_ends_at = now() + make_interval(days => $2::int)
          where tenant_id = $1::uuid`,
        [t, trial],
      );
      return t;
    }
    const DAY = 86_400;

    it.each<[string, [number, number], number, [boolean, boolean]]>([
      ['both dates lie before the start: they go', [-90, -60], 0, [false, false]],
      ['the lock date alone lies before it', [-3, 5], 0, [false, true]],
      ['the shut date alone lies before it', [5, -3], 0, [true, false]],
      ['both lie after it: they stay', [5, 20], 0, [true, true]],
      [
        'the start is told late, before dates that have passed: they stay',
        [-3, -1],
        -5,
        [true, true],
      ],
    ])('%s', async (_, days, start, [grace, shut]) => {
      const t = await owingNothing(days);
      await api().billing_set_past_due(t, at(start * DAY));
      expect(await stored(t)).toEqual({ ...TERMS, grace, shut, clock: true });
    });

    it('with the first billing row of the customer, by staff: the same', async () => {
      const t = await owingNothing([-3, 5]);
      await sql('delete from platform.tenant_billing where tenant_id = $1::uuid', [t]);
      await withConn('admin', 'platform', (c) =>
        c.query(
          'insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now())',
          [t],
        ),
      );
      expect(await stored(t)).toEqual({ ...TERMS, grace: false, shut: true, clock: true });
    });

    it('of a trial that ended without a payment: its shut date stays; of one that runs, it goes', async () => {
      const [ended, runs] = [await owingNothing([-3, -2], -9), await owingNothing([-3, -2], 5)];
      for (const t of [ended, runs]) await api().billing_set_past_due(t, at(0));
      expect(await stored(ended)).toEqual({ ...TERMS, grace: false, shut: true, clock: true });
      expect(await stored(runs)).toEqual({ ...TERMS, grace: false, shut: false, clock: true });
    });

    it('of a trial that ended and was paid once: its shut date goes', async () => {
      const t = await owingNothing([-3, -2], -9);
      await subscribe(t, 'past_due');
      await api().billing_set_past_due(t, at(0));
      expect(await stored(t)).toEqual({ ...TERMS, grace: false, shut: false, clock: true });
    });
  });

  describe('a clock that stops when the subscription is over (migration 5990)', () => {
    /** A workspace that owes from before its last paid day, 9 days ago; the shut date, days from now. */
    async function owing(status: string, shut: number): Promise<string> {
      const t = await subscribe(await customer(false), status);
      await sql(
        `update auth.subscription
            set stripe_subscription_id = 'sub_' || id, period_end = now() - '9 days'::interval,
                ended_at = case when status = 'canceled' then now() - '9 days'::interval end
          where reference_id = $1::uuid`,
        [t],
      );
      await sql(
        `update platform.tenant_overrides
            set grace_until = null, shut_until = now() + make_interval(days => $2::int)
          where tenant_id = $1::uuid`,
        [t, shut],
      );
      await sql(
        `update platform.tenant_billing set past_due_since = now() - '15 days'::interval where tenant_id = $1::uuid`,
        [t],
      );
      // The start of the clock clears what lies before it, not these.
      expect(await stored(t)).toMatchObject({ shut: true, clock: true });
      return t;
    }
    const dayOf = async (t: string) =>
      (
        await sql(
          'select shut_until as day from platform.tenant_overrides where tenant_id = $1::uuid',
          [t],
        )
      )[0]?.day as Date | null;
    /** By access, not by the row: what the workspace may do, and since or until when. */
    const access = async (t: string) => {
      const { state, stage } = await api().billing_state(t);
      return { state, stage, openUntil: (await api().workspace_end(t)).openUntil };
    };
    const stops: [string, (t: string) => Promise<unknown>][] = [
      [
        'a payment (the hold, then `billing_clock_save`)',
        async (t) => {
          expect(await api().billing_end_hold(t, null)).toBeInstanceOf(Date);
          expect(
            await api().billing_clock_save(t, null, await api().billing_clock_at(t), at(1)),
          ).toBe(true);
        },
      ],
      [
        'a voided invoice (`billing_clock_save` alone)',
        async (t) =>
          expect(
            await api().billing_clock_save(t, null, await api().billing_clock_at(t), at(1)),
          ).toBe(true),
      ],
      ['`billing_set_past_due` of an old server', (t) => api().billing_set_past_due(t, null)],
    ];

    it.each(stops)('%s: open until the date staff gave, when that is to come', async (_, stop) => {
      const t = await owing('canceled', 40);
      const promised = await dayOf(t);
      await stop(t);
      expect(await access(t)).toEqual({ state: 'active', stage: 'ok', openUntil: promised });
    });

    it.each(stops.slice(1))('%s: a date that has passed goes', async (_, stop) => {
      const t = await owing('canceled', -2);
      await stop(t);
      expect(await stored(t)).toMatchObject({ grace: false, shut: false, clock: false });
      const { openUntil, ...now } = await access(t);
      expect(now).toEqual({ state: 'shut', stage: 'shut' });
      expect(openUntil?.getTime()).toBeLessThan(Date.now() - 8 * 86_400_000);
    });

    it('one that runs on: both go, as ever', async () => {
      for (const status of ['past_due', 'active', 'unpaid']) {
        const t = await owing(status, 40);
        await api().billing_set_past_due(t, null);
        expect(await stored(t), status).toMatchObject({ grace: false, shut: false, clock: false });
        expect(await access(t)).toEqual({ state: 'active', stage: 'ok', openUntil: null });
      }
    });
  });

  it('a customer without a row of overrides pays: no row is made', async () => {
    const { tenantId } = await createTestTenant();
    await api().billing_set_past_due(tenantId, at(-60));
    await sql('delete from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]);
    await api().billing_set_past_due(tenantId, null);
    expect(
      await sql('select 1 from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]),
    ).toEqual([]);
  });
});

describe('the file', () => {
  /** Runs `work` in a transaction with empty temporary copies of the tables it uses, and rolls back. */
  async function onCopies(work: (run: SqlRunner['query'], tx: SqlRunner) => Promise<void>) {
    const done = new Error('rolled back');
    await authDb('migrator')
      .transaction(async (tx) => {
        for (const table of ['tenant_billing', 'tenant_overrides', 'staff_audit']) {
          await tx.query(`create temp table ${table} (like platform.${table} including defaults)`);
        }
        await work(
          ((text: string, params?: unknown[]) =>
            tx.query(text.replaceAll('platform.', 'pg_temp.'), params)) as SqlRunner['query'],
          tx,
        );
        throw done;
      })
      .catch((error: unknown) => {
        if (error !== done) throw error;
      });
  }

  /** The audit row of a staff change of `id`, `day` days from now (packages/server-admin/src/audit.ts). */
  const given = (
    run: SqlRunner['query'],
    id: string,
    action: string,
    day: number,
    input: Record<string, unknown>,
  ) =>
    run(
      `insert into platform.staff_audit (id, at, action, target, detail)
       values ($1::uuid, now() + make_interval(days => $2::int), $3, $4, $5::text::jsonb)`,
      [
        uuid(),
        day,
        action,
        `tenant:${id.toUpperCase()}`,
        JSON.stringify({ input: { tenantId: id, ...input }, requestId: 'r' }),
      ],
    );

  it('clears the stored dates that belong to no debt of now, touches nothing else, and may run again', async () => {
    const paid = await subscribe(uuid(), 'active');
    const ended = await subscribe(uuid(), 'canceled');
    const neverPaid = await subscribe(uuid(), 'incomplete_expired');
    await onCopies(async (run) => {
      // Days from now: the clock, the end of the trial, the lock date, the shut date; and what stays.
      const rows: [string, string, (number | null)[], [boolean, boolean]][] = [
        ['no debt, both dates passed', uuid(), [null, null, -90, -60], [false, false]],
        ['no debt, the lock date passed', uuid(), [null, null, -1, 5], [false, true]],
        ['no debt, dates given in advance', uuid(), [null, null, 5, 20], [true, true]],
        ['overdue, both dates passed since', uuid(), [-40, null, -30, -10], [true, true]],
        ['overdue, both dates from before', uuid(), [-5, null, -30, -10], [false, false]],
        ['overdue, the lock date from before', uuid(), [-5, null, -30, -1], [false, true]],
        ['overdue, a trial ended unpaid', uuid(), [-5, -20, -30, -10], [false, true]],
        ['a trial that runs', uuid(), [null, 5, -3, -2], [false, false]],
        ['a trial that ended without a payment', uuid(), [null, -9, -3, -2], [false, true]],
        ['such a trial, its checkout never paid', neverPaid, [null, -9, -3, -2], [false, true]],
        ['a trial that was paid', paid, [null, -9, -3, -2], [false, false]],
        ['a trial that was paid and cancelled', ended, [null, -9, -3, -2], [false, false]],
      ];
      for (const [, id, days] of rows) {
        await run(
          `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at)
           values ($1::uuid, now() + make_interval(days => $2::int), now() + make_interval(days => $3::int))`,
          [id, days[0], days[1]],
        );
        await run(
          `insert into platform.tenant_overrides (tenant_id, grace_days, shut_days, billing_policy, grace_until, shut_until)
           values ($1::uuid, 9, 33, 'default', now() + make_interval(days => $2::int), now() + make_interval(days => $3::int))`,
          [id, days[2], days[3]],
        );
      }
      // A change of an earlier debt, or of nobody's dates, is no decision about the debt that runs.
      await given(run, rows[4]?.[1] as string, 'overrides.setGrace', -20, { shutUntil: 'a date' });
      await given(run, rows[4]?.[1] as string, 'overrides.setGrace', -2, { shutUntil: null });
      await given(run, rows[4]?.[1] as string, 'overrides.setStage', -2, { graceDays: 9 });
      // A customer that has no billing row at all.
      const alone = uuid();
      await run(
        `insert into platform.tenant_overrides (tenant_id, grace_until, shut_until)
         values ($1::uuid, now() - '1 day'::interval, now() - '1 day'::interval)`,
        [alone],
      );
      const read = async () => {
        const found = await run(
          `select tenant_id::text as id, grace_until is not null as grace, shut_until is not null as shut
             from platform.tenant_overrides`,
        );
        const of = new Map(found.map((r) => [r.id, [r.grace, r.shut]]));
        return Object.fromEntries([
          ...rows.map(([name, id]) => [name, of.get(id)]),
          ['no billing row', of.get(alone)],
        ]);
      };
      const wanted = Object.fromEntries([
        ...rows.map(([name, , , stays]) => [name, stays]),
        ['no billing row', [false, false]],
      ]);
      const migrate = async () => {
        for (const text of STATEMENTS) await run(text);
      };
      expect(STATEMENTS).toHaveLength(6);
      await migrate();
      expect(await read()).toEqual(wanted);
      expect(
        await run(
          `select count(*)::int as n from platform.tenant_overrides where grace_days = 9 and shut_days = 33 and billing_policy = 'default'`,
        ),
      ).toEqual([{ n: rows.length }]);

      // Again: nothing more is cleared, and each trigger is there once and works.
      await migrate();
      expect(await read()).toEqual(wanted);
      expect(
        await run(
          `select count(*)::int as n from pg_trigger where tgrelid = 'platform.tenant_billing'::regclass and not tgisinternal`,
        ),
      ).toEqual([{ n: 2 }]);
      const [, overdue] = rows[3] as (typeof rows)[number];
      await run(
        'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
        [overdue],
      );
      expect((await read())['overdue, both dates passed since']).toEqual([false, false]);
    });
  });

  it('undoes no decision staff made about the debt that runs, or about a trial that runs', async () => {
    await onCopies(async (run) => {
      type Change = [action: 'setGrace' | 'setStage', day: number, input: Record<string, unknown>];
      const lock = { graceUntil: 'a date' };
      const shut = { shutUntil: 'a date' };
      // Days from now: the clock, the end of the trial, the lock date, the shut date; the last changes.
      const rows: [string, (number | null)[], Change[], [boolean, boolean]][] = [
        [
          'shut with a date from before the debt',
          [-20, null, null, -30],
          [['setGrace', -1, shut]],
          [false, true],
        ],
        [
          'the lock date moved to before the debt',
          [-5, null, -8, null],
          [['setGrace', -1, lock]],
          [true, false],
        ],
        [
          'the same, the shut date is an old one',
          [-5, null, -8, -30],
          [['setGrace', -1, lock]],
          [true, false],
        ],
        [
          'shut by a date of this debt, the lock date is an old one',
          [-5, null, -30, -1],
          [['setStage', -2, shut]],
          [true, true],
        ],
        [
          'a shut date given and taken back',
          [-5, null, -30, null],
          [
            ['setStage', -2, shut],
            ['setStage', -1, { shutUntil: null }],
          ],
          [false, false],
        ],
        [
          'more time given, the shut date is an old one',
          [-5, null, 5, -30],
          [['setStage', -2, lock]],
          [true, false],
        ],
        [
          'both given for the debt before',
          [-5, null, -30, -20],
          [['setGrace', -10, { ...lock, ...shut }]],
          [false, false],
        ],
        [
          'a trial that runs, shut with a date that had passed',
          [null, 5, null, -3],
          [['setGrace', -2, shut]],
          [false, true],
        ],
        [
          'a trial that runs, its shut date passed since',
          [null, 5, null, -3],
          [['setStage', -9, shut]],
          [false, false],
        ],
        [
          'no debt, given with a date that had passed',
          [null, null, null, -3],
          [['setGrace', -2, shut]],
          [false, false],
        ],
      ];
      const ids = rows.map(() => uuid());
      for (const [n, [, [clock, trial, graceUntil, shutUntil], changes]] of rows.entries()) {
        const id = ids[n] as string;
        await run(
          `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at)
           values ($1::uuid, now() + make_interval(days => $2::int), now() + make_interval(days => $3::int))`,
          [id, clock, trial],
        );
        await run(
          `insert into platform.tenant_overrides (tenant_id, grace_until, shut_until)
           values ($1::uuid, now() + make_interval(days => $2::int), now() + make_interval(days => $3::int))`,
          [id, graceUntil, shutUntil],
        );
        for (const [action, day, input] of changes) {
          await given(run, id, `overrides.${action}`, day, input);
        }
      }
      for (const text of STATEMENTS) await run(text);
      const found = await run(
        `select tenant_id::text as id, grace_until is not null as grace, shut_until is not null as shut
           from platform.tenant_overrides`,
      );
      const of = new Map(found.map((r) => [r.id, [r.grace, r.shut]]));
      expect(Object.fromEntries(rows.map(([name], n) => [name, of.get(ids[n])]))).toEqual(
        Object.fromEntries(rows.map(([name, , , stays]) => [name, stays])),
      );
    });
  });
});
