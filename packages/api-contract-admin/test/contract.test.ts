// The staff contract: its groups, `contractToJson`, and the rule that every procedure names
// `admin.core` and one permission of the seeded roles.
import { oc } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ALERT_NOTE_MAX,
  ALERT_NOTE_MIN,
  adminContract,
  alertSchema,
  contractToJson,
  keptDataSchema,
  overridesSchema,
  permissionProblems,
  procedurePaths,
  ROLE_VOCABULARY,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  subscriptionEndSchema,
  tenantDetailSchema,
} from '../src/index.ts';

const inputOf = (procedure: unknown): z.ZodType =>
  (procedure as { '~orpc': { inputSchema: z.ZodType } })['~orpc'].inputSchema;
const jobFailuresInput = inputOf(adminContract.jobs.failures);

describe('staff contract', () => {
  it('has the groups staff, staffRoles, staffUsers, tenants, templates, upgrades, tenantConfig, overrides, support, signin, audit, usage, limits, recordStorage, recordTypeMoves, totalsRollups, reporting, credits, jobs, connectorTypes, emailOps, tenantRestore, plans, billingPolicies, trials, fleet, alerts, isolation, databases, design, advertisingFunds, assistantSwitch, personalSwitch, lifecycle, rollouts, changeSets, experiments, finder, advertisingManagers, payments, automations and views', () => {
    expect(Object.keys(adminContract).sort()).toEqual(
      [
        'advertisingFunds',
        'advertisingManagers',
        'alerts',
        'assistantSwitch',
        'audit',
        'automations',
        'billingPolicies',
        'changeSets',
        'connectorTypes',
        'credits',
        'databases',
        'design',
        'emailOps',
        'experiments',
        'finder',
        'fleet',
        'isolation',
        'jobs',
        'lifecycle',
        'limits',
        'overrides',
        'payments',
        'personalSwitch',
        'plans',
        'recordStorage',
        'recordTypeMoves',
        'totalsRollups',
        'reporting',
        'rollouts',
        'signin',
        'staff',
        'staffRoles',
        'staffUsers',
        'support',
        'templates',
        'tenantConfig',
        'tenantRestore',
        'tenants',
        'trials',
        'upgrades',
        'usage',
        'views',
      ].sort(),
    );
    expect(procedurePaths(adminContract)).toContain('staff.me');
    expect(procedurePaths(adminContract)).toEqual(
      expect.arrayContaining(['staffRoles.list', 'staffRoles.save', 'staffRoles.remove']),
    );
    expect(procedurePaths(adminContract)).toEqual(
      expect.arrayContaining([
        'staffUsers.list',
        'staffUsers.add',
        'staffUsers.setRole',
        'staffUsers.setDisabled',
        'staffUsers.openEnrolment',
      ]),
    );
  });

  it('contractToJson describes every procedure with its meta, and is stable', () => {
    const json = contractToJson(adminContract);
    expect(json.format).toBe(1);
    expect(json.procedures.length).toBe(procedurePaths(adminContract).length);
    for (const p of json.procedures) {
      // Only a view says what it does; test/views.test.ts holds the others to what they were.
      const effect = p.path.startsWith('views.') && { effect: 'read' };
      expect(p.meta).toEqual({
        feature: 'admin.core',
        permission: expect.any(String),
        ...effect,
      });
    }
    expect(JSON.stringify(contractToJson(adminContract))).toBe(JSON.stringify(json));
  });

  it('the staffUsers procedures all need staff.manage', () => {
    const json = contractToJson(adminContract);
    const users = json.procedures.filter((p) => p.path.startsWith('staffUsers.'));
    expect(users.map((p) => p.path).sort()).toEqual([
      'staffUsers.add',
      'staffUsers.list',
      'staffUsers.openEnrolment',
      'staffUsers.setDisabled',
      'staffUsers.setRole',
    ]);
    for (const p of users) expect(p.meta, p.path).toMatchObject({ permission: 'staff.manage' });
  });

  it('the plans and billingPolicies procedures carry the permissions of design part 6, 4.3', () => {
    const json = contractToJson(adminContract);
    const permissionOf = Object.fromEntries(
      json.procedures
        .filter((p) => p.path.startsWith('plans.') || p.path.startsWith('billingPolicies.'))
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(permissionOf).toEqual({
      'plans.list': 'tenants.read',
      'plans.get': 'tenants.read',
      'plans.save': 'plans.write',
      'plans.setFeature': 'plans.write',
      'plans.setLimit': 'plans.write',
      'plans.prices': 'tenants.read',
      'plans.priceMake': 'plans.write',
      'plans.priceAdopt': 'plans.write',
      'plans.priceUse': 'plans.write',
      'plans.priceStop': 'plans.write',
      'billingPolicies.list': 'tenants.read',
      'billingPolicies.save': 'plans.write',
    });
    // The plan list of the admin screen stays where it is.
    expect(procedurePaths(adminContract)).toContain('tenants.plans');
  });

  it('the stage override and trial procedures carry the permissions of design part 6, 4.3', () => {
    const json = contractToJson(adminContract);
    const permissionOf = Object.fromEntries(
      json.procedures
        .filter((p) => /^(trials|tenants\.price)\.|^overrides\.setStage$/.test(p.path))
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(permissionOf).toEqual({
      'overrides.setStage': 'billing.override',
      'trials.running': 'tenants.read',
      'trials.offers.figures': 'tenants.read',
      'trials.offers.list': 'tenants.read',
      'trials.offers.save': 'plans.write',
      'trials.offers.reoffer': 'plans.write',
      'trials.offers.end': 'plans.write',
      'trials.extend': 'billing.override',
      'tenants.price.get': 'tenants.read',
      'tenants.price.give': 'billing.override',
    });
  });

  it('the experiments procedures: nine need experiments.read, eight experiments.manage, one experiments.limits', () => {
    const permissionOf = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => p.path.startsWith('experiments.'))
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(permissionOf).toEqual({
      'experiments.list': 'experiments.read',
      'experiments.get': 'experiments.read',
      'experiments.events': 'experiments.read',
      'experiments.report': 'experiments.read',
      'experiments.forecast': 'experiments.read',
      'experiments.create': 'experiments.manage',
      'experiments.start': 'experiments.manage',
      'experiments.setShares': 'experiments.manage',
      'experiments.stop': 'experiments.manage',
      'experiments.decide': 'experiments.manage',
      'experiments.undo': 'experiments.manage',
      'experiments.switch': 'experiments.manage',
      'experiments.kinds.list': 'experiments.read',
      'experiments.kinds.setMode': 'experiments.manage',
      'experiments.limits.get': 'experiments.read',
      'experiments.limits.save': 'experiments.limits',
      'experiments.limits.history': 'experiments.read',
      'experiments.applies.list': 'experiments.read',
    });
    expect(STAFF_ROLES.support).not.toContain('experiments.manage');
    expect(STAFF_ROLES.support).not.toContain('experiments.limits');
  });

  it('every procedure names admin.core and a permission of the seeded roles', () => {
    expect(permissionProblems(adminContract)).toEqual([]);
  });

  it('fails on a procedure without a permission', () => {
    const broken = {
      ...adminContract,
      extra: { run: oc.$meta({ feature: 'admin.core' }) },
    };
    expect(permissionProblems(broken)).toEqual(['extra.run: names no permission']);
  });

  it("fails on a permission no seeded role holds and on a feature other than 'admin.core'", () => {
    const broken = {
      a: oc.$meta({ feature: 'admin.core', permission: 'nothing.write' }),
      b: oc.$meta({ feature: 'core', permission: 'tenants.read' }),
    };
    expect(permissionProblems(broken)).toEqual([
      'a: permission nothing.write is held by no seeded role',
      'b: the feature is not admin.core',
    ]);
  });
});

describe('staff roles', () => {
  it('owner holds every permission and support the list of the architecture', () => {
    expect([...STAFF_ROLES.owner].sort()).toEqual([...STAFF_PERMISSIONS].sort());
    expect([...STAFF_ROLES.support].sort()).toEqual(
      [
        'advertising.read',
        'audit.read',
        'alerts.manage',
        'billing.override',
        'credits.read',
        'experiments.read',
        'fleet.read',
        'jobs.read',
        'recordTypeMoves.read',
        'sites.read',
        'support.signin',
        'templates.read',
        'tenants.read',
        'usage.read',
      ].sort(),
    );
    expect(ROLE_VOCABULARY.size).toBe(STAFF_PERMISSIONS.length);
  });

  it('jobs.read is held by owner and support, jobs.manage by owner only', () => {
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(['jobs.read', 'jobs.manage']));
    expect(STAFF_ROLES.support).toContain('jobs.read');
    expect(STAFF_ROLES.support).not.toContain('jobs.manage');
  });

  it('recordTypeMoves: owner holds both names, support only read', () => {
    const both = ['recordTypeMoves.read', 'recordTypeMoves.manage'];
    expect(STAFF_PERMISSIONS).toEqual(expect.arrayContaining(both));
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(both));
    expect(STAFF_ROLES.support).toContain('recordTypeMoves.read');
    expect(STAFF_ROLES.support).not.toContain('recordTypeMoves.manage');
  });

  it('advertising.read is held by owner and support, advertising.manage by owner only', () => {
    const names = ['advertising.read', 'advertising.manage'];
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(names));
    expect(STAFF_ROLES.support).toContain('advertising.read');
    expect(STAFF_ROLES.support).not.toContain('advertising.manage');
  });

  it('advertising.read is held by owner and support, advertising.money by owner only', () => {
    expect(STAFF_PERMISSIONS.slice(-8, -4)).toEqual([
      'advertising.read',
      'advertising.manage',
      'advertising.money',
      'payments.refunds',
    ]);
    expect(STAFF_ROLES.owner).toEqual(
      expect.arrayContaining(['advertising.read', 'advertising.money']),
    );
    expect(STAFF_ROLES.support).toContain('advertising.read');
    expect(STAFF_ROLES.support).not.toContain('advertising.money');
  });

  it('sites.read is held by owner and support, the other three of the websites by owner only', () => {
    const names = ['sites.read', 'sites.manage', 'sites.switch', 'sites.mainDomain'];
    expect(STAFF_PERMISSIONS.slice(-4)).toEqual(names);
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(names));
    expect(names.filter((name) => STAFF_ROLES.support.includes(name as never))).toEqual([
      'sites.read',
    ]);
  });
});

