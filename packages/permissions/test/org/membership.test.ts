// The membership store (design part 12, 2.5; Q12.14, Q12.15): a member's units and groups are
// replaced in one audited change, every refusal writes nothing and leaves the membership as it
// was, the limits come from the tenant's limits or their defaults, and concurrent saves of one
// member never leave two primary units.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  type Membership,
  type MembershipUnitInput,
  ORG_LIMIT_DEFAULTS,
  type OrgUnit,
  type UserGroup,
} from '../../src/index.ts';
import {
  getMembership,
  removeOrgMember,
  saveGroup,
  saveOrgUnit,
  setMembership,
} from '../../src/server/index.ts';
import { actorOf, errorOf, issuesIn } from '../contract/support.ts';

const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
const actor = actorOf(ADMIN);

const makeUnit = (db: TenantDb, name: string): Promise<OrgUnit> =>
  saveOrgUnit(db, actor, { parentId: null, kind: 'team', name: { en: name } });
const archiveUnit = (db: TenantDb, unit: OrgUnit): Promise<OrgUnit> =>
  saveOrgUnit(db, actor, { ...unit, archived: true });
const makeGroup = (db: TenantDb, key: string, archived = false): Promise<UserGroup> =>
  saveGroup(db, actor, { key, name: { en: key }, archived });
const at = (orgUnitId: string, over: Partial<MembershipUnitInput> = {}): MembershipUnitInput => ({
  orgUnitId,
  ...over,
});
const ascending = (ids: string[]): string[] => [...ids].sort();
const EMPTY: Membership = { units: [], groupIds: [] };
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('no such fixture');
  return value;
};

