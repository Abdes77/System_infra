// T20BS06a: portal roles in `portalUsers.invite` and `.update` (design part 20, 2.10, 2.17). Each
// refusal with its code and path, the stored form, the limit `portal.rolesPerUser`, the delegation
// rule on every role added, taken away or handed over with the user (a new address, another linked
// record or none), and that all of it is judged as it is under the lock of role assignments; and an
// invitation with roles at the ceiling `portal.users` (track T20C): the roles are judged first. A
// refusal writes nothing and sends nothing. One tenant; every test makes its own portal users.
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { callAs } from '../isolation/api.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { answer, COMPANY, crmWorkspace, DEAL, objectOf, type Workspace } from './support.ts';

afterAll(removeSupportStaff);

interface Row {
  id: string;
  email: string;
  record: { typeId: string; id: string } | null;
  roleIds: string[];
  version: number;
}
interface Issue {
  path: string;
  code: string;
}

const all = { allow: true };
const ofRecord = {
  allow: true,
  when: {
    v: 1,
    root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
  },
};
const role = (key: string, body: Record<string, unknown>): ConfigObject =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: {}, ...body },
  }) as ConfigObject;
const portalRole = (key: string, rules: Record<string, unknown> = {}) =>
  role(key, { audience: 'portal', rules });
const manager = (key: string, rules: Record<string, unknown> = {}) =>
  role(key, { grants: { manageMembers: true }, rules });

const [DEALS, COMPANIES, OWN, EMPTY] = [
  portalRole('x_p_deals', { [DEAL]: { read: all } }),
  portalRole('x_p_companies', { [COMPANY]: { read: all } }),
  portalRole('x_p_own', { [COMPANY]: { read: ofRecord } }),
  portalRole('x_p_empty'),
];
const MANY = Array.from({ length: 21 }, (_, n) => portalRole(`x_p_many_${n}`));
/** Manages members and reads every company; holds only the rule of `x_p_own`; reads nothing. */
const [BY_COMPANY, BY_RECORD, BY_NOTHING] = [
  manager('x_m_company', { [COMPANY]: { read: all } }),
  manager('x_m_record', { [COMPANY]: { read: ofRecord } }),
  manager('x_m_nothing'),
];
const idsOf = (roles: ConfigObject[]) => roles.map((r) => r.id);

const seedActor = { userId: null, staffId: null, requestId: 'portal-users-roles' };
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
// Role assignments are cached 30 s per process; these tests change them and read them at once.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let first: string;
let second: string;

/** `admin` covers every role here. */
type Who = 'admin' | 'company' | 'record' | 'nothing';
const memberOf = (who: Who) =>
  ws.members[
    ({ admin: 'admin', company: 'sales', record: 'limited', nothing: 'viewer' } as const)[who]
  ];
const call = <T = Row>(who: Who, path: string, input: unknown, by = app) =>
  answer<T>(by.as(memberOf(who).session, ws.host).call(path, input));
const issuesOf = (data: unknown): Issue[] | undefined =>
  (data as { data?: { issues?: Issue[] } }).data?.issues;
const exceeds = (...roles: ConfigObject[]) =>
  idsOf(roles)
    .sort()
    .map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));
const NOT_PORTAL = { path: 'roleIds', code: 'not_portal_role' };
const OUT_OF_RANGE = { path: 'roleIds', code: 'out_of_range' };
const address = () => `${unique('pur')}@example.test`;

/** Runs `sql` as the table owner inside the tenant's database, the tenant set. */
async function owned<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = (await c.query(sql, params)) as T[];
    await c.query('commit');
    return rows;
  });
}

/** Everything a write of these procedures leaves: the users, their audit rows and the events. */
const written = () =>
  owned(
    `select (select jsonb_agg(to_jsonb(u) order by u.id) from tenant.portal_users u) as users,
            (select count(*)::int from ${AUDIT_LOG_SOURCE} a) as audit,
            (select count(*)::int from ${OUTBOX_SOURCE} o) as events`,
  );
