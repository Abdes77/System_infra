// The staff contract: its groups, `contractToJson`, and the rule that every procedure names
// `admin.core` and one permission of the seeded roles.
import { oc } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  adminContract,
  contractToJson,
  permissionProblems,
  procedurePaths,
  ROLE_VOCABULARY,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
} from '../src/index.ts';

const inputOf = (procedure: unknown): z.ZodType =>
  (procedure as { '~orpc': { inputSchema: z.ZodType } })['~orpc'].inputSchema;
const jobFailuresInput = inputOf(adminContract.jobs.failures);

describe('staff contract', () => {
  it('has the groups staff, staffRoles, staffUsers, tenants, templates, upgrades, tenantConfig, overrides, support, signin, audit, usage, limits, recordStorage, credits, jobs, connectorTypes, emailOps, tenantRestore, plans, billingPolicies, trials, fleet, alerts, isolation, design, rollouts, changeSets and automations', () => {
    expect(Object.keys(adminContract).sort()).toEqual(
      [
        'alerts',
        'audit',
        'automations',
        'billingPolicies',
        'changeSets',
        'connectorTypes',
        'credits',
        'design',
        'emailOps',
        'fleet',
        'isolation',
        'jobs',
        'limits',
        'overrides',
        'plans',
        'recordStorage',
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
      ]),
    );
  });

  it('contractToJson describes every procedure with its meta, and is stable', () => {
    const json = contractToJson(adminContract);
    expect(json.format).toBe(1);
    expect(json.procedures.length).toBe(procedurePaths(adminContract).length);
    for (const p of json.procedures) {
      expect(p.meta).toEqual({ feature: 'admin.core', permission: expect.any(String) });
    }
    expect(JSON.stringify(contractToJson(adminContract))).toBe(JSON.stringify(json));
  });

  it('the staffUsers procedures all need staff.manage', () => {
    const json = contractToJson(adminContract);
    const users = json.procedures.filter((p) => p.path.startsWith('staffUsers.'));
    expect(users.map((p) => p.path).sort()).toEqual([
      'staffUsers.add',
      'staffUsers.list',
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
        .filter((p) => p.path.startsWith('trials.') || p.path === 'overrides.setStage')
        .map((p) => [p.path, (p.meta as { permission: string }).permission]),
    );
    expect(permissionOf).toEqual({
      'overrides.setStage': 'billing.override',
      'trials.offers.list': 'tenants.read',
      'trials.offers.save': 'plans.write',
      'trials.offers.end': 'plans.write',
      'trials.extend': 'billing.override',
    });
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
        'audit.read',
        'alerts.manage',
        'billing.override',
        'credits.read',
        'fleet.read',
        'jobs.read',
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
    expect(Object.keys(adminContract.alerts).sort()).toEqual(['acknowledge', 'list']);
    expect(Object.keys(adminContract.isolation).sort()).toEqual(['checks', 'run']);
    for (const path of ['fleet.overview', 'fleet.health', 'alerts.list', 'isolation.checks']) {
      expect(meta(path), path).toEqual({ feature: 'admin.core', permission: 'fleet.read' });
    }
    for (const path of ['alerts.acknowledge', 'isolation.run']) {
      expect(meta(path), path).toEqual({ feature: 'admin.core', permission: 'alerts.manage' });
    }
  });

  it('fleet.read and alerts.manage are held by owner and support', () => {
    expect(STAFF_PERMISSIONS).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
    expect(STAFF_ROLES.support).toEqual(expect.arrayContaining(['fleet.read', 'alerts.manage']));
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

describe('the rollout and change set groups (T11ES04)', () => {
  const meta = (path: string) =>
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;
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
