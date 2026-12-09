// From the procedures to `getUserAttributes` (step T12BS09): every write goes through the API as
// the admin (`org.unitSave`, `org.membershipSet`, `org.groupSave`, `org.groupMembersSet`,
// `members.remove`), and every expectation is the five values `getUserAttributes` reads for the
// user (design part 12, 2.7), in one database and in three (`pnpm test:split`).
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { getUserAttributes } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

interface Unit {
  id: string;
  parentId: string | null;
  kind: string;
  name: Record<string, string>;
  archived: boolean;
  version: number;
}

const app = testApp();
let ws: Workspace;

/** Turns `org.units` on for a tenant before its first call (its state is cached 30 s). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'org.units',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"org.units": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"org.units": true}'::jsonb`,
      [tenantId],
    );
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId);
}, 120_000);

const admin = () => ws.members.admin;
/** Calls a procedure as the admin and expects it to succeed. */
async function ok<T = unknown>(path: string, input?: unknown): Promise<T> {
  const res = await answer<T>(app.as(admin().session, ws.host).call(path, input));
  expect([path, res.status], JSON.stringify(res.data)).toEqual([path, 200]);
  return res.data;
}
const attrs = (m: Member) => getUserAttributes(getTenantDb(ws.tenantId), m.userId);
const sorted = (...ids: string[]) => [...ids].sort();

const unit = (parentId: string | null, label: string) =>
  ok<Unit>('org.unitSave', { parentId, kind: 'department', name: { en: label } });
const resave = (u: Unit, change: Partial<Pick<Unit, 'parentId' | 'archived'>>) =>
  ok<Unit>('org.unitSave', {
    id: u.id,
    parentId: change.parentId === undefined ? u.parentId : change.parentId,
    kind: u.kind,
    name: u.name,
    version: u.version,
    ...(change.archived === undefined ? {} : { archived: change.archived }),
  });

describe('what the pages set is what getUserAttributes reads', () => {
  // A > B > C; the first member on A (includeBelow, primary), the second on C (not below);
  // both in one group. The third member is on a unit of its own, added when a subtree moves.
  let a: Unit;
  let b: Unit;
  let c: Unit;
  let groupId: string;
  const first = () => ws.members.sales;
  const second = () => ws.mover;
  const third = () => ws.members.viewer;

  it('a three-level tree, two members and a group give each member the five values of 2.7', async () => {
    a = await unit(null, 'Head office');
    b = await unit(a.id, 'Sales');
    c = await unit(b.id, 'Team north');
    await ok('org.membershipSet', {
      userId: first().userId,
      units: [{ orgUnitId: a.id, includeBelow: true, isPrimary: true }],
    });
    await ok('org.membershipSet', {
      userId: second().userId,
      units: [{ orgUnitId: c.id, includeBelow: false }],
    });
    groupId = (await ok<{ id: string }>('org.groupSave', { key: 'attr_group', name: { en: 'G' } }))
      .id;
    await ok('org.groupMembersSet', { groupId, userIds: [first().userId, second().userId] });

    const both = sorted(first().userId, second().userId);
    expect(await attrs(first())).toEqual({
      orgUnits: [a.id],
      orgUnitsBelow: sorted(a.id, b.id, c.id),
      groups: [groupId],
      colleagues: both,
      primaryOrgUnit: a.id,
    });
    expect(await attrs(second())).toEqual({
      orgUnits: [c.id],
      orgUnitsBelow: [c.id],
      groups: [groupId],
      colleagues: both,
      primaryOrgUnit: null,
    });
    // A member with no unit and no group is only their own colleague.
    expect(await attrs(admin())).toEqual({
      orgUnits: [],
      orgUnitsBelow: [],
      groups: [],
      colleagues: [admin().userId],
      primaryOrgUnit: null,
    });
  });

  it('moving a subtree changes orgUnitsBelow at once; archiving a unit keeps it there', async () => {
    const d = await unit(null, 'Branch south');
    await ok('org.membershipSet', {
      userId: third().userId,
      units: [{ orgUnitId: d.id, includeBelow: true }],
    });
    expect((await attrs(third())).orgUnitsBelow).toEqual([d.id]);

    b = await resave(b, { parentId: d.id });
    expect((await attrs(first())).orgUnitsBelow).toEqual([a.id]);
    const thirdNow = await attrs(third());
    expect(thirdNow.orgUnitsBelow).toEqual(sorted(d.id, b.id, c.id));
    // The second member's unit C is now below D, not below A.
    expect(thirdNow.colleagues).toEqual(sorted(third().userId, second().userId));
    // The first member still has the second as a colleague through the group.
    expect((await attrs(first())).colleagues).toEqual(sorted(first().userId, second().userId));

    b = await resave(b, { archived: true });
    c = await resave(c, { archived: true });
    expect(b.archived && c.archived).toBe(true);
    expect((await attrs(third())).orgUnitsBelow).toEqual(sorted(d.id, b.id, c.id));
    expect((await attrs(second())).orgUnits).toEqual([c.id]);
    expect((await attrs(second())).orgUnitsBelow).toEqual([c.id]);
  });

  it('members.remove empties the removed member’s lists and drops them from the colleagues of others', async () => {
    await ok('members.remove', { userId: second().userId });
    expect(await attrs(second())).toEqual({
      orgUnits: [],
      orgUnitsBelow: [],
      groups: [],
      colleagues: [second().userId],
      primaryOrgUnit: null,
    });
    const firstNow = await attrs(first());
    expect(firstNow.colleagues).toEqual([first().userId]);
    expect(firstNow.groups).toEqual([groupId]);
    expect((await attrs(third())).colleagues).toEqual([third().userId]);
  });
});
