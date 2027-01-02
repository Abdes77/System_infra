// The staff permission matrix (T12AS06, requirement Q12.7, docs/design/part-12.md 9.2): for every
// procedure of the staff contract and three roles (`owner`, `support`, and a custom role that holds
// only `usage.read`) the gate refuses exactly what the role does not hold. The test walks the
// contract, so a procedure another track adds is covered at once. Expected permissions come from
// the definition (`STAFF_PERMISSIONS`, `STAFF_ROLES`), never from the reader under test.
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
} from '@erp/api-contract-admin';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { clearStaffRoleCache, tableRolePermissions } from '../../src/staff-roles.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { fakeIsolationSeam } from '../fleet/isolation-seam.ts';
import { SECOND_RIGHT } from '../gate/second-right.ts';
import { REFUSED_SETTINGS } from '../record-type-moves/inputs.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

type Schema = { type?: string; properties?: Record<string, Schema>; required?: string[] };

/** The smallest valid value of a JSON Schema (the placeholder input of coverage.test.ts). */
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
  // Most need one permission, a few always a second one beside it.
  permissions: [(p.meta as unknown as AdminMeta).permission, SECOND_RIGHT[p.path] ?? []].flat(),
  // Never the generated input there: it is valid and would change the shared settings row.
  input:
    p.path === 'recordTypeMoves.settingsSet' ? REFUSED_SETTINGS : sample(p.input as Schema | null),
}));

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const suffix = Math.random().toString(36).slice(2, 10);
const CUSTOM = `t12a-usage-${suffix}`;
const USAGE_ONLY = ['usage.read'];

/** The roles of the matrix with the permissions the definition gives them. */
const roles: { key: string; held: readonly string[] }[] = [
  { key: 'owner', held: [...STAFF_PERMISSIONS] },
  { key: 'support', held: STAFF_ROLES.support },
  { key: CUSTOM, held: USAGE_ONLY },
];

const pairs = roles.flatMap((role) => procedures.map((procedure) => ({ role, procedure })));

const fakeSession = (roleKey: string) => ({
  staffId: '0190f200-0000-7000-8000-00000000c612',
  roleKey,
  secondFactor: true as const,
  // Signed in just now: a procedure that wants a fresh sign-in answers 403 to an older one.
  signedInAt: new Date(),
});

const signedUp: string[] = [];
/** `isolation.run` passes the gate for owner and support: through the seam, never the real probe. */
const isolation = fakeIsolationSeam('matrix');

beforeAll(async () => {
  setIsolationCheckForTests(isolation.options);
  await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
    CUSTOM,
    USAGE_ONLY,
  ]);
});
beforeEach(() => {
  clearStaffRoleCache();
});
afterAll(async () => {
  setIsolationCheckForTests(null);
  await isolation.cleanup();
  // Every user of the custom role goes first, also one a failed sign-in made but did not return.
  await sql(
    `delete from staff.two_factor
      where user_id = any($1::uuid[])
         or user_id in (select id from staff."user" where role_key = $2)`,
    [signedUp, CUSTOM],
  );
  await sql('delete from staff."user" where id = any($1::uuid[]) or role_key = $2', [
    signedUp,
    CUSTOM,
  ]);
  await sql('delete from staff.roles where key = $1', [CUSTOM]);
});

describe('the staff contract and the matrix', () => {
  it('has the eight staffRoles and staffUsers procedures', () => {
    const paths = procedures.map((p) => p.path).filter((p) => /^staff(Roles|Users)\./.test(p));
    expect(paths.length, paths.join(', ')).toBe(8);
    expect(paths.filter((p) => p.startsWith('staffRoles.')).length).toBeGreaterThan(0);
    expect(paths.filter((p) => p.startsWith('staffUsers.')).length).toBeGreaterThan(0);
  });

  it('has one pair for every procedure and role', () => {
    expect(procedures.length).toBeGreaterThan(30);
    expect(roles).toHaveLength(3);
    expect(pairs).toHaveLength(procedures.length * 3);
    expect(new Set(pairs.map((p) => `${p.procedure.path} as ${p.role.key}`)).size).toBe(
      pairs.length,
    );
  });
});

describe('the gate refuses exactly what a role does not hold', () => {
  for (const { role, procedure } of pairs) {
    const name = `${procedure.path} as ${role.key === CUSTOM ? 'usage-only' : role.key}`;
    it(name, async () => {
      const written: StaffAuditEntry[] = [];
      const app = adminTestApp({
        session: fakeSession(role.key),
        rolePermissions: tableRolePermissions(),
        audit: async (entry) => void written.push(entry),
      });
      const res = await app.call(procedure.path, procedure.input);
      if (!procedure.permissions.every((p) => role.held.includes(p))) {
        expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(403);
        expect(written, name).toEqual([]);
      } else {
        expect(res.status, `${name}: ${JSON.stringify(res.data)}`).not.toBe(401);
        expect(res.status, `${name}: ${JSON.stringify(res.data)}`).not.toBe(403);
      }
    });
  }
});

describe('a real sign-in of a user of the custom role', () => {
  let session: StaffTestSession;
  beforeAll(async () => {
    session = await signInStaff(CUSTOM);
    signedUp.push(session.staffId);
  });

  it('passes the gate on usage.daily and is refused tenants.list and staffRoles.list', async () => {
    const staff = staffApp();
    const input = (path: string) => procedures.find((p) => p.path === path)?.input;
    const usage = await staff.call('usage.daily', input('usage.daily'), session.cookie);
    expect(usage.status, JSON.stringify(usage.data)).not.toBe(401);
    expect(usage.status, JSON.stringify(usage.data)).not.toBe(403);
    for (const path of ['tenants.list', 'staffRoles.list']) {
      const res = await staff.call(path, input(path), session.cookie);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(403);
    }
  });
});
