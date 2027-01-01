// What `shell.module` answers of a locked module (autobuild/steps/TUI01S02.md): the plans with the
// prices of the Stripe stand-in, the price of the plan in force, who may buy and whom to ask; and
// that nothing of the workspace's data is in it. Which modules are locked is locks.test.ts.
import { shellModuleSchema } from '@erp/api-contract';
import { type PublicPlan, platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { stripeClient, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { setPublicPlansForTests } from '../../src/shell/plans.ts';
import type { ShellEntry } from '../../src/shell/registry.ts';
import { linedPlan, retirePlans } from '../billing/price-lines.ts';
import { type StripeMock, testPlan } from '../billing/support.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { COMPANY, crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { entry, freshApp, moduleOf, putInState, shellAnswer } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const extra = vi.hoisted(() => ({ entries: [] as ShellEntry[] }));
vi.mock('../../src/shell/registry.ts', async (importActual) => {
  const actual = await importActual<typeof import('../../src/shell/registry.ts')>();
  return { ...actual, shellEntries: () => [...actual.shellEntries(), ...extra.entries] };
});

const FEATURE = 'calendar.view';
const month = (unitAmount: number) => ({ unitAmount, currency: 'eur', interval: 'month' });

interface Answer {
  reason: string;
  plans: { key: string; name: string; price: unknown }[];
  current: unknown;
  canBuy: boolean;
  payer: { name: string; email: string } | null;
}

let mock: StripeMock;
let ws: Workspace;
let other: Workspace;
const plan = { basic: '', pro: '', big: '' };
let listed: string[] = [];
const myPlans = async (): Promise<PublicPlan[]> =>
  (await platformApi().plans_public()).filter((p) => listed.includes(p.key));
const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const sortOf = (key: string, sort: number) =>
  platformSql('update platform.plans set sort = $2 where key = $1', [key, sort]);

const ask = async (session: { cookie: string }, w = ws): Promise<Answer> => {
  const { status, data } = await moduleOf(session, w.host, 'module');
  expect(status, JSON.stringify(data)).toBe(200);
  return data as Answer;
};

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  // Before the process's client is made, which the procedures use.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  plan.basic = await testPlan({ mock }, 'mdbasic', { features: ['core'], unitAmount: 900 });
  plan.pro = await testPlan({ mock }, 'mdpro', { features: ['core', FEATURE], unitAmount: 2500 });
  plan.big = await testPlan({ mock }, 'mdbig', { features: ['core', FEATURE] });
  await sortOf(plan.pro, 10);
  await sortOf(plan.big, 20);
  [ws, other] = await Promise.all([crmWorkspace(plan.basic), crmWorkspace(plan.basic)]);
}, 180_000);

beforeEach(async () => {
  extra.entries = [
    entry('module', {
      feature: FEATURE,
      right: 'customize',
      icon: 'calendar',
      soldApart: { aboutKey: 'test:module.about' },
    }),
  ];
  listed = Object.values(plan);
  setPublicPlansForTests(myPlans);
  await putInState(ws.tenantId, { planKey: plan.basic, billingUserId: ws.members.admin.userId });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  setPublicPlansForTests(null);
  await retirePlans();
  vi.unstubAllEnvs();
  await removeSupportStaff();
  await mock?.close();
});

