// `billingPolicies.*` of the staff API (step T06BS04a, docs/design/part-06.md 2.14, 3.3 and 4.3):
// the stage rules as data. Creating and editing a policy, the checks of design 3.3 as VALIDATION
// issues, the guard against a stale edit, `default` editable and never removed or renamed, the
// audit row in the change's own transaction, and `tenants.read` without `plans.write`. Policies
// and plans made here have unique keys and are removed at the end; `default` is saved with the
// values it has, so no other test sees it change.
import { adminContract, procedurePaths } from '@erp/api-contract-admin';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { staffAudit } from '../../src/audit.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { issuesOf, removeTestRows, sql, staffAuditRows, testKey } from './support.ts';

interface Policy {
  key: string;
  name: string;
  graceDays: number;
  shutDays: number;
  trialReadonlyDays: number;
  reminderDays: number[];
  trialReminderDays: number[];
  readonlyFeatures: string[] | null;
  updatedAt: string;
  updatedBy: string | null;
  plans: string[];
}

const staff = staffApp();
const madePolicies: string[] = [];
const madePlans: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(async () => {
  await removeTestRows(madePlans, madePolicies);
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);

const policyInput = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  name: 'Test policy',
  graceDays: 10,
  shutDays: 40,
  trialReadonlyDays: 20,
  reminderDays: [5, 0, 5, 2],
  trialReminderDays: [1, 3],
  readonlyFeatures: ['records.csv', 'core', 'core'],
  expectedUpdatedAt: 'new',
  ...over,
});

async function list(as = owner): Promise<Policy[]> {
  const res = await call('billingPolicies.list', undefined, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { policies: Policy[] }).policies;
}

/** Makes a policy through `billingPolicies.save` and remembers it for the clean-up. */
async function newPolicy(over: Record<string, unknown> = {}): Promise<Policy> {
  const key = testKey('t6b');
  madePolicies.push(key);
  const res = await call('billingPolicies.save', policyInput(key, over));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Policy;
}

