// `overrides.*` and `tenantConfig.*` of the staff API (step S074): switching one feature of a
// tenant off and on again, an override for a key the plan lacks, the grace period (the lock date and
// the days left are computed by `overrides.get`), plan and limit changes, the permissions, the audit
// rows, and the tenant's own configuration edited by staff with the staff id in its audit log. A
// test that looks at the client server moves its clock past the 30 s cache of the tenant state.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ROLES_PER_USER_KEY, rolesPerUserLimit } from '@erp/permissions';
import { DEFAULT_WORKFLOW_LIMITS, workflowLimitsOf } from '@erp/server';
import { testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  ADMIN_ROLE,
  auditRows,
  COMPANY,
  COMPANY_FIELDS,
  crmWorkspace,
  ensureFeatures,
  SALES_ROLE,
  staffAuditRows,
  unique,
  type Workspace,
} from './support.ts';

const DAY = 86_400_000;
const CACHE_MS = 30_000;

const staff = staffApp();
let clock = Date.now();
/** The client API; its tenant-state cache runs on `clock`. */
const client = testApp({ now: () => clock });
const pastCache = (): void => {
  clock += CACHE_MS + 1_000;
};

interface Overrides {
  tenantId: string;
  planKey: string;
  settingPreset?: string | null;
  features: {
    key: string;
    inPlan: boolean;
    override: boolean | null;
    enabled: boolean;
    source: string;
  }[];
  limits: { key: string; plan: number | null; override: number | null; effective: number }[];
  billing: {
    state: string;
    pastDueSince: string | null;
    graceDays: number;
    graceUntil: string | null;
    lockAt: string | null;
    daysLeft: number | null;
    locked: boolean;
    shutDays: number;
    shutUntil: string | null;
    stage: string;
    restrictedAt: string | null;
    shutAt: string | null;
  };
}
interface Me {
  features: string[];
}

let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  await ensureFeatures('workflows.core');
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const get = async (tenantId: string): Promise<Overrides> => {
  const res = await call('overrides.get', { tenantId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Overrides;
};
const feature = (o: Overrides, key: string) => o.features.find((f) => f.key === key);
const setFeature = (tenantId: string, key: string, enabled: boolean | null) =>
  call('overrides.setFeature', { tenantId, key, enabled });

describe('features', () => {
  let ws: Workspace;
  const as = () => client.as(ws.session, ws.host);
  const featuresOfMe = async () => ((await as().call('me.get')).data as Me).features;

  beforeAll(async () => {
    ws = await crmWorkspace();
  });

  it('switching builder off makes its procedures 404 and removes it from me.get within the cache time', async () => {
    expect(await featuresOfMe()).toContain('builder');
    expect((await as().call('builder.draftGet')).status).toBe(200);

    const off = await setFeature(ws.tenantId, 'builder', false);
    expect(off.status, JSON.stringify(off.data)).toBe(200);
    const after = await get(ws.tenantId);
    expect(feature(after, 'builder')).toMatchObject({
      inPlan: true,
      override: false,
      enabled: false,
      source: 'override_off',
    });
    expect(feature(after, 'core')).toMatchObject({ enabled: true, source: 'plan' });

    pastCache();
    expect(await featuresOfMe()).not.toContain('builder');
    expect(await featuresOfMe()).toContain('core');
    for (const [name, input] of [
      ['builder.draftGet', {}],
      ['builder.versions', {}],
      ['builder.draftDiscard', { expectedRev: 0 }],
      ['builder.publish', { baseVersion: 1, expectedRev: 0 }],
      ['builder.rollback', { toVersion: 1 }],
    ] as [string, unknown][]) {
      expect((await as().call(name, input)).status, name).toBe(404);
    }

    // Removing the override puts the plan's answer back.
    expect((await setFeature(ws.tenantId, 'builder', null)).status).toBe(200);
    expect(feature(await get(ws.tenantId), 'builder')).toMatchObject({
      override: null,
      enabled: true,
      source: 'plan',
    });
    pastCache();
    expect(await featuresOfMe()).toContain('builder');
    expect((await as().call('builder.draftGet')).status).toBe(200);
  });

  it('an override on for a key the plan lacks turns it on', async () => {
    const planKey = unique('plan');
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [planKey]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        planKey,
        'core',
      ]);
    });
    const plain = await crmWorkspace(planKey);
    const mine = () => client.as(plain.session, plain.host);
    const features = async () => ((await mine().call('me.get')).data as Me).features;

    const before = await get(plain.tenantId);
    expect(feature(before, 'builder')).toMatchObject({
      inPlan: false,
      enabled: false,
      source: 'plan',
    });
    expect(await features()).not.toContain('builder');

    expect((await setFeature(plain.tenantId, 'builder', true)).status).toBe(200);
    expect(feature(await get(plain.tenantId), 'builder')).toMatchObject({
      inPlan: false,
      override: true,
      enabled: true,
      source: 'override_on',
    });
    pastCache();
    expect(await features()).toContain('builder');
    expect((await mine().call('builder.draftGet')).status).toBe(200);
  });

  it('refuses an unknown feature, the staff feature and a malformed tenant id', async () => {
    for (const key of ['no.such.feature', 'admin.core']) {
      const res = await setFeature(ws.tenantId, key, true);
      expect(res.status, key).toBe(422);
      expect(JSON.stringify(res.data)).toContain('unknown_feature');
    }
    expect((await setFeature('not-an-id', 'builder', true)).status).toBe(422);
    expect((await setFeature(newId(), 'builder', true)).status).toBe(404);
    expect((await call('overrides.get', { tenantId: newId() })).status).toBe(404);
  });
});

