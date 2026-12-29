// The billing-state matrix (docs/design/part-06.md 4.3 and 5.3, Q6.32): the six billing states of
// `platform_api.billing_state` × one procedure of each class (`read`, `change`, `spend`,
// `lockExempt`) × the billing user, an admin and a member, through `testApp()`. The answer is
// written from the rule: `trialing`, `active` and `past_due` allow all; `restricted` refuses
// `change` and `spend` (TENANT_READ_ONLY); `shut` refuses all but `lockExempt` (TENANT_LOCKED);
// `closed` is not found. Then what a state does to features and limits: a trial loses its offer's
// features (`domains.custom`) and takes its limits; a read-only policy keeps only its features and
// those of the lock-exempt procedures. States are set as the migrator, as matrix.test.ts does.
// Every tenant procedure of track T06B (`billing.status`, `plans`, `preview`, `change`,
// `checkout`, all lock-exempt) is called in each state by the three people too (T06BS11): the
// billing user reaches each in every state but `closed`, the admin and the member never do.
import { contract, contractToJson, type ProcedureMeta } from '@erp/api-contract';
import { BILLING_STATES, type BillingStateName, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { runtimeReaderWith } from '../../src/middleware/runtime.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { portalRuntimeReader } from '../../src/portal/app.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { portalApp, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { type StripeMock, testPlan } from '../billing/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400_000;
const CLASSES = ['read', 'change', 'spend', 'lockExempt'] as const;
type Class = (typeof CLASSES)[number];
const WHO = ['billing user', 'admin', 'member'] as const;
type Who = (typeof WHO)[number];
const GATE_CODES = ['TENANT_LOCKED', 'TENANT_READ_ONLY', 'NOT_FOUND'];

/** The limits of the trial offer of this file; `seats` shows in `billing.status`. */
const OFFER_LIMITS = { 'email.external': 0, 'ai.tokens_month': 200_000, 'rate.key': 60, seats: 3 };

const all = contractToJson(contract).procedures.map((p) => ({
  name: p.path,
  meta: p.meta as unknown as ProcedureMeta,
}));
/** The features of the lock-exempt procedures, computed here from the contract's metas. */
const EXEMPT = new Set(all.filter((p) => p.meta.lockExempt).map((p) => p.meta.feature));

/** What the state must answer, written from the rule (design 5.3), not from the code under test. */
function expected(state: BillingStateName, cls: Class): string | null {
  if (state === 'closed') return 'NOT_FOUND';
  if (cls === 'lockExempt') return null;
  if (state === 'shut') return 'TENANT_LOCKED';
  if (state === 'restricted' && cls !== 'read') return 'TENANT_READ_ONLY';
  return null;
}

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const codeOf = (data: unknown): string | undefined =>
  data && typeof data === 'object' ? (data as { code?: string }).code : undefined;

let ws: Workspace;
let offerId = '';
let baseFeatures: string[] = [];
let pick: Record<Class, string>;
let sessions: Record<Who, TestSession>;
let mock: StripeMock;
/** A public plan with a price at the stand-in: what `billing.checkout` may buy. */
let openPlan = '';

/** The tenant procedures of track T06B, each with an input (`openPlan` read when called). */
const TRACK: [string, () => unknown][] = [
  ['billing.status', () => undefined],
  ['billing.plans', () => undefined],
  ['billing.preview', () => ({ planKey: openPlan, seats: 20 })],
  ['billing.change', () => ({ planKey: openPlan, seats: 20, prorationDate: 1_700_000_000 })],
  ['billing.checkout', () => ({ planKey: openPlan, seats: 20 })],
];

/**
 * What a procedure of the track answers the person outside `closed`, written from the rules (all
 * are lock-exempt; design 4.3): `status` to all; the others only to the billing user, who has no
 * subscription here (`preview` and `change`: `no_subscription`) and may pay through Checkout.
 */
function trackAnswer(name: string, who: Who): { status: number; code?: string } {
  if (name === 'billing.status') return { status: 200 };
  if (who !== 'billing user') return { status: 403, code: 'FORBIDDEN' };
  if (name === 'billing.preview' || name === 'billing.change') {
    return { status: 422, code: 'VALIDATION' };
  }
  return { status: 200 };
}

interface Billing {
  pastDueSince?: Date | null;
  trialEndsAt?: Date | null;
  offer?: boolean;
}
async function setBilling(b: Billing): Promise<void> {
  await platformSql(
    `update platform.tenant_billing
        set past_due_since = $2, trial_ends_at = $3, trial_offer_id = $4, updated_at = now()
      where tenant_id = $1::uuid`,
    [ws.tenantId, b.pastDueSince ?? null, b.trialEndsAt ?? null, b.offer ? offerId : null],
  );
}

const ago = (days: number) => new Date(Date.now() - days * DAY);
/** The trial end of the `trialing` state; a whole second, as the database keeps it. */
const trialEnd = new Date(Math.floor((Date.now() + 10 * DAY) / 1000) * 1000);

/** How each state is made: an overdue payment's start, or a card-less trial with the offer. */
const MAKE: Record<BillingStateName, Billing> = {
  trialing: { trialEndsAt: trialEnd, offer: true },
  active: {},
  past_due: { pastDueSince: ago(1) },
  restricted: { pastDueSince: ago(15) },
  shut: { pastDueSince: ago(31) },
  // A card-less trial that ended 40 days ago, unpaid: closed after the 30 read-only days.
  closed: { trialEndsAt: ago(40), offer: true },
};

async function setState(state: BillingStateName): Promise<void> {
  await setBilling(MAKE[state]);
  expect((await platformApi().billing_state(ws.tenantId)).state).toBe(state);
}

async function setPolicy(key: string | null): Promise<void> {
  await platformSql(
    'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
    [ws.tenantId, key],
  );
}

/** The first procedure (by path) of a class the tenant has, without a grant when there is one. */
function procedureOf(effect: 'read' | 'change' | 'spend', features: string[]): string {
  const candidates = all.filter(
    (p) =>
      p.meta.scope === 'tenant' &&
      !p.meta.lockExempt &&
      p.meta.effect === effect &&
      features.includes(p.meta.feature),
  );
  const found = candidates.find((p) => p.meta.grant === undefined) ?? candidates[0];
  if (!found) throw new Error(`no ${effect} procedure for the test tenant`);
  return found.name;
}

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  openPlan = await testPlan({ mock }, 'stopen', { unitAmount: 1000 });
  ws = await crmWorkspace();
  // `ai.chat` (the only `spend` procedure) and `domains.custom` (what a trial loses) are off in
  // the test plan: an override switches them on, as matrix.test.ts does for every feature;
  // `billing.self_service` too, for the track's procedures.
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set features = $2::jsonb`,
    [
      ws.tenantId,
      JSON.stringify({ 'ai.chat': true, 'domains.custom': true, 'billing.self_service': true }),
    ],
  );
  const billingUser = ws.members.sales;
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, billing_user_id, updated_at)
     values ($1::uuid, $2::uuid, now())
     on conflict (tenant_id) do update set billing_user_id = $2::uuid, updated_at = now()`,
    [ws.tenantId, billingUser.userId],
  );
  offerId = newId();
  await platformSql(
    `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits,
       created_by)
     values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::jsonb, $4::uuid)`,
    [offerId, `t06bs03-${offerId.slice(-12)}`, JSON.stringify(OFFER_LIMITS), newId()],
  );
  baseFeatures = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
  pick = {
    read: procedureOf('read', baseFeatures),
    change: procedureOf('change', baseFeatures),
    spend: procedureOf('spend', baseFeatures),
    lockExempt: 'billing.status',
  };
  sessions = {
    'billing user': billingUser.session,
    admin: ws.members.admin.session,
    member: ws.members.viewer.session,
  };
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await mock?.close();
  if (!ws) return;
  await platformSql(
    `update platform.tenants set status = 'active', closed_at = null where id = $1`,
    [ws.tenantId],
  );
  await setBilling({});
});

