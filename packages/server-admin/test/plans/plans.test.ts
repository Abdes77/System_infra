// `plans.*` of the staff API (step T06BS04a, docs/design/part-06.md 4.3): plans as data. Each
// procedure, each refusal, the audit row written in the change's own transaction (a failing audit
// write leaves neither the change nor a row), a feature key of FEATURES the seed has not written
// yet, the retire refusal for a plan with a tenant, and `tenants.read` without `plans.write`.
// Plans made here have unique keys and are removed at the end.
import { FEATURES } from '@erp/config';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { staffAudit } from '../../src/audit.ts';
import { setPlanFeature } from '../../src/procedures/plans.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeOffers } from '../trials/support.ts';
import { issuesOf, removeTestRows, sql, staffAuditRows, testKey, unique } from './support.ts';

interface Plan {
  key: string;
  name: string;
  description: Record<string, string>;
  status: string;
  public: boolean;
  sort: number;
  seatMin: number;
  seatMax: number | null;
  billingPolicy: string | null;
  features: string[];
  limits: Record<string, number>;
  tenantCount: number;
  version: string;
}

const staff = staffApp();
const made: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(async () => {
  await removeTestRows(made, []);
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);

const planInput = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  name: 'Test plan',
  description: { en: 'For tests', nl: 'Voor tests' },
  public: false,
  sort: 50,
  seatMin: 1,
  seatMax: 10,
  billingPolicy: null,
  status: 'active',
  ...over,
});

/** Makes a plan through `plans.save` and remembers it for the clean-up. */
async function newPlan(over: Record<string, unknown> = {}): Promise<Plan> {
  const key = testKey('t6p');
  made.push(key);
  const res = await call('plans.save', planInput(key, over));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Plan;
}

