// The staff permissions `main` added while roles became rows (`credits.read`, `credits.manage` of
// track T11C; `jobs.read`, `jobs.manage` of track T02A) under the rules of track T12A, which
// neither side tested together: a custom role that holds only the read names passes the gate of
// the read procedures of `jobs.*` and `credits.*` and of nothing else there, a role that holds only
// the manage names the other way round, and the delegation rule stops a staff manager without the
// manage names from handing them out, and from changing, removing or assigning a role that holds
// them. Expected permissions come from the contract's meta, never from the reader under test.
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_PERMISSIONS,
} from '@erp/api-contract-admin';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearStaffRoleCache, tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp, createStaffUser } from '../../src/testing.ts';

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const READ = ['credits.read', 'jobs.read'] as const;
const MANAGE = ['credits.manage', 'jobs.manage'] as const;
const MAIN_NAMES: readonly string[] = [...READ, ...MANAGE];

/** The procedures of the two groups `main` added, with the permission their meta names. */
const procedures = contractToJson(adminContract)
  .procedures.filter((p) => /^(jobs|credits)\./.test(p.path))
  .map((p) => ({ path: p.path, permission: (p.meta as unknown as AdminMeta).permission }));

const suffix = Math.random().toString(36).slice(2, 10);
const keys: string[] = [];
const staffIds: string[] = [];
const roleKey = (name: string): string => {
  const key = `t12a-${name}-${suffix}`;
  keys.push(key);
  return key;
};
async function insertRole(name: string, permissions: readonly string[]): Promise<string> {
  const key = roleKey(name);
  await sql('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
    key,
    [...permissions],
  ]);
  return key;
}
/** A real staff user of the role (the rules read the editor's row), with its fake session. */
async function editorOf(key: string) {
  const user = await createStaffUser(key);
  staffIds.push(user.staffId);
  return { staffId: user.staffId, roleKey: key, secondFactor: true as const };
}
const fakeSession = (key: string) => ({
  staffId: '0190f200-0000-7000-8000-0000000c1201',
  roleKey: key,
  secondFactor: true as const,
});
type RoleRow = { permissions: string[]; version: number };
const roleRow = async (key: string): Promise<RoleRow | undefined> =>
  (await sql<RoleRow>('select permissions, version from staff.roles where key = $1', [key]))[0];
const issuesOf = (data: unknown) => (data as { data?: { issues?: unknown } }).data?.issues;

beforeEach(() => clearStaffRoleCache());
afterAll(async () => {
  if (staffIds.length) {
    await sql('delete from staff.two_factor where user_id = any($1::uuid[])', [staffIds]);
    await sql('delete from staff."user" where id = any($1::uuid[])', [staffIds]);
  }
  if (keys.length) await sql('delete from staff.roles where key = any($1::text[])', [keys]);
});

describe('the names main added are names of the vocabulary and of the contract', () => {
  it('has all four in STAFF_PERMISSIONS and at least one procedure for each', () => {
    for (const name of MAIN_NAMES) {
      expect(STAFF_PERMISSIONS as readonly string[], name).toContain(name);
      expect(
        procedures.filter((p) => p.permission === name).length,
        `procedures naming ${name}`,
      ).toBeGreaterThan(0);
    }
    // Every procedure of the two groups names one of the four, so each case below is decided.
    for (const p of procedures) expect(MAIN_NAMES, p.path).toContain(p.permission);
  });
});