describe('plan and limits', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
  });

  it('changes the plan of the tenant and refuses an unknown one', async () => {
    const planKey = unique('plan');
    await withConn('migrator', 'platform', (c) =>
      c.query("insert into platform.plans (key, name) values ($1, 'Second')", [planKey]),
    );
    const res = await call('overrides.setPlan', { tenantId: ws.tenantId, planKey });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await get(ws.tenantId)).toMatchObject({ planKey });
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query('select plan_key from platform.tenants where id = $1::uuid', [ws.tenantId]),
    );
    expect(row?.plan_key).toBe(planKey);
    const bad = await call('overrides.setPlan', { tenantId: ws.tenantId, planKey: 'nope' });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.data)).toContain('unknown_plan');
  });

  it('puts no workspace on a retired plan, also one retired at that moment; one on it may stay', async () => {
    const retired = `ret_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const sql = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    const planOf = async () =>
      (await sql('select plan_key from platform.tenants where id = $1::uuid', [ws.tenantId]))[0]
        ?.plan_key as string;
    const before = await planOf();
    const set = (planKey: string) => call('overrides.setPlan', { tenantId: ws.tenantId, planKey });
    const refused = async (answer: ReturnType<typeof set>) => {
      const res = await answer;
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        data: { issues: [{ path: 'planKey', code: 'plan_retired' }] },
      });
      expect(await planOf()).toBe(before);
    };
    await sql(`insert into platform.plans (key, name, status) values ($1, 'Old', 'retired')`, [
      retired,
    ]);
    try {
      await refused(set(retired));
      // Retired while the change is under way: it waits for that and finds the plan retired.
      await sql(`update platform.plans set status = 'active' where key = $1`, [retired]);
      let asked: ReturnType<typeof set> | undefined;
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await c.query(`update platform.plans set status = 'retired' where key = $1`, [retired]);
        asked = set(retired);
        await vi.waitFor(async () => {
          const waiting = await c.query(
            'select 1 from pg_stat_activity a where pg_backend_pid() = any(pg_blocking_pids(a.pid))',
          );
          expect(waiting.length).toBeGreaterThan(0);
        }, 5_000);
        await c.query('commit');
      });
      await refused(asked as ReturnType<typeof set>);
      // On it already: saying so again changes nothing and is no fault.
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        ws.tenantId,
        retired,
      ]);
      expect((await set(retired)).status).toBe(200);
    } finally {
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        ws.tenantId,
        before,
      ]);
      await sql('delete from platform.plans where key = $1', [retired]);
    }
    // Longer than the wait for the lock, so that a failure still cleans up.
  }, 15_000);

  it('sets and removes a limit', async () => {
    const key = 'projects';
    const set = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: 7 });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toMatchObject({
      override: 7,
      effective: 7,
    });
    const runtime = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(runtime?.limits[key]).toBe(7);
    expect(
      (await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: null })).status,
    ).toBe(200);
    expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toBeUndefined();
    for (const bad of [
      { key: 'Bad Key', value: 1 },
      { key, value: -1 },
    ]) {
      expect((await call('overrides.setLimit', { tenantId: ws.tenantId, ...bad })).status).toBe(
        422,
      );
    }
  });

  it('an AI allowance raised for a while, used and lowered again, by an override, the plan and its limit: the use is noted inside it at each change (T06DR03)', async () => {
    const { tenantId } = await crmWorkspace();
    const planKey = unique('plan');
    const month = new Date().toISOString().slice(0, 8);
    const sql = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    const use = (value: number) =>
      sql(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::date, 'ai_tokens', $3::int8)
         on conflict (tenant_id, day, metric) do update set value = excluded.value`,
        [tenantId, `${month}01`, value],
      );
    const row = async () =>
      (
        await sql(
          `select allowance::int as allowance, owed::int as owed from platform.meter_reports
            where tenant_id = $1::uuid`,
          [tenantId],
        )
      )[0];
    const done = async (path: string, input: Record<string, unknown>) => {
      const res = await call(path, input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    await sql(
      `insert into platform.plans (key, name, limits)
       values ($1, 'Billed beyond', '{"ai.overage": 1, "ai.tokens_month": 100}')`,
      [planKey],
    );
    const { planKey: before } = await get(tenantId);
    await done('overrides.setPlan', { tenantId, planKey });
    expect(await row()).toEqual({ allowance: 100, owed: 0 });
    const key = 'ai.tokens_month';
    await done('overrides.setLimit', { tenantId, key, value: 1000 });
    await use(900);
    await done('overrides.setLimit', { tenantId, key, value: null });
    expect(await row()).toEqual({ allowance: 100, owed: 0 });
    await done('plans.setLimit', { key: planKey, limitKey: key, value: 2000 });
    await use(1900);
    await done('plans.setLimit', { key: planKey, limitKey: key, value: 100 });
    expect(await row()).toEqual({ allowance: 100, owed: 0 });
    await use(1930);
    await done('overrides.setPlan', { tenantId, planKey: before });
    expect(await row()).toEqual({ allowance: null, owed: 30 });
  });

  it('sets a limit above 2 GiB: a storage.bytes quota of 10 GiB is kept whole (T06CS04)', async () => {
    const key = 'storage.bytes';
    const value = 10_737_418_240;
    const set = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toMatchObject({
      override: value,
      effective: value,
    });
    const runtime = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(runtime?.limits[key]).toBe(value);
    expect(
      (await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: null })).status,
    ).toBe(200);
    expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toBeUndefined();
  });

  it('sets the four workflow limits, whose camelCase keys workflowLimitsOf then reads (T08ES02)', async () => {
    const values = {
      'workflows.runsPerMonth': 10_000,
      'workflows.callsPerMonth': 9_000,
      'workflows.emailsPerDay': 400,
      'workflows.active': 75,
    };
    for (const [key, value] of Object.entries(values)) {
      const set = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value });
      expect(set.status, JSON.stringify(set.data)).toBe(200);
      expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toMatchObject({
        override: value,
        effective: value,
      });
    }
    const runtime = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(workflowLimitsOf(runtime?.limits ?? {})).toEqual({
      runsPerMonth: 10_000,
      callsPerMonth: 9_000,
      emailsPerDay: 400,
      active: 75,
    });
    // 0 is a value, not "unset": it allows none, for staff and for the server alike.
    for (const key of Object.keys(values)) {
      const none = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: 0 });
      expect(none.status, JSON.stringify(none.data)).toBe(200);
      expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toMatchObject({
        override: 0,
        effective: 0,
      });
    }
    const zero = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(workflowLimitsOf(zero?.limits ?? {})).toEqual({
      runsPerMonth: 0,
      callsPerMonth: 0,
      emailsPerDay: 0,
      active: 0,
    });
    for (const key of Object.keys(values)) {
      expect(
        (await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: null })).status,
      ).toBe(200);
    }
    const after = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(workflowLimitsOf(after?.limits ?? {})).toEqual(DEFAULT_WORKFLOW_LIMITS);
    // Still refused: an upper-case first letter (of the key or of a segment), a space, an empty
    // segment, and a key over 64 characters.
    for (const key of [
      'Workflows.runsPerMonth',
      'workflows.RunsPerMonth',
      'workflows.runs PerMonth',
      'workflows .runsPerMonth',
      'workflows..runsPerMonth',
      '.workflows',
      'workflows.',
      '',
      `w${'a'.repeat(64)}`,
    ]) {
      const res = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: 1 });
      expect(res.status, key).toBe(422);
      expect(JSON.stringify(res.data), key).toContain('invalid_key');
    }
    // 64 characters is still allowed.
    const longest = `w${'a'.repeat(63)}`;
    expect(
      (await call('overrides.setLimit', { tenantId: ws.tenantId, key: longest, value: 1 })).status,
    ).toBe(200);
    expect(
      (await call('overrides.setLimit', { tenantId: ws.tenantId, key: longest, value: null }))
        .status,
    ).toBe(200);
  });

  it('sets a limit whose key has a capital letter: roles.perUser reaches members.setRoles (T12CS08)', async () => {
    const key = ROLES_PER_USER_KEY;
    // A tenant of its own: the plan of `ws` was changed above.
    const ws = await crmWorkspace();
    const setRoles = (roleIds: string[]) =>
      client
        .as(ws.session, ws.host)
        .call('members.setRoles', { userId: ws.session.userId, roleIds });
    // The default of 200 holds: two roles are accepted.
    expect((await setRoles([ADMIN_ROLE, SALES_ROLE])).status).toBe(200);

    const set = await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: 1 });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect((await get(ws.tenantId)).limits.find((l) => l.key === key)).toMatchObject({
      override: 1,
      effective: 1,
    });
    const runtime = await platformApi('admin').tenant_runtime(ws.tenantId);
    expect(rolesPerUserLimit(runtime?.limits)).toBe(1);
    pastCache();
    const refused = await setRoles([ADMIN_ROLE, SALES_ROLE]);
    expect([refused.status, JSON.stringify(refused.data)]).toEqual([
      422,
      expect.stringContaining('out_of_range'),
    ]);
    expect((await setRoles([ADMIN_ROLE])).status).toBe(200);

    // Removing the override puts the default back.
    expect(
      (await call('overrides.setLimit', { tenantId: ws.tenantId, key, value: null })).status,
    ).toBe(200);
    pastCache();
    expect((await setRoles([ADMIN_ROLE, SALES_ROLE])).status).toBe(200);
    expect((await setRoles([ADMIN_ROLE])).status).toBe(200);

    // The other fair-use keys are written the same way.
    for (const other of ['config.rolesPerItem', 'org.unitsPerUser', 'email.perDay']) {
      const res = await call('overrides.setLimit', { tenantId: ws.tenantId, key: other, value: 9 });
      expect([other, res.status]).toEqual([other, 200]);
      expect(
        (await call('overrides.setLimit', { tenantId: ws.tenantId, key: other, value: null }))
          .status,
      ).toBe(200);
    }
    for (const bad of [
      'Roles.perUser',
      'roles perUser',
      'roles-perUser',
      '.roles',
      `a${'B'.repeat(64)}`,
    ]) {
      const res = await call('overrides.setLimit', { tenantId: ws.tenantId, key: bad, value: 1 });
      expect([bad, res.status, JSON.stringify(res.data)]).toEqual([
        bad,
        422,
        expect.stringContaining('invalid_key'),
      ]);
    }
  });
});