describe('plans.save, plans.get and plans.list', () => {
  it('the description reaches a customer as the map it is, new and changed', async () => {
    const seen = async (key: string) =>
      (await platformApi('client').plans_public()).find((p) => p.key === key)?.description;
    // Read in the database: `plans_public` also reads the map out of a string, so its answer alone
    // would not show a description that is stored as one JSON string.
    const kind = async (key: string) =>
      (
        await sql('select jsonb_typeof(description) as kind from platform.plans where key = $1', [
          key,
        ])
      )[0]?.kind;
    const plan = await newPlan({ public: true });
    expect(await kind(plan.key)).toBe('object');
    expect(await seen(plan.key)).toEqual({ en: 'For tests', nl: 'Voor tests' });
    const description = { en: 'Changed' };
    const res = await call('plans.save', planInput(plan.key, { public: true, description }));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await kind(plan.key)).toBe('object');
    expect(await seen(plan.key)).toEqual(description);
  });

  it('creates a plan and answers with it; get and list show the same plan', async () => {
    const plan = await newPlan({ billingPolicy: 'default' });
    expect(plan).toEqual({
      key: plan.key,
      name: 'Test plan',
      description: { en: 'For tests', nl: 'Voor tests' },
      status: 'active',
      public: false,
      sort: 50,
      seatMin: 1,
      seatMax: 10,
      billingPolicy: 'default',
      nextFamily: null,
      features: [],
      limits: {},
      tenantCount: 0,
      version: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    const got = await call('plans.get', { key: plan.key });
    expect(got.status).toBe(200);
    expect(got.data).toEqual(plan);
    const list = await call('plans.list', undefined);
    expect(list.status).toBe(200);
    const plans = (list.data as { plans: Plan[] }).plans;
    expect(plans.find((p) => p.key === plan.key)).toEqual(plan);
    const audit = await staffAuditRows(owner.staffId, `plan:${plan.key}`);
    expect(audit.map((r) => r.action)).toEqual(['plans.save']);
  });

  it('edits a plan by its key, which stays the identity; a new key is a new plan', async () => {
    const plan = await newPlan();
    const res = await call(
      'plans.save',
      planInput(plan.key, { name: '  Renamed  ', public: true, sort: 3, seatMax: null }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ key: plan.key, name: 'Renamed', public: true, sort: 3 });
    expect((res.data as Plan).seatMax).toBeNull();
    const rows = await sql('select name from platform.plans where key = $1', [plan.key]);
    expect(rows).toEqual([{ name: 'Renamed' }]);
    const other = await newPlan({ name: 'Other' });
    expect(other.key).not.toBe(plan.key);
    expect((await call('plans.get', { key: plan.key })).data).toMatchObject({ name: 'Renamed' });
  });

  it('refuses a malformed input with VALIDATION issues and writes nothing', async () => {
    const key = testKey('t6p');
    const cases: [Record<string, unknown>, string, string][] = [
      [{ key: 'Bad' }, 'key', 'invalid_key'],
      [{ key: '1abc' }, 'key', 'invalid_key'],
      [{ key: `a${'b'.repeat(40)}` }, 'key', 'invalid_key'],
      [{ name: '   ' }, 'name', 'required'],
      [{ name: 'x'.repeat(201) }, 'name', 'too_long'],
      [{ description: { 'not a tag': 'x' } }, 'description.not a tag', 'invalid_language'],
      [{ seatMin: 0 }, 'seatMin', 'out_of_range'],
      [{ seatMin: 5, seatMax: 4 }, 'seatMax', 'out_of_range'],
      [{ sort: 3_000_000_000 }, 'sort', 'out_of_range'],
      [{ billingPolicy: testKey('nope') }, 'billingPolicy', 'unknown_policy'],
    ];
    for (const [over, path, code] of cases) {
      const res = await call('plans.save', planInput(key, over));
      expect(issuesOf(res), JSON.stringify(over)).toContainEqual({ path, code });
    }
    expect(await sql('select 1 from platform.plans where key = $1', [key])).toEqual([]);
    expect(await staffAuditRows(owner.staffId, `plan:${key}`)).toEqual([]);
  });

  it('answers an unknown or malformed key of plans.get with VALIDATION', async () => {
    expect(issuesOf(await call('plans.get', { key: testKey('t6p') }))).toEqual([
      { path: 'key', code: 'unknown_plan' },
    ]);
    expect(issuesOf(await call('plans.get', { key: 'NO' }))).toEqual([
      { path: 'key', code: 'invalid_key' },
    ]);
  });

  it('retires a plan without tenants', async () => {
    const plan = await newPlan();
    const res = await call('plans.save', planInput(plan.key, { status: 'retired' }));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ status: 'retired', tenantCount: 0 });
  });

  it('refuses to retire a plan that has a tenant (CONFLICT plan_in_use), and writes no audit row', async () => {
    const plan = await newPlan();
    const tenant = await seedTenant({
      subdomain: unique('t6p'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      tenant.tenantId,
      plan.key,
    ]);
    try {
      expect((await call('plans.get', { key: plan.key })).data).toMatchObject({ tenantCount: 1 });
      const res = await call('plans.save', planInput(plan.key, { status: 'retired', name: 'No' }));
      expect(res.status, JSON.stringify(res.data)).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'plan_in_use' } });
      expect((await call('plans.get', { key: plan.key })).data).toMatchObject({
        status: 'active',
        name: 'Test plan',
      });
      // Only the row of the creation: the refused save left none.
      const audit = await staffAuditRows(owner.staffId, `plan:${plan.key}`);
      expect(audit.map((r) => r.action)).toEqual(['plans.save']);
      // Other edits of a plan in use are allowed.
      const edit = await call('plans.save', planInput(plan.key, { name: 'Still sold' }));
      expect(edit.status).toBe(200);
    } finally {
      await sql(`update platform.tenants set plan_key = 'standard' where id = $1::uuid`, [
        tenant.tenantId,
      ]);
    }
  });
});