const stored = async (id: string) =>
  (
    await owned<{ role_ids: string[]; version: number }>(
      'select to_jsonb(role_ids) as role_ids, version from tenant.portal_users where id = $1::uuid',
      [id],
    )
  )[0];
/** The audit detail of the user's last write. */
const detailOf = async (id: string) =>
  (
    await owned<{ detail: Record<string, unknown> }>(
      `select detail from ${AUDIT_LOG_SOURCE} a where detail ->> 'portalUserId' = $1
        order by at desc, id desc limit 1`,
      [id],
    )
  )[0]?.detail;

/** A portal user with these role ids, written past every rule. */
async function user(roleIds: string[], recordId: string | null = first): Promise<string> {
  const { portalUserId } = await seedPortalUser({
    tenantId: ws.tenantId,
    email: address(),
    roleIds,
    ...(recordId === null ? {} : { record: { typeId: COMPANY, id: recordId } }),
  });
  return portalUserId;
}

/** The call is refused with these issues, and writes nothing and sends nothing. */
async function refused(
  who: Who,
  path: 'portalUsers.invite' | 'portalUsers.update',
  input: Record<string, unknown>,
  issues: Issue[],
  by = app,
): Promise<void> {
  const [before, since] = [await written(), Date.now()];
  const res = await call(who, path, input, by);
  expect([res.status, issuesOf(res.data)], JSON.stringify(res.data)).toEqual([422, issues]);
  expect(await written()).toEqual(before);
  if (input.email) expect(await readFakeInboxSince(input.email as string, since)).toEqual([]);
}
async function done(who: Who, path: string, input: unknown): Promise<Row> {
  const res = await call(who, path, input);
  expect(res.status, `${path} as ${who}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

/** Publishes these operations; written by the setup, so no publisher is judged. */
async function publishOps(ops: unknown[]): Promise<void> {
  const draft = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as DraftOp[],
  });
  await publish(ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

/** How many transactions wait for the advisory lock of this tenant that `c` holds. */
const WAITING = `select count(*)::int as n from pg_locks w join pg_locks h
  on h.locktype = 'advisory' and h.granted and h.pid = pg_backend_pid()
  and (w.database, w.classid, w.objid, w.objsubid) = (h.database, h.classid, h.objid, h.objsubid)
  where w.locktype = 'advisory' and not w.granted`;

/**
 * Holds the lock of role assignments (or `lock`) until every call waits for it, then runs
 * `meanwhile` and lets go: what the calls read before the lock is then older than what they judge by.
 */
async function underLock<T>(
  calls: (() => Promise<T>)[],
  meanwhile: (c: SqlRunner) => Promise<unknown> = async () => {},
  lock: 'tenant.user_roles' | 'tenant.portal_users' = 'tenant.user_roles',
): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `${lock}:${ws.tenantId}`,
    ]);
    const running = calls.map((run) => run());
    await vi.waitFor(
      async () => {
        const [row] = await c.query<{ n: number }>(WAITING);
        expect(Number(row?.n)).toBe(calls.length);
      },
      { timeout: 10_000, interval: 20 },
    );
    await meanwhile(c);
    await c.query('commit');
    return Promise.all(running);
  });
}

const assign = (who: Who, roles: ConfigObject[]) =>
  setUserRoles(ws.db, seedActor, memberOf(who).userId, idsOf(roles));

async function setLimits(limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, '{"portal": true}'::jsonb, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features,
             limits = excluded.limits`,
      [ws.tenantId, JSON.stringify({ 'email.external': 1000, ...limits })],
    ),
  );
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    ...[DEALS, COMPANIES, OWN, EMPTY, ...MANY],
    ...[BY_COMPANY, BY_RECORD, BY_NOTHING],
  ]);
  await assign('company', [BY_COMPANY]);
  await assign('record', [BY_RECORD]);
  await assign('nothing', [BY_NOTHING]);
  await withConn('migrator', 'platform', (c) =>
    c.query('insert into platform.features (key) values ($1) on conflict do nothing', ['portal']),
  );
  await setLimits({});
  const create = async (name: string) =>
    (
      await done('admin', 'records.create', {
        typeId: COMPANY,
        values: { [COMPANY_NAME]: name },
      })
    ).id;
  [first, second] = [await create('First company'), await create('Second company')];
}, 60_000);
afterAll(async () => {
  await purgeTenant(ws.tenantId);
});

