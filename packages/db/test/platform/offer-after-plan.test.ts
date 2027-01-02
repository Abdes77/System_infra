// Migration platform/6190 (TOF3S09, requirement Q42.306): a company whose plan ended and that went on with the offer
// its plan names.
//   1. Everybody else: `billing_state` and `workspace_end` beside the bodies of before, over every combination of
//      what they read, and no column differs.
//   2. The life of such a company: it takes the offer, owes, settles, buys again, cancels again.
//   3. `tenant_take_offer` and `tenant_next_offer`: each refusal, and what comes at the same time.
// Times are seconds from the `now()` of a transaction that is rolled back (ended-support.ts); what comes at the
// same time is stored.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import {
  asClient,
  clock,
  DAY,
  hold,
  notices,
  oldBody,
  onDatabase,
  ownDatabase,
  paidFor,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';
import { ground, LIMITS, type OfferInput, OVERAGE, offer, PLAN } from './offer-state-support.ts';

ownDatabase();

/** The plan of the companies of ended-support.ts. */
const LEFT_PLAN = 'ended_plan';
const KINDS = ['contact'];
const days = (n: number) => n * DAY;
const ended = (more: Partial<Sub> = {}) =>
  sub('canceled', { ended: days(-20), periodEnd: days(-20), asked: true, ...more });
const OPEN = {
  endsAt: null,
  wouldEndAt: null,
  endedAt: null,
  dayUnknown: false,
  openUntil: null,
  held: false,
  ownUntil: null,
  payOpensDays: null,
  goneAt: null,
  keepUntil: null,
  deleteAt: null,
  cancelled: false,
};

/** The offer that the plan names: one version without an end and without a card, unless said otherwise. */
async function named(c: SqlRunner, o: OfferInput = {}): Promise<string> {
  const id = await offer(c, { kinds: KINDS, ...o });
  await c.query('update platform.plans set next_family = $2::uuid where key = $1', [LEFT_PLAN, id]);
  return id;
}
/** Companies with a billing user of their own, whose address nobody else has. */
async function companies(c: SqlRunner, worlds: World[]): Promise<void> {
  await seed(c, worlds);
  await c.query(
    `insert into auth."user" (id, name, email)
     select gen_random_uuid(), 'E', 'after.' || replace(x::text, '-', '') || '@example.test'
       from unnest($1::uuid[]) x`,
    [worlds.map((w) => w.id)],
  );
  await c.query(
    `update platform.tenant_billing b set billing_user_id = u.id from auth."user" u
      where b.tenant_id = any($1::uuid[])
        and u.email = 'after.' || replace(b.tenant_id::text, '-', '') || '@example.test'`,
    [worlds.map((w) => w.id)],
  );
}
async function company(c: SqlRunner, subs: Sub[], more: Partial<World> = {}): Promise<World> {
  const w = world(subs, more);
  await companies(c, [w]);
  return w;
}
/** What `tenant_take_offer` answers, or the name of its refusal; nothing else of the transaction is lost. */
async function take(c: SqlRunner, w: World, version: string): Promise<unknown> {
  await c.query('savepoint taking');
  try {
    const [row] = await c.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid) as o', [
      w.id,
      version,
    ]);
    return row?.o;
  } catch (error) {
    await c.query('rollback to savepoint taking');
    return (error as Error).message;
  }
}
const next = async (c: SqlRunner, w: World) => {
  const [row] = await c.query('select platform_api.tenant_next_offer($1::uuid) as o', [w.id]);
  return row?.o as Record<string, unknown> | null;
};
const about = async (c: SqlRunner, w: World) => {
  const [answer] = await read(c, [w]);
  if (!answer) throw new Error('no answer');
  const { state, stage, restricted, shut, close, keepDays, ...end } = answer;
  return { state, stage, restricted, shut, close, keepDays, end };
};
/** What the offer gives the company now, by the function every server asks. */
const given = async (c: SqlRunner, w: World) => {
  const [row] = await c.query(
    `select s.trial_features_off as off, s.trial_limits as limits,
            platform_api.tenant_offer_kinds($1::uuid) as kinds,
            platform_api.tenant_present_offer($1::uuid) is not null as named
       from platform_api.billing_state($1::uuid) s`,
    [w.id],
  );
  return row;
};
const ON_OFFER = { off: ['domains.custom'], limits: LIMITS, kinds: KINDS, named: true };
const NO_OFFER = { off: null, limits: null, kinds: null, named: false };
const held = async (c: SqlRunner, w: World) => {
  const [row] = await c.query(
    `select b.left_subscriptions as left, b.state, t.plan_key as plan
       from platform.tenant_billing b join platform.tenants t on t.id = b.tenant_id
      where b.tenant_id = $1::uuid`,
    [w.id],
  );
  return row;
};
/** A company that ended and took the offer. */
async function onOffer(c: SqlRunner, subs: Sub[] = [ended()], more: Partial<World> = {}) {
  const version = await named(c);
  const w = await company(c, subs, more);
  expect(await take(c, w, version)).toEqual({ taken: true, planKey: PLAN, offerId: version });
  return { w, version };
}