describe('the settings preset of a workspace (TUI08S02)', () => {
  it('is null, then the assigned name, then null again; support reads it; setStage answers it too', async () => {
    const [ws, other] = await Promise.all([crmWorkspace(), crmWorkspace()]);
    const assign = (preset: string | null) =>
      call('staff.settingPresets.assign', { tenantId: ws.tenantId, preset });
    expect(await get(ws.tenantId)).toHaveProperty('settingPreset', null);

    const preset = unique('preset-');
    expect((await assign(preset)).status).toBe(200);
    expect(await get(ws.tenantId)).toHaveProperty('settingPreset', preset);
    expect((await call('overrides.get', { tenantId: ws.tenantId }, support)).data).toHaveProperty(
      'settingPreset',
      preset,
    );
    const staged = await call('overrides.setStage', { tenantId: ws.tenantId, graceDays: 20 });
    expect(staged.status, JSON.stringify(staged.data)).toBe(200);
    expect(staged.data).toHaveProperty('settingPreset', preset);
    // Another workspace keeps its plan's preset.
    expect(await get(other.tenantId)).toHaveProperty('settingPreset', null);

    expect((await assign(null)).status).toBe(200);
    // The overrides row stays, its preset is gone.
    expect(await get(ws.tenantId)).toHaveProperty('settingPreset', null);
  });
});

