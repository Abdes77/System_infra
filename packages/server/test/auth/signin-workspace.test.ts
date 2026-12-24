// The sign-in methods on the staff workspace's address (T05 merged with T19W; docs/DECISIONS.md,
// "T05 merge"): the instance made for a workspace alias reads the tenant of a hostname through its
// own resolver everywhere T05 reads it, so on the workspace host
//
// - the router applies the alias tenant's sign-in policy (`tenantOfHostFor`): a method that tenant
//   does not accept answers 404 there as on the tenant's own host;
// - a session issued on the workspace host may add an authenticator there, and its notice is
//   counted for the alias tenant (`guardSecondFactor` and `secondFactorAfter` with the resolver);
// - a session issued anywhere else is no session of the workspace host (design part 19, 2.36), on
//   the authenticator's routes as on `get-session` and the invitation: refused with 401 even when
//   it is the alias tenant's own (`guardSecondFactor` with the alias host).

import { base32 } from '@better-auth/utils/base32';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { guardPasskey, type SessionLookupContext } from '../../src/auth/signin-hooks.ts';
import { seedWorkspaceTenant, workspaceHostname } from '../workspace/support.ts';
import { appHost, Jar, sessionRows, totpCodes, userIdOf } from './second-factor-support.ts';
import { post, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

type Tenant = Awaited<ReturnType<typeof seedWorkspaceTenant>>;
type Notice = { email: string; notice: string; tenantId: string | null };

const member = `${unique('wssignin')}@example.test`;
const other = `${unique('wsother')}@example.test`;

let a: Tenant;
let work: string;

beforeAll(async () => {
  a = await seedWorkspaceTenant(true, [member, other]);
  work = workspaceHostname();
});

/** The workspace instance of A and a client instance, both with `password` and `totp` built. */
function setup() {
  vi.stubEnv('SIGNIN_METHODS', 'password,totp');
  const codes: { email: string; code: string }[] = [];
  const notices: Notice[] = [];
  const deps = {
    builtMethods: ['password', 'totp'],
    sendCode: async (m: { email: string; code: string }) => void codes.push(m),
    sendNotice: async (m: Notice) => void notices.push(m),
  };
  const workspace = authRouter(
    createAuth({ ...deps, workspace: { host: work, tenantHost: a.host } }),
  );
  const client = authRouter(createAuth(deps));
  const send = async (
    router: ReturnType<typeof authRouter>,
    jar: Jar,
    host: string,
    path: string,
    body: unknown,
  ) => jar.take(await router.fetch(post(host, path, body, jar.header())));
  const signIn = async (router: ReturnType<typeof authRouter>, host: string, email: string) => {
    const jar = new Jar();
    const sent = await send(router, jar, host, '/email-otp/send-verification-otp', {
      email,
      type: 'sign-in',
    });
    expect(sent.status).toBe(200);
    const otp = codes.filter((c) => c.email === email).at(-1)?.code;
    expect((await send(router, jar, host, '/sign-in/email-otp', { email, otp })).status).toBe(200);
    return jar;
  };
  return { workspace, client, notices, send, signIn };
}

describe('the sign-in policy on the workspace host', () => {
  it("is the alias tenant's: a method A does not accept answers 404 there, not on the platform address", async () => {
    const { workspace } = setup();
    const body = { email: member, password: 'a wrong password of length' };
    // A holds no `signin.methods`: its policy accepts the emailed code only.
    expect((await workspace.fetch(post(work, '/sign-in/email', body))).status).toBe(404);
    // The method is deployed: on the platform address the route reaches the library.
    expect((await workspace.fetch(post(appHost(), '/sign-in/email', body))).status).not.toBe(404);
  });
});

describe('the authenticator on the workspace host', () => {
  it('a session issued there adds one, and its notice is counted for A', async () => {
    const { workspace, notices, send, signIn } = setup();
    const jar = await signIn(workspace, work, member);
    const userId = await userIdOf(member);
    expect(
      (await sessionRows(userId)).some((r) => r.host === work && r.tenant_id === a.tenantId),
    ).toBe(true);
    const enabled = await send(workspace, jar, work, '/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(
      new URL(totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const code = (await totpCodes(secret)).right;
    expect((await send(workspace, jar, work, '/two-factor/verify-totp', { code })).status).toBe(
      200,
    );
    expect(notices.filter((n) => n.email === member)).toEqual([
      { email: member, notice: 'authenticator-added', tenantId: a.tenantId },
    ]);
  });

  it("a session of A's own host is refused with 401 there, before the library", async () => {
    const { workspace, client, send, signIn } = setup();
    const jar = await signIn(client, a.host, other);
    const userId = await userIdOf(other);
    expect((await sessionRows(userId)).map((r) => [r.tenant_id, r.host])).toContainEqual([
      a.tenantId,
      a.host,
    ]);
    // The same person and tenant, a fresh sign-in: only the host differs.
    const refused = await send(workspace, jar, work, '/two-factor/enable', {});
    expect(refused.status).toBe(401);
    const verify = await send(workspace, jar, work, '/two-factor/verify-totp', { code: '000000' });
    expect(verify.status).toBe(401);
    expect(((await verify.json()) as { message?: string }).message).toBe(
      'the session was issued for another address',
    );
    // On A's own host the same session still may.
    expect((await send(client, jar, a.host, '/two-factor/enable', {})).status).toBe(200);
  });
});

describe('guardPasskey on the workspace instance (before the library)', () => {
  // The router lets the passkey routes through on the platform address only, so no request of
  // the workspace host reaches them; the guard refuses a foreign session all the same.
  const lookup = (session: Record<string, unknown>): SessionLookupContext => ({
    path: '/passkey/generate-register-options',
    headers: new Headers({ host: work }),
    getSignedCookie: async () => 'token',
    context: {
      secret: 'secret',
      authCookies: { sessionToken: { name: 'erp.session_token' } },
      internalAdapter: {
        findSession: async () =>
          ({
            session: {
              id: newId(),
              createdAt: new Date(),
              expiresAt: new Date(Date.now() + 3600_000),
              authenticatedAt: new Date(),
              methods: ['email-code'],
              supportStaffId: null,
              ...session,
            },
          }) as never,
      },
    },
  });
  const tenantOf = async (host: string) => (host === work ? a.tenantId : null);

  it("refuses a session of A's own host and lets one of the workspace host through", async () => {
    const foreign = lookup({ tenantId: a.tenantId, host: a.host });
    await expect(guardPasskey(foreign, [], tenantOf, work)).rejects.toMatchObject({
      statusCode: 401,
    });
    // Without the alias host (an instance of every hostname) the tenant check alone decides.
    await expect(guardPasskey(foreign, [], tenantOf)).resolves.toBeUndefined();
    const own = lookup({ tenantId: a.tenantId, host: work });
    await expect(guardPasskey(own, [], tenantOf, work)).resolves.toBeUndefined();
  });
});
