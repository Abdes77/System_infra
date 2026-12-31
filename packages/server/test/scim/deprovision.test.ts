// T12ES12b: what the directory's changes of a user do to the person (docs/design/part-12.md 2.19,
// 2.21; SPEC Q12.61): a created or reactivated user is a member, one deactivated or deleted has no
// session, membership, role, unit or group left in the tenant when the answer comes, also when an
// earlier try failed half way. `app` has the server's own hooks; `failing` the same hooks with the
// test seam between the platform's writes and the tenant's. Workspace `a` has the directory, `b` is
// another one the same person belongs to.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { invitedHere, isMember } from '../../src/auth/index.ts';
import { scimRouteWith } from '../../src/routes/scim.ts';
import { provisioningHooks } from '../../src/scim/provision.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { createUser, deleteUser, patchUser, type ScimContext } from '../../src/scim/users.ts';
import { seedTenant, signInAs, type TestApp, testApp } from '../../src/testing.ts';
import { removalAudit, revokedOf, seedLink } from '../portal/link-rows.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { rows, sql, userOf, verifyDomain } from '../sso/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const setup = { userId: null, staffId: null, requestId: 'scim-deprovision-test' };

/** Throws at the given passes of the seam, counted from 0; none: the hooks as they are. */
let failAt: number[] = [];
let passes = 0;
const failing = testApp({
  routes: [
    scimRouteWith({
      hooks: provisioningHooks({
        betweenDatabases: async () => {
          passes += 1;
          if (failAt.includes(passes - 1)) throw new Error('failed between the databases');
        },
      }),
    }),
  ],
});
/** The next requests of `failing` fail at these passes of the seam. */
const failOn = (...at: number[]) => {
  failAt = at;
  passes = 0;
};

type Tenant = { tenantId: string; host: string };
let app: TestApp;
let a: Tenant;
let b: Tenant;
let domain: string;
let token: { id: string; token: string };
let via: string;

beforeAll(async () => {
  app = testApp();
  const plan = await seedPlan(['core', 'signin.scim']);
  const tenant = () =>
    seedTenant({
      subdomain: unique('dep'),
      plan,
      users: [`${unique('owner')}@example.test`],
    });
  [a, b] = await Promise.all([tenant(), tenant()]);
  domain = `${unique('d')}.example`;
  await verifyDomain(a, domain);
  token = await createScimToken(getTenantDb(a.tenantId), setup, 'directory');
  via = `scim:${token.id}`;
}, 120_000);

const address = () => `${unique('u')}@${domain}`;
const userBody = (userName: string, over: object = {}) => ({
  schemas: [USER],
  userName,
  displayName: 'Anna Ek',
  active: true,
  ...over,
});
const activeOp = (value: boolean) => ({
  schemas: [PATCH_OP],
  Operations: [{ op: 'replace', path: 'active', value }],
});

