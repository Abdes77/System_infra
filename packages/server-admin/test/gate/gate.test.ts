// The permission gate of the staff API: no session is 401 on every procedure of the contract, a
// role without the permission of a procedure's meta is 403, and the two seeded roles are held to
// ARCHITECTURE §13. The tests walk the contract, so a procedure added to it is covered at once.
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  permissionProblems,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
} from '@erp/api-contract-admin';
import { withConn } from '@erp/db/testing';
import { oc } from '@orpc/contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { implemented } from '../../src/procedures/index.ts';
import { fakeIsolationSeam } from '../fleet/isolation-seam.ts';
import { REFUSED_SETTINGS } from '../record-type-moves/inputs.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import { SECOND_RIGHT } from './second-right.ts';

useOwnDatabase();

type Schema = { type?: string; properties?: Record<string, Schema>; required?: string[] };

/** The smallest valid value of a JSON Schema made of objects, strings, numbers, booleans, arrays. */
function sample(schema: Schema | null): unknown {
  if (!schema) return undefined;
  switch (schema.type) {
    case 'object':
      return Object.fromEntries(
        (schema.required ?? []).map((k) => [k, sample(schema.properties?.[k] ?? {})]),
      );
    case 'string':
      return 'x';
    case 'integer':
    case 'number':
      return 1;
    case 'boolean':
      return true;
    case 'array':
      return [];
    default:
      return null;
  }
}

const procedures = contractToJson(adminContract).procedures.map((p) => ({
  path: p.path,
  permission: (p.meta as unknown as AdminMeta).permission,
  /** An input the procedure accepts, so it gets past validation to its handler. */
  // Never the generated input there: it is valid and would change the shared settings row.
  input:
    p.path === 'recordTypeMoves.settingsSet' ? REFUSED_SETTINGS : sample(p.input as Schema | null),
}));

/** The dotted paths of the procedures that have a handler. */
const handled = (tree: Record<string, unknown>, path: string[] = []): string[] =>
  Object.entries(tree).flatMap(([key, child]) =>
    child && typeof child === 'object' && !('~orpc' in child)
      ? handled(child as Record<string, unknown>, [...path, key])
      : [[...path, key].join('.')],
  );
const withHandler = new Set(handled(implemented));

/** An id as the platform has them: a staff task is made under it. */
const STAFF = '0190f200-0000-7000-8000-0000000009a1';
/** Signed in just now: a procedure that wants a fresh sign-in answers 403 to an older one. */
const session = (roleKey: string) => ({
  staffId: STAFF,
  roleKey,
  secondFactor: true as const,
  signedInAt: new Date(),
});

/** A role that holds every permission except one, and one that holds only that one. */
const rolesAround = (permission: string) => ({
  without: STAFF_PERMISSIONS.filter((p) => p !== permission),
  only: [permission],
});

