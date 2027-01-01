// T12ES16: the security pass over directory provisioning (docs/design/part-12.md 5.2, 5.4): the token,
// the deprovisioning bound, a deleted person created again, and what a failed write leaves. The rest
// is in deprovision, protocol, tokens and the isolation cases. Workspace `a` has the directory, `b` is
// another one with a directory of its own.
//
// `failing` names an action of the audit log: the next change of that name fails at its audit row and
// leaves nothing, as a tenant database that went away would. A change of the sign-in store runs inside
// that change (../../src/auth/changes.ts), so it is made by then.
import { type Change, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addOrganizationMember,
  findOrCreateUser,
  invitedHere,
  isMember,
} from '../../src/auth/index.ts';
import { scimRouteWith } from '../../src/routes/scim.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import { seedTenant, signInAs, type TestApp, testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { APP_HOST, seedPlan, unique } from '../request-path/support.ts';
import { rows, sql, userOf, verifyDomain } from '../sso/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const failing = vi.hoisted(() => ({ action: '' }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const commitChange: typeof real.commitChange = async (db, change: Change<never>) => {
    if (change.action === failing.action) {
      failing.action = '';
      const audit = () => {
        throw new Error(`the write of ${change.action} failed`);
      };
      return real.commitChange(db, { ...change, audit });
    }
    return real.commitChange(db, change);
  };
  return { ...real, commitChange };
});

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const setup = { userId: null, staffId: null, requestId: 'scim-harden-test' };

interface Tenant {
  tenantId: string;
  host: string;
  domain: string;
  token: { id: string; token: string };
}
let app: TestApp;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  app = testApp();
  const plan = await seedPlan(['core', 'signin.scim']);
  const tenant = async (): Promise<Tenant> => {
    const { tenantId, host } = await seedTenant({
      subdomain: unique('harden'),
      plan,
      users: [`${unique('owner')}@example.test`],
    });
    const domain = `${unique('d')}.example`;
    await verifyDomain({ tenantId, host }, domain);
    const token = await createScimToken(getTenantDb(tenantId), setup, 'directory');
    return { tenantId, host, domain, token };
  };
  [a, b] = await Promise.all([tenant(), tenant()]);
}, 120_000);
beforeEach(() => {
  failing.action = '';
});

// ---------- the directory ----------