function send(method: string, path: string, body?: unknown, by: TestApp = app): Promise<Response> {
  return by.fetch(
    new Request(`https://${a.host}/api/scim/v2/Users${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}
const statusOf = async (...request: Parameters<typeof send>) => (await send(...request)).status;

/** Creates the user of an address; the directory's id and the person's. */
async function create(userName = address()): Promise<{ id: string; userId: string }> {
  const res = await send('POST', '', userBody(userName));
  const made = (await res.json()) as { id: string };
  expect(res.status, JSON.stringify(made)).toBe(201);
  return { id: made.id, userId: (await userOf(userName))?.id as string };
}

/** Gives the person a session on a host of a tenant. */
const openSession = (userId: string, tenantId: string, host: string) =>
  sql(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, host, methods)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $5, '{email-code}')`,
    [newId(), unique('session'), userId, tenantId, host],
  );
const sessionsOf = async (userId: string, t: Tenant) =>
  (
    await sql<{ host: string }>(
      'select host from auth.session where user_id = $1::uuid and tenant_id = $2::uuid order by host',
      [userId, t.tenantId],
    )
  ).map((r) => r.host);

/** An open invitation of a tenant for an address, naming a role; its id. */
async function invite(t: Tenant, email: string): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     select $1::uuid, m.organization_id, $3, $4, 'pending', now() + interval '1 day', m.user_id
       from auth.member m where m.organization_id = $2::uuid order by m.created_at limit 1`,
    [id, t.tenantId, email, newId()],
  );
  return id;
}
const invitationStatus = async (id: string) =>
  (await sql<{ status: string }>('select status from auth.invitation where id = $1::uuid', [id]))[0]
    ?.status;

/** A role, a unit and a group of the person in `a`. */
async function giveAccess(userId: string): Promise<void> {
  await setUserRoles(getTenantDb(a.tenantId), setup, userId, [newId()]);
  await rows(
    a,
    `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary)
     values ($1::uuid, $2::uuid, $3::uuid, true)`,
    [userId, newId()],
  );
  await rows(
    a,
    `insert into tenant.user_group_members (tenant_id, group_id, user_id)
     values ($1::uuid, $2::uuid, $3::uuid)`,
    [newId(), userId],
  );
}

/** What the person has in `a`. */
async function accessOf(userId: string) {
  const [found] = await rows<{ roles: number; units: number; groups: number }>(
    a,
    `select (select count(*)::int from tenant.user_roles
              where tenant_id = $1::uuid and user_id = $2::uuid) as roles,
            (select count(*)::int from tenant.user_org_units
              where tenant_id = $1::uuid and user_id = $2::uuid) as units,
            (select count(*)::int from tenant.user_group_members
              where tenant_id = $1::uuid and user_id = $2::uuid) as groups`,
    [userId],
  );
  return {
    ...found,
    member: await isMember(a.tenantId, userId),
    sessions: (await sessionsOf(userId, a)).length,
  };
}
const NOTHING = { member: false, sessions: 0, roles: 0, units: 0, groups: 0 };
const EVERYTHING = { member: true, sessions: 2, roles: 1, units: 1, groups: 1 };

const rowOf = async (id: string) =>
  (
    await rows<{ active: boolean; deleted_at: Date | null; version: number }>(
      a,
      `select active, deleted_at, version from tenant.directory_users
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    )
  )[0];
/** The audit rows of the person's changes of access, in order: action, actor and request. */
const auditOf = (userId: string) =>
  rows<{ action: string; actor_user_id: string | null; request_id: string }>(
    a,
    `select action, actor_user_id, request_id from tenant.audit_log
      where tenant_id = $1::uuid and (detail ->> 'userId' = $2 or object_id = $2)
        and action not like 'scim.%' and request_id <> '${setup.requestId}'
      order by at, id`,
    [userId],
  );
const byToken = (action: string) => ({ action, actor_user_id: null, request_id: via });

/** A user with everything in `a`, a session on two of its hosts, and one in `b`. */
async function busyUser() {
  const user = await create();
  await giveAccess(user.userId);
  await openSession(user.userId, a.tenantId, a.host);
  await openSession(user.userId, a.tenantId, `erp.${domain}`);
  await openSession(user.userId, b.tenantId, b.host);
  expect(await accessOf(user.userId)).toEqual(EVERYTHING);
  return user;
}

const REMOVALS: [string, (id: string, userName: string) => Parameters<typeof send>, number][] = [
  ['PATCH active false', (id) => ['PATCH', `/${id}`, activeOp(false)], 200],
  [
    'PUT with active false',
    (id, userName) => ['PUT', `/${id}`, userBody(userName, { active: false })],
    200,
  ],
  ['DELETE', (id) => ['DELETE', `/${id}`], 204],
];
const nameOf = async (id: string) =>
  (
    await rows<{ user_name: string }>(
      a,
      'select user_name from tenant.directory_users where tenant_id = $1::uuid and id = $2::uuid',
      [id],
    )
  )[0]?.user_name as string;

