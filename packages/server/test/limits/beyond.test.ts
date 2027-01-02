// AI use billed instead of refused (T06DS02b, autobuild/archive/T06D/steps/T06D-contract.md section 6):
// `ai.tokens_month` no longer refuses a tenant with `ai.overage` = 1, billing state `active` and a
// current subscription that the meter job can report for; any other tenant is refused (enforce) or counted (observe) as before, and
// `limits.status` says which with `billedBeyond`. Each case runs the quota with the tenant state
// the request path reads, and `ai.ask` through the app (a new app per case: the state is cached).
// `ai.converse` and the call of AI intake mapping (`admit` of `intake/ai-map.ts`, which asks the
// quota outside a request's checks) have cases of their own.
// The amounts come from an injected usage reader; the state and the subscription are real rows.
import { contract, contractToJson, publicContract } from '@erp/api-contract';
import type { BillingStateName, UsageItem, UsageNow } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { detectColumns, loadDictionary } from '@erp/intake';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import { ModelUnavailableError, setMockFixtures } from '../../src/adapters/model.ts';
import { billedBeyondOf } from '../../src/billing/index.ts';
import * as store from '../../src/billing/store.ts';
import { intakeAiHooks, proposeWithModel } from '../../src/intake/ai-map.ts';
import {
  checkQuota,
  type QuotaUsageCache,
  quotaRefusal,
  quotaUsageCache,
  setQuotaUsage,
} from '../../src/limits/quota.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { grant } from '../ai/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const gateReads = vi.hoisted(() => vi.fn<(tenantId: string) => Promise<boolean>>());
vi.mock('../../src/billing/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/store.ts')>();
  return { ...real, subscriptionSeats: vi.fn(real.subscriptionSeats) };
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const platformApi: typeof real.platformApi = (...args) => {
    const api = real.platformApi(...args);
    gateReads.mockImplementation((id) => api.meter_subscribed(id));
    return { ...api, meter_subscribed: gateReads };
  };
  return { ...real, platformApi };
});
/** Every read of a subscription: the gate's own, and the seats for the state's `limits.seats`. */
const seatReads = vi.mocked(store.subscriptionSeats);
const readsOf = (): unknown[] =>
  [...gateReads.mock.calls, ...seatReads.mock.calls].map(([id]) => id);
const clearReads = (): void => {
  gateReads.mockClear();
  seatReads.mockClear();
};

const ALLOWANCE = 500;
const KEY = 'ai.tokens_month';
type Limits = Record<string, number>;
type Status = 'active' | 'trialing' | 'past_due' | 'canceled';
interface Row {
  status: Status;
  /** Null or empty: the row has none. */
  customer?: string | null;
  id?: string | null;
  seats?: number | null;
  /** Days since the period began (default 1). */
  began?: number;
}
type Subscription = Status | null | Row[];

