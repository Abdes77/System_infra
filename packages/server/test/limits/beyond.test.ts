// AI use billed instead of refused (T06DS02b, autobuild/archive/T06D/steps/T06D-contract.md section 6):
// `ai.tokens_month` no longer refuses a tenant with `ai.overage` = 1, billing state `active` and a
// current subscription; any other tenant is refused (enforce) or counted (observe) as before, and
// `limits.status` says which with `billedBeyond`. Each case runs the quota with the tenant state
// the request path reads, and `ai.ask` through the app (a new app per case: the state is cached).
// The amounts come from an injected usage reader; the state and the subscription are real rows.
import type { BillingStateName, UsageItem, UsageNow } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { billedBeyondOf } from '../../src/billing/index.ts';
import * as store from '../../src/billing/store.ts';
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

vi.mock('../../src/billing/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/store.ts')>();
  return { ...real, subscriptionSeats: vi.fn(real.subscriptionSeats) };
});
/** Every read of a subscription, of the tenant state's `limits.seats` too. */
const reads = vi.mocked(store.subscriptionSeats);

const ALLOWANCE = 500;
const KEY = 'ai.tokens_month';
type Limits = Record<string, number>;
type Subscription = 'active' | 'trialing' | 'past_due' | 'canceled' | null;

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
const REFUSED: Case[] = [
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
async function arrange(c: Case, more: Limits = {}): Promise<void> {
  const limits: Limits = { 'limits.enforce': 1, [KEY]: ALLOWANCE, ...more };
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
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                    stripe_subscription_id, status, seats, period_start, trial_end)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, $5, 10, now() - interval '1 day',
             case when $5 = 'trialing' then now() + interval '5 days' end)`,
    [newId(), ws.tenantId, `cus_${newId()}`, `sub_${newId()}`, c.subscription],
  );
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
  reads.mockClear();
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
  await grant(ws.tenantId, { 'ai.chat': true, 'files.attachments': true });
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
    await arrange(PAYING, { 'records.count': 3, 'storage.bytes': 1000 });
    used(ALLOWANCE, { records: 3, bytes: 1000 });
    const { ctx } = await context();
    for (const [key, limit] of [
      ['records.count', 3],
      ['storage.bytes', 1000],
    ] as const) {
      await expect(checkQuota(ctx, key)).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key, used: limit, limit },
      });
    }
    expect(reads).not.toHaveBeenCalled();
    const client = newApp().as(ws.members.admin.session, ws.host);
    const created = await client.call('records.create', { typeId: DEAL, values: {} });
    expect(created.status).toBe(402);
    expect(created.data).toMatchObject({ code: 'QUOTA_EXCEEDED', data: { key: 'records.count' } });
  });
});

describe('observe', () => {
  it.each([PAYING, ...REFUSED])('$name: nothing refused', async (c) => {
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
    reads.mockClear();
    await askWith(app);
    return reads.mock.calls.length;
  }

  it('happens at the limit only', async () => {
    await arrange(PAYING);
    used(ALLOWANCE - 1);
    expect(await readsOfAsk()).toBe(0);
    used(ALLOWANCE);
    expect(await readsOfAsk()).toBe(1);
    expect(reads.mock.calls[0]?.[0]).toBe(ws.tenantId);
  });

  it.each(REFUSED.filter((c) => c.overage !== 1 || c.state !== 'active'))(
    '$name: never, also above the limit',
    async (c) => {
      await arrange(c);
      used(ALLOWANCE + 1);
      const { ctx } = await context();
      expect(await quotaRefusal(ctx, KEY)).not.toBeNull();
      expect(reads).not.toHaveBeenCalled();
    },
  );

  it('never without an allowance: nothing is beyond it', async () => {
    await arrange(PAYING, { [KEY]: 0 });
    used(ALLOWANCE);
    const { ctx } = await context();
    expect(await quotaRefusal(ctx, KEY)).toBeNull();
    expect(await ctx.billedBeyond()).toBe(false);
    expect(reads).not.toHaveBeenCalled();
  });
});

describe('limits.status billedBeyond', () => {
  it.each([PAYING, ...REFUSED])('$name', async (c) => {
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
    ]);
  });
});