describe('a user the directory creates', () => {
  it('is a member without roles, named in the audit log and the outbox by the token', async () => {
    const { userId } = await create();
    expect(await accessOf(userId)).toEqual({ ...NOTHING, member: true });
    expect(await auditOf(userId)).toEqual([byToken('member.add')]);
    const events = await rows<{ topic: string }>(
      a,
      `select topic from tenant.outbox
        where tenant_id = $1::uuid and topic = 'member.add' and payload ->> 'userId' = $2`,
      [userId],
    );
    expect(events).toHaveLength(1);
  });

  it('keeps their account, and as a member already what they have', async () => {
    const userName = address();
    const { users } = await seedTenant({
      subdomain: unique('dep'),
      plan: 'standard',
      users: [userName],
    });
    const userId = users[userName] as string;
    const before = await sql('select * from auth."user" where id = $1::uuid', [userId]);
    expect((await create(userName)).userId).toBe(userId);
    await giveAccess(userId);
    const [mine] = await sql<{ id: string }>(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [a.tenantId, userId],
    );
    // As if they had been invited before the directory was connected.
    await rows(
      a,
      'delete from tenant.directory_users where tenant_id = $1::uuid and user_id = $2',
      [userId],
    );
    await create(userName);
    expect(await accessOf(userId)).toEqual({ ...EVERYTHING, sessions: 0 });
    expect(
      await sql(
        'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
        [a.tenantId, userId],
      ),
    ).toEqual([mine]);
    expect(await sql('select * from auth."user" where id = $1::uuid', [userId])).toEqual(before);
  });

  it('is no member when created inactive', async () => {
    const userName = address();
    expect(await statusOf('POST', '', userBody(userName, { active: false }))).toBe(201);
    expect(await accessOf((await userOf(userName))?.id as string)).toEqual(NOTHING);
  });

  it('leaves the person of a refused request alone', async () => {
    // The person has a row under another address, deactivated: a create with the old one is refused.
    const old = address();
    const { id, userId } = await create(old);
    const renamed = userBody(address(), { active: false });
    expect(await statusOf('PUT', `/${id}`, renamed)).toBe(200);
    expect(await statusOf('POST', '', userBody(old))).toBe(409);
    expect(await accessOf(userId)).toEqual(NOTHING);
    // A deactivation that also takes a taken address is refused whole.
    const other = await busyUser();
    const both = userBody(renamed.userName, { active: false });
    expect(await statusOf('PUT', `/${other.id}`, both)).toBe(409);
    expect(await accessOf(other.userId)).toEqual(EVERYTHING);
  });
});

describe('a user the directory takes away', () => {
  it.each(REMOVALS)(
    '%s: nothing is left in the tenant right after the answer',
    async (_, request, status) => {
      const { id, userId } = await busyUser();
      const res = await send(...request(id, await nameOf(id)));
      expect(await sessionsOf(userId, a)).toEqual([]);
      expect(res.status).toBe(status);
      expect(await accessOf(userId)).toEqual(NOTHING);
      expect(await sessionsOf(userId, b)).toEqual([b.host]);
      expect(await rowOf(id)).toMatchObject({ active: false });
      expect(await auditOf(userId)).toEqual([
        byToken('member.add'),
        byToken('member.remove'),
        byToken('roles.assign'),
        byToken('org_member.remove'),
      ]);
    },
  );

  it('is signed out: their cookie opens nothing, and the membership elsewhere stays', async () => {
    const userName = address();
    const { users } = await seedTenant({
      subdomain: unique('dep'),
      plan: 'standard',
      users: [userName],
    });
    const { id, userId } = await create(userName);
    const session = await signInAs(userName, a.host, app);
    const asked = async () => (await app.as(session, a.host).call('me.get', {})).status;
    expect(await asked()).toBe(200);
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    expect(await asked()).toBe(401);
    expect(await sessionsOf(userId, a)).toEqual([]);
    const elsewhere = await sql<{ n: number }>(
      'select count(*)::int as n from auth.member where user_id = $1::uuid',
      [users[userName]],
    );
    expect(elsewhere).toEqual([{ n: 1 }]);
  });

  it.each(REMOVALS)(
    '%s: an invitation they still hold is no way back, others keep theirs',
    async (_, request, status) => {
      // Invited by an administrator twice: what they held as the directory created them is closed
      // with that, the later one is still open.
      const userName = address();
      const held = await invite(a, userName);
      const others = [await invite(a, address()), await invite(b, userName)];
      const { id, userId } = await create(userName);
      expect(await invitationStatus(held)).toBe('canceled');
      const mine = await invite(a, userName);
      expect(await invitedHere(a.tenantId, userId)).toBe(true);
      expect(await statusOf(...request(id, userName))).toBe(status);
      expect(await invitedHere(a.tenantId, userId)).toBe(false);
      expect(await invitationStatus(mine)).toBe('canceled');
      expect(await Promise.all(others.map(invitationStatus))).toEqual(['pending', 'pending']);
      const audit = await rows(
        a,
        `select actor_user_id, request_id, detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'invitation.cancel' and object_id = $2`,
        [mine],
      );
      expect(audit).toEqual([
        { actor_user_id: null, request_id: via, detail: { email: userName } },
      ]);
      // An open one holds a seat, which the tests of the seat limit count.
      await sql(`update auth.invitation set status = 'canceled' where id = any($1::uuid[])`, [
        others,
      ]);
    },
  );

  it('loses what came back in between when the deactivation is repeated', async () => {
    const { id, userId } = await busyUser();
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    const version = (await rowOf(id))?.version;
    await giveAccess(userId);
    await openSession(userId, a.tenantId, a.host);
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    expect(await accessOf(userId)).toEqual(NOTHING);
    expect((await rowOf(id))?.version).toBe(version);
  });
});

