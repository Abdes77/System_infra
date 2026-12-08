// K1, org units and groups (design part 12, 5.2, T12B): a unit of B as the parent of a new unit
// of A, a unit of B in A's membership, a group of B in A's group members; the member of both
// tenants, with units and groups in both, seen from A through the API and through the attribute
// reads with A's database; a member of A without `manageMembers` listing groups; and B's closure
// rows read as `erp_client` with A's tenant set. Each case has a control that shows the same call
// works with A's ids, and B is unchanged after each.
import './faults.ts';
import { tenantDatabases, withConn } from '@erp/db/testing';
import {
  getUserAttributes,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type Answer, callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, refresh, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const actor = { userId: null, staffId: null, requestId: 'k1-org-units' };
const app = testApp();
let w: World;
let before: Record<string, string>;
/** A member of A whose only role grants nothing: no `manageMembers`. */
let plainOnA: TestSession;
/** A unit of B under B's unit: B's closure has a row of depth 1. */
let bChildId: string;

beforeAll(async () => {
  w = await createWorld(app);
  const child = await saveOrgUnit(w.b.db, actor, {
    parentId: w.b.ids.orgUnitId,
    kind: 'team',
    code: `${w.b.sentinel}c`,
    name: { en: `${w.b.sentinel} child unit` },
  });
  bChildId = child.id;
  w.b.ownIds.push(bChildId);
  // The member of both tenants has units and groups in both.
  await setMembership(
    w.a.db,
    actor,
    w.dual.userId,
    [{ orgUnitId: w.a.ids.orgUnitId, isPrimary: true }],
    { groupIds: [w.a.ids.groupId] },
  );
  await setMembership(
    w.b.db,
    actor,
    w.dual.userId,
    [
      { orgUnitId: w.b.ids.orgUnitId, isPrimary: true },
      { orgUnitId: bChildId, includeBelow: false },
    ],
    { groupIds: [w.b.ids.groupId] },
  );
  // A's spare member keeps only A's own role, which grants nothing, before its first call.
  await setUserRoles(w.a.db, actor, w.a.ids.spareId, [w.a.ids.roleId]);
  plainOnA = await signInAs(`spare.${w.a.sentinel}@example.test`, w.a.ids.host);
  before = await fingerprint(w.b);
}, 180_000);

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const codesOf = (answer: Answer): string[] =>
  ((answer.data as { data?: { issues?: { code: string }[] } }).data?.issues ?? []).map(
    (i) => i.code,
  );

describe('org units and groups across tenants', () => {
  it("tenant procedure org.unitSave: a new unit of A under B's unit is unknown_org_unit", async () => {
    const input = (parentId: string) => ({
      parentId,
      kind: 'team',
      name: { en: 'k1 child' },
    });
    const refused = await callAs(app, asA(), 'org.unitSave', input(w.b.ids.orgUnitId));
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(codesOf(refused)).toEqual(['unknown_org_unit']);
    expect(leaksOf(refused.data, w.b, [w.b.ids.orgUnitId])).toEqual([]);
    const control = await callAs(app, asA(), 'org.unitSave', input(w.a.ids.orgUnitId));
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(control.data).toMatchObject({ parentId: w.a.ids.orgUnitId });
    await expectBUnchanged();
  });

  it("tenant procedure org.membershipSet: B's unit in A's membership is unknown_org_unit", async () => {
    const input = (orgUnitId: string) => ({
      userId: w.a.ids.memberId,
      units: [{ orgUnitId, isPrimary: true }],
    });
    const refused = await callAs(app, asA(), 'org.membershipSet', input(w.b.ids.orgUnitId));
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(codesOf(refused)).toEqual(['unknown_org_unit']);
    expect(leaksOf(refused.data, w.b, [w.b.ids.orgUnitId])).toEqual([]);
    const control = await callAs(app, asA(), 'org.membershipSet', input(w.a.ids.orgUnitId));
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    await expectBUnchanged();
  });

  it("tenant procedure org.groupMembersSet: B's group is unknown_group", async () => {
    // The member of both stays in A's group: the later cases read it there.
    const input = (groupId: string) => ({ groupId, userIds: [w.a.ids.memberId, w.dual.userId] });
    const refused = await callAs(app, asA(), 'org.groupMembersSet', input(w.b.ids.groupId));
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(codesOf(refused)).toEqual(['unknown_group']);
    expect(leaksOf(refused.data, w.b, [w.b.ids.groupId])).toEqual([]);
    const control = await callAs(app, asA(), 'org.groupMembersSet', input(w.a.ids.groupId));
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    await expectBUnchanged();
  });

  it('tenant procedure org.membershipGet: the member of both tenants, read in A, has only A’s units and groups', async () => {
    const res = await callAs(app, asA(), 'org.membershipGet', { userId: w.dual.userId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      units: [{ orgUnitId: w.a.ids.orgUnitId, isPrimary: true, includeBelow: true }],
      groupIds: [w.a.ids.groupId],
    });
    expect(leaksOf(res.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it("tenant table user_org_units: the attributes of the member of both, read with A's database, hold none of B's ids", async () => {
    const attributes = await getUserAttributes(w.a.db, w.dual.userId);
    expect(attributes.orgUnits).toEqual([w.a.ids.orgUnitId]);
    expect(attributes.groups).toEqual([w.a.ids.groupId]);
    expect(attributes.primaryOrgUnit).toBe(w.a.ids.orgUnitId);
    expect(leaksOf(attributes, w.b)).toEqual([]);
    // The control: B's database gives B's.
    const inB = await getUserAttributes(w.b.db, w.dual.userId);
    expect(inB.orgUnits).toEqual([w.b.ids.orgUnitId, bChildId].sort());
    await expectBUnchanged();
  });

  it("tenant procedure org.groupsList: A's member without manageMembers gets the counts, no memberIds and nothing of B", async () => {
    await refresh(w.a);
    const res = await callAs(
      app,
      { host: w.a.ids.host, cookie: plainOnA.cookie },
      'org.groupsList',
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const groups = (res.data as { groups: { id: string; memberCount: number }[] }).groups;
    expect(groups.map((g) => g.id)).toEqual([w.a.ids.groupId]);
    for (const g of groups) {
      expect(g).not.toHaveProperty('memberIds');
      expect(g.memberCount).toBeGreaterThan(0);
    }
    expect(leaksOf(res.data, w.b)).toEqual([]);
    // The control: A's owner holds `manageMembers` and gets the member ids.
    const owner = await callAs(app, asA(), 'org.groupsList');
    expect(owner.status).toBe(200);
    expect((owner.data as { groups: { memberIds?: string[] }[] }).groups[0]?.memberIds).toContain(
      w.dual.userId,
    );
    await expectBUnchanged();
  });

  it("tenant table org_unit_closure: as erp_client with A's tenant set, no row of B's closure is read", async () => {
    const bRows = await w.b.db.read((tx) =>
      tx.query<{ ancestor_id: string; descendant_id: string }>(
        `select ancestor_id::text as ancestor_id, descendant_id::text as descendant_id
           from tenant.org_unit_closure where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    expect(bRows.length).toBeGreaterThanOrEqual(3);
    const bUnits = new Set([w.b.ids.orgUnitId, bChildId]);
    const seen: string[] = [];
    for (const { target } of tenantDatabases()) {
      const rows = await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        const found = await c.query(
          `select tenant_id::text as t, ancestor_id::text as a, descendant_id::text as d
             from tenant.org_unit_closure`,
        );
        await c.query('rollback');
        return found;
      });
      for (const r of rows) seen.push(String(r.t), String(r.a), String(r.d));
    }
    expect(seen.filter((id) => bUnits.has(id) || id === w.b.ids.tenantId)).toEqual([]);
    // The control: A's own closure row is read.
    expect(seen).toContain(w.a.ids.orgUnitId);
    await expectBUnchanged();
  });
});