describe('the payments group', () => {
  it('needs payments.refunds for both, held by owner only', () => {
    const json = contractToJson(adminContract).procedures.filter((p) =>
      p.path.startsWith('payments.'),
    );
    const meta = { feature: 'admin.core', permission: 'payments.refunds' };
    expect(json.map((p) => [p.path, p.meta]).sort()).toEqual([
      ['payments.refunds.cancel', meta],
      ['payments.refunds.open', meta],
    ]);
    expect(STAFF_ROLES.owner).toContain('payments.refunds');
    expect(STAFF_ROLES.support).not.toContain('payments.refunds');
  });
});

describe('the totalsRollups group', () => {
  it('reads with tenants.read and writes with totals.manage, held by owner only', () => {
    const json = contractToJson(adminContract).procedures.filter((p) =>
      p.path.startsWith('totalsRollups.'),
    );
    expect(json.map((p) => [p.path, p.meta]).sort()).toEqual(
      [
        ['totalsRollups.create', 'totals.manage'],
        ['totalsRollups.rebuild', 'totals.manage'],
        ['totalsRollups.setEnabled', 'totals.manage'],
        ['totalsRollups.tenant', 'tenants.read'],
      ].map(([path, permission]) => [path, { feature: 'admin.core', permission }]),
    );
    expect(STAFF_ROLES.owner).toContain('totals.manage');
    expect(STAFF_ROLES.support).not.toContain('totals.manage');
  });
});