interface Case {
  name: string;
  state: BillingStateName;
  subscription: Subscription;
  /** The value of `ai.overage`; undefined: absent. */
  overage: number | undefined;
  /** The start of an overdue payment, in days ago. */
  overdue?: number;
  billed: boolean;
}
const active = { state: 'active', subscription: 'active', overage: 1 } as const;
const PAYING: Case = { name: 'active with a subscription', ...active, billed: true };
/** Rows the meter job would report for, and rows it would pass over, seats or not. */
const paid = { status: 'active' } as const;
const MORE_PAYING: Case[] = [
  { name: 'a subscription without seats', ...active, subscription: [{ ...paid, seats: null }] },
  {
    name: 'an older subscription without a customer',
    ...active,
    subscription: [paid, { ...paid, customer: null, began: 9 }],
  },
].map((c) => ({ ...c, billed: true }));
const UNBILLABLE: Case[] = [
  { name: 'without a customer id', ...active, subscription: [{ ...paid, customer: null }] },
  { name: 'with an empty customer id', ...active, subscription: [{ ...paid, customer: '' }] },
  { name: 'without a Stripe subscription id', ...active, subscription: [{ ...paid, id: null }] },
  { name: 'with an empty Stripe subscription id', ...active, subscription: [{ ...paid, id: '' }] },
  {
    name: 'two current ones, the newest without a customer',
    ...active,
    subscription: [
      { ...paid, began: 9 },
      { ...paid, customer: null },
    ],
  },
].map((c) => ({ ...c, name: `active, ${c.name}`, billed: false }));
const REFUSED: Case[] = [
  ...UNBILLABLE,
  { name: 'active without a subscription', ...active, subscription: null, billed: false },
  { name: 'active with an ended one', ...active, subscription: 'canceled', billed: false },
  {
    name: 'past_due',
    state: 'past_due',
    subscription: 'past_due',
    overage: 1,
    overdue: 1,
    billed: false,
  },
  { name: 'trialing', state: 'trialing', subscription: 'trialing', overage: 1, billed: false },
  {
    name: 'restricted',
    state: 'restricted',
    subscription: 'past_due',
    overage: 1,
    overdue: 20,
    billed: false,
  },
  { name: 'overage 0', ...active, overage: 0, billed: false },
  { name: 'overage 2', ...active, overage: 2, billed: false },
  { name: 'overage absent', ...active, overage: undefined, billed: false },
];

let ws: Workspace;
const usage: UsageItem[] = [];
let kept: QuotaUsageCache;

const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Puts the workspace in the case's state; the limits replace those of its override. */
async function arrange(c: Case, more: Record<string, number | undefined> = {}): Promise<void> {
  const limits: Record<string, number | undefined> = {
    'limits.enforce': 1,
    [KEY]: ALLOWANCE,
    ...more,
  };
  if (c.overage !== undefined) limits['ai.overage'] = c.overage;
  await sql('update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid', [
    ws.tenantId,
    JSON.stringify(limits),
  ]);
  await sql(
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     values ($1::uuid, now() - make_interval(days => $2::int))
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    [ws.tenantId, c.overdue ?? null],
  );
  await sql('delete from auth.subscription where reference_id = $1::uuid', [ws.tenantId]);
  if (c.subscription === null) return;
  const rows = typeof c.subscription === 'string' ? [{ status: c.subscription }] : c.subscription;
  for (const {
    status,
    customer = `cus_${newId()}`,
    id = `sub_${newId()}`,
    seats = 10,
    began = 1,
  } of rows as Row[]) {
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                      stripe_subscription_id, status, seats, period_start, trial_end)
       values ($1::uuid, 'standard', $2::uuid, $3, $4, $5, $6, now() - make_interval(days => $7::int),
               case when $5 = 'trialing' then now() + interval '5 days' end)`,
      [newId(), ws.tenantId, customer, id, status, seats, began],
    );
  }
}

/**
 * Whether `meter_due` lists the workspace once it has used 1,500 tokens and its limits opened a
 * meter row. In a transaction that is rolled back: other files run `meter_open` meanwhile.
 */
async function listed(): Promise<boolean> {
  const own = [ws.tenantId, `${new Date().toISOString().slice(0, 7)}-01`];
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::text::date, 'ai_tokens', 1500)
         on conflict (tenant_id, day, metric) do update set value = excluded.value`,
        own,
      );
      await c.query(
        `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key)
         select o.tenant_id, 'ai_tokens', $2::text::date, a.allowance, 'standard'
           from platform.tenant_overrides o
           cross join lateral platform.meter_allowance(o.limits) a(allowance)
          where o.tenant_id = $1::uuid and a.allowance is not null`,
        own,
      );
      const rows = await c.query('select tenant_id from platform_api.meter_due(1000000)');
      return rows.some((r) => r.tenant_id === ws.tenantId);
    } finally {
      await c.query('rollback');
    }
  });
}