describe('shell.module', () => {
  it('answers the module, the plans with it, one of them without a price, and the current price', async () => {
    expect(await ask(ws.members.admin.session)).toEqual({
      key: 'module',
      labelKey: 'test:module',
      aboutKey: 'test:module.about',
      icon: 'calendar',
      reason: 'plan',
      plans: [
        { key: plan.pro, name: `Plan ${plan.pro}`, price: month(2500) },
        { key: plan.big, name: `Plan ${plan.big}`, price: null },
      ],
      current: month(900),
      canBuy: true,
      payer: null,
    });
  });

  it('follows the plans: their order, their names, what they hold, three at most', async () => {
    const { session } = ws.members.admin;
    const more = [
      await testPlan({ mock }, 'mdmorea', { features: ['core', FEATURE], unitAmount: 100 }),
      await testPlan({ mock }, 'mdmoreb', { features: ['core', FEATURE], unitAmount: 200 }),
    ] as const;
    await sortOf(more[0], 5);
    await sortOf(more[1], 15);
    listed = [...listed, ...more];
    expect((await ask(session)).plans.map((p) => p.key)).toEqual([more[0], plan.pro, more[1]]);

    await platformSql(`update platform.plans set name = 'Renamed' where key = $1`, [more[0]]);
    await platformSql(
      'delete from platform.plan_features where plan_key = $1 and feature_key = $2',
      [more[1], FEATURE],
    );
    expect((await ask(session)).plans).toEqual([
      { key: more[0], name: 'Renamed', price: month(100) },
      { key: plan.pro, name: `Plan ${plan.pro}`, price: month(2500) },
      { key: plan.big, name: `Plan ${plan.big}`, price: null },
    ]);
  });

  it('gives no current price for a plan in force that is not public', async () => {
    listed = [plan.pro];
    expect((await ask(ws.members.admin.session)).current).toBeNull();
  });

  it('never names a plan in force that is not public, nor its price, whether it has the module or not', async () => {
    const { session } = ws.members.admin;
    const made = (prefix: string, features: string[]) =>
      testPlan({ mock }, prefix, { features, unitAmount: 7777, public: false });
    const lacks = await made('mdhiddenlacks', ['core']);
    const holds = await made('mdhiddenholds', ['core', FEATURE]);
    listed = [...listed, lacks, holds];
    const told = async (planKey: string, trialOff: string[] | null) => {
      await putInState(ws.tenantId, { planKey, trialOff });
      const answers = [
        await ask(session),
        (await shellAnswer(session, ws.host)).menu.find((e) => e.key === 'module') ?? null,
      ];
      const text = JSON.stringify(answers);
      expect(text).not.toContain(planKey);
      expect(text).not.toContain('7777');
    };
    await told(lacks, null);
    expect((await ask(session)).plans.map((p) => p.key)).toEqual([plan.pro, plan.big]);
    await told(lacks, [FEATURE]);
    await told(holds, [FEATURE]);
    await overrideFeatures(ws.tenantId, { [FEATURE]: false });
    try {
      await told(holds, null);
    } finally {
      await platformSql(
        'update platform.tenant_overrides set features = features - $2 where tenant_id = $1::uuid',
        [ws.tenantId, FEATURE],
      );
    }
  });

  it('for a trial names the plan in force alone, with its price', async () => {
    const billingUserId = ws.members.admin.userId;
    await putInState(ws.tenantId, { planKey: plan.pro, billingUserId, trialOff: [FEATURE] });
    expect(await ask(ws.members.admin.session)).toMatchObject({
      reason: 'trial',
      plans: [{ key: plan.pro, price: month(2500) }],
      current: month(2500),
    });
  });

  it('answers without a price, never an error, while Stripe does not answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unread = await testPlan({ mock }, 'mdunread', {
      features: ['core', FEATURE],
      unitAmount: 700,
    });
    listed = [unread];
    const list = vi.spyOn(stripeClient().prices, 'list').mockImplementation(() => {
      throw new Error('Stripe is away');
    });
    const { session } = ws.members.admin;
    expect((await ask(session)).plans).toEqual([
      { key: unread, name: `Plan ${unread}`, price: null },
    ]);
    expect(warn).toHaveBeenCalledWith('shell.module.price_failed', {
      planKey: unread,
      error: 'Stripe is away',
    });
    list.mockRestore();
    expect((await ask(session)).plans[0]?.price).toEqual(month(700));
  });
});

describe('who may buy and whom to ask', () => {
  it('the billing user buys; another admin asks him; a support session acting as him buys nothing', async () => {
    const { admin, sales } = ws.members;
    extra.entries = extra.entries.map(({ right: _, ...e }) => e);
    expect(await ask(admin.session)).toMatchObject({ canBuy: true, payer: null });
    const payer = { name: expect.any(String), email: admin.email };
    expect(await ask(sales.session)).toMatchObject({ canBuy: false, payer });
    const support = await supportSession(freshApp(), admin.userId, ws);
    expect(await ask(support)).toMatchObject({ canBuy: false, payer });
  });

  it('nobody is named while no billing user is known, or he is no member any more', async () => {
    const { session } = ws.members.admin;
    await putInState(ws.tenantId, { planKey: plan.basic, billingUserId: null });
    expect(await ask(session)).toMatchObject({ canBuy: false, payer: null });
    // A user of another workspace: never named here.
    await putInState(ws.tenantId, {
      planKey: plan.basic,
      billingUserId: other.members.admin.userId,
    });
    expect(await ask(session)).toMatchObject({ canBuy: false, payer: null });
  });

  it('each workspace names its own billing user', async () => {
    await putInState(ws.tenantId, { planKey: plan.basic, billingUserId: ws.members.sales.userId });
    await putInState(other.tenantId, {
      planKey: plan.basic,
      billingUserId: other.members.sales.userId,
    });
    expect((await ask(ws.members.admin.session)).payer?.email).toBe(ws.members.sales.email);
    expect((await ask(other.members.admin.session, other)).payer?.email).toBe(
      other.members.sales.email,
    );
    // A session of one workspace is nobody in the other.
    expect((await moduleOf(ws.members.admin.session, other.host, 'module')).status).toBe(401);
  });
});