describe('plans.setFeature and plans.setLimit', () => {
  it('gives a plan a feature and takes it away, with an audit row each', async () => {
    const plan = await newPlan();
    const on = await call('plans.setFeature', { key: plan.key, feature: 'records.csv', on: true });
    expect(on.status, JSON.stringify(on.data)).toBe(200);
    expect((on.data as Plan).features).toEqual(['records.csv']);
    const again = await call('plans.setFeature', { key: plan.key, feature: 'core', on: true });
    expect((again.data as Plan).features).toEqual(['core', 'records.csv']);
    const off = await call('plans.setFeature', {
      key: plan.key,
      feature: 'records.csv',
      on: false,
    });
    expect((off.data as Plan).features).toEqual(['core']);
    const audit = await staffAuditRows(owner.staffId, `plan:${plan.key}`);
    expect(audit.map((r) => r.action)).toEqual([
      'plans.save',
      'plans.setFeature',
      'plans.setFeature',
      'plans.setFeature',
    ]);
  });

  it('leaves the export on a plan while an offer without an end stands on it', async () => {
    const plan = await newPlan();
    const set = (on: boolean) =>
      call('plans.setFeature', { key: plan.key, feature: 'records.csv', on });
    expect((await set(true)).status).toBe(200);
    const saved = await call('trials.offers.save', {
      ...{ scope: 'campaign', code: testKey('t6p-offer'), planKey: plan.key },
      ...{ days: null, cardRequired: false, status: 'active' },
    });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    const refused = await set(false);
    expect(refused.status).toBe(409);
    expect(refused.data).toMatchObject({ data: { reason: 'offer_needs_export' } });
    const { id } = saved.data as { id: string };
    expect((await call('trials.offers.end', { id })).status).toBe(200);
    // Nobody gets it any more, but a company is on it.
    const { tenantId } = await seedTenant({
      subdomain: unique('t6p'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      tenantId,
      plan.key,
    ]);
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_offer_id, updated_at)
       values ($1::uuid, $2::uuid, now())
       on conflict (tenant_id) do update set trial_offer_id = $2::uuid`,
      [tenantId, id],
    );
    try {
      expect((await set(false)).data).toMatchObject({ data: { reason: 'offer_needs_export' } });
      // With its first subscription the offer is over.
      await sql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
         values (gen_random_uuid(), $2, $1::uuid, $3, 'active')`,
        [tenantId, plan.key, unique('sub')],
      );
      expect((await set(false)).status).toBe(200);
    } finally {
      await sql('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
      await sql(`update platform.tenants set plan_key = 'standard' where id = $1::uuid`, [
        tenantId,
      ]);
      await removeOffers([id]);
    }
  });

  it('refuses admin.core, an unknown feature, giving staff and an unknown plan with VALIDATION', async () => {
    const plan = await newPlan();
    for (const feature of ['admin.core', 'no.such_feature']) {
      const res = await call('plans.setFeature', { key: plan.key, feature, on: true });
      expect(issuesOf(res)).toEqual([{ path: 'feature', code: 'unknown_feature' }]);
    }
    // The owner's workspace entitlement is given by an override only; taking it away is allowed.
    const staffOn = await call('plans.setFeature', { key: plan.key, feature: 'staff', on: true });
    expect(issuesOf(staffOn)).toEqual([{ path: 'feature', code: 'override_only' }]);
    const staffOff = await call('plans.setFeature', { key: plan.key, feature: 'staff', on: false });
    expect(staffOff.status, JSON.stringify(staffOff.data)).toBe(200);
    const unknown = await call('plans.setFeature', {
      key: testKey('t6p'),
      feature: 'core',
      on: true,
    });
    expect(issuesOf(unknown)).toEqual([{ path: 'key', code: 'unknown_plan' }]);
    expect((await call('plans.get', { key: plan.key })).data).toMatchObject({ features: [] });
  });

  it('writes the platform.features row of a FEATURES key the seed has not written yet', async () => {
    const plan = await newPlan();
    const feature = FEATURES.findLast((f) => f.key !== 'admin.core' && f.key !== 'staff');
    if (!feature) throw new Error('FEATURES is empty');
    // In a transaction that is rolled back, so no other test sees the key missing.
    const seen = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query('delete from platform.plan_features where feature_key = $1', [feature.key]);
        await c.query('delete from platform.features where key = $1', [feature.key]);
        await setPlanFeature(c, plan.key, feature, true);
        return {
          features: await c.query('select key, description from platform.features where key = $1', [
            feature.key,
          ]),
          planFeatures: await c.query(
            'select plan_key from platform.plan_features where feature_key = $1',
            [feature.key],
          ),
        };
      } finally {
        await c.query('rollback');
      }
    });
    expect(seen.features).toEqual([{ key: feature.key, description: feature.description }]);
    expect(seen.planFeatures).toEqual([{ plan_key: plan.key }]);
    // Through the procedure, for a key that exists: the row is left as it was.
    const res = await call('plans.setFeature', { key: plan.key, feature: feature.key, on: true });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((res.data as Plan).features).toEqual([feature.key]);
  });

  it('sets and removes a limit, bigger values included', async () => {
    const plan = await newPlan();
    const set = await call('plans.setLimit', {
      key: plan.key,
      limitKey: 'roles.perUser',
      value: 4,
    });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect((set.data as Plan).limits).toEqual({ 'roles.perUser': 4 });
    const big = await call('plans.setLimit', {
      key: plan.key,
      limitKey: 'storage.bytes',
      value: 10_737_418_240,
    });
    expect((big.data as Plan).limits).toEqual({
      'roles.perUser': 4,
      'storage.bytes': 10_737_418_240,
    });
    const removed = await call('plans.setLimit', {
      key: plan.key,
      limitKey: 'roles.perUser',
      value: null,
    });
    expect((removed.data as Plan).limits).toEqual({ 'storage.bytes': 10_737_418_240 });
    const audit = await staffAuditRows(owner.staffId, `plan:${plan.key}`);
    expect(audit.filter((r) => r.action === 'plans.setLimit')).toHaveLength(3);
  });

  it('refuses a malformed limit key, a negative value and an unknown plan', async () => {
    const plan = await newPlan();
    for (const limitKey of ['Roles', 'a..b', '', 'x'.repeat(65)]) {
      const res = await call('plans.setLimit', { key: plan.key, limitKey, value: 1 });
      expect(issuesOf(res), limitKey).toEqual([{ path: 'limitKey', code: 'invalid_key' }]);
    }
    const negative = await call('plans.setLimit', { key: plan.key, limitKey: 'a.b', value: -1 });
    expect(issuesOf(negative)).toEqual([{ path: 'value', code: 'out_of_range' }]);
    const unknown = await call('plans.setLimit', { key: testKey('t6p'), limitKey: 'a', value: 1 });
    expect(issuesOf(unknown)).toEqual([{ path: 'key', code: 'unknown_plan' }]);
    expect((await call('plans.get', { key: plan.key })).data).toMatchObject({ limits: {} });
  });
});

