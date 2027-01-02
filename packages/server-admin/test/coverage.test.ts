// The whole staff contract is served (S076): every procedure of `adminContract` has a handler and
// every handler a procedure, every procedure names `admin.core` and a staff permission, and the
// `support` role is refused each procedure outside its permissions, through a fake session and
// through a real support sign-in, without a `platform.staff_audit` row. The tests walk the
// contract, so a procedure added to it is covered at once.
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  permissionProblems,
  procedurePaths,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
} from '@erp/api-contract-admin';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { READ_ONLY_PROCEDURES, type StaffAuditEntry } from '../src/audit.ts';
import { setIsolationCheckForTests } from '../src/fleet/isolation.ts';
import { implemented } from '../src/procedures/index.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { fakeIsolationSeam } from './fleet/isolation-seam.ts';
import { SECOND_RIGHT } from './gate/second-right.ts';
import { REFUSED_SETTINGS } from './record-type-moves/inputs.ts';
import { adminTestApp, useOwnDatabase } from './staff-tasks/beside.ts';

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
  meta: p.meta as unknown as AdminMeta,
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

const supportHolds = (permission: string): boolean =>
  (STAFF_ROLES.support as readonly string[]).includes(permission);
const outsideSupport = procedures.filter((p) => !supportHolds(p.meta.permission));
const insideSupport = procedures.filter((p) => supportHolds(p.meta.permission));

const fakeSession = (roleKey: string) => ({
  staffId: '0190f200-0000-7000-8000-00000000c076',
  roleKey,
  secondFactor: true as const,
});

// The owner and support walks reach `isolation.run`: it runs through the seam, never the real probe.
const isolation = fakeIsolationSeam('cov');
beforeAll(() => setIsolationCheckForTests(isolation.options));
afterAll(async () => {
  setIsolationCheckForTests(null);
  await isolation.cleanup();
});

describe('the staff contract is served', () => {
  it('has a handler for every procedure and a procedure for every handler', () => {
    const contract = [...procedurePaths(adminContract)].sort();
    expect(contract.length).toBeGreaterThan(30);
    expect([...handled(implemented)].sort()).toEqual(contract);
  });

  it('no procedure answers 501 for the owner', async () => {
    const app = adminTestApp({ session: fakeSession('owner') });
    for (const p of procedures) {
      const res = await app.call(p.path, p.input);
      expect(res.status, `${p.path}: ${JSON.stringify(res.data)}`).not.toBe(501);
      expect(res.status, `${p.path}: ${JSON.stringify(res.data)}`).toBeLessThan(500);
    }
  });

  it('every procedure names admin.core and a staff permission', () => {
    expect(permissionProblems(adminContract)).toEqual([]);
    for (const p of procedures) {
      expect(p.meta.feature, p.path).toBe('admin.core');
      expect(STAFF_PERMISSIONS, p.path).toContain(p.meta.permission);
    }
  });

  it('the read-only list names only procedures of the contract', () => {
    const paths = new Set(procedurePaths(adminContract));
    for (const name of READ_ONLY_PROCEDURES) expect(paths.has(name), name).toBe(true);
  });
});

describe('support is held to its permissions', () => {
  it('the procedures outside its permissions are the write side and the automations', () => {
    const refused = new Set(outsideSupport.map((p) => p.meta.permission));
    expect([...refused].sort()).toEqual([
      'advertising.manage',
      'advertising.money',
      'automations.manage',
      'automations.read',
      'config.edit',
      'credits.manage',
      'databases.manage',
      'databases.read',
      'design.manage',
      'experiments.limits',
      'experiments.manage',
      'intake.profiles',
      'jobs.manage',
      'payments.refunds',
      'plans.write',
      'recordTypeMoves.manage',
      'sites.mainDomain',
      'sites.manage',
      'sites.switch',
      'staff.manage',
      'templates.write',
      'tenants.restore',
      'tenants.write',
      'totals.manage',
      'upgrades.run',
    ]);
    // Every procedure is on one side or the other.
    expect(outsideSupport.length + insideSupport.length).toBe(procedures.length);
  });

  it('a support session is refused each procedure outside its permissions, with no audit row', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('support'),
      audit: async (entry) => void written.push(entry),
    });
    for (const p of outsideSupport) {
      const res = await app.call(p.path, p.input);
      expect(res.status, p.path).toBe(403);
      expect(res.data, p.path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    }
    expect(written).toEqual([]);
  });

  it('a support session passes the gate on each procedure of its permissions', async () => {
    const app = adminTestApp({
      session: fakeSession('support'),
      audit: async () => undefined,
    });
    for (const p of insideSupport) {
      const status = (await app.call(p.path, p.input)).status;
      const second = SECOND_RIGHT[p.path];
      // It passes the gate, and the handler refuses it for the second right it lacks.
      if (second && !supportHolds(second)) {
        expect(status, p.path).toBe(403);
        continue;
      }
      expect(status, p.path).not.toBe(401);
      expect(status, p.path).not.toBe(403);
      expect(status, p.path).not.toBe(501);
    }
  });

  describe('signed in for real', () => {
    const staff = staffApp();
    let support: StaffTestSession;

    beforeAll(async () => {
      support = await signInStaff('support');
    });

    it('the seeded support role is refused the same procedures and leaves no audit row', async () => {
      const me = await staff.call('staff.me', undefined, support.cookie);
      expect(me.status).toBe(200);
      expect(me.data).toMatchObject({ roleKey: 'support' });
      for (const p of outsideSupport) {
        const res = await staff.call(p.path, p.input, support.cookie);
        expect(res.status, p.path).toBe(403);
      }
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query('select action from platform.staff_audit where staff_id = $1', [support.staffId]),
      );
      expect(rows).toEqual([]);
    });
  });
});