describe('billingPolicies.list and billingPolicies.save', () => {
  it('lists default first', async () => {
    const policies = await list();
    expect(policies[0]?.key).toBe('default');
  });

  it('creates a policy with sorted reminder days and features, and an audit row', async () => {
    const policy = await newPolicy();
    expect(policy).toEqual({
      key: policy.key,
      name: 'Test policy',
      graceDays: 10,
      shutDays: 40,
      trialReadonlyDays: 20,
      reminderDays: [0, 2, 5],
      trialReminderDays: [3, 1],
      readonlyFeatures: ['core', 'records.csv'],
      updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      updatedBy: owner.staffId,
      plans: [],
    });
    expect((await list()).find((p) => p.key === policy.key)).toEqual(policy);
    const audit = await staffAuditRows(owner.staffId, `billing_policy:${policy.key}`);
    expect(audit.map((r) => r.action)).toEqual(['billingPolicies.save']);
  });

  it('edits a policy read before; a stale edit and a second creation are CONFLICT', async () => {
    const policy = await newPolicy({ readonlyFeatures: null });
    expect(policy.readonlyFeatures).toBeNull();
    const edit = await call(
      'billingPolicies.save',
      policyInput(policy.key, {
        name: 'Edited',
        graceDays: 0,
        shutDays: 0,
        reminderDays: [],
        expectedUpdatedAt: policy.updatedAt,
      }),
    );
    expect(edit.status, JSON.stringify(edit.data)).toBe(200);
    const edited = edit.data as Policy;
    expect(edited).toMatchObject({ key: policy.key, name: 'Edited', graceDays: 0, shutDays: 0 });
    expect(edited.reminderDays).toEqual([]);

    const stale = await call(
      'billingPolicies.save',
      policyInput(policy.key, { name: 'Late', expectedUpdatedAt: '2000-01-01T00:00:00.000Z' }),
    );
    expect(stale.status, JSON.stringify(stale.data)).toBe(409);
    expect(stale.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'stale' } });
    const twice = await call('billingPolicies.save', policyInput(policy.key));
    expect(twice.status).toBe(409);
    expect(twice.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'policy_exists' } });
    expect((await list()).find((p) => p.key === policy.key)?.name).toBe('Edited');
    const audit = await staffAuditRows(owner.staffId, `billing_policy:${policy.key}`);
    expect(audit).toHaveLength(2);
  });

  it('refuses an edit of a policy that does not exist', async () => {
    const res = await call(
      'billingPolicies.save',
      policyInput(testKey('t6b'), { expectedUpdatedAt: new Date().toISOString() }),
    );
    expect(issuesOf(res)).toEqual([{ path: 'key', code: 'unknown_policy' }]);
  });

  it('refuses what design 3.3 does not allow, with an issue per field, and writes nothing', async () => {
    const key = testKey('t6b');
    const cases: [Record<string, unknown>, string, string][] = [
      [{ key: 'Default' }, 'key', 'invalid_key'],
      [{ key: '-x' }, 'key', 'invalid_key'],
      [{ name: '' }, 'name', 'required'],
      [{ graceDays: -1 }, 'graceDays', 'out_of_range'],
      [{ graceDays: 366, shutDays: 400 }, 'graceDays', 'out_of_range'],
      [{ graceDays: 20, shutDays: 19 }, 'shutDays', 'out_of_range'],
      [{ shutDays: 731 }, 'shutDays', 'out_of_range'],
      [{ trialReadonlyDays: 366 }, 'trialReadonlyDays', 'out_of_range'],
      [{ trialReadonlyDays: -1 }, 'trialReadonlyDays', 'out_of_range'],
      [{ reminderDays: [0, 366] }, 'reminderDays.1', 'out_of_range'],
      [{ trialReminderDays: [-1] }, 'trialReminderDays.0', 'out_of_range'],
      [{ readonlyFeatures: ['core', 'no.such'] }, 'readonlyFeatures.1', 'unknown_feature'],
      [{ readonlyFeatures: ['admin.core'] }, 'readonlyFeatures.0', 'unknown_feature'],
      [{ expectedUpdatedAt: 'yesterday' }, 'expectedUpdatedAt', 'invalid_date'],
    ];
    for (const [over, path, code] of cases) {
      const res = await call('billingPolicies.save', policyInput(key, over));
      expect(issuesOf(res), JSON.stringify(over)).toContainEqual({ path, code });
    }
    // The bounds themselves are allowed.
    const edge = await newPolicy({
      graceDays: 365,
      shutDays: 730,
      trialReadonlyDays: 0,
      reminderDays: [0, 365],
      trialReminderDays: [365, 0],
      readonlyFeatures: [],
    });
    expect(edge).toMatchObject({ graceDays: 365, shutDays: 730, readonlyFeatures: [] });
    expect(await sql('select 1 from platform.billing_policy where key = $1', [key])).toEqual([]);
    expect(await staffAuditRows(owner.staffId, `billing_policy:${key}`)).toEqual([]);
  });

  it('edits default with the values it has; there is no procedure that removes a policy', async () => {
    // Two plans that name no policy follow `default`; the third names a policy of its own.
    const other = await newPolicy();
    const followers = [testKey('t6p'), testKey('t6p')].sort();
    const named = testKey('t6p');
    const mine = [...followers, named];
    madePlans.push(...mine);
    await sql(
      `insert into platform.plans (key, name, billing_policy)
       values ($1, 'Follows default', null), ($2, 'Follows default', null), ($3, 'Named', $4)`,
      [...followers, named, other.key],
    );
    const before = (await list()).find((p) => p.key === 'default') as Policy;
    const [stamp] = await sql<{ updated_at: string; updated_by: string | null }>(
      `select updated_at::text as updated_at, updated_by::text as updated_by
         from platform.billing_policy where key = 'default'`,
    );
    // The edit commits, but the shared row must look untouched to every other file (the migration
    // test reads `updated_by` null): the audit writer, which runs in the save's own transaction
    // after the update, reads the edited row and then puts the old stamp back.
    let inside: Record<string, unknown> | undefined;
    const restoring = staffApp({
      audit: async (entry, conn) => {
        await staffAudit(entry, conn);
        if (!conn || entry.target !== 'billing_policy:default') return;
        [inside] = await conn.query(
          `select name, grace_days, shut_days, updated_by::text as updated_by
             from platform.billing_policy where key = 'default'`,
        );
        await conn.query(
          `update platform.billing_policy set updated_at = $1::timestamptz, updated_by = $2::uuid
            where key = 'default'`,
          [stamp?.updated_at, stamp?.updated_by ?? null],
        );
      },
    });
    const res = await restoring.call(
      'billingPolicies.save',
      {
        key: 'default',
        name: before.name,
        graceDays: before.graceDays,
        shutDays: before.shutDays,
        trialReadonlyDays: before.trialReadonlyDays,
        reminderDays: before.reminderDays,
        trialReminderDays: before.trialReminderDays,
        readonlyFeatures: before.readonlyFeatures,
        expectedUpdatedAt: before.updatedAt,
      },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(inside).toEqual({
      name: before.name,
      grace_days: before.graceDays,
      shut_days: before.shutDays,
      updated_by: owner.staffId,
    });
    // `default` lists every plan of the shared database that names no policy, and other test files
    // add and remove some at any moment, also between two readings: of the plans, those made here
    // are compared, before the edit, in its answer and after it. Everything else is as it was.
    const { plans, ...saved } = res.data as Policy;
    const { plans: plansBefore, ...rest } = before;
    expect(saved).toEqual(rest);
    const plansAfter = (await list()).find((p) => p.key === 'default')?.plans ?? [];
    for (const listed of [plansBefore, plans, plansAfter]) {
      expect(listed.filter((key) => mine.includes(key))).toEqual(followers);
    }
    const audit = await staffAuditRows(owner.staffId, 'billing_policy:default');
    expect(audit.map((r) => r.action)).toEqual(['billingPolicies.save']);
    expect(
      procedurePaths(adminContract)
        .filter((p) => p.startsWith('billingPolicies.'))
        .sort(),
    ).toEqual(['billingPolicies.list', 'billingPolicies.save']);
  });

  it('shows the plans that name a policy', async () => {
    const policy = await newPolicy();
    const plan = testKey('t6p');
    madePlans.push(plan);
    const saved = await call('plans.save', {
      key: plan,
      name: 'Policy plan',
      description: {},
      public: false,
      sort: 0,
      seatMin: 1,
      seatMax: null,
      billingPolicy: policy.key,
      status: 'active',
    });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(saved.data).toMatchObject({ billingPolicy: policy.key });
    expect((await list()).find((p) => p.key === policy.key)?.plans).toEqual([plan]);
  });
});