// `isolation.run` passes the gate below: it runs through the seam, never the real probe.
const isolation = fakeIsolationSeam('gate');
// `staff.playbooks.publish` has no malformed id to refuse: version 1 of segment `x` is valid input.
// So that version exists, already retired: past the gate it is refused as no draft, and a 404 still
// means a procedure nobody serves.
const PLAYBOOK = ['x', 1];
beforeAll(async () => {
  setIsolationCheckForTests(isolation.options);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.knowledge_playbooks
         (segment, version, status, origin, document, published_at)
       values ($1, $2, 'retired', 'edited', '{}', now()) on conflict do nothing`,
      PLAYBOOK,
    ),
  );
  // The runner of a staff task asks the database for the role, which knows none of this file's own.
  await adminTestApp({ session: session('owner') }).call('staff.me');
});
afterAll(async () => {
  setIsolationCheckForTests(null);
  await isolation.cleanup();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      'delete from platform.knowledge_playbooks where segment = $1 and version = $2',
      PLAYBOOK,
    ),
  );
});

describe('the gate', () => {
  it('walks a contract with procedures', () => {
    expect(procedures.length).toBeGreaterThan(20);
  });

  it('refuses a request without a session with 401 on every procedure', async () => {
    const app = adminTestApp({ session: null });
    for (const p of procedures) {
      const res = await app.call(p.path, p.input);
      expect(res.status, p.path).toBe(401);
      expect(res.data).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    }
  });

  it('refuses a session without the second factor with 401', async () => {
    const weak = { staffId: 's', roleKey: 'owner', secondFactor: false } as never;
    const res = await adminTestApp({ session: weak }).call('staff.me');
    expect(res.status).toBe(401);
  });

  it('refuses a session whose role lacks the permission with 403 on every procedure', async () => {
    for (const p of procedures) {
      const { without } = rolesAround(p.permission);
      const app = adminTestApp({
        session: session('almost-owner'),
        rolePermissions: (key) => (key === 'almost-owner' ? without : []),
      });
      const res = await app.call(p.path, p.input);
      expect(res.status, p.path).toBe(403);
      expect(res.data).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    }
  });

  it('refuses a role that does not exist with 403 on every procedure', async () => {
    const app = adminTestApp({ session: session('ghost') });
    for (const p of procedures) expect((await app.call(p.path, p.input)).status, p.path).toBe(403);
  });

  it('lets a role that holds exactly the permission through the gate, and the second one where it takes two', async () => {
    const paths = procedures.map((p) => p.path);
    for (const path of Object.keys(SECOND_RIGHT)) expect(paths).toContain(path);
    for (const p of procedures) {
      const { only } = rolesAround(p.permission);
      const second = SECOND_RIGHT[p.path];
      // A write that succeeds here (`isolation.run`, through the seam) leaves its row in memory.
      const as = (permissions: readonly string[]) =>
        adminTestApp({
          session: session('one'),
          rolePermissions: () => permissions,
          audit: async () => undefined,
        });
      if (second) expect((await as(only).call(p.path, p.input)).status, p.path).toBe(403);
      const res = await as(second ? [...only, second] : only).call(p.path, p.input);
      expect(res.status, p.path).not.toBe(401);
      expect(res.status, p.path).not.toBe(403);
      expect(res.status, p.path).not.toBe(404);
    }
  });

  it('answers 501 for every procedure without a handler, owner included', async () => {
    const app = adminTestApp({ session: session('owner') });
    expect([...withHandler].sort()).toEqual([
      'advertisingFunds.fees.list',
      'advertisingFunds.fees.setPlan',
      'advertisingFunds.fees.setTenant',
      'advertisingFunds.funds.adjust',
      'advertisingFunds.funds.compare',
      'advertisingFunds.funds.get',
      'advertisingFunds.funds.list',
      'advertisingFunds.funds.refund',
      'advertisingManagers.check',
      'advertisingManagers.list',
      'advertisingManagers.setCredential',
      'alerts.acknowledge',
      'alerts.list',
      'alerts.resolve',
      'assistantSwitch.get',
      'assistantSwitch.set',
      'audit.list',
      'automations.differences',
      'automations.events',
      'automations.get',
      'automations.list',
      'automations.putBack',
      'automations.switch',
      'automations.tenantSwitches',
      'automations.versions',
      'automations.write',
      'billingPolicies.list',
      'billingPolicies.save',
      'changeSets.apply',
      'changeSets.create',
      'changeSets.get',
      'changeSets.list',
      'changeSets.preview',
      'connectorTypes.list',
      'credits.apply',
      'credits.compute',
      'credits.hold',
      'credits.month',
      'credits.months',
      'credits.schedule',
      'credits.setSchedule',
      'credits.setUptime',
      'credits.waive',
      'databases.list',
      'databases.update',
      'design.platformGet',
      'design.platformSet',
      'emailOps.domains',
      'emailOps.pause',
      'emailOps.paused',
      'emailOps.resume',
      'experiments.applies.list',
      'experiments.create',
      'experiments.decide',
      'experiments.events',
      'experiments.forecast',
      'experiments.get',
      'experiments.kinds.list',
      'experiments.kinds.setMode',
      'experiments.limits.get',
      'experiments.limits.history',
      'experiments.limits.save',
      'experiments.list',
      'experiments.report',
      'experiments.setShares',
      'experiments.start',
      'experiments.stop',
      'experiments.switch',
      'experiments.undo',
      'finder.catalogue.activate',
      'finder.catalogue.list',
      'finder.changes.list',
      'finder.changes.undo',
      'finder.removals.add',
      'finder.removals.list',
      'fleet.health',
      'fleet.overview',
      'isolation.checks',
      'isolation.run',
      'jobs.discard',
      'jobs.failures',
      'jobs.overview',
      'jobs.retry',
      'lifecycle.archiveLink',
      'lifecycle.archiveRuns',
      'lifecycle.archives',
      'lifecycle.cancel',
      'lifecycle.certificate',
      'lifecycle.exportLink',
      'lifecycle.operations',
      'lifecycle.retention',
      'lifecycle.setRetention',
      'limits.report',
      'overrides.get',
      'overrides.setFeature',
      'overrides.setGrace',
      'overrides.setLimit',
      'overrides.setPlan',
      'overrides.setStage',
      'payments.refunds.cancel',
      'payments.refunds.open',
      'personalSwitch.get',
      'personalSwitch.set',
      'plans.get',
      'plans.list',
      'plans.priceAdopt',
      'plans.priceMake',
      'plans.priceStop',
      'plans.priceUse',
      'plans.prices',
      'plans.save',
      'plans.setFeature',
      'plans.setLimit',
      'recordStorage.tenant',
      'recordTypeMoves.cancel',
      'recordTypeMoves.confirm',
      'recordTypeMoves.list',
      'recordTypeMoves.prepare',
      'recordTypeMoves.retry',
      'recordTypeMoves.settings',
      'recordTypeMoves.settingsSet',
      'reporting.status',
      'rollouts.cancel',
      'rollouts.create',
      'rollouts.get',
      'rollouts.list',
      'rollouts.pause',
      'rollouts.resume',
      'rollouts.rollback',
      'rollouts.start',
      'rollouts.targets',
      'signin.authenticatorRemove',
      'staff.intakeProfiles.get',
      'staff.intakeProfiles.list',
      'staff.intakeProfiles.offer',
      'staff.intakeProfiles.offers',
      'staff.intakeProfiles.publish',
      'staff.intakeProfiles.reject',
      'staff.intakeProfiles.rename',
      'staff.intakeProfiles.retire',
      'staff.me',
      'staff.playbooks.edit',
      'staff.playbooks.generate',
      'staff.playbooks.list',
      'staff.playbooks.publish',
      'staff.settingPresets.assign',
      'staff.settingPresets.list',
      'staff.settingPresets.modules',
      'staff.settingPresets.remove',
      'staff.settingPresets.set',
      'staff.sites.build',
      'staff.sites.clear',
      'staff.sites.endStop',
      'staff.sites.get',
      'staff.sites.getSwitch',
      'staff.sites.giveMainDomain',
      'staff.sites.list',
      'staff.sites.look',
      'staff.sites.reports.close',
      'staff.sites.reports.list',
      'staff.sites.stop',
      'staff.sites.switch',
      'staffRoles.list',
      'staffRoles.remove',
      'staffRoles.save',
      'staffUsers.add',
      'staffUsers.list',
      'staffUsers.openEnrolment',
      'staffUsers.setDisabled',
      'staffUsers.setRole',
      'support.start',
      'templates.aiPropose',
      'templates.create',
      'templates.draftApply',
      'templates.draftGet',
      'templates.get',
      'templates.list',
      'templates.publish',
      'templates.versions',
      'tenantConfig.draftApply',
      'tenantConfig.draftDiscard',
      'tenantConfig.draftGet',
      'tenantConfig.publish',
      'tenantConfig.rollback',
      'tenantConfig.versions',
      'tenantRestore.cancel',
      'tenantRestore.get',
      'tenantRestore.list',
      'tenantRestore.preview',
      'tenantRestore.start',
      'tenants.close',
      'tenants.create',
      'tenants.delete',
      'tenants.export',
      'tenants.get',
      'tenants.list',
      'tenants.objectNames',
      'tenants.plans',
      'tenants.price.get',
      'tenants.price.give',
      'tenants.reopen',
      'totalsRollups.create',
      'totalsRollups.rebuild',
      'totalsRollups.setEnabled',
      'totalsRollups.tenant',
      'trials.extend',
      'trials.offers.end',
      'trials.offers.figures',
      'trials.offers.list',
      'trials.offers.reoffer',
      'trials.offers.save',
      'trials.running',
      'upgrades.apply',
      'upgrades.candidates',
      'upgrades.plan',
      'upgrades.rollback',
      'usage.daily',
      'views.plans.all',
      'views.tenants.all',
    ]);
    for (const p of procedures.filter((x) => !withHandler.has(x.path))) {
      const res = await app.call(p.path, p.input);
      expect(res.status, p.path).toBe(501);
      expect(res.data).toMatchObject({ code: 'NOT_IMPLEMENTED' });
    }
  });

  it('answers an unknown path with 404, also without a session', async () => {
    const app = adminTestApp({ session: null });
    expect((await app.call('tenants.nope')).status).toBe(404);
    expect((await app.get('/api/elsewhere')).status).toBe(404);
  });

  it('carries a request id, the caller’s when it is well formed', async () => {
    const app = adminTestApp({ session: null });
    const own = await app.fetch(
      new Request('https://admin.erp.test/api/rpc/staff/me', {
        method: 'POST',
        headers: { 'x-request-id': 'req-1234abcd' },
      }),
    );
    expect(own.headers.get('x-request-id')).toBe('req-1234abcd');
    const made = await app.call('staff.me');
    expect(made.status).toBe(401);
    const res = await app.get('/api/elsewhere');
    expect(res.headers.get('x-request-id')).toMatch(/^[\w.-]{8,64}$/);
  });

  it('maps an error no handler answered to 500 without its text', async () => {
    const reported: unknown[] = [];
    const app = createAdminApp({
      getStaffSession: () => session('owner'),
      reportError: (e) => reported.push(e),
      rolePermissions: () => {
        throw new Error('secret detail');
      },
    });
    const res = await app.fetch(
      new Request('https://admin.erp.test/api/rpc/staff/me', { method: 'POST' }),
    );
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret detail');
    expect(reported).toHaveLength(1);
  });
});

describe('the seeded roles', () => {
  it('support is refused a procedure that needs tenants.write and allowed staff.me', async () => {
    const app = adminTestApp({ session: session('support') });
    const write = procedures.filter((p) => p.permission === 'tenants.write');
    expect(write.length).toBeGreaterThan(0);
    for (const p of write) expect((await app.call(p.path, p.input)).status, p.path).toBe(403);
    const me = await app.call('staff.me');
    expect(me.status).toBe(200);
    // The reader of staff.roles answers in the order of STAFF_PERMISSIONS, so compare sorted.
    const data = me.data as { permissions: string[] };
    expect({ ...data, permissions: [...data.permissions].sort() }).toEqual({
      staffId: STAFF,
      roleKey: 'support',
      permissions: [...STAFF_ROLES.support].sort(),
    });
  });

  it('support may call the procedures of its permissions', async () => {
    // A write of its permissions that succeeds (`isolation.run`, through the seam) keeps its audit
    // row in memory: the fake staff id is no uuid of `platform.staff_audit`.
    const app = adminTestApp({ session: session('support'), audit: async () => undefined });
    for (const p of procedures.filter((x) =>
      (STAFF_ROLES.support as readonly string[]).includes(x.permission),
    )) {
      const status = (await app.call(p.path, p.input)).status;
      const second = SECOND_RIGHT[p.path];
      const refused = second && !(STAFF_ROLES.support as readonly string[]).includes(second);
      // What is done in the workspace itself is refused past the gate (`moved.ts`).
      const moved = /^(tenantConfig|audit)\./.test(p.path);
      expect(refused ? [403] : moved ? [409] : [200, 422, 501], p.path).toContain(status);
    }
  });

  it('owner is allowed every procedure at the gate', async () => {
    const app = adminTestApp({ session: session('owner'), audit: async () => undefined });
    for (const p of procedures) {
      const status = (await app.call(p.path, p.input)).status;
      expect(status, p.path).not.toBe(403);
      expect(status, p.path).not.toBe(401);
    }
    expect((await app.call('staff.me')).data).toMatchObject({ roleKey: 'owner' });
  });
});

describe('a procedure added to the contract', () => {
  it('without a permission fails the contract rule', () => {
    const grown = { ...adminContract, extra: { run: oc.$meta({ feature: 'admin.core' }) } };
    expect(permissionProblems(adminContract)).toEqual([]);
    expect(permissionProblems(grown)).toEqual(['extra.run: names no permission']);
  });
});