describe('the grace period', () => {
  let ws: Workspace;
  /** Puts the start of the overdue payment `days` days back (the row exists after the first call). */
  const pastDue = async (days: number) => {
    await platformApi('migrator').billing_set_past_due(ws.tenantId, new Date());
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenant_billing set past_due_since = $2 where tenant_id = $1::uuid', [
        ws.tenantId,
        new Date(Date.now() - days * DAY),
      ]),
    );
  };
  beforeAll(async () => {
    ws = await crmWorkspace();
  });

  it('shows nothing before a payment is overdue', async () => {
    expect((await get(ws.tenantId)).billing).toMatchObject({
      state: 'ok',
      pastDueSince: null,
      lockAt: null,
      daysLeft: null,
      graceDays: 14,
      locked: false,
    });
  });

  it('graceDays and graceUntil each move the lock date and the days left', async () => {
    await pastDue(3);
    const base = (await get(ws.tenantId)).billing;
    expect(base).toMatchObject({ state: 'grace', graceDays: 14, graceUntil: null, daysLeft: 11 });
    const past = new Date(base.pastDueSince as string).getTime();
    expect(new Date(base.lockAt as string).getTime()).toBe(past + 14 * DAY);

    const days = await call('overrides.setGrace', { tenantId: ws.tenantId, graceDays: 20 });
    expect(days.status, JSON.stringify(days.data)).toBe(200);
    const longer = (await get(ws.tenantId)).billing;
    expect(longer).toMatchObject({ graceDays: 20, daysLeft: 17, state: 'grace' });
    expect(new Date(longer.lockAt as string).getTime()).toBe(past + 20 * DAY);

    const until = new Date(Date.now() + 5 * DAY).toISOString();
    const set = await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: until });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    const fixed = (await get(ws.tenantId)).billing;
    expect(fixed).toMatchObject({ graceDays: 20, graceUntil: until, lockAt: until, daysLeft: 5 });

    // Removing the date returns to the days.
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: null });
    expect((await get(ws.tenantId)).billing).toMatchObject({ graceUntil: null, daysLeft: 17 });
  });

  it('a lock is lifted by a later date and set again by an earlier one', async () => {
    await pastDue(30);
    expect((await get(ws.tenantId)).billing).toMatchObject({
      state: 'shut',
      stage: 'shut',
      locked: true,
      daysLeft: 0,
    });
    const until = new Date(Date.now() + 2 * DAY).toISOString();
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: until });
    expect((await get(ws.tenantId)).billing).toMatchObject({
      state: 'grace',
      locked: false,
      daysLeft: 2,
    });
    const earlier = new Date(Date.now() - DAY).toISOString();
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: earlier });
    // Past the grace date but before the shut date: read-only, not shut.
    expect((await get(ws.tenantId)).billing).toMatchObject({
      state: 'restricted',
      stage: 'restricted',
      locked: false,
      daysLeft: 0,
    });
  });

  it('shutDays and shutUntil move the shut date and the stage; null removes shutUntil', async () => {
    await pastDue(20);
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: null, graceDays: 14 });
    const base = (await get(ws.tenantId)).billing;
    const past = new Date(base.pastDueSince as string).getTime();
    expect(base).toMatchObject({ stage: 'restricted', shutDays: 30, shutUntil: null });
    expect(new Date(base.restrictedAt as string).getTime()).toBe(past + 14 * DAY);
    expect(new Date(base.shutAt as string).getTime()).toBe(past + 30 * DAY);
    // The tenant detail calls a workspace locked only once it is shut, not while read-only.
    const detailLocked = async () =>
      (
        (await call('tenants.get', { tenantId: ws.tenantId })).data as {
          billing: { locked: boolean };
        }
      ).billing.locked;
    expect(await detailLocked()).toBe(false);

    // A shorter shut period shuts the workspace.
    const days = await call('overrides.setGrace', { tenantId: ws.tenantId, shutDays: 18 });
    expect(days.status, JSON.stringify(days.data)).toBe(200);
    const short = (await get(ws.tenantId)).billing;
    expect(short).toMatchObject({ stage: 'shut', state: 'shut', locked: true, shutDays: 18 });
    expect(new Date(short.shutAt as string).getTime()).toBe(past + 18 * DAY);
    expect((days.data as Overrides).billing.shutDays).toBe(18);
    expect(await detailLocked()).toBe(true);

    // A fixed date wins over the days, and grace fields stay as they were.
    const until = new Date(Date.now() + 5 * DAY).toISOString();
    await call('overrides.setGrace', { tenantId: ws.tenantId, shutUntil: until });
    const fixed = (await get(ws.tenantId)).billing;
    expect(fixed).toMatchObject({ stage: 'restricted', shutUntil: until, shutAt: until });
    expect(fixed.graceDays).toBe(14);

    // Removing the date returns to the days.
    await call('overrides.setGrace', { tenantId: ws.tenantId, shutUntil: null });
    expect((await get(ws.tenantId)).billing).toMatchObject({ shutUntil: null, stage: 'shut' });
    await call('overrides.setGrace', { tenantId: ws.tenantId, shutDays: 30 });
  });

  it('a grace extension moves the stage back to past due', async () => {
    await pastDue(20);
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: null });
    expect((await get(ws.tenantId)).billing.stage).toBe('restricted');
    await call('overrides.setGrace', {
      tenantId: ws.tenantId,
      graceUntil: new Date(Date.now() + DAY).toISOString(),
    });
    expect((await get(ws.tenantId)).billing).toMatchObject({ stage: 'past_due', state: 'grace' });
  });

  it('shutDays and shutUntil are written to the audit log', async () => {
    const target = `tenant:${ws.tenantId}`;
    const before = (await staffAuditRows(owner.staffId, target)).length;
    await call('overrides.setGrace', { tenantId: ws.tenantId, shutDays: 40 });
    await call('overrides.setGrace', {
      tenantId: ws.tenantId,
      shutUntil: new Date(Date.now() + 9 * DAY).toISOString(),
    });
    const rows = await staffAuditRows(owner.staffId, target);
    expect(rows.length).toBe(before + 2);
    expect(JSON.parse(String(rows.at(-2)?.detail)).input).toMatchObject({ shutDays: 40 });
    await call('overrides.setGrace', { tenantId: ws.tenantId, shutUntil: null, shutDays: 30 });
  });

  it('the client server follows the override within its cache time', async () => {
    await pastDue(30);
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceUntil: null });
    pastCache();
    expect(
      ((await client.as(ws.session, ws.host).call('me.get')).data as { locked: boolean }).locked,
    ).toBe(true);
    await call('overrides.setGrace', {
      tenantId: ws.tenantId,
      graceUntil: new Date(Date.now() + 3 * DAY).toISOString(),
    });
    pastCache();
    expect(
      ((await client.as(ws.session, ws.host).call('me.get')).data as { locked: boolean }).locked,
    ).toBe(false);
  });

  it('refuses a call without a value and a bad date', async () => {
    const none = await call('overrides.setGrace', { tenantId: ws.tenantId });
    expect(none.status).toBe(422);
    const bad = await call('overrides.setGrace', {
      tenantId: ws.tenantId,
      graceUntil: 'tomorrow-ish',
    });
    expect(bad.status).toBe(422);
    const huge = await call('overrides.setGrace', { tenantId: ws.tenantId, graceDays: 100000 });
    expect(huge.status).toBe(422);
    expect(
      (await call('overrides.setGrace', { tenantId: ws.tenantId, shutDays: 100000 })).status,
    ).toBe(422);
    expect((await call('overrides.setGrace', { tenantId: ws.tenantId, shutDays: -1 })).status).toBe(
      400,
    );
    expect(
      (await call('overrides.setGrace', { tenantId: ws.tenantId, shutUntil: 'soon' })).status,
    ).toBe(422);
  });
});