describe('what roleIds may name', () => {
  it('a member role, an unknown id, no id at all and text get one answer: not_portal_role', async () => {
    const id = await user([]);
    for (const bad of [BY_NOTHING.id, newId(), DEALS.id.toUpperCase(), 'nonsense']) {
      const roleIds = [bad, EMPTY.id];
      await refused('admin', 'portalUsers.invite', { email: address(), name: 'P', roleIds }, [
        NOT_PORTAL,
      ]);
      await refused('admin', 'portalUsers.update', { id, version: 1, roleIds }, [NOT_PORTAL]);
    }
    // One issue per id, and nothing about rights beside it.
    await refused(
      'nothing',
      'portalUsers.update',
      { id, version: 1, roleIds: [newId(), DEALS.id, BY_NOTHING.id] },
      [NOT_PORTAL, NOT_PORTAL],
    );
  });

  it('stores them sorted and once each, answers them, and names them in the audit detail', async () => {
    const wanted = idsOf([DEALS, COMPANIES, EMPTY]).sort();
    const email = address();
    const since = Date.now();
    const made = await done('admin', 'portalUsers.invite', {
      email,
      name: 'Sorted',
      roleIds: [...wanted].reverse().concat(wanted),
    });
    expect(made).toMatchObject({ roleIds: wanted, version: 1 });
    expect(await stored(made.id)).toEqual({ role_ids: wanted, version: 1 });
    expect(await detailOf(made.id)).toEqual({
      portalUserId: made.id,
      record: null,
      roleIds: wanted,
    });
    expect(await readFakeInboxSince(email, since)).toHaveLength(1);

    const next = idsOf([EMPTY, COMPANIES]).sort();
    const changed = await done('admin', 'portalUsers.update', {
      id: made.id,
      version: 1,
      roleIds: [...next].reverse(),
    });
    expect(changed).toMatchObject({ roleIds: next, version: 2, email });
    expect(await stored(made.id)).toEqual({ role_ids: next, version: 2 });
    expect(await detailOf(made.id)).toEqual({
      portalUserId: made.id,
      changed: ['roleIds'],
      record: null,
      roleIds: next,
      version: 2,
    });
    const events = await owned<{ payload: unknown }>(
      `select payload from ${OUTBOX_SOURCE} o where payload ->> 'portalUserId' = $1`,
      [made.id],
    );
    expect(events).toEqual([
      { payload: { portalUserId: made.id } },
      { payload: { portalUserId: made.id } },
    ]);
  });

  it('at most portal.rolesPerUser, 20 by default, counted without duplicates', async () => {
    const many = idsOf(MANY);
    const twenty = many.slice(0, 20);
    const base = { name: 'Many' };
    await refused('nothing', 'portalUsers.invite', { ...base, email: address(), roleIds: many }, [
      OUT_OF_RANGE,
    ]);
    const made = await done('nothing', 'portalUsers.invite', {
      ...base,
      email: address(),
      roleIds: [...twenty, ...twenty],
    });
    expect(made.roleIds).toHaveLength(20);
    const more = { id: made.id, version: 1, roleIds: many };
    await refused('nothing', 'portalUsers.update', more, [OUT_OF_RANGE]);

    // An override raises or lowers it; a new app reads the limits again.
    try {
      await setLimits({ 'portal.rolesPerUser': 21 });
      const raised = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      expect((await call('nothing', 'portalUsers.update', more, raised)).status).toBe(200);
      await setLimits({ 'portal.rolesPerUser': 2 });
      const lowered = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      const by = (n: number) =>
        call(
          'nothing',
          'portalUsers.update',
          { id: made.id, version: 2, roleIds: many.slice(0, n) },
          lowered,
        );
      const three = await by(3);
      expect([three.status, issuesOf(three.data)]).toEqual([422, [OUT_OF_RANGE]]);
      expect((await by(2)).status).toBe(200);
    } finally {
      await setLimits({});
    }
  });
});

