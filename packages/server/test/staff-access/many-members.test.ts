// `tenantAdmins` in a tenant with more members than the sign-in library returns by default (100):
// an admin or a payment person who joined after the hundredth member is still told
// (docs/design/part-01.md 2.10, "Who is told"; the member limit is the seat limit).
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addOrganizationMember,
  findOrCreateUser,
  listTenantMembers,
} from '../../src/auth/index.ts';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const actor = { userId: null, staffId: null, requestId: 'staff-access-many-members-test' };
const EXTRA = 101;

describe('tenantAdmins in a tenant of more than 100 members', () => {
  let ws: Workspace;
  let newest: { userId: string; email: string };

  beforeAll(async () => {
    ws = await crmWorkspace();
    const tag = ws.tenantId.slice(0, 8);
    for (let i = 0; i < EXTRA; i += 1) {
      const email = `many-${tag}-${i}@example.test`;
      const userId = await findOrCreateUser(email);
      await addOrganizationMember(ws.tenantId, userId);
      newest = { userId, email };
    }
  }, 300_000);

  it('lists every member, oldest first', async () => {
    const members = await listTenantMembers(ws.tenantId);
    expect(members.length).toBeGreaterThan(100);
    expect(members[0]?.userId).toBe(ws.members.admin.userId);
    expect(members.at(-1)).toMatchObject({ userId: newest.userId, email: newest.email });
  });

  it('tells an admin who joined after the hundredth member', async () => {
    await setUserRoles(ws.db, actor, newest.userId, [ROLE_IDS.admin]);
    try {
      const admins = await tenantAdmins(ws.tenantId);
      expect(admins.map((a) => a.userId).sort()).toEqual(
        [ws.members.admin.userId, newest.userId].sort(),
      );
      expect(admins.find((a) => a.userId === newest.userId)?.email).toBe(newest.email);
    } finally {
      await setUserRoles(ws.db, actor, newest.userId, []);
    }
  });

  it('tells a payment person who joined after the hundredth member', async () => {
    await setUserRoles(ws.db, actor, ws.members.admin.userId, [ROLE_IDS.viewer]);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
         on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
        [ws.tenantId, newest.userId],
      ),
    );
    expect(await tenantAdmins(ws.tenantId)).toEqual([
      { userId: newest.userId, email: newest.email, name: expect.any(String) },
    ]);
  });
});
