// T12GS03b (docs/design/part-12.md 2.28): a configuration change staff make through the staff app
// (`tenantConfig.draftApply`) is in the workspace's own audit log, read by the workspace's admin
// through the tenant API's `audit.list`, with the staff id and the staff member's display name,
// although the change's own detail holds no name: the name comes from the `staff_access.*` row
// `staffTenantDb` wrote first. The staff and the tenant `audit.list` read the same rows.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { crmWorkspace, type Workspace } from '../overrides/support.ts';

const staff = staffApp();
let owner: StaffTestSession;
let ws: Workspace;

interface Item {
  id: string;
  action: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName?: string | null;
  detail: unknown;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  ws = await crmWorkspace();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('audit.log') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"audit.log": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"audit.log": true}'::jsonb`,
      [ws.tenantId],
    );
  });
}, 120_000);

describe('a staff configuration change in the tenant audit log', () => {
  it('carries the staff id and name for the workspace admin', async () => {
    const call = (name: string, input: Record<string, unknown>) =>
      staff.call(name, { tenantId: ws.tenantId, ...input }, owner.cookie);
    const got = (await call('tenantConfig.draftGet', {})).data as { draft: { rev: number } };
    const role = {
      op: 'add',
      object: {
        id: newId(),
        kind: 'role',
        key: `x_staff_${newId().slice(-8)}`,
        body: { name: { en: 'Made by staff' }, grants: {}, rules: {} },
      },
    };
    const applied = await call('tenantConfig.draftApply', {
      expectedRev: got.draft.rev,
      ops: [role],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);

    const client = testApp().as(ws.session, ws.host);
    const res = await client.call('audit.list', { staffOnly: true, limit: 100 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const mine = (res.data as Page).items.filter((i) => i.actorStaffId === owner.staffId);
    const write = mine.find((i) => i.action === 'staff_access.config_write');
    expect(write).toMatchObject({ actorUserId: null, staffName: 'owner' });
    const change = mine.find((i) => !i.action.startsWith('staff_access.'));
    expect(change, JSON.stringify(mine)).toBeDefined();
    expect(JSON.stringify(change?.detail)).not.toContain('owner');
    expect(change).toMatchObject({ actorUserId: null, staffName: 'owner' });
    expect(JSON.stringify(res.data)).not.toContain('@staff.test');

    // The staff reader pages the same rows (its own `staff_access.audit_read` row aside).
    const staffPage = (
      await staff.call(
        'audit.list',
        { tenantId: ws.tenantId, limit: 200, filter: { actor: owner.staffId } },
        owner.cookie,
      )
    ).data as Page;
    const others = (items: Item[]) =>
      items
        .filter((i) => i.action !== 'staff_access.audit_read')
        .map((i) => i.id)
        .sort();
    expect(others(staffPage.items)).toEqual(others(mine));
  });
});
