// `overrides.setStage` (step T06BS04b, docs/design/part-06.md 4.3): the reason rule, future-only
// dates, null returning a field to the policy, the stored staff id and time, the audit row, the
// computed state following (a `graceUntil` moves `restricted_at`, a tenant policy changes the
// dates), and a tenant on a 7-day policy showing 7 grace days and its lock date in `overrides.get`
// and in the tenant view.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeTestRows } from '../plans/support.ts';
import { DAY, issuesOf, newTenant, sql, staffAuditRows, testKey } from '../trials/support.ts';

interface Billing {
  state: string;
  billingState: string;
  graceDays: number;
  shutDays: number;
  graceUntil: string | null;
  shutUntil: string | null;
  lockAt: string | null;
  daysLeft: number | null;
  restrictedAt: string | null;
  shutAt: string | null;
  policy: string | null;
  effectivePolicy: string;
  override: { reason: string | null; by: string | null; at: string } | null;
}

const staff = staffApp();
const policies: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(async () => {
  await removeTestRows([], policies);
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const billingOf = async (tenantId: string): Promise<Billing> =>
  ((await call('overrides.get', { tenantId })).data as { billing: Billing }).billing;
const future = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const pastDue = (tenantId: string, days: number) =>
  sql(
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     values ($1::uuid, now() - make_interval(secs => $2::float8 * 86400))
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    [tenantId, days],
  );
async function newPolicy(graceDays: number, shutDays: number): Promise<string> {
  const key = testKey('t6s');
  policies.push(key);
  await sql(
    `insert into platform.billing_policy (key, name, grace_days, shut_days) values ($1, 'Stage test', $2, $3)`,
    [key, graceDays, shutDays],
  );
  return key;
}

describe('overrides.setStage', () => {
  it('sets the fields with the reason, the staff id and the time; the answer is overrides.get', async () => {
    const tenantId = await newTenant('st');
    const policy = await newPolicy(10, 25);
    const graceUntil = future(5);
    const res = await call('overrides.setStage', {
      tenantId,
      policy,
      graceDays: 9,
      shutDays: 40,
      graceUntil,
      reason: '  Customer asked for time  ',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const billing = (res.data as { billing: Billing }).billing;
    expect(billing).toMatchObject({
      policy,
      effectivePolicy: policy,
      graceDays: 9,
      shutDays: 40,
      graceUntil,
      shutUntil: null,
      billingState: 'active',
      override: { reason: 'Customer asked for time', by: owner.staffId, at: expect.any(String) },
    });
    expect(billing).toEqual(await billingOf(tenantId));
    const [row] = await sql<{ override_reason: string; override_by: string; at_now: boolean }>(
      `select override_reason, override_by::text as override_by,
              abs(extract(epoch from now() - override_at)) < 120 as at_now
         from platform.tenant_overrides where tenant_id = $1::uuid`,
      [tenantId],
    );
    expect(row).toEqual({
      override_reason: 'Customer asked for time',
      override_by: owner.staffId,
      at_now: true,
    });
    const audit = await staffAuditRows(owner.staffId, `tenant:${tenantId}`);
    expect(audit.map((a) => a.action)).toEqual(['overrides.setStage']);
    expect(JSON.parse(audit[0]?.detail as string)).toMatchObject({
      reason: 'Customer asked for time',
    });
  });

  it('an omitted field stays; null returns the policy, the plan policy and clears a date', async () => {
    const tenantId = await newTenant('st');
    const policy = await newPolicy(10, 25);
    const until = future(3);
    await call('overrides.setStage', {
      tenantId,
      policy,
      graceDays: 3,
      shutDays: 12,
      shutUntil: until,
      reason: 'one',
    });
    // Only the policy is sent: the days and the date stay.
    await call('overrides.setStage', { tenantId, policy });
    expect(await billingOf(tenantId)).toMatchObject({
      policy,
      graceDays: 3,
      shutDays: 12,
      shutUntil: until,
    });
    // Null: the days follow the policy again, the date is cleared, the policy is the plan's.
    const res = await call('overrides.setStage', {
      tenantId,
      policy: null,
      graceDays: null,
      shutDays: null,
      shutUntil: null,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await billingOf(tenantId)).toMatchObject({
      policy: null,
      effectivePolicy: 'default',
      graceDays: 14,
      shutDays: 30,
      shutUntil: null,
    });
    const [row] = await sql(
      'select grace_days, shut_days, billing_policy from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenantId],
    );
    expect(row).toEqual({ grace_days: null, shut_days: null, billing_policy: null });
  });

  it('refuses a date without a reason, a date that is not in the future, and bad values', async () => {
    const tenantId = await newTenant('st');
    const set = (over: Record<string, unknown>) =>
      call('overrides.setStage', { tenantId, ...over });
    expect(issuesOf(await set({ graceUntil: future(2) }))).toEqual([
      { path: 'reason', code: 'required' },
    ]);
    expect(issuesOf(await set({ shutUntil: future(2), reason: '   ' }))).toEqual([
      { path: 'reason', code: 'required' },
    ]);
    expect(issuesOf(await set({ graceDays: 3, reason: 'x'.repeat(501) }))).toEqual([
      { path: 'reason', code: 'too_long' },
    ]);
    expect(issuesOf(await set({ graceUntil: future(-1), reason: 'r' }))).toEqual([
      { path: 'graceUntil', code: 'not_future' },
    ]);
    expect(issuesOf(await set({ shutUntil: 'later', reason: 'r' }))).toEqual([
      { path: 'shutUntil', code: 'invalid_date' },
    ]);
    expect(issuesOf(await set({ graceDays: 3651 }))).toEqual([
      { path: 'graceDays', code: 'out_of_range' },
    ]);
    expect(issuesOf(await set({ shutDays: -1 }))).toEqual([
      { path: 'shutDays', code: 'out_of_range' },
    ]);
    expect(issuesOf(await set({ policy: 'no-such-policy' }))).toEqual([
      { path: 'policy', code: 'unknown_policy' },
    ]);
    expect(issuesOf(await set({ policy: 'Bad Key' }))).toEqual([
      { path: 'policy', code: 'unknown_policy' },
    ]);
    expect(issuesOf(await set({}))).toEqual([{ path: 'policy', code: 'required' }]);
    expect(issuesOf(await call('overrides.setStage', { tenantId: 'x', graceDays: 1 }))).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
    ]);
    expect(
      (await call('overrides.setStage', { tenantId: crypto.randomUUID(), graceDays: 1 })).status,
    ).toBe(404);
    // Nothing was written and nothing audited.
    expect(
      await sql(
        'select 1 from platform.tenant_overrides where tenant_id = $1::uuid and override_at is not null',
        [tenantId],
      ),
    ).toEqual([]);
    expect(await staffAuditRows(owner.staffId, `tenant:${tenantId}`)).toEqual([]);
    // Clearing a date needs no reason; an until of null with days is fine without one.
    expect((await set({ graceUntil: null })).status).toBe(200);
  });

  it('support holds billing.override: its staff id is stored', async () => {
    const tenantId = await newTenant('st');
    const res = await call('overrides.setStage', { tenantId, graceDays: 3 }, support);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((await billingOf(tenantId)).override).toMatchObject({
      by: support.staffId,
      reason: null,
    });
  });

  it('the computed state follows: a graceUntil moves restricted_at, a shutUntil moves shut_at', async () => {
    const tenantId = await newTenant('st');
    await pastDue(tenantId, 20);
    expect(await billingOf(tenantId)).toMatchObject({
      billingState: 'restricted',
      state: 'restricted',
      daysLeft: 0,
    });
    const graceUntil = future(4);
    await call('overrides.setStage', { tenantId, graceUntil, reason: 'Paying on Friday' });
    const lifted = await billingOf(tenantId);
    expect(lifted).toMatchObject({
      billingState: 'past_due',
      state: 'grace',
      graceUntil,
      lockAt: graceUntil,
      daysLeft: 4,
    });
    expect(lifted.restrictedAt).toBe(graceUntil);
    const shutUntil = future(9);
    await call('overrides.setStage', { tenantId, shutUntil, reason: 'Paying on Friday' });
    expect((await billingOf(tenantId)).shutAt).toBe(shutUntil);
    await call('overrides.setStage', { tenantId, graceUntil: null, shutUntil: null });
    expect(await billingOf(tenantId)).toMatchObject({
      billingState: 'restricted',
      graceUntil: null,
      shutUntil: null,
    });
  });

  it('a tenant policy changes the dates: a tenant on a 7-day policy shows 7 days in overrides.get and the tenant view', async () => {
    const tenantId = await newTenant('st');
    const policy = await newPolicy(7, 20);
    await pastDue(tenantId, 3);
    const base = await billingOf(tenantId);
    expect(base).toMatchObject({ graceDays: 14, shutDays: 30, daysLeft: 11 });
    const past = new Date(base.restrictedAt as string).getTime() - 14 * DAY;

    const res = await call('overrides.setStage', { tenantId, policy });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const seven = await billingOf(tenantId);
    expect(seven).toMatchObject({
      policy,
      effectivePolicy: policy,
      graceDays: 7,
      shutDays: 20,
      daysLeft: 4,
      billingState: 'past_due',
    });
    expect(new Date(seven.lockAt as string).getTime()).toBe(past + 7 * DAY);
    expect(new Date(seven.restrictedAt as string).getTime()).toBe(past + 7 * DAY);
    expect(new Date(seven.shutAt as string).getTime()).toBe(past + 20 * DAY);
    const tenant = await call('tenants.get', { tenantId });
    expect((tenant.data as { billing: { graceDays: number } }).billing.graceDays).toBe(7);

    // The tenant's own days win over the policy's; null gives the policy back.
    await call('overrides.setStage', { tenantId, graceDays: 2 });
    expect(await billingOf(tenantId)).toMatchObject({ graceDays: 2, billingState: 'restricted' });
    expect(
      ((await call('tenants.get', { tenantId })).data as { billing: { graceDays: number } }).billing
        .graceDays,
    ).toBe(2);
    await call('overrides.setStage', { tenantId, graceDays: null });
    expect((await billingOf(tenantId)).graceDays).toBe(7);

    // A plan's policy applies when the tenant names none.
    await call('overrides.setStage', { tenantId, policy: null });
    expect(await billingOf(tenantId)).toMatchObject({ graceDays: 14, effectivePolicy: 'default' });
  });
});