describe('everybody else', () => {
  const SUBS: (() => Sub[])[] = [
    () => [],
    () => [sub('incomplete')],
    () => [sub('paused')],
    () => [sub('trialing', { periodEnd: days(5) })],
    () => [sub('active', { periodEnd: days(5) })],
    () => [sub('active', { periodEnd: days(5), atPeriodEnd: true })],
    () => [sub('past_due', { periodEnd: days(5) })],
    () => [sub('unpaid', { periodEnd: days(-3) })],
    () => [ended()],
    () => [ended({ periodEnd: days(9) })],
    () => [ended({ ended: null, periodEnd: null })],
    () => [ended(), sub('active', { periodEnd: days(5) })],
    () => [ended(), sub('unpaid', { periodEnd: days(-2) })],
    () => [ended({ unpaid: true })],
  ];
  const SINCE: Time[] = [null, days(-3), days(-20), days(-40)];
  const MORE: Partial<World>[] = [
    {},
    { shut: days(-2) },
    { grace: days(4), shut: days(60) },
    { hold: { for: days(-20), at: days(-20), until: Infinity } },
    { trialEnds: days(-40) },
    { trialEnds: days(5), keep: 200 },
  ];

  it.each([
    ['open', null],
    ['closed', days(-1)],
  ])('every column of both functions is what it was: %s', async (_name, closedAt) => {
    const worlds = SUBS.flatMap((subs) =>
      SINCE.flatMap((since) => MORE.map((more) => world(subs(), { since, closedAt, ...more }))),
    );
    expect(worlds).toHaveLength(14 * 4 * 6);
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      await seed(c, worlds);
      // A plan that names an offer, and an offer of before: neither says anything by itself.
      await c.query(
        'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = any($1::uuid[])',
        [worlds.map((w) => w.id), version],
      );
      await oldBody(c, '5998_offer_state.sql', 'billing_state', 'before_6190');
      const rows = await c.query(
        `select t.id, to_jsonb(s)::text as is_state, to_jsonb(o)::text as was_state,
                to_jsonb(e)::text as is_end, to_jsonb(p)::text as was_end
           from unnest($1::uuid[]) t(id)
           cross join lateral platform_api.billing_state(t.id) s
           cross join lateral before_6190.billing_state(t.id) o
           cross join lateral platform_api.workspace_end(t.id) e
           cross join lateral platform.workspace_end_by_plan(t.id) p`,
        [worlds.map((w) => w.id)],
      );
      expect(rows).toHaveLength(worlds.length);
      expect(
        rows.filter((r) => r.is_state !== r.was_state || r.is_end !== r.was_end).slice(0, 3),
      ).toEqual([]);
      const states = await c.query(
        `select distinct s.state from unnest($1::uuid[]) t(id)
          cross join lateral platform_api.billing_state(t.id) s order by 1`,
        [worlds.map((w) => w.id)],
      );
      expect(states.length).toBeGreaterThan(closedAt === null ? 4 : 0);
    });
  });
});

