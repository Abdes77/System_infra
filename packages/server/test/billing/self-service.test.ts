// `billing.plans`, `billing.preview` and `billing.change` (T06BS08a; docs/design/part-06.md 2.16,
// 4.3 and 5.3): only with the feature `billing.self_service`, only for the billing user signed in
// by themselves; the refusals in the design's order; the amounts of the preview; an increase
// invoiced at once and a decrease credited on the next invoice; the plan and seats afterwards; the
// audit row; answering in `restricted` and `shut` (lock-exempt), also under a read-only policy that
// leaves the key out.
import { readFileSync } from 'node:fs';
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { PRORATION_WINDOW, prorationDateAllowed } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { withoutIds } from '../without-ids.ts';
import {
  type BillingRig,
  billingRig,
  DOMAIN,
  ensureStandardPlan,
  grantSelfService,
  type PaidTenant,
  paidTenant,
  planKeyOf,
  provisionForTest,
  startSignup,
  subscriptionsOf,
  supportCookie,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400_000;

let rig: BillingRig;
let paid: PaidTenant;
let owner = { cookie: '' };
let member = { cookie: '' };
let memberId = '';
const plans = { big: '', small: '', ranged: '', hidden: '', retired: '', unpriced: '' };

const call = (session: { cookie: string }, procedure: string, input?: unknown) =>
  testApp().as(session, paid.host).call(procedure, input);
const codeOf = (data: unknown): string | undefined =>
  data && typeof data === 'object' ? (data as { code?: string }).code : undefined;
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Rows of the tenant's own tables, read as staff inside the tenant's context. */
const tenantRows = (tenantId: string, sql: string, params: unknown[] = []) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });

/** The stand-in's subscription of the tenant, as Stripe holds it now. */
const stripeSub = () => rig.stripe.subscriptions.retrieve(paid.subscriptionId);
/** Changes the stand-in received: every `customer.subscription.updated` it sent. */
const updatesSent = () =>
  (rig.mock.state.events as { type: string }[]).filter(
    (e) => e.type === 'customer.subscription.updated',
  ).length;

async function setOverdue(tenantId: string, daysBack: number | null): Promise<void> {
  await platformSql(
    `update platform.tenant_billing set past_due_since = $2, updated_at = now()
      where tenant_id = $1::uuid`,
    [tenantId, daysBack === null ? null : new Date(Date.now() - daysBack * DAY)],
  );
}

beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by the procedures) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  // The stand-in's `standard` price is 1500 EUR per seat and month.
  plans.big = await testPlan(rig, 'ssbig', { unitAmount: 3000 });
  plans.small = await testPlan(rig, 'sssmall', { unitAmount: 1000 });
  plans.ranged = await testPlan(rig, 'ssrange', { unitAmount: 1000, seatMin: 3, seatMax: 4 });
  plans.hidden = await testPlan(rig, 'sshidden', { unitAmount: 1000, public: false });
  plans.retired = await testPlan(rig, 'ssretired', { unitAmount: 1000, status: 'retired' });
  plans.unpriced = await testPlan(rig, 'ssnoprice');
  paid = await paidTenant(rig, 2);
  const other = `${unique('member')}@example.test`;
  memberId = await findOrCreateUser(other);
  await addOrganizationMember(paid.tenantId, memberId);
  owner = await signInAs(paid.ownerEmail, paid.host);
  member = await signInAs(other, paid.host);
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('the feature and the guard', () => {
  it('answers NOT_FOUND while billing.self_service is off', async () => {
    for (const [procedure, input] of [
      ['billing.plans', undefined],
      ['billing.preview', { planKey: plans.big, seats: 2 }],
      ['billing.change', { planKey: plans.big, seats: 2, prorationDate: 1 }],
    ] as const) {
      const res = await call(owner, procedure, input);
      expect(res.status, procedure).toBe(404);
      expect(codeOf(res.data), procedure).toBe('NOT_FOUND');
    }
    await grantSelfService(paid.tenantId);
    expect((await call(owner, 'billing.plans')).status).toBe(200);
  });

  it('refuses a member, an admin who is not the billing user and a support session; Stripe gets nothing', async () => {
    const input = { planKey: plans.big, seats: 2 };
    const sent = updatesSent();
    const support = await supportCookie(paid.ownerId, paid.tenantId);
    const tryAll = async (session: { cookie: string }, who: string) => {
      for (const [procedure, body] of [
        ['billing.plans', undefined],
        ['billing.preview', input],
        ['billing.change', { ...input, prorationDate: Math.floor(Date.now() / 1000) }],
      ] as const) {
        const res = await call(session, procedure, body);
        expect(res.status, `${who} ${procedure}`).toBe(403);
        expect(codeOf(res.data), `${who} ${procedure}`).toBe('FORBIDDEN');
      }
    };
    await tryAll(member, 'member');
    await tryAll(support, 'support session of the billing user');
    // The owner (the organization's owner, every grant) once someone else pays.
    await platformSql(
      'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
      [paid.tenantId, memberId],
    );
    try {
      await tryAll(owner, 'admin who is not the billing user');
      expect((await call(member, 'billing.plans')).status).toBe(200);
    } finally {
      await platformSql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [paid.tenantId, paid.ownerId],
      );
    }
    expect(updatesSent()).toBe(sent);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
  });
});