describe('the audit row is part of the change', () => {
  it('a failing audit write leaves neither the policy nor a row', async () => {
    const failing = staffApp({
      reportError: () => {},
      audit: async (entry, conn) => {
        await staffAudit(entry, conn);
        throw new Error('audit store down');
      },
    });
    const key = testKey('t6b');
    madePolicies.push(key);
    expect(
      (await failing.call('billingPolicies.save', policyInput(key), owner.cookie)).status,
    ).toBe(500);
    expect(await sql('select 1 from platform.billing_policy where key = $1', [key])).toEqual([]);
    expect(await staffAuditRows(owner.staffId, `billing_policy:${key}`)).toEqual([]);

    const policy = await newPolicy();
    const edit = await failing.call(
      'billingPolicies.save',
      policyInput(policy.key, { name: 'Lost', expectedUpdatedAt: policy.updatedAt }),
      owner.cookie,
    );
    expect(edit.status).toBe(500);
    expect((await list()).find((p) => p.key === policy.key)).toEqual(policy);
  });
});

describe('permissions', () => {
  it('tenants.read without plans.write lists policies but cannot save one (403)', async () => {
    expect((await list(support)).length).toBeGreaterThan(0);
    const key = testKey('t6b');
    const res = await call('billingPolicies.save', policyInput(key), support);
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(await sql('select 1 from platform.billing_policy where key = $1', [key])).toEqual([]);
  });
});