describe('permissions and audit', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
  });

  it('support may read and change the grace period, and nothing else', async () => {
    expect((await call('overrides.get', { tenantId: ws.tenantId }, support)).status).toBe(200);
    expect(
      (await call('overrides.setGrace', { tenantId: ws.tenantId, graceDays: 30 }, support)).status,
    ).toBe(200);
    const denied: [string, unknown][] = [
      ['overrides.setPlan', { tenantId: ws.tenantId, planKey: 'standard' }],
      ['overrides.setFeature', { tenantId: ws.tenantId, key: 'builder', enabled: false }],
      ['overrides.setLimit', { tenantId: ws.tenantId, key: 'projects', value: 1 }],
      ['tenantConfig.draftGet', { tenantId: ws.tenantId }],
      ['tenantConfig.versions', { tenantId: ws.tenantId }],
    ];
    for (const [name, input] of denied) {
      expect((await call(name, input, support)).status, name).toBe(403);
    }
    expect(feature(await get(ws.tenantId), 'builder')?.override).toBeNull();
  });

  it('every change leaves a staff_audit row with the staff id and the tenant', async () => {
    const target = `tenant:${ws.tenantId}`;
    await setFeature(ws.tenantId, 'builder', false);
    await call('overrides.setLimit', { tenantId: ws.tenantId, key: 'projects', value: 3 });
    await call('overrides.setGrace', { tenantId: ws.tenantId, graceDays: 21 }, support);
    const rows = await staffAuditRows(owner.staffId, target);
    expect(rows.map((r) => r.action)).toEqual(['overrides.setFeature', 'overrides.setLimit']);
    expect(JSON.parse(String(rows[0]?.detail)).input).toMatchObject({
      key: 'builder',
      enabled: false,
    });
    // The first test of this block made the other `setGrace` row.
    expect((await staffAuditRows(support.staffId, target)).map((r) => r.action)).toEqual([
      'overrides.setGrace',
      'overrides.setGrace',
    ]);
    // A read and a refused call leave no row.
    await call('overrides.get', { tenantId: ws.tenantId });
    await call('overrides.setFeature', { tenantId: ws.tenantId, key: 'nope', enabled: true });
    expect(await staffAuditRows(owner.staffId, target)).toHaveLength(2);
  });
});