describe('the price a company holds (TOF2S08)', () => {
  /** A plan in force that the company of `ws` signed up for at 9.00 and that costs 12.00 now. */
  async function held(features: string[], trialOff: string[] | null) {
    const p = await linedPlan({ mock, stripe: stripeClient() }, 'mdheld', { features });
    const line = await p.sell({ amountMinor: 900 });
    await p.sell({ amountMinor: 1200 });
    listed = [...listed, p.key];
    await platformSql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, price_id)
       select gen_random_uuid(), $2, $3::uuid, t.name, t.subdomain, $4, 1, 'provisioned', t.id, $5::uuid
         from platform.tenants t where t.id = $1::uuid`,
      [ws.tenantId, ws.members.admin.email, ws.members.admin.userId, p.key, line.id],
    );
    await putInState(ws.tenantId, {
      planKey: p.key,
      billingUserId: ws.members.admin.userId,
      trialOff,
    });
    // Everybody is told of the module, whatever they may do.
    extra.entries = extra.entries.map(({ right: _, ...e }) => e);
    return p;
  }

  it('is told to the billing user alone; the other plans have the price of now', async () => {
    const p = await held(['core'], null);
    const buyer = await ask(ws.members.admin.session);
    expect(buyer).toMatchObject({ canBuy: true, current: month(900) });
    const member = await ask(ws.members.sales.session);
    expect(member).toMatchObject({ canBuy: false, current: null });
    for (const { plans } of [buyer, member]) {
      expect(plans.map((offered) => offered.key)).toEqual([plan.pro, plan.big]);
      expect(plans[0]?.price).toEqual(month(2500));
    }
    expect(JSON.stringify(member)).not.toContain(p.key);
  });

  it('a trial, whose plan is offered and in force: its held price for who may buy, for others the one of now', async () => {
    const p = await held(['core', FEATURE], [FEATURE]);
    expect(await ask(ws.members.admin.session)).toMatchObject({
      reason: 'trial',
      plans: [{ key: p.key, price: month(900) }],
      current: month(900),
    });
    expect(await ask(ws.members.sales.session)).toMatchObject({
      plans: [{ key: p.key, price: month(1200) }],
      current: null,
    });
  });

  it('a company that pays: the price on its subscription; none, never the one of now, while Stripe does not say it', async () => {
    const payer = await crmWorkspace(plan.basic);
    const p = await linedPlan({ mock, stripe: stripeClient() }, 'mdpaid', { features: ['core'] });
    const line = await p.sell({ amountMinor: 900 });
    await p.sell({ amountMinor: 1200 });
    listed = [...listed, p.key];
    const { admin } = payer.members;
    await putInState(payer.tenantId, { planKey: p.key, billingUserId: admin.userId });
    const session = await stripeClient().checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: line.stripePriceId as string, quantity: 1 }],
      customer_email: admin.email,
      success_url: `https://${payer.host}/`,
    });
    await mock.pay(session.id);
    const id = mock.state.sessions.get(session.id)?.subscription as string;
    const sub = await stripeClient().subscriptions.retrieve(id);
    await saveSubscription(payer.tenantId, p.key, subscriptionFields(sub));
    expect((await ask(admin.session, payer)).current).toEqual(month(900));

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { errors, subscriptions } = stripeClient();
    vi.spyOn(subscriptions, 'list').mockRejectedValue(
      new errors.StripeConnectionError({ type: 'api_error', message: 'down' }),
    );
    const silent = await ask(admin.session, payer);
    expect(silent).toMatchObject({ canBuy: true, current: null });
    expect(silent.plans[0]?.price).toEqual(month(2500));
  });
});

describe('nothing of the data', () => {
  it('is in the answers: they are the same before and after records were added', async () => {
    const { session } = ws.members.admin;
    const both = async () => ({
      shell: await shellAnswer(session, ws.host),
      module: await ask(session),
    });
    const before = await both();
    expect(before.shell.menu.map((e) => e.locked)).toContain('plan');
    const name = objectOf('field', 'name', COMPANY).id;
    for (const text of ['One', 'Two', 'Three']) {
      const made = await freshApp()
        .as(session, ws.host)
        .call('records.create', { typeId: COMPANY, values: { [name]: text } });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    }
    expect(await both()).toEqual(before);
  });

  it('has a place in the output schema, which is strict on every level', async () => {
    const data = await ask(ws.members.admin.session);
    expect(shellModuleSchema.safeParse(data).success).toBe(true);
    expect(Object.keys(shellModuleSchema.shape).sort()).toEqual(
      'aboutKey canBuy current icon key labelKey payer plans reason'.split(' '),
    );
    const [first] = data.plans;
    for (const more of [
      { ...data, records: 3 },
      { ...data, plans: [{ ...first, records: 3 }] },
      { ...data, plans: [{ ...first, price: { ...month(1), records: 3 } }] },
      { ...data, current: { ...month(1), records: 3 } },
      { ...data, payer: { name: 'A', email: 'a@example.test', records: 3 } },
    ]) {
      expect(shellModuleSchema.safeParse(more).success, JSON.stringify(more)).toBe(false);
    }
  });

  it('answers only the module that was asked for: any other key is "not found" beside a locked one', async () => {
    const { session } = ws.members.admin;
    // Control: the module is locked for this member.
    expect((await ask(session)).reason).toBe('plan');
    // An entry the member has open, a module sold apart that no listed plan holds, and no entry at all.
    for (const key of ['members', 'settings', 'domain', 'no-such-module']) {
      const { status, data } = await moduleOf(session, ws.host, key);
      expect(status, `${key}: ${JSON.stringify(data)}`).toBe(404);
    }
  });

  it('refuses an input with more than the key', async () => {
    const res = await freshApp()
      .as(ws.members.admin.session, ws.host)
      .call('shell.module', { key: 'module', tenantId: other.tenantId });
    expect(res.status).toBe(400);
  });
});