// T20DS03b: a public link does not outlive its creator's membership (design part 20, 4.6).
describe('the public links of a person the directory takes away', () => {
  const linksOf = async (userId: string) => [
    await seedLink(a.tenantId, userId),
    await seedLink(a.tenantId, userId),
  ];
  const revoked = (ids: string[]) => revokedOf(a.tenantId, ids);

  it.each(REMOVALS)(
    'a removal by the directory revokes the links: %s',
    async (_, request, status) => {
      const { id, userId } = await busyUser();
      const links = await linksOf(userId);
      const others = await seedLink(a.tenantId, newId());
      const elsewhere = await seedLink(b.tenantId, userId);
      expect(await statusOf(...request(id, await nameOf(id)))).toBe(status);
      expect(await revoked([...links, others])).toEqual([true, true, false]);
      expect(await revokedOf(b.tenantId, [elsewhere])).toEqual([false]);
      expect(await removalAudit(a.tenantId, userId)).toEqual([
        { actor: null, request: via, detail: { userId, links: 2 } },
      ]);
    },
  );

  it('also of a person without roles', async () => {
    const { id, userId } = await create();
    const links = await linksOf(userId);
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    expect(await revoked(links)).toEqual([true, true]);
  });

  it('a removal cut short is finished by the next try, links included', async () => {
    const { id, userId } = await busyUser();
    const links = await linksOf(userId);
    failOn(0);
    expect(await statusOf('PATCH', `/${id}`, activeOp(false), failing)).toBe(500);
    expect(await isMember(a.tenantId, userId)).toBe(false);
    expect(await revoked(links)).toEqual([false, false]);
    failOn();
    expect(await statusOf('PATCH', `/${id}`, activeOp(false), failing)).toBe(200);
    expect(await revoked(links)).toEqual([true, true]);
    expect(await removalAudit(a.tenantId, userId)).toHaveLength(1);
  });

  it('a person the directory gives back has none of the links that were left open', async () => {
    const { id, userId } = await create();
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    // Left behind by something else than this server.
    const links = await linksOf(userId);
    expect(await statusOf('PATCH', `/${id}`, activeOp(true))).toBe(200);
    expect(await isMember(a.tenantId, userId)).toBe(true);
    expect(await revoked(links)).toEqual([true, true]);
  });

  it('a member the directory keeps keeps their links', async () => {
    const { id, userId } = await create();
    const links = await linksOf(userId);
    const renamed = { op: 'replace', path: 'displayName', value: 'Anna Berg' };
    const patch = { schemas: [PATCH_OP], Operations: [renamed] };
    expect(await statusOf('PATCH', `/${id}`, patch)).toBe(200);
    expect(await statusOf('PATCH', `/${id}`, activeOp(true))).toBe(200);
    expect(await revoked(links)).toEqual([false, false]);
  });
});