describe('the declarations, the preset and the versions (TUI08S02)', () => {
  const planInput = {
    key: 'pro',
    name: 'Pro',
    description: {},
    public: true,
    sort: 1,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    status: 'active',
  };
  const offerInput = { scope: 'plan', planKey: 'pro', days: 14, cardRequired: false };

  it('staff.settingPresets.modules needs tenants.read and takes no input', () => {
    const found = contractToJson(adminContract).procedures.find(
      (p) => p.path === 'staff.settingPresets.modules',
    );
    expect(found?.meta).toEqual({ feature: 'admin.core', permission: 'tenants.read' });
    expect(found?.input ?? null).toBeNull();
  });

  it('expectedVersion is optional text on plans.save and trials.offers.save', () => {
    for (const [procedure, input] of [
      [adminContract.plans.save, planInput],
      [adminContract.trials.offers.save, offerInput],
    ] as const) {
      const schema = inputOf(procedure);
      expect(schema.safeParse(input).success).toBe(true);
      expect(schema.parse({ ...input, expectedVersion: 'new' })).toMatchObject({
        expectedVersion: 'new',
      });
      expect(schema.safeParse({ ...input, expectedVersion: 3 }).success).toBe(false);
      expect(schema.safeParse({ ...input, expectedVersion: null }).success).toBe(false);
    }
  });

  it('every write of a price names the version it was decided on', () => {
    const move = { key: 'pro', id: 'x', expectedVersion: 'v' };
    const seen = { amountMinor: 900, currency: 'EUR', interval: 'month' };
    for (const [procedure, input] of [
      [adminContract.plans.priceMake, { ...move, ...seen, tax: 'exclusive' }],
      [adminContract.plans.priceAdopt, { key: 'pro', seen, expectedVersion: 'v' }],
      [adminContract.plans.priceUse, move],
      [adminContract.plans.priceStop, move],
    ] as const) {
      const schema = inputOf(procedure);
      expect(schema.safeParse(input).success).toBe(true);
      expect(schema.safeParse({ ...input, expectedVersion: undefined }).success).toBe(false);
    }
  });

  it('the answer of overrides may leave settingPreset out, or give a name or null', () => {
    const field = overridesSchema.shape.settingPreset;
    for (const value of [undefined, null, 'winter']) {
      expect(field.safeParse(value).success, String(value)).toBe(true);
    }
    expect(field.safeParse(1).success).toBe(false);
  });
});

describe('the recordStorage group', () => {
  it('has tenant, with tenants.read and a tenant id input', () => {
    expect(Object.keys(adminContract.recordStorage)).toEqual(['tenant']);
    const json = contractToJson(adminContract).procedures.find(
      (p) => p.path === 'recordStorage.tenant',
    );
    expect(json?.meta).toEqual({ feature: 'admin.core', permission: 'tenants.read' });
    expect(Object.keys(((json?.input ?? {}) as { properties?: object }).properties ?? {})).toEqual([
      'tenantId',
    ]);
  });
});