describe('the delegation rule', () => {
  it('an invitation gives only what the caller covers', async () => {
    const roleIds = idsOf([DEALS, COMPANIES, EMPTY]);
    const input = () => ({ email: address(), name: 'Invited', roleIds });
    await refused('nothing', 'portalUsers.invite', input(), exceeds(DEALS, COMPANIES));
    await refused('company', 'portalUsers.invite', input(), exceeds(DEALS));
    expect((await done('admin', 'portalUsers.invite', input())).roleIds).toEqual(roleIds.sort());
    const own = { ...input(), roleIds: idsOf([COMPANIES, EMPTY]) };
    expect((await done('company', 'portalUsers.invite', own)).roleIds).toHaveLength(2);
  });

  it('an update is judged by the roles added and removed, not by those that stay', async () => {
    const id = await user(idsOf([DEALS]));
    const update = (version: number, ...roles: ConfigObject[]) => ({
      id,
      version,
      roleIds: idsOf(roles),
    });
    // Add: beside a role the caller does not cover, which stays.
    await refused('nothing', 'portalUsers.update', update(1, DEALS, COMPANIES), exceeds(COMPANIES));
    await done('company', 'portalUsers.update', update(1, DEALS, COMPANIES));
    // Remove.
    await refused('company', 'portalUsers.update', update(2, COMPANIES), exceeds(DEALS));
    await refused('nothing', 'portalUsers.update', update(2), exceeds(DEALS, COMPANIES));
    await done('company', 'portalUsers.update', update(2, DEALS));
    // Replace: both sides are named.
    await refused('nothing', 'portalUsers.update', update(3, COMPANIES), exceeds(DEALS, COMPANIES));
    await refused('company', 'portalUsers.update', update(3, COMPANIES), exceeds(DEALS));
    await done('admin', 'portalUsers.update', update(3, COMPANIES));
    // A role that gives nothing needs no more than managing members.
    await done('nothing', 'portalUsers.update', update(4, COMPANIES, EMPTY));
    expect(await stored(id)).toEqual({ role_ids: idsOf([COMPANIES, EMPTY]).sort(), version: 5 });
  });

  it('the rule on user.portalRecord is given only by who reads that type without a condition', async () => {
    const input = () => ({ email: address(), name: 'Own', roleIds: [OWN.id] });
    // `record` holds the very same rule, which gives a member nothing.
    await refused('record', 'portalUsers.invite', input(), exceeds(OWN));
    await refused('nothing', 'portalUsers.invite', input(), exceeds(OWN));
    await done('company', 'portalUsers.invite', input());
  });

  it('a stored id that is no live portal role is taken away without rights, and not given again', async () => {
    const [dead, member] = [newId(), BY_COMPANY.id];
    const id = await user([dead, member, EMPTY.id]);
    await refused(
      'nothing',
      'portalUsers.update',
      { id, version: 1, roleIds: [dead, member, EMPTY.id] },
      [NOT_PORTAL, NOT_PORTAL],
    );
    // A new name touches no role, dead ones included.
    await done('nothing', 'portalUsers.update', { id, version: 1, name: 'Renamed' });
    expect((await stored(id))?.role_ids).toHaveLength(3);
    await done('nothing', 'portalUsers.update', { id, version: 2, roleIds: [EMPTY.id] });
    expect(await stored(id)).toEqual({ role_ids: [EMPTY.id], version: 3 });
  });

  it('a support session is judged as the member it entered', async () => {
    const session = await supportSession(app, memberOf('company').userId, ws);
    const give = (roles: ConfigObject[]) =>
      answer<Row>(
        app.as(session, ws.host).call('portalUsers.invite', {
          email: address(),
          name: 'Support',
          roleIds: idsOf(roles),
        }),
      );
    const wide = await give([DEALS, COMPANIES]);
    expect([wide.status, issuesOf(wide.data)]).toEqual([422, exceeds(DEALS)]);
    expect((await give([COMPANIES])).status).toBe(200);
  });
});

