// A configuration change staff make (docs/design/part-12.md 2.28, 2.30; Q12.95): in the workspace itself,
// signed in there by a support link. The builder takes it as the member's own, whom it is judged by, and
// the workspace's audit log, read by its admin through the tenant API's `audit.list`, names both the member
// and the staff member, with the staff member's name: for the change of the draft, the publish and the
// rollback. The staff API itself answers `use_support_signin`, and its audit has the sign-in alone.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { ADMIN_ROLE, COMPANY, crmWorkspace, type Workspace } from '../overrides/support.ts';

const staff = staffApp();
const client = testApp();
let owner: StaffTestSession;
let ws: Workspace;
let userId = '';
/** The staff member's browser on the workspace's address, after the support sign-in. */
let support: { cookie: string };

interface Item {
  id: string;
  action: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName?: string | null;
  detail: unknown;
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
  const members = (await staff.call('tenants.get', { tenantId: ws.tenantId }, owner.cookie))
    .data as { members: { userId: string; email: string }[] };
  userId = members.members.find((m) => m.email === ws.email)?.userId ?? '';
  const started = await staff.call(
    'support.start',
    { tenantId: ws.tenantId, userId, reason: 'Ticket 95', staffId: owner.staffId },
    owner.cookie,
  );
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  const link = new URL((started.data as { url: string }).url);
  const redeemed = await client.as(null, ws.host).get(`${link.pathname}${link.search}`);
  expect(redeemed.status).toBe(302);
  const cookies = redeemed.headers.getSetCookie().map((c) => c.split(';')[0]);
  support = { cookie: cookies.join('; ') };
}, 120_000);

/** A call of the workspace's own API by the staff member who is signed in there. */
async function inWorkspace<T>(name: string, input?: unknown): Promise<T> {
  const res = await client.as(support, ws.host).call(name, input);
  expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

describe('a configuration change by staff after a support sign-in', () => {
  it('is made in the workspace, and its log names the member, the staff member and their name', async () => {
    const role = {
      op: 'add',
      object: {
        id: newId(),
        kind: 'role',
        key: `x_staff_${newId().slice(-8)}`,
        body: { name: { en: 'Made by staff' }, grants: {}, rules: {} },
      },
    };
    const { draft } = await inWorkspace<{ draft: { rev: number; baseVersion: number } }>(
      'builder.draftGet',
    );
    const { rev } = await inWorkspace<{ rev: number }>('builder.draftApply', {
      expectedRev: draft.rev,
      ops: [role],
    });
    const { version } = await inWorkspace<{ version: number }>('builder.publish', {
      baseVersion: draft.baseVersion,
      expectedRev: rev,
      note: 'by staff',
    });
    await inWorkspace('builder.rollback', {
      toVersion: draft.baseVersion,
      expectedVersion: version,
    });

    const res = await client
      .as(ws.session, ws.host)
      .call('audit.list', { staffOnly: true, limit: 100 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const mine = (res.data as { items: Item[] }).items;
    const by = { actorUserId: userId, actorStaffId: owner.staffId, staffName: 'owner' };
    // Newest first.
    expect(mine.map((i) => i.action)).toEqual([
      'config.rollback',
      'config.publish',
      'config.draft.apply',
      'staff_access.start',
    ]);
    for (const item of mine) expect(item, item.action).toMatchObject(by);
    expect(JSON.stringify(res.data)).not.toContain('@staff.test');
    expect(JSON.stringify(res.data)).not.toContain('Ticket 95');
  });

  it("is judged by the workspace's own features, as a member's is", async () => {
    const step = newId();
    const id = newId();
    const workflow = {
      op: 'add',
      object: {
        id,
        kind: 'workflow',
        key: `x_staff_wf_${id.slice(-8)}`,
        body: {
          name: { en: 'W' },
          enabled: true,
          start: step,
          trigger: { kind: 'record', typeId: COMPANY, on: ['created'] },
          runAs: { kind: 'role', roleId: ADMIN_ROLE },
          steps: [{ id: step, type: 'notify', to: { roles: [ADMIN_ROLE] }, title: { en: 'T' } }],
        },
      },
    };
    const { draft } = await inWorkspace<{ draft: { rev: number } }>('builder.draftGet');
    const res = await client
      .as(support, ws.host)
      .call('builder.draftApply', { expectedRev: draft.rev, ops: [workflow] });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      data: { issues: [{ path: 'ops.0', code: 'feature_off', message: 'workflows.core' }] },
    });
  });

  it('leaves the sign-in alone in the staff audit, and the staff API sends staff to it', async () => {
    const asked = await staff.call(
      'tenantConfig.draftGet',
      { tenantId: ws.tenantId },
      owner.cookie,
    );
    expect(asked).toMatchObject({ status: 409, data: { data: { reason: 'use_support_signin' } } });
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select action from platform.staff_audit where staff_id = $1 and target = $2', [
        owner.staffId,
        `tenant:${ws.tenantId}`,
      ]),
    );
    expect(rows).toEqual([{ action: 'support.start' }]);
  });
});