describe('the audit row is part of the change', () => {
  it('a failing audit write leaves neither the change nor a row', async () => {
    const plan = await newPlan();
    const failing = staffApp({
      reportError: () => {},
      audit: async (entry, conn) => {
        await staffAudit(entry, conn);
        throw new Error('audit store down');
      },
    });
    const as = (name: string, input: unknown) => failing.call(name, input, owner.cookie);
    expect((await as('plans.save', planInput(plan.key, { name: 'Lost' }))).status).toBe(500);
    expect(
      (await as('plans.setFeature', { key: plan.key, feature: 'core', on: true })).status,
    ).toBe(500);
    expect((await as('plans.setLimit', { key: plan.key, limitKey: 'a', value: 1 })).status).toBe(
      500,
    );
    const fresh = testKey('t6p');
    made.push(fresh);
    expect((await as('plans.save', planInput(fresh))).status).toBe(500);
    expect((await call('plans.get', { key: plan.key })).data).toMatchObject({
      name: 'Test plan',
      features: [],
      limits: {},
    });
    expect(await sql('select 1 from platform.plans where key = $1', [fresh])).toEqual([]);
    const audit = await staffAuditRows(owner.staffId, `plan:${plan.key}`);
    expect(audit.map((r) => r.action)).toEqual(['plans.save']);
    expect(await staffAuditRows(owner.staffId, `plan:${fresh}`)).toEqual([]);
  });
});

describe('permissions', () => {
  it('tenants.read without plans.write lists and reads plans but cannot change them (403)', async () => {
    const plan = await newPlan();
    expect((await call('plans.list', undefined, support)).status).toBe(200);
    expect((await call('plans.get', { key: plan.key }, support)).status).toBe(200);
    const writes: [string, unknown][] = [
      ['plans.save', planInput(plan.key, { name: 'Support was here' })],
      ['plans.setFeature', { key: plan.key, feature: 'core', on: true }],
      ['plans.setLimit', { key: plan.key, limitKey: 'a', value: 1 }],
    ];
    for (const [name, input] of writes) {
      const res = await call(name, input, support);
      expect(res.status, name).toBe(403);
      expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect((await call('plans.get', { key: plan.key })).data).toMatchObject({
      name: 'Test plan',
      features: [],
      limits: {},
    });
    expect(await staffAuditRows(support.staffId, `plan:${plan.key}`)).toEqual([]);
  });
});
