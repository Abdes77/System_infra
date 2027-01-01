// `SERVICE_UNAVAILABLE` while the database refuses connections (docs/design/part-31.md 2.10): the
// client API answers each connection failure of the driver with 503, the contract's error body
// with `{ retryAfterSeconds: 60 }` and the header `Retry-After: 60`, for a failure inside a
// procedure (the real `branding.get`, whose handler reads the tenant database) and for one in the
// host stage before it. A failure inside a transaction that had started stays a 500, and so does a
// privilege missing for a statement.
//
// The failures are real: a tenant database URL on a closed port (ECONNREFUSED); a scratch database
// whose CONNECT privilege is revoked (42501 at connect); a stand-in server on a local port that
// answers the driver's startup message with the error of a fenced database (57P01, 57P03, 28000)
// or resets the connection (ECONNRESET); `pg_terminate_backend` of the transaction's own backend
// (57P01 after `begin`). ETIMEDOUT cannot be produced on one machine within a test's time: the
// handler throws the socket error as Node raises it.
//
// The sign-in library answers a lost connection itself (a 500 of its own, "no session", sign-out
// with success), so its cases use a relay to the real database that lets the host stage through and
// ends the connection with 57P01 at the first statement naming an `auth_` function (TS7AS11a).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { ERRORS } from '@erp/api-contract';
import { authDb, getTenantDb } from '@erp/db';
import { closeConnections, createFromScratchTemplate, dbUrlEnv, withConn } from '@erp/db/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { createAuth, inviteMember } from '../../src/auth/index.ts';
import { authFunctions } from '../../src/auth/keys.ts';
import { notingAuthDb, surfacingUnavailable, writes } from '../../src/auth/unavailable.ts';
import { OAUTH_CALLBACK_PATH } from '../../src/connectors/oauth/redirect.ts';
import { platformAppHost } from '../../src/domain.ts';
import { tenantOf } from '../../src/middleware/context.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { type FencingRelay, fatalMessage, fencingRelay } from './fencing-relay.ts';
import { unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Stubs each variable of `dbUrlEnv`'s answer; `afterEach` undoes it. */
function stubDb(env: Record<string, string>): void {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

/** Runs SQL with psql as the local superuser, as `tools/db/lib.mjs` does. */
function psql(sql: string): string {
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', 'postgres', '-c', sql];
  const asRoot = process.getuid?.() === 0;
  const hasRunuser =
    spawnSync('sh', ['-c', 'command -v runuser'], { stdio: 'ignore' }).status === 0;
  const [cmd, cmdArgs] =
    asRoot && hasRunuser ? ['runuser', ['-u', 'postgres', '--', 'psql', ...args]] : ['psql', args];
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout;
}

/** A local port nothing listens on. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const servers: Server[] = [];

/**
 * A stand-in database server: it answers the first message of each connection (the driver's
 * startup message) with a FATAL error of `sqlstate`, or with `reset` resets the connection.
 */
async function fencedServer(behaviour: string): Promise<string> {
  const server = createServer((socket: Socket) => {
    socket.on('error', () => {});
    socket.once('data', () => {
      if (behaviour === 'reset') {
        socket.resetAndDestroy();
        return;
      }
      socket.end(fatalMessage(behaviour));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const { port } = server.address() as { port: number };
  return `postgres://erp_client:fenced@127.0.0.1:${port}/fenced`;
}

let tenant: SeededTenant;
let scratch: string | null = null;

beforeAll(async () => {
  tenant = await seedTenant({
    subdomain: unique('svc'),
    plan: 'standard',
    users: [`${unique('owner')}@example.test`],
  });
});

afterAll(async () => {
  for (const server of servers) server.close();
  if (scratch) psql(`drop database if exists "${scratch}" with (force)`);
});

const quiet = { reportError: () => {} };

/** `POST /api/rpc/branding/get` on `host`. */
function brandingCall(app: ReturnType<typeof testApp>, host: string): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}/api/rpc/branding/get`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-svc-0001' },
      body: '{}',
    }),
  );
}

/** The 503 of design 2.10: status, header, the contract's body; no address of the database. */
async function expectUnavailable(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('60');
  expect(res.headers.get('x-request-id')).toBe('req-svc-0001');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect((JSON.parse(text) as { json: unknown }).json).toEqual({
    defined: true,
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: 'Service briefly unavailable',
    data: { retryAfterSeconds: 60 },
  });
  expect(text).not.toMatch(/postgres|127\.0\.0\.1|fenced|ECONN|permission/i);
}

/** An internal error: no retry, nothing of the failure in the answer. */
async function expectInternal(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(500);
  expect(res.headers.get('retry-after')).toBeNull();
  expect((JSON.parse(text) as { json: { code: string } }).json.code).toBe('INTERNAL_SERVER_ERROR');
  expect(text).not.toMatch(/permission|terminating/i);
}

describe('SERVICE_UNAVAILABLE for a connection failure inside a procedure', () => {
  it('answers 200 while the database answers (the call reads the tenant database)', async () => {
    const res = await brandingCall(testApp(quiet), tenant.host);
    expect(res.status).toBe(200);
    expect(res.headers.get('retry-after')).toBeNull();
  });

  it('ECONNREFUSED: the tenant database URL names a closed port', async () => {
    stubDb(
      dbUrlEnv('tenant', { url: `postgres://erp_client:x@127.0.0.1:${await closedPort()}/x` }),
    );
    await expectUnavailable(await brandingCall(testApp(quiet), tenant.host));
  });

  it('42501 at connect: CONNECT is revoked on the database', async () => {
    const name = `erp_svc_${Date.now()}_${randomBytes(3).toString('hex')}`;
    if (!createFromScratchTemplate(name, psql)) {
      // No scratch template in this run: an empty database refuses the connection all the same.
      psql(`create database "${name}" owner erp_migrator`);
    }
    scratch = name;
    psql(`revoke connect on database "${name}" from public, erp_client`);
    stubDb(dbUrlEnv('tenant', { database: name }));
    await expectUnavailable(await brandingCall(testApp(quiet), tenant.host));
  });

  it.each([
    ['57P01', '57P01'],
    ['57P03', '57P03'],
    ['28000', '28000'],
    ['ECONNRESET', 'reset'],
  ])('%s while connecting: a fenced server', async (_code, behaviour) => {
    stubDb(dbUrlEnv('tenant', { url: await fencedServer(behaviour) }));
    await expectUnavailable(await brandingCall(testApp(quiet), tenant.host));
  });

  it('ETIMEDOUT: the socket error as Node raises it', async () => {
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(() => {
          throw Object.assign(new Error('connect ETIMEDOUT 10.0.0.1:5432'), {
            errno: -110,
            code: 'ETIMEDOUT',
            syscall: 'connect',
            address: '10.0.0.1',
            port: 5432,
          });
        }),
      },
    };
    await expectUnavailable(
      await brandingCall(testApp({ ...quiet, router: router as never }), tenant.host),
    );
  });

  it('reports the failure once, as before', async () => {
    const reported: unknown[] = [];
    stubDb(dbUrlEnv('tenant', { url: await fencedServer('57P03') }));
    const app = testApp({ reportError: (error) => void reported.push(error) });
    await expectUnavailable(await brandingCall(app, tenant.host));
    expect(reported).toHaveLength(1);
    expect((reported[0] as { code?: string }).code).toBe('57P03');
  });
});

