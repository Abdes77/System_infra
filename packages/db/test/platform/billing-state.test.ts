// Migration platform/0641: `platform_api.billing_state` (rules 1 to 5 of docs/design/part-06.md
// 3.3, the policy of 2.14), `billing_stage` computed by it, `tenant_set_plan` and `plans_public`.
// Every rule case runs as the migrator in a transaction that is rolled back, with its dates
// relative to that transaction's `now()`, so each date is checked to the second and the shared
// test database keeps no row; the cases through `platformApi()` use tenants of their own.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { BILLING_STATES, PlatformApiError, platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const DAY = 86_400;
const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bs_${RUN}`;
const POLICY_PLAN = `bs_${RUN}_p`;
const POLICY_A = `bs-a-${RUN}`;
const POLICY_B = `bs-b-${RUN}`;

/** Runs `fn` on one migrator connection in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local timezone = 'UTC'`);
      await c.query(`set local lock_timeout = '5s'`);
      await setup(c);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** Two plans (one following policy A), policies A and B and a trial offer, in the transaction. */
async function setup(c: SqlRunner): Promise<void> {
  await c.query(
    `insert into platform.billing_policy
       (key, name, grace_days, shut_days, trial_readonly_days, reminder_days, readonly_features)
     values ($1, 'A', 5, 10, 7, '{1,2}', '{records.read}'), ($2, 'B', 3, 6, 2, '{0}', null)`,
    [POLICY_A, POLICY_B],
  );
  await c.query(
    `insert into platform.plans (key, name, billing_policy) values ($1, 'BS', null), ($2, 'BSP', $3)`,
    [PLAN, POLICY_PLAN, POLICY_A],
  );
}

/** Seconds from the transaction's `now()`; null for no time. */
type Offset = number | null;
interface Fixture {
  status?: 'active' | 'closed';
  plan?: string;
  /** No `tenant_billing` row at all. */
  noBilling?: boolean;
  pastDue?: Offset;
  trialEnds?: Offset;
  /** A trial offer on the billing row. */
  offer?: boolean;
  over?: {
    policy?: string;
    graceDays?: number | null;
    shutDays?: number | null;
    graceUntil?: Offset;
    shutUntil?: Offset;
  };
  /** `auth.subscription` rows of the tenant: status and the trial end. */
  subs?: { status: string; trialEnd?: Offset; periodStart?: Offset }[];
}

const OFFER_LIMITS = { 'email.external': 0, 'rate.key': 60 };

/** Inserts one tenant as the fixture says, in the open transaction; returns its id. */
async function tenant(c: SqlRunner, f: Fixture): Promise<string> {
  const id = uuid();
  const when = (s: Offset | undefined) => (s === null || s === undefined ? null : s);
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     values ($1::uuid, 'BS', $2, $3, 'eu', 'main', $4, case when $3 = 'closed' then now() end)`,
    [id, `bs${id.replaceAll('-', '').slice(-14)}`, f.status ?? 'active', f.plan ?? PLAN],
  );
  let offerId: string | null = null;
  if (f.offer) {
    offerId = uuid();
    await c.query(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
         features_off, limits, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, false, '{domains.custom}', $4::jsonb, $5::uuid)`,
      [offerId, `bs-${id.slice(-12)}`, f.plan ?? PLAN, JSON.stringify(OFFER_LIMITS), uuid()],
    );
  }
  if (!f.noBilling) {
    await c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at, trial_offer_id)
       values ($1::uuid, now() + make_interval(secs => $2::float8),
               now() + make_interval(secs => $3::float8), $4::uuid)`,
      [id, when(f.pastDue), when(f.trialEnds), offerId],
    );
  }
  if (f.over) {
    const o = f.over;
    await c.query(
      `insert into platform.tenant_overrides
         (tenant_id, billing_policy, grace_days, shut_days, grace_until, shut_until)
       values ($1::uuid, $2, $3, $4, now() + make_interval(secs => $5::float8),
               now() + make_interval(secs => $6::float8))`,
      [
        id,
        o.policy ?? null,
        o.graceDays ?? null,
        o.shutDays ?? null,
        when(o.graceUntil),
        when(o.shutUntil),
      ],
    );
  }
  if (f.subs?.length) {
    await c.query(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BS', $2, now())`,
      [id, `bs-${id}`],
    );
    for (const s of f.subs) {
      await c.query(
        `insert into auth.subscription (id, plan, reference_id, status, trial_end, period_start)
         values ($1::uuid, $2, $3::uuid, $4, now() + make_interval(secs => $5::float8),
                 now() + make_interval(secs => $6::float8))`,
        [uuid(), f.plan ?? PLAN, id, s.status, when(s.trialEnd), when(s.periodStart)],
      );
    }
  }
  return id;
}

