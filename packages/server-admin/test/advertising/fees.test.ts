// `advertisingFunds.fees.*` (TADYS04; autobuild/SPEC.md Q41.506, Q41.524): staff list and set our
// fee per plan and per tenant, with their audit rows; what is refused writes nothing.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { AUDIT_LOG_SOURCE, commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { feeOfTenant } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { issuesOf, removeTestRows, sql, testKey } from '../plans/support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;
const plans: string[] = [];

const call = (name: string, input: unknown, as = owner) =>
  staff.call(`advertisingFunds.fees.${name}`, input, as.cookie);
/** Calls a procedure that must succeed; answers its output. */
async function ok(name: string, input: unknown, as = owner): Promise<unknown> {
  const res = await call(name, input, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

async function newPlan(): Promise<string> {
  const key = testKey('ads-fee');
  plans.push(key);
  await sql('insert into platform.plans (key, name) values ($1, $1)', [key]);
  return key;
}
type PlanFee = { planKey: string; feeBp: number | null; setAt: string | null };
const listed = async (planKey: string, as = owner): Promise<PlanFee | undefined> =>
  ((await ok('list', {}, as)) as { plans: PlanFee[] }).plans.find((p) => p.planKey === planKey);
const feeRows = (planKey: string) =>
  sql('select fee_bp, set_by::text as set_by from platform.ads_fees where plan_key = $1', [
    planKey,
  ]);
const overrideRows = (tenantId: string) =>
  getTenantDb(tenantId).read((tx) =>
    tx.query('select fee_bp_override from tenant.ads_funding where tenant_id = $1::uuid', [
      tenantId,
    ]),
  );
/** The tenant's own audit rows of the fee. */
const tenantAudit = (tenantId: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select a.actor_user_id, a.actor_staff_id, a.detail from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'advertising.funds.fee_override'
        order by a.at, a.id`,
      [tenantId],
    ),
  );
/** The staff audit rows about a target. */
const staffAudit = (target: string) =>
  sql(
    `select action, staff_id::text as staff_id, detail -> 'input' as input
       from platform.staff_audit where target = $1 order by at, id`,
    [target],
  );

beforeAll(async () => {
  // The list is compared with it, and a new test database has no plan yet.
  await sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  owner = await signInStaff('owner');
  support = await signInStaff('support');
});
afterAll(async () => {
  await sql('delete from platform.ads_fees where plan_key = any($1::text[])', [plans]);
  await removeTestRows(plans, []);
});

describe('advertisingFunds.fees', () => {
  it('lists every plan, null where no fee is set, and 0 as 0', async () => {
    const [none, zero] = [await newPlan(), await newPlan()];
    await ok('setPlan', { planKey: zero, feeBp: 0 });
    expect(await listed(none)).toEqual({ planKey: none, feeBp: null, setAt: null });
    expect(await listed(zero)).toEqual({ planKey: zero, feeBp: 0, setAt: expect.any(String) });

    const { plans: all } = (await ok('list', {}, support)) as { plans: PlanFee[] };
    const keys = all.map((p) => p.planKey);
    expect(keys).toEqual(expect.arrayContaining(['standard', none, zero]));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('sets a plan’s fee and changes it, each with its staff audit row', async () => {
    const planKey = await newPlan();
    const other = await newPlan();
    expect(await ok('setPlan', { planKey, feeBp: 1500 })).toEqual({ planKey, feeBp: 1500 });
    // Set long ago, so the time of the second change can only be its own.
    await sql(
      `update platform.ads_fees set updated_at = '2026-01-01T00:00:00Z' where plan_key = $1`,
      [planKey],
    );
    expect(await listed(planKey)).toEqual({
      planKey,
      feeBp: 1500,
      setAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await ok('setPlan', { planKey, feeBp: 10_000 })).toEqual({ planKey, feeBp: 10_000 });
    const after = await listed(planKey);
    expect(after?.feeBp).toBe(10_000);
    expect(Date.parse(after?.setAt as string)).toBeGreaterThan(Date.parse('2026-01-02T00:00:00Z'));
    expect(await feeRows(planKey)).toEqual([{ fee_bp: 10_000, set_by: owner.staffId }]);
    expect(await feeRows(other)).toEqual([]);
    const row = (feeBp: number) => ({
      action: 'advertisingFunds.fees.setPlan',
      staff_id: owner.staffId,
      input: { planKey, feeBp },
    });
    expect(await staffAudit(`plan:${planKey}`)).toEqual([row(1500), row(10_000)]);
  });

  it('keeps who set a plan’s fee last', async () => {
    const planKey = await newPlan();
    await ok('setPlan', { planKey, feeBp: 1500 });
    const second = await signInStaff('owner');
    await ok('setPlan', { planKey, feeBp: 1400 }, second);
    expect(await feeRows(planKey)).toEqual([{ fee_bp: 1400, set_by: second.staffId }]);
  });

  it('a plan’s fee and its staff audit row are one transaction', async () => {
    const planKey = await newPlan();
    let inside: unknown;
    const app = adminTestApp({
      session: { staffId: owner.staffId, roleKey: 'owner', secondFactor: true },
      audit: async (_entry, conn) => {
        inside = await conn?.query('select fee_bp from platform.ads_fees where plan_key = $1', [
          planKey,
        ]);
        throw new Error('the audit row cannot be written');
      },
      reportError: () => {},
    });
    const res = await app.call('advertisingFunds.fees.setPlan', { planKey, feeBp: 1500 });
    expect(res.status).toBe(500);
    // The writer was given the transaction of the change, and the change went with it.
    expect(inside).toEqual([{ fee_bp: 1500 }]);
    expect(await feeRows(planKey)).toEqual([]);
  });

  it('gives one tenant its own fee, 0 too, and takes it back, with both audit rows', async () => {
    const planKey = await newPlan();
    const { tenantId } = await createTestTenant({ planKey });
    const other = await createTestTenant({ planKey });
    const feeNow = (id = tenantId) => feeOfTenant(getTenantDb(id));
    expect(await feeNow()).toBeNull();
    await ok('setPlan', { planKey, feeBp: 1500 });
    expect(await feeNow()).toEqual({ feeBp: 1500, source: 'plan' });

    expect(await ok('setTenant', { tenantId, feeBp: 0 })).toEqual({ tenantId, feeBp: 0 });
    expect(await feeNow()).toEqual({ feeBp: 0, source: 'tenant' });
    expect(await overrideRows(other.tenantId)).toEqual([]);
    expect(await feeNow(other.tenantId)).toEqual({ feeBp: 1500, source: 'plan' });

    expect(await ok('setTenant', { tenantId, feeBp: null })).toEqual({ tenantId, feeBp: null });
    expect(await feeNow()).toEqual({ feeBp: 1500, source: 'plan' });

    const own = (from: number | null, to: number | null) => ({
      actor_user_id: null,
      actor_staff_id: owner.staffId,
      detail: { changes: { feeBp: [from, to] } },
    });
    expect(await tenantAudit(tenantId)).toEqual([own(null, 0), own(0, null)]);
    expect(await tenantAudit(other.tenantId)).toEqual([]);
    const platform = (feeBp: number | null) => ({
      action: 'advertisingFunds.fees.setTenant',
      staff_id: owner.staffId,
      input: { tenantId, feeBp },
    });
    expect(await staffAudit(`tenant:${tenantId}`)).toEqual([platform(0), platform(null)]);
    expect(await staffAudit(`tenant:${other.tenantId}`)).toEqual([]);
  });

  it('logs the access in the tenant first, as every staff touch of it', async () => {
    const { tenantId } = await createTestTenant({ planKey: await newPlan() });
    await ok('setTenant', { tenantId, feeBp: 500 });
    const rows = await getTenantDb(tenantId, 'admin').read((tx) =>
      tx.query(
        `select a.action, a.actor_staff_id, a.detail ->> 'procedure' as procedure
           from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.actor_staff_id is not null order by a.at, a.id`,
        [tenantId],
      ),
    );
    const by = { actor_staff_id: owner.staffId };
    expect(rows).toEqual([
      {
        action: 'staff_access.config_write',
        ...by,
        procedure: 'advertisingFunds.fees.setTenant',
      },
      { action: 'advertising.funds.fee_override', ...by, procedure: null },
    ]);
  });

  it('a charge that exists keeps its fee', async () => {
    const planKey = await newPlan();
    const { tenantId } = await createTestTenant({ planKey });
    await ok('setPlan', { planKey, feeBp: 1500 });
    const id = newId();
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'advertising.funds.test',
      object: { kind: 'test', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `insert into tenant.ads_charges (tenant_id, id, purpose, period, through_month,
             budget_minor, media_minor, fee_minor, fee_bp, currency)
           values ($1::uuid, $2::uuid, 'first', '2026-12', '2026-12', 1000, 1000, 150, 1500, 'EUR')`,
          [tenantId, id],
        ),
      audit: () => ({}),
      events: () => [{ topic: 'advertising.funds.updated', payload: { what: 'test' } }],
    });
    const charge = () =>
      getTenantDb(tenantId).read((tx) =>
        tx.query(
          `select xmin::text as written, fee_bp, fee_minor::text as fee_minor
             from tenant.ads_charges where tenant_id = $1::uuid and id = $2::uuid`,
          [tenantId, id],
        ),
      );
    const before = await charge();
    expect(before).toMatchObject([{ fee_bp: 1500, fee_minor: '150' }]);
    await ok('setPlan', { planKey, feeBp: 900 });
    await ok('setTenant', { tenantId, feeBp: 700 });
    expect(await charge()).toEqual(before);
  });
});

describe('advertisingFunds.fees: refused', () => {
  let planKey: string;
  let tenantId: string;
  beforeAll(async () => {
    planKey = await newPlan();
    ({ tenantId } = await createTestTenant({ planKey }));
  });
  /** No value and no audit row for the plan and the tenant of these tests. */
  const nothingWritten = async () => {
    expect(await feeRows(planKey)).toEqual([]);
    expect(await overrideRows(tenantId)).toEqual([]);
    expect(await tenantAudit(tenantId)).toEqual([]);
    expect(await staffAudit(`plan:${planKey}`)).toEqual([]);
    expect(await staffAudit(`tenant:${tenantId}`)).toEqual([]);
  };

  it('each procedure without its permission, whatever else the role holds', async () => {
    for (const [name, permission, input] of [
      ['list', 'advertising.read', {}],
      ['setPlan', 'advertising.money', { planKey, feeBp: 1 }],
      ['setTenant', 'advertising.money', { tenantId, feeBp: 1 }],
    ] as const) {
      const app = adminTestApp({
        session: { staffId: newId(), roleKey: 'almost', secondFactor: true },
        rolePermissions: () => STAFF_PERMISSIONS.filter((p) => p !== permission),
      });
      const res = await app.call(`advertisingFunds.fees.${name}`, input);
      expect(res.status, name).toBe(403);
      expect(res.data, name).toMatchObject({ code: 'FORBIDDEN' });
    }
    await nothingWritten();
  });

  it('support can list and not set', async () => {
    expect(await listed(planKey, support)).toEqual({ planKey, feeBp: null, setAt: null });
    expect((await call('setPlan', { planKey, feeBp: 0 }, support)).status).toBe(403);
    expect((await call('setTenant', { tenantId, feeBp: 0 }, support)).status).toBe(403);
    expect((await call('setTenant', { tenantId, feeBp: null }, support)).status).toBe(403);
    await nothingWritten();
  });

  it('a number that is no fee, a missing one, and no fee for a plan', async () => {
    for (const feeBp of [-1, 10_001, 0.5, '100', true, undefined]) {
      expect((await call('setPlan', { planKey, feeBp })).status, String(feeBp)).toBe(400);
      expect((await call('setTenant', { tenantId, feeBp })).status, String(feeBp)).toBe(400);
    }
    expect((await call('setPlan', { planKey, feeBp: null })).status).toBe(400);
    await nothingWritten();
  });

  it('an unknown plan', async () => {
    const before = await sql(
      'select count(*)::int as n from platform.ads_fees where fee_bp = 4321',
    );
    for (const unknown of [testKey('ads-none'), '', 'Not A Plan', 'a\u0000b', '\ud800']) {
      const res = await call('setPlan', { planKey: unknown, feeBp: 4321 });
      expect(issuesOf(res), unknown).toEqual([{ path: 'planKey', code: 'unknown_plan' }]);
      expect(await staffAudit(`plan:${unknown.replaceAll('\u0000', '')}`)).toEqual([]);
    }
    expect(
      await sql('select count(*)::int as n from platform.ads_fees where fee_bp = 4321'),
    ).toEqual(before);
  });

  it('a malformed tenant id, and a tenant that does not exist', async () => {
    for (const bad of ['', 'x', `${tenantId} `, `${tenantId}'--`]) {
      const res = await call('setTenant', { tenantId: bad, feeBp: 1 });
      expect(issuesOf(res), bad).toEqual([{ path: 'tenantId', code: 'invalid_id' }]);
    }
    const missing = newId();
    const res = await call('setTenant', { tenantId: missing, feeBp: 1 });
    expect(res.status).toBe(404);
    expect(res.data).toMatchObject({ code: 'NOT_FOUND' });
    expect(await staffAudit(`tenant:${missing}`)).toEqual([]);
    await nothingWritten();
  });
});