describe('memberships: units and groups of a member', () => {
  let a: TestTenant;
  let b: TestTenant;
  let dbA: TenantDb;
  let dbB: TenantDb;
  const tenants: TestTenant[] = [];
  const admin = (text: string, params: unknown[] = []) =>
    inTenant('admin', a.target, a.tenantId, (c) => c.query(text, params));
  /** Everything a membership write could touch in tenant A, in one row. */
  const trace = async () =>
    (
      await admin(`select (select count(*) from tenant.audit_log)::int as audit,
        (select count(*) from tenant.outbox)::int as outbox,
        (select coalesce(string_agg(user_id || '/' || org_unit_id || '/' || is_primary || '/'
           || include_below, ',' order by user_id, org_unit_id), '') from tenant.user_org_units)
           as units,
        (select coalesce(string_agg(group_id || '/' || user_id, ',' order by group_id, user_id), '')
           from tenant.user_group_members) as members`)
    )[0];
  /** The outbox events `fn` writes in tenant A, sorted by topic and payload. */
  const eventsOf = async (fn: () => Promise<unknown>) => {
    const seen = new Set(
      (await admin('select id::text as id from tenant.outbox')).map((r) => r.id),
    );
    await fn();
    const rows = await admin('select id::text as id, topic, payload::text from tenant.outbox');
    return rows
      .filter((r) => !seen.has(r.id))
      .map((r) => ({ topic: String(r.topic), payload: JSON.parse(String(r.payload)) }))
      .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
  };
  const fresh = async (): Promise<TenantDb> => {
    const t = await createTestTenant();
    tenants.push(t);
    return getTenantDb(t.tenantId);
  };

  // Fixtures of tenant A.
  const USER = newId();
  let units: OrgUnit[];
  let archived: OrgUnit;
  let kept: OrgUnit;
  let g0: UserGroup;
  let g1: UserGroup;
  let archivedGroup: UserGroup;
  let keptGroup: UserGroup;
  let unitOfB: OrgUnit;
  let groupOfB: UserGroup;

  const u = (i: number): string => must(units[i]).id;

  beforeAll(async () => {
    [a, b] = [await createTestTenant(), await createTestTenant()];
    tenants.push(a, b);
    [dbA, dbB] = [getTenantDb(a.tenantId), getTenantDb(b.tenantId)];
    units = [];
    for (const name of ['One', 'Two', 'Three', 'Four']) units.push(await makeUnit(dbA, name));
    archived = await archiveUnit(dbA, await makeUnit(dbA, 'Archived'));
    kept = await makeUnit(dbA, 'Kept');
    [g0, g1] = [await makeGroup(dbA, 'sales'), await makeGroup(dbA, 'support')];
    archivedGroup = await makeGroup(dbA, 'retired', true);
    keptGroup = await makeGroup(dbA, 'kept_group');
    // USER holds `kept` and `keptGroup` before both are archived.
    await setMembership(dbA, actor, USER, [at(u(0), { isPrimary: true }), at(kept.id)], {
      groupIds: [g0.id, keptGroup.id],
    });
    kept = await archiveUnit(dbA, kept);
    keptGroup = await saveGroup(dbA, actor, { ...keptGroup, archived: true });
    unitOfB = await makeUnit(dbB, 'Unit of B');
    groupOfB = await makeGroup(dbB, 'sales');
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  const issue = (path: string, code: string) => ({ path, code });
  type Call = {
    userId?: string;
    units: MembershipUnitInput[];
    groupIds?: string[];
    limit?: number;
  };
  const refusals: [string, () => Call, { path: string; code: string }[]][] = [
    [
      'a user id that is no UUID',
      () => ({ userId: 'someone', units: [] }),
      [issue('userId', 'invalid_id')],
    ],
    [
      'a user id in upper case',
      () => ({ userId: USER.toUpperCase(), units: [] }),
      [issue('userId', 'invalid_id')],
    ],
    [
      'a unit id that is no UUID',
      () => ({ units: [at(u(0)), at('one')] }),
      [issue('units.1.orgUnitId', 'invalid_id')],
    ],
    [
      'a unit id in upper case',
      () => ({ units: [at(u(0).toUpperCase())] }),
      [issue('units.0.orgUnitId', 'invalid_id')],
    ],
    [
      'an isPrimary that is no boolean',
      () => ({ units: [at(u(0), { isPrimary: 'yes' as unknown as boolean })] }),
      [issue('units.0.isPrimary', 'invalid_value')],
    ],
    [
      'a unit that does not exist',
      () => ({ units: [at(u(0)), at(newId())] }),
      [issue('units.1.orgUnitId', 'unknown_org_unit')],
    ],
    [
      "another tenant's unit",
      () => ({ units: [at(unitOfB.id)] }),
      [issue('units.0.orgUnitId', 'unknown_org_unit')],
    ],
    [
      'the same unit twice',
      () => ({ units: [at(u(1)), at(u(2)), at(u(1), { isPrimary: true })] }),
      [issue('units.2.orgUnitId', 'duplicate_org_unit')],
    ],
    [
      'a newly added archived unit',
      () => ({ units: [at(u(0)), at(archived.id)] }),
      [issue('units.1.orgUnitId', 'archived_org_unit')],
    ],
    [
      'two primary units',
      () => ({ units: [at(u(0), { isPrimary: true }), at(u(1), { isPrimary: true })] }),
      [issue('units', 'primary_not_unique')],
    ],
    [
      'more units than org.unitsPerUser of the tenant',
      () => ({ units: [at(u(0)), at(u(1)), at(u(2))], limit: 2 }),
      [issue('units', 'out_of_range')],
    ],
    [
      'more units than the default org.unitsPerUser',
      () => ({
        units: Array.from({ length: ORG_LIMIT_DEFAULTS['org.unitsPerUser'] + 1 }, () =>
          at(newId()),
        ),
      }),
      [issue('units', 'out_of_range')],
    ],
    [
      'a group id that is no UUID',
      () => ({ units: [at(u(0))], groupIds: ['sales'] }),
      [issue('groupIds.0', 'invalid_id')],
    ],
    [
      'a group that does not exist',
      () => ({ units: [at(u(0))], groupIds: [g0.id, newId()] }),
      [issue('groupIds.1', 'unknown_group')],
    ],
    [
      "another tenant's group",
      () => ({ units: [at(u(0))], groupIds: [groupOfB.id] }),
      [issue('groupIds.0', 'unknown_group')],
    ],
    [
      'a newly joined archived group',
      () => ({ units: [at(u(0))], groupIds: [g0.id, archivedGroup.id] }),
      [issue('groupIds.1', 'archived_group')],
    ],
    [
      'a valid set of units with a refused group',
      () => ({ units: [at(u(2), { isPrimary: true })], groupIds: [archivedGroup.id] }),
      [issue('groupIds.0', 'archived_group')],
    ],
    [
      'a refused unit with a valid set of groups',
      () => ({ units: [at(archived.id)], groupIds: [g1.id] }),
      [issue('units.0.orgUnitId', 'archived_org_unit')],
    ],
  ];

  it.each(refusals)(
    'refuses %s, writes nothing and keeps the membership',
    async (_n, call, expected) => {
      const { userId = USER, units: input, groupIds, limit } = call();
      const before = await trace();
      const membership = await getMembership(dbA, USER);
      const limits = limit === undefined ? {} : { limits: { 'org.unitsPerUser': limit } };
      const error = await errorOf(() =>
        setMembership(dbA, actor, userId, input, {
          ...limits,
          ...(groupIds ? { groupIds } : {}),
        }),
      );
      expect(issuesIn(error)).toEqual(expected);
      expect(await trace()).toEqual(before);
      expect(await getMembership(dbA, USER)).toEqual(membership);
    },
  );

  it('a user id that is no UUID has no membership', async () => {
    expect(await getMembership(dbA, 'someone')).toEqual(EMPTY);
    expect(await getMembership(dbA, USER.toUpperCase())).toEqual(EMPTY);
  });

  it('applies the defaults and answers the units sorted by unit id, groups sorted', async () => {
    const user = newId();
    const saved = await setMembership(dbA, actor, user, [
      at(u(3)),
      at(u(1), { isPrimary: true, includeBelow: false }),
      at(u(2), { includeBelow: true }),
      at(u(0), { isPrimary: false }),
    ]);
    const expected: Membership = {
      units: [
        { orgUnitId: u(3), isPrimary: false, includeBelow: true },
        { orgUnitId: u(1), isPrimary: true, includeBelow: false },
        { orgUnitId: u(2), isPrimary: false, includeBelow: true },
        { orgUnitId: u(0), isPrimary: false, includeBelow: true },
      ].sort((x, y) => (x.orgUnitId < y.orgUnitId ? -1 : 1)),
      groupIds: [],
    };
    expect(saved).toEqual(expected);
    expect(await getMembership(dbA, user)).toEqual(expected);
    // Without groupIds the groups are not touched; with them, duplicates collapse.
    const withGroups = await setMembership(dbA, actor, user, [at(u(0))], {
      groupIds: [g1.id, g0.id, g1.id],
    });
    expect(withGroups.groupIds).toEqual(ascending([g0.id, g1.id]));
    const unitsOnly = await setMembership(dbA, actor, user, [at(u(1))]);
    expect(unitsOnly).toEqual({
      units: [{ orgUnitId: u(1), isPrimary: false, includeBelow: true }],
      groupIds: withGroups.groupIds,
    });
  });

  it('replaces the set, and an empty set leaves no units', async () => {
    const user = newId();
    await setMembership(dbA, actor, user, [at(u(0), { isPrimary: true }), at(u(1))]);
    const replaced = await setMembership(dbA, actor, user, [
      at(u(2)),
      at(u(1), { isPrimary: true }),
    ]);
    expect(replaced.units.map((x) => x.orgUnitId)).toEqual(ascending([u(1), u(2)]));
    expect(replaced.units.find((x) => x.isPrimary)?.orgUnitId).toBe(u(1));
    expect(await getMembership(dbA, user)).toEqual(replaced);
    const emptied = await setMembership(dbA, actor, user, [], { groupIds: [] });
    expect(emptied).toEqual(EMPTY);
    expect(await getMembership(dbA, user)).toEqual(EMPTY);
  });

  it('keeps an archived unit and an archived group the member already had', async () => {
    const saved = await setMembership(
      dbA,
      actor,
      USER,
      [at(kept.id, { includeBelow: false }), at(u(1), { isPrimary: true })],
      { groupIds: [keptGroup.id] },
    );
    expect(saved.units).toContainEqual({
      orgUnitId: kept.id,
      isPrimary: false,
      includeBelow: false,
    });
    expect(saved.groupIds).toEqual([keptGroup.id]);
    // Once left, they cannot be newly added again.
    const user = newId();
    await setMembership(dbA, actor, user, [at(u(0))]);
    const error = await errorOf(() => setMembership(dbA, actor, user, [at(kept.id)]));
    expect(issuesIn(error)).toEqual([issue('units.0.orgUnitId', 'archived_org_unit')]);
    // Restore the fixture membership of USER for the other cases.
    await setMembership(dbA, actor, USER, [at(u(0), { isPrimary: true }), at(kept.id)], {
      groupIds: [g0.id, keptGroup.id],
    });
  });

  it('takes org.unitsPerUser from options.limits and from the default', async () => {
    const db = await fresh();
    const many: OrgUnit[] = [];
    for (let i = 0; i <= ORG_LIMIT_DEFAULTS['org.unitsPerUser']; i += 1) {
      many.push(await makeUnit(db, `Unit ${i}`));
    }
    const user = newId();
    const ids = many.map((x) => at(x.id));
    const limits = { 'org.unitsPerUser': 3 };
    expect((await setMembership(db, actor, user, ids.slice(0, 3), { limits })).units).toHaveLength(
      3,
    );
    const overTenant = await errorOf(() =>
      setMembership(db, actor, user, ids.slice(0, 4), { limits }),
    );
    expect(issuesIn(overTenant)).toEqual([issue('units', 'out_of_range')]);
    // A tenant limit above the default allows more than the default.
    const raised = { 'org.unitsPerUser': ORG_LIMIT_DEFAULTS['org.unitsPerUser'] + 1 };
    expect((await setMembership(db, actor, user, ids, { limits: raised })).units).toHaveLength(
      ORG_LIMIT_DEFAULTS['org.unitsPerUser'] + 1,
    );
    const atDefault = ids.slice(0, ORG_LIMIT_DEFAULTS['org.unitsPerUser']);
    expect((await setMembership(db, actor, user, atDefault)).units).toHaveLength(atDefault.length);
    const overDefault = await errorOf(() => setMembership(db, actor, user, ids));
    expect(issuesIn(overDefault)).toEqual([issue('units', 'out_of_range')]);
    expect((await getMembership(db, user)).units).toHaveLength(atDefault.length);
  });

  it('saves units and groups in one change: one audit row and its events', async () => {
    const user = newId();
    let first = EMPTY;
    let second = EMPTY;
    const firstEvents = await eventsOf(async () => {
      first = await setMembership(dbA, actor, user, [at(u(0), { isPrimary: true })], {
        groupIds: [g0.id],
      });
    });
    const secondEvents = await eventsOf(async () => {
      second = await setMembership(dbA, actor, user, [at(u(1)), at(u(0))], { groupIds: [g1.id] });
    });
    const audit = await admin(
      `select action, object_kind, actor_user_id::text as actor, detail::text
       from tenant.audit_log where object_kind = 'user' and object_id = $1 order by at, id`,
      [user],
    );
    const row = { action: 'org_membership.set', object_kind: 'user', actor: ADMIN };
    expect(audit.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) }))).toEqual([
      { ...row, detail: { before: EMPTY, after: first } },
      { ...row, detail: { before: first, after: second } },
    ]);
    const changed = { topic: 'org_membership.changed', payload: { userId: user } };
    const group = (groupId: string) => ({ topic: 'user_group.changed', payload: { groupId } });
    // The first call joined g0; the second left g0 and joined g1.
    expect(firstEvents).toEqual([changed, group(g0.id)]);
    expect(secondEvents).toEqual([changed, ...ascending([g0.id, g1.id]).map(group)]);
    // A save that changes no group emits only the membership event.
    expect(await eventsOf(() => setMembership(dbA, actor, user, [at(u(2))]))).toEqual([changed]);
  });

  it('removeOrgMember deletes units and groups in one change, and writes nothing without rows', async () => {
    const user = newId();
    const held = await setMembership(dbA, actor, user, [at(u(0), { isPrimary: true }), at(u(1))], {
      groupIds: [g0.id, g1.id],
    });
    const before = await trace();
    const events = await eventsOf(() => removeOrgMember(dbA, actor, user));
    expect(await getMembership(dbA, user)).toEqual(EMPTY);
    expect((await trace())?.audit).toBe(Number(before?.audit) + 1);
    const audit = await admin(
      `select action, object_kind, detail::text from tenant.audit_log
        where object_id = $1 and action = 'org_member.remove'`,
      [user],
    );
    expect(audit.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) }))).toEqual([
      { action: 'org_member.remove', object_kind: 'user', detail: { before: held, after: EMPTY } },
    ]);
    expect(events).toEqual([
      { topic: 'org_membership.changed', payload: { userId: user } },
      ...ascending([g0.id, g1.id]).map((groupId) => ({
        topic: 'user_group.changed',
        payload: { groupId },
      })),
    ]);
    // Again, and for a user that never had rows: nothing is written.
    const quiet = await trace();
    await removeOrgMember(dbA, actor, user);
    await removeOrgMember(dbA, actor, newId());
    expect(await trace()).toEqual(quiet);
    expect(issuesIn(await errorOf(() => removeOrgMember(dbA, actor, 'someone')))).toEqual([
      issue('userId', 'invalid_id'),
    ]);
    expect(await trace()).toEqual(quiet);
    // Only that user's rows went.
    expect((await getMembership(dbA, USER)).units.length).toBeGreaterThan(0);
  });

  it('two concurrent saves with different primary units end with one primary and one set', async () => {
    const db = await fresh();
    const [p1, p2, p3] = [
      await makeUnit(db, 'P1'),
      await makeUnit(db, 'P2'),
      await makeUnit(db, 'P3'),
    ];
    for (let round = 0; round < 5; round += 1) {
      const user = newId();
      const setA = [at(p1.id, { isPrimary: true }), at(p2.id)];
      const setB = [at(p2.id, { isPrimary: true }), at(p3.id, { includeBelow: false })];
      const [savedA, savedB] = await Promise.all([
        setMembership(db, actor, user, setA),
        setMembership(db, actor, user, setB),
      ]);
      const final = await getMembership(db, user);
      expect(final.units.filter((x) => x.isPrimary)).toHaveLength(1);
      expect([savedA, savedB]).toContainEqual(final);
    }
  });

  it('maps a primary unit taken in a race (unique index 23505) to primary_not_unique', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const unit = await makeUnit(db, 'Racer');
    const user = newId();
    const count = async () =>
      (
        await inTenant('admin', t.target, t.tenantId, (c) =>
          c.query(`select (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.user_org_units)::int as units`),
        )
      )[0];
    const before = await count();
    let pending: Promise<unknown> = Promise.resolve();
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        // An uncommitted primary row of the user: the store cannot see it, and its insert waits
        // on the unique index until this transaction commits.
        await c.query(
          `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary)
           values ($1::uuid, $2::uuid, $3::uuid, true)`,
          [t.tenantId, user, newId()],
        );
        pending = errorOf(() => setMembership(db, actor, user, [at(unit.id, { isPrimary: true })]));
        const waiting = async () =>
          (
            await c.query(
              `select exists (select 1 from pg_locks w join pg_locks h
                 on h.locktype = 'transactionid' and h.transactionid = w.transactionid
                 and h.granted and h.pid = pg_backend_pid()
                where w.locktype = 'transactionid' and not w.granted) as waiting`,
            )
          )[0]?.waiting === true;
        const until = Date.now() + 10_000;
        while (!(await waiting())) {
          if (Date.now() > until) throw new Error('the store never waited on the unique index');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return null;
      },
      true,
    );
    expect(issuesIn(await pending)).toEqual([issue('units', 'primary_not_unique')]);
    expect(await count()).toEqual({ ...before, units: Number(before?.units) + 1 });
  });
  /** Polls `waiting` on `c` until true, or fails after ten seconds. */
  const until = async (waiting: () => Promise<boolean>, what: string) => {
    const end = Date.now() + 10_000;
    while (!(await waiting())) {
      if (Date.now() > end) throw new Error(`the store never waited on ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  it('removeOrgMember waits for a membership save in flight and then deletes all its rows', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const unit = await makeUnit(db, 'Racer');
    const group = await makeGroup(db, 'racers');
    const user = newId();
    await setMembership(db, actor, user, [at(unit.id)]);
    let pending: Promise<unknown> = Promise.resolve();
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        // A save in flight: it holds the org lock and has replaced the user's rows, uncommitted.
        await c.query(
          `select pg_advisory_xact_lock(hashtextextended('tenant.org_units:' || $1, 0))`,
          [t.tenantId],
        );
        await c.query(
          `delete from tenant.user_org_units where tenant_id = $1::uuid and user_id = $2::uuid`,
          [t.tenantId, user],
        );
        await c.query(
          `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary)
           values ($1::uuid, $2::uuid, $3::uuid, true)`,
          [t.tenantId, user, unit.id],
        );
        await c.query(
          `insert into tenant.user_group_members (tenant_id, group_id, user_id)
           values ($1::uuid, $2::uuid, $3::uuid)`,
          [t.tenantId, group.id, user],
        );
        pending = removeOrgMember(db, actor, user);
        await until(
          async () =>
            (
              await c.query(
                `select exists (select 1 from pg_locks w join pg_locks h
                   on h.locktype = 'advisory' and h.granted and h.pid = pg_backend_pid()
                   and h.classid = w.classid and h.objid = w.objid and h.objsubid = w.objsubid
                  where w.locktype = 'advisory' and not w.granted) as waiting`,
              )
            )[0]?.waiting === true,
          'the org lock',
        );
        return null;
      },
      true,
    );
    await pending;
    expect(await getMembership(db, user)).toEqual(EMPTY);
    const audit = await inTenant('admin', t.target, t.tenantId, (c) =>
      c.query(`select detail::text from tenant.audit_log where action = 'org_member.remove'`),
    );
    expect(audit.map((r) => JSON.parse(String(r.detail)))).toEqual([
      {
        before: {
          units: [{ orgUnitId: unit.id, isPrimary: true, includeBelow: true }],
          groupIds: [group.id],
        },
        after: EMPTY,
      },
    ]);
  });

  it('refuses joining a group that a concurrent save is archiving', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const unit = await makeUnit(db, 'Unit');
    const group = await makeGroup(db, 'closing');
    const user = newId();
    let pending: Promise<unknown> = Promise.resolve();
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        // An archive in flight: the group row is updated, uncommitted (a group update takes no
        // org lock).
        await c.query(
          `update tenant.user_groups set archived_at = now(), version = version + 1
            where tenant_id = $1::uuid and id = $2::uuid`,
          [t.tenantId, group.id],
        );
        pending = errorOf(() =>
          setMembership(db, actor, user, [at(unit.id)], { groupIds: [group.id] }),
        );
        await until(
          async () =>
            (
              await c.query(
                `select exists (select 1 from pg_locks w join pg_locks h
                   on h.locktype = 'transactionid' and h.transactionid = w.transactionid
                   and h.granted and h.pid = pg_backend_pid()
                  where w.locktype = 'transactionid' and not w.granted) as waiting`,
              )
            )[0]?.waiting === true,
          'the group row',
        );
        return null;
      },
      true,
    );
    expect(issuesIn(await pending)).toEqual([issue('groupIds.0', 'archived_group')]);
    expect(await getMembership(db, user)).toEqual(EMPTY);
  });
});