describe('the reporting group', () => {
  it('has status, with jobs.read (owner and support) and no input', () => {
    expect(Object.keys(adminContract.reporting)).toEqual(['status']);
    const json = contractToJson(adminContract).procedures.find(
      (p) => p.path === 'reporting.status',
    );
    expect(json?.meta).toEqual({ feature: 'admin.core', permission: 'jobs.read' });
    expect(json?.input ?? null).toBeNull();
    expect(STAFF_ROLES.owner).toContain('jobs.read');
    expect(STAFF_ROLES.support).toContain('jobs.read');
  });
});

describe('the tenantRestore group (TRST1S08)', () => {
  const procedures = contractToJson(adminContract).procedures;
  const meta = (path: string) => procedures.find((p) => p.path === path)?.meta;

  it('has preview, start and cancel on tenants.restore, get and list on tenants.read', () => {
    expect(Object.keys(adminContract.tenantRestore).sort()).toEqual(
      ['cancel', 'get', 'list', 'preview', 'start'].sort(),
    );
    for (const name of ['preview', 'start', 'cancel']) {
      expect(meta(`tenantRestore.${name}`)).toEqual({
        feature: 'admin.core',
        permission: 'tenants.restore',
      });
    }
    for (const name of ['get', 'list']) {
      expect(meta(`tenantRestore.${name}`)).toEqual({
        feature: 'admin.core',
        permission: 'tenants.read',
      });
    }
  });

  it('tenants.restore is held by owner only', () => {
    expect(STAFF_PERMISSIONS).toContain('tenants.restore');
    expect(STAFF_ROLES.owner).toContain('tenants.restore');
    expect(STAFF_ROLES.support).not.toContain('tenants.restore');
  });

  it('list takes a limit of 1 to 100 and a cursor; at is a string', () => {
    const list = inputOf(adminContract.tenantRestore.list);
    expect(list.safeParse({ limit: 100, cursor: 'c' }).success).toBe(true);
    expect(list.safeParse({}).success).toBe(true);
    expect(list.safeParse({ limit: 101 }).success).toBe(false);
    expect(list.safeParse({ limit: 0 }).success).toBe(false);
    const preview = inputOf(adminContract.tenantRestore.preview);
    expect(
      preview.safeParse({ tenantId: 't', at: '2026-12-01T10:00:00+01:00', reason: 'why' }).success,
    ).toBe(true);
    expect(preview.safeParse({ tenantId: 't', reason: 'why' }).success).toBe(false);
  });
});

describe('the jobs group', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;

  it('has overview, failures, retry and discard with their permissions', () => {
    expect(Object.keys(adminContract.jobs).sort()).toEqual(
      ['discard', 'failures', 'overview', 'retry'].sort(),
    );
    expect(meta('jobs.overview')).toEqual({ feature: 'admin.core', permission: 'jobs.read' });
    expect(meta('jobs.failures')).toEqual({ feature: 'admin.core', permission: 'jobs.read' });
    expect(meta('jobs.retry')).toEqual({ feature: 'admin.core', permission: 'jobs.manage' });
    expect(meta('jobs.discard')).toEqual({ feature: 'admin.core', permission: 'jobs.manage' });
  });

  it('jobs.failures takes the states open, retried, discarded and a limit of 1 to 100', () => {
    const input = (v: unknown) => jobFailuresInput.safeParse(v as Record<string, unknown>).success;
    expect(input({})).toBe(true);
    for (const state of ['open', 'retried', 'discarded']) expect(input({ state })).toBe(true);
    expect(input({ state: 'gone' })).toBe(false);
    expect(input({ limit: 1 })).toBe(true);
    expect(input({ limit: 100 })).toBe(true);
    expect(input({ limit: 0 })).toBe(false);
    expect(input({ limit: 101 })).toBe(false);
    expect(input({ limit: 1.5 })).toBe(false);
  });
});

describe('service credits', () => {
  it('owner and support read, only the owner manages', () => {
    const meta = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => p.path.startsWith('credits.'))
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(meta).toEqual({
      'credits.months': 'credits.read',
      'credits.month': 'credits.read',
      'credits.schedule': 'credits.read',
      'credits.setSchedule': 'credits.manage',
      'credits.setUptime': 'credits.manage',
      'credits.compute': 'credits.manage',
      'credits.apply': 'credits.manage',
      'credits.hold': 'credits.manage',
      'credits.waive': 'credits.manage',
    });
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(['credits.read', 'credits.manage']));
    expect(STAFF_ROLES.support).toContain('credits.read');
    expect(STAFF_ROLES.support).not.toContain('credits.manage');
  });
});