/** The measured use of the workspace from here on. */
function used(tokens: number, others: { records?: number; bytes?: number } = {}): void {
  const day = new Date().toISOString().slice(0, 10);
  const row = (metric: string, value: number): UsageNow => ({
    metric,
    latest: value,
    latestDay: day,
    monthSum: value,
  });
  const rows = [
    row('ai_tokens', tokens),
    row('records', others.records ?? 0),
    row('storage_bytes', others.bytes ?? 0),
  ];
  setQuotaUsage(quotaUsageCache({ read: async (id) => (id === ws.tenantId ? rows : []) }));
}

/** The quota's context as the request path builds it, from the state read now. */
async function context(counters?: UsageCounters) {
  const runtime = await runtimeReader().get(ws.tenantId);
  if (!runtime) throw new Error('no tenant state');
  const { limits, billing } = runtime;
  const tenantId = ws.tenantId;
  clearReads();
  return {
    billing,
    ctx: {
      tenantId,
      limits,
      usage: counters,
      billedBeyond: () => billedBeyondOf({ tenantId, limits, billing }),
    },
  };
}

const newApp = () =>
  testApp({
    usage: async (batch) => {
      usage.push(...batch);
    },
  });
const askWith = (app: ReturnType<typeof newApp>) =>
  app.as(ws.members.admin.session, ws.host).call('ai.ask', {
    messages: [{ role: 'user', content: 'beyond: hello' }],
  });
const counted = (metric: string) => usage.filter((u) => u.metric === metric).length;

beforeAll(async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  ws = await crmWorkspace();
  await grant(ws.tenantId, {
    'ai.chat': true,
    'ai.history': true,
    'files.attachments': true,
    'intake.ai': true,
  });
  kept = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
}, 120_000);
beforeEach(() => {
  setMockFixtures([{ match: 'beyond', steps: [{ text: 'Hello.' }] }]);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  usage.length = 0;
});
afterEach(() => {
  vi.mocked(console.log).mockRestore();
});
afterAll(() => {
  setMockFixtures([]);
  setQuotaUsage(kept);
  vi.unstubAllEnvs();
});

describe('enforce', () => {
  it('a paying tenant passes at and above the allowance, through ai.ask too', async () => {
    await arrange(PAYING);
    const { ctx, billing } = await context();
    expect(billing.state).toBe('active');
    const app = newApp();
    for (const tokens of [ALLOWANCE, ALLOWANCE + 1, ALLOWANCE * 100]) {
      used(tokens);
      await expect(checkQuota(ctx, KEY)).resolves.toBe(undefined);
      const res = await askWith(app);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    expect(counted(`over.${KEY}`)).toBe(0);
  });

  it.each(REFUSED)('$name: refused QUOTA_EXCEEDED at the allowance', async (c) => {
    await arrange(c);
    const { ctx, billing } = await context();
    expect(billing.state).toBe(c.state);
    used(ALLOWANCE);
    const data = { key: KEY, used: ALLOWANCE, limit: ALLOWANCE };
    await expect(checkQuota(ctx, KEY)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
      status: 402,
      data,
    });
    const res = await askWith(newApp());
    if (c.state === 'restricted') {
      // A read-only workspace is refused before the quota is asked.
      expect((res.data as { code: string }).code).toBe('TENANT_READ_ONLY');
    } else {
      expect(res.status).toBe(402);
      expect(res.data).toMatchObject({ code: 'QUOTA_EXCEEDED', data });
    }
  });

  it('a caller that hands in no check is refused as before', async () => {
    await arrange(PAYING);
    const { ctx } = await context();
    used(ALLOWANCE);
    expect(await quotaRefusal({ tenantId: ctx.tenantId, limits: ctx.limits }, KEY)).toEqual({
      key: KEY,
      used: ALLOWANCE,
      limit: ALLOWANCE,
    });
  });

  it('records.count and storage.bytes of a paying tenant with overage are still refused', async () => {
    // Above 5,000 records, where the measured number counts.
    await arrange(PAYING, { 'records.count': 6000, 'storage.bytes': 1000 });
    used(ALLOWANCE, { records: 6000, bytes: 1000 });
    const { ctx } = await context();
    for (const [key, limit] of [
      ['records.count', 6000],
      ['storage.bytes', 1000],
    ] as const) {
      await expect(checkQuota(ctx, key)).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key, used: limit, limit },
      });
    }
    expect(readsOf()).toEqual([]);
    const client = newApp().as(ws.members.admin.session, ws.host);
    const created = await client.call('records.create', { typeId: DEAL, values: {} });
    expect(created.status).toBe(402);
    expect(created.data).toMatchObject({ code: 'QUOTA_EXCEEDED', data: { key: 'records.count' } });
  });
});