describe('the representative procedures', () => {
  it('are of their class, on for the tenant, and billing.status is lock-exempt', () => {
    const metaOf = (name: string) => all.find((p) => p.name === name)?.meta;
    for (const cls of ['read', 'change', 'spend'] as const) {
      expect(metaOf(pick[cls])?.effect, pick[cls]).toBe(cls);
      expect(metaOf(pick[cls])?.lockExempt, pick[cls]).toBeFalsy();
      expect(baseFeatures, pick[cls]).toContain(metaOf(pick[cls])?.feature);
    }
    expect(metaOf('billing.status')?.lockExempt).toBe(true);
    expect(baseFeatures).toContain('domains.custom');
  });
});

const checked = new Set<string>();

for (const state of BILLING_STATES) {
  describe(`state ${state}`, () => {
    let app: TestApp;
    beforeAll(async () => {
      await setPolicy(null);
      await setState(state);
      app = testApp();
    });

    for (const cls of CLASSES) {
      for (const who of WHO) {
        const want = expected(state, cls);
        it(`${cls} as the ${who}: ${want ?? 'allowed'}`, async () => {
          const res = await app.as(sessions[who], ws.host).call(pick[cls]);
          const got = codeOf(res.data);
          if (want) {
            expect(res.status, `${pick[cls]} ${got}`).toBe(want === 'NOT_FOUND' ? 404 : 402);
            expect(got).toBe(want);
          } else {
            expect(GATE_CODES, `${pick[cls]} answered ${res.status} ${got}`).not.toContain(got);
            expect(res.status, pick[cls]).toBeLessThan(500);
          }
          checked.add(`${state}:${cls}:${who}`);
        });
      }
    }

    it('every procedure of track T06B, as the billing user, the admin and the member', async () => {
      for (const [name, input] of TRACK) {
        for (const who of WHO) {
          const res = await app.as(sessions[who], ws.host).call(name, input());
          const got = codeOf(res.data);
          const want =
            state === 'closed' ? { status: 404, code: 'NOT_FOUND' } : trackAnswer(name, who);
          expect(res.status, `${name} as the ${who}: ${got} ${JSON.stringify(res.data)}`).toBe(
            want.status,
          );
          if (want.code) expect(got, `${name} as the ${who}`).toBe(want.code);
          expect(GATE_CODES.slice(0, 2), `${name} as the ${who}`).not.toContain(got);
        }
      }
    });

    if (state === 'closed') {
      it('me.get is not found either', async () => {
        const res = await app.as(sessions.admin, ws.host).call('me.get');
        expect(res.status).toBe(404);
      });
    } else {
      it('me.get and billing.status carry the state and the trial end', async () => {
        const client = app.as(sessions['billing user'], ws.host);
        const trialEndsAt = state === 'trialing' ? trialEnd.toISOString() : null;
        for (const name of ['me.get', 'billing.status']) {
          const res = await client.call(name);
          expect(res.status, name).toBe(200);
          expect(res.data, name).toMatchObject({ state, trialEndsAt });
        }
      });
    }
  });
}