describe('the fleet groups (T11DS04)', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;

  it('has fleet, alerts and isolation with the permissions of design 4.4', () => {
    expect(Object.keys(adminContract.fleet).sort()).toEqual(['health', 'overview']);
    expect(Object.keys(adminContract.alerts).sort()).toEqual(['acknowledge', 'list', 'resolve']);
    expect(Object.keys(adminContract.isolation).sort()).toEqual(['checks', 'run']);
    for (const path of ['fleet.overview', 'fleet.health', 'alerts.list', 'isolation.checks']) {
      expect(meta(path), path).toEqual({ feature: 'admin.core', permission: 'fleet.read' });
    }
    for (const path of ['alerts.acknowledge', 'alerts.resolve', 'isolation.run']) {
      expect(meta(path), path).toEqual({ feature: 'admin.core', permission: 'alerts.manage' });
    }
  });

  it('fleet.read and alerts.manage are held by owner and support', () => {
    expect(STAFF_PERMISSIONS).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
    expect(STAFF_ROLES.support).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
  });

  it('alerts.resolve takes an id and a note; an alert may say whether a person can close it', () => {
    const resolve = inputOf(adminContract.alerts.resolve);
    expect(resolve.safeParse({ id: 'a', note: 'refunded' }).success).toBe(true);
    expect(resolve.safeParse({ id: 'a' }).success).toBe(false);
    expect(resolve.safeParse({ note: 'refunded' }).success).toBe(false);
    // Optional: an alert of a server of the release before stays valid.
    const { resolvable } = alertSchema.shape;
    for (const value of [true, false, undefined]) {
      expect(resolvable.safeParse(value).success).toBe(true);
    }
    expect([ALERT_NOTE_MIN, ALERT_NOTE_MAX]).toEqual([3, 500]);
  });

  it('fleet.health takes 30 or 90 days; the lists take a limit of 1 to 100 and a cursor', () => {
    const health = inputOf(adminContract.fleet.health);
    expect(health.safeParse({ tenantId: 't' }).success).toBe(true);
    expect(health.safeParse({ tenantId: 't', days: 30 }).success).toBe(true);
    expect(health.safeParse({ tenantId: 't', days: 90 }).success).toBe(true);
    expect(health.safeParse({ tenantId: 't', days: 60 }).success).toBe(false);
    expect(health.safeParse({}).success).toBe(false);
    const alerts = inputOf(adminContract.alerts.list);
    expect(alerts.safeParse({}).success).toBe(true);
    for (const state of ['open', 'resolved', 'all']) {
      expect(alerts.safeParse({ state }).success).toBe(true);
    }
    expect(alerts.safeParse({ state: 'gone' }).success).toBe(false);
    for (const severity of ['info', 'warning', 'critical']) {
      expect(alerts.safeParse({ severity }).success).toBe(true);
    }
    expect(alerts.safeParse({ severity: 'fatal' }).success).toBe(false);
    const checks = inputOf(adminContract.isolation.checks);
    for (const list of [alerts, checks]) {
      expect(list.safeParse({ cursor: 'c', limit: 1 }).success).toBe(true);
      expect(list.safeParse({ limit: 100 }).success).toBe(true);
      expect(list.safeParse({ limit: 0 }).success).toBe(false);
      expect(list.safeParse({ limit: 101 }).success).toBe(false);
      expect(list.safeParse({ limit: 1.5 }).success).toBe(false);
    }
  });
});

describe('the databases group (TS6BS13)', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;
  const input = inputOf(adminContract.databases.update);
  const takes = (change: Record<string, unknown>) =>
    input.safeParse({ id: 'main', ...change }).success;

  it('has list (databases.read) and update (databases.manage) of design part 30, 4.2', () => {
    expect(Object.keys(adminContract.databases).sort()).toEqual(['list', 'update']);
    expect(meta('databases.list')).toEqual({
      feature: 'admin.core',
      permission: 'databases.read',
    });
    expect(meta('databases.update')).toEqual({
      feature: 'admin.core',
      permission: 'databases.manage',
    });
  });

  it('the two names stand after fleet.read and alerts.manage and are held by owner only', () => {
    const from = STAFF_PERMISSIONS.indexOf('fleet.read');
    expect(STAFF_PERMISSIONS.slice(from, from + 4)).toEqual([
      'fleet.read',
      'alerts.manage',
      'databases.read',
      'databases.manage',
    ]);
    for (const name of ['databases.read', 'databases.manage']) {
      expect(STAFF_ROLES.owner, name).toContain(name);
      expect(STAFF_ROLES.support, name).not.toContain(name);
    }
  });

  it('update takes an id and at least one change', () => {
    expect(takes({})).toBe(false);
    expect(takes({ note: undefined })).toBe(false);
    expect(input.safeParse({ acceptsNew: true }).success).toBe(false);
    expect(takes({ acceptsNew: false })).toBe(true);
    expect(takes({ note: '' })).toBe(true);
  });

  it('update takes three states and the limits and note within their bounds', () => {
    for (const state of ['active', 'draining', 'disabled']) expect(takes({ state })).toBe(true);
    for (const state of ['preparing', 'retired', 'x']) expect(takes({ state })).toBe(false);
    for (const [name, max] of [
      ['maxTenants', 2_147_483_647],
      ['maxBytes', Number.MAX_SAFE_INTEGER],
    ] as const) {
      for (const n of [1, max]) expect(takes({ [name]: n }), `${name} ${n}`).toBe(true);
      for (const n of [0, -1, 1.5, max + 1, '5', null]) {
        expect(takes({ [name]: n }), `${name} ${n}`).toBe(false);
      }
    }
    expect(takes({ note: 'n'.repeat(500) })).toBe(true);
    expect(takes({ note: 'n'.repeat(501) })).toBe(false);
  });
});