describe('billing.plans', () => {
  it('gives the current plan, seats and state, and the public active plans with their prices', async () => {
    const res = await call(owner, 'billing.plans');
    expect(res.status).toBe(200);
    const data = res.data as {
      current: unknown;
      plans: { key: string; price: unknown; seatMin: number; seatMax: number | null }[];
    };
    expect(data.current).toEqual({ planKey: 'standard', seats: 2, state: 'active' });
    const byKey = new Map(data.plans.map((p) => [p.key, p]));
    expect(byKey.get(plans.big)).toEqual({
      key: plans.big,
      name: `Plan ${plans.big}`,
      description: { en: `The plan ${plans.big}` },
      price: { unitAmount: 3000, currency: 'eur', interval: 'month', tax: 'unspecified' },
      seatMin: 1,
      seatMax: null,
      features: ['builder', 'core'],
    });
    expect(byKey.get(plans.ranged)).toMatchObject({ seatMin: 3, seatMax: 4 });
    expect(byKey.get(plans.unpriced)?.price).toBeNull();
    expect(byKey.has(plans.hidden)).toBe(false);
    expect(byKey.has(plans.retired)).toBe(false);
  });

  it('never names a staff-only key of a plan', async () => {
    const key = await testPlan(rig, 'ssstaff', {
      unitAmount: 1000,
      features: ['core', 'lifecycle.auto_delete'],
    });
    const res = await call(owner, 'billing.plans');
    // No plan of the shared test database keeps the key.
    await platformSql(
      `delete from platform.plan_features where feature_key = 'lifecycle.auto_delete' and plan_key = $1`,
      [key],
    );
    const { plans: list } = res.data as { plans: { key: string; features: string[] }[] };
    expect(list.find((p) => p.key === key)?.features).toEqual(['core']);
    expect(JSON.stringify(res.data)).not.toContain('lifecycle.');
  });

  it('still answers when the old staff API stored a description as a JSON string, filled or empty, and is sound after migration 5984', async () => {
    const filled = await testPlan(rig, 'ssoldtext', { unitAmount: 1000 });
    const empty = await testPlan(rig, 'ssoldnone', { unitAmount: 1000 });
    const keys = [filled, empty];
    const descriptions = [{ en: 'Saved by the old code' }, {}];
    const kinds = async () => {
      const rows = await platformSql(
        'select key, jsonb_typeof(description) as kind from platform.plans where key = any($1)',
        [keys],
      );
      return keys.map((key) => rows.find((row) => row.key === key)?.kind);
    };
    // The answer goes through the real output schema, which takes a map only: a string in one
    // public plan fails the whole list, for every workspace with `billing.self_service`.
    const listed = async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const res = await call(owner, 'billing.plans');
        const said = log.mock.calls.flat().map(String);
        const given = (res.data as { plans?: { key: string; description: unknown }[] }).plans;
        return {
          status: res.status,
          descriptions: keys.map((key) => given?.find((plan) => plan.key === key)?.description),
          faults: keys.map(
            (key) =>
              said.filter((line) => line.includes('platform.not_a_map') && line.includes(key))
                .length,
          ),
        };
      } finally {
        log.mockRestore();
      }
    };
    try {
      // What `plans.save` stored before the one JSON encoding (packages/db/src/json-types.ts).
      for (const [at, key] of keys.entries()) {
        await authDb('admin').query(
          `insert into platform.plans (key, name, description) values ($1, $1, to_jsonb($2::text))
           on conflict (key) do update set description = excluded.description`,
          [key, JSON.stringify(descriptions[at])],
        );
      }
      expect(await kinds()).toEqual(['string', 'string']);
      expect(await listed()).toEqual({ status: 200, descriptions, faults: [1, 1] });
      // The migration's statement for the plans, on these rows only: other files use the table too.
      const statement = readFileSync(
        new URL('../../../db/migrations/platform/5984_trial_limits_repair.sql', import.meta.url),
        'utf8',
      )
        .replace(/^--.*$/gm, '')
        .split(';')
        .find((text) => text.includes('update platform.plans'));
      await platformSql(`${statement} and key = any($1)`, [keys]);
      expect(await kinds()).toEqual(['object', 'object']);
      expect(await listed()).toEqual({ status: 200, descriptions, faults: [0, 0] });
    } finally {
      // A string left behind by a failure would be a public plan every other file reads.
      await platformSql(`update platform.plans set description = '{}' where key = any($1)`, [keys]);
    }
  });

  it('answers while a plan holds its description as servers before the one JSON encoding stored it', async () => {
    // packages/db/src/json-types.ts: the document as a JSON string, until the rows are repaired.
    const old = await testPlan(rig, 'ssold', { unitAmount: 1000 });
    const words = { en: 'Saved before', nl: 'Eerder bewaard' };
    await platformSql('update platform.plans set description = to_jsonb($2::text) where key = $1', [
      old,
      JSON.stringify(words),
    ]);
    try {
      const res = await call(owner, 'billing.plans');
      expect(res.status).toBe(200);
      const { plans: list } = res.data as { plans: { key: string; description: unknown }[] };
      expect(list.find((p) => p.key === old)?.description).toEqual(words);
    } finally {
      // The plan is public and the test database is shared: code before the repair would answer
      // 500 to every workspace while the text stands.
      await platformSql(
        `update platform.plans set description = (description #>> '{}')::jsonb
          where key = $1 and jsonb_typeof(description) = 'string'`,
        [old],
      );
    }
  });
});