describe('reactivation', () => {
  it('gives back the membership only', async () => {
    const { id, userId } = await busyUser();
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    // Left behind by something else than this server.
    await giveAccess(userId);
    expect(await statusOf('PATCH', `/${id}`, activeOp(true))).toBe(200);
    expect(await accessOf(userId)).toEqual({ ...NOTHING, member: true });
    expect((await auditOf(userId)).filter((r) => r.action.startsWith('member.'))).toEqual([
      byToken('member.add'),
      byToken('member.remove'),
      byToken('member.add'),
    ]);
  });

  it('and deactivation at once end as the row says', async () => {
    const { id, userId } = await create();
    for (let round = 0; round < 6; round += 1) {
      const both = [round % 2 === 0, round % 2 !== 0].map((on) =>
        statusOf('PATCH', `/${id}`, activeOp(on)),
      );
      expect(await Promise.all(both)).toEqual([200, 200]);
      expect(await isMember(a.tenantId, userId), `round ${round}`).toBe((await rowOf(id))?.active);
    }
  });
});

describe('a change that is refused after its effects, by a request beside it', () => {
  const real = provisioningHooks();
  /** The hooks of the server, with another request that ends just before the effects do. */
  const besides = (other: () => Promise<unknown>): ScimContext => ({
    db: getTenantDb(a.tenantId),
    tokenId: token.id,
    auth: undefined,
    hooks: {
      ...real,
      async beforeUserWritten(ctx, user) {
        await other();
        await real.beforeUserWritten?.(ctx, user);
      },
    },
  });

  it('a reactivation beside a deletion lets nobody in', async () => {
    const { id, userId } = await create();
    expect(await statusOf('PATCH', `/${id}`, activeOp(false))).toBe(200);
    const ctx = besides(() => send('DELETE', `/${id}`));
    await expect(patchUser(ctx, id, activeOp(true), undefined)).rejects.toMatchObject({
      status: 404,
    });
    expect(await accessOf(userId)).toEqual(NOTHING);
  });

  it('a create beside one that was deleted since lets nobody in', async () => {
    const userName = address();
    const ctx = besides(async () => send('DELETE', `/${(await create(userName)).id}`));
    await expect(createUser(ctx, userBody(userName))).rejects.toMatchObject({ status: 409 });
    expect(await accessOf((await userOf(userName))?.id as string)).toEqual(NOTHING);
  });

  it('a deletion of a version that is no longer there leaves the member', async () => {
    const { id, userId } = await create();
    const renamed = {
      schemas: [PATCH_OP],
      Operations: [{ op: 'replace', path: 'displayName', value: 'Anna Alm' }],
    };
    const ctx = besides(() => send('PATCH', `/${id}`, renamed));
    await expect(deleteUser(ctx, id, 'W/"1"')).rejects.toMatchObject({ status: 412 });
    expect(await rowOf(id)).toMatchObject({ active: true, deleted_at: null });
    expect((await accessOf(userId)).member).toBe(true);
  });
});