describe('the lifecycle group (T11FS06)', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;

  it('has retention (tenants.read) and setRetention (tenants.write) of design part 11, 4.6', () => {
    expect(procedurePaths(adminContract)).toEqual(
      expect.arrayContaining(['lifecycle.retention', 'lifecycle.setRetention']),
    );
    expect(meta('lifecycle.retention')).toEqual({
      feature: 'admin.core',
      permission: 'tenants.read',
    });
    expect(meta('lifecycle.setRetention')).toEqual({
      feature: 'admin.core',
      permission: 'tenants.write',
    });
  });

  it('setRetention takes a tenant, a reason and the two optional numbers', () => {
    const input = inputOf(adminContract.lifecycle.setRetention);
    expect(input.safeParse({ tenantId: 't', reason: 'asked' }).success).toBe(true);
    expect(
      input.safeParse({ tenantId: 't', reason: 'r', closedKeepDays: 45, auditKeepYears: 10 })
        .success,
    ).toBe(true);
    expect(input.safeParse({ tenantId: 't' }).success).toBe(false);
    expect(input.safeParse({ tenantId: 't', reason: 'r', closedKeepDays: 1.5 }).success).toBe(
      false,
    );
    expect(inputOf(adminContract.lifecycle.retention).safeParse({}).success).toBe(false);
  });
});

describe('what staff read of a workspace that ended (TUI26S04a)', () => {
  const outputOf = (procedure: unknown) =>
    (procedure as { '~orpc': { outputSchema: z.ZodType } })['~orpc'].outputSchema;

  it('takes the answer of an older server, and the days a new one adds', () => {
    const day = '2027-01-01T00:00:00.000Z';
    for (const said of [
      { ended: true, at: null },
      { ended: false, at: null, cancelled: true },
      { ended: true, at: day, cancelled: true, openUntil: day, ownUntil: day, held: true },
    ]) {
      expect(subscriptionEndSchema.parse(said)).toEqual(said);
    }
    expect(subscriptionEndSchema.safeParse({ ended: true }).success).toBe(false);
    const keep = { days: 90, until: day, pending: null, autoDelete: false };
    expect(keptDataSchema.parse(keep)).toEqual(keep);
    for (const missing of ['days', 'until', 'pending', 'autoDelete']) {
      expect(keptDataSchema.safeParse({ ...keep, [missing]: undefined }).success).toBe(false);
    }
    for (const part of [tenantDetailSchema.shape.billing, overridesSchema.shape.billing]) {
      expect(part.shape.subscription.safeParse(undefined).success).toBe(true);
      expect(part.shape.keep.safeParse(undefined).success).toBe(true);
    }
  });

  it('tenants.reopen says `shut: true` or nothing', () => {
    const opened = { id: 't', name: 'n', subdomain: 's', status: 'active', planKey: 'p' };
    const output = outputOf(adminContract.tenants.reopen);
    expect(output.parse(opened)).toEqual(opened);
    expect(output.parse({ ...opened, shut: true })).toEqual({ ...opened, shut: true });
    expect(output.safeParse({ ...opened, shut: false }).success).toBe(false);
  });
});

describe('the export as an operation (T11FS07)', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;
  const outputOf = (procedure: unknown) =>
    (procedure as { '~orpc': { outputSchema: z.ZodType } })['~orpc'].outputSchema;

  it('tenants.export answers the id of its operation, no longer an opaque object', () => {
    expect(meta('tenants.export')).toEqual({ feature: 'admin.core', permission: 'tenants.write' });
    const output = outputOf(adminContract.tenants.export);
    expect(output.safeParse({ operationId: 'op' }).success).toBe(true);
    expect(output.safeParse({ contentType: 'application/gzip', stream: true }).success).toBe(false);
  });

  it('lifecycle.exportLink (tenants.write) takes an operation and answers the link of its file', () => {
    expect(procedurePaths(adminContract)).toContain('lifecycle.exportLink');
    expect(meta('lifecycle.exportLink')).toEqual({
      feature: 'admin.core',
      permission: 'tenants.write',
    });
    const input = inputOf(adminContract.lifecycle.exportLink);
    expect(input.safeParse({ operationId: 'op' }).success).toBe(true);
    expect(input.safeParse({ tenantId: 't' }).success).toBe(false);
    const output = outputOf(adminContract.lifecycle.exportLink);
    const link = {
      url: '/api/ops/local/token',
      expiresAt: '2026-12-22T10:15:00.000Z',
      bytes: 1234,
      fileName: 'tenant-acme.tar.gz',
    };
    expect(output.safeParse(link).success).toBe(true);
    expect(output.safeParse({ ...link, bytes: 1.5 }).success).toBe(false);
    expect(output.safeParse({ url: link.url }).success).toBe(false);
  });
});

