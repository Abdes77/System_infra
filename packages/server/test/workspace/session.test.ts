// Sessions on the staff workspace's address (docs/design/part-19.md 2.36, section 5 case 11): a
// person signs in on the workspace host once and the session works only there. The sign-in
// instance of a workspace app gives the workspace host the alias's tenant and records that host;
// a session issued anywhere else (the tenant's own host, another tenant's host, app.<domain>) is
// no session there; a session issued there is no session anywhere else; no hand-off is redeemed
// there.
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AppDeps, createApp } from '../../src/app.ts';
import { AUTH_BASE_PATH, authRouter, createAuth } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { cookieOf } from '../auth/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  handoffTicket,
  handoffUsed,
  seedWorkspaceTenant,
  sessionRows,
  workspaceHostname,
} from './support.ts';

afterAll(removeSupportStaff);

afterEach(() => vi.unstubAllEnvs());

type Tenant = Awaited<ReturnType<typeof seedWorkspaceTenant>>;

/** Member of A and of B; signs in once on each host below. */
const member = `${unique('wsmember')}@example.test`;
/** Member of A; signs in through a stubbed code sender. */
const coded = `${unique('wscoded')}@example.test`;
/** Member of B only. */
const outsider = `${unique('wsoutsider')}@example.test`;

let a: Tenant;
let b: Tenant;
let work: string;
/** The workspace app of A. */
let app: ReturnType<typeof testApp>;
/** The client deployment's app (no option). */
const client = testApp();
/** The member's sessions: on the workspace host, A's own host, B's host and app.<domain>. */
let onWork: TestSession;
let onA: TestSession;
let onB: TestSession;
let onApp: TestSession;

beforeAll(async () => {
  // One after the other: both create the shared member.
  a = await seedWorkspaceTenant(true, [member, coded]);
  b = await seedWorkspaceTenant(false, [member, outsider]);
  work = workspaceHostname();
  app = testApp({ workspace: { host: work, tenantHost: a.host } });
  // Signed in at the workspace host with a port: the session keeps the normalised name.
  onWork = await signInAs(member, `${work}:8443`, app);
  onWork = { ...onWork, host: work };
  onA = await signInAs(member, a.host);
  onB = await signInAs(member, b.host);
  onApp = await signInAs(member, APP_HOST);
});

/** A POST to a sign-in route on `host`, as a browser there sends it. */
function authPost(host: string, path: string, body: unknown, cookie = ''): Request {
  return new Request(`https://${host}${AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

/** What `GET /api/auth/get-session` answers on the workspace host for a session's cookie. */
async function sessionOnWork(session: TestSession): Promise<unknown> {
  const res = await app.as(session, work).get('/api/auth/get-session');
  expect(res.status).toBe(200);
  return res.json();
}

/** What accepting an (unknown) invitation answers on the workspace host for a session's cookie. */
async function acceptOnWork(session: TestSession): Promise<number> {
  const body = { invitationId: newId() };
  const res = await app.fetch(
    authPost(work, '/organization/accept-invitation', body, session.cookie),
  );
  return res.status;
}

describe('a workspace that may no longer be used', () => {
  it('still ends the session of a person who signs out, and serves nothing else', async () => {
    const c = await seedWorkspaceTenant(true, [member]);
    const host = workspaceHostname();
    const workspace = { host, tenantHost: c.host };
    const session = await signInAs(member, host, testApp({ workspace }));
    expect((await sessionRows(session.userId)).filter((s) => s.host === host)).toHaveLength(1);
    await overrideFeatures(c.tenantId, { staff: false });
    const later = testApp({ workspace });
    expect((await later.as(session, host).get('/api/auth/get-session')).status).toBe(404);
    expect((await later.fetch(authPost(host, '/sign-out', {}, session.cookie))).status).toBe(200);
    expect((await sessionRows(session.userId)).filter((s) => s.host === host)).toEqual([]);
  });
});

describe('signing in on the workspace host', () => {
  it("stores A's tenant and the normalised workspace host, and me.get answers A there", async () => {
    const rows = await sessionRows(onWork.userId);
    expect(rows.filter((r) => r.host === work)).toEqual([{ tenant: a.tenantId, host: work }]);
    expect(rows.some((r) => r.host?.includes(':'))).toBe(false);
    const me = await app.as(onWork, work).call('me.get');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ tenant: { id: a.tenantId, subdomain: a.subdomain } });
    const seen = (await sessionOnWork(onWork)) as { session?: { tenantId?: string } } | null;
    expect(seen?.session).toMatchObject({ tenantId: a.tenantId, host: work });
  });

  it("the code mail is counted for A's tenant and its code signs in there", async () => {
    const sent: { email: string; code: string; tenantId: string | null }[] = [];
    const workspace = { host: work, tenantHost: a.host };
    const auth = createAuth({ workspace, sendCode: async (m) => void sent.push(m) });
    const stubbed = testApp({ workspace, auth });
    const send = await stubbed.fetch(
      authPost(work, '/email-otp/send-verification-otp', { email: coded, type: 'sign-in' }),
    );
    expect(send.status).toBe(200);
    expect(sent.at(-1)).toMatchObject({ email: coded, tenantId: a.tenantId });
    const otp = sent.at(-1)?.code ?? '';
    const res = await stubbed.fetch(authPost(work, '/sign-in/email-otp', { email: coded, otp }));
    expect(res.status).toBe(200);
    const { user } = (await res.json()) as { user: { id: string } };
    expect((await sessionRows(user.id)).filter((r) => r.host === work)).toEqual([
      { tenant: a.tenantId, host: work },
    ]);
    const me = await stubbed.as({ cookie: cookieOf(res) }, work).call('me.get');
    expect(me.status).toBe(200);
  });

  it("the alias instance gives another hostname no tenant: its router at A's own host stores none", async () => {
    const sent: { email: string; code: string; tenantId: string | null }[] = [];
    const auth = createAuth({
      workspace: { host: work, tenantHost: a.host },
      sendCode: async (m) => void sent.push(m),
    });
    const router = authRouter(auth);
    const send = await router.fetch(
      authPost(a.host, '/email-otp/send-verification-otp', { email: coded, type: 'sign-in' }),
    );
    expect(send.status).toBe(200);
    expect(sent.at(-1)).toMatchObject({ email: coded, tenantId: null });
    const otp = sent.at(-1)?.code ?? '';
    const res = await router.fetch(authPost(a.host, '/sign-in/email-otp', { email: coded, otp }));
    expect(res.status).toBe(200);
    const { user } = (await res.json()) as { user: { id: string } };
    expect((await sessionRows(user.id)).filter((r) => r.host === a.host)).toEqual([
      { tenant: null, host: a.host },
    ]);
    // A session of another host is no session of the alias instance, wherever it is asked.
    const cookie = cookieOf(res);
    const seen = await router.fetch(
      new Request(`https://${a.host}${AUTH_BASE_PATH}/get-session`, { headers: { cookie } }),
    );
    expect(await seen.json()).toBeNull();
    expect((await app.as({ cookie }, work).call('me.get')).status).toBe(401);
  });
});

