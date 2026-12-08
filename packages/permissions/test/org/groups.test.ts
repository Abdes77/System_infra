// The group store (design part 12, 2.5; Q12.14, Q12.15): groups are saved with a version, keys
// are unique in the tenant, `org.groupsMax` holds under concurrent creates, members are replaced
// as a whole, an archived group keeps its members and gains none, and a tenant never reaches
// another tenant's groups.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  ORG_GROUP_MEMBERS_MAX,
  ORG_LIMIT_DEFAULTS,
  type UserGroup,
  type UserGroupInput,
} from '../../src/index.ts';
import {
  getMembership,
  listGroups,
  OrgConflictError,
  saveGroup,
  setGroupMembers,
} from '../../src/server/index.ts';
import { actorOf, errorOf, issuesIn } from '../contract/support.ts';

const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
const actor = actorOf(ADMIN);

const groupInput = (over: Partial<UserGroupInput> = {}): UserGroupInput => ({
  key: 'team',
  name: { en: 'Team' },
  ...over,
});
const create = (db: TenantDb, key: string, over: Partial<UserGroupInput> = {}) =>
  saveGroup(db, actor, groupInput({ key, name: { en: key }, ...over }));
/** An update of `group` with its current version; `over` changes what it names. */
const update = (db: TenantDb, group: UserGroup, over: Partial<UserGroupInput> = {}) =>
  saveGroup(db, actor, {
    id: group.id,
    key: group.key,
    name: group.name,
    version: group.version,
    ...over,
  });
const ascending = (ids: string[]): string[] => [...new Set(ids)].sort();
const users = (n: number): string[] => Array.from({ length: n }, () => newId());
const settled = <T>(p: Promise<T>): Promise<T | unknown> =>
  p.then(
    (value) => value,
    (error: unknown) => error,
  );
const isGroup = (value: unknown): value is UserGroup =>
  typeof value === 'object' && value !== null && 'version' in value;