describe('the refusals of preview and change, in order', () => {
  const both = async (input: { planKey: string; seats: number }) => {
    const preview = await call(owner, 'billing.preview', input);
    const change = await call(owner, 'billing.change', {
      ...input,
      prorationDate: Math.floor(Date.now() / 1000),
    });
    return [preview, change];
  };

  it('a tenant without a current subscription: VALIDATION no_subscription, before the plan', async () => {
    // Paid outside Stripe (as staff mark one): a tenant with no subscription.
    const signup = await startSignup(1);
    await platformApi().signup_mark_paid(signup.id);
    const tenantId = await provisionForTest(signup.id, rig.auth);
    await grantSelfService(tenantId);
    const host = `${signup.subdomain}.${DOMAIN}`;
    const session = await signInAs(signup.email, host);
    const client = testApp().as(session, host);
    // A hidden plan and seats below the member: the missing subscription answers first.
    const preview = await client.call('billing.preview', { planKey: plans.hidden, seats: 1 });
    const change = await client.call('billing.change', {
      planKey: plans.hidden,
      seats: 1,
      prorationDate: Math.floor(Date.now() / 1000),
    });
    for (const res of [preview, change]) {
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'subscription', code: 'no_subscription' }]);
    }
    const listed = await client.call('billing.plans');
    expect((listed.data as { current: unknown }).current).toMatchObject({ seats: null });
  });

  it('a plan that is not public, retired or unknown: VALIDATION plan_not_available, before the seats', async () => {
    for (const planKey of [plans.hidden, plans.retired, 'no-such-plan']) {
      for (const res of await both({ planKey, seats: 1 })) {
        expect(res.status, planKey).toBe(422);
        expect(issuesOf(res.data), planKey).toEqual([
          { path: 'planKey', code: 'plan_not_available' },
        ]);
      }
    }
  });

  it("seats outside the plan's bounds: VALIDATION seats_out_of_range, before the members in use", async () => {
    // 1 is below the plan's minimum and below the 2 members: the bounds answer first.
    for (const seats of [1, 5]) {
      for (const res of await both({ planKey: plans.ranged, seats })) {
        expect(res.status, String(seats)).toBe(422);
        expect(issuesOf(res.data)).toEqual([{ path: 'seats', code: 'seats_out_of_range' }]);
      }
    }
  });

  it('seats below the members in use: SEAT_LIMIT', async () => {
    for (const res of await both({ planKey: plans.small, seats: 1 })) {
      expect(res.status).toBe(402);
      expect(res.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: 2, limit: 1 } });
    }
  });

  it('a plan without a Stripe price: VALIDATION no_price', async () => {
    for (const res of await both({ planKey: plans.unpriced, seats: 2 })) {
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'planKey', code: 'no_price' }]);
    }
  });

  it('a forged body naming a subscription, or a customer, is refused by the input schema', async () => {
    const sent = updatesSent();
    for (const extra of [
      { subscriptionId: paid.subscriptionId },
      { subscription: 'sub_other' },
      { customerId: 'cus_other' },
      { tenantId: newId() },
    ]) {
      const res = await call(owner, 'billing.change', {
        planKey: plans.big,
        seats: 2,
        prorationDate: Math.floor(Date.now() / 1000),
        ...extra,
      });
      // oRPC's answer to an input its schema refuses.
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect(updatesSent()).toBe(sent);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
  });
});