describe('no SERVICE_UNAVAILABLE for what is not a connection failure', () => {
  it('another 503 of the contract (AI_UNAVAILABLE) stays itself, without Retry-After', async () => {
    const { status, message } = ERRORS.AI_UNAVAILABLE;
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(() => {
          const data = { reason: 'route' as const };
          throw new ORPCError('AI_UNAVAILABLE', { defined: true, status, message, data });
        }),
      },
    };
    const res = await brandingCall(testApp({ ...quiet, router: router as never }), tenant.host);
    expect([res.status, res.headers.get('retry-after')]).toEqual([503, null]);
    expect(await res.json()).toMatchObject({ json: { code: 'AI_UNAVAILABLE' } });
  });

  /** `branding.get` running `sql` in a read transaction of the host's tenant. */
  const reading = (sql: string) => ({
    ...procedures,
    branding: {
      get: impl.branding.get.handler(async ({ context }) => {
        await getTenantDb(tenantOf(context).id).read((tx) => tx.query(sql));
        return { name: 'x', logoUrl: null };
      }),
    },
  });

  it('57P01 inside a transaction that had started stays a 500', async () => {
    const router = reading('select pg_terminate_backend(pg_backend_pid())');
    await expectInternal(
      await brandingCall(testApp({ ...quiet, router: router as never }), tenant.host),
    );
  });

  it('42501 of a statement (a missing privilege) stays a 500', async () => {
    const router = reading(`select pg_read_file('/etc/hostname')`);
    await expectInternal(
      await brandingCall(testApp({ ...quiet, router: router as never }), tenant.host),
    );
  });
});