describe('the tenant configuration edited by staff', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
  });

  const field = (key: string) => ({
    op: 'add' as const,
    object: {
      id: newId(),
      kind: 'field' as const,
      key,
      body: { typeId: COMPANY, type: 'text', name: { en: key }, order: 900 },
    },
  });

  it('edits, publishes and rolls back, with the staff id in the tenant audit log', async () => {
    const start = (await call('tenantConfig.draftGet', { tenantId: ws.tenantId })).data as {
      draft: { rev: number; baseVersion: number; open: boolean };
      layers: unknown[];
    };
    expect(start.layers.length).toBeGreaterThan(0);
    const applied = await call('tenantConfig.draftApply', {
      tenantId: ws.tenantId,
      expectedRev: start.draft.rev,
      ops: [field('x_staff_note')],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as { rev: number; open: boolean };
    expect(view.open).toBe(true);

    const stale = await call('tenantConfig.draftApply', {
      tenantId: ws.tenantId,
      expectedRev: start.draft.rev,
      ops: [field('x_other')],
    });
    expect(stale.status).toBe(409);

    const published = await call('tenantConfig.publish', {
      tenantId: ws.tenantId,
      baseVersion: start.draft.baseVersion,
      expectedRev: view.rev,
      note: 'by staff',
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    const version = (published.data as { version: number }).version;

    const versions = (await call('tenantConfig.versions', { tenantId: ws.tenantId })).data as {
      versions: { version: number; source: string }[];
    };
    expect(versions.versions[0]).toMatchObject({ version, source: 'publish' });
    const back = await call('tenantConfig.rollback', { tenantId: ws.tenantId, toVersion: 1 });
    expect(back.status, JSON.stringify(back.data)).toBe(200);

    const rows = await auditRows(
      ws.tenantId,
      `object_kind = 'config' and action in ('config.publish', 'config.rollback')`,
    );
    expect(rows.map((r) => r.action)).toEqual(['config.publish', 'config.rollback']);
    for (const row of rows) {
      expect(row.staff_id).toBe(owner.staffId);
      expect(row.user_id).toBeNull();
    }
    const staffRows = await staffAuditRows(owner.staffId, `tenant:${ws.tenantId}`);
    expect(staffRows.map((r) => r.action)).toEqual([
      'tenantConfig.draftApply',
      'tenantConfig.publish',
      'tenantConfig.rollback',
    ]);

    // A draft that is opened and then dropped.
    const open = (await call('tenantConfig.draftGet', { tenantId: ws.tenantId })).data as {
      draft: { rev: number };
    };
    const second = await call('tenantConfig.draftApply', {
      tenantId: ws.tenantId,
      expectedRev: open.draft.rev,
      ops: [field('x_dropped')],
    });
    const discard = await call('tenantConfig.draftDiscard', {
      tenantId: ws.tenantId,
      expectedRev: (second.data as { rev: number }).rev,
    });
    expect(discard.status, JSON.stringify(discard.data)).toBe(200);
    expect((discard.data as { open: boolean }).open).toBe(false);
  });

  it('lets staff change objects of every kind, which the tenant handler judges by grant', async () => {
    const start = (await call('tenantConfig.draftGet', { tenantId: ws.tenantId })).data as {
      draft: { rev: number };
    };
    const id = () => newId();
    const ops = [
      field('x_staff_kinds'),
      {
        op: 'add',
        object: {
          id: id(),
          kind: 'record_type',
          key: 'x_staff_type',
          body: { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' },
        },
      },
      {
        op: 'add',
        object: {
          id: id(),
          kind: 'nav_item',
          key: 'x_staff_nav',
          body: { label: { en: 'N' }, order: 1 },
        },
      },
      {
        op: 'add',
        object: {
          id: id(),
          kind: 'page',
          key: 'x_staff_page',
          body: {
            title: { en: 'P' },
            params: [],
            vars: [],
            root: { id: id(), type: 'text', v: 1, settings: {} },
          },
        },
      },
      {
        op: 'add',
        object: {
          id: id(),
          kind: 'role',
          key: 'x_staff_role',
          body: { name: { en: 'R' }, grants: {}, rules: {} },
        },
      },
    ];
    const applied = await call('tenantConfig.draftApply', {
      tenantId: ws.tenantId,
      expectedRev: start.draft.rev,
      ops,
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const discard = await call('tenantConfig.draftDiscard', {
      tenantId: ws.tenantId,
      expectedRev: (applied.data as { rev: number }).rev,
    });
    expect(discard.status, JSON.stringify(discard.data)).toBe(200);
  });

  it("judges a workflow by the tenant's own features, though staff hold every grant (part 8, 2.29)", async () => {
    const workflow = (trigger: Record<string, unknown>) => {
      const step = newId();
      const objectId = newId();
      return {
        op: 'add' as const,
        object: {
          id: objectId,
          kind: 'workflow' as const,
          key: `x_staff_wf_${objectId.slice(-8)}`,
          body: {
            name: { en: 'W' },
            enabled: true,
            start: step,
            trigger,
            runAs: { kind: 'role', roleId: ADMIN_ROLE },
            steps: [{ id: step, type: 'notify', to: { roles: [ADMIN_ROLE] }, title: { en: 'T' } }],
          },
        },
      };
    };
    const record = { kind: 'record', typeId: COMPANY, on: ['created'] };
    const schedule = { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' };
    const apply = async (ops: unknown[]) => {
      const start = (await call('tenantConfig.draftGet', { tenantId: ws.tenantId })).data as {
        draft: { rev: number };
      };
      return call('tenantConfig.draftApply', {
        tenantId: ws.tenantId,
        expectedRev: start.draft.rev,
        ops,
      });
    };
    /** Refused at one operation; the issue names the key it needs, which staff may switch on. */
    const featureOffAt = (res: { status: number; data: unknown }, index: number, key: string) => {
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        data: { issues: [{ path: `ops.${index}`, code: 'feature_off', message: key }] },
      });
    };
    try {
      // The plan holds no workflow key.
      featureOffAt(
        await apply([field('x_staff_before_wf'), workflow(record)]),
        1,
        'workflows.core',
      );
      expect((await setFeature(ws.tenantId, 'workflows.core', true)).status).toBe(200);
      // `workflows.core` alone: a schedule trigger still needs its own key.
      featureOffAt(await apply([workflow(schedule)]), 0, 'workflows.schedule');
      const applied = await apply([workflow(record)]);
      expect(applied.status, JSON.stringify(applied.data)).toBe(200);
      const discard = await call('tenantConfig.draftDiscard', {
        tenantId: ws.tenantId,
        expectedRev: (applied.data as { rev: number }).rev,
      });
      expect(discard.status, JSON.stringify(discard.data)).toBe(200);
    } finally {
      await setFeature(ws.tenantId, 'workflows.core', null);
    }
  });

  it('works for a tenant whose plan lacks the builder, and refuses a bad op and an unknown tenant', async () => {
    await setFeature(ws.tenantId, 'builder', false);
    const draft = await call('tenantConfig.draftGet', { tenantId: ws.tenantId });
    expect(draft.status).toBe(200);
    const bad = await call('tenantConfig.draftApply', {
      tenantId: ws.tenantId,
      expectedRev: 0,
      ops: [{ op: 'remove', id: newId() }],
    });
    expect([409, 422]).toContain(bad.status);
    expect((await call('tenantConfig.draftGet', { tenantId: newId() })).status).toBe(404);
    expect((await call('tenantConfig.draftGet', { tenantId: 'x' })).status).toBe(422);
    expect(COMPANY_FIELDS.name).toBeTruthy();
  });
});