/** `billing_state` with its times as seconds from `now()`, and `billing_stage` beside it. */
async function stateOf(c: SqlRunner, id: string) {
  const secs = (col: string) => `extract(epoch from (s.${col} - now()))::pg_catalog.float8`;
  const [row] = await c.query(
    `select s.state, s.stage, ${secs('trial_ends_at')} as trial, ${secs('restricted_at')} as restricted,
            ${secs('shut_at')} as shut, ${secs('close_at')} as close, s.policy_key as policy,
            s.reminder_days as reminders, s.readonly_features as readonly,
            s.trial_features_off as off, s.trial_limits as limits
       from platform_api.billing_state($1::uuid) s`,
    [id],
  );
  const [stage] = await c.query(
    `select s.stage, ${secs('restricted_at')} as restricted, ${secs('shut_at')} as shut
       from platform_api.billing_stage($1::uuid) s`,
    [id],
  );
  // billing_stage is billing_state's stage and two dates in every case.
  expect(stage).toEqual({ stage: row?.stage, restricted: row?.restricted, shut: row?.shut });
  return row as Record<string, unknown>;
}

const NO_TRIAL = { trial: null, close: null, off: null, limits: null };
const DEFAULT_POLICY = { policy: 'default', reminders: [0, 3, 7, 12], readonly: null };