interface Request {
  by?: TestApp;
  token?: string;
  address?: string;
}
function send(t: Tenant, method: string, path: string, body?: unknown, over: Request = {}) {
  const { by = app, token = t.token.token, address } = over;
  return by.fetch(
    new Request(`https://${t.host}/api/scim/v2${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(address === undefined ? {} : { 'x-forwarded-for': address }),
        ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}
const statusOf = async (...request: Parameters<typeof send>) => (await send(...request)).status;
const address = (t: Tenant = a) => `${unique('u')}@${t.domain}`;
const userBody = (userName: string, over: object = {}) => ({
  schemas: [USER],
  userName,
  active: true,
  ...over,
});
const patchOf = (...Operations: object[]) => ({ schemas: [PATCH_OP], Operations });
const activeOp = (value: boolean) => patchOf({ op: 'replace', path: 'active', value });

interface Person {
  id: string;
  userId: string;
  userName: string;
}
async function create(t = a, userName = address(t), over: object = {}): Promise<Person> {
  const res = await send(t, 'POST', '/Users', userBody(userName, over));
  const made = (await res.json()) as { id: string };
  expect(res.status, JSON.stringify(made)).toBe(201);
  const [row] = await rows<{ user_id: string }>(
    t,
    'select user_id::text from tenant.directory_users where tenant_id = $1::uuid and id = $2::uuid',
    [made.id],
  );
  return { id: made.id, userId: row?.user_id as string, userName };
}

// ---------- what there is ----------

const directoryRows = (userId: string, t = a) =>
  rows<{ id: string; active: boolean; deleted_at: Date | null; user_name: string }>(
    t,
    `select id::text, active, deleted_at, user_name from tenant.directory_users
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [userId],
  );
/** The audit rows of the action that name the person or the object, with who wrote them. */
const auditOf = (action: string, of: string) =>
  rows<{ object_id: string; request_id: string }>(
    a,
    `select object_id, request_id from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 and (detail ->> 'userId' = $3 or object_id = $3)
      order by at, id`,
    [action, of],
  );
const memberIdOf = async (userId: string) =>
  (
    await sql<{ id: string }>(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [a.tenantId, userId],
    )
  )[0]?.id;
const sessionsOf = async (userId: string) =>
  (
    await sql<{ n: number }>(
      `select count(*)::int as n from auth.session
        where user_id = $1::uuid and tenant_id = $2::uuid`,
      [userId, a.tenantId],
    )
  )[0]?.n;
const accountOf = (userId: string) =>
  sql(
    `select to_jsonb(u) as account,
            (select jsonb_agg(to_jsonb(x) order by x.id) from auth.account x where x.user_id = u.id) as accounts
       from auth."user" u where u.id = $1::uuid`,
    [userId],
  );
const rolesOf = (userId: string) =>
  rows(
    a,
    'select role_id from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid',
    [userId],
  );
async function invite(email: string, tenantId = a.tenantId): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     select $1::uuid, m.organization_id, $3, 'member', 'pending', now() + interval '1 day', m.user_id
       from auth.member m where m.organization_id = $2::uuid order by m.created_at limit 1`,
    [id, tenantId, email],
  );
  return id;
}

describe('a person the directory creates again', () => {
  it('T12E harden 1: gets the row back and what a new user gets, nothing of what they had', async () => {
    const { id, userId, userName } = await create();
    const group = await send(a, 'POST', '/Groups', {
      schemas: [GROUP],
      displayName: unique('Group'),
      members: [{ value: id }],
    });
    const { id: groupId } = (await group.json()) as { id: string };
    await setUserRoles(getTenantDb(a.tenantId), setup, userId, [newId()]);
    expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
    // Left behind by something else than this server.
    await setUserRoles(getTenantDb(a.tenantId), setup, userId, [newId()]);

    expect(await create(a, userName)).toEqual({ id, userId, userName });
    expect(await isMember(a.tenantId, userId)).toBe(true);
    expect(await rolesOf(userId)).toEqual([]);
    const members = (await (await send(a, 'GET', `/Groups/${groupId}`)).json()) as object;
    expect(members).toMatchObject({ members: [] });
    // Taken out and created again once more, inactive this time: a row, and no way in.
    expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
    expect((await create(a, userName, { active: false })).id).toBe(id);
    expect(await directoryRows(userId)).toMatchObject([{ active: false, deleted_at: null }]);
    expect(await isMember(a.tenantId, userId)).toBe(false);
  });

  it('T12E harden 2: is the person they were, also after another name; when two could be meant it is 409', async () => {
    const old = address();
    const renamed = address();
    const { id, userId } = await create(a, old);
    const name = patchOf({ op: 'replace', path: 'userName', value: renamed });
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, name)).toBe(200);
    // By the new name, which is nobody's account, and by the address of the account.
    for (const userName of [renamed, old]) {
      expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
      expect(await create(a, userName)).toEqual({ id, userId, userName });
      expect(await isMember(a.tenantId, userId)).toBe(true);
    }
    expect(await userOf(renamed)).toBeUndefined();

    // The new name has become somebody else's account: neither of the two is let in.
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, name)).toBe(200);
    expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
    const other = await findOrCreateUser(renamed);
    expect(await statusOf(a, 'POST', '/Users', userBody(renamed))).toBe(409);
    // One tombstone holds the address, another the person.
    const third = await create();
    expect(await statusOf(a, 'DELETE', `/Users/${third.id}`)).toBe(204);
    await rows(
      a,
      'update tenant.directory_users set user_name = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [third.id, old],
    );
    expect(await statusOf(a, 'POST', '/Users', userBody(old))).toBe(409);
    for (const who of [userId, other, third.userId]) {
      expect(await isMember(a.tenantId, who)).toBe(false);
    }
  });

  it('T12E harden 3: takes a seat like anyone, and one create of two at once brings them back', async () => {
    const { id, userId, userName } = await create();
    expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
    const seats = (limits: object) =>
      sql(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::text::jsonb)
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [a.tenantId, JSON.stringify(limits)],
      );
    await seats({ seats: 1 });
    try {
      expect(await statusOf(a, 'POST', '/Users', userBody(userName))).toBe(403);
    } finally {
      await seats({});
    }
    expect(await directoryRows(userId)).toMatchObject([{ active: false }]);
    expect((await directoryRows(userId))[0]?.deleted_at).not.toBeNull();
    expect(await isMember(a.tenantId, userId)).toBe(false);
    const both = [0, 1].map(() => statusOf(a, 'POST', '/Users', userBody(userName)));
    expect((await Promise.all(both)).sort()).toEqual([201, 409]);
    expect(await directoryRows(userId)).toMatchObject([{ id, active: true, deleted_at: null }]);
    expect(await isMember(a.tenantId, userId)).toBe(true);
  });
});

describe('a write that fails', () => {
  it.each([
    ['PATCH', 200],
    ['DELETE', 204],
  ])(
    'T12E harden 4: the rows of a removal (%s) are written by the next try, once',
    async (method, status) => {
      for (const lost of ['member.remove', 'invitation.cancel']) {
        const { id, userId, userName } = await create();
        const memberId = await memberIdOf(userId);
        const invitation = await invite(userName);
        const remove = () =>
          statusOf(a, method, `/Users/${id}`, method === 'PATCH' ? activeOp(false) : undefined);
        failing.action = lost;
        expect(await remove(), lost).toBe(500);
        // No way in is left, though the record is missing.
        expect(await isMember(a.tenantId, userId)).toBe(false);
        expect(await directoryRows(userId)).toMatchObject([{ active: true }]);
        expect(await remove()).toBe(status);
        const via = `scim:${a.token.id}`;
        expect(await auditOf('member.remove', userId)).toEqual([
          { object_id: memberId, request_id: via },
        ]);
        expect(await auditOf('invitation.cancel', invitation)).toEqual([
          { object_id: invitation, request_id: via },
        ]);
        const events = await rows<{ topic: string }>(
          a,
          `select topic from tenant.outbox where tenant_id = $1::uuid
            and topic in ('member.remove', 'invitation.cancel') and payload ->> 'id' = any($2)`,
          [[memberId, invitation]],
        );
        expect(events.map((e) => e.topic).sort()).toEqual(['invitation.cancel', 'member.remove']);
      }
    },
  );

  it('T12E harden 5: nothing is removed that was not noted first', async () => {
    const { id, userId } = await create();
    failing.action = 'scim.access.remove';
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false))).toBe(500);
    expect(await directoryRows(userId)).toMatchObject([{ active: true }]);
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false))).toBe(200);
    expect(await isMember(a.tenantId, userId)).toBe(false);
  });

  it('T12E harden 6: a reactivation or a return whose row is not written leaves no member', async () => {
    const off = await create();
    expect(await statusOf(a, 'PATCH', `/Users/${off.id}`, activeOp(false))).toBe(200);
    failing.action = 'scim.user.update';
    expect(await statusOf(a, 'PATCH', `/Users/${off.id}`, activeOp(true))).toBe(500);
    expect(await directoryRows(off.userId)).toMatchObject([{ active: false }]);
    expect(await isMember(a.tenantId, off.userId)).toBe(false);
    expect(await statusOf(a, 'PATCH', `/Users/${off.id}`, activeOp(true))).toBe(200);
    expect(await isMember(a.tenantId, off.userId)).toBe(true);

    const gone = await create();
    expect(await statusOf(a, 'DELETE', `/Users/${gone.id}`)).toBe(204);
    failing.action = 'scim.user.create';
    expect(await statusOf(a, 'POST', '/Users', userBody(gone.userName))).toBe(500);
    expect(await isMember(a.tenantId, gone.userId)).toBe(false);
    expect((await create(a, gone.userName)).id).toBe(gone.id);
    expect(await isMember(a.tenantId, gone.userId)).toBe(true);
  });

  it("T12E harden 15: an administrator's removal that stops halfway leaves no invitation to come back by", async () => {
    const w = await crmWorkspace();
    const { userId, email } = w.members.sales;
    await invite(email, w.tenantId);
    const admin = app.as(w.members.admin.session, w.host);
    // The membership goes in the platform's database, then its audit row fails.
    failing.action = 'member.remove';
    expect((await admin.call('members.remove', { userId })).status).toBe(500);
    expect(await isMember(w.tenantId, userId)).toBe(false);
    expect(await invitedHere(w.tenantId, userId)).toBe(false);
    // Asked again they are no member: that ends what is left, and there is no way in by then.
    expect((await admin.call('members.remove', { userId })).status).toBe(404);
    expect(await getUserRoleIds(w.db, userId)).toEqual([]);
  });

  it('T12E harden 7: a first create whose row is not written is a member without a role, until it is sent again', async () => {
    const userName = address();
    failing.action = 'scim.user.create';
    expect(await statusOf(a, 'POST', '/Users', userBody(userName))).toBe(500);
    const userId = (await userOf(userName))?.id as string;
    // The residual risk of docs/THREAT_MODEL.md: no row says yet that the directory manages them.
    expect([await isMember(a.tenantId, userId), await rolesOf(userId)]).toEqual([true, []]);
    const { id } = await create(a, userName);
    expect(await statusOf(a, 'DELETE', `/Users/${id}`)).toBe(204);
    expect(await isMember(a.tenantId, userId)).toBe(false);
  });
});

describe('the token', () => {
  it('T12E harden 8: is found by its hash alone: neither the hash nor a near miss opens anything', async () => {
    const [stored] = await rows<{ token_hash: string }>(
      a,
      'select token_hash from tenant.scim_tokens where tenant_id = $1::uuid and id = $2::uuid',
      [a.token.id],
    );
    const { token } = a.token;
    const last = token.endsWith('A') ? 'B' : 'A';
    for (const wrong of [
      stored?.token_hash ?? '',
      `${token.slice(0, -1)}${last}`,
      token.slice(1),
      token.toUpperCase(),
    ]) {
      expect(await statusOf(a, 'GET', '/Users', undefined, { token: wrong })).toBe(401);
    }
    expect(await statusOf(a, 'GET', '/Users')).toBe(200);
  });

  it('T12E harden 9: revoked in the middle of a burst, it opens nothing from then on', async () => {
    const db = getTenantDb(a.tenantId);
    const second = await createScimToken(db, setup, 'burst');
    const post = (name: string) =>
      statusOf(a, 'POST', '/Users', userBody(name), { token: second.token });
    const names = Array.from({ length: 12 }, () => address());
    const burst = names.map(post);
    await burst[0];
    await revokeScimToken(db, setup, second.id);
    const after = [address(), address(), address()];
    expect(await Promise.all(after.map(post))).toEqual([401, 401, 401]);
    // What was under way ended whole or not at all.
    const answers = await Promise.all(burst);
    expect(answers.every((status) => status === 201 || status === 401)).toBe(true);
    const made = await rows<{ user_name: string }>(
      a,
      'select user_name from tenant.directory_users where tenant_id = $1::uuid and user_name = any($2)',
      [[...names, ...after]],
    );
    expect(made.map((r) => r.user_name).sort()).toEqual(
      names.filter((_, i) => answers[i] === 201).sort(),
    );
  });

  it("T12E harden 10: bad tokens on one workspace's host do not delay another's deactivations", async () => {
    // Both directories call from one address of the same cloud service. Refusals are counted by the
    // minute of the clock, which stands still here: no minute turns over between the calls.
    const minute = 1_000_000 * 60_000;
    const own = testApp({ routes: [scimRouteWith({ now: () => minute })] });
    const address = '198.51.100.40';
    const { id, userId } = await create(b);
    const bad = Array.from({ length: 150 }, (_, i) =>
      statusOf(a, 'GET', '/Users', undefined, { by: own, address, token: `bad-${i}` }),
    );
    // Sent at once, some more than sixty may be looked up; none is let in, and then it ends.
    expect(new Set([...(await Promise.all(bad)), 429])).toEqual(new Set([401, 429]));
    expect(await statusOf(a, 'GET', '/Users', undefined, { by: own, address, token: 'bad' })).toBe(
      429,
    );
    expect(await statusOf(b, 'PATCH', `/Users/${id}`, activeOp(false), { by: own, address })).toBe(
      200,
    );
    expect(await isMember(b.tenantId, userId)).toBe(false);
  });

  it('T12E harden 10: the count of bad tokens is of a minute of the clock and starts again with the next one', async () => {
    let now = 1_000_000 * 60_000 + 59_000;
    const own = testApp({ routes: [scimRouteWith({ now: () => now })] });
    const guess = (token = 'bad') =>
      statusOf(a, 'GET', '/Users', undefined, { by: own, address: '198.51.100.41', token });
    // The accepted design (docs/DECISIONS.md, keeper 31): sixty at the end of one minute and sixty at
    // the start of the next, never more in either.
    for (const seconds of [0, 1]) {
      now += seconds * 1000;
      for (let i = 0; i < 60; i += 1) expect(await guess(`bad-${i}`), `${seconds} ${i}`).toBe(401);
      expect(await guess()).toBe(429);
    }
    now += 59_999;
    expect(await guess()).toBe(429);
  });
});

describe('the deprovisioning bound', () => {
  it('T12E harden 11: ends sessions on two hosts, and a hand-off under way opens none', async () => {
    const { id, userId, userName } = await create();
    const session = await signInAs(userName, a.host, app);
    await sql(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, host, methods)
       values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $5, '{email-code}')`,
      [newId(), unique('session'), userId, a.tenantId, `erp.${a.domain}`],
    );
    const platform = await signInAs(userName, APP_HOST, app);
    const asked = await app
      .as(platform, APP_HOST)
      .call('tenants.handoff', { tenantId: a.tenantId });
    expect(asked.status).toBe(200);
    const { token } = await platformApi().signin_handoff_create(userId, a.tenantId, {
      methods: ['email-code'],
      authenticatedAt: new Date(),
      remember: false,
    });
    expect(await sessionsOf(userId)).toBe(2);

    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false))).toBe(200);
    expect(await sessionsOf(userId)).toBe(0);
    expect((await app.as(session, a.host).call('me.get')).status).toBe(401);
    const redeemed = await app.as(null, a.host).get(`/api/handoff/redeem?token=${token}`);
    expect(redeemed.status).toBe(403);
    expect(await sessionsOf(userId)).toBe(0);
    const again = await app
      .as(platform, APP_HOST)
      .call('tenants.handoff', { tenantId: a.tenantId });
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it('T12E harden 12: a session made beside the removal is of no use: each request asks for the membership', async () => {
    const { id, userId, userName } = await create();
    const session = await signInAs(userName, a.host, app);
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false))).toBe(200);
    // As if its hand-off had been judged just before the membership went.
    await addOrganizationMember(a.tenantId, userId);
    const late = await signInAs(userName, a.host, app);
    expect((await app.as(late, a.host).call('me.get')).status).toBe(200);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      a.tenantId,
      userId,
    ]);
    expect((await app.as(late, a.host).call('me.get')).status).toBe(403);
    // And the directory's next word ends it, before the person may come back.
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false))).toBe(200);
    expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(true))).toBe(200);
    for (const old of [session, late]) {
      expect((await app.as(old, a.host).call('me.get')).status).toBe(401);
    }
  });

  it('T12E harden 13: holds in a workspace that is read-only or shut for an unpaid bill', async () => {
    const people = [await create(), await create()];
    const overdue = (days: number | null) =>
      sql(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update
           set past_due_since = excluded.past_due_since, updated_at = now()`,
        [a.tenantId, days],
      );
    try {
      for (const [i, [stage, days]] of (
        [
          ['restricted', 15],
          ['shut', 31],
        ] as const
      ).entries()) {
        await overdue(days);
        expect((await platformApi().billing_stage(a.tenantId)).stage).toBe(stage);
        const { id, userId } = people[i] as Person;
        expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(false)), stage).toBe(200);
        expect(await isMember(a.tenantId, userId)).toBe(false);
        // And takes nobody back.
        expect(await statusOf(a, 'PATCH', `/Users/${id}`, activeOp(true)), stage).toBe(403);
      }
    } finally {
      await overdue(null);
    }
  });
});

describe('the person', () => {
  it('T12E harden 14: no request of a directory changes their account', async () => {
    const userName = address();
    const userId = await findOrCreateUser(userName);
    await sql(`update auth."user" set name = 'Anna Ek' where id = $1::uuid`, [userId]);
    await sql(
      `insert into auth.account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       values ($1::uuid, $2::text, 'credential', $2::uuid, 'a-hash', now(), now())`,
      [newId(), userId],
    );
    const before = await accountOf(userId);
    const said = {
      displayName: 'Mallory',
      name: { givenName: 'Mal', familyName: 'Lory' },
      password: 'chosen-by-the-directory',
      emails: [{ value: address(), primary: true }],
    };
    const { id } = await create(a, userName, said);
    const path = `/Users/${id}`;
    expect(await statusOf(a, 'PUT', path, userBody(address(), said))).toBe(200);
    const patch = patchOf(
      { op: 'replace', path: 'userName', value: address() },
      { op: 'replace', path: 'displayName', value: 'M' },
      { op: 'replace', value: { password: 'x', 'name.givenName': 'M' } },
    );
    expect(await statusOf(a, 'PATCH', path, patch)).toBe(200);
    expect(await statusOf(a, 'PATCH', path, activeOp(false))).toBe(200);
    expect(await statusOf(a, 'DELETE', path)).toBe(204);
    expect((await create(a, userName, said)).userId).toBe(userId);
    expect(await accountOf(userId)).toEqual(before);
  });
});
