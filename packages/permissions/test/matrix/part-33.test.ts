// K2, part 33 (docs/design/part-33.md 5.2, requirements Q33.26): the staff rows of the seven
// `recordTypeMoves` procedures. `list` and `settings` need `recordTypeMoves.read`, the other five
// `recordTypeMoves.manage`. The roles go through `tableRolePermissions()`: `support` holds what its
// row of `staff.roles` says (so migration 3310 is proven too), `owner` every permission whatever its
// row says; three custom roles of this file hold only the read permission, only the manage
// permission, or neither. The expected table is written out here, never read from the contract. The
// staff packages are imported by relative path: `packages/permissions` depends on none.
//
// The file runs on the shared `erp_test`: it never writes the settings row. `settingsSet` gets
// `REFUSED_SETTINGS`, which a role that passes the gate answers with 400, because the valid input
// would change the one settings row of the platform that other tests expect at its defaults
// (the success of the write is proven on a scratch database, procedures.test.ts).
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminContract,
  contractToJson,
  type RecordTypeMoveItem,
} from '../../../api-contract-admin/src/index.ts';
import {
  clearStaffRoleCache,
  tableRolePermissions,
} from '../../../server-admin/src/staff-roles.ts';
import { adminTestApp, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import { REFUSED_SETTINGS } from '../../../server-admin/test/record-type-moves/inputs.ts';

type Permission = 'recordTypeMoves.read' | 'recordTypeMoves.manage';

/** Design 5.2: the permission of each procedure. */
const NEEDS: Readonly<Record<string, Permission>> = {
  list: 'recordTypeMoves.read',
  settings: 'recordTypeMoves.read',
  settingsSet: 'recordTypeMoves.manage',
  prepare: 'recordTypeMoves.manage',
  confirm: 'recordTypeMoves.manage',
  cancel: 'recordTypeMoves.manage',
  retry: 'recordTypeMoves.manage',
};
const PROCEDURES = Object.keys(NEEDS);
const REQUESTS = ['prepare', 'confirm', 'cancel', 'retry'];
const CHANGES = ['settingsSet', ...REQUESTS];

const BOTH: readonly Permission[] = ['recordTypeMoves.read', 'recordTypeMoves.manage'];
const suffix = newId().replaceAll('-', '').slice(-10);
const CUSTOM = {
  'read-only': { key: `ts10s-read-${suffix}`, permissions: ['recordTypeMoves.read'] },
  'manage-only': { key: `ts10s-manage-${suffix}`, permissions: ['recordTypeMoves.manage'] },
  neither: { key: `ts10s-neither-${suffix}`, permissions: ['usage.read'] },
};
type RoleName = 'owner' | 'support' | keyof typeof CUSTOM;

/** Design 5.2 and Q33.20: what each role of this file holds of the two permissions. */
const HELD: Readonly<Record<RoleName, readonly Permission[]>> = {
  owner: BOTH,
  support: ['recordTypeMoves.read'],
  'read-only': ['recordTypeMoves.read'],
  'manage-only': ['recordTypeMoves.manage'],
  neither: [],
};
const ROLES = Object.keys(HELD) as RoleName[];
const roleKey = (role: RoleName): string =>
  role === 'owner' || role === 'support' ? role : CUSTOM[role].key;

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const tenants: string[] = [];
const signedIn: string[] = [];

async function ownTenant(status?: 'closed'): Promise<string> {
  const { tenantId } = await createTestTenant(status ? { status } : {});
  tenants.push(tenantId);
  return tenantId;
}

const inputOf = (procedure: string, tenantId: string, typeId: string = newId()): unknown => {
  if (procedure === 'settings') return undefined;
  if (procedure === 'settingsSet') return REFUSED_SETTINGS;
  if (procedure === 'list') return { tenantId };
  return { tenantId, typeId };
};

/** A staff member of their own with a fake session of the role, on the real roles and audit log. */
function member(role: RoleName) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey: roleKey(role), secondFactor: true },
    rolePermissions: tableRolePermissions(),
  });
  return {
    call: (procedure: string, input: unknown) => app.call(`recordTypeMoves.${procedure}`, input),
    audit: () =>
      sql('select action from platform.staff_audit where staff_id = $1::uuid', [staffId]),
  };
}

const movesOf = (tenantId: string) =>
  sql('select type_id from platform.record_type_moves where tenant_id = $1::uuid', [tenantId]);

/** The tenant of the matrix cases: active, so that no allowed request answers 404. */
let tenant = '';

beforeAll(async () => {
  for (const { key, permissions } of Object.values(CUSTOM)) {
    await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
      key,
      permissions,
    ]);
  }
  clearStaffRoleCache();
  tenant = await ownTenant();
});