describe('who asks the quota of the AI tokens', () => {
  const asking = (json: { procedures: { path: string; meta: unknown }[] }) =>
    json.procedures
      .filter((p) => (p.meta as { quota?: string }).quota === KEY)
      .map((p) => p.path)
      .sort();

  it('no procedure of the public API: its stage hands in no check of the use beyond (api-keys/stage.ts)', () => {
    expect(asking(contractToJson(contract))).toEqual([
      'ai.ask',
      'ai.converse',
      'aiBuilder.propose',
      'assistant.continue',
      'assistant.send',
      'inbox.leads.assessNow',
    ]);
    expect(asking(contractToJson(publicContract(contract)))).toEqual([]);
  });
});

/** Active, but not billed beyond the allowance. */
const NOT_BILLED = REFUSED.filter(
  (c) => c.name === 'overage 0' || c.name === 'active without a subscription',
);

describe('ai.converse', () => {
  const converse = () =>
    newApp()
      .as(ws.members.admin.session, ws.host)
      .call('ai.converse', { conversationId: null, messageId: newId(), text: 'beyond: hello' });

  it('a paying tenant is answered at and above the allowance', async () => {
    await arrange(PAYING);
    for (const tokens of [ALLOWANCE, ALLOWANCE * 100]) {
      used(tokens);
      const res = await converse();
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    expect(counted(`over.${KEY}`)).toBe(0);
  });

  it.each(NOT_BILLED)('$name: refused QUOTA_EXCEEDED at the allowance', async (c) => {
    await arrange(c);
    used(ALLOWANCE);
    const res = await converse();
    expect(res.status).toBe(402);
    expect(res.data).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      data: { key: KEY, used: ALLOWANCE, limit: ALLOWANCE },
    });
  });
});

