// User attributes and their cache (design part 12, 2.7 and 2.8): the five values a role
// condition's `user.*` variables stand for, each checked against a value the test computes on
// its own from the fixture, and a cache that behaves like the role cache (permissions.md §7.4).
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  ATTRIBUTE_CACHE_MAX_ENTRIES,
  ATTRIBUTE_CACHE_TTL_MS,
  type MembershipUnitInput,
  ORG_ATTRIBUTES_CAP,
  type OrgUnit,
  type UserAttributes,
  type UserGroup,
} from '../../src/index.ts';
import {
  createAttributeCache,
  getUserAttributes,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from '../../src/server/index.ts';
import { actorOf, errorOf } from '../contract/support.ts';

const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
const actor = actorOf(ADMIN);

const makeUnit = (db: TenantDb, name: string, parent: OrgUnit | null = null): Promise<OrgUnit> =>
  saveOrgUnit(db, actor, { parentId: parent?.id ?? null, kind: 'team', name: { en: name } });
const archiveUnit = (db: TenantDb, unit: OrgUnit): Promise<OrgUnit> =>
  saveOrgUnit(db, actor, { ...unit, archived: true });
const makeGroup = (db: TenantDb, key: string): Promise<UserGroup> =>
  saveGroup(db, actor, { key, name: { en: key } });
const ascending = (ids: Iterable<string>): string[] => [...new Set(ids)].sort();
const NONE: UserAttributes = {
  orgUnits: [],
  orgUnitsBelow: [],
  groups: [],
  colleagues: [],
  primaryOrgUnit: null,
};

describe('user attributes and their cache', () => {
  let a: TestTenant;
  let b: TestTenant;
  let dbA: TenantDb;
  let dbB: TenantDb;
  let keys = 0;
  const groupKey = () => `g${++keys}`;

  beforeAll(async () => {
    [a, b] = [await createTestTenant(), await createTestTenant()];
    [dbA, dbB] = [getTenantDb(a.tenantId), getTenantDb(b.tenantId)];
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('each value follows the definitions of design 2.7 on a three-level tree', async () => {
    // root ─ x ─ x1, x2
    //      └ y ─ y1
    const root = await makeUnit(dbA, 'root');
    const x = await makeUnit(dbA, 'x', root);
    const y = await makeUnit(dbA, 'y', root);
    const x1 = await makeUnit(dbA, 'x1', x);
    const x2 = await makeUnit(dbA, 'x2', x);
    const y1 = await makeUnit(dbA, 'y1', y);
    const units = [root, x, y, x1, x2, y1];
    const g1 = await makeGroup(dbA, groupKey());
    const g2 = await makeGroup(dbA, groupKey());
    const g3 = await makeGroup(dbA, groupKey());

    const [me, p, q, s, t, v, w, z] = Array.from({ length: 8 }, () => newId()) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const fixture: Record<string, { units: MembershipUnitInput[]; groupIds: string[] }> = {
      [me]: {
        units: [
          { orgUnitId: x.id, isPrimary: true, includeBelow: true },
          { orgUnitId: y.id, includeBelow: false },
        ],
        groupIds: [g1.id, g2.id],
      },
      [p]: { units: [{ orgUnitId: x1.id }], groupIds: [] },
      [q]: { units: [{ orgUnitId: y1.id }], groupIds: [] },
      [s]: { units: [{ orgUnitId: y.id, includeBelow: false }], groupIds: [] },
      [t]: { units: [{ orgUnitId: root.id, isPrimary: true }], groupIds: [] },
      [v]: { units: [], groupIds: [g1.id] },
      [w]: { units: [], groupIds: [g3.id] },
      [z]: { units: [{ orgUnitId: x2.id }], groupIds: [g2.id, g3.id] },
    };
    for (const [userId, m] of Object.entries(fixture)) {
      await setMembership(dbA, actor, userId, m.units, { groupIds: m.groupIds });
    }

    // The expected values, from the fixture and the parents alone.
    const descendants = (id: string): string[] => {
      const children = units.filter((u) => u.parentId === id).map((u) => u.id);
      return [id, ...children.flatMap(descendants)];
    };
    const expected = (userId: string): UserAttributes => {
      const mine = fixture[userId] ?? { units: [], groupIds: [] };
      const below = new Set(
        mine.units.flatMap((u) =>
          u.includeBelow === false ? [u.orgUnitId] : descendants(u.orgUnitId),
        ),
      );
      const groups = new Set(mine.groupIds);
      const colleagues = Object.entries(fixture)
        .filter(
          ([, other]) =>
            other.units.some((u) => below.has(u.orgUnitId)) ||
            other.groupIds.some((g) => groups.has(g)),
        )
        .map(([id]) => id);
      return {
        orgUnits: ascending(mine.units.map((u) => u.orgUnitId)),
        orgUnitsBelow: ascending(below),
        groups: ascending(groups),
        colleagues: ascending([userId, ...colleagues]),
        primaryOrgUnit: mine.units.find((u) => u.isPrimary === true)?.orgUnitId ?? null,
      };
    };

    // The hand-checked answer for the user in the middle of it all.
    expect(await getUserAttributes(dbA, me)).toEqual({
      orgUnits: ascending([x.id, y.id]),
      orgUnitsBelow: ascending([x.id, x1.id, x2.id, y.id]),
      groups: ascending([g1.id, g2.id]),
      colleagues: ascending([me, p, s, v, z]),
      primaryOrgUnit: x.id,
    });
    for (const userId of Object.keys(fixture)) {
      expect(await getUserAttributes(dbA, userId)).toEqual(expected(userId));
    }
  });

  it('archived units, descendants and groups still count; descendants only with includeBelow', async () => {
    const top = await makeUnit(dbA, 'top');
    const mid = await makeUnit(dbA, 'mid', top);
    const leaf = await makeUnit(dbA, 'leaf', mid);
    const group = await makeGroup(dbA, groupKey());
    const [me, atLeaf, inGroup] = [newId(), newId(), newId()];
    await setMembership(dbA, actor, me, [{ orgUnitId: top.id }], { groupIds: [group.id] });
    await setMembership(dbA, actor, atLeaf, [{ orgUnitId: leaf.id }]);
    await setGroupMembers(dbA, actor, group.id, [me, inGroup]);
    await archiveUnit(dbA, top);
    await archiveUnit(dbA, leaf);
    await saveGroup(dbA, actor, { ...group, archived: true });

    expect(await getUserAttributes(dbA, me)).toEqual({
      orgUnits: [top.id],
      orgUnitsBelow: ascending([top.id, mid.id, leaf.id]),
      groups: [group.id],
      colleagues: ascending([me, atLeaf, inGroup]),
      primaryOrgUnit: null,
    });
    // The archived unit may be kept: now without the units below it.
    await setMembership(dbA, actor, me, [{ orgUnitId: top.id, includeBelow: false }]);
    expect(await getUserAttributes(dbA, me)).toEqual({
      orgUnits: [top.id],
      orgUnitsBelow: [top.id],
      groups: [group.id],
      colleagues: ascending([me, inGroup]),
      primaryOrgUnit: null,
    });
  });

  it('a list stops at the smallest ORG_ATTRIBUTES_CAP + 1 ids', async () => {
    expect(ORG_ATTRIBUTES_CAP).toBe(10_000);
    const unit = await makeUnit(dbA, 'crowd');
    const group = await makeGroup(dbA, groupKey());
    const me = newId();
    await setMembership(dbA, actor, me, [{ orgUnitId: unit.id }], { groupIds: [group.id] });
    const others = Array.from({ length: ORG_ATTRIBUTES_CAP + 2 }, () => newId());
    // In bulk, beside the write path: half in the unit, half in the group, a few in both.
    const inUnit = others.slice(0, 5100);
    const inGroup = others.slice(5000);
    await inTenant(
      'migrator',
      a.target,
      a.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id)
           select $1::uuid, u, $2::uuid from unnest($3::uuid[]) as u`,
          [a.tenantId, unit.id, inUnit],
        );
        await c.query(
          `insert into tenant.user_group_members (tenant_id, group_id, user_id)
           select $1::uuid, $2::uuid, u from unnest($3::uuid[]) as u`,
          [a.tenantId, group.id, inGroup],
        );
      },
      true,
    );
    const all = ascending([me, ...others]);
    expect(all).toHaveLength(ORG_ATTRIBUTES_CAP + 3);
    const got = await getUserAttributes(dbA, me);
    expect(got.colleagues).toHaveLength(ORG_ATTRIBUTES_CAP + 1);
    expect(got.colleagues).toEqual(all.slice(0, ORG_ATTRIBUTES_CAP + 1));
    expect(got.orgUnits).toEqual([unit.id]);
    expect(got.groups).toEqual([group.id]);
  });

  it('orgUnitsBelow stops at the smallest ids too; colleagues follow every unit below', async () => {
    // More units below one assignment than the cap (a raised `org.unitsMax`), written in bulk
    // beside the write path, largest id first, in a tenant of its own.
    const wide = await createTestTenant();
    try {
      const db = getTenantDb(wide.tenantId);
      const root = await makeUnit(db, 'wide');
      const children = ascending(Array.from({ length: ORG_ATTRIBUTES_CAP + 2 }, () => newId()));
      await inTenant(
        'migrator',
        wide.target,
        wide.tenantId,
        async (c) => {
          await c.query(
            `insert into tenant.org_units (tenant_id, id, parent_id, kind, name)
             select $1::uuid, u, $2::uuid, 'team', '{"en":"child"}'::jsonb from unnest($3::uuid[]) as u`,
            [wide.tenantId, root.id, [...children].reverse()],
          );
          await c.query(
            `insert into tenant.org_unit_closure (tenant_id, ancestor_id, descendant_id, depth)
             select $1::uuid, u, u, 0 from unnest($3::uuid[]) as u
             union all
             select $1::uuid, $2::uuid, u, 1 from unnest($3::uuid[]) as u`,
            [wide.tenantId, root.id, [...children].reverse()],
          );
        },
        true,
      );
      const [me, mate] = [newId(), newId()];
      await setMembership(db, actor, me, [{ orgUnitId: root.id }]);
      // On the unit with the largest id, which the capped list leaves out.
      await setMembership(db, actor, mate, [{ orgUnitId: children.at(-1) as string }]);
      const all = ascending([root.id, ...children]);
      expect(all).toHaveLength(ORG_ATTRIBUTES_CAP + 3);
      const got = await getUserAttributes(db, me);
      expect(got.orgUnitsBelow).toEqual(all.slice(0, ORG_ATTRIBUTES_CAP + 1));
      expect(got.orgUnits).toEqual([root.id]);
      expect(got.colleagues).toEqual(ascending([me, mate]));
    } finally {
      await purgeTenant(wide.tenantId);
    }
  });

  it('each database handle answers with its own tenant only', async () => {
    const me = newId();
    const [unitA, unitB] = [await makeUnit(dbA, 'in a'), await makeUnit(dbB, 'in b')];
    const [childA, childB] = [
      await makeUnit(dbA, 'a child', unitA),
      await makeUnit(dbB, 'b child', unitB),
    ];
    const [groupA, groupB] = [await makeGroup(dbA, groupKey()), await makeGroup(dbB, groupKey())];
    const [mateA, mateB] = [newId(), newId()];
    await setMembership(dbA, actor, me, [{ orgUnitId: unitA.id, isPrimary: true }], {
      groupIds: [groupA.id],
    });
    await setMembership(dbB, actor, me, [{ orgUnitId: unitB.id, isPrimary: true }], {
      groupIds: [groupB.id],
    });
    await setMembership(dbA, actor, mateA, [{ orgUnitId: childA.id }]);
    await setMembership(dbB, actor, mateB, [], { groupIds: [groupB.id] });
    const inA: UserAttributes = {
      orgUnits: [unitA.id],
      orgUnitsBelow: ascending([unitA.id, childA.id]),
      groups: [groupA.id],
      colleagues: ascending([me, mateA]),
      primaryOrgUnit: unitA.id,
    };
    const inB: UserAttributes = {
      orgUnits: [unitB.id],
      orgUnitsBelow: ascending([unitB.id, childB.id]),
      groups: [groupB.id],
      colleagues: ascending([me, mateB]),
      primaryOrgUnit: unitB.id,
    };
    expect(await getUserAttributes(dbA, me)).toEqual(inA);
    expect(await getUserAttributes(dbB, me)).toEqual(inB);
    const cache = createAttributeCache({ now: () => 0 });
    for (let round = 0; round < 2; round++) {
      expect(await cache.get(dbA, me)).toEqual(inA);
      expect(await cache.get(dbB, me)).toEqual(inB);
      expect(await cache.get(dbB, mateA)).toEqual({ ...NONE, colleagues: [mateA] });
    }
  });

  it('the cache serves an entry for ttlMs, then reads it again; clear() empties it', async () => {
    expect(ATTRIBUTE_CACHE_TTL_MS).toBe(30_000);
    expect(ATTRIBUTE_CACHE_MAX_ENTRIES).toBe(10_000);
    const [u1, u2, u3] = [
      await makeUnit(dbA, 'c1'),
      await makeUnit(dbA, 'c2'),
      await makeUnit(dbA, 'c3'),
    ];
    const me = newId();
    let t = 1_000_000;
    const cache = createAttributeCache({ ttlMs: 1000, now: () => t });
    await setMembership(dbA, actor, me, [{ orgUnitId: u1.id }]);
    expect((await cache.get(dbA, me)).orgUnits).toEqual([u1.id]);
    await setMembership(dbA, actor, me, [{ orgUnitId: u2.id }]);
    t += 999;
    expect((await cache.get(dbA, me)).orgUnits).toEqual([u1.id]);
    t += 1;
    expect((await cache.get(dbA, me)).orgUnits).toEqual([u2.id]);
    await setMembership(dbA, actor, me, [{ orgUnitId: u3.id }]);
    expect((await cache.get(dbA, me)).orgUnits).toEqual([u2.id]);
    cache.clear();
    expect((await cache.get(dbA, me)).orgUnits).toEqual([u3.id]);

    // With the default time to live a change is served after 30 seconds.
    const defaults = createAttributeCache({ now: () => t });
    expect((await defaults.get(dbA, me)).orgUnits).toEqual([u3.id]);
    await setMembership(dbA, actor, me, [{ orgUnitId: u1.id }]);
    t += ATTRIBUTE_CACHE_TTL_MS - 1;
    expect((await defaults.get(dbA, me)).orgUnits).toEqual([u3.id]);
    t += 1;
    expect((await defaults.get(dbA, me)).orgUnits).toEqual([u1.id]);
  });

  it('the cache drops the entries loaded longest ago beyond maxEntries', async () => {
    const [before, after] = [await makeUnit(dbA, 'e1'), await makeUnit(dbA, 'e2')];
    const [u, v, w] = [newId(), newId(), newId()];
    let t = 0;
    const cache = createAttributeCache({ ttlMs: 60_000, now: () => t++, maxEntries: 2 });
    for (const user of [u, v, w]) {
      await setMembership(dbA, actor, user, [{ orgUnitId: before.id }]);
      expect((await cache.get(dbA, user)).orgUnits).toEqual([before.id]);
    }
    for (const user of [u, w]) await setMembership(dbA, actor, user, [{ orgUnitId: after.id }]);
    // w is still held; u was dropped when w was loaded and is read again.
    expect((await cache.get(dbA, w)).orgUnits).toEqual([before.id]);
    expect((await cache.get(dbA, u)).orgUnits).toEqual([after.id]);
  });

  it('the cache evicts by load order: serving keeps an entry in place, a reload moves it last', async () => {
    const [one, two, three] = [
      await makeUnit(dbA, 'o1'),
      await makeUnit(dbA, 'o2'),
      await makeUnit(dbA, 'o3'),
    ];
    const at = (db: TenantDb, user: string, unit: OrgUnit) =>
      setMembership(db, actor, user, [{ orgUnitId: unit.id }]);
    const units = async (cache: ReturnType<typeof createAttributeCache>, user: string) =>
      (await cache.get(dbA, user)).orgUnits;
    const [u, v, w] = [newId(), newId(), newId()];
    for (const user of [u, v, w]) await at(dbA, user, one);
    let t = 0;
    const cache = createAttributeCache({ ttlMs: 1000, now: () => t, maxEntries: 2 });
    expect(await units(cache, u)).toEqual([one.id]);
    t = 1;
    expect(await units(cache, v)).toEqual([one.id]);
    t = 2;
    expect(await units(cache, u)).toEqual([one.id]);
    for (const user of [u, v]) await at(dbA, user, two);
    t = 3;
    // Loading w drops u, loaded first, although u was served last.
    expect(await units(cache, w)).toEqual([one.id]);
    expect(await units(cache, v)).toEqual([one.id]);
    expect(await units(cache, u)).toEqual([two.id]);

    // An entry read again after its time to live counts as loaded then.
    const [p, q, r] = [newId(), newId(), newId()];
    for (const user of [p, q, r]) await at(dbA, user, one);
    t = 10_000;
    const again = createAttributeCache({ ttlMs: 1000, now: () => t, maxEntries: 2 });
    expect(await units(again, p)).toEqual([one.id]);
    t += 900;
    expect(await units(again, q)).toEqual([one.id]);
    await at(dbA, p, two);
    t += 100;
    expect(await units(again, p)).toEqual([two.id]);
    await at(dbA, p, three);
    t += 1;
    // Loading r drops q, now the entry loaded longest ago; p is still held.
    expect(await units(again, r)).toEqual([one.id]);
    expect(await units(again, p)).toEqual([two.id]);
  });

  it('a changed answer leaves the cache as it was; a failed load is not kept', async () => {
    const unit = await makeUnit(dbA, 'kept');
    const group = await makeGroup(dbA, groupKey());
    const me = newId();
    await setMembership(dbA, actor, me, [{ orgUnitId: unit.id, isPrimary: true }], {
      groupIds: [group.id],
    });
    const cache = createAttributeCache({ now: () => 0 });
    const first = await cache.get(dbA, me);
    const snapshot = structuredClone(first);
    first.orgUnits.push('changed');
    first.orgUnitsBelow.length = 0;
    first.groups.pop();
    first.colleagues.push('changed');
    first.primaryOrgUnit = null;
    const second = await cache.get(dbA, me);
    expect(second).toEqual(snapshot);
    expect(second.colleagues).not.toBe((await cache.get(dbA, me)).colleagues);

    let down = true;
    const flaky: TenantDb = {
      tenantId: dbA.tenantId,
      read: (fn) => (down ? Promise.reject(new Error('database down')) : dbA.read(fn)),
    };
    const fresh = createAttributeCache({ now: () => 0 });
    expect(await errorOf(() => fresh.get(flaky, me))).toMatchObject({ message: 'database down' });
    down = false;
    expect(await fresh.get(flaky, me)).toEqual(snapshot);
  });

  it('the five values come from one snapshot while the membership changes (review)', async () => {
    // A membership change committed after the read's first statement must not show in any of
    // the values: a mix of before and after is a state that never existed.
    const [one, two] = [await makeUnit(dbA, 'snap one'), await makeUnit(dbA, 'snap two')];
    const [g1, g2] = [await makeGroup(dbA, groupKey()), await makeGroup(dbA, groupKey())];
    const [me, mate1, mate2] = [newId(), newId(), newId()];
    await setMembership(dbA, actor, me, [{ orgUnitId: one.id, isPrimary: true }], {
      groupIds: [g1.id],
    });
    await setMembership(dbA, actor, mate1, [{ orgUnitId: one.id }]);
    await setMembership(dbA, actor, mate2, [{ orgUnitId: two.id }]);
    let moved = false;
    const racing: TenantDb = {
      tenantId: dbA.tenantId,
      read: (fn) =>
        dbA.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (async (text: string, params?: readonly unknown[]) => {
              const rows = await tx.query(text, params);
              if (!moved) {
                moved = true;
                await setMembership(dbA, actor, me, [{ orgUnitId: two.id, isPrimary: true }], {
                  groupIds: [g2.id],
                });
              }
              return rows;
            }) as typeof tx.query,
          }),
        ),
    };
    expect(await getUserAttributes(racing, me)).toEqual({
      orgUnits: [one.id],
      orgUnitsBelow: [one.id],
      groups: [g1.id],
      colleagues: ascending([me, mate1]),
      primaryOrgUnit: one.id,
    });
    expect(moved).toBe(true);
    expect(await getUserAttributes(dbA, me)).toEqual({
      orgUnits: [two.id],
      orgUnitsBelow: [two.id],
      groups: [g2.id],
      colleagues: ascending([me, mate2]),
      primaryOrgUnit: two.id,
    });
  });

  it('a user id that is no UUID has nothing; a user without rows is their only colleague', async () => {
    for (const id of ['nobody', '', newId().toUpperCase(), `${newId()} `]) {
      expect(await getUserAttributes(dbA, id)).toEqual(NONE);
    }
    const loner = newId();
    expect(await getUserAttributes(dbA, loner)).toEqual({ ...NONE, colleagues: [loner] });
    expect(await createAttributeCache().get(dbA, loner)).toEqual({ ...NONE, colleagues: [loner] });
  });
});