describe('preview and change', () => {
  it('previews an increase due now and a decrease credited on the next invoice, changing nothing', async () => {
    const sub = await stripeSub();
    const item = sub.items.data[0];
    const end = new Date((item?.current_period_end ?? 0) * 1000).toISOString();
    const up = await call(owner, 'billing.preview', { planKey: plans.big, seats: 2 });
    expect(up.status).toBe(200);
    const upData = up.data as {
      dueNow: { amount: number; currency: string };
      next: { amount: number; currency: string; at: string };
      prorationDate: number;
    };
    // Almost a whole period left: 2 seats × (3000 − 1500), prorated to the second.
    expect(upData.dueNow.currency).toBe('eur');
    expect(upData.dueNow.amount).toBeGreaterThan(2900);
    expect(upData.dueNow.amount).toBeLessThanOrEqual(3000);
    expect(upData.next).toEqual({ amount: 6000, currency: 'eur', at: end });
    expect(Math.abs(upData.prorationDate - Date.now() / 1000)).toBeLessThan(60);

    const down = await call(owner, 'billing.preview', { planKey: plans.small, seats: 2 });
    const downData = down.data as typeof upData;
    expect(downData.dueNow).toEqual({ amount: 0, currency: 'eur' });
    // The regular 2000, less the credit of nearly 1000.
    expect(downData.next.amount).toBeGreaterThanOrEqual(1000);
    expect(downData.next.amount).toBeLessThan(1100);
    expect((await stripeSub()).items.data[0]?.price.lookup_key).toBe('standard');
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
  });

  it('an increase is invoiced at once: the plan, the seats and the audit row follow', async () => {
    const preview = (await call(owner, 'billing.preview', { planKey: plans.big, seats: 3 }))
      .data as { dueNow: { amount: number }; prorationDate: number };
    const invoices = rig.mock.state.invoices.size;
    const res = await call(owner, 'billing.change', {
      planKey: plans.big,
      seats: 3,
      prorationDate: preview.prorationDate,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ planKey: plans.big, seats: 3 });
    // One invoice at once, of the amount the preview showed.
    expect(rig.mock.state.invoices.size).toBe(invoices + 1);
    const sub = await stripeSub();
    const invoice = rig.mock.state.invoices.get(sub.latest_invoice as string);
    expect(invoice).toMatchObject({
      billing_reason: 'subscription_update',
      status: 'paid',
      amount_due: preview.dueNow.amount,
    });
    expect(sub.items.data[0]).toMatchObject({ quantity: 3, price: { lookup_key: plans.big } });
    expect(await planKeyOf(paid.tenantId)).toBe(plans.big);
    expect((await subscriptionsOf(paid.tenantId)).map((r) => r.seats)).toEqual([3]);
    const status = await call(owner, 'billing.status');
    expect(status.data).toMatchObject({ plan: { key: plans.big }, seats: { limit: 3 } });

    const audits = await tenantRows(
      paid.tenantId,
      `select actor_user_id::text, actor_staff_id, object_kind, object_id::text, detail
         from tenant.audit_log where action = 'billing.change' order by at, id`,
    );
    expect(audits).toEqual([
      {
        actor_user_id: paid.ownerId,
        actor_staff_id: null,
        object_kind: 'tenant',
        object_id: paid.tenantId,
        detail: {
          before: { planKey: 'standard', seats: 2 },
          after: { planKey: plans.big, seats: 3 },
          proration: 'always_invoice',
          subscriptionId: paid.subscriptionId,
        },
      },
    ]);
    const text = withoutIds(JSON.stringify(audits));
    expect(text).not.toMatch(/card|pm_|4242/);
  });

  it('a decrease is credited on the next invoice: no invoice now', async () => {
    const invoices = rig.mock.state.invoices.size;
    const res = await call(owner, 'billing.change', {
      planKey: plans.small,
      seats: 2,
      prorationDate: Math.floor(Date.now() / 1000),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(rig.mock.state.invoices.size).toBe(invoices);
    const pending = rig.mock.state.pending.get(paid.subscriptionId) as { amount: number }[];
    expect(pending.reduce((sum, line) => sum + line.amount, 0)).toBeLessThan(0);
    expect(await planKeyOf(paid.tenantId)).toBe(plans.small);
    expect((await subscriptionsOf(paid.tenantId)).map((r) => r.seats)).toEqual([2]);
    const [audit] = await tenantRows(
      paid.tenantId,
      `select detail from tenant.audit_log where action = 'billing.change' order by at desc, id desc limit 1`,
    );
    expect(audit?.detail).toMatchObject({
      before: { planKey: plans.big, seats: 3 },
      after: { planKey: plans.small, seats: 2 },
      proration: 'create_prorations',
    });
  });

  it('refuses a proration date Stripe refuses, changing nothing', async () => {
    const res = await call(owner, 'billing.change', {
      planKey: plans.big,
      seats: 2,
      prorationDate: Math.floor(Date.now() / 1000) - 400 * 86_400,
    });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'prorationDate', code: 'invalid_proration_date' }]);
    expect(await planKeyOf(paid.tenantId)).toBe(plans.small);
  });

  it('refuses a proration date inside the period but far from now (an increase made cheap), sending nothing', async () => {
    const sub = await stripeSub();
    const end = sub.items.data[0]?.current_period_end ?? 0;
    const sent = updatesSent();
    const invoices = rig.mock.state.invoices.size;
    // A second Stripe takes (it lies in the current period), near its end: almost nothing to pay.
    const res = await call(owner, 'billing.change', {
      planKey: plans.big,
      seats: 2,
      prorationDate: end - 60,
    });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'prorationDate', code: 'invalid_proration_date' }]);
    expect(updatesSent()).toBe(sent);
    expect(rig.mock.state.invoices.size).toBe(invoices);
    expect((await stripeSub()).items.data[0]?.price.lookup_key).toBe(plans.small);
    expect(await planKeyOf(paid.tenantId)).toBe(plans.small);
  });

  it('takes a proration date from an hour back to five minutes ahead', () => {
    const now = 1_800_000_000;
    expect(PRORATION_WINDOW).toEqual({ pastSeconds: 3600, futureSeconds: 300 });
    expect(prorationDateAllowed(now, now)).toBe(true);
    expect(prorationDateAllowed(now - 3600, now)).toBe(true);
    expect(prorationDateAllowed(now - 3601, now)).toBe(false);
    expect(prorationDateAllowed(now + 300, now)).toBe(true);
    expect(prorationDateAllowed(now + 301, now)).toBe(false);
  });
});