describe('a company whose plan ended', () => {
  it('takes the offer: open, with what the offer gives, without an end and without a deletion', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      // It came by a trial, whose end is long over.
      const w = await company(c, [ended()], { trialEnds: days(-100) });
      const before = await about(c, w);
      expect(before).toMatchObject({ state: 'shut', stage: 'shut' });
      expect(before.end).toMatchObject({ goneAt: days(-20), deleteAt: days(70), cancelled: true });
      expect(await next(c, w)).toMatchObject({ id: version, planKey: PLAN, days: null });
      expect(await given(c, w)).toEqual(NO_OFFER);
      expect(await take(c, w, version)).toEqual({ taken: true, planKey: PLAN, offerId: version });
      for (const later of [0, 1, 400]) {
        await pass(c, [[w, days(later)]]);
        expect(await about(c, w)).toEqual({
          state: 'active',
          stage: 'ok',
          restricted: null,
          shut: null,
          close: null,
          keepDays: 90,
          end: OPEN,
        });
        expect(await given(c, w)).toEqual(ON_OFFER);
        // The sweep finds nothing to do, and nobody is told of an end.
        await c.query('select * from platform_api.billing_advance(1000)');
        expect(await held(c, w)).toMatchObject({ state: 'active', plan: PLAN });
        await c.query('select * from platform_api.billing_notices_claim(1000)');
        expect(await notices(c, w, false)).toEqual([]);
      }
      // Once more is no second use, and nothing is offered any more.
      expect(await take(c, w, version)).toEqual({ taken: false, planKey: PLAN, offerId: version });
      expect(await next(c, w)).toBeNull();
      const [uses] = await c.query(
        'select count(*)::int as n from platform.trial_uses where tenant_id = $1::uuid and no_end',
        [w.id],
      );
      expect(uses?.n).toBe(1);
    });
  });

  it('is free of the token meter, as any company on an offer without an end', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      await c.query('update platform.plans set limits = $2::jsonb where key = $1', [
        LEFT_PLAN,
        JSON.stringify(OVERAGE),
      ]);
      const other = await company(c, [sub('active', { periodEnd: days(9) })]);
      const { w } = await onOffer(c);
      await c.query('select platform_api.meter_open()');
      const rows = await c.query(
        `select m.tenant_id::text as id from platform.meter_reports m
          where m.tenant_id = any($1::uuid[]) and m.allowance is not null`,
        [[w.id, other.id]],
      );
      expect(rows.map((r) => r.id)).toEqual([other.id]);
    });
  });

  it('owes what it used beyond its plan before it took the offer, and nothing of what it uses on it', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      await c.query('update platform.plans set limits = $2::jsonb where key = $1', [
        LEFT_PLAN,
        JSON.stringify(OVERAGE),
      ]);
      const version = await named(c);
      const uses = (w: World, tokens: number) =>
        c.query(
          `insert into platform.usage_daily (tenant_id, metric, day, value)
           values ($1::uuid, 'ai_tokens', (now() at time zone 'utc')::date, $2)
           on conflict (tenant_id, metric, day) do update
             set value = platform.usage_daily.value + excluded.value`,
          [w.id, tokens],
        );
      const owes = async (w: World) => {
        const [row] = await c.query(
          'select allowance::int as allowance, owed::int as owed from platform.meter_reports where tenant_id = $1::uuid',
          [w.id],
        );
        return row;
      };
      const [went, stayed] = [await company(c, [ended()]), await company(c, [ended()])];
      await c.query('select platform_api.meter_open()');
      for (const w of [went, stayed]) await uses(w, 300);
      expect(await take(c, went, version)).toMatchObject({ taken: true });
      // At once, and not with the next hour: a month that turns in between counts nothing of the offer.
      expect(await owes(went)).toEqual({ allowance: null, owed: 200 });
      await uses(went, 3000);
      await c.query('select platform_api.meter_open()');
      expect(await owes(went)).toMatchObject({ allowance: null });
      // Nor does a debt of the old plan make its use on the offer billable.
      await clock(c, [[went, days(-3)]]);
      await uses(went, 2000);
      await c.query('select platform_api.meter_open()');
      expect(await owes(went)).toMatchObject({ allowance: null });
      await clock(c, [[went, null]]);
      // Both buy in the same month: the one that took the offer owes what the other does, 200 over its 100.
      for (const w of [went, stayed]) {
        await save(c, [[w, sub('active', { periodEnd: days(30) })]]);
        await c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
          w.id,
          LEFT_PLAN,
        ]);
        await c.query('select platform_api.meter_open()');
        expect(await owes(w)).toEqual({ allowance: 100, owed: 200 });
      }
    });
  });

  it('holds the price that the version names, after one that staff gave; without one the price of now', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const line = async (amount: number) => {
        const id = uuid();
        await c.query(
          `select platform_api.plan_price_add($1::uuid, $2, 'us', false, 'EUR', $3::int8, 'month', 'exclusive', null)`,
          [id, PLAN, amount],
        );
        await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [id, `price_${id}`]);
        return id;
      };
      const [own, other] = [await line(700), await line(300)];
      const priceOf = async (w: World) => {
        const [row] = await c.query(
          `select h.id, (select l.held_by from platform.tenant_held_line($1::uuid, false) l) as by
             from platform_api.tenant_held_price($1::uuid, false) h`,
          [w.id],
        );
        return row;
      };
      // A version says its price from the start and never another one.
      const version = uuid();
      await c.query(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, limits, price_id, created_by)
         values ($1::uuid, 'campaign', $2, $3, null, false, '{}', $4::uuid, $1::uuid)`,
        [version, `state-${version.slice(-12)}`, PLAN, own],
      );
      await c.query('update platform.plans set next_family = $2::uuid where key = $1', [
        LEFT_PLAN,
        version,
      ]);
      const w = await company(c, [ended()]);
      expect(await priceOf(w)).toBeUndefined();
      expect(await take(c, w, version)).toMatchObject({ taken: true });
      expect(await priceOf(w)).toEqual({ id: own, by: 'offer' });
      await c.query(
        `insert into platform.tenant_prices (id, tenant_id, price_id, reason, given_by)
         values (gen_random_uuid(), $1::uuid, $2::uuid, 'test', $1::uuid)`,
        [w.id, other],
      );
      expect(await priceOf(w)).toEqual({ id: other, by: 'given' });
      // Bought again and cancelled again, it is a former customer like any other: the price went with the offer.
      const back = await company(c, [ended()]);
      expect(await take(c, back, version)).toMatchObject({ taken: true });
      expect(await priceOf(back)).toEqual({ id: own, by: 'offer' });
      await save(c, [[back, sub('active', { periodEnd: days(30) })]]);
      await c.query(
        `update auth.subscription set status = 'canceled' where reference_id = $1::uuid`,
        [back.id],
      );
      expect(await priceOf(back)).toBeUndefined();
      // A version without a price of its own names none.
      const plain = await company(c, [ended()]);
      const without = await named(c);
      expect(await take(c, plain, without)).toMatchObject({ taken: true });
      expect(await priceOf(plain)).toBeUndefined();
    });
  });

  it.each([
    ['before its last paid day', days(-25)],
    ['after it', days(-5)],
  ])('with a debt that began %s it takes none; settled, it does', async (_name, since) => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const w = await company(c, [ended()], { since });
      expect(await next(c, w)).toBeNull();
      expect(await take(c, w, version)).toBe('HAS_DEBT');
      await clock(c, [[w, null]]);
      expect(await take(c, w, version)).toMatchObject({ taken: true });
    });
  });

  it('owes for the old one two years later: the stages of a debt with what the offer gives, no day and no deletion; settled: open', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const { w, version } = await onOffer(c);
      await pass(c, [[w, days(730)]]);
      await clock(c, [[w, 0]]);
      const stages: [number, string][] = [
        [0, 'past_due'],
        [15, 'restricted'],
        [20, 'shut'],
        [400, 'shut'],
      ];
      for (const [later, stage] of stages) {
        await pass(c, [[w, days(later)]]);
        const now = await about(c, w);
        expect(now, stage).toMatchObject({ state: stage, stage });
        expect(now.end, stage).toEqual(OPEN);
        // It has no more while it owes than before.
        expect(await given(c, w), stage).toEqual(ON_OFFER);
        expect(await next(c, w)).toBeNull();
      }
      // Somebody pays, as the servers write it.
      await hold(c, [[w, null]]);
      await clock(c, [[w, null]]);
      expect(await about(c, w)).toMatchObject({ state: 'active', stage: 'ok', end: OPEN });
      await pass(c, [[w, days(200)]]);
      expect(await about(c, w)).toMatchObject({ state: 'active', stage: 'ok', end: OPEN });
      expect(await given(c, w)).toEqual(ON_OFFER);
      expect(await take(c, w, version)).toMatchObject({ taken: false });
    });
  });

  it('closed by staff: everything counts as for a closed one', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const { w } = await onOffer(c);
      await c.query(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [w.id],
      );
      const now = await about(c, w);
      expect(now).toMatchObject({ state: 'closed', stage: 'shut', keepDays: 90 });
      expect(now.end).toMatchObject({ goneAt: 0, deleteAt: days(90) });
      expect(await given(c, w)).toEqual(NO_OFFER);
    });
  });

  it('buys again: the plan alone; cancels again: an end as any other, and it may take an offer again', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const old = ended();
      const { w, version } = await onOffer(c, [old]);
      // A first payment that never comes changes nothing.
      await save(c, [[w, sub('incomplete')]]);
      expect(await given(c, w)).toEqual(ON_OFFER);
      const bought = sub('active', { periodEnd: days(30) });
      await save(c, [[w, bought]]);
      await c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        w.id,
        LEFT_PLAN,
      ]);
      expect(await held(c, w)).toMatchObject({ left: null });
      expect(await about(c, w)).toMatchObject({ state: 'active', end: { wouldEndAt: days(30) } });
      expect(await given(c, w)).toEqual(NO_OFFER);
      expect(await take(c, w, version)).toBe('HAS_SUBSCRIPTION');
      // Cancelled at its end, and the end comes.
      await save(c, [[w, { ...bought, atPeriodEnd: true }]]);
      const from = (await next(c, w))?.from;
      expect(typeof from).toBe('string');
      await pass(c, [[w, days(30)]]);
      await save(c, [
        [w, { ...bought, status: 'canceled', periodEnd: 0, ended: 0, atPeriodEnd: true }],
      ]);
      const now = await about(c, w);
      expect(now).toMatchObject({ state: 'shut', stage: 'shut', keepDays: 90 });
      expect(now.end).toMatchObject({ endedAt: 0, goneAt: 0, deleteAt: days(90), cancelled: true });
      expect(await given(c, w)).toEqual(NO_OFFER);
      // The same version once more: a choice, and never by itself.
      expect(await next(c, w)).toMatchObject({ id: version });
      expect(await take(c, w, version)).toMatchObject({ taken: true });
      expect(await about(c, w)).toMatchObject({ state: 'active', end: OPEN });
      expect((await held(c, w))?.left).toHaveLength(2);
    });
  });

  it('an old one that was left behind is paid after all: a paying company; cancelled, it ends as any other', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const behind = sub('unpaid', { periodEnd: days(-30), known: true });
      const { w } = await onOffer(c, [ended(), behind]);
      const again = { ...behind, status: 'active', periodEnd: days(12) };
      await save(c, [[w, again]]);
      expect(await held(c, w)).toMatchObject({ left: null });
      expect(await given(c, w)).toEqual(NO_OFFER);
      expect(await about(c, w)).toMatchObject({ state: 'active', end: { wouldEndAt: days(12) } });
      await save(c, [[w, { ...again, status: 'canceled', ended: 0, periodEnd: 0 }]]);
      await hold(c, [[w, null]]);
      await pass(c, [[w, days(20)]]);
      expect(await about(c, w)).toMatchObject({ state: 'shut' });
      expect(await given(c, w)).toEqual(NO_OFFER);
    });
  });

  it('a late or repeated event about an old one changes nothing; one that we never heard of ends the offer', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const old = ended();
      const behind = sub('unpaid', { periodEnd: days(-30), known: true });
      const { w } = await onOffer(c, [old, behind]);
      await save(c, [[w, old]]);
      await save(c, [[w, { ...behind, status: 'canceled', ended: 0 }]]);
      await save(c, [[w, { ...behind, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ state: 'active', end: OPEN });
      expect(await given(c, w)).toEqual(ON_OFFER);
      await save(c, [[w, ended({ ended: days(-1), periodEnd: days(-1) })]]);
      expect(await given(c, w)).toEqual(NO_OFFER);
      expect(await about(c, w)).toMatchObject({ state: 'shut' });
    });
  });

  it('dates that staff gave for the old end close nothing afterwards', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const { w } = await onOffer(c, [ended()], { shut: days(-3), grace: days(-8) });
      await pass(c, [[w, days(50)]]);
      expect(await about(c, w)).toMatchObject({ state: 'active', end: OPEN });
    });
  });
});

describe('tenant_take_offer and tenant_next_offer', () => {
  /** The one refuses with `code`, the other names nothing. */
  async function neither(c: SqlRunner, w: World, version: string, code: string): Promise<void> {
    expect(await take(c, w, version), code).toBe(code);
    expect(await next(c, w), code).toBeNull();
  }

  it('before the last day: not yet, and the day it can be taken from is told', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const runs = await company(c, [sub('active', { periodEnd: days(9) })]);
      await neither(c, runs, version, 'HAS_SUBSCRIPTION');
      const waits = await company(c, [sub('active', { periodEnd: days(9), atPeriodEnd: true })]);
      const open = await company(c, [ended({ periodEnd: days(9) })]);
      for (const [w, code] of [
        [waits, 'HAS_SUBSCRIPTION'],
        [open, 'NOT_ENDED'],
      ] as const) {
        expect(await take(c, w, version)).toBe(code);
        const told = await next(c, w);
        expect(told).toMatchObject({ id: version });
        const [row] = await c.query(
          'select round(extract(epoch from ($1::timestamptz - now())))::int as at',
          [told?.from],
        );
        expect(row?.at).toBe(days(9));
      }
      // One that runs out before that day is not told; on the day itself it could not be taken.
      const until = (at: number | null) =>
        c.query(
          `update platform.trial_offers set valid_until = now() + $2::int * interval '1 second' where id = $1::uuid`,
          [version, at],
        );
      for (const [at, told] of [
        [days(3), false],
        [days(9), false],
        [days(10), true],
        [null, true],
      ] as const) {
        await until(at);
        for (const w of [waits, open]) expect((await next(c, w)) !== null, String(at)).toBe(told);
      }
      // Nor one that ran out, while the event of an end that was due is still to come.
      const late = await company(c, [sub('active', { periodEnd: -21_600, atPeriodEnd: true })]);
      for (const [at, told] of [
        [-7200, false],
        [7200, true],
        [null, true],
      ] as const) {
        await until(at);
        expect((await next(c, late)) !== null, String(at)).toBe(told);
      }
      // Taken, it names no day.
      await pass(c, [[open, days(9)]]);
      expect(await next(c, open)).not.toHaveProperty('from');
      expect(await take(c, open, version)).toMatchObject({ taken: true });
    });
  });

  it('no day is known, or it is held open until it was told: not ended, and no day is told', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      await neither(
        c,
        await company(c, [ended({ ended: null, periodEnd: null })]),
        version,
        'NOT_ENDED',
      );
      await neither(
        c,
        await company(c, [ended()], {
          hold: { for: days(-20), at: days(-20), until: Infinity },
        }),
        version,
        'NOT_ENDED',
      );
      // Given up by Stripe and never cancelled: no end.
      await neither(
        c,
        await company(c, [sub('unpaid', { periodEnd: days(-3) })]),
        version,
        'NOT_ENDED',
      );
    });
  });

  it('the plan names none; or a version that is not the offered one; or an offer that cannot follow', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const w = await company(c, [ended()]);
      expect(await take(c, w, uuid())).toBe('OFFER_CHANGED');
      expect(await take(c, w, await offer(c))).toBe('OFFER_CHANGED');
      for (const change of [
        `status = 'ended'`,
        'offered = false',
        `valid_until = now() - interval '1 hour'`,
      ]) {
        await c.query('savepoint changed');
        await c.query(`update platform.trial_offers set ${change} where id = $1::uuid`, [version]);
        await neither(c, w, version, 'OFFER_CHANGED');
        await c.query('rollback to savepoint changed');
      }
      // Staff cannot name these (TOF3S10); were one named, it is not taken.
      await neither(c, w, await named(c, { days: 30 }), 'OFFER_CHANGED');
      await neither(c, w, await named(c, { days: 30, card: true }), 'OFFER_NEEDS_CARD');
      await c.query('update platform.plans set next_family = null where key = $1', [LEFT_PLAN]);
      await neither(c, w, version, 'NO_OFFER');
      expect(await about(c, w)).toMatchObject({ state: 'shut' });
    });
  });

  it('closed: not open; a deletion that has begun: refused by name; one that only waits: taken', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      await neither(c, await company(c, [ended()], { closedAt: days(-1) }), version, 'NOT_OPEN');
      const deletion = async (state: string, cursor: object) => {
        const w = await company(c, [ended()]);
        await c.query(
          `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
           values (gen_random_uuid(), $1::uuid, 'delete', $2, $3::jsonb)`,
          [w.id, state, JSON.stringify(cursor)],
        );
        return w;
      };
      for (const cursor of [
        { phase: 'check', removalStartedAt: '2027-01-01T00:00:00.000Z' },
        { phase: 'purge' },
        { phase: 'check', filesRemoved: 1 },
      ]) {
        await neither(c, await deletion('running', cursor), version, 'DELETION_STARTED');
      }
      for (const [state, cursor] of [
        ['queued', {}],
        ['running', { phase: 'documents' }],
        ['cancelled', { phase: 'purge' }],
      ] as const) {
        const w = await deletion(state, cursor);
        expect(await next(c, w), state).toMatchObject({ id: version });
        expect(await take(c, w, version), state).toMatchObject({ taken: true });
      }
    });
  });

  it('once per person: by the address of its signup, else of its billing user', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const [first, second, third] = [
        await company(c, [ended()]),
        await company(c, [ended()]),
        await company(c, [ended()]),
      ] as [World, World, World];
      // One person signed up for the first two.
      for (const w of [first, second]) {
        await c.query(
          `insert into platform.signups (id, email, company_name, subdomain, plan_key, seats, status, tenant_id)
           values (gen_random_uuid(), $2, 'E', $3, $4, 1, 'provisioned', $1::uuid)`,
          [w.id, 'Same.Person@example.test', `s${w.id.slice(-12)}`, LEFT_PLAN],
        );
      }
      expect(await take(c, first, version)).toMatchObject({ taken: true });
      await neither(c, second, version, 'ALREADY_USED');
      expect(await take(c, third, version)).toMatchObject({ taken: true });
      // Nobody to ask for: nothing is given.
      const nobody = await company(c, [ended()]);
      await c.query(
        'update platform.tenant_billing set billing_user_id = null where tenant_id = $1::uuid',
        [nobody.id],
      );
      await neither(c, nobody, version, 'NO_OFFER');
      // One who pays for two companies is one person.
      const [one, two] = [await company(c, [ended()]), await company(c, [ended()])];
      await c.query(
        `update platform.tenant_billing b set billing_user_id = o.billing_user_id
           from platform.tenant_billing o where b.tenant_id = $1::uuid and o.tenant_id = $2::uuid`,
        [two.id, one.id],
      );
      expect(await take(c, one, version)).toMatchObject({ taken: true });
      await neither(c, two, version, 'ALREADY_USED');
    });
  });

  describe('one company counts once per family', () => {
    const usesOf = async (c: SqlRunner, ...ids: string[]) => {
      const rows = await c.query(
        `select f.uses from unnest($1::uuid[]) with ordinality t(id, n)
           join platform.trial_offers f on f.id = t.id order by t.n`,
        [ids],
      );
      return rows.map((r) => r.uses);
    };
    const withPlaces = (c: SqlRunner, id: string, places: number) =>
      c.query('update platform.trial_offers set max_uses = $2 where id = $1::uuid', [id, places]);
    /** Two offers without an end that name each other, and a company that came by the first. */
    async function pair(c: SqlRunner) {
      const [one, two] = [uuid(), uuid()];
      for (const [id, other] of [
        [one, two],
        [two, one],
      ]) {
        await c.query(
          `insert into platform.trial_offers
             (id, scope, code, plan_key, days, card_required, limits, next_family, uses, created_by)
           values ($1::uuid, 'campaign', $2, $3, null, false, '{}', $4::uuid, $5, $1::uuid)`,
          [id, `state-${String(id).slice(-12)}`, PLAN, other, id === one ? 1 : 0],
        );
      }
      const w = await company(c, []);
      await c.query(
        'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = $1::uuid',
        [w.id, one],
      );
      await c.query(
        `insert into platform.trial_uses
           (id, offer_id, email_hash, card_required, tenant_id, no_end, created_at)
         values (gen_random_uuid(), $2::uuid, $1::text, false, $1::uuid, true, now() - interval '5 days')`,
        [w.id, one],
      );
      return { w, one, two };
    }

    it('back and forth between two offers: one use each, and no free place is needed to come back', async () => {
      await rolledBack(async (c) => {
        await ground(c);
        const { w, one, two } = await pair(c);
        await withPlaces(c, one, 1);
        await withPlaces(c, two, 1);
        for (const to of [two, one, two, one]) {
          expect(await next(c, w)).toMatchObject({ id: to });
          expect(await take(c, w, to)).toMatchObject({ taken: true });
        }
        expect(await usesOf(c, one, two)).toEqual([1, 1]);
        // The last place of each is taken: not for anybody else.
        const other = await company(c, []);
        await c.query(
          'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = $1::uuid',
          [other.id, one],
        );
        await c.query(
          `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end)
           values (gen_random_uuid(), $2::uuid, $1::text, false, $1::uuid, true)`,
          [other.id, one],
        );
        await neither(c, other, two, 'OFFER_CHANGED');
      });
    });

    it('a former customer who takes the same offer again, also in a later version: once', async () => {
      await rolledBack(async (c) => {
        await ground(c);
        const version = await named(c);
        await withPlaces(c, version, 1);
        const w = await company(c, [ended()]);
        const late = await company(c, [ended()]);
        expect(await take(c, w, version)).toMatchObject({ taken: true });
        await neither(c, late, version, 'OFFER_CHANGED');
        /** It buys the plan again, and that one is over too. */
        const again = async () => {
          const bought = sub('active', { periodEnd: days(30) });
          await save(c, [[w, bought]]);
          await c.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
            w.id,
            LEFT_PLAN,
          ]);
          await save(c, [
            [
              w,
              {
                ...bought,
                status: 'canceled',
                periodEnd: days(-1),
                ended: days(-1),
                atPeriodEnd: true,
              },
            ],
          ]);
          expect(await about(c, w)).toMatchObject({ state: 'shut' });
        };
        await again();
        expect(await take(c, w, version)).toMatchObject({ taken: true });
        expect(await usesOf(c, version)).toEqual([1]);
        // Staff change the offer: a new version of the family, which has the count of the one before.
        const newer = uuid();
        await c.query('update platform.trial_offers set offered = false where id = $1::uuid', [
          version,
        ]);
        await c.query(
          `insert into platform.trial_offers
             (id, family, scope, code, plan_key, days, card_required, limits, max_uses, uses, created_by)
           select $1::uuid, family, scope, code, plan_key, days, card_required, limits, max_uses, uses, $1::uuid
             from platform.trial_offers where id = $2::uuid`,
          [newer, version],
        );
        await again();
        expect(await take(c, w, version)).toBe('OFFER_CHANGED');
        expect(await next(c, w)).toMatchObject({ id: newer });
        expect(await take(c, w, newer)).toMatchObject({ taken: true });
        expect(await usesOf(c, newer)).toEqual([1]);
        await neither(c, late, newer, 'OFFER_CHANGED');
      });
    });
  });

  // 126 companies, in a transaction of its own for each state: in one it took 1 s or more than 5 s, by the plan
  // the database had chosen.
  describe('never disagree: what is shown without a day is taken, and what is taken was shown', () => {
    const SUBS: (() => Sub[])[] = [
      () => [],
      () => [sub('incomplete')],
      () => [sub('paused')],
      () => [sub('active', { periodEnd: days(5) })],
      () => [sub('active', { periodEnd: days(5), atPeriodEnd: true })],
      () => [sub('past_due', { periodEnd: days(5), atPeriodEnd: true })],
      () => [sub('unpaid', { periodEnd: days(-3) })],
      () => [ended()],
      () => [ended({ periodEnd: days(9) })],
      () => [ended({ ended: null, periodEnd: null })],
      () => [ended(), sub('unpaid', { periodEnd: days(-2) })],
      () => [ended(), sub('paused')],
      () => [ended(), sub('incomplete')],
      () => [ended(), sub('active', { periodEnd: days(5) })],
    ];
    const MORE: [string, Partial<World>][] = [
      ['nothing else', {}],
      ['a debt of 3 days', { since: days(-3) }],
      ['a debt of 40 days', { since: days(-40) }],
      ['closed', { closedAt: days(-1) }],
      ['a trial that runs', { trialEnds: days(5) }],
      ['a trial that is over', { trialEnds: days(-3) }],
      ['held open', { hold: { for: days(-20), at: days(-20), until: Infinity } }],
      ['a date to shut', { shut: days(60) }],
      ['a deletion that has begun', { deletion: { started: days(-1), finished: null } }],
    ];
    const seen = { compared: 0, taken: 0, refused: 0, later: 0 };
    it.each(MORE)('%s', async (_, more) => {
      const worlds = SUBS.map((subs) => world(subs(), more));
      await rolledBack(async (c) => {
        await ground(c);
        const version = await named(c);
        // Each also on an offer that names the same one as the next: what a company without a plan goes on with.
        const present = await offer(c, { days: 14, nextFamily: version });
        await companies(c, worlds);
        await c.query(
          `update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = any($1::uuid[])`,
          [worlds.map((w) => w.id), present],
        );
        await c.query(
          `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end)
           select gen_random_uuid(), $2::uuid, x::text, false, x, false from unnest($1::uuid[]) x`,
          [worlds.map((w) => w.id), present],
        );
        for (const w of worlds) {
          const told = await next(c, w);
          const said = await take(c, w, version);
          const taken = typeof said === 'object';
          expect(told !== null && !('from' in told), `${JSON.stringify(w)}: ${String(said)}`).toBe(
            taken,
          );
          seen.compared += 1;
          if (told && 'from' in told) {
            seen.later += 1;
            expect(['HAS_SUBSCRIPTION', 'NOT_ENDED']).toContain(said);
          } else if (taken) seen.taken += 1;
          else seen.refused += 1;
        }
      });
    });
    it('each answer was among them often enough', () => {
      expect(seen.compared).toBe(126);
      expect(seen.taken).toBeGreaterThan(15);
      expect(seen.refused).toBeGreaterThan(40);
      expect(seen.later).toBeGreaterThan(5);
    });
  });
});

/** A company that ended, stored for the case, and removed after it. */
async function stored(fn: (w: World, version: string) => Promise<void>): Promise<void> {
  await onDatabase(async (c) => {
    await c.query('begin');
    await ground(c);
    const version = await named(c);
    const w = await company(c, [ended()]);
    await c.query('commit');
    try {
      await fn(w, version);
    } finally {
      await c.query('update platform.plans set next_family = null where key = $1', [LEFT_PLAN]);
      await c.query('truncate platform.tenants, auth.organization, auth.subscription cascade');
      await c.query('truncate platform.trial_offers cascade');
      await c.query('delete from platform.billing_policy where key like $1', ['offer-state-%']);
      await c.query('delete from platform.plans where key = $1', [PLAN]);
    }
  });
}

describe('at the same time, on two connections', () => {
  /** `first` is done in a transaction that stays open until `then` waits for it. */
  async function meets(
    first: (c: SqlRunner) => Promise<unknown>,
    then: (c: SqlRunner) => Promise<unknown>,
  ): Promise<unknown> {
    return onDatabase(async (a) => {
      await a.query('begin');
      await first(a);
      const answer = onDatabase(async (b) => {
        await b.query('begin');
        const said = await then(b);
        await b.query('commit');
        return said;
      });
      await onDatabase(async (c) => {
        for (let n = 0; n < 200; n += 1) {
          const [row] = await c.query(
            `select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`,
          );
          if ((row?.n as number) > 0) return;
          await new Promise((done) => setTimeout(done, 20));
        }
        throw new Error('nobody waited');
      });
      await a.query('commit');
      return answer;
    });
  }
  const buys = (w: World) => (c: SqlRunner) =>
    save(c, [[w, sub('active', { periodEnd: days(30) })]]);
  const takes = (w: World, version: string) => (c: SqlRunner) => take(c, w, version);

  it('twice: one use', async () => {
    await stored(async (w, version) => {
      expect(await meets(takes(w, version), takes(w, version))).toMatchObject({ taken: false });
      await onDatabase(async (c) => {
        const [row] = await c.query('select uses from platform.trial_offers where id = $1::uuid', [
          version,
        ]);
        expect(row?.uses).toBe(1);
      });
    });
  });

  it('a purchase first: refused; a purchase after it: what was paid holds', async () => {
    await stored(async (w, version) => {
      expect(await meets(buys(w), takes(w, version))).toBe('HAS_SUBSCRIPTION');
      await onDatabase(async (c) => expect(await given(c, w)).toEqual(NO_OFFER));
    });
    await stored(async (w, version) => {
      await meets(takes(w, version), buys(w));
      await onDatabase(async (c) => {
        expect(await given(c, w)).toEqual(NO_OFFER);
        expect(await held(c, w)).toMatchObject({ left: null });
      });
    });
  });

  it('a debt, a closing, and a deletion that begins: each first, and it is refused by name', async () => {
    const first: [string, (w: World) => (c: SqlRunner) => Promise<unknown>][] = [
      ['HAS_DEBT', (w) => (c) => clock(c, [[w, 0]])],
      [
        'NOT_OPEN',
        (w) => (c) =>
          c.query(
            `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
            [w.id],
          ),
      ],
      [
        'DELETION_STARTED',
        (w) => async (c) => {
          await c.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
            w.id,
          ]);
          await c.query(
            `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
             values (gen_random_uuid(), $1::uuid, 'delete', 'running', '{"phase":"purge"}')`,
            [w.id],
          );
        },
      ],
    ];
    for (const [code, does] of first) {
      await stored(async (w, version) => {
        expect(await meets(does(w), takes(w, version)), code).toBe(code);
      });
    }
  });
});