type Case = [string, Fixture, Record<string, unknown>];
// [case, fixture, what billing_state answers] — times in seconds from now().
const CASES: Case[] = [
  // Rule 5: nothing overdue, no trial.
  [
    'rule 5: paid up, no trial: active, ok, no dates',
    {},
    { state: 'active', stage: 'ok', restricted: null, shut: null, ...NO_TRIAL, ...DEFAULT_POLICY },
  ],
  [
    'rule 5: no billing row at all: active',
    { noBilling: true },
    { state: 'active', stage: 'ok', restricted: null, shut: null, ...NO_TRIAL },
  ],
  // Rule 1: a closed tenant.
  [
    'rule 1: a closed tenant: closed, stage shut',
    { status: 'closed' },
    { state: 'closed', stage: 'shut', restricted: null, shut: null, ...NO_TRIAL },
  ],
  [
    'rule 1 before rule 2: a closed tenant with an overdue payment is closed',
    { status: 'closed', pastDue: -3 * DAY },
    { state: 'closed', stage: 'shut', restricted: null, shut: null, ...NO_TRIAL },
  ],
  // Rule 2: the default policy (14 and 30 days).
  [
    'rule 2: past due 3 days: past_due until day 14, shut at day 30',
    { pastDue: -3 * DAY },
    { state: 'past_due', stage: 'past_due', restricted: 11 * DAY, shut: 27 * DAY, ...NO_TRIAL },
  ],
  [
    'rule 2: one second before the grace ends: past_due',
    { pastDue: -14 * DAY + 1 },
    { state: 'past_due', stage: 'past_due', restricted: 1, shut: 16 * DAY + 1 },
  ],
  [
    'rule 2: the grace ends this second: restricted',
    { pastDue: -14 * DAY },
    { state: 'restricted', stage: 'restricted', restricted: 0, shut: 16 * DAY },
  ],
  [
    'rule 2: one second before shut: restricted',
    { pastDue: -30 * DAY + 1 },
    { state: 'restricted', stage: 'restricted', restricted: -16 * DAY + 1, shut: 1 },
  ],
  [
    'rule 2: shut this second, and never closed by the dates',
    { pastDue: -30 * DAY },
    { state: 'shut', stage: 'shut', restricted: -16 * DAY, shut: 0, close: null },
  ],
  [
    'rule 2: overdue for 400 days: still shut, never closed',
    { pastDue: -400 * DAY },
    { state: 'shut', stage: 'shut', close: null },
  ],
  // Rule 2: per-tenant day counts over the policy, grace_until and shut_until over both.
  [
    'rule 2: per-tenant grace_days 20 and shut_days 40',
    { pastDue: -15 * DAY, over: { graceDays: 20, shutDays: 40 } },
    { state: 'past_due', stage: 'past_due', restricted: 5 * DAY, shut: 25 * DAY },
  ],
  [
    'rule 2: per-tenant shut_days below grace_days: shut when restricted',
    { pastDue: -21 * DAY, over: { graceDays: 20, shutDays: 10 } },
    { state: 'shut', stage: 'shut', restricted: -DAY, shut: -DAY },
  ],
  [
    'rule 2: grace_until passed wins over the days',
    { pastDue: -3 * DAY, over: { graceUntil: -DAY } },
    { state: 'restricted', stage: 'restricted', restricted: -DAY, shut: 15 * DAY },
  ],
  [
    'rule 2: grace_until ahead keeps a long overdue payment past_due',
    { pastDue: -40 * DAY, over: { graceUntil: 2 * DAY } },
    { state: 'past_due', stage: 'past_due', restricted: 2 * DAY, shut: 18 * DAY },
  ],
  [
    'rule 2: shut_until ahead keeps it restricted',
    { pastDue: -40 * DAY, over: { shutUntil: 2 * DAY } },
    { state: 'restricted', stage: 'restricted', restricted: -26 * DAY, shut: 2 * DAY },
  ],
  [
    'rule 2: shut_until passed shuts it early',
    { pastDue: -15 * DAY, over: { shutUntil: -1 } },
    { state: 'shut', stage: 'shut', restricted: -DAY, shut: -1 },
  ],
  // The policy: the overrides' policy, else the plan's, else default; tenant days over it.
  [
    "policy: the plan's (A: 5 and 10 days)",
    { plan: POLICY_PLAN, pastDue: -4 * DAY },
    {
      state: 'past_due',
      restricted: DAY,
      shut: 6 * DAY,
      policy: POLICY_A,
      reminders: [1, 2],
      readonly: ['records.read'],
    },
  ],
  [
    "policy: the overrides' (B: 3 and 6 days) wins over the plan's",
    { plan: POLICY_PLAN, pastDue: -4 * DAY, over: { policy: POLICY_B } },
    { state: 'restricted', restricted: -DAY, shut: 2 * DAY, policy: POLICY_B, reminders: [0] },
  ],
  [
    "policy: the overrides' wins over default for a plan without one",
    { pastDue: -4 * DAY, over: { policy: POLICY_B } },
    { state: 'restricted', restricted: -DAY, shut: 2 * DAY, policy: POLICY_B },
  ],
  [
    'policy: an overrides row without a policy follows the plan',
    { plan: POLICY_PLAN, pastDue: -4 * DAY, over: { graceDays: 8 } },
    { state: 'past_due', restricted: 4 * DAY, shut: 6 * DAY, policy: POLICY_A },
  ],
  [
    'policy: per-tenant shut_days over the plan policy',
    { plan: POLICY_PLAN, pastDue: -6 * DAY, over: { shutDays: 20 } },
    { state: 'restricted', restricted: -DAY, shut: 14 * DAY, policy: POLICY_A },
  ],
  // Rule 3: a card-less trial (never a subscription row).
  [
    'rule 3: a card-less trial running: trialing, ok, the offer applies',
    { trialEnds: 2 * DAY, offer: true },
    {
      state: 'trialing',
      stage: 'ok',
      trial: 2 * DAY,
      restricted: 2 * DAY,
      shut: 32 * DAY,
      close: 32 * DAY,
      off: ['domains.custom'],
      limits: OFFER_LIMITS,
    },
  ],
  [
    'rule 3: one second before the trial ends: trialing',
    { trialEnds: 1 },
    { state: 'trialing', stage: 'ok', trial: 1, restricted: 1, close: 30 * DAY + 1 },
  ],
  [
    'rule 3: the trial ended this second: restricted, the offer no longer applies',
    { trialEnds: 0, offer: true },
    {
      state: 'restricted',
      stage: 'restricted',
      trial: 0,
      restricted: 0,
      shut: 30 * DAY,
      close: 30 * DAY,
      off: null,
      limits: null,
    },
  ],
  [
    'rule 3: one second before closing: restricted',
    { trialEnds: -30 * DAY + 1 },
    { state: 'restricted', stage: 'restricted', close: 1 },
  ],
  [
    'rule 3: trial_readonly_days after the end: closed, stage shut',
    { trialEnds: -30 * DAY },
    { state: 'closed', stage: 'shut', trial: -30 * DAY, restricted: -30 * DAY, close: 0, shut: 0 },
  ],
  [
    "rule 3: the plan policy's trial_readonly_days (7)",
    { plan: POLICY_PLAN, trialEnds: -7 * DAY },
    { state: 'closed', stage: 'shut', close: 0, policy: POLICY_A },
  ],
  [
    "rule 3: the plan policy's trial_readonly_days, one second before",
    { plan: POLICY_PLAN, trialEnds: -7 * DAY + 1 },
    { state: 'restricted', stage: 'restricted', close: 1 },
  ],
  [
    'rule 3: shut_until sets when the trial closes',
    { trialEnds: -40 * DAY, over: { shutUntil: 3 * DAY } },
    { state: 'restricted', stage: 'restricted', close: 3 * DAY, shut: 3 * DAY },
  ],
  [
    'rule 2 before rule 3: a failed payment on a trial tenant shuts it, never closes it',
    { trialEnds: -100 * DAY, pastDue: -60 * DAY },
    { state: 'shut', stage: 'shut', close: null, trial: null },
  ],
  // Rule 3 only without any subscription row, whatever its status, except one whose first
  // payment never came (incomplete, incomplete_expired, paused): that trial ended unpaid.
  [
    'trial, then paid (a subscription row), then cancelled on no known day: active, never closed',
    { trialEnds: -40 * DAY, offer: true, subs: [{ status: 'canceled' }] },
    { state: 'active', stage: 'ok', restricted: null, shut: null, ...NO_TRIAL },
  ],
  [
    'trial running with an incomplete checkout: still trialing',
    { trialEnds: 3 * DAY, offer: true, subs: [{ status: 'incomplete' }] },
    { state: 'trialing', stage: 'ok', trial: 3 * DAY, off: ['domains.custom'] },
  ],
  [
    'trial ended with an incomplete checkout: restricted (the trial ended unpaid)',
    { trialEnds: -DAY, subs: [{ status: 'incomplete' }] },
    { state: 'restricted', stage: 'restricted', restricted: -DAY, close: 29 * DAY },
  ],
  [
    'trial ended long ago with an expired checkout: closed, never active',
    { trialEnds: -40 * DAY, subs: [{ status: 'incomplete_expired' }] },
    { state: 'closed', stage: 'shut', close: -10 * DAY },
  ],
  [
    'trial ended long ago with a paused subscription (no first payment): closed',
    { trialEnds: -40 * DAY, subs: [{ status: 'paused' }, { status: 'incomplete' }] },
    { state: 'closed', stage: 'shut', close: -10 * DAY },
  ],
  [
    'trial ended, an expired checkout, then a paid one: active',
    { trialEnds: -40 * DAY, subs: [{ status: 'incomplete_expired' }, { status: 'active' }] },
    { state: 'active', stage: 'ok', ...NO_TRIAL },
  ],
  [
    'trial, then paid and active: active',
    { trialEnds: -3 * DAY, subs: [{ status: 'active' }] },
    { state: 'active', stage: 'ok', ...NO_TRIAL },
  ],
  [
    'trial, then paid, then a failed payment for 400 days: shut, never closed',
    { trialEnds: -500 * DAY, pastDue: -400 * DAY, subs: [{ status: 'past_due' }] },
    { state: 'shut', stage: 'shut', close: null },
  ],
  // Rule 4: a trial with a card (a trialing subscription).
  [
    'rule 4: a trialing subscription with the offer: trialing until its trial end',
    { offer: true, subs: [{ status: 'trialing', trialEnd: 5 * DAY }] },
    {
      state: 'trialing',
      stage: 'ok',
      trial: 5 * DAY,
      restricted: null,
      shut: null,
      close: null,
      off: ['domains.custom'],
      limits: OFFER_LIMITS,
    },
  ],
  [
    'rule 4: a trialing subscription without an offer: no trial rules',
    { subs: [{ status: 'trialing', trialEnd: DAY }] },
    { state: 'trialing', stage: 'ok', trial: DAY, off: null, limits: null },
  ],
  [
    'rule 4: the newest live subscription decides (active after a trialing one)',
    {
      subs: [
        { status: 'trialing', trialEnd: DAY, periodStart: -10 * DAY },
        { status: 'active', periodStart: -DAY },
        { status: 'canceled', periodStart: 0 },
      ],
    },
    { state: 'active', stage: 'ok', trial: null },
  ],
];