describe('a session from anywhere else on the workspace host', () => {
  const foreign = (): [string, TestSession][] => [
    ["A's own host", onA],
    ["B's host", onB],
    ['app.<domain>', onApp],
  ];

  it('is refused with 401 by the API, before membership is asked', async () => {
    for (const [name, session] of foreign()) {
      expect((await app.as(session, work).call('me.get')).status, name).toBe(401);
      expect((await app.as(session, work).call('members.list')).status, name).toBe(401);
    }
  });

  it('is no session for get-session', async () => {
    for (const [name, session] of foreign()) {
      expect(await sessionOnWork(session), name).toBeNull();
    }
  });

  it('is refused with 401 at organization/accept-invitation', async () => {
    for (const [name, session] of foreign()) {
      expect(await acceptOnWork(session), name).toBe(401);
    }
    // The workspace's own session passes the check: the library then finds no such invitation.
    expect(await acceptOnWork(onWork)).toBe(400);
  });

  it("A's own host still serves its own session as before (the §6.2 rule outside the alias)", async () => {
    expect((await client.as(onA, a.host).call('me.get')).status).toBe(200);
    expect((await client.as(onB, b.host).call('me.get')).status).toBe(200);
    expect((await client.as(onApp, APP_HOST).call('tenants.mine')).status).toBe(200);
  });
});

describe('a session of the workspace host elsewhere', () => {
  it("is refused with 401 on B's host and on app.<domain> by the client app", async () => {
    expect((await client.as(onWork, b.host).call('me.get')).status).toBe(401);
    expect((await client.as(onWork, APP_HOST).call('tenants.mine')).status).toBe(401);
  });

  it('a signed-in user who is not a member of A gets 403 on the workspace host', async () => {
    const session = await signInAs(outsider, work, app);
    expect((await sessionRows(session.userId)).filter((r) => r.host === work)).toEqual([
      { tenant: a.tenantId, host: work },
    ]);
    expect((await app.as(session, work).call('me.get')).status).toBe(403);
  });
});

describe('hand-offs on the workspace host', () => {
  for (const kind of ['self', 'support'] as const) {
    it(`a ${kind} hand-off answers 404, makes no session and still redeems once on A's own host`, async () => {
      const userId = a.users[member] as string;
      const token = await handoffTicket(kind, userId, a.tenantId);
      const before = (await sessionRows(userId)).length;
      const there = await app.as(null, work).get(`/api/handoff/redeem?token=${token}`);
      expect([there.status, cookieOf(there)]).toEqual([404, '']);
      expect((await sessionRows(userId)).length).toBe(before);
      expect(await handoffUsed(token)).toBe(false);
      const home = await client.as(null, a.host).get(`/api/handoff/redeem?token=${token}`);
      expect(home.status).toBe(302);
      expect(cookieOf(home)).not.toBe('');
      expect((await sessionRows(userId)).length).toBe(before + 1);
      const again = await client.as(null, a.host).get(`/api/handoff/redeem?token=${token}`);
      expect([again.status, cookieOf(again)]).toEqual([404, '']);
    });
  }
});

describe('one alias per app', () => {
  const option = (): NonNullable<AppDeps['workspace']> => ({ host: work, tenantHost: a.host });

  it('createApp with the option throws for an instance made without it or for another alias', () => {
    const other = workspaceHostname();
    const mismatched = [
      createAuth(),
      createAuth({ sendCode: async () => {} }),
      createAuth({ workspace: { host: other, tenantHost: a.host } }),
      createAuth({ workspace: { host: work, tenantHost: b.host } }),
    ];
    for (const auth of mismatched) {
      expect(() => createApp({ workspace: option(), auth })).toThrow(/createApp/);
    }
    // The same alias in another spelling is the same alias.
    const same = createAuth({
      workspace: { host: `${work.toUpperCase()}:5175`, tenantHost: a.host },
    });
    expect(() => createApp({ workspace: option(), auth: same })).not.toThrow();
  });

  it('createApp without the option throws for an instance made with one', () => {
    const auth = createAuth({ workspace: option() });
    expect(() => createApp({ auth })).toThrow(/createApp/);
    expect(() => createApp({ auth: createAuth() })).not.toThrow();
  });
});