describe('the call of AI intake mapping', () => {
  const seams = { ...intakeAiHooks };
  afterEach(() => {
    Object.assign(intakeAiHooks, seams);
  });

  /** How often the model is asked for one file, by the real state, quota and daily allowance. */
  async function asks(): Promise<number> {
    const ask = vi.fn<typeof seams.ask>(async () => {
      throw new ModelUnavailableError('route');
    });
    const runtime = runtimeReader();
    Object.assign(intakeAiHooks, { ask, ready: () => true, runtime, writeUsage: async () => {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const table = {
      name: 'Stuff',
      columns: ['q0', 'q1'],
      rows: [0, 1, 2].map((n) => [`q0 ${n}`, `q1 ${n}`]),
    };
    try {
      await proposeWithModel({
        tenantId: ws.tenantId,
        userId: ws.members.admin.userId,
        tables: [{ table, profiles: detectColumns(table) }],
        targets: TARGETS,
        dictionary: loadDictionary(['en']),
        samples: 'examples',
      });
    } finally {
      vi.mocked(console.warn).mockRestore();
    }
    return ask.mock.calls.length;
  }

  it('a paying tenant has its file mapped by the model at and above the allowance', async () => {
    await arrange(PAYING);
    for (const tokens of [ALLOWANCE - 1, ALLOWANCE, ALLOWANCE * 100]) {
      used(tokens);
      expect(await asks(), `${tokens} used`).toBe(1);
    }
  });

  it.each(NOT_BILLED)('$name: the model is not asked at the allowance', async (c) => {
    await arrange(c);
    used(ALLOWANCE - 1);
    expect(await asks()).toBe(1);
    used(ALLOWANCE);
    expect(await asks()).toBe(0);
  });
});

describe('observe', () => {
  it.each([PAYING, ...MORE_PAYING, ...REFUSED])('$name: nothing refused', async (c) => {
    await arrange(c, { 'limits.enforce': 0 });
    used(ALLOWANCE + 5);
    const counters = new UsageCounters();
    const { ctx } = await context(counters);
    await expect(checkQuota(ctx, KEY)).resolves.toBe(undefined);
    const over = counters.items(ws.tenantId, new Date()).filter((i) => i.metric === `over.${KEY}`);
    expect(over.map((i) => i.value)).toEqual(c.billed ? [] : [1]);
    if (c.state === 'restricted') return;
    const res = await askWith(newApp());
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(counted(`over.${KEY}`)).toBe(c.billed ? 0 : 1);
  });
});

describe('the read of the subscription', () => {
  /** How often one `ai.ask` reads it, once the app holds the tenant's state. */
  async function readsOfAsk(): Promise<number> {
    const app = newApp();
    await app.as(ws.members.admin.session, ws.host).call('me.get');
    clearReads();
    await askWith(app);
    return readsOf().length;
  }

  it('happens at the limit only', async () => {
    await arrange(PAYING);
    used(ALLOWANCE - 1);
    expect(await readsOfAsk()).toBe(0);
    used(ALLOWANCE);
    expect(await readsOfAsk()).toBe(1);
    expect(readsOf()).toEqual([ws.tenantId]);
  });

  it.each(REFUSED.filter((c) => c.overage !== 1 || c.state !== 'active'))(
    '$name: never, also above the limit',
    async (c) => {
      await arrange(c);
      used(ALLOWANCE + 1);
      const { ctx } = await context();
      expect(await quotaRefusal(ctx, KEY)).not.toBeNull();
      expect(readsOf()).toEqual([]);
    },
  );

  it('an allowance of 0 allows none: refused with overage too, because the meter would bill nothing', async () => {
    await arrange(PAYING, { [KEY]: 0 });
    used(1);
    const { ctx } = await context();
    expect(await quotaRefusal(ctx, KEY)).toMatchObject({ limit: 0 });
    expect(await ctx.billedBeyond()).toBe(false);
    expect(readsOf()).toEqual([]);
    expect(await listed()).toBe(false);
  });

  it('never without an allowance: nothing is beyond it', async () => {
    await arrange(PAYING, { [KEY]: undefined });
    used(ALLOWANCE);
    const { ctx } = await context();
    expect(await quotaRefusal(ctx, KEY)).toBeNull();
    expect(await ctx.billedBeyond()).toBe(false);
    expect(readsOf()).toEqual([]);
  });
});

describe('the stop is lifted only for a tenant the meter job reports', () => {
  it.each([PAYING, ...MORE_PAYING, ...REFUSED])('$name', async (c) => {
    await arrange(c);
    const { ctx, billing } = await context();
    expect(billing.state).toBe(c.state);
    const gate = await ctx.billedBeyond();
    expect(gate).toBe(c.billed);
    // `past_due`: stopped at the allowance, while what was used before is still reported.
    expect(await listed()).toBe(gate || c.state === 'past_due');
  });
});

describe('limits.status billedBeyond', () => {
  it.each([PAYING, ...MORE_PAYING, ...REFUSED])('$name', async (c) => {
    // Below the allowance: it says what would happen, not what did.
    used(1);
    await arrange(c, { 'records.count': 3, 'storage.bytes': 1000 });
    const res = await newApp().as(ws.members.admin.session, ws.host).call('limits.status');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { items } = res.data as { items: { key: string; billedBeyond: boolean }[] };
    expect(items.map((i) => [i.key, i.billedBeyond])).toEqual([
      ['rate.tenant', false],
      ['rate.user', false],
      ['db.concurrent', false],
      ['records.count', false],
      ['storage.bytes', false],
      [KEY, c.billed],
      ['datasources.calls_month', false],
      ['voice.seconds_month', false],
      ['webhooks.deliveries_month', false],
      ['portal.users', false],
      ['portal.links', false],
    ]);
  });
});