describe('the matrix', () => {
  it('covered six states × four classes × three people', () => {
    const want = BILLING_STATES.flatMap((s) =>
      CLASSES.flatMap((c) => WHO.map((w) => `${s}:${c}:${w}`)),
    );
    expect(want).toHaveLength(72);
    expect([...checked].sort()).toEqual(want.sort());
  });
});

describe('a trial', () => {
  const domainsProcedure = all.find(
    (p) =>
      p.meta.scope === 'tenant' && p.meta.feature === 'domains.custom' && p.meta.effect === 'read',
  )?.name as string;

  it('cannot reach a domains.custom procedure, which the same tenant reaches when active', async () => {
    expect(domainsProcedure).toBeDefined();
    await setPolicy(null);
    await setState('active');
    const active = await testApp().as(sessions.admin, ws.host).call(domainsProcedure);
    expect(codeOf(active.data), `${active.status}`).not.toBe('NOT_FOUND');

    await setState('trialing');
    const client = testApp().as(sessions.admin, ws.host);
    const res = await client.call(domainsProcedure);
    expect(res.status).toBe(404);
    expect(codeOf(res.data)).toBe('NOT_FOUND');
    const me = (await client.call('me.get')).data as { features: string[] };
    expect(me.features).not.toContain('domains.custom');
    expect(me.features).toContain('ai.chat');
  });

  it("has the offer's limits", async () => {
    await setState('trialing');
    const state = await runtimeReader().get(ws.tenantId);
    expect(state?.limits).toMatchObject(OFFER_LIMITS);
    const status = await testApp().as(sessions['billing user'], ws.host).call('billing.status');
    expect((status.data as { seats: { limit: number } }).seats.limit).toBe(OFFER_LIMITS.seats);
  });

  it('with a trialing subscription is trialing until its trial end', async () => {
    await setBilling({});
    const end = new Date(Math.floor((Date.now() + 7 * DAY) / 1000) * 1000);
    const subId = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.subscription (id, plan, reference_id, status, trial_start, trial_end, seats)
         values ($1::uuid, 'standard', $2::uuid, 'trialing', now(), $3, 4)`,
        [subId, ws.tenantId, end],
      ),
    );
    try {
      const res = await testApp().as(sessions.admin, ws.host).call('me.get');
      expect(res.data).toMatchObject({ state: 'trialing', trialEndsAt: end.toISOString() });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from auth.subscription where id = $1::uuid', [subId]),
      );
    }
  });

  it('is read per tenant: another tenant read by the same reader keeps its own state', async () => {
    await setState('trialing');
    const other = await createTestTenant({ planKey: 'standard' });
    const reader = runtimeReader();
    const mine = await reader.get(ws.tenantId);
    const theirs = await reader.get(other.tenantId);
    expect(mine?.billing.state).toBe('trialing');
    expect(theirs?.billing.state).toBe('active');
    expect(theirs?.limits).not.toMatchObject({ 'rate.key': OFFER_LIMITS['rate.key'] });
    expect((await reader.get(ws.tenantId))?.billing.state).toBe('trialing');
  });
});

describe('the shared reader (middleware/runtime.ts)', () => {
  // The member API's reader and the portal's both pass `allowanceIn` (T06B third merge review);
  // without an allowance the reader keeps the plan's features and limits. Every reader reads
  // `billing_state` and closes a tenant whose billing state is `closed` before the job stores it.
  const planLimits = async (_t: string, r: { limits: Record<string, number> }) => ({ ...r.limits });

  it("without an allowance keeps the plan's features and limits of a trial, with its billing state", async () => {
    await setPolicy(null);
    await setState('trialing');
    const found = await platformApi().tenant_runtime(ws.tenantId);
    const plain = await runtimeReaderWith(planLimits).get(ws.tenantId);
    expect(plain?.billing.state).toBe('trialing');
    expect(plain?.billing.stage).toBe('ok');
    expect(plain?.features).toEqual(found?.features);
    expect(plain?.features).toContain('domains.custom');
    expect(plain?.limits).toEqual(found?.limits);
    const member = await runtimeReader().get(ws.tenantId);
    expect(member?.features).not.toContain('domains.custom');
    expect(member?.limits).toMatchObject(OFFER_LIMITS);
  });

  it('closes a tenant whose billing state is closed, with or without an allowance', async () => {
    await setState('closed');
    expect((await platformApi().tenant_runtime(ws.tenantId))?.status).toBe('active');
    expect((await runtimeReaderWith(planLimits).get(ws.tenantId))?.status).toBe('closed');
    expect((await runtimeReader().get(ws.tenantId))?.status).toBe('closed');
    await setState('active');
    expect((await runtimeReaderWith(planLimits).get(ws.tenantId))?.status).toBe('active');
  });
});

describe('the portal reader (T06B third merge review)', () => {
  // The portal applies the same allowance as the member API: a trial offer's `features_off` and
  // limits and a read-only policy's `readonly_features` hold on a portal host too; a feature off
  // for a tenant is off everywhere. A tenant of this describe only, with the feature `portal`
  // switched on by override and an enabled `portal_settings` row.
  const PORTAL_OFFER_LIMITS = { 'email.external': 0, 'rate.key': 45, seats: 2 };
  const policy = `rop-${newId().slice(-12)}`;
  let pt: TestTenant;
  let portalOffer = '';
  let host = '';

  async function setPortalBilling(b: { trial?: boolean; pastDueDays?: number }): Promise<void> {
    await platformSql(
      `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at,
         trial_offer_id, updated_at)
       values ($1::uuid, $2, $3, $4, now())
       on conflict (tenant_id) do update
         set past_due_since = $2, trial_ends_at = $3, trial_offer_id = $4, updated_at = now()`,
      [
        pt.tenantId,
        b.pastDueDays === undefined ? null : ago(b.pastDueDays),
        b.trial ? trialEnd : null,
        b.trial ? portalOffer : null,
      ],
    );
  }

  async function setPortalPolicy(key: string | null): Promise<void> {
    await platformSql(
      'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
      [pt.tenantId, key],
    );
  }

  const bootstrap = () =>
    portalApp().fetch(new Request(`https://${host}/api/portal/bootstrap`, { method: 'GET' }));

  beforeAll(async () => {
    pt = await createTestTenant({ planKey: 'standard' });
    host = `${pt.subdomain}.${portalDomain()}`;
    await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
      'portal',
    ]);
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [pt.tenantId, JSON.stringify({ portal: true })],
    );
    await withConn('migrator', pt.target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [pt.tenantId]);
        await c.query(
          `insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)
           on conflict (tenant_id) do update set enabled = true`,
          [pt.tenantId],
        );
        await c.query('commit');
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    portalOffer = newId();
    await platformSql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
         features_off, limits, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3, $4::jsonb, $5::uuid)`,
      [
        portalOffer,
        `t06bportal-${portalOffer.slice(-12)}`,
        ['portal'],
        JSON.stringify(PORTAL_OFFER_LIMITS),
        newId(),
      ],
    );
    await platformSql(
      `insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)`,
      [policy, ['core']],
    );
  }, 60_000);

  afterAll(async () => {
    if (!pt) return;
    await setPortalPolicy(null);
    await platformSql('delete from platform.billing_policy where key = $1', [policy]);
    await setPortalBilling({});
    await purgeTenant(pt.tenantId);
  });

  it("switches off a trial offer's features_off and holds its limits on the portal host", async () => {
    await setPortalPolicy(null);
    await setPortalBilling({});
    expect((await platformApi().billing_state(pt.tenantId)).state).toBe('active');
    const open = await bootstrap();
    expect(open.status).toBe(200);
    const active = await portalRuntimeReader().get(pt.tenantId);
    expect(active?.features).toContain('portal');

    await setPortalBilling({ trial: true });
    expect((await platformApi().billing_state(pt.tenantId)).state).toBe('trialing');
    const found = await platformApi().tenant_runtime(pt.tenantId);
    expect(found?.features).toContain('portal');
    const state = await portalRuntimeReader().get(pt.tenantId);
    expect(state?.billing.state).toBe('trialing');
    expect(state?.features).not.toContain('portal');
    expect(state?.limits).toMatchObject(PORTAL_OFFER_LIMITS);
    // The member reader agrees: the feature is off in both.
    expect((await runtimeReader().get(pt.tenantId))?.features).not.toContain('portal');

    const res = await bootstrap();
    expect(res.status).toBe(404);
    expect(codeOf(((await res.json()) as { json?: unknown }).json)).toBe('NOT_FOUND');
    const rpc = await portalApp().as(null, host).call('portal.me');
    expect(rpc.status).toBe(404);
    expect(codeOf(rpc.data)).toBe('NOT_FOUND');

    await setPortalBilling({});
    expect((await bootstrap()).status).toBe(200);
  });

  it("keeps only a read-only policy's readonly_features on the portal host", async () => {
    await setPortalBilling({ pastDueDays: 15 });
    expect((await platformApi().billing_state(pt.tenantId)).state).toBe('restricted');
    await setPortalPolicy(null);
    expect((await bootstrap()).status).toBe(200);

    await setPortalPolicy(policy);
    const state = await portalRuntimeReader().get(pt.tenantId);
    expect(state?.features).toContain('core');
    expect(state?.features).not.toContain('portal');
    const res = await bootstrap();
    expect(res.status).toBe(404);
    expect(codeOf(((await res.json()) as { json?: unknown }).json)).toBe('NOT_FOUND');

    await platformSql('update platform.billing_policy set readonly_features = $2 where key = $1', [
      policy,
      ['core', 'portal'],
    ]);
    expect((await portalRuntimeReader().get(pt.tenantId))?.features).toContain('portal');
    expect((await bootstrap()).status).toBe(200);
    await setPortalPolicy(null);
    await setPortalBilling({});
  });
});

describe('a read-only policy', () => {
  const policy = `ro-${newId().slice(-12)}`;
  let kept = '';

  beforeAll(async () => {
    // One feature of the tenant that no lock-exempt procedure needs stays on by the policy.
    kept = baseFeatures.find((f) => !EXEMPT.has(f) && f !== 'ai.chat') as string;
    await platformSql(
      `insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)`,
      [policy, [kept]],
    );
    await setPolicy(policy);
    await setState('restricted');
  });
  afterAll(async () => {
    await setPolicy(null);
    await platformSql('delete from platform.billing_policy where key = $1', [policy]);
  });

  it('keeps its features and those of every lock-exempt procedure, core among them', async () => {
    expect(kept).toBeTruthy();
    const res = await testApp().as(sessions['billing user'], ws.host).call('me.get');
    expect(res.status).toBe(200);
    const { features } = res.data as { features: string[] };
    expect(features.sort()).toEqual(baseFeatures.filter((f) => f === kept || EXEMPT.has(f)).sort());
    expect(features).toContain('core');
    for (const f of EXEMPT) if (baseFeatures.includes(f)) expect(features).toContain(f);
    expect(features).not.toContain('ai.chat');
    expect(features).not.toContain('domains.custom');
  });

  it('answers a read of a feature it removed with NOT_FOUND, and the billing page', async () => {
    const removed = all.find(
      (p) =>
        p.meta.scope === 'tenant' &&
        p.meta.effect === 'read' &&
        !p.meta.lockExempt &&
        baseFeatures.includes(p.meta.feature) &&
        p.meta.feature !== kept &&
        !EXEMPT.has(p.meta.feature),
    )?.name as string;
    expect(removed).toBeDefined();
    const client = testApp().as(sessions.admin, ws.host);
    const res = await client.call(removed);
    expect(codeOf(res.data), removed).toBe('NOT_FOUND');
    expect((await client.call('billing.status')).data).toMatchObject({ state: 'restricted' });

    // Without the policy the same read answers in `restricted`.
    await setPolicy(null);
    const without = await testApp().as(sessions.admin, ws.host).call(removed);
    expect(GATE_CODES, `${removed} ${without.status}`).not.toContain(codeOf(without.data));
    await setPolicy(policy);
  });
});

describe('a closed tenant', () => {
  it('is not found when its status is closed, for every class', async () => {
    await setBilling({});
    await platformSql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1`,
      [ws.tenantId],
    );
    expect((await platformApi().billing_state(ws.tenantId)).state).toBe('closed');
    const client = testApp().as(sessions.admin, ws.host);
    for (const name of [...Object.values(pick), 'me.get']) {
      const res = await client.call(name);
      expect(res.status, name).toBe(404);
    }
  });
});