describe('roles kept by a user who becomes somebody else or stands for another record', () => {
  const moves: [string, () => Record<string, unknown>, 'linked' | 'unlinked'][] = [
    ['a new address', () => ({ email: address() }), 'linked'],
    ['another record', () => ({ record: { typeId: COMPANY, id: second } }), 'linked'],
    ['no record any more', () => ({ record: null }), 'linked'],
    ['a first record', () => ({ record: { typeId: COMPANY, id: first } }), 'unlinked'],
  ];

  it.each(moves)('%s: each role kept must be covered', async (_, change, state) => {
    const at = state === 'linked' ? first : null;
    const field = Object.keys(change())[0] as string;
    const wide = await user(idsOf([DEALS, COMPANIES]), at);
    await refused(
      'company',
      'portalUsers.update',
      { id: wide, version: 1, ...change() },
      exceeds(DEALS),
    );
    // Naming the same roles again, or taking them away in the same write, changes nothing of that.
    const same = { id: wide, version: 1, ...change(), roleIds: idsOf([DEALS, COMPANIES]) };
    await refused('company', 'portalUsers.update', same, exceeds(DEALS));
    const without = { ...same, roleIds: [COMPANIES.id] };
    await refused('company', 'portalUsers.update', without, exceeds(DEALS));

    // Who covers them may; an id that is no live portal role does not go along.
    const dead = newId();
    const id = await user([dead, BY_COMPANY.id, ...idsOf([COMPANIES, OWN])], at);
    const kept = idsOf([COMPANIES, OWN]).sort();
    const row = await done('company', 'portalUsers.update', { id, version: 1, ...change() });
    expect(row).toMatchObject({ roleIds: kept, version: 2 });
    expect(await stored(id)).toEqual({ role_ids: kept, version: 2 });
    const detail = await detailOf(id);
    expect(detail).toMatchObject({ changed: [field, 'roleIds'], roleIds: kept });
    expect(JSON.stringify(detail)).not.toContain('@');
    // The user with the wide roles is moved by who covers both.
    expect(
      (await done('admin', 'portalUsers.update', { id: wide, version: 1, ...change() })).roleIds,
    ).toEqual(idsOf([DEALS, COMPANIES]).sort());
  });

  it('the rule on user.portalRecord is no way to a record: the link stays where it is', async () => {
    const id = await user([OWN.id]);
    const mine = { id, version: 1, email: address() };
    await refused('nothing', 'portalUsers.update', mine, exceeds(OWN));
    await refused('record', 'portalUsers.update', { ...mine, record: null }, exceeds(OWN));
    await refused('record', 'portalUsers.update', { id, version: 1, record: null }, exceeds(OWN));
  });

  it('dead ids alone need no rights and go', async () => {
    const id = await user([newId(), BY_COMPANY.id]);
    await done('nothing', 'portalUsers.update', { id, version: 1, email: address() });
    expect(await stored(id)).toEqual({ role_ids: [], version: 2 });
  });

  it('the same address and the same record hand nothing over: no right is asked, no id goes', async () => {
    const ids = [newId(), DEALS.id].sort();
    const id = await user(ids);
    const [row] = await owned<{ email: string }>(
      'select email from tenant.portal_users where id = $1::uuid',
      [id],
    );
    const same = {
      id,
      version: 1,
      email: ` ${row?.email.toUpperCase()} `,
      record: { typeId: COMPANY, id: first },
    };
    await done('company', 'portalUsers.update', same);
    expect(await stored(id)).toEqual({ role_ids: ids, version: 2 });
    expect(await detailOf(id)).toMatchObject({ changed: ['email', 'record'], roleIds: ids });
  });
});