describe('SERVICE_UNAVAILABLE for a connection failure before the procedure', () => {
  it('the host stage cannot reach the platform database', async () => {
    stubDb(
      dbUrlEnv('platform', { url: `postgres://erp_client:x@127.0.0.1:${await closedPort()}/x` }),
    );
    const host = `${unique('gone')}.${tenant.host.slice(tenant.host.indexOf('.') + 1)}`;
    await expectUnavailable(await brandingCall(testApp(quiet), host));
  });

  it('the return of a connection from its vendor, whose state is only peeked at', async () => {
    const relay = await fencingRelay('client', (text) => text.includes('oauth_state_peek'));
    try {
      stubDb(relay.env);
      const url = `https://${platformAppHost('localhost')}${OAUTH_CALLBACK_PATH}?state=${'A'.repeat(43)}&code=c`;
      const res = await testApp(quiet).fetch(new Request(url));
      expect(relay.ended()).toBe(1);
      expect([res.status, res.headers.get('retry-after')]).toEqual([503, '60']);
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(await res.json()).toMatchObject({ json: { code: 'SERVICE_UNAVAILABLE' } });
    } finally {
      await relay.stop();
    }
  });
});

describe('SERVICE_UNAVAILABLE when the sign-in library loses the database (TS7AS11a)', () => {
  const relays: FencingRelay[] = [];
  // The adapters' functions, and our own of the sign-out.
  const names = (text: string) =>
    text.includes('platform_api.auth_') || text.includes('platform_api.signin_sign_out');
  let owner: string;

  beforeAll(() => {
    owner = Object.keys(tenant.users)[0] as string;
  });
  afterAll(async () => {
    for (const relay of relays) await relay.stop();
  });

  /** From now on the sign-in statements `fenced` names lose their connection. */
  async function fence(fenced: (text: string, begun: boolean) => boolean = names) {
    const relay = await fencingRelay('client', fenced);
    relays.push(relay);
    stubDb(relay.env);
    return relay;
  }

  /** A request of the sign-in routes, or of a procedure, as a browser on the tenant's host sends it. */
  function request(route: string, body?: unknown, cookie?: string): Request {
    const [method, path] = route.split(' ') as [string, string];
    return new Request(`https://${tenant.host}/api/${path}`, {
      method,
      headers: {
        origin: `https://${tenant.host}`,
        'x-request-id': 'req-svc-0001',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function expectSignInUnavailable(res: Response): Promise<void> {
    const text = await res.text();
    expect(res.status, text).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((JSON.parse(text) as { json: unknown }).json).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      data: { retryAfterSeconds: 60 },
    });
    expect(text).not.toMatch(/postgres|127\.0\.0\.1|fenced/i);
  }

  const sessions = (userId: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query('select id from auth.session where user_id = $1', [userId]),
    );

  for (const [route, body, signedIn] of [
    ['POST rpc/me/get', {}, true],
    ['GET auth/get-session', undefined, true],
    ['POST auth/sign-out', {}, true],
    [
      'POST auth/organization/accept-invitation',
      { invitationId: '01900000-0000-7000-8000-000000000001' },
      true,
    ],
    [
      'POST auth/email-otp/send-verification-otp',
      { email: 'someone@x.test', type: 'sign-in' },
      false,
    ],
    ['POST auth/sign-in/email-otp', { email: 'someone@x.test', otp: '123456' }, false],
  ] as const) {
    it(`${route}, reported once`, async () => {
      const session = signedIn ? await signInAs(owner, tenant.host) : undefined;
      const relay = await fence();
      const reported: { code?: string }[] = [];
      const app = testApp({ reportError: (error) => void reported.push(error as never) });
      await expectSignInUnavailable(await app.fetch(request(route, body, session?.cookie)));
      expect(relay.ended()).toBeGreaterThan(0);
      expect(reported.map((e) => e.code)).toEqual(['57P01']);
      vi.unstubAllEnvs();
      if (!session) return;
      // Nothing was changed: the same cookie still answers once the database is back.
      const after = await testApp(quiet).fetch(
        request('GET auth/get-session', undefined, session.cookie),
      );
      expect(((await after.json()) as { user?: { id: string } }).user?.id).toBe(session.userId);
    });
  }

  it('the limits of a hosted request: the counter is the first statement lost', async () => {
    await fence();
    const req = request('POST auth/email-otp/send-verification-otp', {
      email: owner,
      type: 'sign-in',
    });
    req.headers.set('x-forwarded-for', '203.0.113.9');
    await expectSignInUnavailable(await testApp(quiet).fetch(req));
  });

  // Read by our hooks, not by the adapters, before the library accepts anything.
  for (const read of ['billing_stage', 'tenant_runtime']) {
    it(`accept-invitation that loses ${read}; the invitation still works`, async () => {
      const inviter = await signInAs(owner, tenant.host);
      const email = `${unique('invited')}@x.test`;
      const headers = new Headers({ host: tenant.host, cookie: inviter.cookie });
      const invitation = await inviteMember(headers, tenant.tenantId, email, []);
      const { cookie } = await signInAs(email, tenant.host);
      const accept = () =>
        request(
          'POST auth/organization/accept-invitation',
          { invitationId: invitation.id },
          cookie,
        );
      // The host stage reads them too: lost only once the invitation was looked up.
      let found = false;
      const relay = await fence((text) => {
        found ||= text.includes('auth_invitation_get');
        return found && text.includes(`platform_api.${read}`);
      });
      await expectSignInUnavailable(await testApp(quiet).fetch(accept()));
      expect(relay.ended()).toBeGreaterThan(0);
      vi.unstubAllEnvs();
      expect((await testApp(quiet).fetch(accept())).status).toBe(200);
    });
  }

  it('accept-invitation that loses the tenant database; the invitation still works', async () => {
    const inviter = await signInAs(owner, tenant.host);
    const email = `${unique('invited')}@x.test`;
    const headers = new Headers({ host: tenant.host, cookie: inviter.cookie });
    const invitation = await inviteMember(headers, tenant.tenantId, email, []);
    const { cookie } = await signInAs(email, tenant.host);
    const accept = () =>
      request('POST auth/organization/accept-invitation', { invitationId: invitation.id }, cookie);
    stubDb(
      dbUrlEnv('tenant', { url: `postgres://erp_client:x@127.0.0.1:${await closedPort()}/x` }),
    );
    // What an earlier membership left is cleared before the library accepts anything (T12D).
    await expectSignInUnavailable(await testApp(quiet).fetch(accept()));
    vi.unstubAllEnvs();
    expect((await testApp(quiet).fetch(accept())).status).toBe(200);
  });

  it('a sign-out that deleted the session stays a success', async () => {
    const session = await signInAs(owner, tenant.host);
    const before = (await sessions(session.userId)).length;
    // The library still looks for the session after ours deleted it: that statement is lost.
    let deleted = false;
    const relay = await fence((text) => {
      if (deleted) return names(text);
      deleted = text.includes('signin_sign_out');
      return false;
    });
    const res = await testApp(quiet).fetch(request('POST auth/sign-out', {}, session.cookie));
    expect(res.status).toBe(200);
    expect(relay.ended()).toBeGreaterThan(0);
    expect(await sessions(session.userId)).toHaveLength(before - 1);
  });

  it('a sign-in that used up its code stays a 500: the same code cannot be tried again', async () => {
    const since = Date.now();
    const app = testApp(quiet);
    const send = { email: owner, type: 'sign-in' };
    expect(
      (await app.fetch(request('POST auth/email-otp/send-verification-otp', send))).status,
    ).toBe(200);
    const otp = (await readFakeInboxSince(owner, since)).at(-1)?.subject.match(/\b\d{6}\b/)?.[0];
    const relay = await fence((text) => text.includes('auth_session_insert'));
    const res = await app.fetch(request('POST auth/sign-in/email-otp', { email: owner, otp }));
    expect(relay.ended()).toBeGreaterThan(0);
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
  });

  it('any other answer of the library stays as it is', async () => {
    const app = testApp(quiet);
    const wrong = { email: `${unique('none')}@x.test`, otp: '000000' };
    expect((await app.fetch(request('POST auth/sign-in/email-otp', wrong))).status).toBe(400);
    const none = await app.fetch(request('GET auth/get-session'));
    expect([none.status, await none.json()]).toEqual([200, null]);
  });

  describe('the noted failure', () => {
    /** An instance whose handler runs `work` on the noting connection and then answers 500. */
    const failing = (work: (db: ReturnType<typeof authDb>) => Promise<unknown>) =>
      surfacingUnavailable({
        api: {},
        handler: async () => {
          await work(notingAuthDb(authDb())).catch(() => {});
          return new Response(null, { status: 500 });
        },
      }).handler(new Request('https://x.test/api/auth/get-session'));

    it('is thrown for a lost statement, never for one inside a started transaction', async () => {
      await fence((text) => text.includes('auth_user_get'));
      const lost = "select r from platform_api.auth_user_get('{}'::uuid[]) as r";
      await expect(failing((db) => db.query(lost))).rejects.toMatchObject({ code: '57P01' });
      expect((await failing((db) => db.transaction((tx) => tx.query(lost)))).status).toBe(500);
      // A statement lost after a transaction of the same call: its outcome may stand.
      const both = failing(async (db) => {
        await db.transaction((tx) => tx.query('select 1 as one'));
        await db.query(lost);
      });
      expect((await both).status).toBe(500);
      // A connection lost before `begin` succeeded is no started transaction.
      await fence((text) => /\bbegin\b/i.test(text));
      await expect(
        failing((db) => db.transaction((tx) => tx.query('select 1 as one'))),
      ).rejects.toMatchObject({ code: '57P01' });
    });

    it('knows every write of the keyed functions and of the staff tables', () => {
      const call = (fn: string) => `select r from platform_api.${fn}($1::text) as r`;
      const written = authFunctions().filter((fn) => writes(call(fn)));
      expect(written).toEqual(
        authFunctions().filter((fn) =>
          /_(insert|update|delete|save|increment|delete_by_user|delete_expired)$/.test(fn),
        ),
      );
      expect(written).toContain('auth_session_delete_by_user');
      expect(written).toContain('auth_subscription_save');
      const table = 'staff.session';
      expect(writes(`select * from ${table} where true limit 1`)).toBe(false);
      for (const text of [
        `insert into ${table} (id) values ($1)`,
        `update ${table} set id = $1`,
        `\n delete from ${table}`,
      ]) {
        expect(writes(text)).toBe(true);
      }
    });

    it('leaves the endpoints of the instance as they were', () => {
      const { api } = createAuth({});
      expect([api.signOut?.path, api.signOut?.options?.method]).toEqual(['/sign-out', 'POST']);
    });
  });
});