describe('platform_api.billing_state and billing_stage (migration 0641, design 3.3)', () => {
  it('names the six states', () => {
    expect(BILLING_STATES).toEqual([
      'trialing',
      'active',
      'past_due',
      'restricted',
      'shut',
      'closed',
    ]);
  });

  it('answers every rule and date to the second; billing_stage equals it in every case', async () => {
    const failures = await rolledBack(async (c) => {
      const out: string[] = [];
      for (const [name, fixture, want] of CASES) {
        const got = await stateOf(c, await tenant(c, fixture));
        const picked = Object.fromEntries(Object.keys(want).map((k) => [k, got[k]]));
        if (!isDeepStrictEqual(picked, want)) {
          out.push(`${name}: got ${JSON.stringify(picked)}, want ${JSON.stringify(want)}`);
        }
        expect(BILLING_STATES).toContain(got.state);
      }
      return out;
    });
    expect(failures).toEqual([]);
  });

  it('a card-less trial that ends: trialing, then restricted, then closed after trial_readonly_days', async () => {
    const seen = await rolledBack(async (c) => {
      const id = await tenant(c, { trialEnds: 3 * DAY, offer: true });
      const out: unknown[] = [];
      // The same tenant as its trial end moves into the past.
      for (const end of [3 * DAY, -DAY, -29 * DAY, -30 * DAY]) {
        await c.query(
          `update platform.tenant_billing set trial_ends_at = now() + make_interval(secs => $2::float8)
            where tenant_id = $1::uuid`,
          [id, end],
        );
        const s = await stateOf(c, id);
        out.push([s.state, s.stage, s.close]);
      }
      return out;
    });
    expect(seen).toEqual([
      ['trialing', 'ok', 33 * DAY],
      ['restricted', 'restricted', 29 * DAY],
      ['restricted', 'restricted', DAY],
      ['closed', 'shut', 0],
    ]);
  });

  it('trial, then paid, then the subscription cancelled: shut from its end (5990) and never closed', async () => {
    const seen = await rolledBack(async (c) => {
      const id = await tenant(c, { trialEnds: 5 * DAY });
      const out: unknown[] = [(await stateOf(c, id)).state];
      // The tenant pays: Stripe's subscription row appears.
      await c.query(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BS', $2, now())`,
        [id, `bs-${id}`],
      );
      const sub = uuid();
      await c.query(
        `insert into auth.subscription (id, plan, reference_id, status) values ($1::uuid, $2, $3::uuid, 'active')`,
        [sub, PLAN, id],
      );
      out.push((await stateOf(c, id)).state);
      // The subscription ends, long after the trial's end and its read-only days.
      await c.query(
        `update auth.subscription set status = 'canceled', ended_at = now() where id = $1::uuid`,
        [sub],
      );
      await c.query(
        `update platform.tenant_billing set trial_ends_at = now() - '90 days'::interval
          where tenant_id = $1::uuid`,
        [id],
      );
      const s = await stateOf(c, id);
      out.push([s.state, s.stage, s.close]);
      return out;
    });
    expect(seen).toEqual(['trialing', 'active', ['shut', 'shut', null]]);
  });

  it('TENANT_NOT_FOUND from both functions for an unknown tenant', async () => {
    for (const fn of ['billing_state', 'billing_stage']) {
      const error = await withConn('client', 'platform', (c) =>
        c.query(`select * from platform_api.${fn}($1::uuid)`, [uuid()]),
      ).then(
        () => null,
        (e: { message?: string }) => e.message,
      );
      expect(error, fn).toBe('TENANT_NOT_FOUND');
    }
    const err = await platformApi()
      .billing_state(uuid())
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlatformApiError);
    expect((err as PlatformApiError).code).toBe('TENANT_NOT_FOUND');
  });

  it('platformApi().billing_state answers camelCase with Date times, as billing_stage does', async () => {
    const { tenantId } = await createTestTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now() - '3 days'::interval)`,
        [tenantId],
      ),
    );
    const state = await platformApi().billing_state(tenantId);
    const stage = await platformApi().billing_stage(tenantId);
    expect(state).toEqual({
      state: 'past_due',
      stage: 'past_due',
      trialEndsAt: null,
      restrictedAt: expect.any(Date),
      shutAt: expect.any(Date),
      closeAt: null,
      policyKey: 'default',
      reminderDays: [0, 3, 7, 12],
      readonlyFeatures: null,
      trialFeaturesOff: null,
      trialLimits: null,
    });
    expect(stage).toEqual({
      stage: state.stage,
      restrictedAt: state.restrictedAt,
      shutAt: state.shutAt,
    });
    expect((state.shutAt as Date).getTime() - (state.restrictedAt as Date).getTime()).toBe(
      16 * DAY * 1000,
    );
  });
});

describe('platform_api.tenant_set_plan (migration 0641)', () => {
  it("sets the tenant's plan; UNKNOWN_PLAN for a missing or null plan; TENANT_NOT_FOUND", async () => {
    const out = await rolledBack(async (c) => {
      const id = await tenant(c, {});
      const call = async (tenantId: string, plan: string | null) => {
        await c.query('savepoint s');
        try {
          await c.query('select platform_api.tenant_set_plan($1::uuid, $2::text)', [
            tenantId,
            plan,
          ]);
          await c.query('release savepoint s');
          return 'ok';
        } catch (e) {
          await c.query('rollback to savepoint s');
          return String((e as { message?: string }).message);
        }
      };
      const planOf = async () =>
        (await c.query('select plan_key from platform.tenants where id = $1::uuid', [id]))[0]
          ?.plan_key;
      const r: unknown[] = [];
      r.push(await call(id, POLICY_PLAN), await planOf());
      // A retired plan still exists: a tenant on it follows it.
      await c.query(`update platform.plans set status = 'retired' where key = $1`, [PLAN]);
      r.push(await call(id, PLAN), await planOf());
      r.push(await call(id, `missing_${RUN}`), await call(id, null), await planOf());
      r.push(await call(uuid(), PLAN));
      // The plan's policy now applies to the tenant.
      r.push(await call(id, POLICY_PLAN), (await stateOf(c, id)).policy);
      return r;
    });
    expect(out).toEqual([
      'ok',
      POLICY_PLAN,
      'ok',
      PLAN,
      'UNKNOWN_PLAN',
      'UNKNOWN_PLAN',
      PLAN,
      'TENANT_NOT_FOUND',
      'ok',
      POLICY_A,
    ]);
  });

  it('through platformApi(): resolves, and the two codes are PlatformApiErrors', async () => {
    const { tenantId } = await createTestTenant();
    const [{ plan_key: plan } = {}] = await withConn('migrator', 'platform', (c) =>
      c.query('select plan_key from platform.tenants where id = $1::uuid', [tenantId]),
    );
    await expect(platformApi().tenant_set_plan(tenantId, String(plan))).resolves.toBeUndefined();
    const code = (p: Promise<unknown>) =>
      p.then(
        () => 'resolved',
        (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
      );
    expect(await code(platformApi().tenant_set_plan(tenantId, `missing_${RUN}`))).toBe(
      'UNKNOWN_PLAN',
    );
    expect(await code(platformApi().tenant_set_plan(uuid(), String(plan)))).toBe(
      'TENANT_NOT_FOUND',
    );
  });
});

describe('platform_api.plans_public (migration 0641)', () => {
  it('answers the active public plans with sorted features and limits, by sort then key', async () => {
    const rows = await rolledBack(async (c) => {
      const keys = ['pub2', 'pub1', 'pub0', 'retired', 'private'].map((k) => `bs_${RUN}_${k}`);
      await c.query(
        `insert into platform.plans (key, name, status, public, sort, description, seat_min, seat_max, limits)
         values ($1, 'Two', 'active', true, 2, '{"en":"Two"}', 1, null, '{"seats":5}'),
                ($2, 'One', 'active', true, 1, '{"en":"One"}', 2, 20, '{}'),
                ($3, 'Zero', 'active', true, 1, '{}', 1, null, '{}'),
                ($4, 'Old', 'retired', true, 0, '{}', 1, null, '{}'),
                ($5, 'Hidden', 'active', false, 0, '{}', 1, null, '{}')`,
        keys,
      );
      await c.query(
        `insert into platform.features (key, description) values ($1, 'bs'), ($2, 'bs')`,
        [`bs_${RUN}.b`, `bs_${RUN}.a`],
      );
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, $2), ($1, $3)`,
        [keys[0], `bs_${RUN}.b`, `bs_${RUN}.a`],
      );
      const all = await c.query('select * from platform_api.plans_public()');
      return all.filter((r) => keys.includes(String(r.key)));
    });
    const k = (s: string) => `bs_${RUN}_${s}`;
    expect(rows).toEqual([
      {
        key: k('pub0'),
        name: 'Zero',
        description: {},
        seat_min: 1,
        seat_max: null,
        sort: 1,
        features: [],
        limits: {},
      },
      {
        key: k('pub1'),
        name: 'One',
        description: { en: 'One' },
        seat_min: 2,
        seat_max: 20,
        sort: 1,
        features: [],
        limits: {},
      },
      {
        key: k('pub2'),
        name: 'Two',
        description: { en: 'Two' },
        seat_min: 1,
        seat_max: null,
        sort: 2,
        features: [`bs_${RUN}.a`, `bs_${RUN}.b`],
        limits: { seats: 5 },
      },
    ]);
  });

  it('through platformApi(): camelCase rows of active public plans', async () => {
    const plans = await platformApi().plans_public();
    for (const p of plans) {
      expect(Object.keys(p).sort()).toEqual(
        ['description', 'features', 'key', 'limits', 'name', 'seatMax', 'seatMin', 'sort'].sort(),
      );
      expect(Array.isArray(p.features)).toBe(true);
    }
    const hidden = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select key from platform.plans where key = any($1::text[])
            and not (status = 'active' and public)`,
        [plans.map((p) => p.key)],
      ),
    );
    expect(hidden).toEqual([]);
  });
});

describe('0641 grants and settings', () => {
  it('every function is security definer with pg_temp last, executable by the two app roles only', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer,
                replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
                has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
                has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
                has_function_privilege('public', p.oid, 'EXECUTE') as public
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api'
            and p.proname in ('billing_state', 'billing_stage', 'tenant_set_plan', 'plans_public')
          order by 1`,
      ),
    );
    const want = (name: string) => ({
      name,
      definer: true,
      config: 'search_path=pg_catalog,platform,pg_temp',
      client: true,
      admin: true,
      public: false,
    });
    expect(rows).toEqual(
      ['billing_stage', 'billing_state', 'plans_public', 'tenant_set_plan'].map(want),
    );
  });
});
