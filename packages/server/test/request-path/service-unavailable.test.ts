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
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { getTenantDb } from '@erp/db';
import { createFromScratchTemplate, dbUrlEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantOf } from '../../src/middleware/context.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { unique } from './support.ts';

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
      const fields = Buffer.from(
        `SFATAL\0VFATAL\0C${behaviour}\0Mthe database is fenced\0\0`,
        'utf8',
      );
      const head = Buffer.alloc(5);
      head.write('E', 0, 'ascii');
      head.writeInt32BE(fields.length + 4, 1);
      socket.end(Buffer.concat([head, fields]));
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
});