describe('the whole lifecycle group (T11FS10)', () => {
  const procedures = contractToJson(adminContract).procedures;
  const outputOf = (procedure: unknown) =>
    (procedure as { '~orpc': { outputSchema: z.ZodType } })['~orpc'].outputSchema;

  it('names the permissions of design part 11, 4.6', () => {
    const permissions = Object.fromEntries(
      procedures
        .filter((p) => /^lifecycle\.|^tenants\.(export|delete)$/.test(p.path))
        .map((p) => {
          expect(p.meta, p.path).toMatchObject({ feature: 'admin.core' });
          return [p.path, (p.meta as unknown as { permission: string }).permission];
        }),
    );
    expect(permissions).toEqual({
      'tenants.export': 'tenants.write',
      'tenants.delete': 'tenants.write',
      'lifecycle.operations': 'tenants.read',
      'lifecycle.cancel': 'tenants.write',
      'lifecycle.exportLink': 'tenants.write',
      'lifecycle.retention': 'tenants.read',
      'lifecycle.setRetention': 'tenants.write',
      'lifecycle.certificate': 'tenants.read',
      'lifecycle.archives': 'audit.read',
      'lifecycle.archiveLink': 'tenants.write',
      'lifecycle.archiveRuns': 'tenants.read',
    });
  });

  it('bounds the pages and needs a tenant for archives and a reason for a cancel', () => {
    const { operations, archives, archiveRuns, cancel } = adminContract.lifecycle;
    for (const [list, base] of [
      [operations, {}],
      [archives, { tenantId: 't' }],
      [archiveRuns, {}],
    ] as const) {
      const input = inputOf(list);
      expect(input.safeParse(base).success).toBe(true);
      expect(input.safeParse({ ...base, limit: 100, cursor: 'c' }).success).toBe(true);
      for (const limit of [0, 101, 1.5]) {
        expect(input.safeParse({ ...base, limit }).success).toBe(false);
      }
    }
    expect(inputOf(archives).safeParse({}).success).toBe(false);
    expect(inputOf(operations).safeParse({ kind: 'restore' }).success).toBe(false);
    expect(inputOf(operations).safeParse({ state: 'copied' }).success).toBe(false);
    expect(inputOf(cancel).safeParse({ operationId: 'op' }).success).toBe(false);
  });

  it('an archive run can be copied', () => {
    const run = {
      databaseId: 'main',
      part: 'tenant_time.audit_log_v2_2025_01',
      periodFrom: '2025-01-01T00:00:00.000Z',
      periodTo: '2025-02-01T00:00:00.000Z',
      state: 'copied',
      errorCode: null,
      finishedAt: null,
    };
    const output = outputOf(adminContract.lifecycle.archiveRuns);
    expect(output.safeParse({ items: [run], nextCursor: null }).success).toBe(true);
    expect(output.safeParse({ items: [{ ...run, state: 'gone' }], nextCursor: null }).success).toBe(
      false,
    );
  });
});

describe('the rollout and change set groups (T11ES04)', () => {
  // The whole contract as JSON is made once, not once for each of the names below.
  const { procedures } = contractToJson(adminContract);
  const meta = (path: string) => procedures.find((p) => p.path === path)?.meta;
  const ROLLOUTS = [
    'cancel',
    'create',
    'get',
    'list',
    'pause',
    'resume',
    'rollback',
    'start',
    'targets',
  ];

  it('has rollouts and changeSets with the permissions of design 4.5', () => {
    expect(Object.keys(adminContract.rollouts).sort()).toEqual(ROLLOUTS);
    expect(Object.keys(adminContract.changeSets).sort()).toEqual([
      'apply',
      'create',
      'get',
      'list',
      'preview',
    ]);
    for (const name of ROLLOUTS) {
      expect(meta(`rollouts.${name}`), name).toEqual({
        feature: 'admin.core',
        permission: 'upgrades.run',
      });
    }
    for (const name of ['list', 'get', 'preview']) {
      expect(meta(`changeSets.${name}`), name).toEqual({
        feature: 'admin.core',
        permission: 'templates.read',
      });
    }
    for (const name of ['create', 'apply']) {
      expect(meta(`changeSets.${name}`), name).toEqual({
        feature: 'admin.core',
        permission: 'templates.write',
      });
    }
  });

  it('create takes 1 to 200 ops valid under draftOpSchema; preview and apply at most 50 templates', () => {
    const create = inputOf(adminContract.changeSets.create);
    const op = { op: 'remove', id: 'x' };
    expect(create.safeParse({ name: 'n', ops: [op] }).success).toBe(true);
    expect(create.safeParse({ name: 'n', ops: Array(200).fill(op) }).success).toBe(true);
    expect(create.safeParse({ name: 'n', ops: [] }).success).toBe(false);
    expect(create.safeParse({ name: 'n', ops: Array(201).fill(op) }).success).toBe(false);
    expect(create.safeParse({ name: 'n', ops: [{ op: 'drop', id: 'x' }] }).success).toBe(false);
    for (const procedure of [adminContract.changeSets.preview, adminContract.changeSets.apply]) {
      const input = inputOf(procedure);
      expect(input.safeParse({ changeSetId: 'c', templateIds: ['t'] }).success).toBe(true);
      expect(input.safeParse({ changeSetId: 'c', templateIds: Array(50).fill('t') }).success).toBe(
        true,
      );
      expect(input.safeParse({ changeSetId: 'c', templateIds: Array(51).fill('t') }).success).toBe(
        false,
      );
    }
  });

  it('the lists take a limit of 1 to 100 and a cursor; targets filter by state and wave', () => {
    const lists = [
      inputOf(adminContract.rollouts.list),
      inputOf(adminContract.changeSets.list),
      inputOf(adminContract.rollouts.targets),
    ];
    for (const [i, list] of lists.entries()) {
      const base = i === 2 ? { rolloutId: 'r' } : {};
      expect(list.safeParse({ ...base, cursor: 'c', limit: 1 }).success).toBe(true);
      expect(list.safeParse({ ...base, limit: 100 }).success).toBe(true);
      expect(list.safeParse({ ...base, limit: 0 }).success).toBe(false);
      expect(list.safeParse({ ...base, limit: 101 }).success).toBe(false);
    }
    const list = inputOf(adminContract.rollouts.list);
    expect(list.safeParse({ state: 'paused' }).success).toBe(true);
    expect(list.safeParse({ state: 'gone' }).success).toBe(false);
    const targets = inputOf(adminContract.rollouts.targets);
    expect(targets.safeParse({ rolloutId: 'r', state: 'rolled_back', wave: 0 }).success).toBe(true);
    expect(targets.safeParse({ rolloutId: 'r', state: 'done' }).success).toBe(false);
    expect(targets.safeParse({ rolloutId: 'r', wave: -1 }).success).toBe(false);
  });
});