describe('the seat limit', () => {
  const seats = async (free: number | null) => {
    const [used] = await sql<{ n: number }>(
      'select count(*)::int as n from auth.member where organization_id = $1::uuid',
      [a.tenantId],
    );
    await sql(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [a.tenantId, JSON.stringify(free === null ? {} : { seats: Number(used?.n) + free })],
    );
  };
  const written = () =>
    rows(
      a,
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid)::int as audit,
              (select count(*) from tenant.directory_users where tenant_id = $1::uuid)::int as users`,
    );

  it('answers 403 and writes nothing, not even an account; a free seat lets them in', async () => {
    const off = await create();
    expect(await statusOf('PATCH', `/${off.id}`, activeOp(false))).toBe(200);
    const known = address();
    await seedTenant({ subdomain: unique('dep'), plan: 'standard', users: [known] });
    const fresh = address();
    try {
      await seats(0);
      const before = await written();
      for (const userName of [fresh, known]) {
        const res = await send('POST', '', userBody(userName));
        expect([res.status, res.headers.get('content-type')]).toEqual([
          403,
          'application/scim+json',
        ]);
      }
      expect(await userOf(fresh)).toBeUndefined();
      expect(await statusOf('PATCH', `/${off.id}`, activeOp(true))).toBe(403);
      expect(await written()).toEqual(before);
      expect(await rowOf(off.id)).toMatchObject({ active: false });
      expect(await accessOf(off.userId)).toEqual(NOTHING);
      // Who takes no seat goes on.
      expect(await statusOf('POST', '', userBody(address(), { active: false }))).toBe(201);

      await seats(1);
      expect(await statusOf('POST', '', userBody(fresh))).toBe(201);
      expect(await statusOf('POST', '', userBody(known))).toBe(403);
    } finally {
      await seats(null);
    }
  });

  it('people the directory creates at one moment take the one free seat once', async () => {
    const count = async () => {
      const [row] = await sql<{ n: number }>(
        'select count(*)::int as n from auth.member where organization_id = $1::uuid',
        [a.tenantId],
      );
      return Number(row?.n);
    };
    try {
      await seats(1);
      const before = await count();
      const answers = await Promise.all(
        Array.from({ length: 6 }, () => statusOf('POST', '', userBody(address()))),
      );
      expect(answers.sort()).toEqual([201, 403, 403, 403, 403, 403]);
      expect(await count()).toBe(before + 1);
    } finally {
      await seats(null);
    }
  });
});

describe('a failure between the platform and the tenant', () => {
  it.each(REMOVALS)(
    '%s: no way in is left, and the same request again ends it',
    async (_, request, status) => {
      const { id, userId } = await busyUser();
      const again = request(id, await nameOf(id));
      failOn(0);
      expect(await statusOf(again[0], again[1], again[2], failing)).toBe(500);
      expect(await accessOf(userId)).toEqual({ ...EVERYTHING, member: false, sessions: 0 });
      expect(await rowOf(id)).toMatchObject({ active: true, deleted_at: null });
      failOn();
      expect(await statusOf(again[0], again[1], again[2], failing)).toBe(status);
      expect(await accessOf(userId)).toEqual(NOTHING);
      expect(await sessionsOf(userId, b)).toEqual([b.host]);
      expect(await rowOf(id)).toMatchObject({ active: false });
      expect((await auditOf(userId)).filter((r) => r.action.startsWith('member.'))).toEqual([
        byToken('member.add'),
        byToken('member.remove'),
      ]);
    },
  );

  it('a deleted user deleted again answers 404 after the effects ran again', async () => {
    const { id, userId } = await busyUser();
    // The second pass: the row is a tombstone by then.
    failOn(1);
    expect(await statusOf('DELETE', `/${id}`, undefined, failing)).toBe(500);
    expect(await rowOf(id)).toMatchObject({ active: false, deleted_at: expect.any(Date) });
    await giveAccess(userId);
    await openSession(userId, a.tenantId, a.host);
    expect(await statusOf('DELETE', `/${id}`)).toBe(404);
    expect(await accessOf(userId)).toEqual(NOTHING);
  });

  it('a create leaves no row, and the same create again ends it', async () => {
    const userName = address();
    failOn(0);
    expect(await statusOf('POST', '', userBody(userName), failing)).toBe(500);
    const userId = (await userOf(userName))?.id as string;
    expect(
      await rows(
        a,
        'select 1 from tenant.directory_users where tenant_id = $1::uuid and user_id = $2',
        [userId],
      ),
    ).toEqual([]);
    failOn();
    expect((await create(userName)).userId).toBe(userId);
    expect(await accessOf(userId)).toEqual({ ...NOTHING, member: true });
    expect(await auditOf(userId)).toEqual([byToken('member.add')]);
  });

  it('two creates at once make one user, who is a member', async () => {
    const userName = address();
    const both = await Promise.all([0, 1].map(() => statusOf('POST', '', userBody(userName))));
    expect(both.sort()).toEqual([201, 409]);
    const userId = (await userOf(userName))?.id as string;
    expect(await accessOf(userId)).toEqual({ ...NOTHING, member: true });
  });
});