describe('user groups and their members', () => {
  let a: TestTenant;
  let b: TestTenant;
  let dbA: TenantDb;
  let dbB: TenantDb;
  const tenants: TestTenant[] = [];
  const admin = (text: string, params: unknown[] = []) =>
    inTenant('admin', a.target, a.tenantId, (c) => c.query(text, params));
  /** Everything a group write could touch in tenant A, in one row. */
  const trace = async () =>
    (
      await admin(`select (select count(*) from tenant.audit_log)::int as audit,
        (select count(*) from tenant.outbox)::int as outbox,
        (select coalesce(string_agg(id || '/' || key || '/' || name::text || '/' || version || '/'
           || (archived_at is null), ',' order by id), '') from tenant.user_groups) as groups,
        (select coalesce(string_agg(group_id || '/' || user_id, ',' order by group_id, user_id), '')
           from tenant.user_group_members) as members`)
    )[0];
  const fresh = async (): Promise<TenantDb> => {
    const t = await createTestTenant();
    tenants.push(t);
    return getTenantDb(t.tenantId);
  };

  let sales: UserGroup;
  let ofB: UserGroup;

  beforeAll(async () => {
    [a, b] = [await createTestTenant(), await createTestTenant()];
    tenants.push(a, b);
    [dbA, dbB] = [getTenantDb(a.tenantId), getTenantDb(b.tenantId)];
    sales = await create(dbA, 'sales', { name: { en: 'Sales' } });
    ofB = await create(dbB, 'sales', { name: { en: 'Sales of B' } });
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  const issue = (path: string, code: string) => ({ path, code });
  const refusals: [string, () => UserGroupInput, { path: string; code: string }][] = [
    ['an id that is no UUID', () => ({ ...sales, id: 'sales' }), issue('id', 'invalid_id')],
    [
      'an id in upper case',
      () => ({ ...sales, id: sales.id.toUpperCase() }),
      issue('id', 'invalid_id'),
    ],
    ['a key in upper case', () => groupInput({ key: 'Sales' }), issue('key', 'invalid_key')],
    [
      'a key that starts with a digit',
      () => groupInput({ key: '1st' }),
      issue('key', 'invalid_key'),
    ],
    ['a key that starts with _', () => groupInput({ key: '_x' }), issue('key', 'invalid_key')],
    ['a key with a dash', () => groupInput({ key: 'a-b' }), issue('key', 'invalid_key')],
    ['an empty key', () => groupInput({ key: '' }), issue('key', 'invalid_key')],
    [
      'a key of 41 characters',
      () => groupInput({ key: 'a'.repeat(41) }),
      issue('key', 'invalid_key'),
    ],
    ['an empty name', () => groupInput({ name: {} }), issue('name', 'invalid_name')],
    [
      'an untrimmed name text',
      () => groupInput({ name: { en: 'Sales ' } }),
      issue('name', 'invalid_name'),
    ],
    [
      // jsonb cannot hold U+0000: refused here, not by the database.
      'a name text with a NUL character',
      () => groupInput({ name: { en: 'Sa\u0000les' } }),
      issue('name', 'invalid_name'),
    ],
    ['a key another group holds', () => groupInput({ key: 'sales' }), issue('key', 'key_taken')],
    [
      'an update without a version',
      () => ({ ...sales, version: undefined }),
      issue('version', 'version_required'),
    ],
    [
      'an update of a group that does not exist',
      () => ({ ...sales, id: newId() }),
      issue('id', 'unknown_group'),
    ],
    ["an update of another tenant's group", () => ({ ...ofB }), issue('id', 'unknown_group')],
  ];

  it.each(refusals)('refuses %s and writes nothing', async (_name, input, expected) => {
    const before = await trace();
    const error = await errorOf(() => saveGroup(dbA, actor, input()));
    expect(issuesIn(error)).toEqual([expected]);
    expect(await trace()).toEqual(before);
  });

  it('a key of 40 characters is accepted, and the same key in another tenant is no conflict', async () => {
    const long = await create(dbA, `a${'b_9'.repeat(13)}`);
    expect(long.key).toHaveLength(40);
    expect(sales.key).toBe(ofB.key);
  });

  it('creates, renames, archives and unarchives, each as one audited change', async () => {
    const made = await create(dbA, 'audited', { name: { en: 'Audited' } });
    expect(made).toEqual({
      id: made.id,
      key: 'audited',
      name: { en: 'Audited' },
      archived: false,
      version: 1,
      memberCount: 0,
    });
    const renamed = await update(dbA, made, { key: 'audited_2', name: { en: 'A', de: 'B' } });
    expect(renamed).toEqual({ ...made, key: 'audited_2', name: { en: 'A', de: 'B' }, version: 2 });
    await setGroupMembers(dbA, actor, made.id, users(2));
    const closed = await update(dbA, { ...renamed, memberCount: 2 }, { archived: true });
    expect(closed).toEqual({ ...renamed, archived: true, version: 3, memberCount: 2 });
    // A save that omits `archived` keeps it; archiving kept the members.
    const kept = await update(dbA, closed, { name: { en: 'Still archived' } });
    expect(kept).toMatchObject({ archived: true, version: 4, memberCount: 2 });
    const reopened = await update(dbA, kept, { archived: false });
    expect(reopened).toMatchObject({ archived: false, version: 5, memberCount: 2 });
    expect((await listGroups(dbA)).find((g) => g.id === made.id)).toEqual(reopened);

    const audit = await admin(
      `select action, object_kind, actor_user_id::text as actor, detail::text from tenant.audit_log
        where object_kind = 'user_group' and object_id = $1 order by at, id`,
      [made.id],
    );
    const row = { object_kind: 'user_group', actor: ADMIN };
    const saves = audit.filter((r) => r.action !== 'user_group.members_set');
    expect(saves.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) }))).toEqual([
      { ...row, action: 'user_group.create', detail: { before: null, after: made } },
      { ...row, action: 'user_group.update', detail: { before: made, after: renamed } },
      {
        ...row,
        action: 'user_group.update',
        detail: { before: { ...renamed, memberCount: 2 }, after: closed },
      },
      { ...row, action: 'user_group.update', detail: { before: closed, after: kept } },
      { ...row, action: 'user_group.update', detail: { before: kept, after: reopened } },
    ]);
    const events = await admin(
      `select topic, payload::text from tenant.outbox where payload->>'groupId' = $1`,
      [made.id],
    );
    // Five saves and one members_set.
    expect(events.map((r) => ({ ...r, payload: JSON.parse(String(r.payload)) }))).toEqual(
      Array.from({ length: 6 }, () => ({
        topic: 'user_group.changed',
        payload: { groupId: made.id },
      })),
    );
  });

  it('refuses a stale version with OrgConflictError and writes nothing', async () => {
    const group = await create(dbA, 'versioned');
    await update(dbA, group, { name: { en: 'Versioned 2' } });
    const before = await trace();
    const error = await errorOf(() => update(dbA, group, { name: { en: 'Lost update' } }));
    expect(error).toBeInstanceOf(OrgConflictError);
    expect(error).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
    expect(await trace()).toEqual(before);
  });

  it('refuses a key another group holds on an update too', async () => {
    const group = await create(dbA, 'renamer');
    const before = await trace();
    const error = await errorOf(() => update(dbA, group, { key: 'sales' }));
    expect(issuesIn(error)).toEqual([issue('key', 'key_taken')]);
    expect(await trace()).toEqual(before);
    // Its own key is no conflict.
    expect((await update(dbA, group, { name: { en: 'Renamer' } })).key).toBe('renamer');
  });

  it('counts archived groups against org.groupsMax, from the limits and the default', async () => {
    const db = await fresh();
    await update(db, await create(db, 'old'), { archived: true });
    await create(db, 'current');
    const error = await errorOf(() =>
      saveGroup(db, actor, groupInput({ key: 'third' }), { limits: { 'org.groupsMax': 2 } }),
    );
    expect(issuesIn(error)).toEqual([issue('id', 'out_of_range')]);
    expect((await listGroups(db)).map((g) => g.key)).toEqual(['current', 'old']);
    const third = await saveGroup(db, actor, groupInput({ key: 'third' }), {
      limits: { 'org.groupsMax': 3 },
    });
    expect(third.version).toBe(1);
    // An update is no create: it passes at the limit.
    expect(
      (
        await saveGroup(
          db,
          actor,
          { ...third, name: { en: 'Third' } },
          {
            limits: { 'org.groupsMax': 3 },
          },
        )
      ).version,
    ).toBe(2);
    // Without limits the default applies: the tenant is far below it.
    expect(ORG_LIMIT_DEFAULTS['org.groupsMax']).toBeGreaterThan(3);
    expect((await create(db, 'fourth')).version).toBe(1);
  });

  it('replaces the members and answers them sorted, without duplicates', async () => {
    const group = await create(dbA, 'members');
    const [u1, u2, u3, u4] = ascending(users(4));
    const first = await setGroupMembers(dbA, actor, group.id, [u3, u1, u2, u1] as string[]);
    expect(first).toEqual([u1, u2, u3]);
    const second = await setGroupMembers(dbA, actor, group.id, [u4, u2] as string[]);
    expect(second).toEqual([u2, u4]);
    const listed = await listGroups(dbA, { withMembers: true });
    expect(listed.find((g) => g.id === group.id)).toMatchObject({
      memberCount: 2,
      memberIds: [u2, u4],
    });
    expect(await setGroupMembers(dbA, actor, group.id, [])).toEqual([]);

    const audit = await admin(
      `select detail::text from tenant.audit_log
        where action = 'user_group.members_set' and object_id = $1 order by at, id`,
      [group.id],
    );
    expect(audit.map((r) => JSON.parse(String(r.detail)))).toEqual([
      { before: [], after: [u1, u2, u3] },
      { before: [u1, u2, u3], after: [u2, u4] },
      { before: [u2, u4], after: [] },
    ]);
  });

  it('an archived group may lose members but gains none', async () => {
    const group = await create(dbA, 'closing');
    const [u1, u2, u3] = ascending(users(3));
    await setGroupMembers(dbA, actor, group.id, [u1, u2] as string[]);
    await update(dbA, { ...group }, { archived: true });
    const before = await trace();
    const error = await errorOf(() =>
      setGroupMembers(dbA, actor, group.id, [u1, u2, u3] as string[]),
    );
    expect(issuesIn(error)).toEqual([issue('userIds', 'archived_group')]);
    expect(await trace()).toEqual(before);
    expect(await setGroupMembers(dbA, actor, group.id, [u2] as string[])).toEqual([u2]);
    // Keeping the same members is no gain.
    expect(await setGroupMembers(dbA, actor, group.id, [u2] as string[])).toEqual([u2]);
  });

  const memberRefusals: [string, () => [string, string[]], { path: string; code: string }][] = [
    ['a group id that is no UUID', () => ['sales', users(1)], issue('groupId', 'invalid_id')],
    ['a group that does not exist', () => [newId(), users(1)], issue('groupId', 'unknown_group')],
    ["another tenant's group", () => [ofB.id, users(1)], issue('groupId', 'unknown_group')],
    [
      'a user id that is no UUID',
      () => [sales.id, [newId(), 'someone']],
      issue('userIds.1', 'invalid_id'),
    ],
    [
      `more than ${ORG_GROUP_MEMBERS_MAX} distinct user ids`,
      () => [sales.id, users(ORG_GROUP_MEMBERS_MAX + 1)],
      issue('userIds', 'out_of_range'),
    ],
  ];

  it.each(memberRefusals)(
    'setGroupMembers refuses %s and writes nothing',
    async (_n, call, expected) => {
      const [groupId, userIds] = call();
      const before = await trace();
      const error = await errorOf(() => setGroupMembers(dbA, actor, groupId, userIds));
      expect(issuesIn(error)).toEqual([expected]);
      expect(await trace()).toEqual(before);
    },
  );

  it(`accepts ${ORG_GROUP_MEMBERS_MAX} distinct user ids, duplicates not counted`, async () => {
    const group = await create(dbA, 'crowd');
    const many = users(ORG_GROUP_MEMBERS_MAX);
    const saved = await setGroupMembers(dbA, actor, group.id, [...many, ...many.slice(0, 5)]);
    expect(saved).toEqual(ascending(many));
    expect((await listGroups(dbA)).find((g) => g.id === group.id)?.memberCount).toBe(
      ORG_GROUP_MEMBERS_MAX,
    );
    await setGroupMembers(dbA, actor, group.id, []);
  });

  it('lists every group by key with memberCount, and memberIds only withMembers', async () => {
    const db = await fresh();
    const [u1, u2] = ascending(users(2));
    const zeta = await create(db, 'zeta');
    const alpha = await create(db, 'alpha');
    const mid = await update(db, await create(db, 'mid_group'), { archived: true });
    await setGroupMembers(db, actor, zeta.id, [u2, u1] as string[]);
    await setGroupMembers(db, actor, alpha.id, [u2] as string[]);
    const plain = await listGroups(db);
    expect(plain).toEqual([
      { ...alpha, memberCount: 1 },
      { ...mid, memberCount: 0 },
      { ...zeta, memberCount: 2 },
    ]);
    expect(plain.every((g) => !('memberIds' in g))).toBe(true);
    expect(await listGroups(db, { withMembers: false })).toEqual(plain);
    expect(await listGroups(db, { withMembers: true })).toEqual([
      { ...alpha, memberCount: 1, memberIds: [u2] },
      { ...mid, memberCount: 0, memberIds: [] },
      { ...zeta, memberCount: 2, memberIds: [u1, u2] },
    ]);
    // A tenant lists only its own groups.
    expect((await listGroups(dbB)).map((g) => g.id)).toEqual([ofB.id]);
    // The membership of a user names the groups they are in.
    expect((await getMembership(db, u2 as string)).groupIds).toEqual(
      ascending([zeta.id, alpha.id]),
    );
    expect((await getMembership(db, u1 as string)).groupIds).toEqual([zeta.id]);
    expect((await getMembership(dbB, u1 as string)).groupIds).toEqual([]);
  });

  it('two concurrent creates with one key: one is key_taken', async () => {
    const db = await fresh();
    for (let round = 0; round < 5; round += 1) {
      const key = `twin_${round}`;
      const outcomes = await Promise.all([settled(create(db, key)), settled(create(db, key))]);
      expect(outcomes.filter(isGroup)).toHaveLength(1);
      expect(outcomes.filter((o) => !isGroup(o)).map(issuesIn)).toEqual([
        [issue('key', 'key_taken')],
      ]);
    }
    expect(await listGroups(db)).toHaveLength(5);
  });

  it('two concurrent creates one below org.groupsMax: one is out_of_range', async () => {
    const db = await fresh();
    for (let round = 0; round < 5; round += 1) {
      const limits = { 'org.groupsMax': (await listGroups(db)).length + 1 };
      const outcomes = await Promise.all([
        settled(saveGroup(db, actor, groupInput({ key: `left_${round}` }), { limits })),
        settled(saveGroup(db, actor, groupInput({ key: `right_${round}` }), { limits })),
      ]);
      expect(outcomes.filter(isGroup)).toHaveLength(1);
      expect(outcomes.filter((o) => !isGroup(o)).map(issuesIn)).toEqual([
        [issue('id', 'out_of_range')],
      ]);
    }
    expect(await listGroups(db)).toHaveLength(5);
  });

  it('two concurrent setGroupMembers on one group: the result is one of the two sets', async () => {
    const db = await fresh();
    const group = await create(db, 'contested');
    for (let round = 0; round < 5; round += 1) {
      const left = ascending(users(20));
      const right = ascending([...users(20), ...left.slice(0, 5)]);
      const [savedLeft, savedRight] = await Promise.all([
        setGroupMembers(db, actor, group.id, left),
        setGroupMembers(db, actor, group.id, right),
      ]);
      expect(savedLeft).toEqual(left);
      expect(savedRight).toEqual(right);
      const [listed] = await listGroups(db, { withMembers: true });
      expect([left, right]).toContainEqual(listed?.memberIds);
      expect(listed?.memberCount).toBe(listed?.memberIds?.length);
    }
  });

  it('maps a key taken in a race (unique index 23505) to key_taken', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const group = await create(db, 'first');
    const count = async () =>
      (
        await inTenant('admin', t.target, t.tenantId, (c) =>
          c.query(`select (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.user_groups)::int as groups`),
        )
      )[0];
    const before = await count();
    let pending: Promise<unknown> = Promise.resolve();
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        // An uncommitted group holds the key: the store's own check cannot see it, and the
        // update (which takes no org lock) waits on the unique index until this commits.
        await c.query(
          `insert into tenant.user_groups (tenant_id, id, key, name)
           values ($1::uuid, $2::uuid, 'race', '{"en":"Race"}'::jsonb)`,
          [t.tenantId, newId()],
        );
        pending = errorOf(() => update(db, group, { key: 'race' }));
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
    expect(issuesIn(await pending)).toEqual([issue('key', 'key_taken')]);
    expect(await count()).toEqual({ ...before, groups: Number(before?.groups) + 1 });
  });
  it('setGroupMembers refuses a gain on a group that a concurrent save is archiving', async () => {
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const group = await create(db, 'closing');
    const [u1, u2] = ascending(users(2));
    await setGroupMembers(db, actor, group.id, [u1] as string[]);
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
        pending = errorOf(() => setGroupMembers(db, actor, group.id, [u1, u2] as string[]));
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
          if (Date.now() > until) throw new Error('the store never waited on the group row');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return null;
      },
      true,
    );
    expect(issuesIn(await pending)).toEqual([issue('userIds', 'archived_group')]);
    expect((await listGroups(db, { withMembers: true }))[0]?.memberIds).toEqual([u1]);
  });
});