describe('the automations group (TSI1S10)', () => {
  const KEY = 'knowledge.extract';

  it('six reads need automations.read, three writes automations.manage, and only the owner holds them', () => {
    const permissionOf = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => p.path.startsWith('automations.'))
        .map((p) => [p.path, p.meta]),
    );
    const needs = (permission: string) => ({ feature: 'admin.core', permission });
    expect(permissionOf).toEqual({
      'automations.list': needs('automations.read'),
      'automations.tenantSwitches': needs('automations.read'),
      'automations.get': needs('automations.read'),
      'automations.versions': needs('automations.read'),
      'automations.differences': needs('automations.read'),
      'automations.events': needs('automations.read'),
      'automations.write': needs('automations.manage'),
      'automations.putBack': needs('automations.manage'),
      'automations.switch': needs('automations.manage'),
    });
    for (const name of ['automations.read', 'automations.manage']) {
      expect(STAFF_PERMISSIONS as readonly string[]).toContain(name);
      expect(STAFF_ROLES.owner as readonly string[]).toContain(name);
      expect(STAFF_ROLES.support as readonly string[]).not.toContain(name);
    }
  });

  it('the lists take a limit of 1 to 100; numbers and `rev` stay within what the database holds', () => {
    for (const list of [adminContract.automations.versions, adminContract.automations.events]) {
      const input = inputOf(list);
      expect(input.safeParse({ key: KEY, cursor: 'c', limit: 1 }).success).toBe(true);
      expect(input.safeParse({ key: KEY, limit: 100 }).success).toBe(true);
      expect(input.safeParse({ key: KEY, limit: 0 }).success).toBe(false);
      expect(input.safeParse({ key: KEY, limit: 101 }).success).toBe(false);
    }
    expect(inputOf(adminContract.automations.events).safeParse({}).success).toBe(true);
    const get = inputOf(adminContract.automations.get);
    expect(get.safeParse({ key: KEY, number: 2 ** 31 - 1 }).success).toBe(true);
    for (const number of [0, -1, 1.5, 2 ** 31]) {
      expect(get.safeParse({ key: KEY, number }).success, String(number)).toBe(false);
    }
    const back = inputOf(adminContract.automations.putBack);
    const input = { key: KEY, number: 1, rev: 0, reason: 'because' };
    expect(back.safeParse(input).success).toBe(true);
    expect(back.safeParse({ ...input, confirm: true }).success).toBe(true);
    expect(back.safeParse({ ...input, rev: -1 }).success).toBe(false);
    expect(back.safeParse({ ...input, rev: 2 ** 31 }).success).toBe(false);
    const { reason: _, ...silent } = input;
    expect(back.safeParse(silent).success).toBe(false);
  });

  it('write takes an object, and switch one of three scopes with the `rev` of its row', () => {
    const write = inputOf(adminContract.automations.write);
    expect(write.safeParse({ key: KEY, basedOn: 1, content: { any: 1 } }).success).toBe(true);
    expect(write.safeParse({ key: KEY, basedOn: 1, content: 'text' }).success).toBe(false);
    expect(write.safeParse({ key: KEY, basedOn: 1 }).success).toBe(false);
    expect(write.safeParse({ key: KEY, content: {} }).success).toBe(false);
    const change = inputOf(adminContract.automations.switch);
    for (const scope of ['all', 'automation', 'tenant']) {
      expect(change.safeParse({ scope, base: true, rev: 0 }).success, scope).toBe(true);
    }
    expect(change.safeParse({ scope: 'plan', base: true, rev: 0 }).success).toBe(false);
    expect(change.safeParse({ scope: 'all', base: true }).success).toBe(false);
  });
});