afterAll(async () => {
  await sql('delete from platform.record_type_moves where tenant_id = any($1::uuid[])', [tenants]);
  for (const id of tenants) await purgeTenant(id);
  await sql('delete from staff.two_factor where user_id = any($1::uuid[])', [signedIn]);
  await sql('delete from staff."user" where id = any($1::uuid[])', [signedIn]);
  await sql('delete from staff.roles where key = any($1::text[])', [
    Object.values(CUSTOM).map((r) => r.key),
  ]);
});

describe('the staff rows of recordTypeMoves', () => {
  it('the contract has these seven procedures and no other', () => {
    const paths = contractToJson(adminContract)
      .procedures.map((p) => p.path)
      .filter((p) => p.startsWith('recordTypeMoves.'));
    expect(paths.sort()).toEqual(PROCEDURES.map((p) => `recordTypeMoves.${p}`).sort());
    expect(PROCEDURES).toHaveLength(7);
  });

  for (const role of ROLES) {
    for (const procedure of PROCEDURES) {
      it.concurrent(`recordTypeMoves.${procedure} as ${role}`, async () => {
        const who = member(role);
        const res = await who.call(procedure, inputOf(procedure, tenant));
        const said = JSON.stringify(res.data);
        if (HELD[role].includes(NEEDS[procedure] as Permission)) {
          expect([401, 403, 404, 501], said).not.toContain(res.status);
          expect(res.status, said).toBeLessThan(500);
        } else {
          expect(res.status, said).toBe(403);
          expect(res.data, said).toMatchObject({ code: 'FORBIDDEN' });
          expect(await who.audit()).toEqual([]);
        }
      });
    }
  }

  it('no session is 401 on all seven', async () => {
    const app = adminTestApp({ session: null });
    for (const procedure of PROCEDURES) {
      const res = await app.call(`recordTypeMoves.${procedure}`, inputOf(procedure, tenant));
      expect(res.status, procedure).toBe(401);
      expect(res.data, procedure).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
  });

  it('signed in for real, support reads and is refused the five changes', async () => {
    const staff = staffApp();
    const session = await signInStaff('support');
    signedIn.push(session.staffId);
    const call = (procedure: string) =>
      staff.call(`recordTypeMoves.${procedure}`, inputOf(procedure, tenant), session.cookie);
    for (const procedure of ['list', 'settings']) {
      const res = await call(procedure);
      expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
    }
    for (const procedure of CHANGES) {
      const res = await call(procedure);
      expect(res.status, procedure).toBe(403);
      expect(res.data, procedure).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(
      await sql('select action from platform.staff_audit where staff_id = $1::uuid', [
        session.staffId,
      ]),
    ).toEqual([]);
  });

  it('owner requests succeed: prepare, cancel, retry, confirm', async () => {
    const own = await ownTenant();
    const input = { tenantId: own, typeId: newId() };
    const owner = member('owner');
    const ok = async (procedure: string) => {
      const res = await owner.call(procedure, input);
      expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
      return res.data as RecordTypeMoveItem;
    };
    /** The state only the tenant's job writes. */
    const setState = (state: string) =>
      sql(
        `update platform.record_type_moves set state = $3
          where tenant_id = $1::uuid and type_id = $2::uuid`,
        [input.tenantId, input.typeId, state],
      );

    await ok('prepare');
    const { cancelRequestedAt } = await ok('cancel');
    expect(cancelRequestedAt).toEqual(expect.any(String));
    await setState('failed');
    expect((await ok('retry')).cancelRequestedAt).toBe(cancelRequestedAt);
    await setState('ready');
    expect((await ok('confirm')).cancelRequestedAt).toBe(cancelRequestedAt);

    const listed = await member('support').call('list', { tenantId: own });
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect((listed.data as { items: RecordTypeMoveItem[] }).items).toMatchObject([
      { ...input, cancelRequestedAt, retryRequestedAt: expect.any(String) },
    ]);
  });

  it('a closed workspace: 403 without the permission, NOT_FOUND with it', async () => {
    const closed = await ownTenant('closed');
    for (const role of ROLES) {
      const who = member(role);
      for (const procedure of REQUESTS) {
        const res = await who.call(procedure, inputOf(procedure, closed));
        const name = `${procedure} as ${role}: ${JSON.stringify(res.data)}`;
        const allowed = HELD[role].includes('recordTypeMoves.manage');
        expect(res.status, name).toBe(allowed ? 404 : 403);
        expect(res.data, name).toMatchObject({ code: allowed ? 'NOT_FOUND' : 'FORBIDDEN' });
      }
      expect(await who.audit(), role).toEqual([]);
    }
    expect(await movesOf(closed)).toEqual([]);
  });
});
