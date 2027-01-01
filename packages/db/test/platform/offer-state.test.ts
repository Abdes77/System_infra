// Migration platform/5998 (TOF1S09a; Q42.107, Q42.110, Q42.112): an offer without an end.
//   1. `billing_state` beside the body of before, read from 5990 and made in a schema of its own, over all
//      combinations of what it reads: nobody gets another answer but a company on an offer without an end,
//      and for that one only the features and the limits differ;
//   2. such a company today and after a year, with a plan, and after the plan was cancelled;
//   3. the token meter: what was used before the first subscription is never owed.
// The file has a database of its own; every case is rolled back after a few seconds.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import {
  DAY,
  oldBody,
  onDatabase,
  ownDatabase,
  pass,
  rolledBack,
  type Sub,
  seed,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

type Row = Record<string, unknown>;
const PLAN = 'offer_state_plan';
const POLICY = 'offer-state-policy';
/** Overage on, an allowance of 100 tokens a month. */
const OVERAGE = { 'ai.overage': 1, 'ai.tokens_month': 100 };
const LIMITS = { seats: 3, 'records.count': 40 };

interface OfferInput {
  days?: number | null;
  card?: boolean;
  limits?: Record<string, number>;
  featuresOff?: string[];
  kinds?: string[];
  nextFamily?: string;
}
async function offer(c: SqlRunner, o: OfferInput = {}): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, record_types,
        next_family, created_by)
     values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6::text[], $7::jsonb, $8::text[], $9::uuid,
             $10::uuid)`,
    [
      id,
      `state-${id.slice(-12)}`,
      PLAN,
      o.days === undefined ? null : o.days,
      o.card ?? false,
      o.featuresOff ?? ['domains.custom'],
      JSON.stringify(o.limits ?? LIMITS),
      o.kinds ?? null,
      o.nextFamily ?? null,
      uuid(),
    ],
  );
  return id;
}
/** The plan of the companies here, and a policy that one of two of them follows. */
async function ground(c: SqlRunner): Promise<void> {
  await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
    PLAN,
    JSON.stringify(OVERAGE),
  ]);
  await c.query(
    `insert into platform.billing_policy
       (key, name, grace_days, shut_days, trial_readonly_days, reminder_days, readonly_features)
     values ($1, 'P', 5, 10, 7, '{1,2}', '{records.read}')`,
    [POLICY],
  );
}

/** A company that came through the signup on this offer, without a card. */
async function company(c: SqlRunner, offerId: string): Promise<string> {
  const [id, tenantId] = [uuid(), uuid()];
  const subdomain = `os${id.replaceAll('-', '').slice(-14)}`;
  await c.query(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id)
     select $1::uuid, $2, $3::uuid, 'OS', $4, o.plan_key, 1, 'started', o.id
       from platform.trial_offers o where o.id = $5::uuid`,
    [id, `${subdomain}@example.test`, uuid(), subdomain, offerId],
  );
  const [marked] = await c.query(`select platform_api.signup_mark_trial($1::uuid, $2) as ok`, [
    id,
    `net-${id}`,
  ]);
  expect(marked?.ok).toBe(true);
  await c.query(`select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)`, [
    id,
    tenantId,
    uuid(),
    `${subdomain}.os.test`,
  ]);
  await c.query(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'OS', $2, now())`,
    [tenantId, `os-${tenantId}`],
  );
  return tenantId;
}
async function subscribe(c: SqlRunner, tenantId: string, status = 'active'): Promise<string> {
  const id = `sub_${uuid()}`;
  await c.query(
    `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
            stripe_subscription_id, status, period_start, period_end)
     values ($1::uuid, $2, $3::uuid, $4, $5, $6, now(), now() + interval '30 days')`,
    [uuid(), PLAN, tenantId, `cus_${tenantId}`, id, status],
  );
  return id;
}
const stateOf = async (c: SqlRunner, id: string, schema = 'platform_api'): Promise<Row> => {
  const [row] = await c.query(`select s.* from ${schema}.billing_state($1::uuid) s`, [id]);
  return row as Row;
};
const endOf = async (c: SqlRunner, id: string): Promise<Row> => {
  const [row] = await c.query('select e.* from platform_api.workspace_end($1::uuid) e', [id]);
  return row as Row;
};
const DATES = ['trial_ends_at', 'restricted_at', 'shut_at', 'close_at'];
const NO_DATES = Object.fromEntries(DATES.map((name) => [name, null]));

describe('billing_state beside the body of 5990', () => {
  const ended = (more: Partial<Sub> = {}) =>
    sub('canceled', { ended: -20 * DAY, periodEnd: -20 * DAY, ...more });
  const SUBS: (() => Sub[])[] = [
    () => [],
    () => [sub('incomplete')],
    () => [sub('incomplete_expired')],
    () => [sub('paused')],
    () => [sub('trialing', { periodEnd: 5 * DAY })],
    () => [sub('active', { periodEnd: 5 * DAY })],
    () => [sub('past_due', { periodEnd: 5 * DAY })],
    () => [sub('unpaid')],
    () => [ended()],
    () => [ended({ periodEnd: 9 * DAY })],
    () => [ended(), sub('active', { periodEnd: 5 * DAY })],
    () => [sub('incomplete'), ended()],
  ];
  /** Never subscribed: the first payment never came, or it waits for a way to pay. */
  const NEVER = ['incomplete', 'incomplete_expired', 'paused'];
  const TRIAL_ENDS: Time[] = [null, 5 * DAY, -3 * DAY, -40 * DAY];
  const SINCE: Time[] = [null, -3 * DAY, -20 * DAY, -40 * DAY];
  const DATES_BY_STAFF: Partial<World>[] = [
    {},
    { shut: -2 * DAY },
    { grace: 4 * DAY, shut: 60 * DAY },
  ];
  const OFFERS: (OfferInput | null)[] = [
    null,
    { days: 14 },
    { days: 14, card: true },
    {},
    { limits: {}, featuresOff: [] },
  ];

  it('the same answer for everybody, but the features and limits of an offer without an end', async () => {
    const cases = OFFERS.flatMap((o) =>
      SUBS.flatMap((subs) =>
        TRIAL_ENDS.flatMap((trialEnds) =>
          SINCE.flatMap((since) =>
            DATES_BY_STAFF.flatMap((dates) =>
              [null, -DAY].flatMap((closedAt) =>
                [false, true].map((own) => ({
                  offer: o,
                  own,
                  world: world(subs(), { trialEnds, since, closedAt, ...dates }),
                })),
              ),
            ),
          ),
        ),
      ),
    );
    expect(cases).toHaveLength(5 * 12 * 4 * 4 * 3 * 2 * 2);
    const seen = { onOffer: 0, trialing: 0, over: 0, states: new Set<unknown>() };
    // In parts, each in a transaction of its own of a second or two.
    for (let at = 0; at < cases.length; at += 1000) {
      await rolledBack(async (c) => {
        const part = cases.slice(at, at + 1000);
        await ground(c);
        await oldBody(c, '5990_workspace_end.sql', 'billing_state', 'state_before');
        const ids = new Map<OfferInput | null, string | null>([[null, null]]);
        for (const o of OFFERS) if (o) ids.set(o, await offer(c, o));
        await seed(
          c,
          part.map((one) => one.world),
        );
        const given = part.map((one) => ({
          id: one.world.id,
          offer: ids.get(one.offer) ?? null,
          own: one.own,
        }));
        const x = 'jsonb_to_recordset($1::text::jsonb) as x(id uuid, offer uuid, own boolean)';
        await c.query(
          `update platform.tenant_billing b set trial_offer_id = x.offer from ${x} where b.tenant_id = x.id`,
          [JSON.stringify(given)],
        );
        await c.query(
          `update platform.tenant_overrides o
              set billing_policy = '${POLICY}', grace_days = 9, shut_days = 25
             from ${x} where o.tenant_id = x.id and x.own`,
          [JSON.stringify(given)],
        );
        const answers = async (schema: string) =>
          c.query(
            `select to_jsonb(s)::text as row from unnest($1::uuid[]) with ordinality t(id, n)
               cross join lateral ${schema}.billing_state(t.id) s order by t.n`,
            [given.map((one) => one.id)],
          );
        const before = (await answers('state_before')).map((r) => JSON.parse(String(r.row)) as Row);
        const after = (await answers('platform_api')).map((r) => JSON.parse(String(r.row)) as Row);
        for (const [n, one] of part.entries()) {
          const w = one.world;
          const [was, is] = [before[n] as Row, after[n] as Row];
          const goesOn =
            one.offer !== null &&
            one.offer.days === undefined &&
            w.closedAt === null &&
            w.since === null &&
            w.trialEnds === null &&
            w.subs.every((s) => NEVER.includes(s.status));
          seen.states.add(is.state);
          if (was.state === 'trialing') seen.trialing += 1;
          // With a subscription the offer is over, also while that one is in its own trial.
          const over =
            one.offer !== null &&
            one.offer.days === undefined &&
            was.state === 'trialing' &&
            !w.subs.every((s) => NEVER.includes(s.status));
          if (over) {
            seen.over += 1;
            expect(is).toEqual({ ...was, trial_features_off: null, trial_limits: null });
            continue;
          }
          if (!goesOn) {
            expect(is, JSON.stringify(one)).toEqual(was);
            continue;
          }
          seen.onOffer += 1;
          expect(was).toMatchObject({
            state: 'active',
            trial_features_off: null,
            trial_limits: null,
          });
          expect(is, JSON.stringify(one)).toEqual({
            ...was,
            trial_features_off: one.offer?.featuresOff ?? ['domains.custom'],
            trial_limits: one.offer?.limits ?? LIMITS,
          });
        }
      });
    }
    expect([...seen.states].sort()).toEqual([
      'active',
      'closed',
      'past_due',
      'restricted',
      'shut',
      'trialing',
    ]);
    // Two such offers, four ways never to have subscribed, three dates by staff, two policies.
    expect(seen.onOffer).toBe(2 * 4 * 3 * 2);
    // The same two beside a trial at Stripe, with four ends of a trial of before.
    expect(seen.over).toBe(2 * 4 * 3 * 2);
    expect(seen.trialing).toBeGreaterThan(100);
  }, 120_000);

  it('the meter takes the same companies for free as `billing_state` gives an offer', async () => {
    const cases = OFFERS.flatMap((o) =>
      SUBS.flatMap((subs) =>
        TRIAL_ENDS.flatMap((trialEnds) =>
          SINCE.map((since) => ({ offer: o, world: world(subs(), { trialEnds, since }) })),
        ),
      ),
    );
    await rolledBack(async (c) => {
      await ground(c);
      await seed(
        c,
        cases.map((one) => one.world),
      );
      for (const o of OFFERS) {
        const id = o && (await offer(c, o));
        const ids = cases.filter((one) => one.offer === o).map((one) => one.world.id);
        await c.query(
          'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = any($1::uuid[])',
          [ids, id],
        );
      }
      // Once for all of them: a new plan for each company would be noted company by company.
      await c.query(
        `update platform.plans p set limits = $1::jsonb
          where p.key in (select t.plan_key from platform.tenants t where t.id = $2::uuid)`,
        [JSON.stringify(OVERAGE), cases[0]?.world.id],
      );
      await c.query('select platform_api.meter_open()');
      const rows = await c.query(
        `select t.id, s.state = 'trialing' or s.trial_limits is not null as free,
                coalesce(m.allowance is null, true) as not_billed
           from unnest($1::uuid[]) t(id)
           cross join lateral platform_api.billing_state(t.id) s
           left join platform.meter_reports m on m.tenant_id = t.id`,
        [cases.map((one) => one.world.id)],
      );
      expect(rows).toHaveLength(cases.length);
      expect(rows.filter((r) => r.free !== r.not_billed)).toEqual([]);
      // Never subscribed: a running trial with each offer, and the two without an end and without a debt.
      // Subscribed: a trial at Stripe, without a debt, whatever the end of the one before.
      expect(rows.filter((r) => r.free)).toHaveLength(5 * 4 + 2 * 4 + 5 * 4);
    });
  }, 60_000);

  it('keeps its properties and its grants', async () => {
    const [row] = await onDatabase((c) =>
      c.query(
        `select p.provolatile, p.prorows::int as prorows, p.prosecdef, p.proconfig,
                has_function_privilege('erp_client', p.oid, 'execute') as client,
                has_function_privilege('erp_admin', p.oid, 'execute') as admin,
                has_function_privilege('public', p.oid, 'execute') as everybody
           from pg_proc p where p.oid = 'platform_api.billing_state(uuid)'::regprocedure`,
      ),
    );
    expect(row).toEqual({
      provolatile: 's',
      prorows: 1,
      prosecdef: true,
      proconfig: ['search_path=pg_catalog, platform, pg_temp'],
      client: true,
      admin: true,
      everybody: false,
    });
    const [note] = await onDatabase((c) =>
      c.query(
        `select p.prosecdef, p.proconfig,
                has_function_privilege('erp_client', p.oid, 'execute') as client,
                has_function_privilege('erp_admin', p.oid, 'execute') as admin
           from pg_proc p where p.oid = 'platform.meter_note(uuid[])'::regprocedure`,
      ),
    );
    expect(note).toEqual({
      prosecdef: false,
      proconfig: ['search_path=pg_catalog, platform, pg_temp'],
      client: false,
      admin: false,
    });
  });
});

describe('a company on an offer without an end', () => {
  it('is active without a date, today and after a year, and no job picks it up', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const tenantId = await company(c, await offer(c, { kinds: ['task'] }));
      const on = {
        state: 'active',
        stage: 'ok',
        ...NO_DATES,
        trial_features_off: ['domains.custom'],
        trial_limits: LIMITS,
      };
      const nothing = async () => {
        expect(await stateOf(c, tenantId)).toMatchObject(on);
        expect(await endOf(c, tenantId)).toMatchObject({
          ends_at: null,
          ended_at: null,
          gone_at: null,
          keep_until: null,
          delete_at: null,
          cancelled: false,
        });
        const moved = await c.query('select * from platform_api.billing_advance(1000)');
        expect(moved.filter((r) => r.tenant_id === tenantId && r.to_state !== 'active')).toEqual(
          [],
        );
        expect(await c.query('select * from platform_api.billing_notices_claim(1000)')).toEqual([]);
        const [row] = await c.query('select status from platform.tenants where id = $1::uuid', [
          tenantId,
        ]);
        expect(row).toEqual({ status: 'active' });
      };
      await nothing();
      await pass(c, [[{ ...world(), id: tenantId }, 366 * DAY]]);
      await nothing();
      const [kinds] = await c.query('select platform_api.tenant_offer_kinds($1::uuid) as kinds', [
        tenantId,
      ]);
      expect(kinds).toEqual({ kinds: ['task'] });
    });
  });

  it('keeps the offer it was shown when that one ends for everybody else', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const offerId = await offer(c);
      const tenantId = await company(c, offerId);
      await c.query(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [
        offerId,
      ]);
      expect((await stateOf(c, tenantId)).trial_limits).toEqual(LIMITS);
    });
  });

  it('with a plan and after it was cancelled: what a company that never had an offer is told', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const tenantId = await company(c, await offer(c, { kinds: ['task'] }));
      const other = await company(c, await offer(c, { days: 14 }));
      await c.query(
        `update platform.tenant_billing set trial_offer_id = null, trial_ends_at = null
          where tenant_id = $1::uuid`,
        [other],
      );
      const alike = async (state: string, stage: string) => {
        const row = await stateOf(c, tenantId);
        expect(row).toMatchObject({ state, stage, trial_features_off: null, trial_limits: null });
        expect(row).toEqual(await stateOf(c, other));
        expect(await endOf(c, tenantId)).toEqual(await endOf(c, other));
        const [kinds] = await c.query('select platform_api.tenant_offer_kinds($1::uuid) as kinds', [
          tenantId,
        ]);
        expect(kinds).toEqual({ kinds: null });
      };
      // A first payment that never came is no plan: the offer goes on.
      await subscribe(c, tenantId, 'incomplete_expired');
      expect((await stateOf(c, tenantId)).trial_limits).toEqual(LIMITS);

      const both = [await subscribe(c, tenantId), await subscribe(c, other)];
      await alike('active', 'ok');
      await c.query(
        `update auth.subscription set status = 'past_due' where stripe_subscription_id = any($1::text[])`,
        [both],
      );
      await c.query(
        `update platform.tenant_billing set past_due_since = now() - interval '2 days'
          where tenant_id = any($1::uuid[])`,
        [[tenantId, other]],
      );
      await alike('past_due', 'past_due');
      await c.query(
        'update platform.tenant_billing set past_due_since = null where tenant_id = any($1::uuid[])',
        [[tenantId, other]],
      );
      await c.query(
        `update auth.subscription set status = 'canceled', canceled_at = now(), ended_at = now(),
                period_end = now()
          where stripe_subscription_id = any($1::text[])`,
        [both],
      );
      await alike('shut', 'shut');
      await pass(c, [
        [{ ...world(), id: tenantId }, 200 * DAY],
        [{ ...world(), id: other }, 200 * DAY],
      ]);
      await alike('shut', 'shut');
    });
  });
});

describe('the token meter before the first subscription', () => {
  const month = async (c: SqlRunner): Promise<string> => {
    const [row] = await c.query(
      `select date_trunc('month', now() at time zone 'utc')::date::text as m`,
    );
    return String(row?.m);
  };
  /** The tokens the company used in the running month, all together. */
  const used = async (c: SqlRunner, id: string, value: number) =>
    c.query(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, $2::text::date, 'ai_tokens', $3::int8)
       on conflict (tenant_id, day, metric) do update set value = excluded.value`,
      [id, await month(c), value],
    );
  /** The month ends: the company's use and its row of the meter are those of the month before. */
  const monthEnds = async (c: SqlRunner, id: string) => {
    await c.query(
      `update platform.meter_reports set month = (month - interval '1 month')::date
        where tenant_id = $1::uuid`,
      [id],
    );
    await c.query(
      `update platform.usage_daily set day = (day - interval '1 month')::date
        where tenant_id = $1::uuid`,
      [id],
    );
  };
  const look = (c: SqlRunner) => c.query('select platform_api.meter_open()');
  /** What is owed for the company, over both months the job looks at. */
  const owed = async (c: SqlRunner, id: string): Promise<number> => {
    const rows = await c.query(
      'select d.owed::int as owed from platform_api.meter_due(1000000) d where d.tenant_id = $1::uuid',
      [id],
    );
    return rows.reduce((sum, r) => sum + Number(r.owed), 0);
  };
  const onOffer = async (c: SqlRunner) => {
    await ground(c);
    return company(c, await offer(c));
  };

  it.each([
    ['the hourly pass has been', true],
    ['the hourly pass has not been yet', false],
  ])(
    'a plan in the same month, %s: nothing owed for before, what follows as for anybody',
    async (_, passed) => {
      await rolledBack(async (c) => {
        const tenantId = await onOffer(c);
        await used(c, tenantId, 400);
        if (passed) await look(c);
        await used(c, tenantId, 700);
        await subscribe(c, tenantId);
        expect(await owed(c, tenantId)).toBe(0);
        await look(c);
        expect(await owed(c, tenantId)).toBe(0);
        // The whole allowance is there from now on, and what goes beyond it is owed.
        await used(c, tenantId, 700 + 100);
        await look(c);
        expect(await owed(c, tenantId)).toBe(0);
        await used(c, tenantId, 700 + 130);
        await look(c);
        expect(await owed(c, tenantId)).toBe(30);
      });
    },
  );

  it.each([
    ['the hourly pass had been in it', true],
    ['no hourly pass had been', false],
  ])('the month ended before the plan, %s: nothing is owed for it', async (_, passed) => {
    for (const passedAfter of [false, true]) {
      await rolledBack(async (c) => {
        const tenantId = await onOffer(c);
        if (passed) await look(c);
        await used(c, tenantId, 700);
        await monthEnds(c, tenantId);
        if (passedAfter) await look(c);
        await used(c, tenantId, 250);
        await subscribe(c, tenantId);
        expect(await owed(c, tenantId)).toBe(0);
        await look(c);
        expect(await owed(c, tenantId)).toBe(0);
        await used(c, tenantId, 250 + 130);
        await look(c);
        expect(await owed(c, tenantId)).toBe(30);
      });
    }
  });

  it('goes on with an offer without an end after a trial: free as before, over both', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const next = await offer(c);
      const now = await offer(c, { days: 14, nextFamily: next });
      for (const ended of [false, true]) {
        await takenBack(c, async () => {
          const tenantId = await company(c, now);
          await used(c, tenantId, 300);
          if (ended) {
            await c.query(
              `update platform.tenant_billing set trial_ends_at = now() - interval '1 day'
                where tenant_id = $1::uuid`,
              [tenantId],
            );
          }
          await c.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [
            tenantId,
            next,
          ]);
          await used(c, tenantId, 900);
          await monthEnds(c, tenantId);
          await subscribe(c, tenantId);
          expect(await owed(c, tenantId), `ended: ${ended}`).toBe(0);
        });
      }
    });
  });
});

/** `fn` inside the running transaction, taken back after it. */
async function takenBack(c: SqlRunner, fn: () => Promise<void>): Promise<void> {
  await c.query('savepoint one');
  await fn();
  await c.query('rollback to savepoint one');
}