describe('a custom role and the gate of jobs.* and credits.*', () => {
  const held: Record<string, readonly string[]> = {};
  beforeAll(async () => {
    held[await insertRole('main-read', READ)] = READ;
    held[await insertRole('main-manage', MANAGE)] = MANAGE;
  });

  it('passes exactly the procedures whose permission its row holds', async () => {
    expect(Object.keys(held)).toHaveLength(2);
    for (const [key, names] of Object.entries(held)) {
      const app = adminTestApp({
        session: fakeSession(key),
        rolePermissions: tableRolePermissions(),
      });
      for (const procedure of procedures) {
        // An input no procedure with a required field accepts: past the gate nothing is written.
        const res = await app.call(procedure.path, {});
        const label = `${procedure.path} as ${key}: ${JSON.stringify(res.data)}`;
        if (names.includes(procedure.permission)) {
          expect(res.status, label).not.toBe(401);
          expect(res.status, label).not.toBe(403);
          expect(res.status, label).toBeLessThan(500);
        } else {
          expect(res.status, label).toBe(403);
        }
      }
    }
  });
});

describe('the delegation rule and the names main added', () => {
  /** Manages staff and reads credits and jobs, without either manage name. */
  let lead: Awaited<ReturnType<typeof editorOf>>;
  let leadApp: ReturnType<typeof adminTestApp>;
  /** Holds every name by its row, without being `owner`. */
  let fullApp: ReturnType<typeof adminTestApp>;

  beforeAll(async () => {
    lead = await editorOf(await insertRole('main-lead', ['staff.manage', ...READ]));
    leadApp = adminTestApp({ session: lead });
    fullApp = adminTestApp({
      session: await editorOf(await insertRole('main-full', STAFF_PERMISSIONS)),
    });
  });

  it.each(MANAGE)('refuses a new role with %s from a manager who lacks it', async (name) => {
    const key = roleKey(`give-${name.replace('.', '-')}`);
    for (const permissions of [[name], [...READ, name]]) {
      const res = await leadApp.call('staffRoles.save', { key, name: 'Give', permissions });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'permissions', code: 'exceeds_own_rights' }]);
    }
    expect(await roleRow(key)).toBeUndefined();
  });

  it('refuses that manager a change, a removal and an assignment of a role holding them', async () => {
    const strong = await insertRole('main-strong', MAIN_NAMES);
    const cases: [string, unknown, unknown][] = [
      // Taking the manage names away is a change of rights the manager does not hold either.
      [
        'staffRoles.save',
        { key: strong, name: 'Strong', permissions: [...READ], version: 1 },
        [{ path: 'permissions', code: 'exceeds_own_rights' }],
      ],
      ['staffRoles.remove', { key: strong }, [{ path: 'key', code: 'exceeds_own_rights' }]],
      [
        'staffUsers.add',
        { email: `main-${suffix}@staff.test`, name: 'N', roleKey: strong },
        [{ path: 'roleKey', code: 'exceeds_own_rights' }],
      ],
    ];
    for (const [procedure, input, issues] of cases) {
      const res = await leadApp.call(procedure, input);
      expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(422);
      expect(issuesOf(res.data), procedure).toEqual(issues);
    }
    expect(await roleRow(strong)).toEqual({ permissions: [...MAIN_NAMES], version: 1 });
    const added = await sql('select id from staff."user" where email = $1', [
      `main-${suffix}@staff.test`,
    ]);
    expect(added).toEqual([]);
  });

  it('lets that manager give the read names, which the gate then reads from the row', async () => {
    const key = roleKey('main-given');
    const res = await leadApp.call('staffRoles.save', {
      key,
      name: 'Given',
      permissions: [...READ],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((await roleRow(key))?.permissions).toEqual([...READ]);
    clearStaffRoleCache();
    expect(await tableRolePermissions()(key)).toEqual([...READ]);
  });

  it('lets a manager who holds all four give all four', async () => {
    const key = roleKey('main-all');
    const res = await fullApp.call('staffRoles.save', {
      key,
      name: 'All four',
      permissions: [...MANAGE, ...READ],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    // Answered and stored in the order of the vocabulary.
    const ordered = STAFF_PERMISSIONS.filter((p) => MAIN_NAMES.includes(p));
    expect((res.data as { permissions: string[] }).permissions).toEqual(ordered);
    expect((await roleRow(key))?.permissions).toEqual(ordered);
  });
});