describe('what a write judges is read under the lock', () => {
  const inviting = (who: Who, roleId: string) => () =>
    call(who, 'portalUsers.invite', { email: address(), name: 'Raced', roleIds: [roleId] });
  const outcome = (res: { status: number; data: unknown } | undefined) => [
    res?.status,
    issuesOf(res?.data),
  ];

  it('a role taken from the actor meanwhile counts no more, one given meanwhile counts', async () => {
    const id = await user([COMPANIES.id]);
    const removing = () => call('company', 'portalUsers.update', { id, version: 1, roleIds: [] });
    const move = () => call('company', 'portalUsers.update', { id, version: 1, email: address() });
    const before = await stored(id);
    try {
      const results = await underLock([inviting('company', COMPANIES.id), removing, move], (c) =>
        c.query('delete from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid', [
          ws.tenantId,
          memberOf('company').userId,
        ]),
      );
      for (const res of results) expect(outcome(res)).toEqual([422, exceeds(COMPANIES)]);
      expect(await stored(id)).toEqual(before);
    } finally {
      await assign('company', [BY_COMPANY]);
    }
    try {
      const [given] = await underLock([inviting('nothing', COMPANIES.id)], (c) =>
        c.query(
          'insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)',
          [ws.tenantId, memberOf('nothing').userId, BY_COMPANY.id],
        ),
      );
      expect(outcome(given)).toEqual([200, undefined]);
    } finally {
      await assign('nothing', [BY_NOTHING]);
    }
  });

  it('a publish meanwhile: the role is judged as published then, and a removed one is none', async () => {
    const late = portalRole('x_p_late');
    const { rev: _rev, ...object } = late;
    await publishOps([{ op: 'add', object }]);
    expect(outcome(await inviting('company', late.id)())).toEqual([200, undefined]);
    const wider = { ...late.body, rules: { [DEAL]: { read: all } } };
    const [widened] = await underLock([inviting('company', late.id)], () =>
      publishOps([{ op: 'update', id: late.id, body: wider }]),
    );
    expect(outcome(widened)).toEqual([422, exceeds(late)]);
    const [removed] = await underLock([inviting('admin', late.id)], () =>
      publishOps([{ op: 'remove', id: late.id }]),
    );
    expect(outcome(removed)).toEqual([422, [NOT_PORTAL]]);
  });

  it('of two updates at once one is CONFLICT', async () => {
    const id = await user([EMPTY.id]);
    const results = await underLock([
      () => call('admin', 'portalUsers.update', { id, version: 1, roleIds: idsOf([EMPTY, DEALS]) }),
      () => call('admin', 'portalUsers.update', { id, version: 1, roleIds: [COMPANIES.id] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200);
    expect(await stored(id)).toEqual({ role_ids: winner?.data.roleIds, version: 2 });
  });

  it('a write that names no role, address or record does not wait for the lock', async () => {
    const id = await user([DEALS.id]);
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`,
        [ws.tenantId],
      );
      await done('nothing', 'portalUsers.update', { id, version: 1, name: 'Not waiting' });
      await done('nothing', 'portalUsers.invite', { email: address(), name: 'P', roleIds: [] });
      await done('nothing', 'portalUsers.invite', {
        email: address(),
        name: 'Not waiting either',
      });
      await c.query('rollback');
    });
  });
});

describe('an invitation with roles at the ceiling of portal users', () => {
  /** Runs `fn` with an app that reads a ceiling with `free` places left, enforced. */
  async function withPlaces(
    free: number,
    fn: (limited: typeof app, ceiling: number) => Promise<void>,
  ): Promise<void> {
    const ceiling = (await count()) + free;
    try {
      await setLimits({ 'portal.users': ceiling, 'limits.enforce': 1 });
      await fn(testApp({ roles: createRoleCache({ ttlMs: 0 }) }), ceiling);
    } finally {
      await setLimits({});
    }
  }
  const count = async () =>
    (await owned<{ n: number }>('select count(*)::int as n from tenant.portal_users'))[0]
      ?.n as number;
  const input = (...roles: ConfigObject[]) => ({
    email: address(),
    name: 'At the ceiling',
    ...(roles.length ? { roleIds: idsOf(roles) } : {}),
  });
  const full = (ceiling: number) => ({
    code: 'QUOTA_EXCEEDED',
    status: 402,
    data: { key: 'portal.users', used: ceiling, limit: ceiling },
  });
  /**
   * The tenant's portal users, and the audit rows and events of invitations. A made invitation also
   * writes the row of its email, which is not counted here.
   */
  const totals = async () => {
    const [row] = await owned<{ users: number; invites: number; invited: number }>(
      `select (select count(*)::int from tenant.portal_users) as users,
              (select count(*)::int from ${AUDIT_LOG_SOURCE} a
                where a.action = 'portal.user.invite') as invites,
              (select count(*)::int from ${OUTBOX_SOURCE} o
                where o.topic = 'portal.user.invited') as invited`,
    );
    return [row?.users ?? 0, row?.invites ?? 0, row?.invited ?? 0];
  };
  const plusOne = (before: number[]) => before.map((n) => n + 1);

  it('a role the caller does not cover is named, not the ceiling', async () => {
    await withPlaces(0, async (limited) => {
      await refused('nothing', 'portalUsers.invite', input(DEALS), exceeds(DEALS), limited);
    });
  });

  it('a role the caller covers meets the ceiling: 402, nothing written, nothing sent', async () => {
    await withPlaces(0, async (limited, ceiling) => {
      const wanted = input(COMPANIES);
      const [before, since] = [await written(), Date.now()];
      const res = await call('company', 'portalUsers.invite', wanted, limited);
      expect(res.status, JSON.stringify(res.data)).toBe(402);
      expect(res.data).toMatchObject(full(ceiling));
      expect(await written()).toEqual(before);
      expect(await readFakeInboxSince(wanted.email, since)).toEqual([]);
    });
  });

  it('two at once with one place left, one with a role and one without: one is made, one refused', async () => {
    await withPlaces(1, async (limited, ceiling) => {
      const before = await totals();
      // Both are let go together, each at the lock the count is taken under.
      const results = await underLock(
        [input(COMPANIES), input()].map(
          (wanted) => () => call('company', 'portalUsers.invite', wanted, limited),
        ),
        undefined,
        'tenant.portal_users',
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 402]);
      expect(results.find((r) => r.status === 402)?.data).toMatchObject(full(ceiling));
      expect(await totals()).toEqual(plusOne(before));
    });
  });

  it('one that waits for the lock of role assignments does not hold the ceiling: another takes the last place', async () => {
    await withPlaces(1, async (limited, ceiling) => {
      const before = await totals();
      const [waited] = await underLock(
        [() => call('company', 'portalUsers.invite', input(COMPANIES), limited)],
        async () => {
          const other = await call('company', 'portalUsers.invite', input(), limited);
          expect(other.status, JSON.stringify(other.data)).toBe(200);
        },
      );
      expect(waited?.status).toBe(402);
      expect(waited?.data).toMatchObject(full(ceiling));
      expect(await totals()).toEqual(plusOne(before));
    });
  });
});

describe('the portal user', () => {
  it('sees the change at their next request, without a new sign-in', async () => {
    const email = address();
    const { portalUserId: id } = await seedPortalUser({ tenantId: ws.tenantId, email });
    const host = portalHostFor(ws.host.split('.')[0] as string);
    const portal = portalApp();
    const { cookie } = await portalSignIn(email, host);
    const ask = (procedure: string, input?: unknown) =>
      callAs(portal, { host, cookie }, procedure, input);
    const versionOf = async () =>
      ((await ask('portal.me')).data as { permissionsVersion: unknown }).permissionsVersion;
    const list = async () => (await ask('portal.records.list', { typeId: COMPANY })).status;
    const before = await versionOf();
    // Without a role that names it the type is none for them (T20BS09b, MUST-3).
    expect(await list()).toBe(404);
    const version = (await stored(id))?.version as number;
    await done('company', 'portalUsers.update', { id, version, roleIds: [COMPANIES.id] });
    expect(await versionOf()).not.toEqual(before);
    expect(await list()).toBe(200);
    await done('company', 'portalUsers.update', { id, version: version + 1, roleIds: [] });
    expect(await list()).toBe(404);
  });
});