describe('once every migration ran', () => {
  // A file that replaces `platform_api.workspace_end` takes this case away: a company on such an offer would count
  // as gone and be deleted. Here on a database made from nothing, and on the shared one, which was upgraded.
  it.each([
    ['a new database', onDatabase],
    [
      'the one that was upgraded',
      <T>(fn: (c: SqlRunner) => Promise<T>) => withConn('migrator', 'platform', fn),
    ],
  ])('`workspace_end` still asks the rule of this file: %s', async (_name, on) => {
    const [row] = await on((c) =>
      c.query(
        `select pg_get_functiondef('platform_api.workspace_end(uuid)'::regprocedure) as body`,
      ),
    );
    expect(String(row?.body), 'replace platform.workspace_end_by_plan instead').toContain(
      'platform.workspace_end_by_plan',
    );
    expect(String(row?.body)).toContain('platform.offer_after_plan');
  });
});

describe('who may run what', () => {
  it('the rule is staff’s alone to ask, the rest nobody’s; the client’s role writes a subscription and the list goes', async () => {
    await onDatabase(async (c) => {
      const rows = await c.query(
        `select p.proname as name, r.rolname as role
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           cross join (select rolname, oid from pg_roles where rolname in ('erp_client', 'erp_admin')) r
          where n.nspname in ('platform', 'platform_api')
            and p.proname in ('offer_after_plan', 'left_subscriptions_over', 'workspace_end_by_plan',
                              'company_email_hash', 'subscription_left_behind')
            and has_function_privilege(r.oid, p.oid, 'execute')
          order by 1, 2`,
      );
      expect(rows).toEqual([
        { name: 'offer_after_plan', role: 'erp_admin' },
        { name: 'subscription_left_behind', role: 'erp_admin' },
        { name: 'subscription_left_behind', role: 'erp_client' },
      ]);
    });
    await stored(async (w, version) => {
      await asClient(async (c) => {
        await c.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [w.id, version]);
        await expect(c.query('select platform.offer_after_plan($1::uuid)', [w.id])).rejects.toThrow(
          /permission denied/,
        );
      });
      await onDatabase(async (c) => expect((await held(c, w))?.left).toHaveLength(1));
      await asClient((c) => save(c, [[w, sub('active', { periodEnd: days(30) })]]));
      await onDatabase(async (c) => expect(await held(c, w)).toMatchObject({ left: null }));
    });
  });

  it('a payment for an invoice of the old one opens nothing by itself', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const old = ended();
      const { w } = await onOffer(c, [old]);
      await paidFor(c, [[w, old]]);
      expect(await about(c, w)).toMatchObject({ state: 'active', end: OPEN });
      expect(await given(c, w)).toEqual(ON_OFFER);
    });
  });
});
