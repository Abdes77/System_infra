// What staff do in the workspace itself since T12HS11 (Q12.95): the six procedures `tenantConfig.*` and
// `audit.list` stay in the staff contract and answer one thing, `CONFLICT` `use_support_signin`, after the
// session and the permission as before. No tenant database is opened, no row is written, in the tenant's log
// or in the staff audit, and whether the tenant exists is not said either.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import * as erpDb from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffAuditEntry } from '../src/audit.ts';
import { setStaffTenantAccessForTests } from '../src/tenant-access.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return { ...real, getTenantDb: vi.fn(real.getTenantDb) };
});

let tenantId = '';
let owner: StaffTestSession;
const opened = vi.fn();

const INPUTS: [string, (id: string) => Record<string, unknown>][] = [
  ['tenantConfig.draftGet', (id) => ({ tenantId: id })],
  ['tenantConfig.draftApply', (id) => ({ tenantId: id, expectedRev: 0, ops: [] })],
  ['tenantConfig.draftDiscard', (id) => ({ tenantId: id, expectedRev: 0 })],
  ['tenantConfig.publish', (id) => ({ tenantId: id, baseVersion: 1, expectedRev: 0, note: 'n' })],
  ['tenantConfig.versions', (id) => ({ tenantId: id })],
  ['tenantConfig.rollback', (id) => ({ tenantId: id, toVersion: 1, expectedVersion: 2 })],
  ['audit.list', (id) => ({ tenantId: id, limit: 5, filter: { action: 'member.add' } })],
];
const MOVED = {
  status: 409,
  data: { code: 'CONFLICT', defined: true, data: { reason: 'use_support_signin' } },
};

/** The rows of the tenant's log and of the staff audit that name this staff member. */
async function rows(): Promise<number> {
  const [log] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const found = await c.query<{ n: number }>(
      `select ((select count(*) from tenant.audit_log where tenant_id = $1::uuid)
             + (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid))::int as n`,
      [tenantId],
    );
    await c.query('commit');
    return found;
  });
  const audit = await withConn('migrator', 'platform', (c) =>
    c.query('select 1 from platform.staff_audit where staff_id = $1', [owner.staffId]),
  );
  return Number(log?.n) + audit.length;
}

beforeAll(async () => {
  tenantId = (await createTestTenant()).tenantId;
  owner = await signInStaff('owner');
  setStaffTenantAccessForTests({ write: opened, opened });
}, 60_000);
beforeEach(() => {
  opened.mockClear();
  vi.mocked(erpDb.getTenantDb).mockClear();
});
afterAll(async () => {
  setStaffTenantAccessForTests(null);
  await purgeTenant(tenantId);
});

it('are the whole group tenantConfig and audit.list', () => {
  const moved = contractToJson(adminContract)
    .procedures.map((p) => p.path)
    .filter((path) => /^(tenantConfig|audit)\./.test(path));
  expect(moved.sort()).toEqual(INPUTS.map(([name]) => name).sort());
});

describe.each(INPUTS)('%s', (name, input) => {
  it('answers use_support_signin, opens no tenant and writes nothing', async () => {
    const app = staffApp();
    const before = await rows();
    expect(await app.call(name, input(tenantId), owner.cookie)).toMatchObject(MOVED);
    // The same for a tenant nobody has and for an id that is none.
    for (const id of [newId(), 'x']) {
      expect(await app.call(name, input(id), owner.cookie)).toMatchObject(MOVED);
    }
    expect(erpDb.getTenantDb).not.toHaveBeenCalled();
    expect(opened).not.toHaveBeenCalled();
    expect(await rows()).toBe(before);
  });

  it('is refused without its permission and without a session, as before', async () => {
    const written: StaffAuditEntry[] = [];
    const permission = name === 'audit.list' ? 'audit.read' : 'config.edit';
    const others = adminTestApp({
      session: { staffId: newId(), roleKey: 'nobody', secondFactor: true },
      rolePermissions: () =>
        ['tenants.read', 'audit.read', 'config.edit', 'support.signin'].filter(
          (held) => held !== permission,
        ),
      audit: async (entry) => void written.push(entry),
    });
    expect(await others.call(name, input(tenantId))).toMatchObject({
      status: 403,
      data: { code: 'FORBIDDEN' },
    });
    expect((await staffApp().call(name, input(tenantId), '')).status).toBe(401);
    expect(written).toEqual([]);
    expect(erpDb.getTenantDb).not.toHaveBeenCalled();
  });
});