describe('a read-only or shut workspace (lock-exempt)', () => {
  const policy = `ss-ro-${newId().slice(-12)}`;

  afterAll(async () => {
    await setOverdue(paid.tenantId, null);
    await platformSql(
      'update platform.tenant_overrides set billing_policy = null where tenant_id = $1::uuid',
      [paid.tenantId],
    );
    await platformSql('delete from platform.billing_policy where key = $1', [policy]);
  });

  it('answers plans, preview and change in restricted and shut', async () => {
    for (const [stage, daysBack, seats] of [
      ['restricted', 15, 3],
      ['shut', 31, 2],
    ] as const) {
      await setOverdue(paid.tenantId, daysBack);
      const plansRes = await call(owner, 'billing.plans');
      expect(plansRes.status, stage).toBe(200);
      expect((plansRes.data as { current: { state: string } }).current.state).toBe(stage);
      expect((await call(owner, 'billing.preview', { planKey: plans.small, seats })).status).toBe(
        200,
      );
      const change = await call(owner, 'billing.change', {
        planKey: plans.small,
        seats,
        prorationDate: Math.floor(Date.now() / 1000),
      });
      expect(change.status, `${stage} ${JSON.stringify(change.data)}`).toBe(200);
      expect(change.data).toEqual({ planKey: plans.small, seats });
      // A member still cannot, whatever the stage.
      expect((await call(member, 'billing.plans')).status).toBe(403);
    }
  });

  it('keeps billing.self_service under a policy whose readonly_features leave it out', async () => {
    await platformSql(
      `insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)`,
      [policy, ['core']],
    );
    await platformSql(
      'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
      [paid.tenantId, policy],
    );
    await setOverdue(paid.tenantId, 15);
    const me = await call(owner, 'me.get');
    expect(me.data).toMatchObject({ stage: 'restricted' });
    const { features } = me.data as { features: string[] };
    expect(features).toContain('billing.self_service');
    expect(features).not.toContain('builder');
    expect((await call(owner, 'billing.plans')).status).toBe(200);
    expect((await call(owner, 'billing.preview', { planKey: plans.small, seats: 2 })).status).toBe(
      200,
    );
  });
});
